using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Consommables.Core.Features.Stock;

namespace GEMI.Modules.Consommables.Core.Api;

internal sealed partial class ConsommablesApi
{
    private sealed class ArticleRow
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string? Designation { get; set; }
    }

    private sealed class CategoryRef
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string? NameAr { get; set; }
        public string? NameFr { get; set; }
    }

    public async Task<PurchaseOrderLineResult> ReceivePurchaseOrderLineAsync(PurchaseOrderLineReceipt line)
    {
        var designation = line.Designation.Trim();
        var code = (line.Code ?? "").Trim();
        var categories = await db.QueryAsync<CategoryRef>("SELECT id, code, name_ar, name_fr FROM consumable_categories WHERE is_active = 1");
        var category = ResolveCategory(line.CategoryCode, categories);

        // Article existant (code ou désignation, sans tenir compte de la casse), sinon création dans le magasin choisi.
        var articles = (await db.QueryAsync<ArticleRow>("SELECT id, code, designation FROM consumables WHERE is_active = 1")).ToList();
        var article = articles.FirstOrDefault(c =>
            (code.Length > 0 && string.Equals(c.Code, code, StringComparison.OrdinalIgnoreCase))
            || string.Equals(c.Designation, designation, StringComparison.OrdinalIgnoreCase));
        if (article is null)
        {
            if (code.Length == 0) code = ConsumableCode.SuggestNext(category?.Code, articles.Select(a => a.Code));
            var id = $"cons-{Guid.NewGuid()}";
            await db.ExecuteAsync("""
                INSERT INTO consumables (id, code, designation, category_id, category, warehouse_id, unit_of_measure, metadata_json)
                VALUES (@id, @code, @designation, @categoryId, @categoryName, @warehouseId, @unit, @metadata)
                """, new
            {
                id, code, designation, categoryId = category?.Id,
                categoryName = category is null ? null : (string.IsNullOrEmpty(category.NameAr) ? category.NameFr : category.NameAr),
                warehouseId = line.WarehouseId, unit = line.UnitOfMeasure,
                metadata = string.IsNullOrEmpty(line.Brand) ? "{}" : System.Text.Json.JsonSerializer.Serialize(new { manufacturer = line.Brand }),
            });
            article = new ArticleRow { Id = id, Code = code, Designation = designation };
        }

        await db.ExecuteAsync("""
            INSERT INTO consumable_receipts (
              id, consumable_id, purchase_order_number, supplier_name, invoice_number,
              receipt_date, quantity, unit_price, vat_rate, discount_rate,
              total_excluding_tax, total_including_tax, notes, actor_user_id, acquisition_order_id)
            VALUES (@id, @consumableId, @orderNumber, @supplier, @invoice, @receiptDate, @quantity, @price, @vat, @discount,
              @ht, @ttc, @notes, @actor, @orderId)
            """, new
        {
            id = $"rec-{Guid.NewGuid()}", consumableId = article.Id, orderNumber = line.OrderNumber, supplier = line.SupplierName,
            invoice = line.InvoiceNumber, receiptDate = line.ReceiptDate, quantity = line.Quantity, price = line.UnitPrice,
            vat = line.VatRate, discount = line.DiscountRate, ht = line.TotalExcludingTax, ttc = line.TotalIncludingTax,
            notes = $"استيراد سند الطلب رقم {line.OrderNumber}", actor = line.ActorUserId, orderId = line.AcquisitionOrderId,
        });
        await db.ExecuteAsync(
            "UPDATE consumables SET stock_quantity = stock_quantity + @quantity, updated_at = CURRENT_TIMESTAMP WHERE id = @id",
            new { quantity = line.Quantity, id = article.Id });
        await db.ExecuteAsync("""
            INSERT INTO consumable_movements (
              id, consumable_id, movement_type, quantity, reference_number, occurred_at, notes, actor_user_id)
            VALUES (@id, @consumableId, 'ACQUISITION', @quantity, @orderNumber, @receiptDate, @notes, @actor)
            """, new
        {
            id = $"cmov-{Guid.NewGuid()}", consumableId = article.Id, quantity = line.Quantity, orderNumber = line.OrderNumber,
            receiptDate = line.ReceiptDate, notes = $"استيراد سند طلب {line.OrderNumber} - المورد: {line.SupplierName}", actor = line.ActorUserId,
        });
        return new PurchaseOrderLineResult(article.Id, category?.Id);
    }

    /// <summary>resolveCategory : id, code, nom français (sans casse) ou nom arabe exact.</summary>
    private static CategoryRef? ResolveCategory(string? value, IEnumerable<CategoryRef> categories)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var lower = value.Trim().ToLowerInvariant();
        var clean = value.Trim();
        return categories.FirstOrDefault(c => c.Id == value
            || (c.Code is { } code && code.ToLowerInvariant() == lower)
            || (c.NameFr is { } fr && fr.ToLowerInvariant() == lower)
            || (c.NameAr is { } ar && ar == clean));
    }
}
