using System.Globalization;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using GEMI.SharedKernel.Text;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

// Étape 6 : actions de l'API Next.js qu'aucun écran n'appelait (save_position/save_job_post/delete_*, save_reference/
// delete_reference de POST /api/administration ; save_unit/delete_unit, save_location/delete_location et
// update_system_settings de POST /api/settings). Portées à l'identique (contrôles, messages, archivage au lieu de la
// suppression quand il y a un historique) pour un futur écran ou import.

/// <summary>Résultat d'un enregistrement qui renvoie l'identifiant (comme { id, message } côté Next.js).</summary>
public sealed record SettingsSaveResult(string Id, string Message);

// ---- Fonctions (positions) et postes de travail (job_posts) ----

public enum JobReferenceKind
{
    /// <summary>Table positions (fonctions).</summary>
    Position,

    /// <summary>Table job_posts (postes de travail).</summary>
    JobPost,
}

public sealed class JobReferenceForm
{
    public string? Id { get; set; }
    public string? Code { get; set; }
    public string? LabelFr { get; set; }
    public string? LabelAr { get; set; }
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed record SaveJobReferenceCommand(JobReferenceKind Kind, JobReferenceForm Form) : ICommand<SettingsSaveResult>;

internal sealed class SaveJobReferenceHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<SaveJobReferenceCommand, SettingsSaveResult>
{
    public async Task<SettingsSaveResult> HandleAsync(SaveJobReferenceCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var isPosition = command.Kind == JobReferenceKind.Position;
        var table = isPosition ? "positions" : "job_posts";
        var entityType = isPosition ? "Position" : "JobPost";
        var f = command.Form;
        var code = SettingsAccess.Clean(f.Code)?.ToUpperInvariant();
        var labelFr = SettingsAccess.Clean(f.LabelFr);
        if (code is null || labelFr is null) throw new BusinessRuleException("Le code et le libellé français sont obligatoires");

        var editing = !string.IsNullOrEmpty(f.Id);
        var duplicate = await db.ExecuteScalarAsync<string>(
            $"SELECT id FROM {table} WHERE code = @code AND id != COALESCE(@Id, '')", new { code, f.Id });
        if (duplicate is not null) throw new BusinessRuleException("Ce code existe déjà", 409);

        var id = editing ? f.Id! : Ids.New(isPosition ? "pos" : "post");
        var values = new { id, code, labelFr, labelAr = SettingsAccess.Clean(f.LabelAr), description = SettingsAccess.Clean(f.Description), active = f.IsActive ? 1 : 0 };
        if (editing)
        {
            await db.ExecuteAsync($"""
                UPDATE {table} SET code = @code, label_fr = @labelFr, label_ar = @labelAr, description = @description,
                  is_active = @active, updated_at = CURRENT_TIMESTAMP WHERE id = @id
                """, values);
        }
        else
        {
            await db.ExecuteAsync($"""
                INSERT INTO {table} (id, code, label_fr, label_ar, description, is_active)
                VALUES (@id, @code, @labelFr, @labelAr, @description, @active)
                """, values);
        }
        await audit.WriteAsync(user.UserId, $"{(editing ? "UPDATE" : "CREATE")}_{entityType.ToUpperInvariant()}", entityType, id, new { code });
        return new SettingsSaveResult(id, editing ? "Référentiel modifié" : "Référentiel ajouté");
    }
}

public sealed record DeleteJobReferenceCommand(JobReferenceKind Kind, string Id) : ICommand<SettingsResult>;

internal sealed class DeleteJobReferenceHandler(IDbSession db, ICurrentUser user) : ICommandHandler<DeleteJobReferenceCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteJobReferenceCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var isPosition = command.Kind == JobReferenceKind.Position;
        var table = isPosition ? "positions" : "job_posts";
        var column = isPosition ? "position_id" : "job_post_id";
        var id = SettingsAccess.Clean(command.Id);
        var usage = await db.ExecuteScalarAsync<int>($"""
            SELECT (SELECT COUNT(*) FROM personnel WHERE {column} = @id)
                 + (SELECT COUNT(*) FROM personnel_assignment_history WHERE {column} = @id)
            """, new { id });
        if (usage > 0)
        {
            await db.ExecuteAsync($"UPDATE {table} SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = @id", new { id });
            return new SettingsResult("Valeur désactivée car elle possède un historique", Archived: true);
        }
        await db.ExecuteAsync($"DELETE FROM {table} WHERE id = @id", new { id });
        return new SettingsResult("Valeur supprimée");
    }
}

// ---- Valeurs de référence ----

public sealed class ReferenceValueForm
{
    public string? Id { get; set; }
    public string? ReferenceType { get; set; }
    public string? Code { get; set; }
    public string? LabelFr { get; set; }
    public string? LabelAr { get; set; }
    public string? Description { get; set; }
    public string? ParentId { get; set; }
    public bool IsActive { get; set; } = true;
    public int SortOrder { get; set; }
}

public sealed record SaveReferenceValueCommand(ReferenceValueForm Form) : ICommand<SettingsSaveResult>;

internal sealed class SaveReferenceValueHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<SaveReferenceValueCommand, SettingsSaveResult>
{
    public async Task<SettingsSaveResult> HandleAsync(SaveReferenceValueCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var f = command.Form;
        var referenceType = SettingsAccess.Clean(f.ReferenceType)?.ToUpperInvariant();
        var code = SettingsAccess.Clean(f.Code)?.ToUpperInvariant();
        var labelFr = SettingsAccess.Clean(f.LabelFr);
        if (referenceType is null || code is null || labelFr is null)
        {
            throw new BusinessRuleException("Type, code et libellé français sont obligatoires");
        }
        var duplicate = await db.ExecuteScalarAsync<string>("""
            SELECT id FROM reference_values WHERE reference_type = @referenceType AND code = @code AND id != COALESCE(@Id, '')
            """, new { referenceType, code, f.Id });
        if (duplicate is not null) throw new BusinessRuleException("Ce code existe déjà dans ce référentiel", 409);

        var editing = !string.IsNullOrEmpty(f.Id);
        var id = editing ? f.Id! : Ids.New("ref");
        var values = new
        {
            id, referenceType, code, labelFr, labelAr = SettingsAccess.Clean(f.LabelAr), description = SettingsAccess.Clean(f.Description),
            parentId = SettingsAccess.Clean(f.ParentId), active = f.IsActive ? 1 : 0, f.SortOrder,
        };
        if (editing)
        {
            await db.ExecuteAsync("""
                UPDATE reference_values SET reference_type = @referenceType, code = @code, label_fr = @labelFr, label_ar = @labelAr,
                  description = @description, parent_id = @parentId, is_active = @active, sort_order = @SortOrder,
                  updated_at = CURRENT_TIMESTAMP WHERE id = @id
                """, values);
        }
        else
        {
            await db.ExecuteAsync("""
                INSERT INTO reference_values (id, reference_type, code, label_fr, label_ar, description, parent_id, is_active, sort_order)
                VALUES (@id, @referenceType, @code, @labelFr, @labelAr, @description, @parentId, @active, @SortOrder)
                """, values);
        }
        await audit.WriteAsync(user.UserId, editing ? "UPDATE_REFERENCE" : "CREATE_REFERENCE", "ReferenceValue", id, new { referenceType, code });
        return new SettingsSaveResult(id, editing ? "Valeur modifiée" : "Valeur ajoutée");
    }
}

public sealed record DeleteReferenceValueCommand(string Id) : ICommand<SettingsResult>;

internal sealed class DeleteReferenceValueHandler(IDbSession db, ICurrentUser user) : ICommandHandler<DeleteReferenceValueCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteReferenceValueCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var id = SettingsAccess.Clean(command.Id);
        if (await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM reference_values WHERE parent_id = @id", new { id }) > 0)
        {
            await db.ExecuteAsync("UPDATE reference_values SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = @id", new { id });
            return new SettingsResult("Valeur désactivée car elle possède des valeurs dépendantes", Archived: true);
        }
        await db.ExecuteAsync("DELETE FROM reference_values WHERE id = @id", new { id });
        return new SettingsResult("Valeur supprimée");
    }
}

// ---- Unités (ancienne forme de /api/settings ; l'écran passe par SaveStructureCommand) ----

public sealed class UnitForm
{
    public string? Id { get; set; }
    public string? Code { get; set; }
    public string? Name { get; set; }
    public bool IsAccountingEntity { get; set; }
    public string? ParentId { get; set; }
}

public sealed record SaveUnitCommand(UnitForm Form) : ICommand<SettingsResult>;

internal sealed class SaveUnitHandler(IDbSession db, ICurrentUser user, ReferenceFreezer freezer) : ICommandHandler<SaveUnitCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(SaveUnitCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var f = command.Form;
        if (string.IsNullOrEmpty(f.Code) || string.IsNullOrEmpty(f.Name)) throw new BusinessRuleException("رمز واسم الوحدة إجباريان");
        var values = new
        {
            f.Id, code = f.Code.Trim().ToUpperInvariant(), name = f.Name.Trim(), accounting = f.IsAccountingEntity ? 1 : 0,
            parentId = string.IsNullOrEmpty(f.ParentId) ? null : f.ParentId,
        };

        if (!string.IsNullOrEmpty(f.Id))
        {
            var warehouses = await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = @Id", new { f.Id });
            if (warehouses > 0 && !f.IsAccountingEntity)
            {
                throw new BusinessRuleException("لا يمكن إلغاء صفة المصلحة المسيرة ما دامت مسؤولة عن مخزن");
            }
            await freezer.FreezeAsync();
            await db.ExecuteAsync("""
                UPDATE organizational_units SET code = @code, name = @name, is_accounting_entity = @accounting, parent_id = @parentId,
                  updated_at = CURRENT_TIMESTAMP WHERE id = @Id
                """, values);
            return new SettingsResult("تم تعديل الوحدة بنجاح");
        }

        if (await db.ExecuteScalarAsync<string>("SELECT id FROM organizational_units WHERE code = @code", values) is not null)
        {
            throw new BusinessRuleException("رمز الوحدة موجود مسبقاً");
        }
        await db.ExecuteAsync("""
            INSERT INTO organizational_units (id, code, name, is_accounting_entity, parent_id)
            VALUES (@newId, @code, @name, @accounting, @parentId)
            """, new { newId = LegacyIds.Timestamp("unit"), values.code, values.name, values.accounting, values.parentId });
        return new SettingsResult("تمت إضافة الوحدة بنجاح");
    }
}

public sealed record DeleteUnitCommand(string Id) : ICommand<SettingsResult>;

internal sealed class DeleteUnitHandler(IDbSession db, ICurrentUser user, IEnumerable<IOrganisationReferenceProvider> providers)
    : ICommandHandler<DeleteUnitCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteUnitCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var id = command.Id;
        if (await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = @id", new { id }) > 0)
        {
            throw new BusinessRuleException("انقل مسؤولية المخازن والعتاد إلى مصلحة أخرى قبل أرشفة هذه المصلحة", 409);
        }
        // Mêmes références que delete_unit : matériel et bons (modules Equipements et Documents), personnels, historique,
        // sous-structures et magasins.
        var count = await db.ExecuteScalarAsync<int>("""
            SELECT
              (SELECT COUNT(*) FROM personnel WHERE organizational_unit_id = @id) +
              (SELECT COUNT(*) FROM personnel_assignment_history WHERE organizational_unit_id = @id) +
              (SELECT COUNT(*) FROM organizational_units WHERE parent_id = @id) +
              (SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = @id)
            """, new { id });
        foreach (var provider in providers) count += await provider.CountUnitReferencesAsync(id);
        if (count > 0)
        {
            await db.ExecuteAsync("""
                UPDATE organizational_units SET is_active = 0, archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = @id
                """, new { id });
            return new SettingsResult("تمت أرشفة الوحدة لارتباطها بسجلات تاريخية", Archived: true);
        }
        await db.ExecuteAsync("DELETE FROM organizational_units WHERE id = @id", new { id });
        return new SettingsResult("تم حذف الوحدة");
    }
}

// ---- Emplacements de stockage ----

public sealed class LocationForm
{
    public string? Id { get; set; }
    public string? Code { get; set; }
    public string? Name { get; set; }
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
    public string? WarehouseId { get; set; }
}

/// <summary>Déplacer un emplacement vers un magasin d'une autre structure demande une confirmation (requires_confirmation).</summary>
public sealed record LocationSaveResult(bool RequiresConfirmation, string Message, string? PreviousWarehouseId = null, int AffectedEquipmentCount = 0);

public sealed record SaveLocationCommand(LocationForm Form, bool ConfirmedTransfer = false, string? ExpectedOldWarehouseId = null, int? ExpectedEquipmentCount = null)
    : ICommand<LocationSaveResult>;

internal sealed class SaveLocationHandler(IDbSession db, ICurrentUser user, IEnumerable<IEquipmentManagementTransfer> transfers)
    : ICommandHandler<SaveLocationCommand, LocationSaveResult>
{
    private sealed record TargetWarehouse(string Id, string UnitId, string UnitName, string? UnitNameAr);

    private sealed record PreviousLocation(string WarehouseId, string UnitId);

    public async Task<LocationSaveResult> HandleAsync(SaveLocationCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var f = command.Form;
        var code = (f.Code ?? "").Trim().ToUpperInvariant();
        var nameAr = (f.NameAr ?? f.Name ?? "").Trim();
        var nameFr = SettingsAccess.Clean(f.NameFr);
        var name = nameAr != "" ? nameAr : nameFr;
        if (code == "" || string.IsNullOrEmpty(name) || string.IsNullOrEmpty(f.WarehouseId))
        {
            throw new BusinessRuleException("جميع حقول مكان التخزين إجبارية");
        }
        var target = await db.QueryFirstOrDefaultAsync<TargetWarehouse>("""
            SELECT w.id, u.id AS unit_id, u.name AS unit_name, u.name_ar AS unit_name_ar
            FROM warehouses w JOIN organizational_units u ON u.id = w.organizational_unit_id
            WHERE w.id = @WarehouseId AND u.is_active = 1
            """, new { f.WarehouseId });
        if (target is null) throw new BusinessRuleException("المخزن المحدد غير موجود أو غير نشط");
        var values = new { f.Id, code, name, nameAr, nameFr, f.WarehouseId };

        if (!string.IsNullOrEmpty(f.Id))
        {
            var previous = await db.QueryFirstOrDefaultAsync<PreviousLocation>("""
                SELECT l.warehouse_id, w.organizational_unit_id AS unit_id
                FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id WHERE l.id = @Id
                """, new { f.Id });
            if (previous is null) throw new BusinessRuleException("مكان التخزين غير موجود", 404);
            var changing = previous.WarehouseId != f.WarehouseId && previous.UnitId != target.UnitId;
            string[] locationIds = [f.Id];
            var count = 0;
            if (changing)
            {
                foreach (var transfer in transfers) count += await transfer.CountManagedEquipmentAsync(locationIds);
            }
            if (changing && (!command.ConfirmedTransfer || command.ExpectedOldWarehouseId != previous.WarehouseId || command.ExpectedEquipmentCount != count))
            {
                return new LocationSaveResult(true, "نقل مكان التخزين سينقل مسؤولية العتاد الموجود فيه. تبقى السندات السابقة محفوظة.",
                    previous.WarehouseId, count);
            }

            await db.ExecuteAsync("""
                UPDATE storage_locations SET code = @code, name = @name, name_ar = @nameAr, name_fr = @nameFr, warehouse_id = @WarehouseId,
                  updated_at = CURRENT_TIMESTAMP WHERE id = @Id
                """, values);
            if (changing)
            {
                var unitNames = (await db.QueryAsync<(string Id, string Name)>(
                        "SELECT id, COALESCE(NULLIF(name_ar, ''), name) FROM organizational_units"))
                    .ToDictionary(u => u.Id, u => u.Name);
                var newName = string.IsNullOrEmpty(target.UnitNameAr) ? target.UnitName : target.UnitNameAr;
                foreach (var transfer in transfers)
                {
                    await transfer.TransferAsync(new ManagementTransfer(locationIds, previous.UnitId, target.UnitId, newName, f.WarehouseId, user.UserId, unitNames));
                }
            }
            return new LocationSaveResult(false, "تم تعديل مكان التخزين");
        }

        if (await db.ExecuteScalarAsync<string>("SELECT id FROM storage_locations WHERE code = @code", values) is not null)
        {
            throw new BusinessRuleException("رمز مكان التخزين موجود مسبقاً");
        }
        await db.ExecuteAsync("""
            INSERT INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
            VALUES (@newId, @code, @name, @nameAr, @nameFr, @WarehouseId)
            """, new { newId = LegacyIds.Timestamp("loc"), code, name, nameAr, nameFr, f.WarehouseId });
        return new LocationSaveResult(false, "تمت إضافة مكان التخزين بنجاح");
    }
}

public sealed record DeleteLocationCommand(string Id) : ICommand<SettingsResult>;

internal sealed class DeleteLocationHandler(IDbSession db, ICurrentUser user, IEnumerable<IOrganisationReferenceProvider> providers)
    : ICommandHandler<DeleteLocationCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteLocationCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        string[] locationIds = [command.Id];
        var count = 0;
        foreach (var provider in providers) count += await provider.CountEquipmentInLocationsAsync(locationIds);
        if (count > 0) throw new BusinessRuleException("لا يمكن حذف هذا المكان لأنه يحتوي على عتاد مودع به");
        await db.ExecuteAsync("DELETE FROM storage_locations WHERE id = @Id", new { command.Id });
        return new SettingsResult("تم حذف مكان التخزين");
    }
}

// ---- Paramètres système (table settings) ----

public sealed record SystemSetting(string Key, object? Value);

/// <summary>update_system_settings : chaque valeur est enregistrée en texte (String(value) côté Next.js).</summary>
public sealed record UpdateSystemSettingsCommand(IReadOnlyList<SystemSetting>? Settings) : ICommand<SettingsResult>;

internal sealed class UpdateSystemSettingsHandler(IDbSession db, ICurrentUser user) : ICommandHandler<UpdateSystemSettingsCommand, SettingsResult>
{
    /// <summary>String() de JavaScript : null → "null", booléens en minuscules, nombres sans séparateur local.</summary>
    internal static string JsString(object? value) => value switch
    {
        null => "null",
        bool b => b ? "true" : "false",
        IFormattable number => number.ToString(null, CultureInfo.InvariantCulture),
        _ => value.ToString() ?? "",
    };

    public async Task<SettingsResult> HandleAsync(UpdateSystemSettingsCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        foreach (var setting in command.Settings ?? [])
        {
            await db.ExecuteAsync("""
                INSERT INTO settings (key, value, updated_at) VALUES (@Key, @value, CURRENT_TIMESTAMP)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
                """, new { setting.Key, value = JsString(setting.Value) });
        }
        return new SettingsResult("تم حفظ إعدادات النظام");
    }
}
