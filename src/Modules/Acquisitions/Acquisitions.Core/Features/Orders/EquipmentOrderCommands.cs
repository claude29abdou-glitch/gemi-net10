using System.Text.Json.Nodes;
using GEMI.Modules.Acquisitions.Core.References;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using static GEMI.Modules.Acquisitions.Core.Features.Orders.AcquisitionSupport;

namespace GEMI.Modules.Acquisitions.Core.Features.Orders;

/// <summary>Étape 1 : enregistrement ou modification de l'ordre de mouvement (save_equipment_order).</summary>
public sealed record SaveMovementOrderCommand(MovementOrderForm Form) : ICommand<AcquisitionResult>;

/// <summary>Suppression de l'O.M et, en cascade, de son C11, du matériel créé et du stock entré (delete_order).</summary>
public sealed record DeleteMovementOrderCommand(string OrderId, string? Reason = null) : ICommand<AcquisitionResult>;

/// <summary>Étape 2 : C11 établi à partir de l'O.M, nouveau numéro annuel, date saisie (generate_c11).</summary>
public sealed record GenerateC11Command(string OrderId, string? DocumentDate) : ICommand<AcquisitionResult>;

/// <summary>Modification du numéro, de la date, des notes et des lignes attendues du C11 (update_c11).</summary>
public sealed record UpdateC11Command(string OrderId, C11EditForm Form) : ICommand<AcquisitionResult>;

internal sealed class EquipmentOrderHandlers(
    IDbSession db, ICurrentUser user, IAuditLog audit, IOrganisationApi organisation, IDocumentsApi documents,
    AcquisitionsLinkedDeleter deleter)
    : ICommandHandler<SaveMovementOrderCommand, AcquisitionResult>,
      ICommandHandler<DeleteMovementOrderCommand, AcquisitionResult>,
      ICommandHandler<GenerateC11Command, AcquisitionResult>,
      ICommandHandler<UpdateC11Command, AcquisitionResult>
{
    private sealed class EquipmentRef
    {
        public string Id { get; set; } = "";
        public string? Designation { get; set; }
    }

    // ------------------------------------------------------------------ 1. ordre de mouvement

    public async Task<AcquisitionResult> HandleAsync(SaveMovementOrderCommand command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Equipment);
        var f = command.Form;
        var referenceNumber = Clean(f.ReferenceNumber);
        var idsProvided = f.ExistingEquipmentIds is not null;
        var selectedIds = (f.ExistingEquipmentIds ?? new List<string>()).Select(Clean).Where(id => id.Length > 0).Distinct().ToList();
        if (f.ExistingEquipmentMode && selectedIds.Count == 0)
        {
            throw new BusinessRuleException("اختر قطعة عتاد واحدة على الأقل لأمر التحرك", 400);
        }
        var selectedEquipment = selectedIds.Count == 0 ? new List<EquipmentRef>() : (await db.QueryAsync<EquipmentRef>(
            "SELECT id, designation FROM equipment WHERE id IN @selectedIds", new { selectedIds })).ToList();
        if (selectedEquipment.Count != selectedIds.Count) throw new BusinessRuleException("بعض العتاد المحدد غير موجود أو غير نشط", 400);

        var existingId = Clean(f.Id);
        if (selectedIds.Count > 0)
        {
            var reserved = await db.ExecuteScalarAsync<string>("""
                SELECT equipment_id FROM acquisition_order_equipment WHERE equipment_id IN @selectedIds AND order_id <> @existingId LIMIT 1
                """, new { selectedIds, existingId });
            if (reserved is not null) throw new BusinessRuleException("بعض العتاد مرتبط بالفعل بأمر تحرك آخر", 409);
            var documented = await db.ExecuteScalarAsync<string>("""
                SELECT l.equipment_id FROM accounting_document_lines l
                JOIN accounting_documents d ON d.id = l.document_id
                WHERE l.equipment_id IN @selectedIds AND d.type = 'C11' AND d.status <> 'Cancelled'
                  AND d.id <> COALESCE((SELECT c11_document_id FROM acquisition_orders WHERE id = @existingId), '')
                LIMIT 1
                """, new { selectedIds, existingId });
            if (documented is not null) throw new BusinessRuleException("بعض العتاد لديه سند C11 سابق", 409);
        }

        // Matériel déjà enregistré : une ligne par désignation, la quantité étant le nombre d'unités choisies.
        var lines = selectedIds.Count > 0
            ? selectedEquipment.GroupBy(e => e.Designation ?? "").Select(g => new CleanLine(null, g.Key, g.Count())).ToList()
            : CleanLines(f.Lines);
        if (referenceNumber.Length == 0) throw new BusinessRuleException("رقم أمر التحرك (O.M) إجباري", 400);

        var units = await organisation.GetUnitsAsync(activeOnly: false);
        var supplier = units.FirstOrDefault(u => u.Id == Clean(f.SupplierUnitId));
        var recipient = units.FirstOrDefault(u => u.Id == Clean(f.ReceivingUnitId));
        if (!IsMovementParty(supplier) || !IsMovementParty(recipient))
        {
            throw new BusinessRuleException("اختر ESG أو هيكلاً خارجياً نشطاً لكل من الجهة الممونة والمستلمة", 400);
        }

        OrderRecord? existingOrder = null;
        if (existingId.Length > 0) existingOrder = await RequireOrderAsync(db, existingId, "equipment");
        else if (lines.Count == 0) throw new BusinessRuleException("أضف سطراً واحداً على الأقل (التسمية والعدد)", 400);
        var id = existingId.Length > 0 ? existingId : $"acq-{Guid.NewGuid()}";

        var values = new
        {
            id, referenceNumber, referenceDate = NullIfEmpty(f.ReferenceDate), planYear = NullIfEmpty(f.PlanYear), isOutOfPlan = f.IsOutOfPlan,
            supplierId = supplier!.Id, receivingId = recipient!.Id, notes = NullIfEmpty(f.Notes), userId = user.UserId,
            snapshot = OrderUnitSnapshot(supplier, recipient),
        };
        if (existingOrder is not null)
        {
            if (existingOrder.Status != "Ordered" && idsProvided)
            {
                var priorIds = (await db.QueryAsync<string>(
                    "SELECT equipment_id FROM acquisition_order_equipment WHERE order_id = @id ORDER BY equipment_id", new { id })).ToList();
                if (!selectedIds.OrderBy(x => x, StringComparer.Ordinal).SequenceEqual(priorIds.OrderBy(x => x, StringComparer.Ordinal)))
                {
                    throw new BusinessRuleException("لا يمكن تغيير قائمة العتاد بعد إنشاء C11", 409);
                }
            }
            await db.ExecuteAsync("""
                UPDATE acquisition_orders
                SET reference_number = @referenceNumber, reference_date = @referenceDate, plan_year = @planYear, is_out_of_plan = @isOutOfPlan,
                    supplier_unit_id = @supplierId, receiving_unit_id = @receivingId, notes = @notes, unit_snapshot_json = @snapshot,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, values);

            if (!f.ExistingEquipmentMode) await UpdateExpectedLinesAsync(db, documents, existingOrder, lines);
            else if (existingOrder.Status == "Ordered" && lines.Count > 0)
            {
                await db.ExecuteAsync("DELETE FROM acquisition_order_lines WHERE order_id = @id", new { id });
                for (var index = 0; index < lines.Count; index++) await InsertLineAsync(db, id, index + 1, lines[index].Designation, lines[index].Quantity);
            }

            // Le C11 déjà établi suit l'O.M : références, structures et instantané d'impression.
            if (!string.IsNullOrEmpty(existingOrder.C11DocumentId))
            {
                await documents.UpdateC11OrderReferencesAsync(new C11OrderReferences(
                    existingOrder.C11DocumentId, referenceNumber, values.referenceDate, values.planYear, f.IsOutOfPlan,
                    supplier.Id, recipient.Id, $"سند C11 - أمر التحرك رقم {referenceNumber}"));
                var snap = await SnapshotAsync(documents, existingOrder.C11DocumentId);
                snap["c11_movement_order_number"] = referenceNumber;
                snap["c11_movement_order_date"] = Clean(f.ReferenceDate);
                snap["c11_plan_year"] = Clean(f.PlanYear);
                snap["c11_is_out_of_plan"] = f.IsOutOfPlan;
                snap["source_unit"] = UnitLabel(supplier);
                snap["target_unit"] = UnitLabel(recipient);
                snap["c11_dispatch_reference"] = string.Join(" — ", new[] { referenceNumber, Clean(f.ReferenceDate) }.Where(v => v.Length > 0));
                if (Clean(f.PlanYear).Length > 0) snap["c11_transfer_reference"] = $"مخطط التجهيز {Clean(f.PlanYear)}";
                await SaveSnapshotAsync(documents, existingOrder.C11DocumentId, snap);
            }
        }
        else
        {
            await db.ExecuteAsync("""
                INSERT INTO acquisition_orders (
                  id, kind, reference_number, reference_date, plan_year, is_out_of_plan,
                  supplier_unit_id, receiving_unit_id, notes, status, created_by, unit_snapshot_json)
                VALUES (@id, 'equipment', @referenceNumber, @referenceDate, @planYear, @isOutOfPlan,
                  @supplierId, @receivingId, @notes, 'Ordered', @userId, @snapshot)
                """, values);
            for (var index = 0; index < lines.Count; index++) await InsertLineAsync(db, id, index + 1, lines[index].Designation, lines[index].Quantity);
        }
        if (existingOrder is null || existingOrder.Status == "Ordered")
        {
            await db.ExecuteAsync("DELETE FROM acquisition_order_equipment WHERE order_id = @id", new { id });
            foreach (var equipmentId in selectedIds)
            {
                await db.ExecuteAsync(
                    "INSERT INTO acquisition_order_equipment (order_id, equipment_id, linked_at) VALUES (@id, @equipmentId, CURRENT_TIMESTAMP)",
                    new { id, equipmentId });
            }
        }

        await audit.WriteAsync(user.UserId, existingOrder is not null ? "UPDATE_MOVEMENT_ORDER" : "CREATE_MOVEMENT_ORDER", "AcquisitionOrder", id,
            new { reference_number = referenceNumber, lines = lines.Count }, user.IpAddress);
        return new AcquisitionResult($"تم حفظ أمر التحرك رقم {referenceNumber}", id);
    }

    // ------------------------------------------------------------------ suppression en cascade

    public async Task<AcquisitionResult> HandleAsync(DeleteMovementOrderCommand command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Equipment);
        await RequireOrderAsync(db, command.OrderId, "equipment");
        var result = await deleter.DeleteOrderAsync(Clean(command.OrderId), command.Reason);
        return new AcquisitionResult(result.DocumentNumber is not null
            ? $"تم حذف أمر التحرك {result.ReferenceNumber} وسند C11 المرتبط وكل الإدخالات التابعة له"
            : $"تم حذف أمر التحرك {result.ReferenceNumber}");
    }

    // ------------------------------------------------------------------ 2. C11 à partir de l'O.M

    public async Task<AcquisitionResult> HandleAsync(GenerateC11Command command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Equipment);
        var order = await RequireOrderAsync(db, command.OrderId, "equipment");
        if (!string.IsNullOrEmpty(order.C11DocumentId)) throw new BusinessRuleException("تم إنشاء سند C11 لهذا الأمر مسبقاً", 409);
        var documentDate = Clean(command.DocumentDate) is { Length: > 0 } d ? d : Today();
        if (!IsIsoDate(documentDate)) throw new BusinessRuleException("تاريخ سند C11 غير صالح", 400);

        var lines = await LinesAsync(db, order.Id);
        var units = await organisation.GetUnitsAsync(activeOnly: false);
        var supplier = units.FirstOrDefault(u => u.Id == order.SupplierUnitId);
        var recipient = units.FirstOrDefault(u => u.Id == order.ReceivingUnitId);
        var saved = GEMI.SharedKernel.Catalog.EquipmentCatalog.ParseJsonObject(order.UnitSnapshotJson);
        var profile = await organisation.GetProfileAsync();
        var documentId = $"doc-{Guid.NewGuid()}";
        var documentNumber = await documents.NextAnnualNumberAsync("C11", DocumentYear(documentDate));

        var snapshot = new JsonObject
        {
            ["organization"] = new JsonObject
            {
                ["institution_name"] = profile?.InstitutionName ?? "",
                ["institution_name_fr"] = profile?.InstitutionNameFr ?? "",
                ["institution_acronym_fr"] = string.IsNullOrEmpty(profile?.InstitutionAcronymFr) ? "E.S.G" : profile.InstitutionAcronymFr,
                ["unit_name"] = profile?.UnitName ?? "",
                ["managing_service"] = profile?.ManagingService ?? "",
            },
            ["source_unit"] = saved["supplier_unit"] is JsonObject s ? s.DeepClone() : UnitLabel(supplier),
            ["target_unit"] = saved["receiving_unit"] is JsonObject r ? r.DeepClone() : UnitLabel(recipient),
            ["acquisition_order_id"] = order.Id,
            ["c11_operation"] = "receipt",
            ["c11_operation_label"] = C11OperationLabel,
            ["c11_supplier_name"] = supplier is null ? "" : First(supplier.NameAr, supplier.Name) ?? "",
            ["c11_recipient_name"] = recipient is null ? "" : First(recipient.NameAr, recipient.Name) ?? "",
            ["c11_movement_order_number"] = order.ReferenceNumber,
            ["c11_movement_order_date"] = order.ReferenceDate ?? "",
            ["c11_plan_year"] = order.PlanYear ?? "",
            ["c11_is_out_of_plan"] = order.IsOutOfPlan,
            ["c11_document_date"] = documentDate,
            ["c11_exit_voucher_number"] = "",
            ["c11_exit_voucher_date"] = "",
            ["c11_dispatch_reference"] = string.Join(" — ", new[] { order.ReferenceNumber, order.ReferenceDate }.Where(v => !string.IsNullOrEmpty(v))),
            ["c11_transfer_reference"] = !string.IsNullOrEmpty(order.PlanYear) ? $"مخطط التجهيز {order.PlanYear}" : order.Notes ?? "",
            ["c11_expected_lines"] = ExpectedLines(lines, delivered: false),
        };

        await documents.CreateC11Async(new C11DocumentHeader(
            documentId, documentNumber, $"سند C11 - أمر التحرك رقم {order.ReferenceNumber}", ParseDate(documentDate),
            order.SupplierUnitId, order.ReceivingUnitId, order.ReferenceNumber, order.ReferenceDate, order.PlanYear,
            null, null, order.IsOutOfPlan, order.Notes, "C11-ACQ-1.0", GEMI.SharedKernel.Json.JsonText.Write(snapshot), Status: "Approved"));
        await db.ExecuteAsync(
            "UPDATE acquisition_orders SET c11_document_id = @documentId, status = 'C11Issued', updated_at = CURRENT_TIMESTAMP WHERE id = @id",
            new { documentId, id = order.Id });

        await audit.WriteAsync(user.UserId, "GENERATE_C11_FROM_OM", "AccountingDocument", documentId,
            new { number = documentNumber, movement_order = order.ReferenceNumber }, user.IpAddress);
        return new AcquisitionResult($"تم إنشاء سند C11 رقم {documentNumber} انطلاقاً من أمر التحرك {order.ReferenceNumber}",
            order.Id, documentId, documentNumber);
    }

    public async Task<AcquisitionResult> HandleAsync(UpdateC11Command command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Equipment);
        var order = await RequireOrderAsync(db, command.OrderId, "equipment");
        if (string.IsNullOrEmpty(order.C11DocumentId)) throw new BusinessRuleException("سند C11 غير منشأ لهذا الأمر بعد", 400);
        var f = command.Form;
        var documentDate = Clean(f.DocumentDate);
        var documentNumber = Clean(f.DocumentNumber);
        var notes = Clean(f.Notes);
        if (!IsIsoDate(documentDate)) throw new BusinessRuleException("تاريخ سند C11 غير صالح", 400);

        await UpdateExpectedLinesAsync(db, documents, order, CleanLines(f.Lines));
        await documents.UpdateC11DetailsAsync(order.C11DocumentId, NullIfEmpty(documentNumber), documentDate, NullIfEmpty(notes));
        var snapshot = await SnapshotAsync(documents, order.C11DocumentId);
        snapshot["c11_document_date"] = documentDate;
        if (notes.Length > 0) snapshot["notes"] = notes;
        await SaveSnapshotAsync(documents, order.C11DocumentId, snapshot);

        await audit.WriteAsync(user.UserId, "UPDATE_C11_DETAILS", "AccountingDocument", order.C11DocumentId,
            new { order_id = order.Id, document_date = documentDate, document_number = documentNumber }, user.IpAddress);
        return new AcquisitionResult("تم تحديث بيانات سند C11 بنجاح", order.Id);
    }
}
