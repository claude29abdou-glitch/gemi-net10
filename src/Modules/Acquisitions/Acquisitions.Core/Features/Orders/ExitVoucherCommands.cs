using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Equipements.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using static GEMI.Modules.Acquisitions.Core.Features.Orders.AcquisitionSupport;

namespace GEMI.Modules.Acquisitions.Core.Features.Orders;

/// <summary>
/// Étape 3 : bon de sortie, entrée détaillée en magasin (receive_equipment). Le matériel (un par N° de série, avec ses
/// composants) entre au registre et sur le C11 ; les accessoires / consommables entrent en stock.
/// </summary>
public sealed record ReceiveExitVoucherCommand(string OrderId, ExitVoucherForm Form) : ICommand<AcquisitionResult>;

/// <summary>Modification du numéro, de la date, du matériel et des quantités du bon de sortie (update_exit_voucher).</summary>
public sealed record UpdateExitVoucherCommand(string OrderId, ExitVoucherEditForm Form) : ICommand<AcquisitionResult>;

internal sealed class ExitVoucherHandlers(
    IDbSession db, ICurrentUser user, IAuditLog audit, IOrganisationApi organisation, IDocumentsApi documents,
    IEquipementsApi equipment, IConsommablesApi consumables)
    : ICommandHandler<ReceiveExitVoucherCommand, AcquisitionResult>,
      ICommandHandler<UpdateExitVoucherCommand, AcquisitionResult>
{
    private sealed class LinkedRow
    {
        public string Id { get; set; } = "";
        public string InventoryNumber { get; set; } = "";
        public string? Designation { get; set; }
        public string? Brand { get; set; }
        public string? Model { get; set; }
        public string? SerialNumber { get; set; }
        public string? CategoryId { get; set; }
        public string? LogisticState { get; set; }
        public string? ReceivedAt { get; set; }
    }

    private sealed class ReceivedRow
    {
        public string LineId { get; set; } = "";
        public string Id { get; set; } = "";
        public string InventoryNumber { get; set; } = "";
        public string? Designation { get; set; }
        public string? LogisticState { get; set; }
    }

    private sealed class SavedConsumable
    {
        public string Id { get; set; } = "";
        public string ConsumableId { get; set; } = "";
        public decimal Quantity { get; set; }
        public string? Designation { get; set; }
    }

    // ------------------------------------------------------------------ saisie du bon de sortie

    public async Task<AcquisitionResult> HandleAsync(ReceiveExitVoucherCommand command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Equipment);
        var f = command.Form;
        var order = await RequireOrderAsync(db, command.OrderId, "equipment");
        if (string.IsNullOrEmpty(order.C11DocumentId)) throw new BusinessRuleException("أنشئ سند C11 قبل إدخال وثيقة الخروج", 409);
        var c11 = await documents.GetStatusAsync(order.C11DocumentId);
        if (c11 is null || c11.Status == "Cancelled") throw new BusinessRuleException("سند C11 المرتبط غير موجود أو ملغى", 409);

        var voucherNumber = Clean(f.ExitVoucherNumber) is { Length: > 0 } number ? number : order.ReferenceNumber;
        var voucherDate = Clean(f.ExitVoucherDate) is { Length: > 0 } date ? date : Today();
        var orderLines = await LinesAsync(db, order.Id);
        var orderLineIds = orderLines.Select(l => l.Id).ToHashSet();
        string? ValidLine(string? id) => Clean(id) is { Length: > 0 } value && orderLineIds.Contains(value) ? value : null;

        var equipmentRows = f.Equipment.Select(row =>
        {
            var lineId = ValidLine(row.LineId);
            var designation = Clean(row.Designation);
            if (designation.Length == 0) designation = orderLines.FirstOrDefault(l => l.Id == lineId)?.Designation ?? "";
            return new AcquiredEquipmentInput(lineId, Clean(row.CategoryId), designation, Clean(row.Brand), Clean(row.Model),
                Clean(row.SerialNumber), Clean(row.InventoryNumber).ToUpperInvariant(), row.Components ?? new List<AcquiredComponentInput>());
        }).ToList();

        var existingIds = f.ExistingEquipmentIds.Select(Clean).Where(id => id.Length > 0).Distinct().ToList();
        var linkedEquipment = (await db.QueryAsync<LinkedRow>("""
            SELECT e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number, e.category_id, e.logistic_state, l.received_at
            FROM acquisition_order_equipment l JOIN equipment e ON e.id = l.equipment_id WHERE l.order_id = @orderId
            """, new { orderId = order.Id })).ToList();
        var existingEquipment = existingIds.Select(id => linkedEquipment.FirstOrDefault(item => item.Id == id)).ToList();
        if (existingEquipment.Any(item => item is null || !string.IsNullOrEmpty(item.ReceivedAt)))
        {
            throw new BusinessRuleException("بعض العتاد لم يعد متاحًا لهذه الوثيقة أو أُدخل سابقًا", 409);
        }
        var consumableRows = f.Consumables
            .Select(row => (LineId: ValidLine(row.LineId), ConsumableId: NullIfEmpty(row.ConsumableId), Designation: Clean(row.Designation),
                Quantity: (int)Math.Max(0, Math.Floor(row.Quantity))))
            .Where(row => (row.Designation.Length > 0 || row.ConsumableId is not null) && row.Quantity > 0)
            .ToList();
        if (linkedEquipment.Count > 0 && (existingEquipment.Count != linkedEquipment.Count || equipmentRows.Count > 0 || consumableRows.Count > 0))
        {
            throw new BusinessRuleException(
                "وثيقة الخروج لهذا الأمر تشمل جميع القطع المختارة فيه. إذا كانت القطع تتبع وثائق خروج مختلفة، أنشئ أمر تحرك مستقلاً لكل مجموعة.", 409);
        }
        if (equipmentRows.Count == 0 && existingEquipment.Count == 0 && consumableRows.Count == 0)
        {
            throw new BusinessRuleException("أدخل سطراً واحداً على الأقل في وثيقة الخروج", 400);
        }
        if (equipmentRows.Count + existingEquipment.Count > 500) throw new BusinessRuleException("لا يمكن أن تتجاوز وثيقة الخروج 500 جهاز", 400);

        var locationId = NullIfEmpty(f.LocationId) ?? await organisation.DefaultStorageLocationIdAsync(order.ReceivingUnitId);
        if (equipmentRows.Count > 0 && string.IsNullOrEmpty(locationId)) throw new BusinessRuleException("لا يوجد موقع تخزين مرتبط بالمخازن", 400);
        var storageLocation = string.IsNullOrEmpty(locationId) ? null
            : (await organisation.GetStorageLocationsAsync(activeOnly: false)).FirstOrDefault(l => l.Id == locationId);
        var storagePosition = storageLocation is null ? "" : First(storageLocation.Name, storageLocation.Code) ?? "";
        var recipient = (await organisation.GetUnitsAsync(activeOnly: false)).FirstOrDefault(u => u.Id == order.ReceivingUnitId);
        // Le destinataire de l'O.M (ex. ESG) peut différer de la structure qui détient le matériel (ex. C.I).
        var holderUnitId = await organisation.ResolveHolderUnitIdAsync(locationId, order.ReceivingUnitId);

        var receivedByLine = new Dictionary<string, decimal>();
        var extraLines = new List<(string Designation, decimal Quantity)>();
        void CountReceived(string? lineId, string designation, decimal quantity)
        {
            if (lineId is not null) receivedByLine[lineId] = receivedByLine.GetValueOrDefault(lineId) + quantity;
            else
            {
                var index = extraLines.FindIndex(e => e.Designation == designation);
                if (index >= 0) extraLines[index] = (designation, extraLines[index].Quantity + quantity);
                else extraLines.Add((designation, quantity));
            }
        }

        var lineOffset = await documents.MaxLineOrderAsync(c11.Id);
        var created = await equipment.RegisterAcquiredEquipmentAsync(new AcquiredEquipmentBatch(
            equipmentRows, voucherDate, holderUnitId, locationId, $"وثيقة الخروج رقم {voucherNumber} - أمر التحرك {order.ReferenceNumber}"));
        for (var index = 0; index < created.Count; index++)
        {
            var item = created[index];
            await documents.RecordC11EntryAsync(new C11EquipmentEntry(
                c11.Id, c11.Number, item.Id, lineOffset + index + 1, item.CategoryCode, item.Designation, item.MaterialDetails,
                item.InventoryNumber, item.SerialNumber, null, item.CategoryCode, storagePosition, recipient?.Name ?? "",
                user.UserId, $"entry-{item.InventoryNumber}", "C1", "C11-ACQ-1.0",
                JsonText.Serialize(new { inventory_number = item.InventoryNumber, designation = item.Designation, state = "InStock" })));
            CountReceived(item.LineId, item.Designation, 1);
        }

        for (var index = 0; index < existingEquipment.Count; index++)
        {
            var item = existingEquipment[index]!;
            var marked = await db.ExecuteAsync("""
                UPDATE acquisition_order_equipment SET received_at = CURRENT_TIMESTAMP
                WHERE order_id = @orderId AND equipment_id = @equipmentId AND received_at IS NULL
                """, new { orderId = order.Id, equipmentId = item.Id });
            if (marked != 1) throw new BusinessRuleException("تغيّر وضع أحد الأجهزة أثناء الحفظ", 409);
            await documents.RecordC11EntryAsync(new C11EquipmentEntry(
                c11.Id, c11.Number, item.Id, lineOffset + created.Count + index + 1, item.CategoryId ?? "", item.Designation ?? "",
                string.Join(" - ", new[] { item.Brand, item.Model }.Where(v => !string.IsNullOrEmpty(v))),
                item.InventoryNumber, NullIfEmpty(item.SerialNumber), null, item.CategoryId ?? "", storagePosition, recipient?.Name ?? "",
                user.UserId, $"entry-{item.InventoryNumber}", "C1", "C11-ACQ-1.0",
                JsonText.Serialize(new { inventory_number = item.InventoryNumber, designation = item.Designation, state = item.LogisticState })));
            CountReceived(orderLines.FirstOrDefault(l => l.Designation == item.Designation)?.Id, item.Designation ?? "", 1);
        }

        foreach (var row in consumableRows)
        {
            var article = await consumables.ResolveAcquisitionArticleAsync(new AcquisitionArticleRequest(
                row.ConsumableId, row.Designation, null, null, null, null));
            if (article.Created)
            {
                await audit.WriteAsync(user.UserId, "CREATE_CONSUMABLE", "Consumable", article.Id,
                    new { code = article.Code, designation = article.Designation, source = "acquisition" }, user.IpAddress);
            }
            await consumables.RecordAcquisitionEntryAsync(new ConsumableAcquisitionEntry(
                article.Id, c11.Id, row.Quantity, order.ReceivingUnitId, voucherNumber, voucherDate,
                $"وثيقة الخروج رقم {voucherNumber} - أمر التحرك {order.ReferenceNumber}", user.UserId));
            CountReceived(row.LineId, row.Designation.Length > 0 ? row.Designation : article.Designation, row.Quantity);
        }

        // Lignes de l'O.M : quantités reçues, lignes hors O.M et statut.
        foreach (var (lineId, quantity) in receivedByLine)
        {
            await db.ExecuteAsync("UPDATE acquisition_order_lines SET quantity_received = quantity_received + @quantity WHERE id = @lineId",
                new { quantity, lineId });
        }
        var nextOrder = orderLines.Count;
        foreach (var (designation, quantity) in extraLines)
        {
            nextOrder++;
            await db.ExecuteAsync("""
                INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity, quantity_received)
                VALUES (@id, @orderId, @lineOrder, @designation, 0, @quantity)
                """, new { id = $"acql-{Guid.NewGuid()}", orderId = order.Id, lineOrder = nextOrder, designation, quantity });
        }
        var refreshed = await LinesAsync(db, order.Id);
        var fullyReceived = refreshed.All(l => l.QuantityReceived >= l.Quantity);
        await db.ExecuteAsync("""
            UPDATE acquisition_orders
            SET exit_voucher_number = @voucherNumber, exit_voucher_date = @voucherDate, received_at = @voucherDate, status = @status,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { voucherNumber, voucherDate, status = fullyReceived ? "Received" : "PartiallyReceived", id = order.Id });

        // C11 : référence du bon de sortie et quantités livrées par ligne.
        await documents.SetC11ExitVoucherAsync(c11.Id, voucherNumber, voucherDate);
        await documents.SetC11StatusAsync(c11.Id, "Executed");
        var snapshot = await SnapshotAsync(documents, c11.Id);
        snapshot["c11_exit_voucher_number"] = voucherNumber;
        snapshot["c11_exit_voucher_date"] = voucherDate;
        snapshot["c11_supporting_document"] = string.Join(" — ", new[] { voucherNumber, voucherDate }.Where(v => v.Length > 0));
        snapshot["c11_expected_lines"] = ExpectedLines(refreshed);
        await SaveSnapshotAsync(documents, c11.Id, snapshot);

        await audit.WriteAsync(user.UserId, "RECEIVE_EXIT_VOUCHER", "AcquisitionOrder", order.Id, new
        {
            exit_voucher_number = voucherNumber, equipment = equipmentRows.Count, consumables = consumableRows.Count, c11 = c11.Number,
        }, user.IpAddress);
        return new AcquisitionResult(
            $"تم إدخال وثيقة الخروج رقم {voucherNumber}: {equipmentRows.Count + existingEquipment.Count} جهاز و {consumableRows.Count} سطر مستهلكات",
            order.Id);
    }

    // ------------------------------------------------------------------ modification du bon de sortie

    public async Task<AcquisitionResult> HandleAsync(UpdateExitVoucherCommand command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Equipment);
        var f = command.Form;
        var order = await RequireOrderAsync(db, command.OrderId, "equipment");
        var voucherNumber = Clean(f.ExitVoucherNumber);
        var voucherDate = Clean(f.ExitVoucherDate) is { Length: > 0 } date ? date : Today();
        var notes = Clean(f.Notes);
        if (voucherNumber.Length == 0) throw new BusinessRuleException("رقم وثيقة الخروج إجباري", 400);
        var documentId = order.C11DocumentId ?? "";

        var receivedRows = (await db.QueryAsync<ReceivedRow>("""
            SELECT l.id AS line_id, e.id, e.inventory_number, e.designation, e.logistic_state
            FROM accounting_document_lines l JOIN equipment e ON e.id = l.equipment_id WHERE l.document_id = @documentId
            """, new { documentId })).ToList();
        var submittedIds = f.Equipment.Select(row => Clean(row.Id)).ToList();
        var removedIds = f.RemoveEquipmentIds.Select(Clean).ToHashSet();
        var expectedIds = receivedRows.Select(r => r.Id).ToList();
        if (submittedIds.Distinct().Count() != submittedIds.Count
            || submittedIds.Concat(removedIds).Any(id => !expectedIds.Contains(id))
            || submittedIds.Concat(removedIds).Distinct().Count() != expectedIds.Count)
        {
            throw new BusinessRuleException("La liste des articles a changé. Rechargez le bon de sortie.", 409);
        }
        var savedConsumables = (await db.QueryAsync<SavedConsumable>("""
            SELECT m.id, m.consumable_id, m.quantity, c.designation
            FROM consumable_movements m JOIN consumables c ON c.id = m.consumable_id
            WHERE m.document_id = @documentId AND m.movement_type = 'ACQUISITION'
            """, new { documentId })).ToList();
        if (f.Consumables.Select(c => Clean(c.Id)).Distinct().Count() != savedConsumables.Count
            || f.Consumables.Any(c => savedConsumables.All(saved => saved.Id != Clean(c.Id))))
        {
            throw new BusinessRuleException("La liste des consommables a changé. Rechargez le bon de sortie.", 409);
        }

        if (documentId.Length > 0)
        {
            var byId = receivedRows.ToDictionary(r => r.Id);
            foreach (var id in removedIds)
            {
                var previous = byId[id];
                var later = await db.ExecuteScalarAsync<int?>("""
                    SELECT 1 FROM accounting_document_lines WHERE equipment_id = @id AND document_id <> @documentId
                    UNION SELECT 1 FROM accounting_movements WHERE equipment_id = @id AND document_id <> @documentId LIMIT 1
                    """, new { id, documentId });
                if (previous.LogisticState != "InStock" || later is not null)
                {
                    throw new BusinessRuleException($"L’article {previous.InventoryNumber} a déjà été utilisé et ne peut être retiré", 409);
                }
                var linked = await db.ExecuteScalarAsync<int?>(
                    "SELECT 1 FROM acquisition_order_equipment WHERE order_id = @orderId AND equipment_id = @id", new { orderId = order.Id, id });
                await documents.RemoveC11EntryAsync(documentId, id, previous.LineId);
                if (linked is not null)
                {
                    await db.ExecuteAsync("UPDATE acquisition_order_equipment SET received_at = NULL WHERE order_id = @orderId AND equipment_id = @id",
                        new { orderId = order.Id, id });
                }
                else
                {
                    await equipment.DeleteEquipmentAsync([id]);
                }
                var expected = await db.ExecuteScalarAsync<string>("""
                    SELECT id FROM acquisition_order_lines WHERE order_id = @orderId AND designation = @designation AND quantity_received > 0
                    ORDER BY line_order LIMIT 1
                    """, new { orderId = order.Id, designation = previous.Designation });
                if (expected is not null)
                {
                    await db.ExecuteAsync("UPDATE acquisition_order_lines SET quantity_received = quantity_received - 1 WHERE id = @expected", new { expected });
                }
            }

            foreach (var row in f.Equipment)
            {
                var previous = byId[Clean(row.Id)];
                var update = await equipment.UpdateAcquiredEquipmentAsync(new AcquiredEquipmentEdit(
                    previous.Id, documentId, row.InventoryNumber, row.Designation, row.Brand, row.Model, row.SerialNumber, row.Components));
                if (update is null) continue;
                await documents.UpdateC11EntryAsync(new C11EntryUpdate(documentId, previous.Id, previous.LineId, update.EquipmentChanged,
                    update.InventoryNumber, update.Designation, update.SerialNumber, update.MaterialDetails));
            }

            var savedById = savedConsumables.ToDictionary(c => c.Id);
            foreach (var (id, quantity) in f.Consumables)
            {
                var previous = savedById[Clean(id)];
                var designation = previous.Designation ?? "";
                if (quantity < 0 || quantity != Math.Floor(quantity)) throw new BusinessRuleException($"Quantité invalide pour {designation}", 400);
                var difference = quantity - previous.Quantity;
                if (difference == 0) continue;
                await consumables.AdjustAcquisitionEntryAsync(previous.Id, previous.ConsumableId, quantity, difference, designation);
                var expected = await db.ExecuteScalarAsync<string>(
                    "SELECT id FROM acquisition_order_lines WHERE order_id = @orderId AND designation = @designation ORDER BY line_order LIMIT 1",
                    new { orderId = order.Id, designation });
                if (expected is not null)
                {
                    await db.ExecuteAsync("""
                        UPDATE acquisition_order_lines
                        SET quantity_received = CASE WHEN quantity_received + @difference < 0 THEN 0 ELSE quantity_received + @difference END
                        WHERE id = @expected
                        """, new { difference, expected });
                }
            }

            var refreshed = await LinesAsync(db, order.Id);
            var remainingEntries = await db.ExecuteScalarAsync<int>(
                "SELECT COUNT(*) FROM accounting_document_lines WHERE document_id = @documentId", new { documentId });
            var remainingConsumables = await db.ExecuteScalarAsync<int>(
                "SELECT COUNT(*) FROM consumable_movements WHERE document_id = @documentId", new { documentId });
            var status = remainingEntries + remainingConsumables == 0 ? "C11Issued"
                : refreshed.All(l => l.QuantityReceived >= l.Quantity) ? "Received" : "PartiallyReceived";
            await db.ExecuteAsync("UPDATE acquisition_orders SET status = @status WHERE id = @id", new { status, id = order.Id });
            await documents.SetC11StatusAsync(documentId, status == "C11Issued" ? "Approved" : "Executed");
            var expectedSnapshot = await SnapshotAsync(documents, documentId);
            expectedSnapshot["c11_expected_lines"] = ExpectedLines(refreshed);
            await SaveSnapshotAsync(documents, documentId, expectedSnapshot);
        }

        await db.ExecuteAsync("""
            UPDATE acquisition_orders
            SET exit_voucher_number = @voucherNumber, exit_voucher_date = @voucherDate, notes = COALESCE(@notes, notes), updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { voucherNumber, voucherDate, notes = NullIfEmpty(notes), id = order.Id });
        if (documentId.Length > 0)
        {
            await documents.SetC11ExitVoucherAsync(documentId, voucherNumber, voucherDate);
            var snapshot = await SnapshotAsync(documents, documentId);
            snapshot["c11_exit_voucher_number"] = voucherNumber;
            snapshot["c11_exit_voucher_date"] = voucherDate;
            snapshot["c11_supporting_document"] = string.Join(" — ", new[] { voucherNumber, voucherDate }.Where(v => v.Length > 0));
            await SaveSnapshotAsync(documents, documentId, snapshot);
            await consumables.UpdateDocumentEntriesReferenceAsync(documentId, voucherNumber, voucherDate);
        }

        await audit.WriteAsync(user.UserId, "UPDATE_EXIT_VOUCHER", "AcquisitionOrder", order.Id,
            new { exit_voucher_number = voucherNumber, exit_voucher_date = voucherDate }, user.IpAddress);
        return new AcquisitionResult($"تم تحديث وثيقة الخروج رقم {voucherNumber}", order.Id);
    }
}
