using System.Text.Json.Nodes;
using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Json;

namespace GEMI.Modules.Consommables.Core.Api;

/// <summary>
/// Entrées de consommables de la page Acquisitions (app/api/acquisitions/route.js) : accessoires d'un bon de sortie
/// et bons de commande (reçus, stock, mouvements « ACQUISITION »).
/// </summary>
internal sealed partial class ConsommablesApi
{
    private sealed class AcqArticleRow
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string Designation { get; set; } = "";
        public string? CategoryId { get; set; }
        public string? MetadataJson { get; set; }
    }

    private sealed class AcqCategoryRow
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string? NameAr { get; set; }
        public string? NameFr { get; set; }
    }

    public async Task<AcquisitionArticle> ResolveAcquisitionArticleAsync(AcquisitionArticleRequest line)
    {
        const string Columns = "SELECT id, code, designation, category_id, metadata_json FROM consumables";
        if (!string.IsNullOrEmpty(line.ConsumableId))
        {
            var article = await db.QueryFirstOrDefaultAsync<AcqArticleRow>($"{Columns} WHERE id = @id AND is_active = 1", new { id = line.ConsumableId })
                ?? throw new BusinessRuleException("مادة مستهلكة غير موجودة", 400);
            await UpdateArticleAsync(article, line.CategoryId ?? article.CategoryId, line.Metadata, line.Brand, line.UnitOfMeasure);
            return new AcquisitionArticle(article.Id, article.Code, article.Designation, line.CategoryId ?? article.CategoryId, false);
        }

        var existing = await db.QueryFirstOrDefaultAsync<AcqArticleRow>(
            $"{Columns} WHERE is_active = 1 AND LOWER(LTRIM(RTRIM(designation))) = LOWER(LTRIM(RTRIM(@designation))) LIMIT 1",
            new { designation = line.Designation });
        if (existing is not null)
        {
            await UpdateArticleAsync(existing, line.CategoryId, line.Metadata, line.Brand, line.UnitOfMeasure);
            return new AcquisitionArticle(existing.Id, existing.Code, existing.Designation, line.CategoryId ?? existing.CategoryId, false);
        }

        // createConsumableArticle : nouvel article du magasin des consommables, code suivant de sa catégorie.
        var codes = await db.QueryAsync<string>("SELECT code FROM consumables");
        var category = string.IsNullOrEmpty(line.CategoryId) ? null : await db.QueryFirstOrDefaultAsync<AcqCategoryRow>(
            "SELECT id, code, name_ar, name_fr FROM consumable_categories WHERE id = @id", new { id = line.CategoryId });
        var code = ConsumableCode.SuggestNext(category?.Code, codes);
        var id = $"consumable-{Guid.NewGuid()}";
        var metadata = MergeMetadata(new JsonObject(), line.Metadata, line.Brand);
        await db.ExecuteAsync("""
            INSERT INTO consumables (id, code, designation, category_id, category, warehouse_id, unit_of_measure, metadata_json)
            VALUES (@id, @code, @designation, @categoryId, @categoryName, 'wh-cons-02', @unit, @metadata)
            """, new
        {
            id, code, designation = line.Designation, categoryId = category?.Id,
            categoryName = category is null ? null : (string.IsNullOrEmpty(category.NameAr) ? category.NameFr : category.NameAr),
            unit = string.IsNullOrWhiteSpace(line.UnitOfMeasure) ? "Unité" : line.UnitOfMeasure, metadata = JsonText.Write(metadata),
        });
        return new AcquisitionArticle(id, code, line.Designation, category?.Id, true);
    }

    public async Task RecordAcquisitionEntryAsync(ConsumableAcquisitionEntry e)
    {
        await db.ExecuteAsync(
            "UPDATE consumables SET stock_quantity = stock_quantity + @Quantity, updated_at = CURRENT_TIMESTAMP WHERE id = @ConsumableId", e);
        await db.ExecuteAsync("""
            INSERT INTO consumable_movements (
              id, consumable_id, document_id, movement_type, quantity, organizational_unit_id,
              reference_number, occurred_at, notes, actor_user_id)
            VALUES (@id, @ConsumableId, @DocumentId, 'ACQUISITION', @Quantity, @UnitId, @ReferenceNumber, @OccurredAt, @Notes, @ActorUserId)
            """, new
        {
            id = $"cons-movement-{Guid.NewGuid()}", e.ConsumableId, e.DocumentId, e.Quantity, e.UnitId, e.ReferenceNumber,
            e.OccurredAt, e.Notes, e.ActorUserId,
        });
    }

    public async Task AdjustAcquisitionEntryAsync(string movementId, string consumableId, decimal newQuantity, decimal difference, string designation)
    {
        var stock = await db.ExecuteScalarAsync<decimal?>("SELECT stock_quantity FROM consumables WHERE id = @consumableId", new { consumableId }) ?? 0;
        if (stock + difference < 0)
        {
            throw new BusinessRuleException($"Stock déjà utilisé : impossible de réduire {designation} de {-difference}", 409);
        }
        await db.ExecuteAsync(
            "UPDATE consumables SET stock_quantity = stock_quantity + @difference, updated_at = CURRENT_TIMESTAMP WHERE id = @consumableId",
            new { difference, consumableId });
        if (newQuantity == 0) await db.ExecuteAsync("DELETE FROM consumable_movements WHERE id = @movementId", new { movementId });
        else await db.ExecuteAsync("UPDATE consumable_movements SET quantity = @newQuantity WHERE id = @movementId", new { newQuantity, movementId });
    }

    public Task UpdateDocumentEntriesReferenceAsync(string documentId, string referenceNumber, string occurredAt) => db.ExecuteAsync(
        "UPDATE consumable_movements SET reference_number = @referenceNumber, occurred_at = @occurredAt WHERE document_id = @documentId",
        new { documentId, referenceNumber, occurredAt });

    public async Task RecordPurchaseReceiptAsync(PurchaseReceiptEntry r)
    {
        await db.ExecuteAsync("""
            INSERT INTO consumable_receipts (
              id, consumable_id, purchase_order_number, supplier_name, invoice_number,
              receipt_date, quantity, unit_price, vat_rate, discount_rate,
              total_excluding_tax, total_including_tax, notes, actor_user_id, acquisition_order_id)
            VALUES (@id, @ConsumableId, @OrderNumber, @SupplierName, @InvoiceNumber, @ReceiptDate, @Quantity, @UnitPrice, @VatRate,
              @DiscountRate, @TotalExcludingTax, @TotalIncludingTax, @Notes, @ActorUserId, @AcquisitionOrderId)
            """, new
        {
            id = $"cons-receipt-{Guid.NewGuid()}", r.ConsumableId, r.OrderNumber, r.SupplierName, r.InvoiceNumber, r.ReceiptDate,
            r.Quantity, r.UnitPrice, r.VatRate, r.DiscountRate, r.TotalExcludingTax, r.TotalIncludingTax, r.Notes, r.ActorUserId,
            r.AcquisitionOrderId,
        });
        await db.ExecuteAsync(
            "UPDATE consumables SET stock_quantity = stock_quantity + @Quantity, updated_at = CURRENT_TIMESTAMP WHERE id = @ConsumableId", r);
        await db.ExecuteAsync("""
            INSERT INTO consumable_movements (
              id, consumable_id, movement_type, quantity, reference_number, occurred_at, notes, actor_user_id)
            VALUES (@id, @ConsumableId, 'ACQUISITION', @Quantity, @OrderNumber, @ReceiptDate, @notes, @ActorUserId)
            """, new
        {
            id = $"cons-movement-{Guid.NewGuid()}", r.ConsumableId, r.Quantity, r.OrderNumber, r.ReceiptDate,
            notes = $"سند الطلب رقم {r.OrderNumber}", r.ActorUserId,
        });
    }

    public async Task<bool> LinkReceiptToOrderAsync(ReceiptLink l) => await db.ExecuteAsync("""
        UPDATE consumable_receipts SET acquisition_order_id = @OrderId, purchase_order_number = @OrderNumber,
          supplier_name = @SupplierName, invoice_number = @InvoiceNumber, unit_price = @UnitPrice, vat_rate = @VatRate,
          discount_rate = @DiscountRate, total_excluding_tax = @TotalExcludingTax, total_including_tax = @TotalIncludingTax
        WHERE id = @ReceiptId AND acquisition_order_id IS NULL AND purchase_order_number = ''
        """, l) == 1;

    public Task UpdateOrderReceiptsAsync(OrderReceiptsUpdate u) => u.LinkedExistingStock
        ? db.ExecuteAsync("""
            UPDATE consumable_receipts SET purchase_order_number = @OrderNumber, supplier_name = @SupplierName,
              invoice_number = @InvoiceNumber, vat_rate = @VatRate, discount_rate = @DiscountRate
            WHERE acquisition_order_id = @OrderId
            """, u)
        : db.ExecuteAsync("""
            UPDATE consumable_receipts
            SET purchase_order_number = @OrderNumber, supplier_name = @SupplierName, invoice_number = @InvoiceNumber,
                receipt_date = @ReceiptDate, vat_rate = @VatRate, discount_rate = @DiscountRate, notes = @Notes
            WHERE acquisition_order_id = @OrderId
            """, u);

    public async Task<bool> UpdateLinkedReceiptPriceAsync(string receiptId, string orderId, decimal unitPrice, decimal vatRate, decimal discountRate)
    {
        var quantity = await db.ExecuteScalarAsync<decimal?>(
            "SELECT quantity FROM consumable_receipts WHERE id = @receiptId AND acquisition_order_id = @orderId", new { receiptId, orderId });
        if (quantity is null) return false;
        var ht = quantity.Value * unitPrice * (1 - discountRate / 100);
        var ttc = ht * (1 + vatRate / 100);
        await db.ExecuteAsync("""
            UPDATE consumable_receipts SET unit_price = @unitPrice, vat_rate = @vatRate, discount_rate = @discountRate,
              total_excluding_tax = @ht, total_including_tax = @ttc
            WHERE id = @receiptId AND acquisition_order_id = @orderId
            """, new { unitPrice, vatRate, discountRate, ht = Round2(ht), ttc = Round2(ttc), receiptId, orderId });
        return true;
    }

    public async Task UpdateArticleDetailsAsync(string consumableId, string? categoryId, IReadOnlyDictionary<string, string>? metadata, string? unitOfMeasure)
    {
        var article = await db.QueryFirstOrDefaultAsync<AcqArticleRow>(
            "SELECT id, code, designation, category_id, metadata_json FROM consumables WHERE id = @consumableId", new { consumableId });
        if (article is null) return;
        var merged = EquipmentCatalog.ParseJsonObject(article.MetadataJson);
        foreach (var (key, value) in metadata ?? new Dictionary<string, string>()) merged[key] = value;
        await db.ExecuteAsync("""
            UPDATE consumables
            SET category_id = COALESCE(@categoryId, category_id), metadata_json = @metadata,
                unit_of_measure = COALESCE(@unit, unit_of_measure), updated_at = CURRENT_TIMESTAMP
            WHERE id = @consumableId
            """, new
        {
            categoryId = string.IsNullOrEmpty(categoryId) ? null : categoryId, metadata = JsonText.Write(merged),
            unit = string.IsNullOrWhiteSpace(unitOfMeasure) ? null : unitOfMeasure, consumableId,
        });
    }

    public Task RenameOrderMovementsAsync(string previousReference, string referenceNumber, string occurredAt) => db.ExecuteAsync("""
        UPDATE consumable_movements
        SET reference_number = @referenceNumber, occurred_at = @occurredAt
        WHERE reference_number = @previousReference OR notes LIKE @pattern
        """, new { referenceNumber, occurredAt, previousReference, pattern = $"%سند الطلب رقم {previousReference}%" });

    /// <summary>Catégorie, caractéristiques (fusionnées, la marque devenant « manufacturer ») et unité de l'article.</summary>
    private Task UpdateArticleAsync(AcqArticleRow article, string? categoryId, IReadOnlyDictionary<string, string>? metadata, string? brand, string? unitOfMeasure)
    {
        var merged = MergeMetadata(EquipmentCatalog.ParseJsonObject(article.MetadataJson), metadata, brand);
        return db.ExecuteAsync("""
            UPDATE consumables
            SET category_id = COALESCE(@categoryId, category_id), metadata_json = @metadata,
                unit_of_measure = COALESCE(@unit, unit_of_measure), updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new
        {
            categoryId = string.IsNullOrEmpty(categoryId) ? null : categoryId, metadata = JsonText.Write(merged),
            unit = string.IsNullOrWhiteSpace(unitOfMeasure) ? null : unitOfMeasure, id = article.Id,
        });
    }

    private static JsonObject MergeMetadata(JsonObject existing, IReadOnlyDictionary<string, string>? metadata, string? brand)
    {
        foreach (var (key, value) in metadata ?? new Dictionary<string, string>()) existing[key] = value;
        var manufacturer = existing["manufacturer"] is JsonValue v && v.TryGetValue<string>(out var text) ? text : null;
        if (!string.IsNullOrWhiteSpace(brand) && string.IsNullOrEmpty(manufacturer)) existing["manufacturer"] = brand.Trim();
        return existing;
    }

    private static decimal Round2(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);
}
