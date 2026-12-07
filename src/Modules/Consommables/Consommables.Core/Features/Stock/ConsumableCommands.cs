using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Consommables.Core.Features.Stock;

/// <summary>Fiche d'un article (création : POST action « create_article » ; modification : PUT /api/consumables).</summary>
public sealed class ConsumableArticleForm
{
    public string? Id { get; set; }
    /// <summary>updated_at de l'article à l'ouverture de la fenêtre (refus si un autre utilisateur l'a modifié depuis).</summary>
    public string? ExpectedUpdatedAt { get; set; }
    public string Code { get; set; } = "";
    public string Designation { get; set; } = "";
    public string? Category { get; set; }
    public string? CategoryId { get; set; }
    public string? WarehouseId { get; set; } = "wh-cons-02";
    public string? UnitOfMeasure { get; set; } = "وحدة";
    public decimal MinimumStock { get; set; }
    public Dictionary<string, string> Metadata { get; set; } = [];
    public string? Notes { get; set; }
}

public sealed class ConsumableCategoryForm
{
    public string? Id { get; set; }
    public string Code { get; set; } = "";
    public string NameAr { get; set; } = "";
    public string? NameFr { get; set; }
    public string? Description { get; set; }
}

/// <summary>Réception sur bon de commande (POST action « receive_stock »).</summary>
public sealed class ConsumableReceiptForm
{
    public string ConsumableId { get; set; } = "";
    public string PurchaseOrderNumber { get; set; } = "";
    public string? SupplierName { get; set; }
    public string? InvoiceNumber { get; set; }
    public string ReceiptDate { get; set; } = DateTime.Today.ToString("yyyy-MM-dd");
    public decimal Quantity { get; set; } = 1;
    public decimal UnitPrice { get; set; }
    public decimal VatRate { get; set; } = 19;
    public decimal DiscountRate { get; set; }
    public string? Notes { get; set; }
}

/// <summary>Affectation d'une réception sans bon à un bon de commande (POST action « assign_existing_receipt »).</summary>
public sealed class ConsumableAllocationForm
{
    public string ReceiptId { get; set; } = "";
    public string PurchaseOrderNumber { get; set; } = "";
    public decimal Quantity { get; set; } = 1;
    public string? SupplierName { get; set; }
    public string? InvoiceNumber { get; set; }
    public string? ReceiptDate { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal VatRate { get; set; }
    public decimal DiscountRate { get; set; }
    public string? Notes { get; set; }
}

public sealed record SaveConsumableArticleCommand(ConsumableArticleForm Form) : ICommand<string>;

public sealed record SaveConsumableCategoryCommand(ConsumableCategoryForm Form) : ICommand<string>;

public sealed record DeleteConsumableCategoryCommand(string Id) : ICommand<string>;

public sealed record ReceiveConsumableStockCommand(ConsumableReceiptForm Form) : ICommand<string>;

public sealed record AssignConsumableReceiptCommand(ConsumableAllocationForm Form) : ICommand<string>;

internal static class Stock
{
    public const string EditConflict =
        "Cet élément a été modifié par un autre utilisateur depuis son ouverture. Fermez la fenêtre, actualisez la page puis refaites vos modifications. / تم تعديل هذا العنصر من طرف مستخدم آخر منذ فتحه. أغلق النافذة وحدّث الصفحة ثم أعد التعديل.";

    public static string Clean(string? value) => (value ?? "").Trim();

    public static string? NullIfEmpty(string? value) => Clean(value) is { Length: > 0 } s ? s : null;

    /// <summary>occurred_at / receipt_date au format ISO de new Date().toISOString().</summary>
    public static string NowIso() => DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'");

    public static string NewId(string prefix) => $"{prefix}-{Guid.NewGuid()}";

    public static void DemandWrite(ICurrentUser user)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Consumables)) throw new BusinessRuleException("ليس لديك صلاحية تعديل المستهلكات", 403);
    }

    public sealed class CategoryRecord
    {
        public string Id { get; set; } = "";
        public string Code { get; set; } = "";
        public string NameAr { get; set; } = "";
        public string? NameFr { get; set; }
        public string? MetadataSchema { get; set; }
    }

    /// <summary>Métadonnées saisies réduites aux champs de la catégorie (cleanMetadata + metadataFieldsForCategory).</summary>
    public static string CleanMetadataJson(Dictionary<string, string> metadata, CategoryRecord? category)
    {
        var fields = category is null ? [] : EquipmentCatalog.MetadataFieldsFor(category.Code, category.MetadataSchema, consumable: true);
        var source = new JsonObject();
        foreach (var (key, value) in metadata) source[key] = value;
        return JsonText.Write(EquipmentCatalog.CleanMetadata(source, fields));
    }
}

internal sealed class SaveConsumableArticleHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<SaveConsumableArticleCommand, string>
{
    private sealed class ItemRow
    {
        public string Id { get; set; } = "";
        public string? WarehouseId { get; set; }
        public string? UpdatedAt { get; set; }
    }

    public async Task<string> HandleAsync(SaveConsumableArticleCommand command, CancellationToken cancellationToken = default)
    {
        Stock.DemandWrite(user);
        var f = command.Form;
        var categoryId = Stock.Clean(f.CategoryId);
        var category = Stock.Clean(f.Category);
        var categoryRecord = categoryId.Length > 0
            ? await db.QueryFirstOrDefaultAsync<Stock.CategoryRecord>(
                "SELECT id, code, name_ar, name_fr, metadata_schema FROM consumable_categories WHERE id = @categoryId", new { categoryId })
            : null;
        if (categoryRecord is not null && category.Length == 0) category = Stock.Clean(categoryRecord.NameAr) is { Length: > 0 } n ? n : categoryRecord.Code;
        var metadataJson = Stock.CleanMetadataJson(f.Metadata, categoryRecord);
        var designation = Stock.Clean(f.Designation);

        if (string.IsNullOrEmpty(f.Id))
        {
            if (designation.Length == 0) throw new BusinessRuleException("تسمية المادة إجبارية", 400);
            var codes = await db.QueryAsync<string?>("SELECT code FROM consumables");
            var code = ConsumableCode.SuggestNext(categoryRecord?.Code, codes);
            var warehouseId = Stock.Clean(f.WarehouseId) is { Length: > 0 } w ? w : "wh-cons-02";
            var id = Stock.NewId("consumable");
            await db.ExecuteAsync("""
                INSERT INTO consumables (
                  id, code, designation, category, category_id, warehouse_id, unit_of_measure, minimum_stock, notes, metadata_json
                ) VALUES (@id, @code, @designation, @category, @categoryId, @warehouseId, @unit, @minimum, @notes, @metadataJson)
                """, new
            {
                id, code, designation,
                category = category.Length > 0 ? category : null,
                categoryId = categoryId.Length > 0 ? categoryId : null,
                warehouseId,
                unit = Stock.Clean(f.UnitOfMeasure) is { Length: > 0 } u ? u : "Unité",
                minimum = Math.Max(0, Math.Floor(f.MinimumStock)),
                notes = Stock.NullIfEmpty(f.Notes),
                metadataJson,
            });
            await audit.WriteAsync(user.UserId, "CREATE_CONSUMABLE", "Consumable", id, new { code, designation });
            return $"تم إنشاء بطاقة المادة المستهلكة بالرمز {code}";
        }

        var item = await db.QueryFirstOrDefaultAsync<ItemRow>(
            "SELECT id, warehouse_id, updated_at FROM consumables WHERE id = @id", new { id = Stock.Clean(f.Id) })
            ?? throw new NotFoundException("المادة غير موجودة");
        if (!string.IsNullOrEmpty(f.ExpectedUpdatedAt) && (item.UpdatedAt ?? "") != f.ExpectedUpdatedAt)
        {
            throw new BusinessRuleException(Stock.EditConflict, 409);
        }
        if (designation.Length == 0) throw new BusinessRuleException("تسمية المادة إجبارية", 400);
        await db.ExecuteAsync("""
            UPDATE consumables SET designation = @designation, category = @category, category_id = @categoryId, warehouse_id = @warehouseId,
              unit_of_measure = @unit, minimum_stock = @minimum, notes = @notes, metadata_json = @metadataJson,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new
        {
            designation,
            category = category.Length > 0 ? category : null,
            categoryId = categoryId.Length > 0 ? categoryId : null,
            warehouseId = Stock.Clean(f.WarehouseId) is { Length: > 0 } w2 ? w2 : (item.WarehouseId ?? "wh-cons-02"),
            unit = Stock.Clean(f.UnitOfMeasure) is { Length: > 0 } u2 ? u2 : "Unité",
            minimum = Math.Max(0, f.MinimumStock),
            notes = Stock.NullIfEmpty(f.Notes),
            metadataJson,
            id = item.Id,
        });
        await audit.WriteAsync(user.UserId, "UPDATE_CONSUMABLE", "Consumable", item.Id, new { designation });
        return "تم تحيين بطاقة المادة";
    }
}

internal sealed class SaveConsumableCategoryHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<SaveConsumableCategoryCommand, string>
{
    public async Task<string> HandleAsync(SaveConsumableCategoryCommand command, CancellationToken cancellationToken = default)
    {
        Stock.DemandWrite(user);
        var f = command.Form;
        var id = Stock.Clean(f.Id);
        var code = Stock.Clean(f.Code).ToUpperInvariant();
        var nameAr = Stock.Clean(f.NameAr);
        var nameFr = Stock.NullIfEmpty(f.NameFr);
        var description = Stock.NullIfEmpty(f.Description);
        if (code.Length == 0 || nameAr.Length == 0) throw new BusinessRuleException("رمز وتسمية الصنف بالعربية حقول إجبارية", 400);

        if (id.Length > 0)
        {
            var taken = await db.ExecuteScalarAsync<string>(
                "SELECT id FROM consumable_categories WHERE code = @code AND id <> @id", new { code, id });
            if (taken is not null) throw new BusinessRuleException("رمز الصنف مستعمل مسبقاً لصنف آخر", 409);
            await db.ExecuteAsync("""
                UPDATE consumable_categories
                SET code = @code, name_ar = @nameAr, name_fr = @nameFr, description = @description, updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { code, nameAr, nameFr, description, id });
            await audit.WriteAsync(user.UserId, "UPDATE_CONSUMABLE_CATEGORY", "ConsumableCategory", id, new { code, name_ar = nameAr });
            return "تم تعديل صنف المستهلكات بنجاح";
        }

        var exists = await db.ExecuteScalarAsync<string>("SELECT id FROM consumable_categories WHERE code = @code", new { code });
        if (exists is not null) throw new BusinessRuleException("رمز الصنف موجود مسبقاً", 409);
        var newId = Stock.NewId("cat-cons");
        await db.ExecuteAsync("""
            INSERT INTO consumable_categories (id, code, name_ar, name_fr, description, is_active)
            VALUES (@newId, @code, @nameAr, @nameFr, @description, 1)
            """, new { newId, code, nameAr, nameFr, description });
        await audit.WriteAsync(user.UserId, "CREATE_CONSUMABLE_CATEGORY", "ConsumableCategory", newId, new { code, name_ar = nameAr });
        return "تمت إضافة صنف المستهلكات بنجاح";
    }
}

internal sealed class DeleteConsumableCategoryHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<DeleteConsumableCategoryCommand, string>
{
    public async Task<string> HandleAsync(DeleteConsumableCategoryCommand command, CancellationToken cancellationToken = default)
    {
        Stock.DemandWrite(user);
        var id = Stock.Clean(command.Id);
        if (id.Length == 0) throw new BusinessRuleException("معرف الصنف مطلوب", 400);
        var category = await db.QueryFirstOrDefaultAsync<Stock.CategoryRecord>(
            "SELECT id, code, name_ar, name_fr, metadata_schema FROM consumable_categories WHERE id = @id", new { id })
            ?? throw new NotFoundException("الصنف المطلوب غير موجود");
        var count = await db.ExecuteScalarAsync<int>("""
            SELECT COUNT(*) FROM consumables
            WHERE is_active = 1 AND (category_id = @id OR category = @code OR category = @nameAr)
            """, new { id, code = category.Code, nameAr = category.NameAr });
        if (count > 0)
        {
            throw new BusinessRuleException(
                $"لا يمكن حذف هذا الصنف لأنه مرتبط بـ ({count}) مادة مستهلكة مسجلة في المخزون. يرجى تعديل أصناف المواد المرتبطة أولاً.", 400);
        }
        await db.ExecuteAsync("DELETE FROM consumable_categories WHERE id = @id", new { id });
        await audit.WriteAsync(user.UserId, "DELETE_CONSUMABLE_CATEGORY", "ConsumableCategory", id, new { code = category.Code });
        return "تم حذف صنف المستهلكات بنجاح";
    }
}

internal sealed class ReceiveConsumableStockHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<ReceiveConsumableStockCommand, string>
{
    public async Task<string> HandleAsync(ReceiveConsumableStockCommand command, CancellationToken cancellationToken = default)
    {
        Stock.DemandWrite(user);
        var f = command.Form;
        var consumableId = await db.ExecuteScalarAsync<string>(
            "SELECT id FROM consumables WHERE id = @id AND is_active = 1", new { id = Stock.Clean(f.ConsumableId) });
        var quantity = Math.Floor(f.Quantity);
        var purchaseOrder = Stock.Clean(f.PurchaseOrderNumber);
        if (consumableId is null) throw new NotFoundException("المادة المستهلكة غير موجودة");
        if (!(quantity > 0)) throw new BusinessRuleException("يجب أن تكون الكمية المستلمة أكبر من صفر", 400);
        if (purchaseOrder.Length == 0) throw new BusinessRuleException("رقم طلب الشراء إجباري", 400);

        var unitPrice = Math.Max(0, f.UnitPrice);
        var vatRate = Math.Min(100, Math.Max(0, f.VatRate));
        var discountRate = Math.Min(100, Math.Max(0, f.DiscountRate));
        var gross = quantity * unitPrice;
        var totalExcludingTax = gross * (1 - discountRate / 100);
        var totalIncludingTax = totalExcludingTax * (1 + vatRate / 100);
        var receiptDate = Stock.Clean(f.ReceiptDate) is { Length: > 0 } d ? d : DateTime.UtcNow.ToString("yyyy-MM-dd");
        var notes = Stock.NullIfEmpty(f.Notes);

        await db.ExecuteAsync("""
            INSERT INTO consumable_receipts (
              id, consumable_id, purchase_order_number, supplier_name, invoice_number,
              receipt_date, quantity, unit_price, vat_rate, discount_rate,
              total_excluding_tax, total_including_tax, notes, actor_user_id
            ) VALUES (@receiptId, @consumableId, @purchaseOrder, @supplier, @invoice, @receiptDate, @quantity, @unitPrice, @vatRate,
              @discountRate, @totalExcludingTax, @totalIncludingTax, @notes, @userId)
            """, new
        {
            receiptId = Stock.NewId("cons-receipt"), consumableId, purchaseOrder,
            supplier = Stock.NullIfEmpty(f.SupplierName), invoice = Stock.NullIfEmpty(f.InvoiceNumber),
            receiptDate, quantity, unitPrice, vatRate, discountRate, totalExcludingTax, totalIncludingTax, notes, userId = user.UserId,
        });
        await db.ExecuteAsync(
            "UPDATE consumables SET stock_quantity = stock_quantity + @quantity, updated_at = CURRENT_TIMESTAMP WHERE id = @consumableId",
            new { quantity, consumableId });
        await db.ExecuteAsync("""
            INSERT INTO consumable_movements (
              id, consumable_id, movement_type, quantity, reference_number, occurred_at, notes, actor_user_id
            ) VALUES (@movementId, @consumableId, 'ACQUISITION', @quantity, @purchaseOrder, @receiptDate, @notes, @userId)
            """, new { movementId = Stock.NewId("cons-movement"), consumableId, quantity, purchaseOrder, receiptDate, notes, userId = user.UserId });

        await audit.WriteAsync(user.UserId, "RECEIVE_CONSUMABLE_STOCK", "Consumable", consumableId, new
        {
            quantity, purchaseOrder, vatRate, discountRate, totalIncludingTax,
        });
        return "تم تسجيل الاقتناء وتحيين رصيد المخزون";
    }
}

internal sealed partial class AssignConsumableReceiptHandler(IDbSession db, ICurrentUser user, IAuditLog audit)
    : ICommandHandler<AssignConsumableReceiptCommand, string>
{
    private sealed class ReceiptRecord
    {
        public string Id { get; set; } = "";
        public string ConsumableId { get; set; } = "";
        public string? PurchaseOrderNumber { get; set; }
        public decimal Quantity { get; set; }
        public decimal UnitPrice { get; set; }
        public string? ReceiptDate { get; set; }
        public string? Notes { get; set; }
    }

    public async Task<string> HandleAsync(AssignConsumableReceiptCommand command, CancellationToken cancellationToken = default)
    {
        Stock.DemandWrite(user);
        var f = command.Form;
        var receiptId = Stock.Clean(f.ReceiptId);
        var purchaseOrder = Stock.Clean(f.PurchaseOrderNumber);
        var receiptDate = Stock.Clean(f.ReceiptDate);
        if (purchaseOrder.Length == 0) throw new BusinessRuleException("رقم سند الطلب إجباري", 400);
        if (f.Quantity <= 0 || f.UnitPrice < 0 || f.VatRate is < 0 or > 100 || f.DiscountRate is < 0 or > 100
            || (receiptDate.Length > 0 && !IsoDate().IsMatch(receiptDate)))
        {
            throw new BusinessRuleException("تحقق من الكمية والسعر والتاريخ ونسب الرسوم", 400);
        }

        var receipt = await db.QueryFirstOrDefaultAsync<ReceiptRecord>(
            "SELECT id, consumable_id, purchase_order_number, quantity, unit_price, receipt_date, notes FROM consumable_receipts WHERE id = @receiptId",
            new { receiptId });
        if (receipt is null || Stock.Clean(receipt.PurchaseOrderNumber).Length > 0 || receipt.Quantity < f.Quantity)
        {
            throw new BusinessRuleException("الوصل غير متاح أو الكمية تتجاوز الرصيد غير الموثق", 409);
        }
        if (receipt.UnitPrice != 0) throw new BusinessRuleException("هذا الوصل مسعر بالفعل؛ راجعه قبل تقسيمه", 400);

        var totalHt = f.Quantity * f.UnitPrice * (1 - f.DiscountRate / 100);
        var totalTtc = totalHt * (1 + f.VatRate / 100);
        var supplierName = Stock.NullIfEmpty(f.SupplierName);
        var invoiceNumber = Stock.NullIfEmpty(f.InvoiceNumber);
        var assignedDate = receiptDate.Length > 0 ? receiptDate : receipt.ReceiptDate;
        var assignedNotes = Stock.NullIfEmpty(f.Notes) ?? receipt.Notes;

        if (f.Quantity == receipt.Quantity)
        {
            await db.ExecuteAsync("""
                UPDATE consumable_receipts
                SET purchase_order_number = @purchaseOrder, supplier_name = @supplierName, invoice_number = @invoiceNumber, receipt_date = @assignedDate,
                  unit_price = @unitPrice, vat_rate = @vatRate, discount_rate = @discountRate, total_excluding_tax = @totalHt,
                  total_including_tax = @totalTtc, notes = @assignedNotes
                WHERE id = @receiptId
                """, new
            {
                purchaseOrder, supplierName, invoiceNumber, assignedDate, unitPrice = f.UnitPrice, vatRate = f.VatRate,
                discountRate = f.DiscountRate, totalHt, totalTtc, assignedNotes, receiptId,
            });
        }
        else
        {
            await db.ExecuteAsync("UPDATE consumable_receipts SET quantity = @remaining WHERE id = @receiptId",
                new { remaining = receipt.Quantity - f.Quantity, receiptId });
            await db.ExecuteAsync("""
                INSERT INTO consumable_receipts (
                  id, consumable_id, purchase_order_number, supplier_name, invoice_number,
                  receipt_date, quantity, unit_price, vat_rate, discount_rate,
                  total_excluding_tax, total_including_tax, notes, actor_user_id
                ) VALUES (@id, @consumableId, @purchaseOrder, @supplierName, @invoiceNumber, @assignedDate, @quantity, @unitPrice, @vatRate,
                  @discountRate, @totalHt, @totalTtc, @assignedNotes, @userId)
                """, new
            {
                id = Stock.NewId("cons-receipt"), consumableId = receipt.ConsumableId, purchaseOrder, supplierName, invoiceNumber,
                assignedDate, quantity = f.Quantity, unitPrice = f.UnitPrice, vatRate = f.VatRate, discountRate = f.DiscountRate,
                totalHt, totalTtc, assignedNotes, userId = user.UserId,
            });
        }
        await audit.WriteAsync(user.UserId, "ASSIGN_CONSUMABLE_RECEIPT", "ConsumableReceipt", receiptId,
            new { quantity = f.Quantity, purchaseOrder, remaining = receipt.Quantity - f.Quantity });
        return "تم ربط الكمية بسند الطلب دون تغيير رصيد المخزون";
    }

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}$")]
    private static partial Regex IsoDate();
}
