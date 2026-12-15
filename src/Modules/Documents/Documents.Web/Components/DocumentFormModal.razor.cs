using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Equipements.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;

namespace GEMI.Modules.Documents.Web.Components;

/// <summary>C12 en cours de modification (editingC12).</summary>
/// <param name="Replace">Vrai : l'enregistrement émet un nouveau C12 avec un nouveau numéro et archive l'ancien (remplacé).</param>
public sealed record EditingC12(string Id, string Number, IReadOnlyList<string> EquipmentIds, IReadOnlyDictionary<string, decimal> Consumables, bool Replace = false);

/// <summary>C11 / C7 en cours de modification (editingStandalone).</summary>
public sealed record EditingStandalone(string Id, string Type);

/// <summary>État d'ouverture de la fenêtre « Nouveau document » préparé par la page.</summary>
public sealed class DocumentFormSeed
{
    public DocumentForm Form { get; init; } = new();
    public EditingC12? EditingC12 { get; init; }
    public EditingStandalone? EditingStandalone { get; init; }
    /// <summary>C12 de distribution dont on prépare la réintégration (sourceDistributionDoc).</summary>
    public DocumentRow? SourceDistribution { get; init; }
    public string? CloneNumber { get; init; }
    public string Scope { get; init; } = "all";
    public string CategoryId { get; init; } = "";
    public string CategoryLabel { get; init; } = "";
}

public partial class DocumentFormModal
{
    /// <summary>Composant ouvert dans la fenêtre « Modifier ou remplacer » (editingDocComponent).</summary>
    private sealed record EditingComponent(string EquipmentId, string ParentInventoryNumber, string ComponentId, ComponentCustomization Form);

    [Parameter, EditorRequired] public DocumentFormSeed Seed { get; set; } = new();
    [Parameter, EditorRequired] public DocumentFormReferences References { get; set; } = new([], [], [], []);
    [Parameter] public EventCallback OnClose { get; set; }
    [Parameter] public EventCallback<DocumentActionResult> OnSaved { get; set; }
    [Parameter] public EventCallback<string> OnError { get; set; }
    /// <summary>Créer un nouveau C12 à partir d'un ancien (données reprises, nouveau numéro).</summary>
    [Parameter] public EventCallback<DocumentRow> OnUseC12 { get; set; }
    [Parameter] public EventCallback<DocumentRow> OnPreviewC12 { get; set; }
    [Parameter] public EventCallback<DocumentRow> OnEditC12 { get; set; }

    private IReadOnlyList<DocumentRow>? pastC12;
    private bool pastC12Loading;
    private int clonedDroppedEquipment;
    private string? reintegratedFromNumber;
    /// <summary>Modification d'un C12 : nouveau numéro (ancien C12 archivé) ou correction sous le même numéro.</summary>
    private bool newNumberMode;
    private string? reassignedFromNumber;

    private DocumentForm form = new();
    private EditingC12? editingC12;
    private EditingStandalone? editingStandalone;
    private DocumentRow? sourceDistribution;
    private string c12Scope = "all";
    private string c12CategoryId = "";
    private string c12CategoryLabel = "";
    private IReadOnlyList<ConsumableCatalogItem> reintegrableConsumables = [];
    private string? reintegrablePersonId;
    private readonly Dictionary<string, bool> expandedBasketLots = [];
    private EditingComponent? editingComponent;
    private string eqSearch = "";
    private string consSearch = "";
    private string activeTab = "equipment";
    private C12NumberPreview? numberCheck;
    private bool numberCheckPending;
    private bool numberTouched;
    private bool submitting;
    private CancellationTokenSource? numberDelay;

    private bool isAr => L.IsAr;
    private bool AutomaticNumber => editingC12 is null && editingStandalone is null && form.Type == "C11";
    private string AutomaticNumberYear => form.Type == "C11" && form.C11DocumentDate.Length >= 4 ? form.C11DocumentDate[..4] : DateTime.Now.Year.ToString();

    private IReadOnlyList<PickerUnit> pickerUnits = [];

    protected override async Task OnInitializedAsync()
    {
        form = Seed.Form;
        editingC12 = Seed.EditingC12;
        newNumberMode = editingC12?.Replace == true;
        editingStandalone = Seed.EditingStandalone;
        sourceDistribution = Seed.SourceDistribution;
        c12Scope = Seed.Scope;
        c12CategoryId = Seed.CategoryId;
        c12CategoryLabel = Seed.CategoryLabel;
        pickerUnits = References.Units
            .Select(u => new PickerUnit(u.Id, u.Code, u.Name, u.NameFr, u.NameAr, u.ParentId, u.IsActive, u.IsAccountingEntity)).ToList();
        if (c12Scope == "consumables") activeTab = "consumables";
        PruneClonedEquipment();
        await LoadReintegrableAsync();
        if (!UsesHolderConsumables) CapConsumables();
        await CheckNumberNowAsync();
    }

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        // La liste des anciens C12 (reprise, réaffectation) arrive après l'ouverture de la fenêtre.
        if (!firstRender || form.Type != "C12") return;
        await EnsurePastC12Async();
        StateHasChanged();
    }

    private async Task EnsurePastC12Async()
    {
        if (pastC12 is not null || pastC12Loading) return;
        pastC12Loading = true;
        try
        {
            var all = new List<DocumentRow>();
            for (var p = 1; p <= 40; p++)
            {
                var result = await Dispatcher.QueryAsync(new GetDocumentsQuery(new DocumentFilter(Type: "C12", Page: p, PageSize: 50)));
                all.AddRange(result.Documents);
                if (result.Documents.Count == 0 || all.Count >= result.Total) break;
            }
            pastC12 = all.Where(d => d.Status != "Cancelled").ToList();
        }
        catch (Exception)
        {
            pastC12 = [];
        }
        finally
        {
            pastC12Loading = false;
        }
    }

    /// <summary>
    /// Copie d'un ancien C12 (gain de temps) : tous ses articles sont repris, matériel avec ou sans S/N et consommables,
    /// puis restent modifiables. Le matériel indisponible pour le mouvement choisi est signalé dans le panier.
    /// </summary>
    private void PruneClonedEquipment()
    {
        if (form.CloneFromDocumentId.Length == 0 || sourceDistribution is not null || editingC12 is not null) return;
        clonedDroppedEquipment = 0;
    }

    private string C12KindLabel(DocumentRow doc) => doc.IsRestitution
        ? (isAr ? "استرجاع" : "Réintégration")
        : doc.IsReassignment ? (isAr ? "إعادة تخصيص" : "Réaffectation") : (isAr ? "توزيع" : "Distribution");

    private string C12PersonLabel(DocumentRow doc) => isAr
        ? DocumentView.First(doc.PersonnelFullNameAr, $"{doc.PersonnelLastName} {doc.PersonnelFirstName}".Trim()) ?? ""
        : $"{doc.PersonnelLastName} {doc.PersonnelFirstName}".Trim();

    private IReadOnlyList<ChoiceOption> PastC12Options() => (pastC12 ?? [])
        .Select(d => new ChoiceOption(d.Id,
            $"{d.DisplayNumber} · {C12KindLabel(d)} · {C12PersonLabel(d)}",
            d.IssuedAt.ToString("dd/MM/yyyy"),
            $"{d.DisplayNumber} {d.Title} {C12PersonLabel(d)} {d.PersonnelMatricule} {C12KindLabel(d)}"))
        .ToList();

    private async Task UsePastC12Async(string id)
    {
        var doc = pastC12?.FirstOrDefault(d => d.Id == id);
        if (doc is not null) await OnUseC12.InvokeAsync(doc);
    }

    /// <summary>Réaffectation : C12 qui concernent le détenteur actuel (le plus récent d'abord).</summary>
    private List<DocumentRow> SourcePersonC12() => form.SourcePersonnelId.Length == 0 ? [] : (pastC12 ?? [])
        .Where(d => d.PersonnelId == form.SourcePersonnelId || d.Snapshot.Node("source_personnel")["id"] == form.SourcePersonnelId)
        .OrderByDescending(d => d.IssuedAt).ToList();

    /// <summary>Nombre de matériels détenus actuellement par une personne.</summary>
    private int HeldCount(string personId) => References.Equipment.Count(e => e.CurrentAssignmentPersonnelId == personId);

    private string HolderLabel(FormPerson p)
    {
        var count = HeldCount(p.Id);
        return count == 0 ? PersonLabel(p) : $"{PersonLabel(p)} — {count} {(isAr ? "عتاد" : "matériel(s)")}";
    }

    public void Dispose() => numberDelay?.Cancel();

    // ------------------------------------------------------------------ numéro C12 (numberPreview)

    /// <summary>Le numéro C12 est vérifié 250 ms après chaque changement qui l'influence.</summary>
    private void ScheduleNumberCheck()
    {
        if (form.Type != "C12") return;
        numberDelay?.Cancel();
        var delay = numberDelay = new CancellationTokenSource();
        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(250, delay.Token);
            }
            catch (TaskCanceledException)
            {
                return;
            }
            await InvokeAsync(async () =>
            {
                if (!delay.IsCancellationRequested) await CheckNumberNowAsync();
            });
        });
    }

    private async Task CheckNumberNowAsync()
    {
        if (form.Type != "C12") return;
        numberCheckPending = true;
        var consumablesOnly = form.EquipmentIds.Count == 0 && form.ConsumableQuantities.Values.Any(v => v > 0);
        try
        {
            var sameNumber = editingC12 is not null && !newNumberMode;
            var candidate = (numberTouched || sameNumber) && form.Number.Trim().Length > 0 ? form.Number.Trim() : null;
            var result = await Dispatcher.QueryAsync(new PreviewC12NumberQuery(form.MovementKind, consumablesOnly, candidate, sameNumber ? editingC12!.Id : null));
            numberCheck = result;
            // Nouveau C12 ou C12 remplaçant : le prochain numéro libre est proposé tout de suite.
            if (!sameNumber && !numberTouched) form.Number = result.Suggested;
        }
        catch (BusinessRuleException ex)
        {
            numberCheck = new C12NumberPreview("", null, false, ex.Message);
        }
        catch (Exception)
        {
            numberCheck = new C12NumberPreview("", null, false, "Vérification indisponible");
        }
        finally
        {
            numberCheckPending = false;
            StateHasChanged();
        }
    }

    /// <summary>Bascule entre « nouveau numéro (ancien archivé) » et « corriger sous le même numéro ».</summary>
    private async Task SetNewNumberModeAsync(bool value)
    {
        if (editingC12 is null || newNumberMode == value) return;
        newNumberMode = value;
        numberTouched = false;
        form.Number = value ? "" : DocumentView.C12Number(editingC12.Number);
        await CheckNumberNowAsync();
    }

    /// <summary>
    /// Reprend tout un C12 du détenteur : son matériel (avec ou sans S/N) encore détenu par lui, les composants retenus
    /// et ses consommables dans la limite de la dotation restante. Le panier reste modifiable.
    /// </summary>
    private async Task TakeC12ContentAsync(DocumentRow doc, string holderId)
    {
        var held = References.Equipment
            .Where(e => e.CurrentAssignmentPersonnelId == holderId).Select(e => e.Id).ToHashSet();
        var ids = doc.Items.Select(i => i.EquipmentId).Where(id => !string.IsNullOrEmpty(id) && held.Contains(id!))
            .Distinct().Cast<string>().ToList();
        form.EquipmentIds = ids;
        form.EquipmentComponentsSelection = [];
        foreach (var item in doc.Items.Where(i => !string.IsNullOrEmpty(i.EquipmentId) && !string.IsNullOrEmpty(i.ComponentId) && ids.Contains(i.EquipmentId!)))
        {
            if (!form.EquipmentComponentsSelection.TryGetValue(item.EquipmentId!, out var list)) form.EquipmentComponentsSelection[item.EquipmentId!] = list = [];
            list.Add(item.ComponentId!);
        }
        form.EquipmentReturnStates = form.MovementKind == "restitution" ? ids.ToDictionary(id => id, _ => "Functional") : [];
        form.ConsumableQuantities = [];
        foreach (var item in doc.Items.Where(i => !string.IsNullOrEmpty(i.ConsumableId)))
        {
            form.ConsumableQuantities[item.ConsumableId!] = form.ConsumableQuantities.GetValueOrDefault(item.ConsumableId!)
                + (item.QuantityDelivered is > 0 ? item.QuantityDelivered.Value : 1);
        }
        await LoadReintegrableAsync();
        CapConsumables();
    }

    /// <summary>Réintégration : reprend tout le C12 de distribution de cette personne (nouveau C12, nouveau numéro).</summary>
    private async Task ReintegrateFromC12Async(DocumentRow doc)
    {
        await TakeC12ContentAsync(doc, form.PersonnelId);
        var number = DocumentView.C12Number(doc.DisplayNumber);
        form.Title = isAr ? $"سند استرجاع C12 (مرجع: C12 توزيع رقم {number})" : $"Bon C12 Réintégration (Réf: C12 Distr. N° {number})";
        form.MovementReason = isAr ? $"استرجاع العتاد المسلم بموجب سند C12 رقم {number}" : $"Réintégration du matériel distribué selon le C12 N° {number}";
        reintegratedFromNumber = number;
        activeTab = "equipment";
        ScheduleNumberCheck();
    }

    /// <summary>C12 de distribution ou de réaffectation remis à la personne choisie (le plus récent d'abord).</summary>
    private List<DocumentRow> PersonDistributionC12() => form.PersonnelId.Length == 0 ? [] : (pastC12 ?? [])
        .Where(d => d.PersonnelId == form.PersonnelId && !d.IsRestitution)
        .OrderByDescending(d => d.IssuedAt).ToList();

    /// <summary>Réaffectation : reprend tout un C12 du détenteur actuel (matériel avec ou sans S/N, consommables).</summary>
    private async Task ReassignFromC12Async(DocumentRow doc)
    {
        await TakeC12ContentAsync(doc, form.SourcePersonnelId);
        // Même structure : le nouveau bénéficiaire est choisi parmi le personnel de la structure du détenteur actuel.
        var holder = References.Personnel.FirstOrDefault(p => p.Id == form.SourcePersonnelId);
        if (!string.IsNullOrEmpty(holder?.OrganizationalUnitId)) form.TargetUnitId = holder.OrganizationalUnitId!;
        if (form.PersonnelId.Length > 0 && !EligiblePersonnel.Any(p => p.Id == form.PersonnelId)) form.PersonnelId = "";
        var number = DocumentView.C12Number(doc.DisplayNumber);
        form.Title = isAr ? $"إعادة تخصيص عتاد السند C12 رقم {number}" : $"Réaffectation du matériel du C12 N° {number}";
        if (form.MovementReason.Trim().Length == 0)
            form.MovementReason = isAr ? $"إعادة تخصيص العتاد المسلم بموجب السند C12 رقم {number}" : $"Réaffectation du matériel remis par le C12 N° {number}";
        reassignedFromNumber = number;
        activeTab = "equipment";
        ScheduleNumberCheck();
    }

    private void OnNumberInput(ChangeEventArgs e)
    {
        numberTouched = true;
        numberCheck = null;
        form.Number = e.Value?.ToString() ?? "";
        ScheduleNumberCheck();
    }

    // ------------------------------------------------------------------ champs principaux

    private void OnTypeChanged(ChangeEventArgs e)
    {
        form.Type = e.Value?.ToString() ?? "C12";
        // Le numéro proposé pour un type (ex. « C12 03/2026 ») ne doit pas rester sur un autre type (C7).
        form.Number = "";
        numberTouched = false;
        numberCheck = null;
        ScheduleNumberCheck();
    }

    private void OnTargetUnitChanged(string value)
    {
        form.TargetUnitId = value;
        form.PersonnelId = "";
        // Une réintégration ne liste que ce que détient la personne choisie : sa sélection dépend de cette personne.
        if (form.MovementKind == "restitution") ResetSelection();
        _ = LoadReintegrableAsync();
    }

    private async Task OnMovementKindChanged(ChangeEventArgs e)
    {
        form.MovementKind = e.Value?.ToString() ?? "distribution";
        form.PersonnelId = "";
        form.SourcePersonnelId = "";
        reintegrableConsumables = [];
        reintegrablePersonId = null;
        if (form.CloneFromDocumentId.Length > 0 && sourceDistribution is null && editingC12 is null)
        {
            KeepClonedBasketForMovement();
        }
        else
        {
            form.EquipmentIds = [];
            form.EquipmentReturnStates = [];
            form.ConsumableQuantities = [];
        }
        ScheduleNumberCheck();
        await LoadReintegrableAsync();
        if (!UsesHolderConsumables) CapConsumables();
    }

    private async Task OnSourcePersonChanged(ChangeEventArgs e)
    {
        form.SourcePersonnelId = e.Value?.ToString() ?? "";
        form.EquipmentIds = [];
        form.ConsumableQuantities = [];
        reassignedFromNumber = null;
        ScheduleNumberCheck();
        await LoadReintegrableAsync();
    }

    private async Task OnPersonChanged(ChangeEventArgs e)
    {
        var id = e.Value?.ToString() ?? "";
        var person = References.Personnel.FirstOrDefault(p => p.Id == id);
        form.PersonnelId = id;
        form.TargetUnitId = DocumentView.First(person?.OrganizationalUnitId, form.TargetUnitId) ?? "";
        form.PositionId = DocumentView.First(person?.PositionId, form.PositionId) ?? "";
        // Seule une réintégration dépend de la personne (elle liste ce qu'elle détient).
        if (form.MovementKind == "restitution") { ResetSelection(); reintegratedFromNumber = null; }
        await LoadReintegrableAsync();
        ScheduleNumberCheck();
    }

    private void ResetSelection()
    {
        form.EquipmentIds = [];
        form.EquipmentReturnStates = [];
        form.ConsumableQuantities = [];
    }

    private void OnOutOfPlanChanged(ChangeEventArgs e)
    {
        form.C11IsOutOfPlan = e.Value is true;
        if (form.C11IsOutOfPlan)
        {
            form.C11MovementOrderNumber = "";
            form.C11MovementOrderDate = "";
        }
    }

    private void OnC11OperationChanged(ChangeEventArgs e)
    {
        form.C11Operation = e.Value?.ToString() ?? "receipt";
        if (form.C11Operation == "reform") foreach (var line in form.C11ExpectedLines) line.Quantity = "1";
    }

    /// <summary>Personne dont la dotation est rendue (réintégration) ou transférée (réaffectation).</summary>
    private string HolderId => form.MovementKind switch
    {
        "restitution" => form.PersonnelId,
        "reassignment" => form.SourcePersonnelId,
        _ => "",
    };

    private bool UsesHolderConsumables => form.MovementKind is "restitution" or "reassignment";

    private async Task LoadReintegrableAsync()
    {
        var holder = HolderId;
        if (holder.Length == 0)
        {
            reintegrableConsumables = [];
            reintegrablePersonId = null;
            return;
        }
        if (reintegrablePersonId == holder) return;
        reintegrablePersonId = holder;
        try
        {
            reintegrableConsumables = await Dispatcher.QueryAsync(new GetPersonConsumablesQuery(holder));
        }
        catch (Exception)
        {
            reintegrableConsumables = [];
        }
        CapConsumables();
        StateHasChanged();
    }

    /// <summary>Quantités ramenées à ce qui est disponible (stock, ou dotation du détenteur) ; les articles à 0 sont retirés.</summary>
    private void CapConsumables()
    {
        if (editingC12 is not null || (UsesHolderConsumables && HolderId.Length == 0)) return;
        foreach (var (consumableId, quantity) in form.ConsumableQuantities.ToList())
        {
            var max = ConsumableMaxQuantity(ConsumableSource.FirstOrDefault(c => c.Id == consumableId));
            if (max <= 0) form.ConsumableQuantities.Remove(consumableId);
            else if (quantity > max) form.ConsumableQuantities[consumableId] = max;
        }
    }

    /// <summary>Matériel du panier qui ne peut pas faire ce mouvement (ex. déjà affecté, pour une distribution).</summary>
    private HashSet<string> UnavailableEquipmentIds()
    {
        var eligible = EligibleEquipment().Select(e => e.Id).ToHashSet();
        return form.EquipmentIds.Where(id => !eligible.Contains(id)).ToHashSet();
    }

    private string UnavailableReason(C12CandidateEquipment item)
    {
        var holder = References.Personnel.FirstOrDefault(p => p.Id == item.CurrentAssignmentPersonnelId);
        var holderName = holder is null ? null : PersonLabel(holder);
        return form.MovementKind switch
        {
            "distribution" when holderName is not null => isAr ? $"غير متاح للتوزيع: بحوزة {holderName}" : $"Indisponible pour une distribution : détenu par {holderName}",
            "distribution" => isAr ? "غير متاح في المخزن" : "Indisponible en magasin",
            _ when holderName is not null => isAr ? $"بحوزة {holderName}، وليس الحائز المختار" : $"Détenu par {holderName}, pas par la personne choisie",
            _ => isAr ? "غير مُسند لهذا الشخص" : "Non affecté à cette personne",
        };
    }

    /// <summary>Copie d'un ancien C12 : en changeant de mouvement, le panier est gardé et le détenteur repris du matériel.</summary>
    private void KeepClonedBasketForMovement()
    {
        var holders = form.EquipmentIds
            .Select(id => References.Equipment.FirstOrDefault(e => e.Id == id)?.CurrentAssignmentPersonnelId)
            .Where(id => !string.IsNullOrEmpty(id)).Distinct().ToList();
        var holder = holders.Count == 1 ? holders[0]! : "";
        if (form.MovementKind == "restitution") form.PersonnelId = holder;
        if (form.MovementKind == "reassignment") form.SourcePersonnelId = holder;
        var person = References.Personnel.FirstOrDefault(p => p.Id == holder);
        if (form.MovementKind != "distribution" && !string.IsNullOrEmpty(person?.OrganizationalUnitId)) form.TargetUnitId = person.OrganizationalUnitId!;
        if (form.MovementKind == "restitution")
            foreach (var id in form.EquipmentIds) form.EquipmentReturnStates.TryAdd(id, "Functional");
    }

    // ------------------------------------------------------------------ listes filtrées

    private IEnumerable<FormPerson> ActivePersonnel => References.Personnel.Where(p => p.Status == "ACTIVE");

    private IEnumerable<FormPerson> EligiblePersonnel => ActivePersonnel.Where(p =>
        (string.IsNullOrEmpty(form.PositionId) || p.PositionId == form.PositionId)
        && (string.IsNullOrEmpty(form.TargetUnitId) || p.OrganizationalUnitId == form.TargetUnitId));

    private string PersonLabel(FormPerson p) => isAr
        ? DocumentView.First(p.FullNameAr) ?? $"{p.LastName} {p.FirstName}"
        : $"{p.LastName} {p.FirstName}";

    private List<C12CandidateEquipment> EligibleEquipment() => References.Equipment.Where(item =>
    {
        if (c12Scope == "consumables") return false;
        if (c12CategoryId.Length > 0 && item.CategoryId != c12CategoryId) return false;
        if (form.SourceUnitId.Length > 0 && item.AccountingUnitId != form.SourceUnitId) return false;
        // Les articles du C12 modifié sont détenus par ce C12 lui-même.
        if (editingC12?.EquipmentIds.Contains(item.Id) == true) return true;
        return form.MovementKind switch
        {
            "restitution" => form.PersonnelId.Length > 0 && item.CurrentAssignmentPersonnelId == form.PersonnelId,
            "reassignment" => form.SourcePersonnelId.Length > 0 && item.CurrentAssignmentPersonnelId == form.SourcePersonnelId,
            _ => string.IsNullOrEmpty(item.CurrentAssignmentPersonnelId) && item.LogisticState == "InStock",
        };
    }).ToList();

    /// <summary>Unités comptables qui ont du matériel pour ce mouvement alors que l'unité choisie n'en a pas.</summary>
    private List<(string Id, string Label, int Count)> OtherUnitsWithStock()
    {
        if (form.SourceUnitId.Length == 0) return [];
        var holder = form.MovementKind switch
        {
            "restitution" => form.PersonnelId,
            "reassignment" => form.SourcePersonnelId,
            _ => null,
        };
        if (holder == "") return [];
        return References.Equipment
            .Where(e => (holder is null
                    ? e.LogisticState == "InStock" && string.IsNullOrEmpty(e.CurrentAssignmentPersonnelId)
                    : e.CurrentAssignmentPersonnelId == holder)
                && !string.IsNullOrEmpty(e.AccountingUnitId) && e.AccountingUnitId != form.SourceUnitId
                && (c12CategoryId.Length == 0 || e.CategoryId == c12CategoryId))
            .GroupBy(e => e.AccountingUnitId!)
            .Select(g => (Id: g.Key, Unit: pickerUnits.FirstOrDefault(u => u.Id == g.Key), Count: g.Count()))
            .Where(x => x.Unit is { IsAccountingEntity: true } && !string.IsNullOrEmpty(x.Unit.ParentId))
            .OrderByDescending(x => x.Count)
            .Select(x => (x.Id, x.Unit!.Label(isAr), x.Count)).ToList();
    }

    private List<C12CandidateEquipment> UnselectedEligibleEquipment() =>
        EligibleEquipment().Where(item => !form.EquipmentIds.Contains(item.Id)).ToList();

    private List<C12CandidateEquipment> FilteredEligibleEquipment()
    {
        var unselected = UnselectedEligibleEquipment();
        var term = eqSearch.Trim().ToLowerInvariant();
        if (term.Length == 0) return unselected;
        var terms = new[] { term }.Concat(DocumentView.EquipmentSearchAliases.GetValueOrDefault(term) ?? []).Select(t => t.ToLowerInvariant()).ToList();
        return unselected.Where(item =>
        {
            var text = DocumentView.Join(" ", item.Designation, item.InventoryNumber, item.SerialNumber, item.CategoryName, item.CategoryCode,
                item.Brand, item.Model).ToLowerInvariant();
            return terms.Any(text.Contains);
        }).ToList();
    }

    /// <summary>Quantité inscriptible : le stock, plus ce que le C12 modifié avait déjà pris (ou la dotation restante pour une réintégration).</summary>
    private decimal ConsumableMaxQuantity(ConsumableCatalogItem? item) => item is null ? 0
        : (UsesHolderConsumables ? item.OutstandingQuantity : item.StockQuantity) + (editingC12?.Consumables.GetValueOrDefault(item.Id) ?? 0);

    private IReadOnlyList<ConsumableCatalogItem> ConsumableSource =>
        UsesHolderConsumables ? reintegrableConsumables : References.Consumables;

    private List<ConsumableCatalogItem> FilteredEligibleConsumables()
    {
        var term = consSearch.Trim().ToLowerInvariant();
        return ConsumableSource.Where(item =>
        {
            if (c12Scope == "equipment") return false;
            if (c12CategoryId.Length > 0 && item.CategoryId != c12CategoryId) return false;
            if (UsesHolderConsumables) { if (item.OutstandingQuantity <= 0) return false; }
            else if (ConsumableMaxQuantity(item) <= 0) return false;
            if (term.Length == 0) return true;
            return (item.Designation ?? "").ToLowerInvariant().Contains(term)
                || (item.Code ?? "").ToLowerInvariant().Contains(term)
                || (DocumentView.First(item.CategoryNameAr, item.CategoryNameFr) ?? "").ToLowerInvariant().Contains(term);
        }).ToList();
    }

    private List<C12CandidateEquipment> SelectedEquipmentItems() =>
        form.EquipmentIds.Select(id => References.Equipment.FirstOrDefault(e => e.Id == id)).OfType<C12CandidateEquipment>().ToList();

    private List<(ConsumableCatalogItem Item, decimal Quantity)> SelectedConsumableItems() =>
        form.ConsumableQuantities
            .Select(x => (Item: ConsumableSource.FirstOrDefault(c => c.Id == x.Key), Quantity: x.Value))
            .Where(x => x.Item is not null && x.Quantity > 0)
            .Select(x => (x.Item!, x.Quantity)).ToList();

    private List<string> SelectedComponents(C12CandidateEquipment item) =>
        form.EquipmentComponentsSelection.TryGetValue(item.Id, out var selection) ? selection : item.Components.Select(c => c.Id).ToList();

    // ------------------------------------------------------------------ panier

    private void AddEquipment(string equipmentId)
    {
        if (form.EquipmentIds.Contains(equipmentId)) return;
        if (form.MovementKind == "restitution") form.EquipmentReturnStates[equipmentId] = "Functional";
        var target = References.Equipment.FirstOrDefault(e => e.Id == equipmentId);
        if (target is { Components.Count: > 0 }) form.EquipmentComponentsSelection[equipmentId] = target.Components.Select(c => c.Id).ToList();
        form.EquipmentIds = [.. form.EquipmentIds, equipmentId];
        ScheduleNumberCheck();
    }

    private void RemoveEquipment(string equipmentId)
    {
        var target = References.Equipment.FirstOrDefault(e => e.Id == equipmentId);
        foreach (var component in target?.Components ?? []) form.EquipmentComponentsCustomizations.Remove(component.Id);
        form.EquipmentReturnStates.Remove(equipmentId);
        form.EquipmentComponentsSelection.Remove(equipmentId);
        form.EquipmentIds = form.EquipmentIds.Where(id => id != equipmentId).ToList();
        ScheduleNumberCheck();
    }

    private void ClearAllSelected()
    {
        form.EquipmentIds = [];
        form.EquipmentComponentsSelection = [];
        form.EquipmentComponentsCustomizations = [];
        form.EquipmentReturnStates = [];
        form.ConsumableQuantities = [];
        ScheduleNumberCheck();
    }

    private void ToggleComponent(C12CandidateEquipment item, string componentId)
    {
        var current = SelectedComponents(item);
        form.EquipmentComponentsSelection[item.Id] = current.Contains(componentId)
            ? current.Where(id => id != componentId).ToList()
            : [.. current, componentId];
    }

    private void SelectAllComponents(C12CandidateEquipment item) =>
        form.EquipmentComponentsSelection[item.Id] = item.Components.Select(c => c.Id).ToList();

    private void ClearAllComponents(C12CandidateEquipment item) => form.EquipmentComponentsSelection[item.Id] = [];

    private void ToggleLot(string id) => expandedBasketLots[id] = !expandedBasketLots.GetValueOrDefault(id);

    private void OpenComponentEditor(C12CandidateEquipment item, string componentId, ComponentCustomization values) =>
        editingComponent = new EditingComponent(item.Id, item.InventoryNumber, componentId, values);

    private void SaveCustomization()
    {
        if (editingComponent is null) return;
        form.EquipmentComponentsCustomizations[editingComponent.ComponentId] = editingComponent.Form.Copy();
        editingComponent = null;
    }

    private void ResetCustomization()
    {
        if (editingComponent is null) return;
        form.EquipmentComponentsCustomizations.Remove(editingComponent.ComponentId);
        editingComponent = null;
    }

    private void AddConsumable(string consumableId)
    {
        var current = form.ConsumableQuantities.GetValueOrDefault(consumableId);
        var target = ConsumableSource.FirstOrDefault(c => c.Id == consumableId);
        var max = target is null ? 9999 : ConsumableMaxQuantity(target);
        form.ConsumableQuantities[consumableId] = Math.Min(max, current + 1);
        ScheduleNumberCheck();
    }

    private void RemoveConsumable(string consumableId)
    {
        form.ConsumableQuantities.Remove(consumableId);
        ScheduleNumberCheck();
    }

    private void SetConsumableQuantity(string consumableId, object? value)
    {
        var quantity = decimal.TryParse(Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture),
            System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var parsed)
            ? Math.Max(0, Math.Floor(parsed))
            : 0;
        if (quantity > 0) form.ConsumableQuantities[consumableId] = quantity;
        else form.ConsumableQuantities.Remove(consumableId);
        ScheduleNumberCheck();
    }

    private void OnEqSearchKeyDown(KeyboardEventArgs e)
    {
        // Le C12 n'est jamais envoyé depuis la recherche (les lecteurs de codes-barres envoient Entrée).
        if (e.Key != "Enter") return;
        var term = eqSearch.Trim().ToLowerInvariant();
        if (term.Length == 0) return;
        var filtered = FilteredEligibleEquipment();
        var exact = filtered.FirstOrDefault(item => new[] { item.SerialNumber, item.InventoryNumber }
            .Any(v => (v ?? "").Trim().ToLowerInvariant() == term));
        var target = exact ?? (filtered.Count == 1 ? filtered[0] : null);
        if (target is not null)
        {
            AddEquipment(target.Id);
            eqSearch = "";
        }
    }

    private void OnConsSearchKeyDown(KeyboardEventArgs e)
    {
        if (e.Key != "Enter") return;
        var term = consSearch.Trim().ToLowerInvariant();
        if (term.Length == 0) return;
        var filtered = FilteredEligibleConsumables();
        var exact = filtered.FirstOrDefault(item => (item.Code ?? "").Trim().ToLowerInvariant() == term);
        var target = exact ?? (filtered.Count == 1 ? filtered[0] : null);
        if (target is not null)
        {
            AddConsumable(target.Id);
            consSearch = "";
        }
    }

    private void ShowAllCategories()
    {
        c12Scope = "all";
        c12CategoryId = "";
        c12CategoryLabel = "";
    }

    // ------------------------------------------------------------------ articles attendus d'un C11

    private void AddExpectedLine() => form.C11ExpectedLines.Add(new ExpectedLine());

    private void RemoveExpectedLine(ExpectedLine line) => form.C11ExpectedLines.Remove(line);

    // ------------------------------------------------------------------ envoi

    private bool SubmitDisabled => submitting || (form.Type == "C12" && numberCheck is { Available: false });

    private async Task SubmitAsync()
    {
        if (SubmitDisabled) return;
        if (form.Type == "C12" && UnavailableEquipmentIds().Count > 0)
        {
            await OnError.InvokeAsync(isAr
                ? "بعض العتاد في السند غير متاح لهذه الحركة (مُعلَّم بالأحمر): احذفه أو غيّر نوع الحركة."
                : "Du matériel du panier n’est pas disponible pour ce mouvement (signalé en rouge) : retirez-le ou changez de mouvement.");
            return;
        }
        submitting = true;
        try
        {
            var payload = form.Copy();
            DocumentActionResult result = editingC12 is not null
                ? newNumberMode
                    ? await Dispatcher.SendAsync(new ReplaceC12Command(editingC12.Id, payload))
                    : await Dispatcher.SendAsync(new EditC12ItemsCommand(editingC12.Id, payload))
                : editingStandalone is not null
                    ? await Dispatcher.SendAsync(new EditStandaloneDocumentCommand(editingStandalone.Id, payload))
                    : await Dispatcher.SendAsync(new CreateDocumentCommand(payload));
            await OnSaved.InvokeAsync(result);
        }
        catch (BusinessRuleException ex)
        {
            await OnError.InvokeAsync(ex.Message);
        }
        catch (Exception)
        {
            await OnError.InvokeAsync("حدث خطأ أثناء إنشاء السند");
        }
        finally
        {
            submitting = false;
        }
    }

    // ------------------------------------------------------------------ affichage

    private string EquipmentPlace(C12CandidateEquipment item)
    {
        var unit = !isAr && DocumentView.First(item.CustodianUnitNameFr, item.AccountingUnitNameFr) is { } fr
            ? fr
            : DocumentView.First(item.CustodianUnitName, item.AccountingUnitName) ?? "";
        var location = isAr
            ? DocumentView.First(item.LocationName) ?? "المخزن الرئيسي"
            : item.LocationName == "المخزن 2" ? "Magasin 2" : item.LocationName == "موزع" ? "Déployé" : "Magasin Principal";
        return $"{unit} · {location}";
    }

    private string CategoryLabel(C12CandidateEquipment item) =>
        isAr ? DocumentView.First(item.CategoryNameAr, item.CategoryName) ?? "" : DocumentView.First(item.CategoryNameFr, item.CategoryName) ?? "";

    private string LotTooltip(C12CandidateEquipment item)
    {
        var summary = string.Join(isAr ? "، " : ", ", item.DetachedDesignations);
        return isAr
            ? $"حزمة منقوصة: تم اقتطاع {item.DetachedDesignations.Count} مكوّن ({summary}). المتبقي: {item.LotActiveCount} من أصل {item.LotTotalCount}."
            : $"Lot incomplet : {item.DetachedDesignations.Count} composant(s) détaché(s) ({summary}). Reste : {item.LotActiveCount}/{item.LotTotalCount}.";
    }

    private string DetachedSummary(C12CandidateEquipment item) => string.Join(isAr ? "، " : ", ", item.DetachedDesignations);

    private string UnitOfMeasure(ConsumableCatalogItem item) => isAr ? DocumentView.First(item.UnitOfMeasure) ?? "وحدة" : DocumentView.UnitFr(item.UnitOfMeasure);
}
