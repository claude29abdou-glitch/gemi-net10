using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

// Magasins, catégories, grades (actions save_*/delete_* de POST /api/settings).

internal static class LegacyIds
{
    /// <summary>Identifiants « préfixe-horodatage » de /api/settings (unit-1700000000000…).</summary>
    public static string Timestamp(string prefix) => $"{prefix}-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
}

// ---- Magasins ----

public sealed class WarehouseForm
{
    public string? Id { get; set; }
    public string Code { get; set; } = "";
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
    public string? OrganizationalUnitId { get; set; }
}

/// <summary>Résultat d'enregistrement d'un magasin : le changement de structure gestionnaire demande une confirmation.</summary>
public sealed record WarehouseSaveResult(bool RequiresConfirmation, string Message, string? PreviousUnitId = null, int AffectedEquipmentCount = 0);

/// <param name="ConfirmedTransfer">Transfert confirmé pour cette ancienne structure et ce nombre de matériels (sinon redemandé).</param>
public sealed record SaveWarehouseCommand(WarehouseForm Form, bool ConfirmedTransfer = false, string? ExpectedOldUnitId = null, int? ExpectedEquipmentCount = null)
    : ICommand<WarehouseSaveResult>;

internal sealed class SaveWarehouseHandler(IDbSession db, ICurrentUser user, IAuditLog audit, IEnumerable<IEquipmentManagementTransfer> transfers)
    : ICommandHandler<SaveWarehouseCommand, WarehouseSaveResult>
{
    private sealed record TargetUnit(string Id, string Name, string? NameAr);

    public async Task<WarehouseSaveResult> HandleAsync(SaveWarehouseCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var f = command.Form;
        var code = (f.Code ?? "").Trim().ToUpperInvariant();
        var nameAr = (f.NameAr ?? "").Trim();
        var nameFr = SettingsAccess.Clean(f.NameFr);
        var name = nameAr != "" ? nameAr : nameFr;
        if (code == "" || string.IsNullOrEmpty(name) || string.IsNullOrEmpty(f.OrganizationalUnitId))
        {
            throw new BusinessRuleException("رمز المخزن واسمه والهيكل التابع له حقول إجبارية");
        }
        var target = await db.QueryFirstOrDefaultAsync<TargetUnit>("""
            SELECT id, name, name_ar FROM organizational_units
            WHERE id = @OrganizationalUnitId AND is_active = 1 AND is_accounting_entity = 1 AND parent_id IS NOT NULL
            """, new { f.OrganizationalUnitId });
        if (target is null) throw new BusinessRuleException("اختر مصلحة داخلية نشطة ومسؤولة عن تسيير العتاد");

        var values = new { id = f.Id, code, name, nameAr, nameFr, unitId = target.Id };
        if (!string.IsNullOrEmpty(f.Id))
        {
            var previousUnitId = await db.QueryFirstOrDefaultAsync<string>("SELECT organizational_unit_id FROM warehouses WHERE id = @Id", new { f.Id });
            if (previousUnitId is null) throw new BusinessRuleException("المخزن غير موجود", 404);
            var changing = previousUnitId != target.Id;
            var locationIds = changing
                ? await db.QueryAsync<string>("SELECT id FROM storage_locations WHERE warehouse_id = @Id", new { f.Id })
                : [];
            var count = 0;
            foreach (var transfer in transfers) count += changing ? await transfer.CountManagedEquipmentAsync(locationIds) : 0;
            if (changing && (!command.ConfirmedTransfer || command.ExpectedOldUnitId != previousUnitId || command.ExpectedEquipmentCount != count))
            {
                return new WarehouseSaveResult(true,
                    "تغيير المصلحة المسيرة سينقل المخزن والعتاد المسجل فيه إلى المصلحة الجديدة. تبقى السندات السابقة محفوظة.",
                    previousUnitId, count);
            }

            await db.ExecuteAsync("""
                UPDATE warehouses SET code = @code, name = @name, name_ar = @nameAr, name_fr = @nameFr,
                  organizational_unit_id = @unitId, updated_at = CURRENT_TIMESTAMP WHERE id = @id
                """, values);
            await db.ExecuteAsync("""
                UPDATE storage_locations SET name = @name, name_ar = @nameAr, name_fr = @nameFr, updated_at = CURRENT_TIMESTAMP
                WHERE warehouse_id = @id AND code = @code
                """, values);
            if (changing)
            {
                var unitNames = (await db.QueryAsync<(string Id, string Name)>(
                        "SELECT id, COALESCE(NULLIF(name_ar, ''), name) FROM organizational_units"))
                    .ToDictionary(u => u.Id, u => u.Name);
                var newName = string.IsNullOrEmpty(target.NameAr) ? target.Name : target.NameAr;
                foreach (var transfer in transfers)
                {
                    await transfer.TransferAsync(new ManagementTransfer(locationIds, previousUnitId, target.Id, newName, f.Id!, user.UserId, unitNames));
                }
                await audit.WriteAsync(user.UserId, "TRANSFER_WAREHOUSE_MANAGEMENT", "Warehouse", f.Id,
                    $"نقل مسؤولية المخزن إلى {newName}؛ عدد قطع العتاد: {count}");
            }
            return new WarehouseSaveResult(false, "تم تعديل بيانات المخزن");
        }

        if (await db.ExecuteScalarAsync<string>("SELECT id FROM warehouses WHERE code = @code", new { code }) is not null)
        {
            throw new BusinessRuleException("رمز المخزن موجود مسبقاً");
        }
        var newId = LegacyIds.Timestamp("wh");
        await db.ExecuteAsync("""
            INSERT INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
            VALUES (@newId, @code, @name, @nameAr, @nameFr, @unitId)
            """, new { newId, code, name, nameAr, nameFr, unitId = target.Id });
        // Chaque magasin a un emplacement principal du même code.
        await db.ExecuteAsync("""
            INSERT INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
            VALUES (@locId, @code, @name, @nameAr, @nameFr, @newId)
            """, new { locId = LegacyIds.Timestamp("loc"), code, name, nameAr, nameFr, newId });
        return new WarehouseSaveResult(false, "تمت إضافة المخزن بنجاح");
    }
}

public sealed record DeleteWarehouseCommand(string Id) : ICommand<SettingsResult>;

internal sealed class DeleteWarehouseHandler(IDbSession db, ICurrentUser user) : ICommandHandler<DeleteWarehouseCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteWarehouseCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        if (command.Id is "wh-main-01" or "wh-cons-02") throw new BusinessRuleException("لا يمكن حذف المخزن الرئيسي أو المخزن 2");
        var locations = await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM storage_locations WHERE warehouse_id = @Id", new { command.Id });
        if (locations > 0) throw new BusinessRuleException("لا يمكن حذف المخزن لأنه يحتوي على أماكن تخزين فرعية");
        await db.ExecuteAsync("DELETE FROM warehouses WHERE id = @Id", new { command.Id });
        return new SettingsResult("تم حذف المخزن");
    }
}

// ---- Catégories de matériel ----

public sealed class CategoryForm
{
    public string? Id { get; set; }
    public string Code { get; set; } = "";
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
    public bool RequiresInventoryNumber { get; set; } = true;
    public bool RequiresSerialNumber { get; set; } = true;
}

public sealed record SaveCategoryCommand(CategoryForm Form) : ICommand<SettingsResult>;

internal sealed class SaveCategoryHandler(IDbSession db, ICurrentUser user) : ICommandHandler<SaveCategoryCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(SaveCategoryCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var f = command.Form;
        var nameAr = (f.NameAr ?? "").Trim();
        var nameFr = SettingsAccess.Clean(f.NameFr);
        var name = nameAr != "" ? nameAr : nameFr ?? "";
        if (string.IsNullOrEmpty(f.Code) || name == "") throw new BusinessRuleException("رمز وتسمية الصنف إجباريان");
        var values = new
        {
            id = f.Id, code = f.Code.Trim().ToUpperInvariant(), name, nameAr, nameFr,
            f.RequiresInventoryNumber, f.RequiresSerialNumber,
        };
        if (!string.IsNullOrEmpty(f.Id))
        {
            // La famille n'est pas modifiée depuis ce formulaire (COALESCE de l'ancienne version).
            await db.ExecuteAsync("""
                UPDATE equipment_categories SET code = @code, name = @name, name_ar = @nameAr, name_fr = @nameFr,
                  requires_inventory_number = @RequiresInventoryNumber, requires_serial_number = @RequiresSerialNumber, updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, values);
            return new SettingsResult("تم تعديل صنف العتاد");
        }
        if (await db.ExecuteScalarAsync<string>("SELECT id FROM equipment_categories WHERE code = @code", values) is not null)
        {
            throw new BusinessRuleException("رمز الصنف موجود مسبقاً");
        }
        await db.ExecuteAsync("""
            INSERT INTO equipment_categories (id, code, name, name_ar, name_fr, requires_inventory_number, requires_serial_number)
            VALUES (@newId, @code, @name, @nameAr, @nameFr, @RequiresInventoryNumber, @RequiresSerialNumber)
            """, new { newId = LegacyIds.Timestamp("cat"), values.code, name, nameAr, nameFr, f.RequiresInventoryNumber, f.RequiresSerialNumber });
        return new SettingsResult("تمت إضافة صنف العتاد بنجاح");
    }
}

public sealed record DeleteCategoryCommand(string Id) : ICommand<SettingsResult>;

internal sealed class DeleteCategoryHandler(IDbSession db, ICurrentUser user, IEnumerable<IOrganisationReferenceProvider> providers)
    : ICommandHandler<DeleteCategoryCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteCategoryCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        foreach (var provider in providers)
        {
            if ((await provider.CountEquipmentByCategoryAsync()).GetValueOrDefault(command.Id) > 0)
            {
                throw new BusinessRuleException("لا يمكن حذف هذا الصنف لأنه مستخدم في عتاد مسجل");
            }
        }
        await db.ExecuteAsync("DELETE FROM equipment_categories WHERE id = @Id", new { command.Id });
        return new SettingsResult("تم حذف صنف العتاد");
    }
}

// ---- Catégories de consommables ----

public sealed class ConsumableCategoryForm
{
    public string? Id { get; set; }
    public string Code { get; set; } = "";
    public string NameAr { get; set; } = "";
    public string? NameFr { get; set; }
    public string? Description { get; set; }
}

public sealed record SaveConsumableCategoryCommand(ConsumableCategoryForm Form) : ICommand<SettingsResult>;

internal sealed class SaveConsumableCategoryHandler(IDbSession db, ICurrentUser user) : ICommandHandler<SaveConsumableCategoryCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(SaveConsumableCategoryCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var f = command.Form;
        if (string.IsNullOrEmpty(f.Code) || string.IsNullOrEmpty(f.NameAr)) throw new BusinessRuleException("رمز وتسمية الصنف بالعربية حقول إجبارية");
        var values = new
        {
            id = f.Id, code = f.Code.Trim().ToUpperInvariant(), nameAr = f.NameAr.Trim(),
            nameFr = SettingsAccess.Clean(f.NameFr), description = SettingsAccess.Clean(f.Description),
            newId = LegacyIds.Timestamp("cat-cons"),
        };
        if (!string.IsNullOrEmpty(f.Id))
        {
            if (await db.ExecuteScalarAsync<string>("SELECT id FROM consumable_categories WHERE code = @code AND id <> @id", values) is not null)
            {
                throw new BusinessRuleException("رمز الصنف مستعمل مسبقاً لصنف آخر", 409);
            }
            await db.ExecuteAsync("""
                UPDATE consumable_categories SET code = @code, name_ar = @nameAr, name_fr = @nameFr,
                  description = @description, updated_at = CURRENT_TIMESTAMP WHERE id = @id
                """, values);
            return new SettingsResult("تم تعديل صنف المستهلكات");
        }
        if (await db.ExecuteScalarAsync<string>("SELECT id FROM consumable_categories WHERE code = @code", values) is not null)
        {
            throw new BusinessRuleException("رمز الصنف موجود مسبقاً", 409);
        }
        await db.ExecuteAsync("""
            INSERT INTO consumable_categories (id, code, name_ar, name_fr, description, is_active)
            VALUES (@newId, @code, @nameAr, @nameFr, @description, 1)
            """, values);
        return new SettingsResult("تمت إضافة صنف المستهلكات بنجاح");
    }
}

public sealed record DeleteConsumableCategoryCommand(string Id) : ICommand<SettingsResult>;

internal sealed class DeleteConsumableCategoryHandler(IDbSession db, ICurrentUser user, IEnumerable<IOrganisationReferenceProvider> providers)
    : ICommandHandler<DeleteConsumableCategoryCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteConsumableCategoryCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var category = await db.QueryFirstOrDefaultAsync<ConsumableCategoryRow>("SELECT * FROM consumable_categories WHERE id = @Id", new { command.Id });
        if (category is null) throw new BusinessRuleException("الصنف غير موجود", 404);
        var key = new ConsumableCategoryKey(category.Id, category.Code, category.NameAr);
        var count = 0;
        foreach (var provider in providers)
        {
            count += (await provider.CountConsumablesByCategoryAsync([key], activeOnly: true)).GetValueOrDefault(category.Id);
        }
        if (count > 0) throw new BusinessRuleException($"لا يمكن حذف هذا الصنف لأنه مرتبط بـ ({count}) مادة مستهلكة مسجلة في المخزون");
        await db.ExecuteAsync("DELETE FROM consumable_categories WHERE id = @Id", new { command.Id });
        return new SettingsResult("تم حذف صنف المستهلكات");
    }
}

// ---- Grades militaires ----

public sealed class RankForm
{
    public string? Id { get; set; }
    public string Code { get; set; } = "";
    public string LabelAr { get; set; } = "";
    public string? LabelFr { get; set; }
    public string Category { get; set; } = "OFFICER";
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed record SaveRankCommand(RankForm Form) : ICommand<SettingsResult>;

internal sealed class SaveRankHandler(IDbSession db, ICurrentUser user) : ICommandHandler<SaveRankCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(SaveRankCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var f = command.Form;
        if (string.IsNullOrEmpty(f.Code) || string.IsNullOrEmpty(f.LabelAr)) throw new BusinessRuleException("رمز الرتبة والتسمية بالعربية إجباريان");
        var values = new
        {
            id = f.Id, code = f.Code.Trim().ToUpperInvariant(), labelAr = f.LabelAr.Trim(),
            labelFr = SettingsAccess.Clean(f.LabelFr), category = string.IsNullOrEmpty(f.Category) ? "OFFICER" : f.Category,
            f.SortOrder, f.IsActive, newId = LegacyIds.Timestamp("rnk"),
        };
        if (!string.IsNullOrEmpty(f.Id))
        {
            await db.ExecuteAsync("""
                UPDATE ranks SET code = @code, label_ar = @labelAr, label_fr = @labelFr, category = @category,
                  sort_order = @SortOrder, is_active = @IsActive, updated_at = CURRENT_TIMESTAMP WHERE id = @id
                """, values);
            return new SettingsResult("تم تعديل الرتبة بنجاح");
        }
        if (await db.ExecuteScalarAsync<string>("SELECT id FROM ranks WHERE code = @code", values) is not null)
        {
            throw new BusinessRuleException("رمز الرتبة موجود مسبقاً");
        }
        await db.ExecuteAsync("""
            INSERT INTO ranks (id, code, label_ar, label_fr, category, sort_order, is_active)
            VALUES (@newId, @code, @labelAr, @labelFr, @category, @SortOrder, @IsActive)
            """, values);
        return new SettingsResult("تمت إضافة الرتبة بنجاح");
    }
}

public sealed record DeleteRankCommand(string Id) : ICommand<SettingsResult>;

internal sealed class DeleteRankHandler(IDbSession db, ICurrentUser user) : ICommandHandler<DeleteRankCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(DeleteRankCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandSettingsAdmin();
        var used = await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM personnel WHERE rank_id = @Id", new { command.Id });
        if (used > 0)
        {
            await db.ExecuteAsync("UPDATE ranks SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = @Id", new { command.Id });
            return new SettingsResult("تم تعطيل الرتبة لارتباطها بأفراد مسجلين", Archived: true);
        }
        await db.ExecuteAsync("DELETE FROM ranks WHERE id = @Id", new { command.Id });
        return new SettingsResult("تم حذف الرتبة");
    }
}
