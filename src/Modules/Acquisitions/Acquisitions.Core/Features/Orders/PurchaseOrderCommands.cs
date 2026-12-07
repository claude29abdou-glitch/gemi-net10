using System.Text.Json.Nodes;
using GEMI.Modules.Consommables.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using static GEMI.Modules.Acquisitions.Core.Features.Orders.AcquisitionSupport;

namespace GEMI.Modules.Acquisitions.Core.Features.Orders;

/// <summary>
/// Bon de commande de consommables (save_consumable_order) : lignes quantité × prix, TVA et remise du document.
/// L'enregistrement crée les reçus et augmente le stock ; un bon peut aussi être rattaché à des reçus déjà importés.
/// </summary>
public sealed record SavePurchaseOrderCommand(PurchaseOrderForm Form) : ICommand<AcquisitionResult>;

internal sealed class PurchaseOrderHandler(IDbSession db, ICurrentUser user, IAuditLog audit, IConsommablesApi consumables)
    : ICommandHandler<SavePurchaseOrderCommand, AcquisitionResult>
{
    private sealed class ReceiptRow
    {
        public string Id { get; set; } = "";
        public string ConsumableId { get; set; } = "";
        public decimal Quantity { get; set; }
        public string? Designation { get; set; }
        public string? CategoryId { get; set; }
    }

    private sealed record PurchaseLine(
        string? Id, string Designation, int Quantity, decimal UnitPrice, string? ConsumableId, string? SourceReceiptId,
        string? CategoryId, string? Brand, string UnitOfMeasure, Dictionary<string, string> Metadata);

    public async Task<AcquisitionResult> HandleAsync(SavePurchaseOrderCommand command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Consumables);
        var f = command.Form;
        var referenceNumber = Clean(f.ReferenceNumber);
        var lines = f.Lines.Select(line =>
        {
            var metadata = line.Metadata.Where(kv => !string.IsNullOrEmpty(kv.Key)).ToDictionary(kv => kv.Key, kv => kv.Value ?? "");
            var brand = NullIfEmpty(line.Brand) ?? NullIfEmpty(metadata.GetValueOrDefault("manufacturer"));
            return new PurchaseLine(NullIfEmpty(line.Id), Clean(line.Designation), (int)Math.Max(0, Math.Floor(line.Quantity)),
                Math.Max(0, line.UnitPrice), NullIfEmpty(line.ConsumableId), NullIfEmpty(line.SourceReceiptId), NullIfEmpty(line.CategoryId),
                brand, NullIfEmpty(line.UnitOfMeasure) ?? "Unité", metadata);
        }).Where(l => (l.Designation.Length > 0 || l.ConsumableId is not null || l.CategoryId is not null) && l.Quantity > 0).ToList();
        if (referenceNumber.Length == 0) throw new BusinessRuleException("رقم سند الطلب (Bon de commande) إجباري", 400);

        var existingId = Clean(f.Id);
        var vatRate = Math.Min(100, Math.Max(0, f.VatRate));
        var discountRate = Math.Min(100, Math.Max(0, f.DiscountRate));
        var receiptDate = Clean(f.ReferenceDate) is { Length: > 0 } d ? d : Today();
        var supplierName = NullIfEmpty(f.SupplierName);
        var invoiceNumber = NullIfEmpty(f.InvoiceNumber);
        var notes = NullIfEmpty(f.Notes);

        if (f.ExistingStockMode && existingId.Length == 0)
        {
            return await LinkExistingStockAsync(f, referenceNumber, receiptDate, vatRate, discountRate, supplierName, invoiceNumber, notes);
        }
        if (existingId.Length > 0)
        {
            return await UpdateAsync(existingId, lines, referenceNumber, receiptDate, vatRate, discountRate, supplierName, invoiceNumber, notes);
        }

        if (lines.Count == 0) throw new BusinessRuleException("أضف سطراً واحداً على الأقل (المادة والكمية)", 400);
        var id = $"acq-{Guid.NewGuid()}";
        await db.ExecuteAsync("""
            INSERT INTO acquisition_orders (
              id, kind, reference_number, reference_date, supplier_name, invoice_number,
              vat_rate, discount_rate, status, received_at, notes, created_by)
            VALUES (@id, 'consumable', @referenceNumber, @receiptDate, @supplierName, @invoiceNumber,
              @vatRate, @discountRate, 'Received', @receiptDate, @notes, @userId)
            """, new { id, referenceNumber, receiptDate, supplierName, invoiceNumber, vatRate, discountRate, notes, userId = user.UserId });

        decimal totalGross = 0, totalHt = 0, totalTtc = 0;
        for (var index = 0; index < lines.Count; index++)
        {
            var line = lines[index];
            var article = await consumables.ResolveAcquisitionArticleAsync(new AcquisitionArticleRequest(
                line.ConsumableId, line.Designation, line.CategoryId, line.Brand, line.UnitOfMeasure, line.Metadata));
            if (article.Created)
            {
                await audit.WriteAsync(user.UserId, "CREATE_CONSUMABLE", "Consumable", article.Id,
                    new { code = article.Code, designation = article.Designation, source = "acquisition" }, user.IpAddress);
            }
            var gross = line.Quantity * line.UnitPrice;
            var ht = gross * (1 - discountRate / 100);
            var ttc = ht * (1 + vatRate / 100);
            totalGross += gross;
            totalHt += ht;
            totalTtc += ttc;

            await db.ExecuteAsync("""
                INSERT INTO acquisition_order_lines (
                  id, order_id, line_order, designation, quantity, quantity_received, unit_price,
                  consumable_id, category_id, brand, metadata_json)
                VALUES (@lineId, @id, @lineOrder, @designation, @quantity, @quantity, @unitPrice, @consumableId, @categoryId, @brand, @metadata)
                """, new
            {
                lineId = $"acql-{Guid.NewGuid()}", id, lineOrder = index + 1,
                designation = line.Designation.Length > 0 ? line.Designation : article.Designation, quantity = line.Quantity,
                unitPrice = line.UnitPrice, consumableId = article.Id, categoryId = line.CategoryId ?? article.CategoryId,
                brand = line.Brand, metadata = MetadataJson(line),
            });
            await consumables.RecordPurchaseReceiptAsync(new PurchaseReceiptEntry(
                article.Id, referenceNumber, supplierName, invoiceNumber, receiptDate, line.Quantity, line.UnitPrice, vatRate, discountRate,
                Round2(ht), Round2(ttc), notes, user.UserId, id));
        }

        await audit.WriteAsync(user.UserId, "RECEIVE_PURCHASE_ORDER", "AcquisitionOrder", id, new
        {
            reference_number = referenceNumber, lines = lines.Count, vatRate, discountRate, total_ttc = Round2(totalTtc),
        }, user.IpAddress);
        return new AcquisitionResult($"تم تسجيل سند الطلب رقم {referenceNumber} وتحيين رصيد المخزون", id);
    }

    /// <summary>linkExistingConsumableStock : reçus importés sans bon de commande, rattachés sans augmenter le stock.</summary>
    private async Task<AcquisitionResult> LinkExistingStockAsync(PurchaseOrderForm f, string referenceNumber, string receiptDate,
        decimal vatRate, decimal discountRate, string? supplierName, string? invoiceNumber, string? notes)
    {
        var selected = f.ExistingReceipts;
        var ids = selected.Select(r => Clean(r.Id)).ToList();
        if (ids.Count == 0 || ids.Any(id => id.Length == 0) || ids.Distinct().Count() != ids.Count)
        {
            throw new BusinessRuleException("اختر وصول استيراد واحداً على الأقل دون تكرار", 400);
        }
        var receipts = (await db.QueryAsync<ReceiptRow>("""
            SELECT r.id, r.consumable_id, r.quantity, c.designation, c.category_id
            FROM consumable_receipts r JOIN consumables c ON c.id = r.consumable_id
            WHERE r.id IN @ids AND r.acquisition_order_id IS NULL AND r.purchase_order_number = '' AND r.quantity > 0 AND c.is_active = 1
            """, new { ids })).ToDictionary(r => r.Id);
        if (receipts.Count != ids.Count) throw new BusinessRuleException("بعض أرصدة المستهلكات مرتبطة بسند طلب أو لم تعد متاحة", 409);

        var id = $"acq-{Guid.NewGuid()}";
        await db.ExecuteAsync("""
            INSERT INTO acquisition_orders (
              id, kind, reference_number, reference_date, supplier_name, invoice_number,
              vat_rate, discount_rate, status, received_at, notes, created_by, linked_existing_stock)
            VALUES (@id, 'consumable', @referenceNumber, @receiptDate, @supplierName, @invoiceNumber,
              @vatRate, @discountRate, 'Received', @receiptDate, @notes, @userId, 1)
            """, new { id, referenceNumber, receiptDate, supplierName, invoiceNumber, vatRate, discountRate, notes, userId = user.UserId });

        for (var index = 0; index < selected.Count; index++)
        {
            var receipt = receipts[ids[index]];
            var price = selected[index].UnitPrice;
            if (price < 0) throw new BusinessRuleException("سعر الوحدة غير صالح", 400);
            var gross = receipt.Quantity * price;
            var ht = gross * (1 - discountRate / 100);
            var ttc = ht * (1 + vatRate / 100);
            await db.ExecuteAsync("""
                INSERT INTO acquisition_order_lines (
                  id, order_id, line_order, designation, quantity, quantity_received, unit_price,
                  consumable_id, category_id, source_receipt_id)
                VALUES (@lineId, @id, @lineOrder, @designation, @quantity, @quantity, @price, @consumableId, @categoryId, @receiptId)
                """, new
            {
                lineId = $"acql-{Guid.NewGuid()}", id, lineOrder = index + 1, designation = receipt.Designation ?? "", quantity = receipt.Quantity,
                price, consumableId = receipt.ConsumableId, categoryId = receipt.CategoryId, receiptId = receipt.Id,
            });
            var linked = await consumables.LinkReceiptToOrderAsync(new ReceiptLink(
                receipt.Id, id, referenceNumber, supplierName, invoiceNumber, price, vatRate, discountRate, Round2(ht), Round2(ttc)));
            if (!linked) throw new BusinessRuleException("تعذر ربط رصيد مستهلك بسند الطلب", 409);
        }

        await audit.WriteAsync(user.UserId, "LINK_EXISTING_CONSUMABLE_STOCK", "AcquisitionOrder", id,
            new { reference_number = referenceNumber, receipt_count = ids.Count }, user.IpAddress);
        return new AcquisitionResult($"تم ربط سند الطلب رقم {referenceNumber} بالمخزون الموجود دون زيادة الكميات", id);
    }

    /// <summary>Modification d'un bon enregistré : en-tête, prix, catégories et caractéristiques ; les quantités ne changent pas.</summary>
    private async Task<AcquisitionResult> UpdateAsync(string existingId, IReadOnlyList<PurchaseLine> lines, string referenceNumber,
        string receiptDate, decimal vatRate, decimal discountRate, string? supplierName, string? invoiceNumber, string? notes)
    {
        var existingOrder = await RequireOrderAsync(db, existingId, "consumable");
        await db.ExecuteAsync("""
            UPDATE acquisition_orders
            SET reference_number = @referenceNumber, reference_date = @receiptDate, supplier_name = @supplierName, invoice_number = @invoiceNumber,
                vat_rate = @vatRate, discount_rate = @discountRate, notes = @notes, updated_at = CURRENT_TIMESTAMP
            WHERE id = @existingId
            """, new { referenceNumber, receiptDate, supplierName, invoiceNumber, vatRate, discountRate, notes, existingId });

        foreach (var line in lines)
        {
            var metadata = MetadataObject(line);
            if (line.Id is not null)
            {
                await db.ExecuteAsync("""
                    UPDATE acquisition_order_lines
                    SET designation = @designation, unit_price = @unitPrice, category_id = @categoryId, brand = @brand, metadata_json = @metadata
                    WHERE id = @id AND order_id = @existingId
                    """, new
                {
                    designation = line.Designation, unitPrice = line.UnitPrice, categoryId = line.CategoryId, brand = line.Brand,
                    metadata = JsonText.Write(metadata), id = line.Id, existingId,
                });
            }
            if (existingOrder.LinkedExistingStock && line.SourceReceiptId is not null
                && !await consumables.UpdateLinkedReceiptPriceAsync(line.SourceReceiptId, existingId, line.UnitPrice, vatRate, discountRate))
            {
                throw new BusinessRuleException("رصيد المستهلك المرتبط غير موجود", 409);
            }
            if (line.ConsumableId is not null)
            {
                var values = metadata.ToDictionary(kv => kv.Key, kv => kv.Value is JsonValue v && v.TryGetValue<string>(out var text) ? text : kv.Value?.ToJsonString() ?? "");
                await consumables.UpdateArticleDetailsAsync(line.ConsumableId, line.CategoryId, values, line.UnitOfMeasure);
            }
        }

        await consumables.UpdateOrderReceiptsAsync(new OrderReceiptsUpdate(
            existingId, existingOrder.LinkedExistingStock, referenceNumber, supplierName, invoiceNumber, receiptDate, vatRate, discountRate, notes));
        await consumables.RenameOrderMovementsAsync(existingOrder.ReferenceNumber, referenceNumber, receiptDate);

        await audit.WriteAsync(user.UserId, "UPDATE_PURCHASE_ORDER", "AcquisitionOrder", existingId,
            new { reference_number = referenceNumber, supplier_name = supplierName }, user.IpAddress);
        return new AcquisitionResult($"تم تعديل وتحديث سند الطلب رقم {referenceNumber}", existingId);
    }

    /// <summary>Caractéristiques de la ligne, la marque devenant « manufacturer » si elle n'y figure pas.</summary>
    private static JsonObject MetadataObject(PurchaseLine line)
    {
        var metadata = new JsonObject();
        foreach (var (key, value) in line.Metadata) metadata[key] = value;
        if (!string.IsNullOrEmpty(line.Brand) && string.IsNullOrEmpty(line.Metadata.GetValueOrDefault("manufacturer")))
        {
            metadata["manufacturer"] = line.Brand;
        }
        return metadata;
    }

    private static string MetadataJson(PurchaseLine line) => JsonText.Write(MetadataObject(line));
}
