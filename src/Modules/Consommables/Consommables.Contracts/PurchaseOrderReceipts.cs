namespace GEMI.Modules.Consommables.Contracts;

/// <summary>
/// Ligne d'un bon de commande de consommables importé (import_bon_de_commande) : l'article est retrouvé par son code
/// ou sa désignation, sinon créé dans le magasin choisi, puis réceptionné (reçu, stock, mouvement « ACQUISITION »).
/// </summary>
public sealed record PurchaseOrderLineReceipt(
    string? Code, string Designation, string? CategoryCode, string WarehouseId, string UnitOfMeasure, string? Brand,
    decimal Quantity, decimal UnitPrice, string OrderNumber, string SupplierName, string? InvoiceNumber, string ReceiptDate,
    decimal VatRate, decimal DiscountRate, decimal TotalExcludingTax, decimal TotalIncludingTax,
    string? ActorUserId, string AcquisitionOrderId);

/// <summary>Article réceptionné et catégorie reconnue dans le fichier (pour la ligne de l'ordre d'acquisition).</summary>
public sealed record PurchaseOrderLineResult(string ConsumableId, string? CategoryId);
