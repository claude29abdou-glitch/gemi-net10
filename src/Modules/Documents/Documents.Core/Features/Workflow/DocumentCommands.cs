using GEMI.Modules.Documents.Contracts.Extensibility;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Identite.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using System.Text.RegularExpressions;

namespace GEMI.Modules.Documents.Core.Features.Workflow;

/// <summary>Réponse d'une opération sur un document : message affiché et, s'il y a lieu, id du document à prévisualiser.</summary>
public sealed record DocumentActionResult(string Message, string? Id = null, string? Number = null);

/// <summary>POST /api/documents : crée et approuve le document (un C12 est exécuté immédiatement).</summary>
public sealed record CreateDocumentCommand(DocumentForm Form) : ICommand<DocumentActionResult>;

/// <summary>PUT action « edit_items » : articles, bénéficiaire, date ou numéro d'un C12 existant.</summary>
public sealed record EditC12ItemsCommand(string Id, DocumentForm Form) : ICommand<DocumentActionResult>;

/// <summary>
/// Modification d'un C12 avec un NOUVEAU numéro : l'ancien C12 est annulé (son matériel et ses consommables reviennent
/// où ils étaient) et reste dans l'archive avec la mention « Remplacé par … » ; un nouveau C12 est émis avec les articles saisis.
/// </summary>
public sealed record ReplaceC12Command(string Id, DocumentForm Form) : ICommand<DocumentActionResult>;

/// <summary>PUT action « edit_standalone » : C11 ou C7 sans mouvement de stock.</summary>
public sealed record EditStandaloneDocumentCommand(string Id, DocumentForm Form) : ICommand<DocumentActionResult>;

/// <summary>PUT action « reorder_lines » : ordre d'impression des lignes d'un C12.</summary>
public sealed record ReorderC12LinesCommand(string Id, IReadOnlyList<string> LineIds) : ICommand<DocumentActionResult>;

/// <summary>PUT action « execute ».</summary>
public sealed record ExecuteC12Command(string Id) : ICommand<DocumentActionResult>;

/// <summary>PUT action « mark_sent ».</summary>
public sealed record MarkDocumentSentCommand(string Id) : ICommand<DocumentActionResult>;

/// <summary>PUT action « cancel » : effets annulés et numéro libéré.</summary>
public sealed record CancelDocumentCommand(string Id) : ICommand<DocumentActionResult>;

/// <summary>DELETE /api/documents?id= : suppression définitive d'un document déjà annulé.</summary>
public sealed record DeleteCancelledDocumentCommand(string Id) : ICommand<DocumentActionResult>;

/// <summary>PUT action « delete_document_cascade » : suppression sécurisée d'un C11, C12 ou C7 et de ses pièces liées.</summary>
public sealed record DeleteDocumentCascadeCommand(string Id, string ConfirmNumber, string Reason, string Password) : ICommand<DocumentActionResult>;

internal sealed class DocumentCommandHandlers(
    IDbSession db,
    ICurrentUser user,
    DocumentEngine engine,
    IIdentiteApi identite,
    IEnumerable<ILinkedWorkflowDeleter> linkedDeleters)
    : ICommandHandler<CreateDocumentCommand, DocumentActionResult>,
      ICommandHandler<EditC12ItemsCommand, DocumentActionResult>,
      ICommandHandler<ReplaceC12Command, DocumentActionResult>,
      ICommandHandler<EditStandaloneDocumentCommand, DocumentActionResult>,
      ICommandHandler<ReorderC12LinesCommand, DocumentActionResult>,
      ICommandHandler<ExecuteC12Command, DocumentActionResult>,
      ICommandHandler<MarkDocumentSentCommand, DocumentActionResult>,
      ICommandHandler<CancelDocumentCommand, DocumentActionResult>,
      ICommandHandler<DeleteCancelledDocumentCommand, DocumentActionResult>,
      ICommandHandler<DeleteDocumentCascadeCommand, DocumentActionResult>
{
    private void DemandDocuments(string forbiddenMessage)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Documents)) throw new BusinessRuleException(forbiddenMessage, 403);
    }

    private async Task<Domain.AccountingDocument> LoadAsync(string id) =>
        await engine.GetDocumentAsync(id) ?? throw new BusinessRuleException("السند غير موجود", 404);

    public async Task<DocumentActionResult> HandleAsync(CreateDocumentCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية إنشاء السندات");
        var id = await engine.CreateCoreAsync(command.Form, null);
        return new DocumentActionResult("تم إنشاء السند واعتماده بنجاح، وهو جاهز للطباعة والإمضاء والإرسال", id);
    }

    /// <summary>
    /// Ajout / retrait d'articles d'un C12 (et changement manuel de son numéro) : le C12 est annulé (le matériel et les
    /// consommables reviennent où ils étaient), ses lignes sont reconstruites, puis il est exécuté de nouveau.
    /// Son id, sa date d'émission et sa date d'exécution sont conservés.
    /// </summary>
    public async Task<DocumentActionResult> HandleAsync(EditC12ItemsCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        var form = command.Form.Copy();
        if (doc.Type != "C12") throw new BusinessRuleException("Seuls les bons C12 peuvent être modifiés ici", 400);
        if (doc.Status == "Cancelled") throw new BusinessRuleException("Un C12 annulé ne peut pas être modifié", 400);
        var maintenanceLink = await db.ExecuteScalarAsync<string>(
            "SELECT id FROM maintenance_cases WHERE reintegration_document_id = @id LIMIT 1", new { id = doc.Id });
        if (maintenanceLink is not null)
        {
            throw new BusinessRuleException("Ce C12 a été généré par un dossier de maintenance : modifiez-le depuis la maintenance", 409);
        }

        var snapshot = await engine.GetSnapshotAsync(doc.Id);
        var movementKind = form.MovementKind is "distribution" or "restitution" or "reassignment"
            ? form.MovementKind
            : snapshot["movement_kind"] is "restitution" or "reassignment" ? snapshot["movement_kind"]! : "distribution";
        var issuedAt = DocumentEngine.Trim(form.IssuedAt) is { Length: > 0 } typed ? typed : doc.IssuedAt.ToString("yyyy-MM-dd");
        if (!Regex.IsMatch(issuedAt, @"^\d{4}-\d{2}-\d{2}")) throw new BusinessRuleException("Date du C12 invalide", 400);
        var number = DocumentEngine.Trim(form.Number).Length > 0
                     && DocumentEngine.ComparableC12Number(form.Number) != DocumentEngine.ComparableC12Number(doc.Number)
            ? await engine.NormalizeManualC12NumberAsync(form.Number, doc.Number, doc.Id)
            : doc.Number;
        var before = (await engine.GetItemsAsync(doc.Id)).Select(l => DocumentEngine.First(l.RegistrationNumber, l.Nomenclature)).ToList();

        if (doc.Status == "Executed") await engine.RevertExecutionAsync(doc);
        await db.ExecuteAsync("""
            DELETE FROM journal_c13
            WHERE movement_id IN (SELECT id FROM accounting_movements WHERE document_id = @id)
            """, new { id = doc.Id });
        await db.ExecuteAsync("DELETE FROM accounting_movements WHERE document_id = @id", new { id = doc.Id });
        await db.ExecuteAsync("DELETE FROM accounting_document_lines WHERE document_id = @id", new { id = doc.Id });
        await db.ExecuteAsync("DELETE FROM accounting_document_snapshots WHERE document_id = @id", new { id = doc.Id });

        form.Type = "C12";
        form.MovementKind = movementKind;
        form.CloneFromDocumentId = snapshot["cloned_from_document_id"] ?? "";
        await engine.CreateCoreAsync(form, new ReuseTarget(doc.Id, number));

        await db.ExecuteAsync("UPDATE accounting_documents SET issued_at = @issuedAt WHERE id = @id",
            new { issuedAt = DateTime.Parse(issuedAt[..10], System.Globalization.CultureInfo.InvariantCulture), id = doc.Id });
        // La date d'exécution reste celle d'origine (elle est imprimée sur le C12).
        if (doc.ExecutedAt is not null)
        {
            await db.ExecuteAsync("UPDATE accounting_documents SET executed_at = @executedAt WHERE id = @id",
                new { executedAt = doc.ExecutedAt, id = doc.Id });
        }
        var after = (await engine.GetItemsAsync(doc.Id)).Select(l => DocumentEngine.First(l.RegistrationNumber, l.Nomenclature)).ToList();
        await engine.AuditAsync("EDIT_C12_ITEMS", doc.Id, new
        {
            number = doc.Number,
            new_number = number != doc.Number ? number : null,
            removed = before.Where(item => !after.Contains(item)).ToList(),
            added = after.Where(item => !before.Contains(item)).ToList(),
        });
        return new DocumentActionResult($"{DocumentReads.FormatDocumentNumber(number)} modifié", doc.Id, number);
    }

    public async Task<DocumentActionResult> HandleAsync(ReplaceC12Command command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        var form = command.Form.Copy();
        if (doc.Type != "C12") throw new BusinessRuleException("Seuls les bons C12 peuvent être modifiés ici", 400);
        if (doc.Status == "Cancelled") throw new BusinessRuleException("Un C12 annulé ne peut pas être modifié", 400);
        if (await db.ExecuteScalarAsync<string>(
                "SELECT id FROM maintenance_cases WHERE reintegration_document_id = @id LIMIT 1", new { id = doc.Id }) is not null)
        {
            throw new BusinessRuleException("Ce C12 a été généré par un dossier de maintenance : modifiez-le depuis la maintenance", 409);
        }

        var snapshot = await engine.GetSnapshotAsync(doc.Id);
        var movementKind = form.MovementKind is "distribution" or "restitution" or "reassignment"
            ? form.MovementKind
            : snapshot["movement_kind"] is "restitution" or "reassignment" ? snapshot["movement_kind"]! : "distribution";
        var issuedAt = DocumentEngine.Trim(form.IssuedAt) is { Length: > 0 } typed ? typed : DateTime.Now.ToString("yyyy-MM-dd");
        if (!Regex.IsMatch(issuedAt, @"^\d{4}-\d{2}-\d{2}")) throw new BusinessRuleException("Date du C12 invalide", 400);

        // Le nouveau numéro est réservé tant que l'ancien C12 occupe encore le sien : il ne peut donc pas être repris.
        var consumablesOnly = form.EquipmentIds.Count == 0 && form.ConsumableQuantities.Values.Any(v => v > 0);
        var year = int.Parse(issuedAt[..4], System.Globalization.CultureInfo.InvariantCulture);
        var suggested = await engine.NextAnnualNumberAsync("C12", year, movementKind, consumablesOnly);
        var newNumber = DocumentEngine.Trim(form.Number).Length > 0
            ? await engine.NormalizeManualC12NumberAsync(form.Number, suggested, "")
            : suggested;
        if (DocumentEngine.ComparableC12Number(newNumber) == DocumentEngine.ComparableC12Number(doc.Number))
        {
            throw new BusinessRuleException("Le nouveau C12 doit avoir un numéro différent de l’ancien", 400);
        }

        if (doc.Status == "Executed") await engine.RevertExecutionAsync(doc);
        var replacedLabel = DocumentReads.FormatDocumentNumber(newNumber);
        await db.ExecuteAsync("""
            UPDATE accounting_documents
            SET cancelled_original_number = COALESCE(cancelled_original_number, number),
                number = number || '_ANNULE_' || substr(id, -6),
                status = 'Cancelled',
                notes = CONCAT(COALESCE(notes, ''), @mark),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { id = doc.Id, mark = $" [{DocumentEngine.ReplacedMark}{replacedLabel} - استُبدل بالسند {replacedLabel}]" });

        form.Type = "C12";
        form.MovementKind = movementKind;
        form.Number = newNumber;
        form.IssuedAt = issuedAt[..10];
        form.CloneFromDocumentId = doc.Id;
        var newId = await engine.CreateCoreAsync(form, null);
        await engine.AuditAsync("REPLACE_C12", doc.Id, new { old_number = doc.Number, new_number = newNumber, new_document_id = newId });
        return new DocumentActionResult(
            $"{replacedLabel} émis ; l’ancien {DocumentReads.FormatDocumentNumber(doc.Number)} est conservé dans l’archive (remplacé)", newId, newNumber);
    }

    /// <summary>Un C11 ou un C7 autonome n'a aucun mouvement de stock : son instantané imprimable est reconstruit sur place.</summary>
    public async Task<DocumentActionResult> HandleAsync(EditStandaloneDocumentCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        var form = command.Form.Copy();
        if (doc.Type is not ("C11" or "C7") || doc.Status == "Cancelled")
        {
            throw new BusinessRuleException("Ce document ne peut pas être modifié ici", 400);
        }
        if (doc.Type == "C11" && await db.ExecuteScalarAsync<string>(
                "SELECT id FROM acquisition_orders WHERE c11_document_id = @id LIMIT 1", new { id = doc.Id }) is not null)
        {
            throw new BusinessRuleException("Modifiez ce C11 depuis le dossier d’acquisition lié", 409);
        }
        if (doc.Type == "C7" && await db.ExecuteScalarAsync<string>(
                "SELECT id FROM maintenance_cases WHERE c7_document_id = @id LIMIT 1", new { id = doc.Id }) is not null)
        {
            throw new BusinessRuleException("Modifiez ce C7 depuis le dossier de maintenance lié", 409);
        }
        var number = DocumentEngine.Trim(form.Number).ToUpperInvariant();
        if (number.Length == 0) throw new BusinessRuleException("Le numéro du document est obligatoire", 400);
        if (await db.ExecuteScalarAsync<string>("""
                SELECT id FROM accounting_documents WHERE number = @number AND id <> @id AND status <> 'Cancelled' LIMIT 1
                """, new { number, id = doc.Id }) is not null)
        {
            throw new BusinessRuleException($"Le numéro {number} est déjà utilisé", 409);
        }
        var issuedAt = doc.Type == "C11" ? DocumentEngine.Trim(form.C11DocumentDate) : DocumentEngine.Trim(form.IssuedAt);
        if (!Regex.IsMatch(issuedAt, @"^\d{4}-\d{2}-\d{2}$")) throw new BusinessRuleException("Date du document invalide", 400);

        await db.ExecuteAsync("DELETE FROM accounting_document_lines WHERE document_id = @id", new { id = doc.Id });
        await db.ExecuteAsync("DELETE FROM accounting_document_snapshots WHERE document_id = @id", new { id = doc.Id });
        form.Type = doc.Type;
        await engine.CreateCoreAsync(form, new ReuseTarget(doc.Id, number));
        var isC11 = doc.Type == "C11";
        await db.ExecuteAsync("""
            UPDATE accounting_documents SET status = 'Approved', issued_at = @issuedAt,
              movement_order_number = @moNumber, movement_order_date = @moDate, equipment_plan_year = @planYear,
              exit_voucher_number = @exitNumber, exit_voucher_date = @exitDate, is_out_of_plan = @outOfPlan, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new
        {
            issuedAt = DateTime.Parse(issuedAt, System.Globalization.CultureInfo.InvariantCulture),
            moNumber = isC11 ? Null(form.C11MovementOrderNumber) : null,
            moDate = isC11 ? Null(form.C11MovementOrderDate) : null,
            planYear = isC11 ? Null(form.C11PlanYear) : null,
            exitNumber = isC11 ? Null(form.C11ExitVoucherNumber) : null,
            exitDate = isC11 ? Null(form.C11ExitVoucherDate) : null,
            outOfPlan = isC11 && form.C11IsOutOfPlan,
            id = doc.Id,
        });
        await engine.AuditAsync("EDIT_STANDALONE_DOCUMENT", doc.Id, new { old_number = doc.Number, number, type = doc.Type });
        return new DocumentActionResult($"{doc.Type} {number} modifié", doc.Id, number);
    }

    public async Task<DocumentActionResult> HandleAsync(ReorderC12LinesCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        if (doc.Type != "C12" || doc.Status == "Cancelled") throw new BusinessRuleException("Ce C12 ne peut pas être réordonné", 400);
        var current = (await db.QueryAsync<string>(
            "SELECT id FROM accounting_document_lines WHERE document_id = @id ORDER BY line_order, created_at", new { id = doc.Id })).ToList();
        var requested = command.LineIds;
        if (current.Count == 0 || requested.Count != current.Count || requested.Distinct().Count() != current.Count
            || requested.Any(id => !current.Contains(id)))
        {
            throw new BusinessRuleException("La liste des lignes du C12 est invalide ou a changé", 409);
        }
        for (var index = 0; index < requested.Count; index++)
        {
            await db.ExecuteAsync(
                "UPDATE accounting_document_lines SET line_order = @order WHERE id = @lineId AND document_id = @id",
                new { order = index + 1, lineId = requested[index], id = doc.Id });
        }
        await engine.AuditAsync("REORDER_C12_LINES", doc.Id, new { before = current, after = requested });
        return new DocumentActionResult("", doc.Id);
    }

    public async Task<DocumentActionResult> HandleAsync(ExecuteC12Command command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        var movementKind = await engine.ExecuteC12Async(doc);
        return new DocumentActionResult(DocumentEngine.C12ExecutionMessages[movementKind], doc.Id);
    }

    public async Task<DocumentActionResult> HandleAsync(MarkDocumentSentCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        if (doc.Status is not ("Executed" or "Approved")) throw new BusinessRuleException("يجب إتمام السند قبل تسجيل إرساله", 400);
        if (doc.SentAt is not null) return new DocumentActionResult("هذا السند مسجل كمرسل بالفعل", doc.Id);
        await db.ExecuteAsync("""
            UPDATE accounting_documents
            SET sent_at = COALESCE(sent_at, CURRENT_TIMESTAMP), sent_by_user_id = COALESCE(sent_by_user_id, @userId), updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { userId = user.UserId, id = doc.Id });
        await engine.AuditAsync("MARK_DOCUMENT_SENT", doc.Id, new { number = doc.Number });
        return new DocumentActionResult("تم تسجيل إرسال السند إلى المستلم", doc.Id);
    }

    public async Task<DocumentActionResult> HandleAsync(CancelDocumentCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        if (doc.SentAt is not null) throw new BusinessRuleException("لا يمكن إلغاء سند مسجل كمرسل للمستلم", 400);
        if (doc.Status is not ("Draft" or "Submitted" or "Verified" or "Approved" or "Executed"))
        {
            throw new BusinessRuleException("حالة هذا السند لا تسمح بإلغائه", 400);
        }
        if (doc.Status == "Executed") await engine.RevertExecutionAsync(doc);
        // Le numéro est libéré et le statut passe à « Annulé ».
        await db.ExecuteAsync("""
            UPDATE accounting_documents
            SET cancelled_original_number = COALESCE(cancelled_original_number, number),
                number = number || '_ANNULE_' || substr(id, -6),
                status = 'Cancelled',
                notes = CONCAT(COALESCE(notes, ''), ' [ملغى - تم تحرير الرقم لإعادة الاستعمال]'),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { id = doc.Id });
        await engine.AuditAsync("CANCEL_DOCUMENT", doc.Id, new { number = doc.Number });
        return new DocumentActionResult("تم إلغاء السند بنجاح وتحرير رقمه لإعادة استعماله مجدداً بصفة عادية", doc.Id);
    }

    public async Task<DocumentActionResult> HandleAsync(DeleteCancelledDocumentCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية حذف السندات");
        if (string.IsNullOrWhiteSpace(command.Id)) throw new BusinessRuleException("معرف السند مطلوب", 400);
        var doc = await LoadAsync(command.Id);
        if (doc.Status != "Cancelled") throw new BusinessRuleException("يمكن فقط الحذف التام للسندات التي تم إلغاؤها مسبقاً", 400);
        if ((doc.Notes ?? "").Contains(DocumentEngine.ReplacedMark, StringComparison.Ordinal))
        {
            throw new BusinessRuleException("Ce C12 a été remplacé : il reste dans l’archive et ne peut pas être supprimé", 409);
        }
        await engine.PurgeAsync(doc.Id);
        await engine.AuditAsync("DELETE_DOCUMENT", doc.Id, new
        {
            number = doc.Number,
            cancelled_original_number = doc.CancelledOriginalNumber,
            type = doc.Type,
        });
        return new DocumentActionResult("تم الحذف التام للسند الملغى بنجاح");
    }

    public async Task<DocumentActionResult> HandleAsync(DeleteDocumentCascadeCommand command, CancellationToken cancellationToken = default)
    {
        DemandDocuments("ليس لديك صلاحية تعديل السندات");
        var doc = await LoadAsync(command.Id);
        if (doc.Type == "C12") return await DeleteC12SecureAsync(doc, command);
        if (doc.Type is not ("C11" or "C7")) throw new BusinessRuleException("Ce type de document ne peut pas être supprimé en cascade", 400);
        if (!user.CanPerform(Operation.Audit)) throw new BusinessRuleException("Suppression réservée à l’administrateur et au comptable matières", 403);
        var reason = DocumentEngine.Trim(command.Reason);
        if (reason.Length < 5) throw new BusinessRuleException("Indiquez le motif de la suppression (5 caractères minimum)", 400);
        var accepted = new[] { doc.Number, doc.CancelledOriginalNumber }.Where(n => !string.IsNullOrEmpty(n)).Select(DocumentEngine.ComparableAnyNumber);
        if (!accepted.Contains(DocumentEngine.ComparableAnyNumber(command.ConfirmNumber)))
        {
            throw new BusinessRuleException("Le numéro saisi ne correspond pas au document", 400);
        }
        await VerifyPasswordAsync(command.Password);

        foreach (var deleter in linkedDeleters)
        {
            var result = await deleter.TryDeleteAsync(doc.Id, doc.Type, reason);
            if (result is not null) return new DocumentActionResult(result.Message);
        }

        await engine.PurgeAsync(doc.Id);
        await engine.AuditAsync("DELETE_DOCUMENT_CASCADE", doc.Id, new
        {
            number = DocumentEngine.First(doc.CancelledOriginalNumber, doc.Number),
            type = doc.Type,
            was_sent = doc.SentAt is not null,
            reason,
        });
        return new DocumentActionResult($"{doc.Type} {doc.Number} supprimé");
    }

    private sealed class TraceLine
    {
        public string? EquipmentId { get; set; }
        public string? ConsumableId { get; set; }
        public string? RegistrationNumber { get; set; }
        public decimal? QuantityDelivered { get; set; }
        public string? InventoryNumber { get; set; }
        public string? ConsumableCode { get; set; }
    }

    /// <summary>
    /// Suppression sécurisée d'un C12 : rôles restreints, numéro retapé, mot de passe et motif obligatoires.
    /// Un C12 exécuté est d'abord annulé (matériel et consommables remis au magasin), puis effacé ; la trace complète
    /// est gardée dans le journal d'audit.
    /// </summary>
    private async Task<DocumentActionResult> DeleteC12SecureAsync(Domain.AccountingDocument doc, DeleteDocumentCascadeCommand command)
    {
        if (!user.CanPerform(Operation.Audit)) throw new BusinessRuleException("Suppression réservée à l’administrateur et au comptable matières", 403);
        var reason = DocumentEngine.Trim(command.Reason);
        if (reason.Length < 5) throw new BusinessRuleException("Indiquez le motif de la suppression (5 caractères minimum)", 400);
        var typed = DocumentEngine.ComparableC12Number(command.ConfirmNumber);
        var accepted = new[] { doc.Number, doc.CancelledOriginalNumber }.Where(n => !string.IsNullOrEmpty(n)).Select(DocumentEngine.ComparableC12Number);
        if (typed.Length == 0 || !accepted.Contains(typed)) throw new BusinessRuleException("Le numéro saisi ne correspond pas à ce C12", 400);
        await VerifyPasswordAsync(command.Password);

        // Trace de ce que contenait le document, gardée dans le journal d'audit après sa suppression.
        var lines = await db.QueryAsync<TraceLine>("""
            SELECT l.equipment_id, l.consumable_id, l.registration_number, l.quantity_delivered,
                   e.inventory_number, c.code AS consumable_code
            FROM accounting_document_lines l
            LEFT JOIN equipment e ON e.id = l.equipment_id
            LEFT JOIN consumables c ON c.id = l.consumable_id
            WHERE l.document_id = @id
            """, new { id = doc.Id });
        var equipmentCount = lines.Where(l => l.EquipmentId is not null).Select(l => l.EquipmentId).Distinct().Count();
        var consumableCount = lines.Count(l => l.ConsumableId is not null);
        var wasExecuted = doc.Status == "Executed";

        if (wasExecuted) await engine.RevertExecutionAsync(doc);
        await engine.PurgeAsync(doc.Id);
        await engine.AuditAsync("DELETE_C12_RESTORE_STOCK", doc.Id, new
        {
            number = DocumentEngine.First(doc.CancelledOriginalNumber, doc.Number),
            status = doc.Status,
            was_sent = doc.SentAt is not null,
            reason,
            restored_to_store = wasExecuted,
            equipment = lines.Where(l => l.EquipmentId is not null).Select(l => DocumentEngine.First(l.InventoryNumber, l.RegistrationNumber)).ToList(),
            consumables = lines.Where(l => l.ConsumableId is not null).Select(l => new { code = l.ConsumableCode, quantity = l.QuantityDelivered }).ToList(),
        });

        var number = Regex.Replace(DocumentEngine.First(doc.CancelledOriginalNumber, doc.Number) ?? "", @"^C\s*12\s*R?\s*", "", RegexOptions.IgnoreCase);
        return new DocumentActionResult(wasExecuted
            ? $"C12 {number} supprimé : {equipmentCount} équipement(s) et {consumableCount} ligne(s) de consommables remis au magasin"
            : $"C12 {number} supprimé");
    }

    private async Task VerifyPasswordAsync(string? password)
    {
        if (string.IsNullOrEmpty(user.UserId) || !await identite.VerifyPasswordAsync(user.UserId, password ?? ""))
        {
            throw new BusinessRuleException("Mot de passe incorrect", 403);
        }
    }

    private static string? Null(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
