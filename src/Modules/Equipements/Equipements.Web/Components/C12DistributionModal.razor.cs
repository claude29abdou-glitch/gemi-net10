using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Equipements.Core.Features.Distribution;
using GEMI.Modules.Equipements.Core.Features.Registry;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;

namespace GEMI.Modules.Equipements.Web.Components;

/// <summary>Fenêtre « Bordereau de distribution interne (C12) » du registre (showC12Modal de app/equipment/page.jsx).</summary>
public partial class C12DistributionModal
{
    /// <summary>Consommable inscrit sur le bordereau (c12Consumables).</summary>
    private sealed class ConsumableLine
    {
        public string Id { get; init; } = "";
        public string? Code { get; init; }
        public string Designation { get; init; } = "";
        public decimal Quantity { get; set; }
        public decimal Max { get; init; }
        public string? Unit { get; init; }
    }

    /// <summary>Composant ouvert dans la fenêtre « Modifier ou remplacer » (c12EditingComponent).</summary>
    private sealed record EditingComponent(string EquipmentId, string ParentInventoryNumber, string ComponentId, C12ComponentCustomization Form);

    private sealed class C12Form
    {
        public string AccountingUnitId { get; set; } = "";
        public string TargetCustodianUnitId { get; set; } = "";
        public string TargetLocationId { get; set; } = "";
        public string PersonnelId { get; set; } = "";
        public string DocumentNumber { get; set; } = "";
        public string Notes { get; set; } = "";
    }

    [Parameter] public IReadOnlyList<UnitOption> Units { get; set; } = [];
    [Parameter] public IReadOnlyList<LocationOption> Locations { get; set; } = [];
    /// <summary>Matériel de la page affichée (repli quand le catalogue complet n'est pas encore chargé).</summary>
    [Parameter] public IReadOnlyList<EquipmentListItem> PageItems { get; set; } = [];
    /// <summary>Matériel choisi depuis une ligne ou une carte (openC12Modal(eq)).</summary>
    [Parameter] public EquipmentListItem? SingleEquipment { get; set; }
    /// <summary>Matériel coché dans le registre (openC12Modal() avec une sélection).</summary>
    [Parameter] public IReadOnlyList<string> SelectedIds { get; set; } = [];
    [Parameter] public bool Submitting { get; set; }
    [Parameter] public EventCallback OnClose { get; set; }
    [Parameter] public EventCallback<CreateC12Command> OnSubmit { get; set; }
    [Parameter] public EventCallback<string> OnError { get; set; }

    private IReadOnlyList<EquipmentListItem> catalogItems = [];
    private C12References references = new([], []);
    private readonly C12Form form = new();
    private readonly List<string> selectedEqIds = [];
    private readonly Dictionary<string, List<string>> compSelections = [];
    private readonly Dictionary<string, C12ComponentCustomization> customizations = [];
    private readonly List<ConsumableLine> consumableLines = [];
    private EditingComponent? editing;
    private string eqSearch = "";
    private string consSearch = "";
    private bool isEqSearchOpen;
    private bool isConsSearchOpen;
    private ElementReference eqSearchInput;
    private ElementReference consSearchInput;
    private bool focusEqSearch;
    private bool focusConsSearch;

    private bool isAr => L.IsAr;

    private IEnumerable<UnitOption> AccountingUnits => Units.Where(u => u.IsAccountingEntity);

    private string DefaultAccountingUnitId =>
        AccountingUnits.FirstOrDefault(u => !string.IsNullOrEmpty(u.ParentId))?.Id ?? AccountingUnits.FirstOrDefault()?.Id ?? "";

    protected override async Task OnInitializedAsync()
    {
        // openC12Modal : unités par défaut, matériel retenu et sélection initiale de tous les composants.
        var single = SingleEquipment;
        form.AccountingUnitId = single is not null && !string.IsNullOrEmpty(single.AccountingUnitId) ? single.AccountingUnitId : DefaultAccountingUnitId;
        form.TargetCustodianUnitId = single is not null && !string.IsNullOrEmpty(single.CustodianUnitId) ? single.CustodianUnitId : Units.FirstOrDefault()?.Id ?? "";
        form.TargetLocationId = single is not null && !string.IsNullOrEmpty(single.LocationId) ? single.LocationId : Locations.FirstOrDefault()?.Id ?? "";
        selectedEqIds.AddRange(single is not null ? [single.Id] : SelectedIds);
        foreach (var id in selectedEqIds)
        {
            var comps = Components(single is not null && single.Id == id ? single : FindEquipment(id));
            if (comps.Count > 0) compSelections[id] = comps.Select(x => x.Id).ToList();
        }
        focusEqSearch = true;

        try
        {
            var catalogTask = Dispatcher.QueryAsync(new GetEquipmentListQuery(new EquipmentFilter()));
            var referencesTask = Dispatcher.QueryAsync(new GetC12ReferencesQuery());
            catalogItems = (await catalogTask).Items;
            references = await referencesTask;
        }
        catch (Exception)
        {
            await OnError.InvokeAsync("تعذر تحميل العتاد الكامل");
        }
    }

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (focusEqSearch)
        {
            focusEqSearch = false;
            await eqSearchInput.FocusAsync();
        }
        if (focusConsSearch)
        {
            focusConsSearch = false;
            await consSearchInput.FocusAsync();
        }
    }

    private EquipmentListItem? FindEquipment(string id) =>
        catalogItems.FirstOrDefault(i => i.Id == id) ?? PageItems.FirstOrDefault(i => i.Id == id)
        ?? (SingleEquipment?.Id == id ? SingleEquipment : null);

    private static IReadOnlyList<EquipmentComponentDto> Components(EquipmentListItem? eq) => eq?.Components ?? [];

    private List<string> SelectedComponents(string eqId, IReadOnlyList<EquipmentComponentDto> comps) =>
        compSelections.TryGetValue(eqId, out var selection) ? selection : comps.Select(x => x.Id).ToList();

    private int AvailableInStockCount => catalogItems.Count(it => it.LogisticState == "InStock" && !selectedEqIds.Contains(it.Id));

    /// <summary>filteredAvailableEquipment : 10 premiers sans recherche, 30 résultats au plus sinon.</summary>
    private List<EquipmentListItem> FilteredAvailableEquipment()
    {
        var available = catalogItems.Where(it => it.LogisticState == "InStock" && !selectedEqIds.Contains(it.Id));
        var term = eqSearch.Trim().ToLowerInvariant();
        if (term.Length == 0) return available.Take(10).ToList();
        return available.Where(it =>
            Has(it.Designation, term)
            || Has(EquipmentView.First(it.CategoryName, it.CategoryCode), term)
            || Has(it.SerialNumber, term)
            || Has(it.InventoryNumber, term)
            || Has(it.Brand, term)
            || Has(it.Model, term)
            || Has(EquipmentView.SerialSummary(it), term)).Take(30).ToList();
    }

    /// <summary>filteredAvailableConsumables : 8 premiers sans recherche, 20 résultats au plus sinon.</summary>
    private List<ConsumableStockDto> FilteredAvailableConsumables()
    {
        var available = references.Consumables.Where(c => c.StockQuantity > 0 && consumableLines.All(x => x.Id != c.Id));
        var term = consSearch.Trim().ToLowerInvariant();
        if (term.Length == 0) return available.Take(8).ToList();
        return available.Where(c => Has(c.Designation, term) || Has(c.Code, term) || Has(c.CategoryCode, term)).Take(20).ToList();
    }

    private static bool Has(string? value, string term) => (value ?? "").ToLowerInvariant().Contains(term);

    private void OnEqSearchInput(ChangeEventArgs e)
    {
        eqSearch = e.Value?.ToString() ?? "";
        isEqSearchOpen = true;
    }

    private void OnEqSearchKeyDown(KeyboardEventArgs e)
    {
        if (e.Key == "Enter")
        {
            var first = FilteredAvailableEquipment().FirstOrDefault();
            if (first is not null) AddEquipment(first.Id);
        }
        else if (e.Key == "Escape")
        {
            isEqSearchOpen = false;
        }
    }

    private void ClearEqSearch()
    {
        eqSearch = "";
        focusEqSearch = true;
    }

    private void AddEquipment(string eqId)
    {
        if (string.IsNullOrEmpty(eqId)) return;
        if (!selectedEqIds.Contains(eqId))
        {
            selectedEqIds.Add(eqId);
            var comps = Components(FindEquipment(eqId));
            if (comps.Count > 0) compSelections[eqId] = comps.Select(x => x.Id).ToList();
        }
        eqSearch = "";
        isEqSearchOpen = false;
        focusEqSearch = true;
    }

    private void RemoveEquipment(string eqId)
    {
        selectedEqIds.Remove(eqId);
        foreach (var comp in Components(FindEquipment(eqId))) customizations.Remove(comp.Id);
        compSelections.Remove(eqId);
    }

    private void ToggleComponent(string eqId, string compId)
    {
        var current = SelectedComponents(eqId, Components(FindEquipment(eqId)));
        compSelections[eqId] = current.Contains(compId) ? current.Where(id => id != compId).ToList() : [.. current, compId];
    }

    private void SelectAllComponents(string eqId) => compSelections[eqId] = Components(FindEquipment(eqId)).Select(x => x.Id).ToList();

    private void ClearAllComponents(string eqId) => compSelections[eqId] = [];

    private void OpenComponentEditor(string eqId, EquipmentListItem? eq, EquipmentComponentDto comp, C12ComponentCustomization values) =>
        editing = new EditingComponent(eqId, eq?.InventoryNumber ?? eqId, comp.Id, values);

    private void SaveCustomization()
    {
        if (editing is null) return;
        customizations[editing.ComponentId] = editing.Form.Copy();
        editing = null;
    }

    private void ResetCustomization()
    {
        if (editing is null) return;
        customizations.Remove(editing.ComponentId);
        editing = null;
    }

    private void OnConsSearchInput(ChangeEventArgs e)
    {
        consSearch = e.Value?.ToString() ?? "";
        isConsSearchOpen = true;
    }

    private void ClearConsSearch()
    {
        consSearch = "";
        focusConsSearch = true;
    }

    /// <summary>addConsumableToC12 : quantité bornée entre 1 et le stock disponible.</summary>
    private void AddConsumable(ConsumableStockDto item, decimal quantity = 1)
    {
        var valid = Math.Min(Math.Max(1, quantity), item.StockQuantity);
        var existing = consumableLines.FirstOrDefault(x => x.Id == item.Id);
        if (existing is not null)
        {
            existing.Quantity = Math.Min(existing.Quantity + valid, existing.Max);
        }
        else
        {
            consumableLines.Add(new ConsumableLine
            {
                Id = item.Id, Code = item.Code, Designation = item.Designation, Quantity = valid, Max = item.StockQuantity, Unit = item.UnitOfMeasure,
            });
        }
        consSearch = "";
        isConsSearchOpen = false;
        focusConsSearch = true;
    }

    private static void SetQuantity(ConsumableLine line, ChangeEventArgs e)
    {
        var parsed = int.TryParse(e.Value?.ToString(), out var value) && value != 0 ? value : 1;
        line.Quantity = Math.Min(line.Max, Math.Max(1, parsed));
    }

    private IEnumerable<C12Person> Holders => references.Personnel.Where(p =>
        p.Status == "ACTIVE" && (string.IsNullOrEmpty(form.TargetCustodianUnitId) || p.OrganizationalUnitId == form.TargetCustodianUnitId));

    private string HolderLabel(C12Person p) => isAr
        ? $"{(string.IsNullOrEmpty(p.RankLabelAr) ? "" : $"{p.RankLabelAr} ")}{EquipmentView.First(p.FullNameAr) ?? $"{p.LastName} {p.FirstName}"}"
        : $"{(string.IsNullOrEmpty(p.RankLabelFr) ? "" : $"{p.RankLabelFr} ")}{p.LastName} {p.FirstName}";

    private string UnitLabel(UnitOption unit) => !isAr && !string.IsNullOrEmpty(unit.NameFr) ? unit.NameFr : unit.Name;

    private async Task SubmitAsync()
    {
        if (selectedEqIds.Count == 0 && consumableLines.Count == 0)
        {
            await OnError.InvokeAsync("يرجى تحديد عتاد أو مستهلكات للتوزيع");
            return;
        }
        await OnSubmit.InvokeAsync(new CreateC12Command(
            form.AccountingUnitId,
            form.TargetCustodianUnitId,
            form.TargetLocationId,
            form.PersonnelId,
            form.Notes,
            selectedEqIds.ToList(),
            consumableLines.Select(c => new C12ConsumableLine(c.Id, c.Quantity)).ToList(),
            compSelections.ToDictionary(x => x.Key, x => x.Value.ToList()),
            customizations.ToDictionary(x => x.Key, x => x.Value.Copy())));
    }
}
