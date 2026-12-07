using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Equipements.Core.Features.Registry;

/// <summary>Ligne de l'éditeur de composants (EquipmentComponentsEditor).</summary>
public sealed class ComponentForm
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string ComponentType { get; set; } = "OTHER";
    public string? CategoryId { get; set; }
    public string Designation { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Notes { get; set; } = "";

    public static ComponentForm From(EquipmentComponentDto c) => new()
    {
        Id = c.Id,
        ComponentType = c.ComponentType ?? "OTHER",
        CategoryId = c.CategoryId,
        Designation = c.Designation ?? "",
        Brand = c.Brand ?? "",
        Model = c.Model ?? "",
        SerialNumber = c.SerialNumber ?? "",
        InventoryNumber = c.InventoryNumber ?? "",
        Notes = c.Notes ?? "",
    };
}

/// <summary>Formulaire « Modifier les détails du matériel » (editForm de app/equipment/page.jsx).</summary>
public sealed class EquipmentInfoForm
{
    public string Designation { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string TechnicalState { get; set; } = "";
    public string Notes { get; set; } = "";
    /// <summary>metadata_json d'origine (non modifiable dans cette fenêtre, réenregistré nettoyé).</summary>
    public string? MetadataJson { get; set; }
    public List<ComponentForm> Components { get; set; } = [];
}

/// <summary>PUT /api/equipment action « update_info ».</summary>
public sealed record UpdateEquipmentInfoCommand(string EquipmentId, DateTime? ExpectedUpdatedAt, EquipmentInfoForm Form) : ICommand<string>;

internal sealed class UpdateEquipmentInfoHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<UpdateEquipmentInfoCommand, string>
{
    private sealed record EquipmentRow(string Id, string InventoryNumber, string? Designation, string CategoryId, string TechnicalState, DateTime UpdatedAt);

    private sealed record SerialRow(string? SerialNumber, string? Designation, string? ComponentType);

    public async Task<string> HandleAsync(UpdateEquipmentInfoCommand command, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);
        var f = command.Form;
        var equipment = await db.QueryFirstOrDefaultAsync<EquipmentRow>("""
            SELECT id, inventory_number, designation, category_id, technical_state, updated_at
            FROM equipment WHERE id = @id OR inventory_number = @id
            """, new { id = command.EquipmentId })
            ?? throw new BusinessRuleException("العتاد المطلوب غير موجود", 404);
        if (command.ExpectedUpdatedAt is { } expected && expected != equipment.UpdatedAt)
        {
            throw new BusinessRuleException("Cet élément a été modifié par un autre utilisateur depuis son ouverture. Fermez la fenêtre, actualisez la page puis refaites vos modifications. / تم تعديل هذا العنصر من طرف مستخدم آخر منذ فتحه. أغلق النافذة وحدّث الصفحة ثم أعد التعديل.", 409);
        }
        if (string.IsNullOrWhiteSpace(f.Designation)) throw new BusinessRuleException("التسمية مطلوبة", 400);
        var id = equipment.Id;

        var category = await db.QueryFirstOrDefaultAsync<(string Code, string? MetadataSchema)>(
            "SELECT code, metadata_schema FROM equipment_categories WHERE id = @id", new { id = equipment.CategoryId });
        var fields = EquipmentCatalog.MetadataFieldsFor(category.Code, category.MetadataSchema);
        var savedMetadata = EquipmentCatalog.CleanMetadata(EquipmentCatalog.ParseJsonObject(f.MetadataJson), fields);

        var saved = ComponentRules.Clean(f.Components);

        // Numéros de série : uniques entre le matériel et ses composants, puis dans tout le parc.
        var serialValues = new[] { (Type: (string?)null, Designation: f.Designation, Serial: (f.SerialNumber ?? "").Trim()) }
            .Concat(saved.Select(c => (Type: (string?)c.ComponentType, c.Designation, Serial: c.SerialNumber)))
            .Where(x => x.Serial.Length > 0 && !EquipmentCatalog.AllowsRepeatedAccessoryNumber(x.Type, x.Designation))
            .Select(x => x.Serial)
            .ToList();
        if (serialValues.Select(s => s.ToUpperInvariant()).Distinct().Count() != serialValues.Count)
        {
            throw new BusinessRuleException("يوجد رقم تسلسلي مكرر بين الجهاز الرئيسي ومكوّناته", 409);
        }
        var existing = (await db.QueryAsync<SerialRow>("""
            SELECT serial_number, designation, NULL AS component_type FROM equipment
            WHERE id <> @id AND serial_number IS NOT NULL AND LTRIM(RTRIM(serial_number)) <> ''
            UNION ALL
            SELECT serial_number, designation, component_type FROM equipment_components
            WHERE equipment_id <> @id AND is_active = 1 AND serial_number IS NOT NULL AND LTRIM(RTRIM(serial_number)) <> ''
            """, new { id }))
            .Where(r => !EquipmentCatalog.AllowsRepeatedAccessoryNumber(r.ComponentType, r.Designation))
            .Select(r => r.SerialNumber!.Trim().ToUpperInvariant())
            .ToHashSet();
        var duplicate = serialValues.FirstOrDefault(s => existing.Contains(s.ToUpperInvariant()));
        if (duplicate is not null) throw new BusinessRuleException($"الرقم التسلسلي {duplicate} مسجل لعتاد أو مكوّن آخر", 409);

        var existingComponentIds = (await db.QueryAsync<string>(
            "SELECT id FROM equipment_components WHERE equipment_id = @id", new { id })).ToHashSet();

        await db.ExecuteAsync("""
            UPDATE equipment
            SET designation = @designation, brand = @brand, model = @model, serial_number = @serial, technical_state = @state,
                notes = @notes, metadata_json = @metadata, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new
        {
            id,
            designation = f.Designation.Trim(),
            brand = Nullable(f.Brand),
            model = Nullable(f.Model),
            serial = Nullable(f.SerialNumber),
            state = string.IsNullOrEmpty(f.TechnicalState) ? equipment.TechnicalState : f.TechnicalState,
            notes = Nullable(f.Notes),
            metadata = JsonText.Write(savedMetadata),
        });

        await db.ExecuteAsync("""
            UPDATE equipment_components
            SET is_active = 0, removed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE equipment_id = @id AND is_active = 1
            """, new { id });

        var defaults = await ComponentRules.LoadDefaultCategoriesAsync(db);

        for (var index = 0; index < saved.Count; index++)
        {
            var component = saved[index];
            var sortOrder = component.SortOrder;
            var inventoryNumber = component.InventoryNumber.Length > 0
                ? component.InventoryNumber
                : $"{equipment.InventoryNumber}/{(sortOrder == 0 ? index + 1 : sortOrder).ToString().PadLeft(2, '0')}";
            var categoryId = ComponentRules.CategoryFor(component, defaults, equipment.CategoryId);

            var values = new
            {
                cid = component.Id,
                id,
                type = component.ComponentType,
                designation = component.Designation,
                categoryId,
                brand = Nullable(component.Brand),
                model = Nullable(component.Model),
                serial = Nullable(component.SerialNumber),
                inventoryNumber,
                notes = Nullable(component.Notes),
                sortOrder,
                lot = equipment.InventoryNumber,
                newId = $"cmp-{Guid.NewGuid()}",
            };
            if (component.Id.Length > 0 && existingComponentIds.Contains(component.Id))
            {
                await db.ExecuteAsync("""
                    UPDATE equipment_components
                    SET component_type = @type, designation = @designation, category_id = @categoryId, brand = @brand, model = @model,
                        serial_number = @serial, inventory_number = @inventoryNumber, notes = @notes, sort_order = @sortOrder,
                        is_active = 1, removed_at = NULL, updated_at = CURRENT_TIMESTAMP
                    WHERE id = @cid AND equipment_id = @id
                    """, values);
            }
            else
            {
                await db.ExecuteAsync("""
                    INSERT INTO equipment_components (
                      id, equipment_id, component_type, designation, brand, model, serial_number, inventory_number,
                      category_id, notes, sort_order, original_equipment_id, parent_lot_number, status, is_active,
                      installed_at, created_at, updated_at)
                    VALUES (@newId, @id, @type, @designation, @brand, @model, @serial, @inventoryNumber,
                      @categoryId, @notes, @sortOrder, @id, @lot, 'InLot', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """, values);
            }
        }

        await audit.WriteAsync(user.UserId, "EQUIPMENT_INFO_UPDATE", "Equipment", id,
            $"تحديث بيانات {equipment.InventoryNumber} ومكوّناته ({saved.Count})", user.IpAddress);
        return $"تم تحديث بيانات العتاد و{saved.Count} مكوّنًا بنجاح";
    }

    private static string? Nullable(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
