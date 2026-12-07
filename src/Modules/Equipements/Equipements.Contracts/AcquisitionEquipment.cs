namespace GEMI.Modules.Equipements.Contracts;

/// <summary>Composant ou accessoire d'un matériel saisi sur un bon de sortie (liste libre, l'O.M étant rarement détaillé).</summary>
public sealed class AcquiredComponentInput
{
    /// <summary>Identifiant d'un composant existant (modification du bon de sortie), vide pour un nouveau composant.</summary>
    public string? Id { get; set; }
    public string? ComponentType { get; set; }
    public string? CategoryId { get; set; }
    public string? Designation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string? InventoryNumber { get; set; }
    public int Quantity { get; set; } = 1;
    public string? Notes { get; set; }
}

/// <summary>Un matériel du bon de sortie (une ligne « equipment » de receive_equipment).</summary>
public sealed record AcquiredEquipmentInput(
    string? LineId, string CategoryId, string Designation, string Brand, string Model, string SerialNumber, string InventoryNumber,
    IReadOnlyList<AcquiredComponentInput> Components);

/// <summary>Entrée au registre du matériel d'un bon de sortie (receiveEquipment de app/api/acquisitions/route.js).</summary>
public sealed record AcquiredEquipmentBatch(
    IReadOnlyList<AcquiredEquipmentInput> Items, string VoucherDate, string? HolderUnitId, string? LocationId, string Notes);

/// <summary>Matériel créé, avec ce qu'il faut pour sa ligne du C11.</summary>
public sealed record AcquiredEquipmentResult(
    string Id, string? LineId, string InventoryNumber, string Designation, string CategoryCode, string? SerialNumber, string MaterialDetails);

/// <summary>Modification d'un matériel déjà entré par un bon de sortie (updateExitVoucher).</summary>
public sealed record AcquiredEquipmentEdit(
    string EquipmentId, string C11DocumentId, string InventoryNumber, string Designation, string Brand, string Model, string SerialNumber,
    IReadOnlyList<AcquiredComponentInput>? Components);

/// <summary>Résultat d'une modification : null si rien n'a changé.</summary>
public sealed record AcquiredEquipmentUpdate(
    bool EquipmentChanged, string InventoryNumber, string Designation, string? SerialNumber, string MaterialDetails);
