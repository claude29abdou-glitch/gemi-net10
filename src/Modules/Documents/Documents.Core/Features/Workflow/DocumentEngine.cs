using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Documents.Contracts.Extensibility;
using GEMI.Modules.Documents.Core.Domain;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Equipements.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Documents.Core.Features.Workflow;

/// <summary>Document à reconstruire sur place (même id, même numéro) : modification d'un C12, d'un C11 ou d'un C7.</summary>
internal sealed record ReuseTarget(string Id, string Number);

/// <summary>
/// Règles métier des documents comptables, reprises de app/api/documents/route.js, lib/c12-execution.js,
/// lib/document-number.js et lib/cascade-delete.js. Toutes les écritures d'un autre module passent par son API
/// publique (IEquipementsApi, IConsommablesApi) ou par les points d'extension IDocumentLifecycleListener.
/// Les appels s'exécutent dans la transaction de la commande (Dispatcher).
/// </summary>
internal sealed partial class DocumentEngine(
    IDbSession db,
    ICurrentUser user,
    IAuditLog audit,
    IOrganisationApi organisation,
    IEquipementsApi equipment,
    IConsommablesApi consumables,
    IEnumerable<IDocumentLifecycleListener> listeners)
{
    public static readonly IReadOnlyDictionary<string, string> C12ExecutionMessages = new Dictionary<string, string>
    {
        ["distribution"] = "تم تنفيذ C12 وتحيين عهدة العتاد ورصيد المواد المستهلكة",
        ["reassignment"] = "تم تنفيذ C12 وتحويل العهدة مباشرة إلى المستفيد الجديد دون التأثير على رصيد المخزن",
        ["restitution"] = "تم تنفيذ C12 وإعادة العتاد والمواد غير المستعملة إلى المخزون مع تحيين العهدة",
    };

    private static readonly HashSet<string> AnnualTypes = ["C7", "C11", "C12"];
    private static readonly string[] ReturnTechnicalStates = ["Functional", "OutOfService", "NotRepairable", "ProposedForReform"];
    private static readonly string[] ExecutableStatuses = ["Draft", "Submitted", "Verified", "Approved"];

    private static readonly IReadOnlyDictionary<string, string> C11Operations = new Dictionary<string, string>
    {
        ["receipt"] = "تحميل - استلام",
        ["delivery"] = "تسليم - إرسال",
        ["free_transfer"] = "تحويل مجاني - عطية",
        ["reform"] = "إخراج عتاد للإصلاح أو الشطب",
    };

    // ------------------------------------------------------------------ lectures

    public Task<AccountingDocument?> GetDocumentAsync(string id) =>
        db.QueryFirstOrDefaultAsync<AccountingDocument>("SELECT * FROM accounting_documents WHERE id = @id", new { id });

    public async Task<DocumentSnapshot> GetSnapshotAsync(string id) => DocumentSnapshot.Parse(await db.QueryFirstOrDefaultAsync<string>(
        "SELECT payload_json FROM accounting_document_snapshots WHERE document_id = @id", new { id }));

    public Task<IReadOnlyList<DocumentItem>> GetItemsAsync(string documentId) => DocumentReads.GetItemsAsync(db, documentId);

    public async Task AuditAsync(string action, string entityId, object details) =>
        await audit.WriteAsync(user.UserId, action, "AccountingDocument", entityId, details);

    // ------------------------------------------------------------------ numérotation (lib/document-number.js)

    public static bool IsAnnualType(string? type) => AnnualTypes.Contains((type ?? "").Trim().ToUpperInvariant());

    public static int DocumentYear(string? value)
    {
        var match = Regex.Match((value ?? "").Trim(), @"^(\d{4})-");
        return match.Success ? int.Parse(match.Groups[1].Value) : DateTime.Now.Year;
    }

    /// <summary>
    /// Les documents annulés avant la règle de renommage gardent leur numéro : il est libéré
    /// (« numéro_ANNULE_xxxxxx ») pour ne pas bloquer la contrainte d'unicité.
    /// </summary>
    public Task FreeCancelledNumbersAsync(string? type) => db.ExecuteAsync("""
        UPDATE accounting_documents
        SET cancelled_original_number = COALESCE(cancelled_original_number, number),
            number = number || '_ANNULE_' || substr(id, -6), updated_at = CURRENT_TIMESTAMP
        WHERE status = 'Cancelled' AND number IS NOT NULL AND instr(number, '_ANNULE_') = 0
          AND (@type IS NULL OR type = @type)
        """, new { type = string.IsNullOrWhiteSpace(type) ? null : type.Trim().ToUpperInvariant() });

    /// <summary>
    /// Série annuelle : les réintégrations C12 (« C12R NN/AAAA ») et les C12 de consommables seuls (« C12C NN/AAAA »)
    /// ont leur propre séquence, imprimée « NN/AAAA » comme les distributions.
    /// </summary>
    public static string AnnualSeriesPrefix(string type, string? movementKind, bool consumablesOnly)
    {
        var normalized = (type ?? "").Trim().ToUpperInvariant();
        if (normalized == "C12" && movementKind == "restitution") return "C12R";
        if (normalized == "C12" && consumablesOnly && (string.IsNullOrEmpty(movementKind) || movementKind == "distribution")) return "C12C";
        return normalized;
    }

    /// <summary>Marque écrite dans les notes d'un C12 remplacé (ReplaceC12Command) : son numéro reste réservé à l'archive.</summary>
    public const string ReplacedMark = "Remplacé par le ";

    /// <summary>Numéros occupés : documents actifs, plus les C12 remplacés (archivés sous leur numéro d'origine).</summary>
    private const string ReservedNumberColumn = "CASE WHEN status = 'Cancelled' THEN cancelled_original_number ELSE number END";
    private const string ReservedNumberFilter = """
        ((status <> 'Cancelled' AND instr(number, '_ANNULE_') = 0)
         OR (status = 'Cancelled' AND cancelled_original_number IS NOT NULL AND instr(COALESCE(notes, ''), 'Remplacé par le ') > 0))
        """;

    public async Task<string> NextAnnualNumberAsync(string type, int year, string? movementKind = null, bool consumablesOnly = false)
    {
        var normalized = (type ?? "").Trim().ToUpperInvariant();
        var prefix = AnnualSeriesPrefix(normalized, movementKind, consumablesOnly);
        if (!IsAnnualType(normalized)) throw new BusinessRuleException($"Le type {(normalized.Length > 0 ? normalized : "inconnu")} ne possède pas de séquence annuelle", 400);
        if (year is < 1900 or > 9999) throw new BusinessRuleException("Année de numérotation invalide", 400);

        await FreeCancelledNumbersAsync(normalized);
        var numbers = await db.QueryAsync<string>($"""
            SELECT {ReservedNumberColumn} FROM accounting_documents
            WHERE type = @type AND {ReservedNumberFilter}
            """, new { type = normalized });
        // La série principale accepte aussi « NN/AAAA » nu ; les séries C12R / C12C exigent leur préfixe.
        var pattern = prefix == normalized
            ? new Regex($@"^(?:{Regex.Escape(normalized)}[\s-]*)?(\d+)\/{year}$", RegexOptions.IgnoreCase)
            : new Regex($@"^{Regex.Escape(prefix)}[\s-]*(\d+)\/{year}$", RegexOptions.IgnoreCase);
        var used = new HashSet<int>();
        foreach (var number in numbers)
        {
            var match = pattern.Match((number ?? "").Trim());
            if (match.Success && int.TryParse(match.Groups[1].Value, out var sequence) && sequence > 0) used.Add(sequence);
        }
        // C11 : demande utilisateur (2026-12-09) — toujours « dernier numéro + 1 », sans reprendre les trous.
        int candidate;
        if (normalized == "C11") candidate = used.Count == 0 ? 1 : used.Max() + 1;
        else
        {
            candidate = 1;
            while (used.Contains(candidate)) candidate++;
        }
        return $"{prefix} {candidate:00}/{year}";
    }

    /// <summary>Numéro séquentiel des types sans série annuelle (nextSequentialDocumentNumber).</summary>
    public async Task<string> NextSequentialNumberAsync(string type)
    {
        var normalized = (type ?? "").Trim().ToUpperInvariant();
        var (start, end) = normalized switch
        {
            "C7" => (70001, 79999),
            "C11" => (110001, 119999),
            "C12" => (120001, 129999),
            _ => (1, 999999),
        };
        await FreeCancelledNumbersAsync(normalized);
        var numbers = await db.QueryAsync<string>($"""
            SELECT {ReservedNumberColumn} FROM accounting_documents
            WHERE type = @type AND {ReservedNumberFilter}
            """, new { type = normalized });
        var used = numbers.Select(n => long.TryParse(Regex.Replace(n ?? "", @"\D", ""), out var v) ? v : 0).Where(v => v > 0).ToHashSet();
        long candidate = start;
        if (normalized == "C11")
        {
            // C11 : « dernier numéro + 1 » dans la plage, sans reprendre les trous.
            var inRange = used.Where(v => v >= start && v <= end).ToList();
            if (inRange.Count > 0) candidate = inRange.Max() + 1;
        }
        else
        {
            while (candidate <= end && used.Contains(candidate)) candidate++;
        }
        if (candidate > end) throw new BusinessRuleException($"La plage de numérotation {normalized} est épuisée", 400);
        return candidate.ToString();
    }

    /// <summary>« C12 05/2026 » → « C12|5|2026 », « C12C 05/2026 » → « C12C|5|2026 », « 05/2026 » → « C12|5|2026 ».</summary>
    private static string? C12SeriesKey(string? number)
    {
        var match = Regex.Match((number ?? "").Trim().ToUpperInvariant(), @"^(?:(C12[RC]?)[\s-]*)?(\d+)\s*\/\s*(\d{4})$");
        return match.Success
            ? $"{(match.Groups[1].Success && match.Groups[1].Value.Length > 0 ? match.Groups[1].Value : "C12")}|{int.Parse(match.Groups[2].Value)}|{match.Groups[3].Value}"
            : null;
    }

    /// <summary>
    /// Un numéro saisi à la main (« 7/2026 », « C12 07/2026 ») est rangé dans la série du document (C12, C12R, C12C)
    /// et ne doit pas être utilisé par un autre C12 de la même série.
    /// </summary>
    public async Task<string> NormalizeManualC12NumberAsync(string? input, string? currentNumber, string documentId)
    {
        var prefixMatch = Regex.Match(currentNumber ?? "", @"^(C12[RC]?)(?=[\s-])", RegexOptions.IgnoreCase);
        var prefix = (prefixMatch.Success ? prefixMatch.Groups[1].Value : "C12").ToUpperInvariant();
        var raw = Regex.Replace((input ?? "").Trim().ToUpperInvariant(), @"^C\s*12\s*[RC]?[\s-]*", "");
        var match = Regex.Match(raw, @"^(\d{1,4})\s*\/\s*(\d{4})$");
        if (!match.Success || int.Parse(match.Groups[1].Value) < 1)
        {
            throw new BusinessRuleException("Numéro C12 invalide : saisissez NN/AAAA (ex. 07/2026)", 400);
        }
        var normalized = $"{prefix} {int.Parse(match.Groups[1].Value):00}/{match.Groups[2].Value}";
        var key = C12SeriesKey(normalized);
        var others = await db.QueryAsync<string>($"""
            SELECT {ReservedNumberColumn} FROM accounting_documents
            WHERE type = 'C12' AND id <> @documentId AND {ReservedNumberFilter}
            """, new { documentId = documentId ?? "" });
        if (others.Any(n => C12SeriesKey(n) == key))
        {
            throw new BusinessRuleException(
                $"Le numéro {Regex.Replace(normalized, "^C12[RC]", "C12")} est déjà utilisé par un autre C12 de la même série", 409);
        }
        return normalized;
    }

    /// <summary>« C12 05/2026 », « c12r 5/2026 », « 05/2026 » → « 5/2026 ».</summary>
    public static string ComparableC12Number(string? value)
    {
        var text = (value ?? "").ToUpperInvariant();
        text = Regex.Replace(text, "_ANNULE_.*$", "");
        text = Regex.Replace(text, @"^C\s*12\s*R?[\s-]*", "");
        text = Regex.Replace(text, @"\s+", "");
        return Regex.Replace(text, @"^0+(\d)", "$1");
    }

    public static string ComparableAnyNumber(string? value) =>
        Regex.Replace(Regex.Replace((value ?? "").Trim().ToUpperInvariant(), @"\s+", ""), "_ANNULE_.*$", "");

    // ------------------------------------------------------------------ création (createDocumentCore)

    private sealed class UnitRow
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string? Name { get; set; }
        public string? NameAr { get; set; }
        public string? NameFr { get; set; }
        public string? ParentId { get; set; }
        public bool IsAccountingEntity { get; set; }
        public string? ParentName { get; set; }
        public string? ParentNameAr { get; set; }
        public string? ParentNameFr { get; set; }

        public JsonObject ToJson() => new()
        {
            ["id"] = Id,
            ["code"] = Code,
            ["name"] = Name,
            ["name_ar"] = NameAr,
            ["name_fr"] = NameFr,
            ["parent_id"] = ParentId,
            ["is_accounting_entity"] = IsAccountingEntity ? 1 : 0,
            ["parent_name"] = ParentName,
            ["parent_name_ar"] = ParentNameAr,
            ["parent_name_fr"] = ParentNameFr,
        };
    }

    private sealed class PersonRow
    {
        public string Id { get; set; } = "";
        public string? Matricule { get; set; }
        public string LastName { get; set; } = "";
        public string FirstName { get; set; } = "";
        public string? FullNameAr { get; set; }
        public string? PositionId { get; set; }
        public string? OrganizationalUnitId { get; set; }
        public string? PositionLabelFr { get; set; }
        public string? PositionLabelAr { get; set; }
        public string? JobPostLabelFr { get; set; }
        public string? JobPostLabelAr { get; set; }
        public string? RankLabelFr { get; set; }
        public string? RankLabelAr { get; set; }
    }

    private Task<UnitRow?> UnitAsync(string? id) => string.IsNullOrEmpty(id)
        ? Task.FromResult<UnitRow?>(null)
        : db.QueryFirstOrDefaultAsync<UnitRow>("""
            SELECT u.id, u.code, u.name, u.name_ar, u.name_fr, u.parent_id, u.is_accounting_entity,
                   p.name AS parent_name, p.name_ar AS parent_name_ar, p.name_fr AS parent_name_fr
            FROM organizational_units u
            LEFT JOIN organizational_units p ON p.id = u.parent_id
            WHERE u.id = @id
            """, new { id });

    private Task<PersonRow?> PersonAsync(string? id) => string.IsNullOrEmpty(id)
        ? Task.FromResult<PersonRow?>(null)
        : db.QueryFirstOrDefaultAsync<PersonRow>("""
            SELECT pe.id, pe.matricule, pe.last_name, pe.first_name, pe.full_name_ar, pe.position_id, pe.organizational_unit_id,
                   po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
                   jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
                   r.label_fr AS rank_label_fr, r.label_ar AS rank_label_ar
            FROM personnel pe
            LEFT JOIN positions po ON po.id = pe.position_id
            LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
            LEFT JOIN ranks r ON r.id = pe.rank_id
            WHERE pe.id = @id AND pe.status <> 'ARCHIVED'
            """, new { id });

    private sealed record LineInsert(
        string DocumentId, int LineOrder, string? EquipmentId, string? ComponentId, string? ConsumableId, string? ArticleCode,
        string Nomenclature, string? MaterialDetails, string? RegistrationNumber, string? SerialNumber,
        decimal QuantityRequested, decimal QuantityDelivered, decimal? QuantityAfter, string? AccountCode, string? StoragePosition,
        string? UnitOrService, string? ResultingTechnicalState, string? ParentInventoryNumber);

    private Task InsertLineAsync(LineInsert l) => db.ExecuteAsync("""
        INSERT INTO accounting_document_lines (
          id, document_id, equipment_id, component_id, consumable_id, line_order, article_code, nomenclature, material_details,
          registration_number, serial_number, quantity_requested, quantity_delivered, quantity_remaining, quantity_invoiced,
          unit_price, quantity_after, audit_note, account_code, storage_position, unit_or_service, resulting_technical_state,
          parent_inventory_number)
        VALUES (@id, @DocumentId, @EquipmentId, @ComponentId, @ConsumableId, @LineOrder, @ArticleCode, @Nomenclature, @MaterialDetails,
          @RegistrationNumber, @SerialNumber, @QuantityRequested, @QuantityDelivered, 0, NULL,
          NULL, @QuantityAfter, NULL, @AccountCode, @StoragePosition, @UnitOrService, @ResultingTechnicalState,
          @ParentInventoryNumber)
        """, new
    {
        id = $"line-{Guid.NewGuid()}",
        l.DocumentId, l.EquipmentId, l.ComponentId, l.ConsumableId, l.LineOrder, l.ArticleCode, l.Nomenclature, l.MaterialDetails,
        l.RegistrationNumber, l.SerialNumber, l.QuantityRequested, l.QuantityDelivered, l.QuantityAfter, l.AccountCode,
        l.StoragePosition, l.UnitOrService, l.ResultingTechnicalState, l.ParentInventoryNumber,
    });

    /// <summary>
    /// Crée un document depuis le formulaire. Avec <paramref name="reuse"/>, reconstruit sur place un document existant
    /// (même id, même numéro). Un C12 est exécuté dans la foulée. Renvoie l'id du document.
    /// </summary>
    public async Task<string> CreateCoreAsync(DocumentForm f, ReuseTarget? reuse)
    {
        var type = (f.Type ?? "").Trim();
        if (type.Length == 0) throw new BusinessRuleException("نوع السند حقل إجباري", 400);

        await FreeCancelledNumbersAsync(type);
        var usesAnnualSequence = IsAnnualType(type);
        var annualYear = type == "C11" ? DocumentYear(f.C11DocumentDate) : type is "C7" or "C12" ? DocumentYear(f.IssuedAt) : DateTime.Now.Year;
        var cleanNum = reuse?.Number ?? (usesAnnualSequence ? "" : Trim(f.Number).ToUpperInvariant() is { Length: > 0 } typed ? typed : await NextSequentialNumberAsync(type));
        if (cleanNum.Length > 0 && reuse is null)
        {
            var existing = await db.ExecuteScalarAsync<string>("""
                SELECT id FROM accounting_documents
                WHERE number = @cleanNum AND status <> 'Cancelled' AND instr(number, '_ANNULE_') = 0 LIMIT 1
                """, new { cleanNum });
            if (existing is not null) throw new BusinessRuleException($"رقم السند {cleanNum} مستعمل مسبقاً وغير قابل لإعادة الاستعمال", 400);
        }

        var docId = reuse?.Id ?? $"doc-{Guid.NewGuid()}";
        var sourceUnit = await UnitAsync(f.SourceUnitId);
        var targetUnit = await UnitAsync(f.TargetUnitId);
        // Un C12 est émis par une unité comptable interne (avec une unité mère), jamais par un fournisseur externe.
        if (type == "C12" && (sourceUnit is null || !sourceUnit.IsAccountingEntity || string.IsNullOrEmpty(sourceUnit.ParentId)))
        {
            throw new BusinessRuleException("يرجى اختيار وحدة محاسبة معتمدة لسند C12", 400);
        }
        var org = await organisation.GetProfileAsync();
        var selectedPerson = await PersonAsync(f.PersonnelId);
        if (!string.IsNullOrEmpty(f.PersonnelId) && selectedPerson is null)
        {
            throw new BusinessRuleException("Le bénéficiaire sélectionné est introuvable ou archivé", 400);
        }
        var sourcePerson = await PersonAsync(f.SourcePersonnelId);
        if (!string.IsNullOrEmpty(f.SourcePersonnelId) && sourcePerson is null)
        {
            throw new BusinessRuleException("Le détenteur actuel sélectionné est introuvable ou archivé", 400);
        }
        var effectivePositionId = First(f.PositionId, selectedPerson?.PositionId);
        var c11Operation = C11Operations.ContainsKey(f.C11Operation ?? "") ? f.C11Operation! : "receipt";
        var selectedEquipmentIds = f.EquipmentIds.Select(Trim).Where(v => v.Length > 0).Distinct().ToList();
        var requestedConsumables = f.ConsumableQuantities
            .Select(x => (Id: Trim(x.Key), Quantity: Math.Max(0, Math.Floor(x.Value))))
            .Where(x => x.Id.Length > 0 && x.Quantity > 0).ToList();
        var movementKind = f.MovementKind is "restitution" or "reassignment" ? f.MovementKind : "distribution";
        var returnStates = new Dictionary<string, string>(f.EquipmentReturnStates);
        var expectedLines = type == "C11"
            ? f.C11ExpectedLines.Select(l => (
                    Designation: Trim(l.Designation),
                    Quantity: Math.Max(0, decimal.TryParse(Trim(l.Quantity), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var q) ? q : 0),
                    Serial: c11Operation == "reform" ? Trim(l.SerialNumber) : ""))
                .Where(l => l.Designation.Length > 0 && l.Quantity > 0).ToList()
            : [];
        if (type == "C11" && c11Operation == "reform" && (expectedLines.Count == 0 || expectedLines.Any(l => l.Quantity != 1 || l.Serial.Length == 0)))
        {
            throw new BusinessRuleException("Pour une réforme, saisissez chaque équipement sur une ligne avec quantité 1 et son N° de série.", 400);
        }

        var selectedEquipment = new List<C12CandidateEquipment>();
        var selectedConsumables = new List<(ConsumableCatalogItem Item, decimal Quantity, decimal Outstanding)>();
        if (type == "C12")
        {
            if (selectedPerson is null) throw new BusinessRuleException("Le bénéficiaire ou détenteur est obligatoire pour un C12", 400);
            if (string.IsNullOrEmpty(f.TargetUnitId)) throw new BusinessRuleException("La structure destinataire est obligatoire pour un C12", 400);
            if (selectedEquipmentIds.Count == 0 && requestedConsumables.Count == 0)
            {
                throw new BusinessRuleException("Sélectionnez au moins un équipement ou article consommable pour le C12", 400);
            }
            if (movementKind == "reassignment")
            {
                if (sourcePerson is null) throw new BusinessRuleException("Sélectionnez le détenteur actuel pour une réaffectation directe", 400);
                if (sourcePerson.Id == selectedPerson.Id) throw new BusinessRuleException("Le nouveau bénéficiaire doit être différent du détenteur actuel", 400);
            }
            foreach (var id in selectedEquipmentIds)
            {
                var item = await equipment.GetC12CandidateAsync(id);
                if (item is not null) selectedEquipment.Add(item);
            }
            if (selectedEquipment.Count != selectedEquipmentIds.Count)
            {
                throw new BusinessRuleException("Un ou plusieurs équipements sélectionnés sont introuvables", 400);
            }
            if (movementKind == "restitution" && selectedEquipment.Any(e => e.CurrentAssignmentPersonnelId != f.PersonnelId))
            {
                throw new BusinessRuleException("La réintégration ne peut contenir que les équipements actuellement affectés à cette personne", 400);
            }
            if (movementKind == "reassignment" && selectedEquipment.Any(e => e.CurrentAssignmentPersonnelId != sourcePerson!.Id))
            {
                throw new BusinessRuleException("La réaffectation ne peut contenir que les équipements détenus par la personne source", 400);
            }
            if (movementKind == "distribution" && selectedEquipment.Any(e => !string.IsNullOrEmpty(e.CurrentAssignmentPersonnelId)))
            {
                throw new BusinessRuleException("Un équipement sélectionné est déjà affecté à une personne", 409);
            }
            if (movementKind == "restitution")
            {
                foreach (var id in selectedEquipmentIds)
                {
                    if (!returnStates.TryGetValue(id, out var state) || !ReturnTechnicalStates.Contains(state)) returnStates[id] = "Functional";
                }
            }
            foreach (var (id, quantity) in requestedConsumables)
            {
                var article = await consumables.GetActiveItemAsync(id)
                    ?? throw new BusinessRuleException("Un ou plusieurs articles consommables sont introuvables", 400);
                selectedConsumables.Add((article, quantity, 0));
            }
            if (movementKind == "distribution")
            {
                var unavailable = selectedConsumables.FirstOrDefault(c => c.Quantity > c.Item.StockQuantity);
                if (unavailable.Item is not null) throw new BusinessRuleException($"Stock insuffisant pour {unavailable.Item.Designation}", 409);
            }
            if (movementKind is "restitution" or "reassignment")
            {
                // Réintégration : dotation du bénéficiaire ; réaffectation : dotation du détenteur actuel.
                var holderId = movementKind == "restitution" ? selectedPerson.Id : sourcePerson!.Id;
                for (var i = 0; i < selectedConsumables.Count; i++)
                {
                    var c = selectedConsumables[i];
                    var outstanding = await consumables.GetOutstandingAsync(c.Item.Id, holderId);
                    if (c.Quantity > outstanding)
                    {
                        throw new BusinessRuleException(
                            $"La quantité à réintégrer pour {c.Item.Designation} dépasse la dotation restante ({Numbers.Format(outstanding)})", 409);
                    }
                }
            }
        }

        if (usesAnnualSequence && reuse is null)
        {
            var suggested = await NextAnnualNumberAsync(type, annualYear, type == "C12" ? movementKind : null,
                // Les distributions de consommables seuls ont leur série ; un C12 mixte compte comme matériel.
                type == "C12" && selectedEquipmentIds.Count == 0 && requestedConsumables.Count > 0);
            cleanNum = type == "C12" && Trim(f.Number).Length > 0
                ? await NormalizeManualC12NumberAsync(f.Number, suggested, "")
                : suggested;
        }

        var title = Trim(f.Title).Length > 0 ? f.Title.Trim() : $"سند {type}";
        var notes = Trim(f.Notes).Length > 0 ? f.Notes.Trim() : null;
        if (reuse is not null)
        {
            // Reconstruit sur place : la ligne garde son id, son numéro, sa date d'émission et ses données d'envoi.
            await db.ExecuteAsync("""
                UPDATE accounting_documents
                SET number = @number, title = @title, status = 'Draft', source_unit_id = @source, target_unit_id = @target,
                    personnel_id = @personnel, position_id = @position, notes = @notes, updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new
            {
                id = docId, number = cleanNum, title, source = NullIfEmpty(f.SourceUnitId), target = NullIfEmpty(f.TargetUnitId),
                personnel = NullIfEmpty(f.PersonnelId), position = effectivePositionId, notes,
            });
        }
        else
        {
            var issuedAt = type == "C11" && Trim(f.C11DocumentDate).Length > 0 ? ParseDate(f.C11DocumentDate) : ParseDate(f.IssuedAt);
            await db.ExecuteAsync("""
                INSERT INTO accounting_documents (
                  id, type, number, title, status, source_unit_id, target_unit_id, personnel_id, position_id,
                  movement_order_number, movement_order_date, equipment_plan_year,
                  exit_voucher_number, exit_voucher_date, is_out_of_plan, notes, issued_at)
                VALUES (@id, @type, @number, @title, @status, @source, @target, @personnel, @position,
                  @moNumber, @moDate, @planYear, @exitNumber, @exitDate, @outOfPlan, @notes, @issuedAt)
                """, new
            {
                id = docId, type, number = cleanNum, title, status = type == "C12" ? "Draft" : "Approved",
                source = NullIfEmpty(f.SourceUnitId), target = NullIfEmpty(f.TargetUnitId), personnel = NullIfEmpty(f.PersonnelId),
                position = effectivePositionId,
                moNumber = type == "C11" ? NullIfEmpty(Trim(f.C11MovementOrderNumber)) : null,
                moDate = type == "C11" ? NullIfEmpty(Trim(f.C11MovementOrderDate)) : null,
                planYear = type == "C11" ? NullIfEmpty(Trim(f.C11PlanYear)) : null,
                exitNumber = type == "C11" ? NullIfEmpty(Trim(f.C11ExitVoucherNumber)) : null,
                exitDate = type == "C11" ? NullIfEmpty(Trim(f.C11ExitVoucherDate)) : null,
                outOfPlan = type == "C11" && f.C11IsOutOfPlan,
                notes,
                issuedAt,
            });
        }

        // Instantané d'impression.
        var lots = new JsonArray();
        if (type == "C12")
        {
            foreach (var eq in selectedEquipment.Where(e => e.Components.Count > 0))
            {
                var isPartial = f.EquipmentComponentsSelection.TryGetValue(eq.Id, out var sel) && sel.Count < eq.Components.Count;
                var brandModel = Join(" ", eq.Brand, eq.Model);
                lots.Add(new JsonObject
                {
                    ["id"] = eq.Id,
                    ["inventory_number"] = eq.InventoryNumber,
                    ["designation"] = eq.Designation,
                    ["title"] = $"{eq.Designation}{(brandModel.Length > 0 ? $" ({brandModel})" : "")} [{eq.InventoryNumber}]{(isPartial ? " (توزيع جزئي)" : "")}",
                    ["is_partial"] = isPartial,
                });
            }
        }
        var snapshot = new JsonObject();
        if (lots.Count > 0) snapshot["lots"] = lots;
        snapshot["organization"] = new JsonObject
        {
            ["institution_name"] = org?.InstitutionName ?? "",
            ["institution_name_fr"] = org?.InstitutionNameFr ?? "",
            ["institution_acronym_fr"] = First(org?.InstitutionAcronymFr) ?? "E.S.G",
            ["unit_name"] = org?.UnitName ?? "",
            ["managing_service"] = org?.ManagingService ?? "",
        };
        snapshot["source_unit"] = sourceUnit?.ToJson();
        snapshot["target_unit"] = targetUnit?.ToJson();
        snapshot["movement_kind"] = movementKind;
        snapshot["movement_reason"] = Trim(f.MovementReason).Length > 0 ? Trim(f.MovementReason) : (notes ?? "");
        snapshot["receiver_name"] = selectedPerson is null ? "" : $"{selectedPerson.LastName} {selectedPerson.FirstName}".Trim();
        snapshot["receiver_name_ar"] = selectedPerson?.FullNameAr ?? "";
        snapshot["receiver_rank"] = selectedPerson?.RankLabelAr ?? "";
        snapshot["receiver_rank_ar"] = selectedPerson?.RankLabelAr ?? "";
        snapshot["personnel"] = selectedPerson is null ? null : new JsonObject
        {
            ["id"] = selectedPerson.Id,
            ["matricule"] = selectedPerson.Matricule,
            ["last_name"] = selectedPerson.LastName,
            ["first_name"] = selectedPerson.FirstName,
            ["full_name_ar"] = selectedPerson.FullNameAr ?? "",
            ["rank_label_ar"] = selectedPerson.RankLabelAr ?? "",
            ["rank_label_fr"] = selectedPerson.RankLabelFr ?? "",
            ["position_id"] = effectivePositionId,
            ["position_label_fr"] = selectedPerson.PositionLabelFr ?? "",
            ["position_label_ar"] = selectedPerson.PositionLabelAr ?? "",
            ["job_post_label_fr"] = selectedPerson.JobPostLabelFr ?? "",
            ["job_post_label_ar"] = selectedPerson.JobPostLabelAr ?? "",
        };
        snapshot["source_personnel"] = sourcePerson is null ? null : new JsonObject
        {
            ["id"] = sourcePerson.Id,
            ["matricule"] = sourcePerson.Matricule,
            ["last_name"] = sourcePerson.LastName,
            ["first_name"] = sourcePerson.FirstName,
            ["full_name_ar"] = sourcePerson.FullNameAr ?? "",
            ["rank_label_ar"] = sourcePerson.RankLabelAr ?? "",
            ["rank_label_fr"] = sourcePerson.RankLabelFr ?? "",
            ["organizational_unit_id"] = sourcePerson.OrganizationalUnitId,
            ["position_label_fr"] = sourcePerson.PositionLabelFr ?? "",
            ["position_label_ar"] = sourcePerson.PositionLabelAr ?? "",
        };
        if (movementKind == "restitution")
        {
            var states = new JsonObject();
            foreach (var (id, state) in returnStates) states[id] = state;
            snapshot["equipment_return_states"] = states;
        }
        if (Trim(f.CloneFromDocumentId).Length > 0) snapshot["cloned_from_document_id"] = Trim(f.CloneFromDocumentId);
        if (type == "C11")
        {
            snapshot["c11_operation"] = c11Operation;
            snapshot["c11_operation_label"] = C11Operations[c11Operation];
            snapshot["c11_supplier_name"] = Trim(f.C11SupplierName);
            snapshot["c11_recipient_name"] = Trim(f.C11RecipientName);
            snapshot["c11_supporting_document"] = Trim(f.C11SupportingDocument);
            snapshot["c11_registry_number"] = Trim(f.C11RegistryNumber);
            snapshot["c11_dispatch_reference"] = Trim(f.C11DispatchReference);
            snapshot["c11_transfer_reference"] = First(Trim(f.C11TransferReference), Trim(f.Notes), Trim(f.Title)) ?? "";
            snapshot["c11_movement_order_number"] = Trim(f.C11MovementOrderNumber);
            snapshot["c11_movement_order_date"] = Trim(f.C11MovementOrderDate);
            snapshot["c11_plan_year"] = Trim(f.C11PlanYear);
            snapshot["c11_document_date"] = First(Trim(f.C11DocumentDate)) ?? DateTime.UtcNow.ToString("yyyy-MM-dd");
            snapshot["c11_exit_voucher_number"] = Trim(f.C11ExitVoucherNumber);
            snapshot["c11_exit_voucher_date"] = Trim(f.C11ExitVoucherDate);
            snapshot["c11_is_out_of_plan"] = f.C11IsOutOfPlan;
            var expected = new JsonArray();
            foreach (var line in expectedLines)
            {
                expected.Add(new JsonObject { ["designation"] = line.Designation, ["quantity"] = line.Quantity, ["serial_number"] = line.Serial });
            }
            snapshot["c11_expected_lines"] = expected;
        }
        if (type == "C12")
        {
            snapshot["selected_equipment_ids"] = new JsonArray(selectedEquipmentIds.Select(id => (JsonNode?)JsonValue.Create(id)).ToArray());
            var quantities = new JsonObject();
            foreach (var (item, quantity, _) in selectedConsumables) quantities[item.Id] = quantity;
            snapshot["consumable_quantities"] = quantities;
        }
        await db.ExecuteAsync(
            "INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@docId, @payload)",
            new { docId, payload = JsonText.Write(snapshot) });

        if (type != "C12") return docId;

        var lineOrder = 0;
        foreach (var eq in selectedEquipment)
        {
            var active = eq.Components;
            var hasSelection = f.EquipmentComponentsSelection.TryGetValue(eq.Id, out var selection);
            var included = hasSelection ? active.Where(c => selection!.Contains(c.Id)).ToList() : active.ToList();
            var resultingState = movementKind == "restitution" ? returnStates.GetValueOrDefault(eq.Id) : null;

            if (hasSelection)
            {
                var toDetach = active.Where(c => !selection!.Contains(c.Id)).Select(c => c.Id).ToList();
                if (toDetach.Count > 0)
                {
                    await equipment.DetachComponentsForC12Async(eq.Id, toDetach, eq.InventoryNumber, cleanNum.Length > 0 ? cleanNum : docId);
                }
            }

            if (included.Count > 0)
            {
                // Un portable / tout-en-un est l'appareil plus ses accessoires : il a sa propre ligne (désignation et S/N)
                // avant eux. Un poste fixe n'en a pas : la ligne de l'unité centrale porte le numéro de série.
                if (!active.Any(c => EquipmentCatalog.IsSystemUnitComponent(c.ComponentType)))
                {
                    lineOrder++;
                    await InsertLineAsync(new LineInsert(docId, lineOrder, eq.Id, null, null, eq.CategoryCode ?? "", eq.Designation,
                        Join(" - ", eq.Brand, eq.Model, eq.SerialNumber), eq.InventoryNumber, NullIfEmpty(eq.SerialNumber), 1, 1, null,
                        eq.CategoryCode ?? "", eq.LocationId ?? "", targetUnit?.Name ?? "", resultingState,
                        First(eq.ParentLotNumber) ?? eq.InventoryNumber));
                }
                foreach (var component in included)
                {
                    lineOrder++;
                    var custom = f.EquipmentComponentsCustomizations.GetValueOrDefault(component.Id);
                    var designation = First(custom?.Designation?.Trim()) ?? component.Designation;
                    var serial = custom is not null
                        ? NullIfEmpty(custom.SerialNumber?.Trim())
                        : First(component.SerialNumber) ?? (component.ComponentType == "SYSTEM_UNIT" ? First(eq.SerialNumber) : null);
                    var (brand, model) = ComponentBrandModel(component, eq, custom);
                    var inventoryNumber = First(custom?.InventoryNumber?.Trim(), component.InventoryNumber)
                        ?? $"{eq.InventoryNumber}/{(component.SortOrder > 0 ? component.SortOrder : lineOrder):00}";

                    if (custom is not null)
                    {
                        await equipment.UpdateComponentForC12Async(new C12ComponentUpdate(component.Id, designation, serial, brand, model, inventoryNumber));
                    }

                    var parentLot = First(component.ParentLotNumber, eq.ParentLotNumber) ?? eq.InventoryNumber;
                    var partial = hasSelection && included.Count < active.Count;
                    var showOrigin = parentLot != eq.InventoryNumber || partial;
                    var nomenclature = showOrigin
                        ? $"{eq.Designation} ({designation}) [أصل: {parentLot}]"
                        : $"{eq.Designation} ({designation})";
                    var details = Join(" - ", brand, model, showOrigin ? $"أصل الحزمة: {parentLot}" : null,
                        First(custom?.Notes?.Trim(), component.Notes));
                    // Les accessoires comptés (câbles...) portent leur quantité ; un élément suivi par S/N vaut 1.
                    decimal quantity = serial is not null ? 1 : Math.Max(1, component.Quantity);

                    await InsertLineAsync(new LineInsert(docId, lineOrder, eq.Id, component.Id, null, eq.CategoryCode ?? "", nomenclature,
                        details, inventoryNumber, serial, quantity, quantity, null, eq.CategoryCode ?? "", eq.LocationId ?? "",
                        targetUnit?.Name ?? "", resultingState, parentLot));
                }
            }
            else
            {
                lineOrder++;
                var parentLot = First(eq.ParentLotNumber);
                await InsertLineAsync(new LineInsert(docId, lineOrder, eq.Id, null, null, eq.CategoryCode ?? "",
                    parentLot is null ? eq.Designation : $"{eq.Designation} [أصل: {parentLot}]",
                    Join(" - ", eq.Brand, eq.Model, eq.SerialNumber, parentLot is null ? null : $"مقتطع من الحزمة: {parentLot}"),
                    eq.InventoryNumber, NullIfEmpty(eq.SerialNumber), 1, 1, null, eq.CategoryCode ?? "", eq.LocationId ?? "",
                    targetUnit?.Name ?? "", resultingState, parentLot ?? eq.InventoryNumber));
            }
        }

        for (var i = 0; i < selectedConsumables.Count; i++)
        {
            var (article, quantity, _) = selectedConsumables[i];
            // Désignation suivie de la référence fabricant (« Toner HP 83A — CF283A »), demande utilisateur 2026-12-09.
            await InsertLineAsync(new LineInsert(docId, lineOrder + i + 1, null, null, article.Id, article.Code,
                ConsumableReference.WithDesignation(article.Designation, article.MetadataJson),
                article.UnitOfMeasure, null, null, quantity, quantity,
                movementKind == "restitution" ? article.StockQuantity + quantity : article.StockQuantity - quantity,
                article.Code, "", targetUnit?.Name ?? "", null, null));
        }

        // Le document et ses mouvements de détention / de stock réussissent ou échouent ensemble.
        var created = await GetDocumentAsync(docId) ?? throw new BusinessRuleException("السند غير موجود", 404);
        await ExecuteC12Async(created);
        return docId;
    }

    /// <summary>componentBrandModel : seule l'unité centrale reprend la marque / le modèle de l'appareil.</summary>
    private static (string Brand, string Model) ComponentBrandModel(C12CandidateComponent component, C12CandidateEquipment eq, ComponentCustomization? custom)
    {
        static string Own(string? customValue, string? value) =>
            !string.IsNullOrWhiteSpace(customValue) ? customValue.Trim() : (value ?? "").Trim();
        var brand = Own(custom?.Brand, component.Brand);
        var model = Own(custom?.Model, component.Model);
        if (!EquipmentCatalog.IsSystemUnitComponent(component.ComponentType)) return (brand, model);
        return (brand.Length > 0 ? brand : (eq.Brand ?? "").Trim(), model.Length > 0 ? model : (eq.Model ?? "").Trim());
    }

    // ------------------------------------------------------------------ exécution d'un C12 (runC12Execution)

    public async Task<string> ExecuteC12Async(AccountingDocument doc)
    {
        if (!ExecutableStatuses.Contains(doc.Status)) throw new BusinessRuleException("Ce document ne peut plus être exécuté", 400);
        if (doc.Type != "C12") throw new BusinessRuleException("L'exécution depuis cette interface est disponible pour le C12", 400);
        var snapshot = await GetSnapshotAsync(doc.Id);
        var movementKind = snapshot["movement_kind"] is "restitution" or "reassignment" ? snapshot["movement_kind"]! : "distribution";

        var lines = (await db.QueryAsync<DocumentItem>("""
            SELECT l.* FROM accounting_document_lines l
            WHERE l.document_id = @id AND l.equipment_id IS NOT NULL ORDER BY l.line_order
            """, new { id = doc.Id })).ToList();
        var consumableLines = (await db.QueryAsync<DocumentItem>("""
            SELECT l.* FROM accounting_document_lines l
            WHERE l.document_id = @id AND l.consumable_id IS NOT NULL ORDER BY l.line_order
            """, new { id = doc.Id })).ToList();
        if (lines.Count == 0 && consumableLines.Count == 0) throw new BusinessRuleException("Le C12 ne contient aucun article exécutable", 400);
        if (string.IsNullOrEmpty(doc.TargetUnitId)) throw new BusinessRuleException("La structure destinataire du C12 est absente", 400);

        var executedAt = DateTime.UtcNow;
        var executedAtText = executedAt.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'");
        var request = new C12ExecutionRequest(
            doc.Id, doc.Number, movementKind, doc.PersonnelId, snapshot.Node("source_personnel")["id"], doc.TargetUnitId, executedAtText,
            snapshot.Node("personnel").Json, snapshot.Node("target_unit").Json,
            lines.GroupBy(l => l.EquipmentId!).Select(g => g.First())
                .Select(l => new C12ExecutionItem(l.EquipmentId!, l.RegistrationNumber ?? "", l.Nomenclature ?? "", l.ResultingTechnicalState)).ToList(),
            lines.Where(l => !string.IsNullOrEmpty(l.ComponentId)).Select(l => l.ComponentId!).ToList());

        await equipment.ValidateC12Async(request);
        var stocks = new Dictionary<string, ConsumableStockDto?>();
        foreach (var line in consumableLines) stocks[line.ConsumableId!] = await consumables.GetAsync(line.ConsumableId!);
        var existingLines = consumableLines.Where(l => stocks[l.ConsumableId!] is not null).ToList();
        if (movementKind == "distribution")
        {
            var unavailable = existingLines.FirstOrDefault(l => stocks[l.ConsumableId!]!.StockQuantity < (l.QuantityDelivered ?? 0));
            if (unavailable is not null) throw new BusinessRuleException($"Stock insuffisant pour {unavailable.Nomenclature}", 409);
        }
        var sourcePersonnelId = snapshot.Node("source_personnel")["id"];
        if (movementKind is "restitution" or "reassignment")
        {
            var holderId = movementKind == "restitution" ? doc.PersonnelId : sourcePersonnelId;
            foreach (var line in existingLines)
            {
                var outstanding = string.IsNullOrEmpty(holderId) ? 0 : await consumables.GetOutstandingAsync(line.ConsumableId!, holderId);
                if ((line.QuantityDelivered ?? 0) > outstanding)
                {
                    throw new BusinessRuleException($"La dotation restante de {line.Nomenclature} est insuffisante pour cette réintégration", 409);
                }
            }
        }

        var movements = await equipment.ExecuteC12Async(request);
        var movementType = movementKind switch
        {
            "distribution" => "PersonnelAssignment",
            "reassignment" => "PersonnelReassignment",
            _ => "PersonnelRestitution",
        };
        foreach (var movement in movements)
        {
            await db.ExecuteAsync("""
                INSERT INTO accounting_movements (
                  id, document_id, document_number, document_type, equipment_id, movement_type, scope, impacts, occurred_at,
                  actor_user_id, idempotency_key, rule_version, before_state, after_state, created_at)
                VALUES (@id, @documentId, @number, 'C12', @equipmentId, @movementType, 'Internal', 'C1,U1', @executedAt,
                  @actor, @key, 'C12-PERSONNEL-1.0', @before, @after, CURRENT_TIMESTAMP)
                """, new
            {
                id = $"movement-{Guid.NewGuid()}",
                documentId = doc.Id,
                number = doc.Number,
                equipmentId = movement.EquipmentId,
                movementType,
                executedAt,
                actor = user.UserId,
                key = $"c12-personnel-{doc.Id}-{movement.EquipmentId}",
                before = movement.BeforeStateJson,
                after = movement.AfterStateJson,
            });
        }

        var reason = First(snapshot["movement_reason"], doc.Notes);
        foreach (var line in existingLines)
        {
            var quantity = line.QuantityDelivered ?? 0;
            var operation = new ConsumableDistribution(line.ConsumableId!, doc.Id, quantity, doc.PersonnelId, doc.TargetUnitId,
                doc.Number, reason, user.UserId);
            if (movementKind == "restitution")
            {
                await consumables.ReintegrateAsync(operation);
            }
            else if (movementKind == "reassignment")
            {
                // Le stock ne bouge pas : la dotation passe du détenteur au nouveau bénéficiaire.
                await consumables.ReassignAsync(operation, sourcePersonnelId!);
            }
            else if (!await consumables.TryDistributeAsync(operation))
            {
                throw new BusinessRuleException($"Stock insuffisant pour {line.Nomenclature}", 409);
            }
            var stock = (await consumables.GetAsync(line.ConsumableId!))?.StockQuantity ?? 0;
            await db.ExecuteAsync("UPDATE accounting_document_lines SET quantity_after = @stock WHERE id = @id", new { stock, id = line.Id });
        }

        await db.ExecuteAsync("""
            UPDATE accounting_documents SET status = 'Executed', executed_at = @executedAt, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { executedAt, id = doc.Id });
        await AuditAsync("EXECUTE_C12_PERSONNEL", doc.Id, new
        {
            movementKind,
            equipmentCount = lines.Count,
            consumableLineCount = consumableLines.Count,
            personnelId = doc.PersonnelId,
        });
        return movementKind;
    }

    // ------------------------------------------------------------------ annulation des effets (revertDocumentExecution)

    /// <summary>
    /// Défait les effets d'un document exécuté : matériel, composants et consommables reviennent à leur état d'avant
    /// (une distribution remet tout au magasin). Erreur 409 si un matériel a été déplacé depuis par un C12 plus récent.
    /// </summary>
    public async Task RevertExecutionAsync(AccountingDocument doc)
    {
        var snapshot = await GetSnapshotAsync(doc.Id);
        var movementKind = snapshot["movement_kind"] ?? "distribution";

        if (doc.Type == "C12")
        {
            await RevertC12EquipmentAsync(doc);
            foreach (var listener in listeners) await listener.OnC12ExecutionRevertedAsync(doc.Id);
        }
        else
        {
            var equipmentIds = await db.QueryAsync<string>("""
                SELECT DISTINCT equipment_id FROM accounting_document_lines WHERE document_id = @id AND equipment_id IS NOT NULL
                """, new { id = doc.Id });
            await equipment.RevertDocumentEquipmentAsync(doc.Id, equipmentIds.ToList(),
                movementKind == "restitution" ? "InService" : "InStock", doc.SourceUnitId);
        }

        await equipment.RevertC12ComponentsAsync(doc.Id, doc.Number);

        var consumableLines = await db.QueryAsync<DocumentItem>("""
            SELECT * FROM accounting_document_lines WHERE document_id = @id AND consumable_id IS NOT NULL
            """, new { id = doc.Id });
        // Une réaffectation n'a pas touché au stock : seuls ses mouvements sont supprimés.
        await consumables.RevertDocumentAsync(doc.Id,
            movementKind == "reassignment" ? []
                : consumableLines.Select(l => new ConsumableQuantity(l.ConsumableId!, l.QuantityDelivered ?? 0)).ToList(),
            movementKind == "restitution");
    }

    /// <summary>
    /// reverseC12Execution : supprime les affectations créées par ce C12, rouvre celle qu'il avait close et rend au matériel
    /// sa structure, ses états et son emplacement d'avant. Refusé si un C12 plus récent et valide l'a déplacé depuis.
    /// </summary>
    public async Task RevertC12EquipmentAsync(AccountingDocument doc)
    {
        var snapshot = await GetSnapshotAsync(doc.Id);
        var movementKind = snapshot["movement_kind"] is "restitution" or "reassignment" ? snapshot["movement_kind"]! : "distribution";
        var equipmentIds = await db.QueryAsync<string>("""
            SELECT DISTINCT equipment_id FROM accounting_document_lines WHERE document_id = @id AND equipment_id IS NOT NULL
            """, new { id = doc.Id });

        var items = new List<C12ReversalItem>();
        foreach (var equipmentId in equipmentIds)
        {
            var movement = await db.QueryFirstOrDefaultAsync<AccountingMovement>("""
                SELECT * FROM accounting_movements
                WHERE document_id = @documentId AND equipment_id = @equipmentId AND document_type = 'C12'
                ORDER BY occurred_at DESC LIMIT 1
                """, new { documentId = doc.Id, equipmentId });
            if (movement is not null)
            {
                var later = await db.QueryFirstOrDefaultAsync<string>("""
                    SELECT am.document_number FROM accounting_movements am
                    JOIN accounting_documents d ON d.id = am.document_id
                    WHERE am.equipment_id = @equipmentId AND am.document_type = 'C12' AND am.document_id <> @documentId
                      AND d.status <> 'Cancelled' AND am.occurred_at > @occurredAt
                    ORDER BY am.occurred_at DESC LIMIT 1
                    """, new { equipmentId, documentId = doc.Id, occurredAt = movement.OccurredAt });
                if (later is not null)
                {
                    var inventory = await equipment.GetInventoryNumberAsync(equipmentId);
                    throw new BusinessRuleException(
                        $"لا يمكن إلغاء هذا السند: العتاد {inventory ?? ""} تم تحريكه لاحقاً بالسند {later}. ألغِ السند الأحدث أولاً.", 409);
                }
            }
            items.Add(new C12ReversalItem(equipmentId, movement?.BeforeState));
        }
        await equipment.ReverseC12Async(new C12ReversalRequest(doc.Id, doc.Number, movementKind, doc.SourceUnitId, items));
    }

    // ------------------------------------------------------------------ suppression définitive (purgeAccountingDocument)

    public async Task PurgeAsync(string documentId)
    {
        var number = await db.QueryFirstOrDefaultAsync<string>(
            "SELECT number FROM accounting_documents WHERE id = @documentId", new { documentId });
        await db.ExecuteAsync("""
            DELETE FROM journal_c13
            WHERE movement_id IN (SELECT id FROM accounting_movements WHERE document_id = @documentId)
            """, new { documentId });
        if (!string.IsNullOrEmpty(number))
        {
            await db.ExecuteAsync("DELETE FROM journal_c13 WHERE document_number = @number", new { number });
        }
        foreach (var listener in listeners) await listener.OnDocumentPurgingAsync(documentId);
        await db.ExecuteAsync("DELETE FROM accounting_movements WHERE document_id = @documentId", new { documentId });
        await db.ExecuteAsync("DELETE FROM accounting_document_lines WHERE document_id = @documentId", new { documentId });
        await db.ExecuteAsync("DELETE FROM accounting_document_snapshots WHERE document_id = @documentId", new { documentId });
        await db.ExecuteAsync("DELETE FROM accounting_documents WHERE id = @documentId", new { documentId });
    }

    // ------------------------------------------------------------------ utilitaires

    private static DateTime ParseDate(string? value)
    {
        var text = Trim(value);
        return text.Length > 0 && DateTime.TryParse(text, System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out var parsed)
            ? parsed
            : DateTime.UtcNow;
    }

    public static string Trim(string? value) => (value ?? "").Trim();

    private static string? NullIfEmpty(string? value) => string.IsNullOrEmpty(value) ? null : value;

    public static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));

    private static string Join(string separator, params string?[] values) =>
        string.Join(separator, values.Where(v => !string.IsNullOrEmpty(v)));
}
