using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Import;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using static GEMI.SharedKernel.Import.ImportValues;

namespace GEMI.Modules.Consommables.Core.Features.Import;

/// <summary>
/// Centre d'importation, modèle « Stock » (import_consumables_stock de POST /api/import) : un article existant
/// (même code ou même désignation) voit son stock augmenté, sinon il est créé dans le magasin choisi.
/// </summary>
public sealed record ImportConsumablesStockCommand(
    IReadOnlyList<IReadOnlyDictionary<string, string>> Items, string? WarehouseId, string? ConfirmedDestinationKey = null)
    : ICommand<ImportCenterResult>;

internal sealed class ImportConsumablesStockHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<ImportConsumablesStockCommand, ImportCenterResult>
{
    private sealed class CategoryRow
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string? NameAr { get; set; }
        public string? NameFr { get; set; }
    }

    private sealed class WarehouseRow
    {
        public string Id { get; set; } = "";
        public string? Name { get; set; }
        public string? NameAr { get; set; }
        public string? NameFr { get; set; }
    }

    private sealed class ExistingRow
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string? Designation { get; set; }
    }

    public async Task<ImportCenterResult> HandleAsync(ImportConsumablesStockCommand body, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Consumables)) throw new BusinessRuleException("ليس لديك صلاحية استيراد المستهلكات", 403);

        var items = body.Items ?? [];
        if (items.Count == 0) throw new BusinessRuleException("الملف لا يحتوي على أسطر صالحة للمواد المستهلكة", 400);

        var warehouseId = Clean(body.WarehouseId) is { Length: > 0 } requested ? requested : "wh-cons-02";
        var destination = await db.QueryFirstOrDefaultAsync<WarehouseRow>(
            "SELECT id, name, name_ar, name_fr FROM warehouses WHERE id = @warehouseId AND is_active = 1", new { warehouseId })
            ?? throw new BusinessRuleException("المخزن المحدد غير متاح للاستيراد", 400);
        var destinationKey = $"consumables:{destination.Id}";
        if (body.ConfirmedDestinationKey != destinationKey)
        {
            return new ImportCenterResult("يجب أن يؤكد المسؤول المخزن المستلم قبل استيراد الملف",
                RequiresDestinationConfirmation: true, DestinationKey: destinationKey,
                DestinationNames: [First(destination.NameAr, destination.Name, destination.Id)], AffectedCount: items.Count);
        }

        var categories = (await db.QueryAsync<CategoryRow>("SELECT id, code, name_ar, name_fr FROM consumable_categories WHERE is_active = 1")).ToList();
        var existing = (await db.QueryAsync<ExistingRow>("SELECT id, code, designation FROM consumables")).ToList();
        var existingCodes = existing.Select(c => c.Code).ToList();

        var imported = 0;
        var updated = 0;
        foreach (var row in items)
        {
            var des = Field(row, "designation", "article");
            var code = Field(row, "consumable_code", "code");
            var qty = Math.Max(0, Number(Field(row, "quantity")));
            var minStock = Math.Max(0, Number(Field(row, "minimum_stock")));
            var uom = Field(row, "unit_of_measure") is { Length: > 0 } u ? u : "Unité";
            var notes = Field(row, "notes") is { Length: > 0 } n ? n : null;
            var rowCat = Resolve(Field(row, "category_code"), categories);
            if (des.Length == 0) continue;

            var match = existing.FirstOrDefault(c =>
                (code.Length > 0 && string.Equals(c.Code, code, StringComparison.OrdinalIgnoreCase))
                || string.Equals(c.Designation, des, StringComparison.OrdinalIgnoreCase));

            string consumableId;
            if (match is not null)
            {
                await db.ExecuteAsync("""
                    UPDATE consumables
                    SET designation = @des, stock_quantity = stock_quantity + @qty, minimum_stock = @minStock,
                        notes = COALESCE(@notes, notes), warehouse_id = @warehouseId, updated_at = CURRENT_TIMESTAMP
                    WHERE id = @id
                    """, new { des, qty, minStock, notes, warehouseId = destination.Id, id = match.Id });
                consumableId = match.Id;
                updated++;
            }
            else
            {
                if (code.Length == 0) code = ConsumableCode.SuggestNext(rowCat?.Code, existingCodes);
                existingCodes.Add(code);
                consumableId = NewId("cons");
                await db.ExecuteAsync("""
                    INSERT INTO consumables (id, code, designation, category_id, category, warehouse_id, unit_of_measure, stock_quantity, minimum_stock, notes)
                    VALUES (@consumableId, @code, @des, @categoryId, @categoryName, @warehouseId, @uom, @qty, @minStock, @notes)
                    """, new
                {
                    consumableId, code, des, categoryId = rowCat?.Id,
                    categoryName = rowCat is null ? null : First(rowCat.NameAr, rowCat.NameFr),
                    warehouseId = destination.Id, uom, qty, minStock, notes,
                });
                imported++;
            }

            if (qty > 0)
            {
                var receiptNotes = notes ?? "رصيد مستورد من ملف";
                await db.ExecuteAsync("""
                    INSERT INTO consumable_receipts (id, consumable_id, purchase_order_number, receipt_date, quantity, notes, actor_user_id)
                    VALUES (@id, @consumableId, '', @today, @qty, @receiptNotes, @userId)
                    """, new { id = NewId("rcpt"), consumableId, today = Today(), qty, receiptNotes, userId = user.UserId });
                await db.ExecuteAsync("""
                    INSERT INTO consumable_movements (id, consumable_id, movement_type, quantity, occurred_at, notes, actor_user_id)
                    VALUES (@id, @consumableId, 'RECEIPT', @qty, CURRENT_TIMESTAMP, @receiptNotes, @userId)
                    """, new { id = NewId("move"), consumableId, qty, receiptNotes, userId = user.UserId });
            }
        }

        await audit.WriteAsync(user.UserId, "IMPORT_CONSUMABLES_STOCK", "Consumables", null, new { imported, updated }, user.IpAddress);
        return new ImportCenterResult($"تم بنجاح استيراد {imported} مادة جديدة وتحديث مخزون {updated} مادة سابقة",
            Imported: imported, Updated: updated);
    }

    private static CategoryRow? Resolve(string value, IEnumerable<CategoryRow> categories)
    {
        if (value.Length == 0) return null;
        var lower = value.ToLowerInvariant();
        return categories.FirstOrDefault(c => c.Id == value
            || (c.Code is { } code && code.ToLowerInvariant() == lower)
            || (c.NameFr is { } fr && fr.ToLowerInvariant() == lower)
            || (c.NameAr is { } ar && ar == value));
    }

    private static string First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";
}
