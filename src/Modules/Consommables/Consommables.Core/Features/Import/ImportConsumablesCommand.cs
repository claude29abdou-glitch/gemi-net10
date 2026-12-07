using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Consommables.Core.Features.Import;

/// <summary>Ligne lue dans le fichier puis affichée en aperçu (ex-mapped de ConsumablesImportModal.jsx).</summary>
public sealed class ImportConsumableRow
{
    public string Code { get; set; } = "";
    public string Designation { get; set; } = "";
    public string CategoryId { get; set; } = "";
    public string CategoryCode { get; set; } = "";
    public string CategoryName { get; set; } = "—";
    public string UnitOfMeasure { get; set; } = "Unité";
    public decimal StockQuantity { get; set; }
    /// <summary>Faux quand la colonne quantité est vide : le stock d'un article existant n'est alors pas aligné.</summary>
    public bool QuantityKnown { get; set; } = true;
    public decimal MinimumStock { get; set; }
    public string Notes { get; set; } = "";
}

/// <summary>Lecture des colonnes du fichier (alias arabes et français), comme handleFileChange du modal d'origine.</summary>
public static class ConsumablesImportPreview
{
    private static string? FirstFilled(IReadOnlyDictionary<string, string> row, params string[] columns) =>
        columns.Select(c => row.TryGetValue(c, out var v) ? v : null).FirstOrDefault(v => v is not null && v.Trim().Length > 0);

    private static string Pick(IReadOnlyDictionary<string, string> row, params string[] columns) =>
        FirstFilled(row, columns) ?? "";

    private static decimal Number(string? value) =>
        decimal.TryParse((value ?? "").Trim(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var n) ? n : 0;

    public static List<ImportConsumableRow> Build(IReadOnlyList<Dictionary<string, string>> rawRows, IReadOnlyList<ConsumableCategoryRow> categories, bool isAr)
    {
        var mapped = new List<ImportConsumableRow>();
        foreach (var row in rawRows)
        {
            var code = Pick(row, "رمز المادة", "Code", "Code Article", "Ref");
            var designation = Pick(row, "التسمية", "Designation", "Désignation", "Nom", "Article");
            var categoryCode = Pick(row, "رمز الصنف", "الصنف", "Category", "Catégorie", "Categorie");
            var unit = FirstFilled(row, "وحدة القياس", "Unité", "Unite", "Unité de mesure") ?? "Unité";
            var quantityValue = FirstFilled(row, "الكمية الأولية", "الكمية", "Quantité", "Quantite", "Stock");
            var minimum = FirstFilled(row, "الحد الأدنى للتنبيه", "الحد الأدنى", "Stock minimum", "Seuil alerte") ?? "0";
            var notes = Pick(row, "ملاحظات", "Notes", "Observations");

            var category = categories.FirstOrDefault(c =>
                    c.Id == categoryCode
                    || string.Equals(c.Code, categoryCode, StringComparison.OrdinalIgnoreCase)
                    || c.NameAr == categoryCode
                    || (c.NameFr is not null && string.Equals(c.NameFr, categoryCode, StringComparison.OrdinalIgnoreCase)))
                ?? categories.FirstOrDefault();

            var item = new ImportConsumableRow
            {
                Code = code.Trim(),
                Designation = designation.Trim(),
                CategoryId = category?.Id ?? "",
                CategoryCode = category?.Code ?? "",
                CategoryName = category is null ? "—" : (isAr ? Or(category.NameAr, category.Code) : Or(category.NameFr, category.Code)),
                UnitOfMeasure = unit.Trim() is { Length: > 0 } u ? u : "Unité",
                StockQuantity = Math.Max(0, Number(quantityValue)),
                QuantityKnown = quantityValue is not null,
                MinimumStock = Math.Max(0, Number(minimum)),
                Notes = notes.Trim(),
            };
            if (item.Designation.Length > 0) mapped.Add(item);
        }
        return mapped;
    }

    private static string Or(string? value, string fallback) => string.IsNullOrEmpty(value) ? fallback : value;
}

/// <summary>POST /api/consumables/import.</summary>
public sealed record ImportConsumablesCommand(
    IReadOnlyList<ImportConsumableRow> Items, string? WarehouseId, string? PurchaseOrderNumber, string? SupplierName,
    string StockImportMode = "add", string? ConfirmedDestinationKey = null) : ICommand<ImportConsumablesResult>;

/// <summary>
/// Résultat. RequiresDestinationConfirmation : le responsable confirme le magasin récepteur (DestinationNames, AffectedCount)
/// puis relance l'import avec ConfirmedDestinationKey = DestinationKey.
/// </summary>
public sealed record ImportConsumablesResult(
    string Message, int ImportedCount = 0, int UpdatedCount = 0,
    bool RequiresDestinationConfirmation = false, string? DestinationKey = null, IReadOnlyList<string>? DestinationNames = null, int AffectedCount = 0);

internal sealed class ImportConsumablesHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<ImportConsumablesCommand, ImportConsumablesResult>
{
    private sealed class CategoryRow
    {
        public string Id { get; set; } = "";
        public string Code { get; set; } = "";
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
        public decimal StockQuantity { get; set; }
    }

    private static string Clean(string? value) => (value ?? "").Trim();

    private static string NewId(string prefix) => $"{prefix}-{Guid.NewGuid()}";

    public async Task<ImportConsumablesResult> HandleAsync(ImportConsumablesCommand body, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Consumables)) throw new BusinessRuleException("ليس لديك صلاحية استيراد المستهلكات", 403);
        var items = body.Items ?? [];
        var snapshotMode = body.StockImportMode == "snapshot";
        if (items.Count == 0) throw new BusinessRuleException("لم يتم العثور على مواد مستهلكة صالحة للاستيراد", 400);

        var categories = await db.QueryAsync<CategoryRow>("SELECT id, code, name_ar, name_fr FROM consumable_categories WHERE is_active = 1");
        var defaultCategory = categories.FirstOrDefault();
        var defaultWarehouse = await db.ExecuteScalarAsync<string>("SELECT id FROM warehouses WHERE id = 'wh-cons-02' AND is_active = 1");
        var requestedWarehouse = Clean(body.WarehouseId);
        var validWarehouse = requestedWarehouse.Length > 0
            ? await db.ExecuteScalarAsync<string>("SELECT id FROM warehouses WHERE id = @requestedWarehouse AND is_active = 1", new { requestedWarehouse })
            : null;
        if (requestedWarehouse.Length > 0 && validWarehouse is null) throw new BusinessRuleException("المخزن المحدد غير متاح", 400);
        var targetWarehouse = validWarehouse ?? defaultWarehouse
            ?? throw new BusinessRuleException("المخزن 2 غير متاح؛ يرجى تفعيله قبل الاستيراد", 400);

        // confirmImportDestination(body, 'consumables', [destination], items.length)
        var destination = await db.QueryFirstOrDefaultAsync<WarehouseRow>(
            "SELECT id, name, name_ar, name_fr FROM warehouses WHERE id = @targetWarehouse", new { targetWarehouse });
        var destinationKey = $"consumables:{targetWarehouse}";
        if (body.ConfirmedDestinationKey != destinationKey)
        {
            var name = destination is null ? targetWarehouse : (Clean(destination.NameAr) is { Length: > 0 } ar ? ar : destination.Name ?? targetWarehouse);
            return new ImportConsumablesResult("يجب أن يؤكد المسؤول المخزن المستلم قبل استيراد الملف",
                RequiresDestinationConfirmation: true, DestinationKey: destinationKey, DestinationNames: [name], AffectedCount: items.Count);
        }

        var imported = 0;
        var updated = 0;
        var existingCodes = (await db.QueryAsync<string?>("SELECT code FROM consumables")).ToList();
        var purchaseOrder = Clean(body.PurchaseOrderNumber);
        var supplier = Clean(body.SupplierName) is { Length: > 0 } s ? s : null;
        var today = DateTime.UtcNow.ToString("yyyy-MM-dd");

        foreach (var row in items)
        {
            var designation = Clean(row.Designation);
            if (designation.Length == 0) continue;

            var categoryInput = Clean(row.CategoryCode is { Length: > 0 } ? row.CategoryCode : row.CategoryId);
            var category = categories.FirstOrDefault(c =>
                    c.Id == categoryInput
                    || c.Code.Equals(categoryInput, StringComparison.OrdinalIgnoreCase)
                    || c.NameAr == categoryInput
                    || (c.NameFr is not null && c.NameFr.Equals(categoryInput, StringComparison.OrdinalIgnoreCase)))
                ?? defaultCategory;

            var code = Clean(row.Code).ToUpperInvariant();
            if (code.Length == 0) code = ConsumableCode.SuggestNext(category?.Code ?? "CONS", existingCodes);
            existingCodes.Add(code);

            var unit = Clean(row.UnitOfMeasure) is { Length: > 0 } u ? u : "Unité";
            var stockQuantity = Math.Max(0, row.StockQuantity);
            var quantityKnown = row.QuantityKnown;
            var minimum = Math.Max(0, row.MinimumStock);
            var notes = Clean(row.Notes) is { Length: > 0 } n ? n : null;

            var existing = await db.QueryFirstOrDefaultAsync<ExistingRow>(
                "SELECT id, stock_quantity FROM consumables WHERE code = @code", new { code });
            if (existing is not null)
            {
                await db.ExecuteAsync("""
                    UPDATE consumables SET designation = @designation, warehouse_id = @targetWarehouse, notes = COALESCE(@notes, notes),
                      updated_at = CURRENT_TIMESTAMP
                    WHERE id = @id
                    """, new { designation, targetWarehouse, notes, id = existing.Id });
                var alreadyImported = snapshotMode && notes is not null && await db.ExecuteScalarAsync<string>(
                    "SELECT id FROM consumable_receipts WHERE consumable_id = @id AND notes = @notes LIMIT 1", new { id = existing.Id, notes }) is not null;
                var receiptQuantity = quantityKnown && stockQuantity > 0 && !alreadyImported ? stockQuantity : 0;
                if (receiptQuantity > 0)
                {
                    if (!snapshotMode)
                    {
                        await db.ExecuteAsync(
                            "UPDATE consumables SET stock_quantity = stock_quantity + @stockQuantity, updated_at = CURRENT_TIMESTAMP WHERE id = @id",
                            new { stockQuantity, id = existing.Id });
                    }
                    await db.ExecuteAsync("""
                        INSERT INTO consumable_receipts (
                          id, consumable_id, purchase_order_number, supplier_name, receipt_date, quantity, notes, actor_user_id
                        ) VALUES (@receiptId, @id, @purchaseOrder, @supplier, @today, @receiptQuantity, @receiptNotes, @userId)
                        """, new
                    {
                        receiptId = NewId("rcpt"), id = existing.Id, purchaseOrder, supplier, today, receiptQuantity,
                        receiptNotes = notes ?? "استيراد جماعي وتزويد مخزون", userId = user.UserId,
                    });
                    await db.ExecuteAsync("""
                        INSERT INTO consumable_movements (
                          id, consumable_id, movement_type, quantity, occurred_at, reference_number, notes
                        ) VALUES (@moveId, @id, 'RECEIPT', @receiptQuantity, CURRENT_TIMESTAMP, @reference, @movementNotes)
                        """, new
                    {
                        moveId = NewId("move"), id = existing.Id, receiptQuantity,
                        reference = purchaseOrder.Length > 0 ? purchaseOrder : null,
                        movementNotes = notes ?? "استيراد رصيد عبر ملف",
                    });
                }
                if (snapshotMode && quantityKnown)
                {
                    await db.ExecuteAsync(
                        "UPDATE consumables SET stock_quantity = @stockQuantity, updated_at = CURRENT_TIMESTAMP WHERE id = @id",
                        new { stockQuantity, id = existing.Id });
                    var correction = stockQuantity - existing.StockQuantity - receiptQuantity;
                    if (correction != 0)
                    {
                        await db.ExecuteAsync("""
                            INSERT INTO consumable_movements (id, consumable_id, movement_type, quantity, occurred_at, notes)
                            VALUES (@moveId, @id, 'ADJUSTMENT', @correction, CURRENT_TIMESTAMP, 'تسوية رصيد وفق الجرد المستورد')
                            """, new { moveId = NewId("move"), id = existing.Id, correction });
                    }
                }
                updated += 1;
            }
            else
            {
                var newId = NewId("consumable");
                await db.ExecuteAsync("""
                    INSERT INTO consumables (
                      id, code, designation, category, category_id, warehouse_id, unit_of_measure,
                      stock_quantity, minimum_stock, notes, is_active
                    ) VALUES (@newId, @code, @designation, @category, @categoryId, @targetWarehouse, @unit, @stock, @minimum, @notes, 1)
                    """, new
                {
                    newId, code, designation,
                    category = category is null ? null : (Clean(category.NameAr) is { Length: > 0 } catAr ? catAr : category.Code),
                    categoryId = category?.Id,
                    targetWarehouse, unit,
                    stock = quantityKnown ? stockQuantity : 0,
                    minimum, notes,
                });
                if (quantityKnown && stockQuantity > 0)
                {
                    await db.ExecuteAsync("""
                        INSERT INTO consumable_receipts (
                          id, consumable_id, purchase_order_number, supplier_name, receipt_date, quantity, notes, actor_user_id
                        ) VALUES (@receiptId, @newId, @purchaseOrder, @supplier, @today, @stockQuantity, @receiptNotes, @userId)
                        """, new
                    {
                        receiptId = NewId("rcpt"), newId, purchaseOrder, supplier, today, stockQuantity,
                        receiptNotes = notes ?? "استيراد رصيد أولي", userId = user.UserId,
                    });
                    await db.ExecuteAsync("""
                        INSERT INTO consumable_movements (
                          id, consumable_id, movement_type, quantity, occurred_at, reference_number, notes
                        ) VALUES (@moveId, @newId, 'RECEIPT', @stockQuantity, CURRENT_TIMESTAMP, @reference, 'رصيد أولي عبر الاستيراد الجماعي')
                        """, new { moveId = NewId("move"), newId, stockQuantity, reference = purchaseOrder.Length > 0 ? purchaseOrder : null });
                }
                imported += 1;
            }
        }

        await audit.WriteAsync(user.UserId, "IMPORT_CONSUMABLES", "Consumable", "batch", new
        {
            imported, updated, totalRows = items.Count,
        });

        return new ImportConsumablesResult(
            $"تم بنجاح استيراد {imported} مادة مستهلكة جديدة وتحديث رصيد {updated} مادة قائمة.", imported, updated);
    }
}
