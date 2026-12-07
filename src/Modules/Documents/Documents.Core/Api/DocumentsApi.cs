using System.Text.Json.Nodes;
using GEMI.Modules.Documents.Contracts;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Documents.Core.Api;

internal sealed class DocumentsApi(IDbSession db, Features.Workflow.DocumentEngine engine) : IDocumentsApi
{
    public Task<DocumentRef?> FindByNumberAsync(string number) =>
        db.QueryFirstOrDefaultAsync<DocumentRef>(
            "SELECT id, number, type, target_unit_id FROM accounting_documents WHERE number = @number LIMIT 1", new { number });

    public Task<string> NextAnnualNumberAsync(string type, int year) => engine.NextAnnualNumberAsync(type, year);

    public async Task CreateC11Async(C11DocumentHeader h)
    {
        await db.ExecuteAsync("""
            INSERT INTO accounting_documents (
              id, type, number, title, issued_at, status, source_unit_id, target_unit_id, executed_at, rule_version,
              movement_order_number, movement_order_date, equipment_plan_year, exit_voucher_number, exit_voucher_date,
              is_out_of_plan, notes)
            VALUES (@Id, 'C11', @Number, @Title, @IssuedAt, @Status, @SourceUnitId, @TargetUnitId,
              CASE WHEN @Status = 'Executed' THEN CURRENT_TIMESTAMP END, @RuleVersion,
              @MovementOrderNumber, @MovementOrderDate, @EquipmentPlanYear, @ExitVoucherNumber, @ExitVoucherDate,
              @IsOutOfPlan, @Notes)
            """, h);
        await db.ExecuteAsync(
            "INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@Id, @SnapshotJson)", h);
    }

    public async Task CreateC12Async(C12DocumentHeader h)
    {
        await db.ExecuteAsync("""
            INSERT INTO accounting_documents (
              id, type, number, title, issued_at, status, source_unit_id, target_unit_id, personnel_id, executed_at, rule_version)
            VALUES (@Id, 'C12', @Number, @Title, CURRENT_TIMESTAMP, 'Executed', @SourceUnitId, @TargetUnitId, @PersonnelId,
              CURRENT_TIMESTAMP, @RuleVersion)
            """, h);
        await db.ExecuteAsync(
            "INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@Id, @SnapshotJson)", h);
    }

    public Task AddLineAsync(DocumentLineEntry l) => db.ExecuteAsync("""
        INSERT INTO accounting_document_lines (
          id, document_id, equipment_id, component_id, consumable_id, line_order, article_code, nomenclature, material_details,
          registration_number, serial_number, quantity_requested, quantity_delivered, quantity_remaining, unit_price,
          quantity_after, audit_note, parent_inventory_number)
        VALUES (@id, @DocumentId, @EquipmentId, @ComponentId, @ConsumableId, @LineOrder, @ArticleCode, @Nomenclature, @MaterialDetails,
          @RegistrationNumber, @SerialNumber, @QuantityRequested, @QuantityDelivered, @QuantityRemaining, @UnitPrice,
          @QuantityAfter, NULL, @ParentInventoryNumber)
        """, new
    {
        id = l.ConsumableId is null ? $"line-{Guid.NewGuid()}" : $"line-cons-{Guid.NewGuid()}",
        l.DocumentId, l.EquipmentId, l.ComponentId, l.ConsumableId, l.LineOrder, l.ArticleCode, l.Nomenclature, l.MaterialDetails,
        l.RegistrationNumber, l.SerialNumber, l.QuantityRequested, l.QuantityDelivered, l.QuantityRemaining, l.UnitPrice,
        l.QuantityAfter, l.ParentInventoryNumber,
    });

    public Task RecordMovementAsync(AssetMovementEntry m) => db.ExecuteAsync("""
        INSERT INTO accounting_movements (
          id, document_id, document_number, document_type, equipment_id, movement_type, scope, impacts,
          actor_user_id, idempotency_key, rule_version, before_state, after_state, occurred_at, created_at)
        VALUES (@id, @DocumentId, @DocumentNumber, @DocumentType, @EquipmentId, @MovementType, @Scope, @Impacts,
          @ActorUserId, @IdempotencyKey, @RuleVersion, @BeforeStateJson, @AfterStateJson, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        """, new
    {
        id = $"mov-{Guid.NewGuid()}",
        m.DocumentId, m.DocumentNumber, m.DocumentType, m.EquipmentId, m.MovementType, m.Scope, m.Impacts,
        m.ActorUserId, m.IdempotencyKey, m.RuleVersion, m.BeforeStateJson, m.AfterStateJson,
    });

    public async Task<int> MaxLineOrderAsync(string documentId) =>
        await db.ExecuteScalarAsync<int?>(
            "SELECT MAX(line_order) FROM accounting_document_lines WHERE document_id = @documentId", new { documentId }) ?? 0;

    public async Task RecordC11EntryAsync(C11EquipmentEntry e)
    {
        var movementId = $"mov-{Guid.NewGuid()}";
        await db.ExecuteAsync("""
            INSERT INTO accounting_document_lines (
              id, document_id, equipment_id, line_order, article_code, nomenclature, material_details, registration_number,
              serial_number, quantity_requested, quantity_delivered, quantity_remaining, quantity_invoiced, unit_price,
              quantity_after, audit_note, account_code, storage_position, unit_or_service)
            VALUES (@lineId, @DocumentId, @EquipmentId, @LineOrder, @ArticleCode, @Nomenclature, @MaterialDetails, @RegistrationNumber,
              @SerialNumber, 1, 1, 0, 1, @UnitPrice, 1, NULL, @AccountCode, @StoragePosition, @UnitOrService)
            """, new
        {
            lineId = $"line-{Guid.NewGuid()}", e.DocumentId, e.EquipmentId, e.LineOrder, e.ArticleCode, e.Nomenclature,
            e.MaterialDetails, e.RegistrationNumber, e.SerialNumber, e.UnitPrice, e.AccountCode, e.StoragePosition, e.UnitOrService,
        });
        await db.ExecuteAsync("""
            INSERT INTO accounting_movements (
              id, document_id, document_number, document_type, equipment_id, movement_type, scope, impacts,
              actor_user_id, idempotency_key, rule_version, before_state, after_state, occurred_at, created_at)
            VALUES (@movementId, @DocumentId, @DocumentNumber, 'C11', @EquipmentId, 'ExternalAssetEntry', 'ExternalInbound', @Impacts,
              @ActorUserId, @IdempotencyKey, @RuleVersion, '{}', @AfterStateJson, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            """, new
        {
            movementId, e.DocumentId, e.DocumentNumber, e.EquipmentId, e.Impacts, e.ActorUserId, e.IdempotencyKey, e.RuleVersion, e.AfterStateJson,
        });
        if (e.JournalDetails is not null)
        {
            await db.ExecuteAsync("""
                INSERT INTO journal_c13 (id, movement_id, document_number, direction, equipment_id, details)
                VALUES (@id, @movementId, @DocumentNumber, 'Entrée externe', @EquipmentId, @JournalDetails)
                """, new { id = $"j13-{Guid.NewGuid()}", movementId, e.DocumentNumber, e.EquipmentId, e.JournalDetails });
        }
    }

    public Task<DocumentStatusRef?> GetStatusAsync(string documentId) => db.QueryFirstOrDefaultAsync<DocumentStatusRef>(
        "SELECT id, type, number, status FROM accounting_documents WHERE id = @documentId", new { documentId });

    // ------------------------------------------------------------------ C11 issu d'un ordre de mouvement (app/api/acquisitions)

    public Task<string?> GetSnapshotJsonAsync(string documentId) => db.ExecuteScalarAsync<string>(
        "SELECT payload_json FROM accounting_document_snapshots WHERE document_id = @documentId", new { documentId });

    public async Task SaveSnapshotJsonAsync(string documentId, string payloadJson)
    {
        var changed = await db.ExecuteAsync(
            "UPDATE accounting_document_snapshots SET payload_json = @payloadJson WHERE document_id = @documentId", new { documentId, payloadJson });
        if (changed == 0)
        {
            await db.ExecuteAsync(
                "INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@documentId, @payloadJson)", new { documentId, payloadJson });
        }
    }

    public Task UpdateC11OrderReferencesAsync(C11OrderReferences r) => db.ExecuteAsync("""
        UPDATE accounting_documents
        SET movement_order_number = @MovementOrderNumber, movement_order_date = @MovementOrderDate, equipment_plan_year = @EquipmentPlanYear,
            is_out_of_plan = @IsOutOfPlan, source_unit_id = @SourceUnitId, target_unit_id = @TargetUnitId,
            title = @Title, updated_at = CURRENT_TIMESTAMP
        WHERE id = @DocumentId
        """, r);

    public async Task UpdateC11DetailsAsync(string documentId, string? number, string issuedAt, string? notes)
    {
        if (!string.IsNullOrEmpty(number))
        {
            await db.ExecuteAsync(
                "UPDATE accounting_documents SET number = @number, issued_at = @issuedAt, notes = @notes, updated_at = CURRENT_TIMESTAMP WHERE id = @documentId",
                new { number, issuedAt, notes, documentId });
            await db.ExecuteAsync("UPDATE accounting_movements SET document_number = @number WHERE document_id = @documentId", new { number, documentId });
            await db.ExecuteAsync("""
                UPDATE journal_c13 SET document_number = @number
                WHERE movement_id IN (SELECT id FROM accounting_movements WHERE document_id = @documentId)
                """, new { number, documentId });
        }
        else
        {
            await db.ExecuteAsync(
                "UPDATE accounting_documents SET issued_at = @issuedAt, notes = @notes, updated_at = CURRENT_TIMESTAMP WHERE id = @documentId",
                new { issuedAt, notes, documentId });
        }
    }

    public Task SetC11ExitVoucherAsync(string documentId, string? voucherNumber, string? voucherDate) => db.ExecuteAsync("""
        UPDATE accounting_documents SET exit_voucher_number = @voucherNumber, exit_voucher_date = @voucherDate, updated_at = CURRENT_TIMESTAMP
        WHERE id = @documentId
        """, new { documentId, voucherNumber, voucherDate });

    public Task SetC11StatusAsync(string documentId, string status) => db.ExecuteAsync("""
        UPDATE accounting_documents
        SET status = @status,
            executed_at = CASE WHEN @status = 'Approved' THEN NULL ELSE COALESCE(executed_at, CURRENT_TIMESTAMP) END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = @documentId
        """, new { documentId, status });

    public async Task RemoveC11EntryAsync(string documentId, string equipmentId, string lineId)
    {
        await db.ExecuteAsync("""
            DELETE FROM journal_c13 WHERE equipment_id = @equipmentId
              AND movement_id IN (SELECT id FROM accounting_movements WHERE document_id = @documentId)
            """, new { documentId, equipmentId });
        await db.ExecuteAsync("DELETE FROM accounting_movements WHERE document_id = @documentId AND equipment_id = @equipmentId",
            new { documentId, equipmentId });
        await db.ExecuteAsync("DELETE FROM accounting_document_lines WHERE id = @lineId", new { lineId });
    }

    public async Task UpdateC11EntryAsync(C11EntryUpdate u)
    {
        if (u.EquipmentChanged)
        {
            await db.ExecuteAsync("""
                UPDATE accounting_movements SET idempotency_key = @key, after_state = @afterState
                WHERE document_id = @DocumentId AND equipment_id = @EquipmentId
                """, new
            {
                key = $"entry-{u.InventoryNumber}", u.DocumentId, u.EquipmentId,
                afterState = JsonText.Serialize(new { inventory_number = u.InventoryNumber, designation = u.Designation, state = "InStock" }),
            });
        }
        await db.ExecuteAsync("""
            UPDATE accounting_document_lines
            SET nomenclature = @Designation, material_details = @MaterialDetails, registration_number = @InventoryNumber, serial_number = @SerialNumber
            WHERE id = @LineId
            """, u);
    }

    public async Task RevertC12EquipmentAsync(string documentId)
    {
        var doc = await engine.GetDocumentAsync(documentId);
        if (doc is not null) await engine.RevertC12EquipmentAsync(doc);
    }

    public Task PurgeAsync(string documentId) => engine.PurgeAsync(documentId);

    // ------------------------------------------------------------------ dossiers de maintenance (app/api/maintenance)

    public Task<string> NextAnnualNumberAsync(string type, int year, string? movementKind) =>
        engine.NextAnnualNumberAsync(type, year, movementKind);

    public async Task<bool> NumberExistsAsync(string number, string? exceptId = null) =>
        await db.ExecuteScalarAsync<string>(
            "SELECT id FROM accounting_documents WHERE number = @number AND (@exceptId IS NULL OR id <> @exceptId) LIMIT 1",
            new { number, exceptId }) is not null;

    private Task JournalAsync(string documentNumber, string equipmentId, string direction, string details) => db.ExecuteAsync("""
        INSERT INTO journal_c13 (id, document_number, recorded_at, equipment_id, direction, details)
        VALUES (@id, @documentNumber, CURRENT_TIMESTAMP, @equipmentId, @direction, @details)
        """, new { id = $"j-{Guid.NewGuid()}", documentNumber, equipmentId, direction, details });

    public async Task CreateC7RepairAsync(C7RepairOrder o)
    {
        await db.ExecuteAsync("""
            INSERT INTO accounting_documents (
              id, type, number, title, status, source_unit_id, target_unit_id, issued_at, executed_at, rule_version, notes)
            VALUES (@DocumentId, 'C7', @Number, 'أمر وسند تصليح عتاد (C7)', 'Executed', @SourceUnitId, @TargetUnitId, @IssuedAt,
              CURRENT_TIMESTAMP, 'C7-MAINT-1.0', @Notes)
            """, o);
        await db.ExecuteAsync(
            "INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@DocumentId, @SnapshotJson)", o);
        await db.ExecuteAsync("""
            INSERT INTO accounting_document_lines (
              id, document_id, equipment_id, line_order, article_code, nomenclature, material_details,
              registration_number, serial_number, quantity_requested, quantity_delivered, quantity_remaining, quantity_after,
              storage_position, unit_or_service)
            VALUES (@lineId, @DocumentId, @EquipmentId, 1, @ArticleCode, @Nomenclature, @MaterialDetails, @RegistrationNumber, @SerialNumber,
              1, 1, 0, 1, @StoragePosition, @UnitOrService)
            """, new
        {
            lineId = $"line-{Guid.NewGuid()}", o.DocumentId, o.EquipmentId, o.ArticleCode, o.Nomenclature, o.MaterialDetails,
            o.RegistrationNumber, o.SerialNumber, o.StoragePosition, o.UnitOrService,
        });
        await RecordMovementAsync(new AssetMovementEntry(o.DocumentId, o.Number, "C7", o.EquipmentId, "RepairSent", "External", "C1,Audit",
            o.ActorUserId, o.IdempotencyKey, "C7-MAINT-1.0", o.BeforeStateJson, o.AfterStateJson));
        await JournalAsync(o.Number, o.EquipmentId, o.JournalDirection, o.JournalDetails);
    }

    public async Task RecordRepairReturnAsync(RepairReturnEntry e)
    {
        await RecordMovementAsync(new AssetMovementEntry(e.DocumentId!, e.DocumentNumber, "C7", e.EquipmentId, "RepairReturned", "External",
            "C1,Audit", e.ActorUserId, e.IdempotencyKey, "C7-MAINT-1.0", e.BeforeStateJson, e.AfterStateJson));
        await JournalAsync(e.DocumentNumber, e.EquipmentId, e.JournalDirection, e.JournalDetails);
    }

    public async Task UpdateC7RepairAsync(C7RepairUpdate u)
    {
        await db.ExecuteAsync("""
            UPDATE accounting_documents
            SET number = @Number, issued_at = @IssuedAt, notes = @Notes, source_unit_id = COALESCE(@SourceUnitId, source_unit_id),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @DocumentId
            """, u);
        var previous = await db.ExecuteScalarAsync<string>(
            "SELECT payload_json FROM accounting_document_snapshots WHERE document_id = @DocumentId", u);
        JsonObject snapshot;
        try
        {
            snapshot = string.IsNullOrWhiteSpace(previous) ? [] : JsonNode.Parse(previous) as JsonObject ?? [];
        }
        catch (System.Text.Json.JsonException)
        {
            snapshot = [];
        }
        var oldRequester = snapshot["c7_requester_name"] is JsonValue r && r.TryGetValue<string>(out var text) ? text : "";
        snapshot["c7_requester_name"] = string.IsNullOrEmpty(u.RequesterName) ? oldRequester : u.RequesterName;
        snapshot["c7_repairer_name"] = u.RepairerName;
        snapshot["c7_request"] = u.Request;
        snapshot["deposit_number"] = u.DepositNumber;
        snapshot["fault_description"] = u.FaultDescription;
        await db.ExecuteAsync("UPDATE accounting_document_snapshots SET payload_json = @payload WHERE document_id = @DocumentId",
            new { payload = JsonText.Write(snapshot), u.DocumentId });
        await db.ExecuteAsync("""
            UPDATE accounting_document_lines SET nomenclature = @Nomenclature, material_details = @MaterialDetails, serial_number = @SerialNumber,
              storage_position = @StoragePosition, unit_or_service = @UnitOrService
            WHERE document_id = @DocumentId
            """, u);
        await db.ExecuteAsync("UPDATE accounting_movements SET document_number = @Number WHERE document_id = @DocumentId", u);
        await db.ExecuteAsync(
            "UPDATE journal_c13 SET document_number = @Number WHERE equipment_id = @EquipmentId AND document_number = @OldNumber", u);
    }

    public async Task CreateAndExecuteRestitutionAsync(C12RestitutionDocument d)
    {
        await db.ExecuteAsync("""
            INSERT INTO accounting_documents (
              id, type, number, title, status, source_unit_id, target_unit_id, personnel_id, position_id, notes, issued_at, rule_version)
            VALUES (@DocumentId, 'C12', @Number, @Title, 'Draft', @SourceUnitId, @TargetUnitId, @PersonnelId, @PositionId, @Notes,
              @IssuedAt, @RuleVersion)
            """, d);
        await db.ExecuteAsync(
            "INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@DocumentId, @SnapshotJson)", d);
        await db.ExecuteAsync("""
            INSERT INTO accounting_document_lines (
              id, document_id, equipment_id, line_order, article_code, nomenclature, material_details,
              registration_number, serial_number, quantity_requested, quantity_delivered, quantity_remaining,
              unit_or_service, resulting_technical_state)
            VALUES (@lineId, @DocumentId, @EquipmentId, 1, @ArticleCode, @Nomenclature, @MaterialDetails, @RegistrationNumber, @SerialNumber,
              1, 1, 0, @UnitOrService, @ResultingTechnicalState)
            """, new
        {
            lineId = $"line-{Guid.NewGuid()}", d.DocumentId, d.EquipmentId, d.ArticleCode, d.Nomenclature, d.MaterialDetails,
            d.RegistrationNumber, d.SerialNumber, d.UnitOrService, d.ResultingTechnicalState,
        });
        var doc = await engine.GetDocumentAsync(d.DocumentId)
            ?? throw new GEMI.SharedKernel.Application.BusinessRuleException("C12 de réintégration introuvable", 500);
        await engine.ExecuteC12Async(doc);
    }
}
