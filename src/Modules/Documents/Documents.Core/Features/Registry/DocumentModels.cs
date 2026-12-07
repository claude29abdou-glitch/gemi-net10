using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GEMI.Modules.Documents.Core.Features.Registry;

/// <summary>
/// Instantané d'impression d'un document (accounting_document_snapshots.payload_json). Les anciennes données mêlent
/// nombres et textes : la lecture est tolérante (un nombre se lit comme son texte, une chaîne vide comme une absence).
/// </summary>
public sealed class DocumentSnapshot
{
    public DocumentSnapshot(JsonObject? root) => Root = root ?? new JsonObject();

    public JsonObject Root { get; }

    public static DocumentSnapshot Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new DocumentSnapshot(null);
        try
        {
            return new DocumentSnapshot(JsonNode.Parse(json) as JsonObject);
        }
        catch (JsonException)
        {
            return new DocumentSnapshot(null);
        }
    }

    public string? this[string key] => Read(Root, key);

    public SnapshotNode Node(string key) => new(Root[key] as JsonObject);

    public bool Flag(string key) => IsTrue(Root[key]);

    public IReadOnlyList<SnapshotNode> Nodes(string key) =>
        Root[key] is JsonArray array ? array.Select(n => new SnapshotNode(n as JsonObject)).Where(n => n.Exists).ToList() : [];

    public IReadOnlyList<string> Strings(string key) =>
        Root[key] is JsonArray array ? array.Select(n => ReadValue(n)).OfType<string>().ToList() : [];

    public IReadOnlyDictionary<string, string> Map(string key)
    {
        var result = new Dictionary<string, string>();
        if (Root[key] is JsonObject obj)
        {
            foreach (var (name, value) in obj)
            {
                if (ReadValue(value) is { } text) result[name] = text;
            }
        }
        return result;
    }

    /// <summary>Type de mouvement d'un C12 : celui de l'instantané, sinon déduit du titre (comme l'ancienne API).</summary>
    public static string? MovementKindOf(string type, string? title, DocumentSnapshot snapshot)
    {
        var saved = snapshot["movement_kind"];
        if (saved is not null) return saved;
        if (type != "C12") return null;
        return IsRestitutionTitle(title) ? "restitution" : "distribution";
    }

    public static bool IsRestitutionTitle(string? title) =>
        System.Text.RegularExpressions.Regex.IsMatch(title ?? "", "restitution|reintegration|استرجاع", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    internal static string? Read(JsonObject? obj, string key) => obj is null ? null : ReadValue(obj[key]);

    internal static string? ReadValue(JsonNode? node)
    {
        if (node is not JsonValue value) return null;
        var text = value.GetValueKind() switch
        {
            JsonValueKind.String => value.GetValue<string>(),
            JsonValueKind.Number => value.ToJsonString(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => null,
        };
        return string.IsNullOrEmpty(text) ? null : text;
    }

    internal static bool IsTrue(JsonNode? node) => ReadValue(node) is "true" or "1";
}

/// <summary>Objet imbriqué d'un instantané (source_unit, personnel, organization...).</summary>
public readonly record struct SnapshotNode(JsonObject? Obj)
{
    public bool Exists => Obj is not null;

    public string? this[string key] => DocumentSnapshot.Read(Obj, key);

    public bool Flag(string key) => Obj is not null && DocumentSnapshot.IsTrue(Obj[key]);

    public string? Json => Obj?.ToJsonString();
}

/// <summary>Ligne d'un bordereau (accounting_document_lines + marque / modèle lus sur le matériel).</summary>
public sealed class DocumentItem
{
    public string Id { get; set; } = "";
    public string DocumentId { get; set; } = "";
    public string? EquipmentId { get; set; }
    public int LineOrder { get; set; }
    public string? ArticleCode { get; set; }
    public string? Nomenclature { get; set; }
    public string? MaterialDetails { get; set; }
    public string? RegistrationNumber { get; set; }
    public decimal? QuantityRequested { get; set; }
    public decimal? QuantityDelivered { get; set; }
    public decimal? QuantityRemaining { get; set; }
    public decimal? UnitPrice { get; set; }
    public decimal? QuantityAfter { get; set; }
    public string? AuditNote { get; set; }
    public DateTime? CreatedAt { get; set; }
    public decimal? QuantityInvoiced { get; set; }
    public string? AccountCode { get; set; }
    public string? VerificationNote { get; set; }
    public string? StoragePosition { get; set; }
    public string? UnitOrService { get; set; }
    public string? ResultingTechnicalState { get; set; }
    public string? ConsumableId { get; set; }
    public string? SerialNumber { get; set; }
    public string? ComponentId { get; set; }
    public string? ParentInventoryNumber { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }

    public string? InventoryNumber => RegistrationNumber;

    public string? Designation => Nomenclature;
}

/// <summary>Suivi des réintégrations d'un C12 de distribution (getC12ReintegrationInfo).</summary>
public sealed record ReintegrationInfo(
    int TotalEquipmentCount, int ReintegratedEquipmentCount, bool IsFullyReintegrated, bool IsPartiallyReintegrated,
    IReadOnlyList<string> ReintegrationNumbers, string ReintegrationState);

/// <summary>Document de la liste (ligne de GET /api/documents).</summary>
public sealed class DocumentRow
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Number { get; set; } = "";
    public string? Title { get; set; }
    public DateTime IssuedAt { get; set; }
    public string Status { get; set; } = "";
    public string? SourceUnitId { get; set; }
    public string? TargetUnitId { get; set; }
    public string? RemittingAccountantId { get; set; }
    public DateTime? RemittingValidatedAt { get; set; }
    public string? ReceivingAccountantId { get; set; }
    public DateTime? ReceivingValidatedAt { get; set; }
    public DateTime? ExecutedAt { get; set; }
    public string? RuleVersion { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? PersonnelId { get; set; }
    public string? PositionId { get; set; }
    public string? MovementOrderNumber { get; set; }
    public string? MovementOrderDate { get; set; }
    public string? EquipmentPlanYear { get; set; }
    public string? ExitVoucherNumber { get; set; }
    public string? ExitVoucherDate { get; set; }
    public bool IsOutOfPlan { get; set; }
    public DateTime? SentAt { get; set; }
    public string? SentByUserId { get; set; }
    public string? CancelledOriginalNumber { get; set; }

    public string? SourceUnitName { get; set; }
    public string? SourceUnitCode { get; set; }
    public string? SourceUnitNameFr { get; set; }
    public string? SourceUnitNameAr { get; set; }
    public string? SourceUnitParentName { get; set; }
    public string? SourceUnitParentNameAr { get; set; }
    public string? SourceUnitParentNameFr { get; set; }
    public string? TargetUnitName { get; set; }
    public string? TargetUnitCode { get; set; }
    public string? TargetUnitNameFr { get; set; }
    public string? TargetUnitNameAr { get; set; }
    public string? TargetUnitParentName { get; set; }
    public string? TargetUnitParentNameAr { get; set; }
    public string? TargetUnitParentNameFr { get; set; }
    public string? PersonnelFullNameAr { get; set; }
    public string? PersonnelFirstName { get; set; }
    public string? PersonnelLastName { get; set; }
    public string? PersonnelMatricule { get; set; }
    public string? PersonnelRankLabelAr { get; set; }
    public string? PersonnelRankLabelFr { get; set; }
    public string? PersonnelPositionLabelAr { get; set; }
    public string? PersonnelJobPostLabelAr { get; set; }
    public string? AcquisitionOrderId { get; set; }
    public int MovementsCount { get; set; }
    public string? SnapshotJson { get; set; }

    public DocumentSnapshot Snapshot { get; set; } = new(null);
    public string? MovementKind { get; set; }
    public IReadOnlyList<DocumentItem> Items { get; set; } = [];
    public ReintegrationInfo? ReintegrationInfo { get; set; }

    /// <summary>Numéro affiché : le numéro d'origine d'un document annulé.</summary>
    public string DisplayNumber => !string.IsNullOrEmpty(CancelledOriginalNumber) ? CancelledOriginalNumber : Number;

    public bool IsRestitution => Type == "C12" && (MovementKind == "restitution" || Snapshot["movement_kind"] == "restitution"
        || DocumentSnapshot.IsRestitutionTitle(Title));

    public bool IsReassignment => Type == "C12" && (MovementKind == "reassignment" || Snapshot["movement_kind"] == "reassignment");
}

/// <summary>Écriture du journal C13 (GET /api/documents?type=journal_c13).</summary>
public sealed class JournalEntryRow
{
    public string Id { get; set; } = "";
    public string? MovementId { get; set; }
    public string DocumentNumber { get; set; } = "";
    public DateTime RecordedAt { get; set; }
    public string Direction { get; set; } = "";
    public string? EquipmentId { get; set; }
    public string? Details { get; set; }
    public string? InventoryNumber { get; set; }
    public string? EquipmentDesignation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string? DocId { get; set; }
    public string? DocNumber { get; set; }
    public string? DocType { get; set; }
    public string? DocStatus { get; set; }
}

/// <summary>Personnel proposé dans le formulaire (bénéficiaire, détenteur actuel).</summary>
public sealed class FormPerson
{
    public string Id { get; set; } = "";
    public string LastName { get; set; } = "";
    public string FirstName { get; set; } = "";
    public string? FullNameAr { get; set; }
    public string Status { get; set; } = "";
    public string? OrganizationalUnitId { get; set; }
    public string? PositionId { get; set; }
    public string? Matricule { get; set; }
    public string? RankLabelAr { get; set; }
    public string? RankLabelFr { get; set; }
}

internal static class Numbers
{
    public static string Format(decimal? value) =>
        value is null ? "" : value.Value.ToString("0.####", CultureInfo.InvariantCulture);
}
