using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Catalog;

namespace GEMI.Modules.Acquisitions.Core.Features.Orders;

/// <summary>Ligne d'un ordre (lines de loadOrders) : désignation × quantité, prix et article lié.</summary>
public sealed class AcquisitionLineRow
{
    public string Id { get; set; } = "";
    public string OrderId { get; set; } = "";
    public int LineOrder { get; set; }
    public string Designation { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal QuantityReceived { get; set; }
    public decimal UnitPrice { get; set; }
    public string? ConsumableId { get; set; }
    public string? CategoryId { get; set; }
    public string? Brand { get; set; }
    public string? MetadataJson { get; set; }
    public string? SourceReceiptId { get; set; }
    public string? ConsumableCode { get; set; }
    public string? ConsumableDesignation { get; set; }
    public string? UnitOfMeasure { get; set; }
    public string? EffectiveCategoryId { get; set; }
    public string? EffectiveBrand { get; set; }
    public string? EffectiveMetadataJson { get; set; }
    public string? CategoryCode { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? CategoryNameFr { get; set; }
}

/// <summary>Document scanné joint à un ordre (acquisition_attachments).</summary>
public sealed class AcquisitionAttachmentRow
{
    public string Id { get; set; } = "";
    public string OrderId { get; set; } = "";
    public string Step { get; set; } = "";
    public string FileName { get; set; } = "";
    public string FilePath { get; set; } = "";
    public long FileSize { get; set; }
    public string? FileType { get; set; }
    public string? Notes { get; set; }
    public string? CreatedAt { get; set; }
}

/// <summary>Matériel déjà enregistré rattaché à l'O.M (acquisition_order_equipment).</summary>
public sealed class LinkedEquipmentRow
{
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string? Designation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string? ReceivedAt { get; set; }
}

/// <summary>Composant d'un matériel reçu (components_json).</summary>
public sealed class ReceivedComponentRow
{
    public string Id { get; set; } = "";
    public string? ComponentType { get; set; }
    public string? CategoryId { get; set; }
    public string? Designation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string? InventoryNumber { get; set; }
    public int Quantity { get; set; } = 1;
    public string? Notes { get; set; }
    public int IsActive { get; set; } = 1;
    public string? Status { get; set; }
    public string? DetachedAt { get; set; }
    public string? C12DocumentId { get; set; }

    /// <summary>Composant déjà détaché, converti ou utilisé dans un C12 : non modifiable.</summary>
    public bool Protected => IsActive == 0 || Status is "Detached" or "ConvertedToAsset" || !string.IsNullOrEmpty(C12DocumentId);
}

/// <summary>Matériel inscrit sur le C11 de l'ordre (received_equipment).</summary>
public sealed class ReceivedEquipmentRow
{
    public string LineId { get; set; } = "";
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string? Designation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string? LogisticState { get; set; }
    public string? CategoryId { get; set; }
    public List<ReceivedComponentRow> Components { get; set; } = [];
}

/// <summary>Accessoire / consommable entré par le bon de sortie (received_consumables).</summary>
public sealed class ReceivedConsumableRow
{
    public string Id { get; set; } = "";
    public string ConsumableId { get; set; } = "";
    public decimal Quantity { get; set; }
    public string? Code { get; set; }
    public string? Designation { get; set; }
}

/// <summary>Ordre de mouvement (matériel) ou bon de commande (consommables) avec tout ce qu'affiche la page.</summary>
public sealed class AcquisitionOrderRow
{
    public string Id { get; set; } = "";
    public string Kind { get; set; } = "";
    public string ReferenceNumber { get; set; } = "";
    public string? ReferenceDate { get; set; }
    public string? PlanYear { get; set; }
    public bool IsOutOfPlan { get; set; }
    public string? SupplierUnitId { get; set; }
    public string? ReceivingUnitId { get; set; }
    public string? SupplierName { get; set; }
    public string? InvoiceNumber { get; set; }
    public decimal VatRate { get; set; }
    public decimal DiscountRate { get; set; }
    public string Status { get; set; } = "";
    public string? C11DocumentId { get; set; }
    public string? ExitVoucherNumber { get; set; }
    public string? ExitVoucherDate { get; set; }
    public string? ReceivedAt { get; set; }
    public string? Notes { get; set; }
    public string? CreatedAt { get; set; }
    public string? UnitSnapshotJson { get; set; }
    public bool LinkedExistingStock { get; set; }
    public string? SupplierUnitName { get; set; }
    public string? SupplierUnitNameAr { get; set; }
    public string? SupplierUnitNameFr { get; set; }
    public string? ReceivingUnitName { get; set; }
    public string? ReceivingUnitNameAr { get; set; }
    public string? ReceivingUnitNameFr { get; set; }
    public string? C11Number { get; set; }
    public string? C11Date { get; set; }
    public string? C11Status { get; set; }
    public List<AcquisitionLineRow> Lines { get; set; } = [];
    public List<AcquisitionAttachmentRow> Attachments { get; set; } = [];
    public List<LinkedEquipmentRow> LinkedEquipment { get; set; } = [];
    public List<ReceivedEquipmentRow> ReceivedEquipment { get; set; } = [];
    public List<ReceivedConsumableRow> ReceivedConsumables { get; set; } = [];
}

/// <summary>Matériel encore libre (ni rattaché à un O.M, ni porté par un C11 actif).</summary>
public sealed class AvailableEquipmentRow
{
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string? Designation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
}

/// <summary>Reçu de consommable importé sans bon de commande.</summary>
public sealed class UnlinkedReceiptRow
{
    public string Id { get; set; } = "";
    public string ConsumableId { get; set; } = "";
    public decimal Quantity { get; set; }
    public string? ReceiptDate { get; set; }
    public string? Code { get; set; }
    public string? Designation { get; set; }
    public string? CategoryId { get; set; }
    public string? UnitOfMeasure { get; set; }
}

/// <summary>GET /api/acquisitions?kind=.</summary>
public sealed record AcquisitionsData(
    IReadOnlyList<AcquisitionOrderRow> Orders, IReadOnlyList<AvailableEquipmentRow> AvailableEquipment,
    IReadOnlyList<UnlinkedReceiptRow> UnlinkedConsumableReceipts);

/// <summary>Référentiels de la page (GET /api/settings et /api/consumables).</summary>
public sealed record AcquisitionReferences(
    IReadOnlyList<UnitDto> Units, IReadOnlyList<CategoryRef> Categories, IReadOnlyList<StorageLocationDto> Locations,
    OrganizationProfileDto? Organization, IReadOnlyList<ConsumableCatalogItem> Consumables, IReadOnlyList<CategoryRef> ConsumableCategories,
    BrandModelCatalog? BrandModels = null);

// ---------------------------------------------------------------------------- formulaires

/// <summary>Ligne attendue d'un O.M ou d'un C11 (désignation × quantité).</summary>
public sealed class ExpectedLineForm
{
    public string? Id { get; set; }
    public string Designation { get; set; } = "";
    public decimal Quantity { get; set; } = 1;
}

/// <summary>Fenêtre « Ordre de mouvement » (save_equipment_order).</summary>
public sealed class MovementOrderForm
{
    public string? Id { get; set; }
    public string ReferenceNumber { get; set; } = "";
    public string ReferenceDate { get; set; } = "";
    public string PlanYear { get; set; } = "";
    public bool IsOutOfPlan { get; set; }
    public string SupplierUnitId { get; set; } = "";
    public string ReceivingUnitId { get; set; } = "";
    public string Notes { get; set; } = "";
    public bool ExistingEquipmentMode { get; set; }
    /// <summary>null : liste inchangée (O.M déjà lié à du matériel, saisie quantitative).</summary>
    public List<string>? ExistingEquipmentIds { get; set; }
    public List<ExpectedLineForm> Lines { get; set; } = [];
}

/// <summary>Fenêtre « Modifier le C11 » (update_c11).</summary>
public sealed class C11EditForm
{
    public string DocumentNumber { get; set; } = "";
    public string DocumentDate { get; set; } = "";
    public string Notes { get; set; } = "";
    public List<ExpectedLineForm> Lines { get; set; } = [];
}

/// <summary>Un matériel du bon de sortie (ligne « equipment » de receive_equipment).</summary>
public sealed class ExitVoucherEquipmentForm
{
    public string? LineId { get; set; }
    public string CategoryId { get; set; } = "";
    public string Designation { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public List<GEMI.Modules.Equipements.Contracts.AcquiredComponentInput> Components { get; set; } = [];
}

/// <summary>Accessoire / consommable du bon de sortie.</summary>
public sealed class ExitVoucherConsumableForm
{
    public string? LineId { get; set; }
    public string? ConsumableId { get; set; }
    public string Designation { get; set; } = "";
    public decimal Quantity { get; set; }
}

/// <summary>Fenêtre « Bon de sortie » (receive_equipment).</summary>
public sealed class ExitVoucherForm
{
    public string ExitVoucherNumber { get; set; } = "";
    public string ExitVoucherDate { get; set; } = "";
    public string LocationId { get; set; } = "";
    public List<ExitVoucherEquipmentForm> Equipment { get; set; } = [];
    public List<ExitVoucherConsumableForm> Consumables { get; set; } = [];
    public List<string> ExistingEquipmentIds { get; set; } = [];
}

/// <summary>Matériel reçu modifié dans « Modifier le bon de sortie ».</summary>
public sealed class ReceivedEquipmentEdit
{
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Designation { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public List<GEMI.Modules.Equipements.Contracts.AcquiredComponentInput> Components { get; set; } = [];
}

/// <summary>Fenêtre « Modifier le bon de sortie » (update_exit_voucher).</summary>
public sealed class ExitVoucherEditForm
{
    public string ExitVoucherNumber { get; set; } = "";
    public string ExitVoucherDate { get; set; } = "";
    public string Notes { get; set; } = "";
    public List<ReceivedEquipmentEdit> Equipment { get; set; } = [];
    /// <summary>Identifiant du mouvement → nouvelle quantité reçue.</summary>
    public List<(string Id, decimal Quantity)> Consumables { get; set; } = [];
    public List<string> RemoveEquipmentIds { get; set; } = [];
}

/// <summary>Ligne d'un bon de commande de consommables.</summary>
public sealed class PurchaseLineForm
{
    public string? Id { get; set; }
    public string? SourceReceiptId { get; set; }
    public string? ConsumableId { get; set; }
    public string? CategoryId { get; set; }
    public string Brand { get; set; } = "";
    public string Designation { get; set; } = "";
    public string UnitOfMeasure { get; set; } = "Unité";
    public decimal Quantity { get; set; } = 1;
    public decimal UnitPrice { get; set; }
    public Dictionary<string, string> Metadata { get; set; } = [];
}

/// <summary>Fenêtre « Bon de commande » (save_consumable_order).</summary>
public sealed class PurchaseOrderForm
{
    public string? Id { get; set; }
    public string ReferenceNumber { get; set; } = "";
    public string ReferenceDate { get; set; } = "";
    public string SupplierName { get; set; } = "";
    public string InvoiceNumber { get; set; } = "";
    public decimal VatRate { get; set; } = 19;
    public decimal DiscountRate { get; set; }
    public string Notes { get; set; } = "";
    public bool ExistingStockMode { get; set; }
    /// <summary>Reçus déjà importés rattachés au bon, avec leur prix unitaire.</summary>
    public List<(string Id, decimal UnitPrice)> ExistingReceipts { get; set; } = [];
    public List<PurchaseLineForm> Lines { get; set; } = [];
}

/// <summary>Réponse des actions : message, et pour le C11 son identifiant (impression).</summary>
public sealed record AcquisitionResult(string Message, string? Id = null, string? DocumentId = null, string? DocumentNumber = null);
