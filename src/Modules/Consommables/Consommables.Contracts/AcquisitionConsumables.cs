namespace GEMI.Modules.Consommables.Contracts;

/// <summary>
/// Article d'une ligne d'acquisition (bon de sortie ou bon de commande, resolveConsumable de app/api/acquisitions) :
/// l'article choisi, sinon l'article actif de même désignation, sinon un nouvel article du magasin des consommables.
/// </summary>
public sealed record AcquisitionArticleRequest(
    string? ConsumableId, string Designation, string? CategoryId, string? Brand, string? UnitOfMeasure,
    IReadOnlyDictionary<string, string>? Metadata);

/// <summary>Article retrouvé ou créé (<see cref="Created"/> : nouvel article, à tracer dans le journal).</summary>
public sealed record AcquisitionArticle(string Id, string? Code, string Designation, string? CategoryId, bool Created);

/// <summary>Entrée en stock « ACQUISITION » (bon de sortie d'un ordre de mouvement).</summary>
public sealed record ConsumableAcquisitionEntry(
    string ConsumableId, string? DocumentId, decimal Quantity, string? UnitId, string? ReferenceNumber, string? OccurredAt,
    string? Notes, string? ActorUserId);

/// <summary>Réception d'une ligne de bon de commande saisi dans la page Acquisitions : reçu, stock et mouvement.</summary>
public sealed record PurchaseReceiptEntry(
    string ConsumableId, string OrderNumber, string? SupplierName, string? InvoiceNumber, string ReceiptDate, decimal Quantity,
    decimal UnitPrice, decimal VatRate, decimal DiscountRate, decimal TotalExcludingTax, decimal TotalIncludingTax, string? Notes,
    string? ActorUserId, string AcquisitionOrderId);

/// <summary>Rattachement d'un reçu déjà importé (sans bon de commande) à un bon de commande, sans toucher au stock.</summary>
public sealed record ReceiptLink(
    string ReceiptId, string OrderId, string OrderNumber, string? SupplierName, string? InvoiceNumber, decimal UnitPrice,
    decimal VatRate, decimal DiscountRate, decimal TotalExcludingTax, decimal TotalIncludingTax);

/// <summary>En-tête d'un bon de commande modifié, recopié sur ses reçus.</summary>
public sealed record OrderReceiptsUpdate(
    string OrderId, bool LinkedExistingStock, string OrderNumber, string? SupplierName, string? InvoiceNumber, string ReceiptDate,
    decimal VatRate, decimal DiscountRate, string? Notes);
