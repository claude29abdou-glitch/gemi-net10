using System.Text.Json;
using System.Text.Json.Nodes;
using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.Modules.Organisation.Core;

/// <summary>
/// Données de départ (ex-ensureInitialSeed et ensureReferenceCategories de lib/db.js) :
/// profil de l'établissement, structure par défaut, magasins, grades, paramètres et catalogue des catégories.
/// Idempotent : n'écrase jamais une donnée saisie par l'utilisateur.
/// </summary>
internal sealed class OrganisationInitializer(IDbSession db, IConfiguration configuration, IHostEnvironment environment) : IModuleInitializer
{
    public int Order => 20;

    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        var backupDirectory = configuration["BackupDirectory"] is { Length: > 0 } configured
            ? configured
            : Path.Combine(environment.ContentRootPath, "backups");

        await db.ExecuteAsync("""
            INSERT INTO organization_profile (
                    id, singleton_key, institution_name, institution_name_fr, institution_name_ar, institution_acronym_fr,
                    unit_name, unit_name_fr, unit_name_ar, managing_service, managing_service_fr, managing_service_ar,
                    language_code, backup_directory)
                SELECT 'default-org-id', 1, 'المدرسة العليا الحربية', 'École supérieure de guerre', 'المدرسة العليا الحربية', 'E.S.G',
                    'قيادة المدرسة', 'Commandement de l''école', 'قيادة المدرسة',
                    'مركز الإعلام الآلي', 'Centre informatique', 'مركز الإعلام الآلي', 'fr', @backupDirectory
                WHERE NOT EXISTS (SELECT 1 FROM organization_profile);
            UPDATE organization_profile SET backup_directory = @backupDirectory WHERE LTRIM(RTRIM(backup_directory)) = '';
            """, new { backupDirectory });

        await db.ExecuteAsync("""
            INSERT INTO organizational_units (id, code, name, name_ar, name_fr, is_accounting_entity, parent_id)
            SELECT * FROM (
                SELECT 'unit-root-01', 'ESG', 'المدرسة العليا الحربية', 'المدرسة العليا الحربية', 'École supérieure de guerre', 0, NULL
                UNION ALL SELECT 'unit-cmd-esg', 'CMD-ESG', 'قيادة المدرسة', 'قيادة المدرسة', 'Commandement de l''école', 0, 'unit-root-01'
                UNION ALL SELECT 'unit-sub-01', 'DID', 'قسم البحث والتوثيق', 'قسم البحث والتوثيق', 'Division recherche et documentation', 0, 'unit-cmd-esg'
                UNION ALL SELECT 'unit-ci-01', 'C.I', 'مركز الإعلام الآلي', 'مركز الإعلام الآلي', 'Centre informatique', 1, 'unit-sub-01')
            WHERE NOT EXISTS (SELECT 1 FROM organizational_units);
            -- Le C11 provient généralement de l'unité comptable externe fournisseuse.
            INSERT OR IGNORE INTO organizational_units (id, code, name, name_ar, name_fr, is_accounting_entity, parent_id, is_active)
            VALUES ('unit-external-dcnsi', 'DCNSI', 'مديرية الرقمنة وأنظمة المعلومات', 'مديرية الرقمنة وأنظمة المعلومات',
                'Direction de la numérisation et des systèmes d''information', 1, NULL, 1);
            """);

        // Les deux magasins par défaut, sans écraser les emplacements gérés par l'utilisateur.
        await db.ExecuteAsync("""
            -- Unité propriétaire des magasins par défaut : C.I, sinon DIV-INF, sinon la première structure.
            INSERT INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
            SELECT 'wh-main-01', 'MAG-MAIN', 'المخزن الرئيسي', 'المخزن الرئيسي', 'Magasin Principal', u.id
            FROM (SELECT COALESCE(
                    (SELECT id FROM organizational_units WHERE code = 'C.I' LIMIT 1),
                    (SELECT id FROM organizational_units WHERE code = 'DIV-INF' LIMIT 1),
                    (SELECT id FROM organizational_units ORDER BY created_at LIMIT 1)) AS id) u
            WHERE u.id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM warehouses WHERE id = 'wh-main-01')
              AND NOT EXISTS (SELECT 1 FROM warehouses WHERE code = 'MAG-MAIN');
            INSERT INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
            SELECT 'wh-cons-02', 'MAG-02', 'المخزن 2', 'المخزن 2', 'Magasin 2', u.id
            FROM (SELECT COALESCE(
                    (SELECT id FROM organizational_units WHERE code = 'C.I' LIMIT 1),
                    (SELECT id FROM organizational_units WHERE code = 'DIV-INF' LIMIT 1),
                    (SELECT id FROM organizational_units ORDER BY created_at LIMIT 1)) AS id) u
            WHERE u.id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM warehouses WHERE id = 'wh-cons-02')
              AND NOT EXISTS (SELECT 1 FROM warehouses WHERE code = 'MAG-02');
            INSERT INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
            SELECT 'loc-main', 'MAG-MAIN', 'المخزن الرئيسي', 'المخزن الرئيسي', 'Magasin Principal', 'wh-main-01'
            WHERE EXISTS (SELECT 1 FROM warehouses WHERE id = 'wh-main-01')
              AND NOT EXISTS (SELECT 1 FROM storage_locations WHERE id = 'loc-main' OR code = 'MAG-MAIN');
            INSERT INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
            SELECT 'loc-02', 'MAG-02', 'المخزن 2', 'المخزن 2', 'Magasin 2', 'wh-cons-02'
            WHERE EXISTS (SELECT 1 FROM warehouses WHERE id = 'wh-cons-02')
              AND NOT EXISTS (SELECT 1 FROM storage_locations WHERE id = 'loc-02' OR code = 'MAG-02');
            UPDATE warehouses SET name_ar = name WHERE name_ar IS NULL OR name_ar = '';
            UPDATE storage_locations SET name_ar = name WHERE name_ar IS NULL OR name_ar = '';
            """);

        await db.ExecuteAsync("""
            INSERT INTO ranks (id, code, label_ar, label_fr, category, sort_order, is_active)
            SELECT * FROM (
                SELECT 'rnk-01', 'GEN_CA', 'فريق', 'Général de Corps d''Armée', 'OFFICER', 1, 1
                UNION ALL SELECT 'rnk-02', 'GEN_MAJ', 'لواء', 'Général-Major', 'OFFICER', 2, 1
                UNION ALL SELECT 'rnk-03', 'GEN_BRIG', 'عميد', 'Général', 'OFFICER', 3, 1
                UNION ALL SELECT 'rnk-04', 'COL', 'عقيد', 'Colonel', 'OFFICER', 4, 1
                UNION ALL SELECT 'rnk-05', 'LT_COL', 'مقدم', 'Lieutenant-Colonel', 'OFFICER', 5, 1
                UNION ALL SELECT 'rnk-06', 'CDT', 'رائد', 'Commandant', 'OFFICER', 6, 1
                UNION ALL SELECT 'rnk-07', 'CPT', 'نقيب', 'Capitaine', 'OFFICER', 7, 1
                UNION ALL SELECT 'rnk-08', 'LTN', 'ملازم أول', 'Lieutenant', 'OFFICER', 8, 1
                UNION ALL SELECT 'rnk-09', 'S_LTN', 'ملازم', 'Sous-Lieutenant', 'OFFICER', 9, 1
                UNION ALL SELECT 'rnk-10', 'ADJ_CHEF', 'مساعد أول', 'Adjudant-Chef', 'NCO', 10, 1
                UNION ALL SELECT 'rnk-11', 'ADJ', 'مساعد', 'Adjudant', 'NCO', 11, 1
                UNION ALL SELECT 'rnk-12', 'SGT_CHEF', 'رقيب أول', 'Sergent-Chef', 'NCO', 12, 1
                UNION ALL SELECT 'rnk-13', 'SGT', 'رقيب', 'Sergent', 'NCO', 13, 1
                UNION ALL SELECT 'rnk-14', 'CPL_CHEF', 'عريف أول', 'Caporal-Chef', 'ENLISTED', 14, 1
                UNION ALL SELECT 'rnk-15', 'CPL', 'عريف', 'Caporal', 'ENLISTED', 15, 1
                UNION ALL SELECT 'rnk-16', 'DJOUNDI', 'جندي', 'Djoundi', 'ENLISTED', 16, 1
                UNION ALL SELECT 'rnk-17', 'PCA', 'مستخدم مدني شبيه', 'Personnel Civil Assimilé', 'CIVILIAN', 17, 1)
            WHERE NOT EXISTS (SELECT 1 FROM ranks);

            INSERT INTO settings ([key], value, description)
            SELECT * FROM (
                SELECT 'c11_auto_approve', 'false', 'الموافقة التلقائية على سندات C11'
                UNION ALL SELECT 'c12_auto_approve', 'false', 'الموافقة التلقائية على سندات C12'
                UNION ALL SELECT 'c7_auto_approve', 'false', 'الموافقة التلقائية على سندات C7'
                UNION ALL SELECT 'inventory_prefix', 'INV-', 'البادئة التلقائية لأرقام الجرد'
                UNION ALL SELECT 'require_dual_signature', 'true', 'فرض توقيع المحاسب المسلّم والمستلم لسندات C11')
            WHERE NOT EXISTS (SELECT 1 FROM settings);
            INSERT OR IGNORE INTO settings ([key], value, description) VALUES ('inventory_prefix', 'INV-', 'البادئة التلقائية لأرقام الجرد');
            UPDATE settings SET value = 'INV-' WHERE [key] = 'inventory_prefix' AND UPPER(value) = 'INV-ESG-';
            """);

        await EnsureReferenceCategoriesAsync();
    }

    /// <summary>Catalogue complet et bilingue des catégories (ex-ensureReferenceCategories).</summary>
    public async Task EnsureReferenceCategoriesAsync()
    {
        using var stream = typeof(OrganisationInitializer).Assembly.GetManifestResourceStream("GEMI.Organisation.categories.json")!;
        var catalog = JsonNode.Parse(stream)!;
        var eqTemplates = catalog["equipmentMetadataTemplates"]!.AsObject();
        var consTemplates = catalog["consumableMetadataTemplates"]!.AsObject();

        foreach (var c in catalog["equipmentCategories"]!.AsArray())
        {
            var code = (string)c!["code"]!;
            var schema = eqTemplates[code]?.ToJsonString() ?? "[]";
            await db.ExecuteAsync("""
                INSERT INTO equipment_categories (id, code, name, name_ar, name_fr, family_key, family_ar, family_fr, family_icon,
                    requires_inventory_number, requires_serial_number, metadata_schema)
                VALUES (@id, @code, @nameAr, @nameAr, @nameFr, @familyKey, @familyAr, @familyFr, @familyIcon, @reqInv, @reqSerial, @schema)
                ON CONFLICT (code) DO UPDATE SET name = excluded.name, name_ar = excluded.name_ar, name_fr = excluded.name_fr,
                    family_key = excluded.family_key, family_ar = excluded.family_ar, family_fr = excluded.family_fr,
                    family_icon = excluded.family_icon, requires_inventory_number = excluded.requires_inventory_number,
                    requires_serial_number = excluded.requires_serial_number,
                    metadata_schema = CASE WHEN equipment_categories.metadata_schema IS NULL OR equipment_categories.metadata_schema = '[]'
                        THEN excluded.metadata_schema ELSE equipment_categories.metadata_schema END;
                UPDATE equipment_categories SET metadata_schema = @schema, updated_at = CURRENT_TIMESTAMP
                WHERE code = @code AND @hasTemplate = 1;
                """, new
            {
                id = (string)c["id"]!, code, nameAr = (string?)c["name_ar"], nameFr = (string?)c["name_fr"],
                familyKey = (string?)c["family_key"], familyAr = (string?)c["family_ar"], familyFr = (string?)c["family_fr"],
                familyIcon = (string?)c["family_icon"], reqInv = (int?)c["requires_inventory_number"] == 1,
                reqSerial = (int?)c["requires_serial_number"] == 1, schema, hasTemplate = eqTemplates.ContainsKey(code) ? 1 : 0,
            });
        }

        foreach (var c in catalog["consumableCategories"]!.AsArray())
        {
            var code = (string)c!["code"]!;
            var schema = consTemplates[code]?.ToJsonString() ?? "[]";
            await db.ExecuteAsync("""
                INSERT INTO consumable_categories (id, code, name_ar, name_fr, family_key, family_ar, family_fr, family_icon, description, metadata_schema)
                VALUES (@id, @code, @nameAr, @nameFr, @familyKey, @familyAr, @familyFr, @familyIcon, @description, @schema)
                ON CONFLICT (code) DO UPDATE SET name_ar = excluded.name_ar, name_fr = excluded.name_fr,
                    family_key = excluded.family_key, family_ar = excluded.family_ar, family_fr = excluded.family_fr,
                    family_icon = excluded.family_icon, description = excluded.description,
                    metadata_schema = CASE WHEN consumable_categories.metadata_schema IS NULL OR consumable_categories.metadata_schema = '[]'
                        THEN excluded.metadata_schema ELSE consumable_categories.metadata_schema END;
                UPDATE consumable_categories SET metadata_schema = @schema, updated_at = CURRENT_TIMESTAMP
                WHERE code = @code AND @hasTemplate = 1;
                """, new
            {
                id = (string)c["id"]!, code, nameAr = (string?)c["name_ar"], nameFr = (string?)c["name_fr"],
                familyKey = (string?)c["family_key"], familyAr = (string?)c["family_ar"], familyFr = (string?)c["family_fr"],
                familyIcon = (string?)c["family_icon"], description = (string?)c["description"], schema,
                hasTemplate = consTemplates.ContainsKey(code) ? 1 : 0,
            });
        }
    }
}
