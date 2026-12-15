namespace GEMI.Modules.Consommables.Contracts;

/// <summary>Article consommable (consommables.consumables) vu par les autres modules.</summary>
public sealed record ConsumableStockDto(
    string Id, string? Code, string Designation, string? UnitOfMeasure, decimal StockQuantity,
    string? CategoryCode, string? CategoryNameFr, string? CategoryNameAr);

/// <summary>
/// Sortie de stock d'un consommable vers une structure (ligne « DISTRIBUTION » de consumable_movements),
/// comme la distribution interne C12 de PUT /api/equipment.
/// </summary>
public sealed record ConsumableDistribution(
    string ConsumableId, string? DocumentId, decimal Quantity, string? PersonnelId, string? UnitId,
    string? ReferenceNumber, string? Notes, string? ActorUserId);

/// <summary>Article proposé dans un C12 (catalogue actif, avec ses métadonnées de catégorie : marque, modèles compatibles).</summary>
public sealed class ConsumableCatalogItem
{
    public string Id { get; set; } = "";
    public string? Code { get; set; }
    public string Designation { get; set; } = "";
    public string? UnitOfMeasure { get; set; }
    public decimal StockQuantity { get; set; }
    public string? CategoryId { get; set; }
    public string? CategoryCode { get; set; }
    public string? CategoryNameFr { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? MetadataJson { get; set; }
    /// <summary>Dotation encore détenue par une personne (GET /api/consumables?personnelId=), 0 sans personne.</summary>
    public decimal OutstandingQuantity { get; set; }
}

/// <summary>Quantité d'un article (lignes d'un document, entrées d'un C11).</summary>
public sealed record ConsumableQuantity(string ConsumableId, decimal Quantity);

/// <summary>
/// API publique du module Consommables : seul point d'entrée autorisé pour les autres modules.
/// Les opérations sont ajoutées au fur et à mesure du portage des écrans de GEMI.
/// </summary>
public interface IConsommablesApi
{
    /// <summary>Articles actifs (is_active = 1), triés par désignation puis code (GET /api/consumables).</summary>
    Task<IReadOnlyList<ConsumableStockDto>> GetActiveAsync();

    Task<ConsumableStockDto?> GetAsync(string id);

    /// <summary>
    /// Décrémente le stock si le solde suffit et enregistre le mouvement « DISTRIBUTION » (quantité négative).
    /// Renvoie false sans rien écrire si le stock est insuffisant.
    /// </summary>
    Task<bool> TryDistributeAsync(ConsumableDistribution distribution);

    /// <summary>Articles actifs ; avec une personne, chacun porte la dotation qu'elle détient encore.</summary>
    Task<IReadOnlyList<ConsumableCatalogItem>> GetCatalogAsync(string? personnelId = null);

    /// <summary>Article actif (null s'il est inactif ou inconnu).</summary>
    Task<ConsumableCatalogItem?> GetActiveItemAsync(string id);

    /// <summary>Dotation restante d'une personne : MAX(0, -somme des mouvements).</summary>
    Task<decimal> GetOutstandingAsync(string consumableId, string personnelId);

    /// <summary>Réintégration au magasin (ligne « REINTEGRATION », quantité positive).</summary>
    Task ReintegrateAsync(ConsumableDistribution reintegration);

    /// <summary>
    /// Réaffectation d'une dotation d'une personne à une autre, sans toucher au stock :
    /// « REASSIGNMENT_OUT » (+quantité) pour le détenteur, « REASSIGNMENT_IN » (−quantité) pour le nouveau bénéficiaire.
    /// </summary>
    Task ReassignAsync(ConsumableDistribution assignment, string fromPersonnelId);

    /// <summary>
    /// Annulation d'un document : une distribution rend les quantités au magasin, une réintégration les retire ;
    /// les mouvements du document sont supprimés.
    /// </summary>
    Task RevertDocumentAsync(string documentId, IReadOnlyList<ConsumableQuantity> lines, bool restitution);

    /// <summary>Entrées en stock (« ACQUISITION ») enregistrées par un document.</summary>
    Task<IReadOnlyList<ConsumableQuantity>> GetAcquisitionEntriesAsync(string documentId);

    Task RemoveStockAsync(IReadOnlyList<ConsumableQuantity> quantities);

    /// <summary>Réception d'une ligne de bon de commande importé (article retrouvé ou créé, reçu, stock, mouvement).</summary>
    Task<PurchaseOrderLineResult> ReceivePurchaseOrderLineAsync(PurchaseOrderLineReceipt line);

    // ------------------------------------------------------------------ page Acquisitions

    /// <summary>resolveConsumable : article choisi ou de même désignation (catégorie, caractéristiques et unité mises à jour), sinon créé.</summary>
    Task<AcquisitionArticle> ResolveAcquisitionArticleAsync(AcquisitionArticleRequest line);

    /// <summary>Augmente le stock et enregistre le mouvement « ACQUISITION » (bon de sortie d'un ordre de mouvement).</summary>
    Task RecordAcquisitionEntryAsync(ConsumableAcquisitionEntry entry);

    /// <summary>Corrige la quantité d'une entrée (supprimée à 0) ; erreur 409 si le stock a déjà été consommé.</summary>
    Task AdjustAcquisitionEntryAsync(string movementId, string consumableId, decimal newQuantity, decimal difference, string designation);

    /// <summary>Référence (N° du bon de sortie) et date des entrées d'un document.</summary>
    Task UpdateDocumentEntriesReferenceAsync(string documentId, string referenceNumber, string occurredAt);

    Task RecordPurchaseReceiptAsync(PurchaseReceiptEntry receipt);

    /// <summary>Faux si le reçu est déjà rattaché à un bon de commande.</summary>
    Task<bool> LinkReceiptToOrderAsync(ReceiptLink link);

    Task UpdateOrderReceiptsAsync(OrderReceiptsUpdate update);

    /// <summary>Prix d'un reçu rattaché (totaux recalculés) ; faux si le reçu n'appartient pas au bon.</summary>
    Task<bool> UpdateLinkedReceiptPriceAsync(string receiptId, string orderId, decimal unitPrice, decimal vatRate, decimal discountRate);

    Task UpdateArticleDetailsAsync(string consumableId, string? categoryId, IReadOnlyDictionary<string, string>? metadata, string? unitOfMeasure);

    /// <summary>Mouvements d'un bon de commande renuméroté (référence ou note « سند الطلب رقم … »).</summary>
    Task RenameOrderMovementsAsync(string previousReference, string referenceNumber, string occurredAt);
}
