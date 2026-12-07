using System.Text.Json;
using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Import;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using static GEMI.SharedKernel.Import.ImportValues;

namespace GEMI.Modules.Acquisitions.Core.Features.Import;

/// <summary>
/// Centre d'importation, modèle « O.M » (import_om de POST /api/import) : dossier d'acquisition de matériel avec
/// son ordre de mouvement et ses lignes prévues (désignation × quantité), sans réception.
/// </summary>
public sealed record ImportMovementOrderCommand(
    IReadOnlyList<IReadOnlyDictionary<string, string>> Items, string? OmNumber, string? OmDate, string? PlanYear,
    string? SupplierUnitId, string? ReceivingUnitId, string? Notes) : ICommand<ImportCenterResult>;

/// <summary>
/// Centre d'importation, modèle « B.C » (import_bon_de_commande) : bon de commande de consommables reçu,
/// avec TVA, remise, création des articles inconnus et augmentation du stock du magasin choisi.
/// </summary>
public sealed record ImportPurchaseOrderCommand(
    IReadOnlyList<IReadOnlyDictionary<string, string>> Items, string? OrderNumber, string? OrderDate, string? SupplierName,
    string? InvoiceNumber, string? VatRate, string? DiscountRate, string? WarehouseId, string? Notes,
    string? ConfirmedDestinationKey = null) : ICommand<ImportCenterResult>;

internal sealed class ImportAcquisitionHandlers(
    IDbSession db, ICurrentUser user, IAuditLog audit, IOrganisationApi organisation, IConsommablesApi consumables)
    : ICommandHandler<ImportMovementOrderCommand, ImportCenterResult>,
      ICommandHandler<ImportPurchaseOrderCommand, ImportCenterResult>
{
    private sealed record Ref(string Id, string? Code, string? Name, string? NameFr, string? NameAr) : IImportMatchable;

    // ------------------------------------------------------------------ 2. ordre de mouvement (O.M)

    public async Task<ImportCenterResult> HandleAsync(ImportMovementOrderCommand body, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Equipment)) throw new BusinessRuleException("ليس لديك صلاحية إدارة العتاد", 403);
        var items = body.Items ?? [];
        if (items.Count == 0) throw new BusinessRuleException("الملف لا يحتوي على أسطر صالحة لأمر التحرك", 400);

        var allUnits = (await organisation.GetUnitsAsync(activeOnly: true, creationOrder: true))
            .Select(u => new Ref(u.Id, u.Code, u.Name, u.NameFr, u.NameAr)).ToList();
        var allCategories = (await organisation.GetEquipmentCategoriesAsync(activeOnly: true, creationOrder: true))
            .Select(c => new Ref(c.Id, c.Code, c.Name, c.NameFr, c.NameAr)).ToList();

        var firstRow = items[0];
        var omNumber = Or(body.OmNumber, Field(firstRow, "om_number"));
        var omDate = Or(body.OmDate, Field(firstRow, "om_date")) is { Length: > 0 } date ? date : Today();
        var planYear = Or(body.PlanYear, Field(firstRow, "plan_year")) is { Length: > 0 } year ? year : DateTime.Now.Year.ToString();
        var isOutOfPlan = Flag(Field(firstRow, "is_out_of_plan"));
        if (omNumber.Length == 0) throw new BusinessRuleException("رقم أمر التحرك (N° O.M) إجباري", 400);

        var supplier = ImportFiles.Resolve(Or(body.SupplierUnitId, Field(firstRow, "supplier_unit")), allUnits) ?? allUnits.FirstOrDefault();
        var recipient = ImportFiles.Resolve(Or(body.ReceivingUnitId, Field(firstRow, "recipient_unit")), allUnits)
            ?? allUnits.ElementAtOrDefault(1) ?? allUnits.FirstOrDefault();
        if (supplier is null || recipient is null) throw new BusinessRuleException("لا توجد وحدات تنظيمية نشطة", 400);

        var orderId = NewId("acq");
        await db.ExecuteAsync("""
            INSERT INTO acquisition_orders (
              id, kind, reference_number, reference_date, plan_year, is_out_of_plan,
              supplier_unit_id, receiving_unit_id, status, notes, created_by)
            VALUES (@orderId, 'equipment', @omNumber, @omDate, @planYear, @isOutOfPlan, @supplier, @recipient, 'Ordered', @notes, @userId)
            """, new
        {
            orderId, omNumber, omDate, planYear, isOutOfPlan, supplier = supplier.Id, recipient = recipient.Id,
            notes = Or(body.Notes, Field(firstRow, "notes")) is { Length: > 0 } n ? n : null, userId = user.UserId,
        });

        var lineCount = 0;
        for (var index = 0; index < items.Count; index++)
        {
            var row = items[index];
            var des = Field(row, "designation", "article");
            var qty = Math.Max(1, (int)Math.Floor(Number(Field(row, "quantity")) is var q && q != 0 ? q : 1));
            var category = ImportFiles.Resolve(Field(row, "category_code"), allCategories);
            if (des.Length == 0) continue;
            await db.ExecuteAsync("""
                INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity, category_id)
                VALUES (@id, @orderId, @lineOrder, @des, @qty, @categoryId)
                """, new { id = NewId("acql"), orderId, lineOrder = index + 1, des, qty, categoryId = category?.Id });
            lineCount++;
        }

        await audit.WriteAsync(user.UserId, "IMPORT_OM", "AcquisitionOrder", orderId, new { om_number = omNumber, lines = lineCount }, user.IpAddress);
        return new ImportCenterResult($"تم بنجاح تسجيل أمر التحرك رقم {omNumber} بـ {lineCount} سطر مواد مبرمجة", OrderId: orderId);
    }

    // ------------------------------------------------------------------ 4. bon de commande (B.C)

    public async Task<ImportCenterResult> HandleAsync(ImportPurchaseOrderCommand body, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Consumables)) throw new BusinessRuleException("ليس لديك صلاحية استيراد سندات الطلب والمستهلكات", 403);
        var items = body.Items ?? [];
        if (items.Count == 0) throw new BusinessRuleException("الملف لا يحتوي على أسطر مواد صالحة لسند الطلب", 400);

        var firstRow = items[0];
        var orderNumber = Or(body.OrderNumber, Field(firstRow, "order_number"));
        var orderDate = Or(body.OrderDate, Field(firstRow, "order_date")) is { Length: > 0 } od ? od : null;
        var receiptDate = Today();
        var supplierName = Or(body.SupplierName, Field(firstRow, "supplier_name")) is { Length: > 0 } sn ? sn : "مورد عام";
        var invoiceNumber = Or(body.InvoiceNumber, Field(firstRow, "invoice_number")) is { Length: > 0 } inv ? inv : null;
        var vatRate = Math.Min(100, Math.Max(0, Number(Or(body.VatRate, Field(firstRow, "vat_rate")))));
        var discountRate = Math.Min(100, Math.Max(0, Number(Or(body.DiscountRate, Field(firstRow, "discount_rate")))));
        if (orderNumber.Length == 0) throw new BusinessRuleException("رقم سند الطلب (Bon de commande) إجباري", 400);

        var warehouseId = Clean(body.WarehouseId) is { Length: > 0 } w ? w : "wh-cons-02";
        var destination = (await organisation.GetWarehousesAsync(activeOnly: true)).FirstOrDefault(x => x.Id == warehouseId)
            ?? throw new BusinessRuleException("المخزن المحدد غير متاح للاستيراد", 400);
        var destinationKey = $"consumables:{destination.Id}";
        if (body.ConfirmedDestinationKey != destinationKey)
        {
            return new ImportCenterResult("يجب أن يؤكد المسؤول المخزن المستلم قبل استيراد الملف",
                RequiresDestinationConfirmation: true, DestinationKey: destinationKey,
                DestinationNames: [string.IsNullOrEmpty(destination.NameAr) ? destination.Name : destination.NameAr], AffectedCount: items.Count);
        }
        if (await db.ExecuteScalarAsync<string>(
                "SELECT id FROM acquisition_orders WHERE kind = 'consumable' AND reference_number = @orderNumber LIMIT 1", new { orderNumber }) is not null)
        {
            throw new BusinessRuleException($"سند الطلب رقم {orderNumber} مستورد سابقًا", 409);
        }

        var invalidLine = items.Select((row, index) => (row, index)).FirstOrDefault(x =>
            Field(x.row, "designation", "article").Length == 0
            || !(Number(Field(x.row, "quantity")) > 0)
            || Number(Field(x.row, "unit_price")) < 0);
        if (invalidLine.row is not null) throw new BusinessRuleException($"بيانات غير صالحة في سطر سند الطلب {invalidLine.index + 1}", 400);

        var factor = (1 + vatRate / 100) * (1 - discountRate / 100);
        var orderedHt = items.Sum(row => Number(Field(row, "quantity")) * Number(Field(row, "unit_price")));
        var expectedTtcCents = Round(orderedHt * factor * 100);
        var roundedLineTtcCents = items.Sum(row => Round(Number(Field(row, "quantity")) * Number(Field(row, "unit_price")) * factor * 100));
        var roundingAdjustment = (expectedTtcCents - roundedLineTtcCents) / 100;

        var orderId = NewId("acq");
        await db.ExecuteAsync("""
            INSERT INTO acquisition_orders (
              id, kind, reference_number, reference_date, supplier_name, invoice_number,
              vat_rate, discount_rate, status, received_at, notes, created_by)
            VALUES (@orderId, 'consumable', @orderNumber, @orderDate, @supplierName, @invoiceNumber,
              @vatRate, @discountRate, 'Received', @receiptDate, @notes, @userId)
            """, new
        {
            orderId, orderNumber, orderDate, supplierName, invoiceNumber, vatRate, discountRate, receiptDate,
            notes = Or(body.Notes, Field(firstRow, "notes")) is { Length: > 0 } n ? n : null, userId = user.UserId,
        });

        var linesCount = 0;
        decimal totalHt = 0;
        for (var index = 0; index < items.Count; index++)
        {
            var row = items[index];
            var des = Field(row, "designation", "article");
            var qty = Number(Field(row, "quantity"));
            var price = Number(Field(row, "unit_price"));
            var uom = Field(row, "unit_of_measure") is { Length: > 0 } u ? u : "Unité";
            var brand = Field(row, "brand") is { Length: > 0 } b ? b : null;
            if (des.Length == 0) continue;

            var lineHt = Round(qty * price * 100) / 100;
            var lineTtc = Round((Round(lineHt * factor * 100) / 100 + (index == items.Count - 1 ? roundingAdjustment : 0)) * 100) / 100;
            totalHt += lineHt;

            var received = await consumables.ReceivePurchaseOrderLineAsync(new PurchaseOrderLineReceipt(
                Field(row, "consumable_code", "code"), des, Field(row, "category_code"), destination.Id, uom, brand,
                qty, price, orderNumber, supplierName, invoiceNumber, receiptDate, vatRate, discountRate, lineHt, lineTtc,
                user.UserId, orderId));

            await db.ExecuteAsync("""
                INSERT INTO acquisition_order_lines (
                  id, order_id, line_order, designation, quantity, quantity_received, unit_price,
                  consumable_id, category_id, brand, metadata_json)
                VALUES (@id, @orderId, @lineOrder, @des, @qty, @qty, @price, @consumableId, @categoryId, @brand, @metadata)
                """, new
            {
                id = NewId("acql"), orderId, lineOrder = index + 1, des, qty, price,
                consumableId = received.ConsumableId, categoryId = received.CategoryId, brand,
                metadata = JsonSerializer.Serialize(new { manufacturer = brand }),
            });
            linesCount++;
        }

        await audit.WriteAsync(user.UserId, "IMPORT_BON_DE_COMMANDE", "AcquisitionOrder", orderId,
            new { order_number = orderNumber, lines = linesCount, total_ht = totalHt }, user.IpAddress);
        return new ImportCenterResult($"تم بنجاح تسجيل سند الطلب رقم {orderNumber} وتزويد المخزون بـ {linesCount} مادة مستهلكة", OrderId: orderId);
    }

    private static decimal Round(decimal value) => Math.Round(value, MidpointRounding.AwayFromZero);

    private static string Or(string? value, string fallback) => Clean(value) is { Length: > 0 } v ? v : fallback;
}
