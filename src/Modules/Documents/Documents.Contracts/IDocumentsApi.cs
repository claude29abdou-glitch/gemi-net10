namespace GEMI.Modules.Documents.Contracts;

/// <summary>Document comptable existant (recherche par numéro).</summary>
public sealed record DocumentRef(string Id, string Number, string Type, string? TargetUnitId);

/// <summary>Type, numéro et statut d'un document (contrôles des suppressions en cascade).</summary>
public sealed record DocumentStatusRef(string Id, string Type, string Number, string Status);

/// <summary>En-tête d'un bordereau d'entrée externe C11 et son instantané d'impression.</summary>
public sealed record C11DocumentHeader(
    string Id, string Number, string Title, DateTime IssuedAt, string? SourceUnitId, string? TargetUnitId,
    string? MovementOrderNumber, string? MovementOrderDate, string? EquipmentPlanYear,
    string? ExitVoucherNumber, string? ExitVoucherDate, bool IsOutOfPlan, string? Notes, string RuleVersion, string SnapshotJson,
    string Status = "Executed");

/// <summary>Références d'un ordre de mouvement recopiées sur son C11 (saveEquipmentOrder de app/api/acquisitions).</summary>
public sealed record C11OrderReferences(
    string DocumentId, string MovementOrderNumber, string? MovementOrderDate, string? EquipmentPlanYear, bool IsOutOfPlan,
    string? SourceUnitId, string? TargetUnitId, string Title);

/// <summary>Ligne et mouvement d'un matériel du C11 mis à jour après modification du bon de sortie.</summary>
public sealed record C11EntryUpdate(
    string DocumentId, string EquipmentId, string LineId, bool EquipmentChanged, string InventoryNumber, string Designation,
    string? SerialNumber, string MaterialDetails);

/// <summary>
/// Entrée d'un matériel sur un C11 : ligne du bordereau, mouvement comptable (journal des mouvements)
/// et, si <see cref="JournalDetails"/> est renseigné, écriture au journal C13.
/// </summary>
public sealed record C11EquipmentEntry(
    string DocumentId, string DocumentNumber, string EquipmentId, int LineOrder, string ArticleCode,
    string Nomenclature, string MaterialDetails, string RegistrationNumber, string? SerialNumber, decimal? UnitPrice,
    string AccountCode, string StoragePosition, string UnitOrService,
    string? ActorUserId, string IdempotencyKey, string Impacts, string RuleVersion, string AfterStateJson,
    string? JournalDetails = null);

/// <summary>En-tête d'un bordereau de distribution interne C12 (exécuté immédiatement) et son instantané d'impression.</summary>
public sealed record C12DocumentHeader(
    string Id, string Number, string Title, string SourceUnitId, string TargetUnitId, string? PersonnelId,
    string RuleVersion, string SnapshotJson);

/// <summary>Ligne d'un bordereau : matériel, composant d'un lot ou consommable.</summary>
public sealed record DocumentLineEntry(
    string DocumentId, int LineOrder, string? EquipmentId, string? ComponentId, string? ConsumableId,
    string ArticleCode, string Nomenclature, string MaterialDetails, string? RegistrationNumber, string? SerialNumber,
    decimal QuantityRequested, decimal QuantityDelivered, decimal QuantityRemaining, decimal? UnitPrice,
    decimal QuantityAfter, string? ParentInventoryNumber);

/// <summary>Mouvement comptable d'un matériel (journal accounting_movements) avec ses états avant / après.</summary>
public sealed record AssetMovementEntry(
    string DocumentId, string DocumentNumber, string DocumentType, string EquipmentId, string MovementType,
    string Scope, string Impacts, string? ActorUserId, string IdempotencyKey, string RuleVersion,
    string BeforeStateJson, string AfterStateJson);

/// <summary>
/// API publique du module Documents : seul point d'entrée autorisé pour les autres modules.
/// Les opérations sont ajoutées au fur et à mesure du portage des écrans de GEMI.
/// </summary>
public interface IDocumentsApi
{
    Task<DocumentRef?> FindByNumberAsync(string number);

    /// <summary>Prochain numéro annuel « TYPE NN/AAAA » (nextAnnualDocumentNumber de lib/document-number.js).</summary>
    Task<string> NextAnnualNumberAsync(string type, int year);

    Task CreateC11Async(C11DocumentHeader header);

    Task<int> MaxLineOrderAsync(string documentId);

    Task RecordC11EntryAsync(C11EquipmentEntry entry);

    Task CreateC12Async(C12DocumentHeader header);

    Task AddLineAsync(DocumentLineEntry line);

    Task RecordMovementAsync(AssetMovementEntry movement);

    Task<DocumentStatusRef?> GetStatusAsync(string documentId);

    // ------------------------------------------------------------------ C11 issu d'un ordre de mouvement (Acquisitions)

    /// <summary>payload_json de l'instantané d'impression (null s'il n'existe pas).</summary>
    Task<string?> GetSnapshotJsonAsync(string documentId);

    /// <summary>Crée ou remplace l'instantané d'impression du document.</summary>
    Task SaveSnapshotJsonAsync(string documentId, string payloadJson);

    Task UpdateC11OrderReferencesAsync(C11OrderReferences references);

    /// <summary>Date, notes et, si renseigné, nouveau numéro du C11 (repris sur ses mouvements et le journal C13).</summary>
    Task UpdateC11DetailsAsync(string documentId, string? number, string issuedAt, string? notes);

    Task SetC11ExitVoucherAsync(string documentId, string? voucherNumber, string? voucherDate);

    /// <summary>« Executed » (date d'exécution conservée ou posée) ou « Approved » (date effacée).</summary>
    Task SetC11StatusAsync(string documentId, string status);

    /// <summary>Retire un matériel du C11 : écritures C13, mouvement et ligne.</summary>
    Task RemoveC11EntryAsync(string documentId, string equipmentId, string lineId);

    Task UpdateC11EntryAsync(C11EntryUpdate update);

    /// <summary>Annule la partie matériel d'un C12 exécuté (reverseC12Execution), sans toucher aux consommables.</summary>
    Task RevertC12EquipmentAsync(string documentId);

    /// <summary>Supprime le document et tout ce qui pointe vers lui (purgeAccountingDocument de lib/cascade-delete.js).</summary>
    Task PurgeAsync(string documentId);

    // ------------------------------------------------------------------ dossiers de maintenance (Maintenance)

    /// <summary>Prochain numéro annuel d'une série (« C12R NN/AAAA » pour une réintégration).</summary>
    Task<string> NextAnnualNumberAsync(string type, int year, string? movementKind);

    /// <summary>Vrai si un autre document (que exceptId) porte déjà ce numéro.</summary>
    Task<bool> NumberExistsAsync(string number, string? exceptId = null);

    Task CreateC7RepairAsync(C7RepairOrder order);

    Task RecordRepairReturnAsync(RepairReturnEntry entry);

    Task UpdateC7RepairAsync(C7RepairUpdate update);

    /// <summary>Crée le C12 de réintégration puis l'exécute (runC12Execution).</summary>
    Task CreateAndExecuteRestitutionAsync(C12RestitutionDocument document);
}
