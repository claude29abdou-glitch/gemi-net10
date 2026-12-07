using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using GEMI.SharedKernel.Text;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

// ---- Identité de l'installation (action update_profile) ----

public sealed record UpdateProfileCommand(OrganizationProfileForm Form) : ICommand<OrganizationProfileForm>;

internal sealed class UpdateProfileHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<UpdateProfileCommand, OrganizationProfileForm>
{
    public async Task<OrganizationProfileForm> HandleAsync(UpdateProfileCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var f = command.Form;
        string T(string? v) => (v ?? "").Trim();
        var institutionFr = T(Or(f.InstitutionNameFr, f.InstitutionName));
        var institutionAr = T(Or(f.InstitutionNameAr, f.InstitutionName));
        var acronym = T(f.InstitutionAcronymFr).ToUpperInvariant();
        var unitFr = T(Or(f.UnitNameFr, f.UnitName));
        var unitAr = T(Or(f.UnitNameAr, f.UnitName));
        var serviceFr = T(Or(f.ManagingServiceFr, f.ManagingService));
        var serviceAr = T(Or(f.ManagingServiceAr, f.ManagingService));

        if ((institutionFr == "" && institutionAr == "") || (serviceFr == "" && serviceAr == ""))
        {
            throw new BusinessRuleException("اسم المؤسسة والمصلحة المسيرة حقول إجبارية");
        }

        var institution = Or(institutionAr, institutionFr);
        await db.ExecuteAsync("""
            UPDATE organization_profile
            SET institution_name = @institution, institution_name_fr = @institutionFr2, institution_name_ar = @institutionAr2,
                institution_acronym_fr = @acronym,
                unit_name = @unit, unit_name_fr = @unitFr2, unit_name_ar = @unitAr2,
                managing_service = @service, managing_service_fr = @serviceFr2, managing_service_ar = @serviceAr2,
                language_code = @language, backup_directory = @backup, updated_at = CURRENT_TIMESTAMP
            WHERE singleton_key = 1
            """, new
        {
            institution,
            institutionFr2 = Or(institutionFr, institutionAr),
            institutionAr2 = Or(institutionAr, institutionFr),
            acronym = acronym == "" ? "E.S.G" : acronym,
            unit = Or(unitAr, unitFr),
            unitFr2 = Or(unitFr, unitAr),
            unitAr2 = Or(unitAr, unitFr),
            service = Or(serviceAr, serviceFr),
            serviceFr2 = Or(serviceFr, serviceAr),
            serviceAr2 = Or(serviceAr, serviceFr),
            language = string.IsNullOrEmpty(f.LanguageCode) ? "fr" : f.LanguageCode,
            backup = T(f.BackupDirectory),
        });
        await audit.WriteAsync(user.UserId, "UPDATE_ORG_PROFILE", "OrganizationProfile", null, $"تحديث بيانات المؤسسة والمصلحة: {institution}");
        return (await db.QueryFirstOrDefaultAsync<OrganizationProfileForm>("SELECT * FROM organization_profile WHERE singleton_key = 1"))!;
    }

    private static string Or(string? a, string? b) => string.IsNullOrEmpty(a) ? b ?? "" : a;
}

// ---- Structures et services (actions save_structure / delete_structure de /api/administration) ----

public sealed class StructureForm
{
    public string? Id { get; set; }
    public string Code { get; set; } = "";
    public string? NameFr { get; set; }
    public string? NameAr { get; set; }
    public string? ParentId { get; set; }
    public string? ResponsiblePersonId { get; set; }
    public string? Observations { get; set; }
    public bool IsAccountingEntity { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed record SaveStructureCommand(StructureForm Form) : ICommand<SettingsResult>;

internal sealed class SaveStructureHandler(IDbSession db, ICurrentUser user, IAuditLog audit, ReferenceFreezer freezer)
    : ICommandHandler<SaveStructureCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(SaveStructureCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var f = command.Form;
        var editing = !string.IsNullOrEmpty(f.Id);
        var code = SettingsAccess.Clean(f.Code)?.ToUpperInvariant();
        var nameFr = SettingsAccess.Clean(f.NameFr);
        var nameAr = SettingsAccess.Clean(f.NameAr);
        var parentId = SettingsAccess.Clean(f.ParentId);
        if (code is null || (nameFr is null && nameAr is null))
        {
            throw new BusinessRuleException("Le code et au moins une désignation sont obligatoires");
        }
        if (editing && parentId == f.Id)
        {
            throw new BusinessRuleException("Une structure ne peut pas être sa propre parente");
        }
        if (parentId is not null && await db.ExecuteScalarAsync<string>("SELECT id FROM organizational_units WHERE id = @parentId", new { parentId }) is null)
        {
            throw new BusinessRuleException("La structure parente est introuvable");
        }
        if (editing && parentId is not null)
        {
            var cursor = parentId;
            var seen = new HashSet<string>();
            while (cursor is not null)
            {
                if (!seen.Add(cursor)) throw new BusinessRuleException("La hiérarchie contient une boucle");
                if (cursor == f.Id) throw new BusinessRuleException("Une structure ne peut pas dépendre de sa propre branche");
                cursor = await db.ExecuteScalarAsync<string>("SELECT parent_id FROM organizational_units WHERE id = @cursor", new { cursor });
            }
        }
        if (editing && (!f.IsAccountingEntity || !f.IsActive))
        {
            var managed = await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = @Id", new { f.Id });
            if (managed > 0)
            {
                throw new BusinessRuleException("Réaffectez d’abord les magasins de cette structure à une autre entité comptable active.", 409);
            }
        }
        var duplicate = await db.ExecuteScalarAsync<string>(
            "SELECT id FROM organizational_units WHERE code = @code AND id <> COALESCE(@Id, '')", new { code, f.Id });
        if (duplicate is not null) throw new BusinessRuleException("Ce code structure existe déjà", 409);

        var id = editing ? f.Id! : Ids.New("unit");
        var values = new
        {
            id, code, name = nameFr ?? nameAr, nameFr, nameAr, parentId,
            responsible = SettingsAccess.Clean(f.ResponsiblePersonId),
            observations = SettingsAccess.Clean(f.Observations),
            f.IsAccountingEntity, f.IsActive,
        };
        if (editing)
        {
            await freezer.FreezeAsync();
            await db.ExecuteAsync("""
                UPDATE organizational_units SET code = @code, name = @name, name_fr = @nameFr, name_ar = @nameAr,
                  parent_id = @parentId, responsible_person_id = @responsible, observations = @observations,
                  is_accounting_entity = @IsAccountingEntity, is_active = @IsActive,
                  archived_at = CASE WHEN @IsActive = 1 THEN NULL ELSE archived_at END, updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, values);
        }
        else
        {
            await db.ExecuteAsync("""
                INSERT INTO organizational_units
                  (id, code, name, name_fr, name_ar, parent_id, responsible_person_id, observations, is_accounting_entity, is_active)
                VALUES (@id, @code, @name, @nameFr, @nameAr, @parentId, @responsible, @observations, @IsAccountingEntity, @IsActive)
                """, values);
        }
        await audit.WriteAsync(user.UserId, editing ? "UPDATE_STRUCTURE" : "CREATE_STRUCTURE", "OrganizationalUnit", id, new { code, nameFr, nameAr });
        return new SettingsResult(editing ? "Structure modifiée" : "Structure ajoutée");
    }
}

public sealed record ArchiveStructureCommand(string Id) : ICommand<SettingsResult>;

internal sealed class ArchiveStructureHandler(IDbSession db, ICurrentUser user, IAuditLog audit, IEnumerable<IOrganisationReferenceProvider> providers)
    : ICommandHandler<ArchiveStructureCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(ArchiveStructureCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var id = SettingsAccess.Clean(command.Id);
        var target = await db.QueryFirstOrDefaultAsync<(string Id, string Code)>(
            "SELECT id, code FROM organizational_units WHERE id = @id", new { id });
        if (target.Id is null) throw new BusinessRuleException("Structure introuvable", 404);
        if (target.Code == "ESG") throw new BusinessRuleException("La structure ESG principale ne peut pas être supprimée", 409);

        var branch = await db.QueryAsync<string>("""
            WITH branch(id) AS (
              SELECT id FROM organizational_units WHERE id = @id
              UNION ALL SELECT u.id FROM organizational_units u JOIN branch b ON u.parent_id = b.id
            ) SELECT id FROM branch
            """, new { id });
        var managedWarehouses = await db.ExecuteScalarAsync<int>(
            "SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id IN @branch", new { branch });
        if (managedWarehouses > 0)
        {
            throw new BusinessRuleException("Réaffectez les magasins et leur matériel avant d’archiver ce service / انقل مسؤولية المخازن والعتاد قبل الأرشفة", 409);
        }

        var usage = await db.ExecuteScalarAsync<int>("""
            SELECT
              (SELECT COUNT(*) FROM personnel WHERE organizational_unit_id = @id) +
              (SELECT COUNT(*) FROM personnel_assignment_history WHERE organizational_unit_id = @id) +
              (SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = @id) +
              (SELECT COUNT(*) FROM organizational_units WHERE parent_id = @id)
            """, new { id });
        foreach (var provider in providers) usage += await provider.CountUnitReferencesAsync(id!);

        await db.ExecuteAsync("""
            UPDATE organizational_units SET is_active = 0, archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id IN @branch
            """, new { branch });
        await audit.WriteAsync(user.UserId, "ARCHIVE_STRUCTURE", "OrganizationalUnit", id, new { usage, branch });
        return new SettingsResult(branch.Count > 1 ? "Structure et sous-services archivés" : "Structure archivée", Archived: true);
    }
}
