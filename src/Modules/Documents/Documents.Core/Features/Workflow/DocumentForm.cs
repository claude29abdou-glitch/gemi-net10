namespace GEMI.Modules.Documents.Core.Features.Workflow;

/// <summary>Article attendu d'un C11 (c11_expected_lines).</summary>
public sealed class ExpectedLine
{
    public string Designation { get; set; } = "";
    public string Quantity { get; set; } = "1";
    public string SerialNumber { get; set; } = "";

    public ExpectedLine Copy() => (ExpectedLine)MemberwiseClone();
}

/// <summary>Données d'un composant modifiées ou remplacées dans la fenêtre C12 (equipment_components_customizations).</summary>
public sealed class ComponentCustomization
{
    public string Designation { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string Notes { get; set; } = "";

    public ComponentCustomization Copy() => (ComponentCustomization)MemberwiseClone();
}

/// <summary>Formulaire « Nouveau document » / modification (createForm de app/documents/page.jsx).</summary>
public sealed class DocumentForm
{
    public string Type { get; set; } = "C12";
    public string Number { get; set; } = "";
    public string IssuedAt { get; set; } = DateTime.Now.ToString("yyyy-MM-dd");
    public string Title { get; set; } = "";
    public string SourceUnitId { get; set; } = "";
    public string TargetUnitId { get; set; } = "";
    public string PositionId { get; set; } = "";
    public string PersonnelId { get; set; } = "";
    public string SourcePersonnelId { get; set; } = "";
    public string MovementKind { get; set; } = "distribution";
    public string MovementReason { get; set; } = "";
    public Dictionary<string, string> EquipmentReturnStates { get; set; } = [];
    public string CloneFromDocumentId { get; set; } = "";
    public string C11Operation { get; set; } = "receipt";
    public string C11SupplierName { get; set; } = "";
    public string C11RecipientName { get; set; } = "";
    public string C11SupportingDocument { get; set; } = "";
    public string C11RegistryNumber { get; set; } = "";
    public string C11DispatchReference { get; set; } = "";
    public string C11TransferReference { get; set; } = "";
    public string C11MovementOrderNumber { get; set; } = "";
    public string C11MovementOrderDate { get; set; } = "";
    public string C11PlanYear { get; set; } = "";
    public string C11DocumentDate { get; set; } = DateTime.Now.ToString("yyyy-MM-dd");
    public string C11ExitVoucherNumber { get; set; } = "";
    public string C11ExitVoucherDate { get; set; } = "";
    public bool C11IsOutOfPlan { get; set; }
    public List<ExpectedLine> C11ExpectedLines { get; set; } = [new()];
    public List<string> EquipmentIds { get; set; } = [];
    public Dictionary<string, List<string>> EquipmentComponentsSelection { get; set; } = [];
    public Dictionary<string, ComponentCustomization> EquipmentComponentsCustomizations { get; set; } = [];
    public Dictionary<string, decimal> ConsumableQuantities { get; set; } = [];
    public string Notes { get; set; } = "";

    /// <summary>Copie indépendante envoyée au serveur (le formulaire reste modifiable pendant l'envoi).</summary>
    public DocumentForm Copy()
    {
        var copy = (DocumentForm)MemberwiseClone();
        copy.EquipmentReturnStates = new(EquipmentReturnStates);
        copy.C11ExpectedLines = C11ExpectedLines.Select(l => l.Copy()).ToList();
        copy.EquipmentIds = EquipmentIds.Distinct().Where(id => !string.IsNullOrEmpty(id)).ToList();
        copy.EquipmentComponentsSelection = EquipmentComponentsSelection.ToDictionary(x => x.Key, x => x.Value.ToList());
        copy.EquipmentComponentsCustomizations = EquipmentComponentsCustomizations.ToDictionary(x => x.Key, x => x.Value.Copy());
        copy.ConsumableQuantities = new(ConsumableQuantities);
        return copy;
    }
}
