using System.Text.RegularExpressions;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Equipements.Core.Features.Components;

/// <summary>Formulaire « Modifier / Remplacer composant » de la fiche C1 (editCompForm).</summary>
public class ComponentEditForm
{
    public string CategoryId { get; set; } = "";
    public string Designation { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Notes { get; set; } = "";
}

/// <summary>Formulaire « Ajouter un composant » (addCompForm), éventuellement repris du stock magasin.</summary>
public sealed class AddComponentForm : ComponentEditForm
{
    public string ComponentType { get; set; } = "OTHER";
    /// <summary>« detached_component », « standalone_equipment » ou null (nouveau composant).</summary>
    public string? SourceType { get; set; }
    public string? SourceItemId { get; set; }
}

/// <summary>action « update_component ».</summary>
public sealed record UpdateComponentCommand(string EquipmentId, string ComponentId, ComponentEditForm Form) : ICommand<string>;

/// <summary>action « add_component ».</summary>
public sealed record AddComponentCommand(string EquipmentId, AddComponentForm Form) : ICommand<string>;

/// <summary>action « delete_component ».</summary>
public sealed record DeleteComponentCommand(string EquipmentId, string ComponentId) : ICommand<string>;

/// <summary>action « detach_component » : le composant reste au magasin comme pièce détachée.</summary>
public sealed record DetachComponentCommand(string EquipmentId, string ComponentId, string? Reason) : ICommand<string>;

/// <summary>action « transfer_component » : le composant rejoint un autre lot.</summary>
public sealed record TransferComponentCommand(string SourceEquipmentId, string TargetEquipmentId, string ComponentId, string? Notes) : ICommand<string>;

/// <summary>action « convert_component_to_asset » : le composant devient un matériel autonome en stock.</summary>
public sealed record ConvertComponentCommand(string EquipmentId, string ComponentId, string? CategoryId, string? InventoryNumber,
    string? LocationId, string? Designation) : ICommand<string>;

/// <summary>action « reintegrate_component » : retour d'un composant (ou d'un matériel autonome) dans son lot d'origine.</summary>
public sealed record ReintegrateComponentCommand(string? ComponentId, string? StandaloneEquipmentId, string? Reason) : ICommand<string>;

internal sealed record EquipmentRow(string Id, string InventoryNumber, string Designation, string CategoryId, string? Brand,
    string? Model, string? SerialNumber, string AccountingUnitId, string CustodianUnitId, string LocationId, string LogisticState,
    string? ParentLotNumber, string? Notes);

internal sealed record ComponentRow(string Id, string EquipmentId, string? ComponentType, string Designation, string? CategoryId,
    string? Brand, string? Model, string? SerialNumber, string? InventoryNumber, string? Notes, int? SortOrder, string? Status,
    string? SourceNotes, string? ParentLotNumber, string? OriginalEquipmentId);

/// <summary>Lectures et règles communes aux opérations sur les composants (PUT /api/equipment).</summary>
internal static class ComponentData
{
    private const string EquipmentColumns = """
        SELECT id, inventory_number, designation, category_id, brand, model, serial_number, accounting_unit_id,
               custodian_unit_id, location_id, logistic_state, parent_lot_number, notes
        FROM equipment
        """;

    private const string ComponentColumns = """
        SELECT id, equipment_id, component_type, designation, category_id, brand, model, serial_number, inventory_number, notes,
               sort_order, status, source_notes, parent_lot_number, original_equipment_id
        FROM equipment_components
        """;

    public static Task<EquipmentRow?> EquipmentAsync(IDbSession db, string? idOrInventory) =>
        string.IsNullOrEmpty(idOrInventory)
            ? Task.FromResult<EquipmentRow?>(null)
            : db.QueryFirstOrDefaultAsync<EquipmentRow>($"{EquipmentColumns} WHERE id = @id OR inventory_number = @id", new { id = idOrInventory });

    public static Task<EquipmentRow?> EquipmentByIdAsync(IDbSession db, string id) =>
        db.QueryFirstOrDefaultAsync<EquipmentRow>($"{EquipmentColumns} WHERE id = @id", new { id });

    public static Task<EquipmentRow?> EquipmentByInventoryAsync(IDbSession db, string inventoryNumber) =>
        db.QueryFirstOrDefaultAsync<EquipmentRow>($"{EquipmentColumns} WHERE inventory_number = @inventoryNumber", new { inventoryNumber });

    /// <summary>Matériel désigné, sinon celui qui porte le composant.</summary>
    public static async Task<EquipmentRow?> EquipmentOfAsync(IDbSession db, string? idOrInventory, string componentId) =>
        await EquipmentAsync(db, idOrInventory)
        ?? await db.QueryFirstOrDefaultAsync<EquipmentRow>(
            $"{EquipmentColumns} WHERE id = (SELECT equipment_id FROM equipment_components WHERE id = @componentId)", new { componentId });

    public static Task<ComponentRow?> ComponentAsync(IDbSession db, string id) =>
        db.QueryFirstOrDefaultAsync<ComponentRow>($"{ComponentColumns} WHERE id = @id", new { id });

    public static Task<ComponentRow?> ComponentWhereAsync(IDbSession db, string where, object param) =>
        db.QueryFirstOrDefaultAsync<ComponentRow>($"{ComponentColumns} {where}", param);

    public static async Task<int> NextSortOrderAsync(IDbSession db, string equipmentId) =>
        (await db.ExecuteScalarAsync<int?>(
            "SELECT COALESCE(MAX(sort_order), 0) FROM equipment_components WHERE equipment_id = @equipmentId", new { equipmentId }) ?? 0) + 1;

    public static Task<string?> CategoryIdByCodeAsync(IDbSession db, string code) =>
        db.QueryFirstOrDefaultAsync<string>("SELECT id FROM equipment_categories WHERE code = @code LIMIT 1", new { code });

    public static string Pad2(int value) => value.ToString().PadLeft(2, '0');

    public static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>Math.random().toString(36).slice(2, 2 + length).toUpperCase().</summary>
    public static string RandomSuffix(int length)
    {
        const string alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        return string.Concat(Enumerable.Range(0, length).Select(_ => alphabet[Random.Shared.Next(alphabet.Length)]));
    }
}

internal sealed class UpdateComponentHandler(IDbSession db, ICurrentUser user, IAuditLog audit) : ICommandHandler<UpdateComponentCommand, string>
{
    public async Task<string> HandleAsync(UpdateComponentCommand c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        if (string.IsNullOrEmpty(c.ComponentId)) throw new BusinessRuleException("معرف المكوّن مطلوب", 400);
        var equipment = await ComponentData.EquipmentOfAsync(db, c.EquipmentId, c.ComponentId)
            ?? throw new BusinessRuleException("العتاد المطلوب غير موجود", 404);
        var component = await ComponentData.ComponentAsync(db, c.ComponentId) ?? throw new BusinessRuleException("المكوّن غير موجود", 404);

        var f = c.Form;
        var designation = (ComponentData.Clean(f.Designation) ?? component.Designation).Trim();
        var serial = ComponentData.Clean(f.SerialNumber);
        var inventoryNumber = ComponentData.Clean(f.InventoryNumber);
        await db.ExecuteAsync("""
            UPDATE equipment_components
            SET designation = @designation, category_id = @categoryId, brand = @brand, model = @model, serial_number = @serial,
                inventory_number = @inventory, notes = @notes, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id AND equipment_id = @equipmentId
            """, new
        {
            id = c.ComponentId,
            equipmentId = equipment.Id,
            designation,
            categoryId = string.IsNullOrEmpty(f.CategoryId) ? null : f.CategoryId,
            brand = ComponentData.Clean(f.Brand),
            model = ComponentData.Clean(f.Model),
            serial,
            inventory = inventoryNumber ?? $"{equipment.InventoryNumber}/{ComponentData.Pad2(component.SortOrder is > 0 ? component.SortOrder.Value : 1)}",
            notes = ComponentData.Clean(f.Notes),
        });
        await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_UPDATE", "Equipment", equipment.Id,
            $"تم تعديل بيانات المكوّن {designation} (رقم الجرد: {inventoryNumber ?? "—"}، S/N: {serial ?? "—"}) في العتاد {equipment.InventoryNumber}",
            user.IpAddress);
        return $"تم تحديث المكوّن «{designation}» بنجاح";
    }
}

internal sealed class AddComponentHandler(IDbSession db, ICurrentUser user, IAuditLog audit) : ICommandHandler<AddComponentCommand, string>
{
    public async Task<string> HandleAsync(AddComponentCommand c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        var f = c.Form;
        if (string.IsNullOrEmpty(c.EquipmentId) || string.IsNullOrWhiteSpace(f.Designation))
        {
            throw new BusinessRuleException("معرف العتاد وتسمية المكوّن مطلوبان", 400);
        }
        var target = await ComponentData.EquipmentAsync(db, c.EquipmentId) ?? throw new BusinessRuleException("العتاد المطلوب غير موجود", 404);

        var nextOrder = await ComponentData.NextSortOrderAsync(db, target.Id);
        var inventoryNumber = ComponentData.Clean(f.InventoryNumber) ?? $"{target.InventoryNumber}/{ComponentData.Pad2(nextOrder)}";
        var type = string.IsNullOrEmpty(f.ComponentType) ? "OTHER" : f.ComponentType;
        var categoryId = string.IsNullOrEmpty(f.CategoryId) ? null : f.CategoryId;
        if (categoryId is null)
        {
            // Même table de correspondance que la route d'origine (le câble réseau garde la catégorie du matériel).
            var code = f.ComponentType switch
            {
                "MONITOR" => "DISPLAYS",
                "SYSTEM_UNIT" => "PC-DESK",
                "STORAGE_DRIVE" => "STORAGE",
                "KEYBOARD" or "MOUSE" or "VIDEO_CABLE" or "POWER_CABLE" => "PERIPHERALS",
                "POWER_ADAPTER" or "BATTERY" => "UPS",
                "NETWORK_MODULE" => "NETWORK",
                "RAM" => "COMPONENTS",
                _ => null,
            };
            if (code is not null) categoryId = await ComponentData.CategoryIdByCodeAsync(db, code);
            categoryId ??= target.CategoryId;
        }
        var designation = f.Designation.Trim();
        var values = new
        {
            equipmentId = target.Id,
            type,
            categoryId,
            designation,
            brand = ComponentData.Clean(f.Brand),
            model = ComponentData.Clean(f.Model),
            serial = ComponentData.Clean(f.SerialNumber),
            inventoryNumber,
            notes = ComponentData.Clean(f.Notes),
            nextOrder,
            lot = target.InventoryNumber,
            sourceId = f.SourceItemId,
        };

        if (f.SourceType == "detached_component" && !string.IsNullOrEmpty(f.SourceItemId))
        {
            // Pièce détachée du magasin rattachée à ce lot.
            await db.ExecuteAsync("""
                UPDATE equipment_components
                SET equipment_id = @equipmentId, component_type = @type, category_id = COALESCE(@categoryId, category_id),
                    designation = @designation, brand = @brand, model = @model, serial_number = @serial,
                    inventory_number = @inventoryNumber, notes = @notes, sort_order = @nextOrder, is_active = 1, status = 'InLot',
                    source_notes = CONCAT(COALESCE(source_notes, ''), ' | تم ضمه إلى الحزمة: ', @lot), updated_at = CURRENT_TIMESTAMP
                WHERE id = @sourceId
                """, values);
            await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_REINTEGRATE", "Equipment", target.Id,
                $"تم ضم مكوّن من رصيد المخزن {designation} (S/N: {(string.IsNullOrEmpty(f.SerialNumber) ? "بدون" : f.SerialNumber)}، رقم الجرد: {inventoryNumber}) إلى العتاد {target.InventoryNumber}",
                user.IpAddress);
        }
        else if (f.SourceType == "standalone_equipment" && !string.IsNullOrEmpty(f.SourceItemId))
        {
            // Matériel autonome du magasin absorbé comme élément du lot.
            var source = await ComponentData.EquipmentByIdAsync(db, f.SourceItemId);
            await db.ExecuteAsync("""
                INSERT INTO equipment_components (
                  id, equipment_id, component_type, designation, brand, model, serial_number, inventory_number, category_id, notes,
                  sort_order, original_equipment_id, parent_lot_number, status, source_notes, is_active, installed_at, created_at, updated_at)
                VALUES (@id, @equipmentId, @type, @designation, @brand, @model, @serial, @inventoryNumber, @category, @notes,
                  @nextOrder, @equipmentId, @lot, 'InLot', @sourceNotes, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new
            {
                id = $"cmp-{Guid.NewGuid()}",
                values.equipmentId, values.type, values.designation, values.brand, values.model, values.serial, values.inventoryNumber,
                category = source?.CategoryId ?? categoryId,
                values.notes, values.nextOrder, values.lot,
                sourceNotes = source is not null
                    ? $"تم ضمه من عتاد مستقل بالمخزن (رقم الجرد السابق: {source.InventoryNumber})"
                    : "تم ضمه من عتاد مستقل بالمخزن",
            });
            if (source is not null)
            {
                await db.ExecuteAsync("""
                    UPDATE equipment
                    SET logistic_state = 'InLot', accounting_state = 'Archived', parent_lot_number = @lot,
                        notes = CONCAT(COALESCE(notes, ''), ' | تم ضمه كعنصر داخل الحزمة ', @lot), updated_at = CURRENT_TIMESTAMP
                    WHERE id = @sourceId
                    """, values);
            }
            await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_ABSORB", "Equipment", target.Id,
                $"تم ضم العتاد المستقل {source?.InventoryNumber ?? f.SourceItemId} كعنصر داخل الحزمة {target.InventoryNumber}", user.IpAddress);
        }
        else
        {
            await db.ExecuteAsync("""
                INSERT INTO equipment_components (
                  id, equipment_id, component_type, designation, brand, model, serial_number, inventory_number, category_id, notes,
                  sort_order, original_equipment_id, parent_lot_number, status, is_active, installed_at, created_at, updated_at)
                VALUES (@id, @equipmentId, @type, @designation, @brand, @model, @serial, @inventoryNumber, @categoryId, @notes,
                  @nextOrder, @equipmentId, @lot, 'InLot', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new
            {
                id = $"cmp-{Guid.NewGuid()}",
                values.equipmentId, values.type, values.designation, values.brand, values.model, values.serial, values.inventoryNumber,
                values.categoryId, values.notes, values.nextOrder, values.lot,
            });
            await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_ADD", "Equipment", target.Id,
                $"تمت إضافة المكوّن {designation} (رقم الجرد: {inventoryNumber}) إلى العتاد {target.InventoryNumber}", user.IpAddress);
        }
        return $"تمت إضافة المكوّن «{designation}» بنجاح";
    }
}

internal sealed class DeleteComponentHandler(IDbSession db, ICurrentUser user, IAuditLog audit) : ICommandHandler<DeleteComponentCommand, string>
{
    public async Task<string> HandleAsync(DeleteComponentCommand c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        if (string.IsNullOrEmpty(c.ComponentId)) throw new BusinessRuleException("معرف المكوّن مطلوب", 400);
        var equipment = await ComponentData.EquipmentOfAsync(db, c.EquipmentId, c.ComponentId)
            ?? throw new BusinessRuleException("العتاد المطلوب غير موجود", 404);
        var component = await ComponentData.ComponentAsync(db, c.ComponentId) ?? throw new BusinessRuleException("المكوّن غير موجود", 404);
        await db.ExecuteAsync("""
            UPDATE equipment_components
            SET is_active = 0, status = 'Removed', removed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id AND equipment_id = @equipmentId
            """, new { id = c.ComponentId, equipmentId = equipment.Id });
        await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_DELETE", "Equipment", equipment.Id,
            $"تم حذف المكوّن {component.Designation} من العتاد {equipment.InventoryNumber}", user.IpAddress);
        return $"تم حذف المكوّن «{component.Designation}» من الحزمة بنجاح";
    }
}

internal sealed class DetachComponentHandler(IDbSession db, ICurrentUser user, IAuditLog audit) : ICommandHandler<DetachComponentCommand, string>
{
    public async Task<string> HandleAsync(DetachComponentCommand c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        if (string.IsNullOrEmpty(c.ComponentId)) throw new BusinessRuleException("معرف المكوّن مطلوب", 400);
        var equipment = await ComponentData.EquipmentOfAsync(db, c.EquipmentId, c.ComponentId)
            ?? throw new BusinessRuleException("العتاد المطلوب غير موجود", 404);
        var component = await ComponentData.ComponentAsync(db, c.ComponentId) ?? throw new BusinessRuleException("المكوّن المطلوب غير موجود", 404);
        var reason = string.IsNullOrEmpty(c.Reason) ? null : c.Reason;
        await db.ExecuteAsync("""
            UPDATE equipment_components
            SET is_active = 0, status = 'Detached', detached_at = CURRENT_TIMESTAMP,
                original_equipment_id = COALESCE(original_equipment_id, @equipmentId),
                parent_lot_number = COALESCE(parent_lot_number, @lot),
                source_notes = CONCAT(COALESCE(source_notes, ''), ' | تم اقتطاعه من الحزمة: ', @reason),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { id = c.ComponentId, equipmentId = equipment.Id, lot = equipment.InventoryNumber, reason = reason ?? "اقتطاع مكوّن بالمخزن" });
        await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_DETACH", "Equipment", equipment.Id,
            $"تم اقتطاع المكوّن {component.Designation} (S/N: {(string.IsNullOrEmpty(component.SerialNumber) ? "بدون" : component.SerialNumber)}) من العتاد {equipment.InventoryNumber}. السبب: {reason ?? "اقتطاع بالمخزن"}",
            user.IpAddress);
        return $"تم اقتطاع المكوّن «{component.Designation}» بنجاح وإبقاؤه بالمخزن";
    }
}

internal sealed class TransferComponentHandler(IDbSession db, ICurrentUser user, IAuditLog audit) : ICommandHandler<TransferComponentCommand, string>
{
    public async Task<string> HandleAsync(TransferComponentCommand c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        if (string.IsNullOrEmpty(c.TargetEquipmentId) || string.IsNullOrEmpty(c.ComponentId))
        {
            throw new BusinessRuleException("معرف العتاد المستهدف والمكوّن مطلوبان", 400);
        }
        var source = await ComponentData.EquipmentOfAsync(db, c.SourceEquipmentId, c.ComponentId);
        var target = await ComponentData.EquipmentAsync(db, c.TargetEquipmentId);
        if (source is null) throw new BusinessRuleException("العتاد المصدر غير موجود", 404);
        if (target is null) throw new BusinessRuleException("العتاد المستهدف غير موجود", 404);
        var component = await ComponentData.ComponentAsync(db, c.ComponentId) ?? throw new BusinessRuleException("المكوّن المطلوب غير موجود", 404);

        var nextOrder = await ComponentData.NextSortOrderAsync(db, target.Id);
        await db.ExecuteAsync("""
            UPDATE equipment_components
            SET equipment_id = @targetId,
                original_equipment_id = COALESCE(original_equipment_id, @sourceId),
                parent_lot_number = COALESCE(parent_lot_number, @sourceLot),
                status = 'InLot', is_active = 1, sort_order = @nextOrder,
                source_notes = CONCAT(COALESCE(source_notes, ''), ' | تم نقله من العتاد ', @sourceLot, ' إلى ', @targetLot),
                notes = CONCAT(COALESCE(notes, ''), ' | منقول من ', @sourceLot),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { id = c.ComponentId, targetId = target.Id, sourceId = source.Id, sourceLot = source.InventoryNumber, targetLot = target.InventoryNumber, nextOrder });
        await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_TRANSFER", "Equipment", target.Id,
            $"تم نقل المكوّن {component.Designation} (S/N: {(string.IsNullOrEmpty(component.SerialNumber) ? "بدون" : component.SerialNumber)}) من العتاد {source.InventoryNumber} إلى العتاد {target.InventoryNumber}",
            user.IpAddress);
        return $"تم نقل المكوّن «{component.Designation}» إلى العتاد {target.InventoryNumber} بنجاح";
    }
}

internal sealed class ConvertComponentHandler(IDbSession db, ICurrentUser user, IAuditLog audit) : ICommandHandler<ConvertComponentCommand, string>
{
    public async Task<string> HandleAsync(ConvertComponentCommand c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        if (string.IsNullOrEmpty(c.ComponentId)) throw new BusinessRuleException("معرف المكوّن مطلوب", 400);
        var equipment = await ComponentData.EquipmentOfAsync(db, c.EquipmentId, c.ComponentId)
            ?? throw new BusinessRuleException("العتاد المطلوب غير موجود", 404);
        var component = await ComponentData.ComponentAsync(db, c.ComponentId) ?? throw new BusinessRuleException("المكوّن المطلوب غير موجود", 404);

        var categoryId = ComponentData.Clean(c.CategoryId) ?? ComponentData.Clean(component.CategoryId);
        if (categoryId is null)
        {
            if (component.ComponentType == "MONITOR")
            {
                categoryId = await db.QueryFirstOrDefaultAsync<string>(
                    "SELECT id FROM equipment_categories WHERE code = 'DISPLAYS' OR name LIKE '%شاش%' LIMIT 1");
            }
            categoryId ??= equipment.CategoryId;
        }

        var inventoryNumber = ComponentData.Clean(c.InventoryNumber);
        if (inventoryNumber is null)
        {
            var candidate = ComponentData.Clean(component.InventoryNumber);
            var taken = candidate is not null && await ComponentData.EquipmentByInventoryAsync(db, candidate) is not null;
            inventoryNumber = candidate is not null && !taken
                ? candidate
                : $"{equipment.InventoryNumber}-{(component.ComponentType == "MONITOR" ? "ECR" : "CMP")}-{ComponentData.RandomSuffix(4)}";
        }
        var newId = $"eq-{Guid.NewGuid()}";
        var parentLot = ComponentData.Clean(component.ParentLotNumber) ?? equipment.InventoryNumber;

        await db.ExecuteAsync("""
            INSERT INTO equipment (
              id, inventory_number, designation, category_id, brand, model, serial_number, accounting_unit_id, custodian_unit_id,
              location_id, technical_state, accounting_state, logistic_state, parent_lot_number, notes, metadata_json, created_at, updated_at)
            VALUES (@newId, @inventoryNumber, @designation, @categoryId, @brand, @model, @serial, @accountingUnitId, @custodianUnitId,
              @locationId, 'Functional', 'Registered', 'InStock', @parentLot, @notes, '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            """, new
        {
            newId,
            inventoryNumber,
            designation = ComponentData.Clean(c.Designation) ?? component.Designation,
            categoryId,
            brand = ComponentData.Clean(component.Brand) ?? ComponentData.Clean(equipment.Brand),
            model = ComponentData.Clean(component.Model) ?? ComponentData.Clean(equipment.Model),
            serial = ComponentData.Clean(component.SerialNumber),
            accountingUnitId = equipment.AccountingUnitId,
            custodianUnitId = equipment.CustodianUnitId,
            locationId = ComponentData.Clean(c.LocationId) ?? equipment.LocationId,
            parentLot,
            notes = $"مقتطع من الحزمة رقم {parentLot} (تحويل مكوّن إلى عتاد مستقل)",
        });
        await db.ExecuteAsync("""
            UPDATE equipment_components
            SET is_active = 0, status = 'ConvertedToAsset', detached_at = CURRENT_TIMESTAMP,
                source_notes = CONCAT(COALESCE(source_notes, ''), ' | تم تحويله إلى عتاد مستقل برقم جرد ', @inventoryNumber),
                parent_lot_number = COALESCE(parent_lot_number, @parentLot),
                original_equipment_id = COALESCE(original_equipment_id, @equipmentId),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { id = c.ComponentId, inventoryNumber, parentLot, equipmentId = equipment.Id });
        await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_CONVERT", "Equipment", newId,
            $"تم تحويل المكوّن {component.Designation} من العتاد {equipment.InventoryNumber} إلى عتاد مستقل رقم {inventoryNumber} (أصل الحزمة: {parentLot})",
            user.IpAddress);
        return $"تم تحويل المكوّن «{component.Designation}» إلى عتاد مستقل برقم جرد {inventoryNumber}";
    }
}

internal sealed partial class ReintegrateComponentHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<ReintegrateComponentCommand, string>
{
    [GeneratedRegex(@"تم تحويله إلى عتاد مستقل برقم جرد ([^\s|]+)")]
    private static partial Regex ConvertedInventory();

    public async Task<string> HandleAsync(ReintegrateComponentCommand c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        if (string.IsNullOrEmpty(c.ComponentId) && string.IsNullOrEmpty(c.StandaloneEquipmentId))
        {
            throw new BusinessRuleException("معرف المكوّن أو العتاد المستقل مطلوب", 400);
        }

        var standalone = string.IsNullOrEmpty(c.StandaloneEquipmentId) ? null : await ComponentData.EquipmentAsync(db, c.StandaloneEquipmentId);
        ComponentRow? component = null;
        if (!string.IsNullOrEmpty(c.ComponentId))
        {
            component = await ComponentData.ComponentAsync(db, c.ComponentId);
        }
        else if (standalone is not null)
        {
            component = await ComponentData.ComponentWhereAsync(db, """
                WHERE (inventory_number = @inventoryNumber
                   OR source_notes LIKE CONCAT('%', @inventoryNumber, '%')
                   OR (serial_number = @serial AND serial_number IS NOT NULL AND serial_number <> ''))
                ORDER BY updated_at DESC
                """, new { inventoryNumber = standalone.InventoryNumber, serial = standalone.SerialNumber ?? "___NONE___" });
        }
        if (component is null && standalone is null) throw new BusinessRuleException("المكوّن أو العتاد المطلوب غير موجود", 404);

        // Un composant converti retrouve son matériel autonome par le numéro inscrit dans source_notes.
        if (component is { Status: "ConvertedToAsset" } && standalone is null)
        {
            var match = ConvertedInventory().Match(component.SourceNotes ?? "");
            var assetInventory = match.Success ? match.Groups[1].Value : component.InventoryNumber;
            if (!string.IsNullOrEmpty(assetInventory)) standalone = await ComponentData.EquipmentByInventoryAsync(db, assetInventory);
            if (standalone is null && !string.IsNullOrEmpty(component.SerialNumber))
            {
                standalone = await db.QueryFirstOrDefaultAsync<EquipmentRow>("""
                    SELECT id, inventory_number, designation, category_id, brand, model, serial_number, accounting_unit_id,
                           custodian_unit_id, location_id, logistic_state, parent_lot_number, notes
                    FROM equipment WHERE serial_number = @serial AND parent_lot_number = @lot
                    """, new { serial = component.SerialNumber, lot = component.ParentLotNumber });
            }
        }

        if (standalone is not null && standalone.LogisticState is not ("InStock" or "Reintegrated"))
        {
            throw new BusinessRuleException(
                $"لا يمكن إعادة ضم هذا العتاد حالياً لأنه في وضعية ({standalone.LogisticState}). يجب إرجاعه واستلامه بالمخزن بسند استرجاع C12 أولاً.", 400);
        }

        var parentLotId = component?.OriginalEquipmentId;
        var parentLotNumber = ComponentData.Clean(component?.ParentLotNumber) ?? standalone?.ParentLotNumber;
        var parentLot = string.IsNullOrEmpty(parentLotId) ? null : await ComponentData.EquipmentByIdAsync(db, parentLotId);
        if (parentLot is null && !string.IsNullOrEmpty(parentLotNumber)) parentLot = await ComponentData.EquipmentByInventoryAsync(db, parentLotNumber);
        if (parentLot is null) throw new BusinessRuleException("الحزمة الأصلية (Lot) غير موجودة", 404);

        if (standalone is not null)
        {
            await db.ExecuteAsync("""
                UPDATE equipment
                SET logistic_state = 'Reintegrated', accounting_state = 'Archived',
                    notes = CONCAT(COALESCE(notes, ''), ' | ', @note), updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { id = standalone.Id, note = $"تمت إعادة لم الشمل وضمه كعنصر داخل الحزمة الأصلية {parentLot.InventoryNumber}" });
        }

        var nextOrder = await ComponentData.NextSortOrderAsync(db, parentLot.Id);
        if (component is not null)
        {
            await db.ExecuteAsync("""
                UPDATE equipment_components
                SET equipment_id = @lotId, is_active = 1, status = 'InLot', detached_at = NULL, sort_order = @nextOrder,
                    source_notes = CONCAT(COALESCE(source_notes, ''), ' | تم إعادة لم الشمل وإرجاعه للحزمة الأصلية بالمخزن: ', @reason),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { id = component.Id, lotId = parentLot.Id, nextOrder, reason = string.IsNullOrEmpty(c.Reason) ? "إعادة لم الشمل بالمخزن" : c.Reason });
        }
        else if (standalone is not null)
        {
            await db.ExecuteAsync("""
                INSERT INTO equipment_components (
                  id, equipment_id, component_type, designation, brand, model, serial_number, inventory_number, notes, sort_order,
                  is_active, original_equipment_id, parent_lot_number, status, source_notes, installed_at, created_at, updated_at)
                VALUES (@id, @lotId, 'OTHER', @designation, @brand, @model, @serial, @inventoryNumber, @notes, @nextOrder,
                  1, @lotId, @lot, 'InLot', 'تمت إعادة الضم من عتاد مستقل', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new
            {
                id = $"comp-{Guid.NewGuid()}",
                lotId = parentLot.Id,
                designation = standalone.Designation,
                brand = standalone.Brand,
                model = standalone.Model,
                serial = standalone.SerialNumber,
                inventoryNumber = standalone.InventoryNumber,
                notes = standalone.Notes,
                nextOrder,
                lot = parentLot.InventoryNumber,
            });
        }

        await audit.WriteAsync(user.UserId, "EQUIPMENT_COMPONENT_REINTEGRATE", "Equipment", parentLot.Id,
            $"تمت إعادة لم الشمل وضم المكوّن {component?.Designation ?? standalone?.Designation} إلى الحزمة الأصلية {parentLot.InventoryNumber}",
            user.IpAddress);
        return $"تمت إعادة لم الشمل وإرجاع المكوّن بنجاح إلى الحزمة الأصلية «{parentLot.InventoryNumber}»";
    }
}
