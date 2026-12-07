using GEMI.Modules.Equipements.Core.Features.Distribution;
using GEMI.Modules.Equipements.Core.Features.Entry;
using GEMI.Modules.Equipements.Core.Features.Print;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace GEMI.Modules.Equipements.Web.Components;

public partial class EquipmentPage
{
    private const int PageSize = 24;

    private const string FilterSelectClass =
        "min-w-[190px] flex-[1_1_190px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20";

    // Filtres initiaux de l'URL (?logisticState= / ?state=, ?technicalState=, ?categoryId= / ?category=, ?reformCandidates=1 / ?reform=1).
    [Parameter] public string? InitialLogisticState { get; set; }
    [Parameter] public string? InitialTechnicalState { get; set; }
    [Parameter] public string? InitialCategoryId { get; set; }
    [Parameter] public bool InitialReform { get; set; }
    /// <summary>?action=new_c11 ouvre directement la fenêtre d'entrée C11.</summary>
    [Parameter] public string? InitialAction { get; set; }

    private EquipmentReferences refs = new([], [], []);
    private IReadOnlyList<EquipmentListItem> items = [];
    private int totalItems;
    private bool loading = true;
    private string viewMode = "table";
    private string sortBy = "created_at";
    private string sortDirection = "desc";
    private int listPage = 1;

    private string search = "";
    private string selectedCategory = "";
    private string selectedState = "";
    private string selectedTechState = "";
    private string selectedUnit = "";
    private string selectedLocation = "";
    private bool reformOnly;

    private readonly List<string> selectedIds = [];
    private EquipmentListItem? detailEquipment;
    private EquipmentListItem? editEquipment;
    private EquipmentInfoForm editForm = new();
    private bool submitting;
    private bool showC11Modal;
    private bool showImportModal;
    private bool showBatchLabelsModal;
    private bool showFicheU1Modal;
    private IReadOnlyList<EquipmentListItem> labelItems = [];
    private OrganizationProfileDto? organization;
    private EquipmentListItem? clonedSource;
    private int c11Version;
    private bool showC12Modal;
    private EquipmentListItem? c12Single;
    private IReadOnlyList<string> c12SelectedIds = [];
    private int c12Version;

    private string feedbackType = "";
    private string feedbackMessage = "";
    private int feedbackVersion;
    private int requestId;
    private CancellationTokenSource? searchDelay;

    private bool canManageEquipment => CurrentUser.CanPerform(Operation.Equipment);
    private bool canRepair => CurrentUser.CanPerform(Operation.Repair);

    protected override async Task OnInitializedAsync()
    {
        selectedState = InitialLogisticState ?? "";
        selectedTechState = InitialTechnicalState ?? "";
        selectedCategory = InitialCategoryId ?? "";
        reformOnly = InitialReform;
        showC11Modal = InitialAction == "new_c11" && canManageEquipment;
        showC12Modal = InitialAction == "transfer_c12" && canManageEquipment;
        DataChanges.Changed += OnDataChanged;
        try
        {
            refs = await Dispatcher.QueryAsync(new GetEquipmentReferencesQuery());
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Échec du chargement des données des formulaires", "تعذر تحميل بيانات النماذج"));
        }
        await LoadDataAsync();
    }

    public void Dispose()
    {
        DataChanges.Changed -= OnDataChanged;
        searchDelay?.Cancel();
    }

    // Une modification faite ailleurs (autre utilisateur, autre onglet) rafraîchit la page affichée.
    private void OnDataChanged(string _) => InvokeAsync(async () =>
    {
        if (!submitting) await LoadDataAsync();
    });

    private EquipmentFilter Filter() => new(
        Search: search,
        CategoryId: selectedCategory,
        LogisticState: selectedState,
        TechnicalState: selectedTechState,
        UnitId: selectedUnit,
        Location: selectedLocation,
        ReformCandidates: reformOnly,
        SortBy: sortBy,
        SortDirection: sortDirection);

    private async Task LoadDataAsync()
    {
        var current = ++requestId;
        loading = true;
        StateHasChanged();
        try
        {
            var result = await Dispatcher.QueryAsync(new GetEquipmentListQuery(Filter(), listPage, PageSize));
            if (current != requestId) return;
            items = result.Items;
            totalItems = result.Total;
        }
        catch (Exception)
        {
            if (current == requestId) ShowToast("error", "تعذر تحميل بيانات العتاد");
        }
        finally
        {
            if (current == requestId)
            {
                loading = false;
                StateHasChanged();
            }
        }
    }

    /// <summary>Tout changement de filtre ou de tri revient à la page 1 et vide la sélection.</summary>
    private async Task SetFilter(Action change)
    {
        change();
        listPage = 1;
        selectedIds.Clear();
        await LoadDataAsync();
    }

    private async Task OnSearchInput(ChangeEventArgs e)
    {
        search = e.Value?.ToString() ?? "";
        searchDelay?.Cancel();
        var delay = searchDelay = new CancellationTokenSource();
        try
        {
            await Task.Delay(220, delay.Token);
        }
        catch (TaskCanceledException)
        {
            return;
        }
        await SetFilter(() => { });
    }

    private Task ToggleReform() => SetFilter(() =>
    {
        reformOnly = !reformOnly;
        selectedState = "";
    });

    private Task ToggleSort(string column) => SetFilter(() =>
    {
        if (sortBy == column)
        {
            sortDirection = sortDirection == "asc" ? "desc" : "asc";
        }
        else
        {
            sortBy = column;
            sortDirection = "asc";
        }
    });

    private async Task GoToPage(int page)
    {
        listPage = page;
        await LoadDataAsync();
    }

    private void ToggleSelected(string id, ChangeEventArgs e)
    {
        if (e.Value is true) { if (!selectedIds.Contains(id)) selectedIds.Add(id); }
        else selectedIds.Remove(id);
    }

    private void ToggleAll(ChangeEventArgs e)
    {
        if (e.Value is true)
        {
            foreach (var item in items.Where(i => !selectedIds.Contains(i.Id))) selectedIds.Add(item.Id);
        }
        else
        {
            selectedIds.RemoveAll(id => items.Any(i => i.Id == id));
        }
    }

    private void ShowToast(string type, string message)
    {
        feedbackType = type;
        feedbackMessage = message;
        var version = ++feedbackVersion;
        _ = Task.Delay(4000).ContinueWith(_ => InvokeAsync(() =>
        {
            if (version != feedbackVersion) return;
            feedbackMessage = "";
            StateHasChanged();
        }));
    }

    private void OpenEdit(EquipmentListItem eq)
    {
        editEquipment = eq;
        editForm = new EquipmentInfoForm
        {
            Designation = eq.Designation,
            Brand = eq.Brand ?? "",
            Model = eq.Model ?? "",
            SerialNumber = eq.SerialNumber ?? "",
            TechnicalState = eq.TechnicalState,
            Notes = eq.Notes ?? "",
            MetadataJson = eq.MetadataJson,
            Components = eq.Components.Select(ComponentForm.From).ToList(),
        };
    }

    private async Task SubmitEditAsync()
    {
        if (editEquipment is null) return;
        submitting = true;
        try
        {
            var message = await Dispatcher.SendAsync(new UpdateEquipmentInfoCommand(editEquipment.Id, editEquipment.UpdatedAt, editForm));
            ShowToast("success", message);
            editEquipment = null;
            await LoadDataAsync();
        }
        catch (BusinessRuleException ex)
        {
            ShowToast("error", ex.Message);
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Une erreur est survenue. Réessayez.", "حدث خطأ أثناء الحفظ"));
        }
        finally
        {
            submitting = false;
        }
    }

    private void OpenC11()
    {
        clonedSource = null;
        c11Version++;
        showC11Modal = true;
    }

    /// <summary>handleCloneEquipment(eq, keepLot = true) : nouvelle saisie C11 à partir des spécifications de l'élément.</summary>
    private void OpenClone(EquipmentListItem source)
    {
        clonedSource = source;
        c11Version++;
        showC11Modal = true;
    }

    /// <summary>openBatchLabels : les éléments cochés, sinon tout le registre filtré (sans pagination).</summary>
    private async Task OpenBatchLabelsAsync()
    {
        try
        {
            var filter = selectedIds.Count > 0 ? new EquipmentFilter() : Filter();
            var all = (await Dispatcher.QueryAsync(new GetEquipmentListQuery(filter))).Items;
            labelItems = selectedIds.Count > 0 ? all.Where(i => selectedIds.Contains(i.Id)).ToList() : all;
            organization ??= await Dispatcher.QueryAsync(new GetOrganizationProfileQuery());
            showBatchLabelsModal = true;
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Échec du chargement du matériel pour étiquetage", "تعذر تحميل العتاد للطباعة"));
        }
    }

    private async Task OnImportSuccess(string message)
    {
        ShowToast("success", message);
        await LoadDataAsync();
    }

    private void CloseC11()
    {
        showC11Modal = false;
        clonedSource = null;
    }

    private async Task SubmitC11Async(CreateC11BatchCommand command)
    {
        submitting = true;
        try
        {
            var result = await Dispatcher.SendAsync(command);
            ShowToast("success", result.Message);
            CloseC11();
            await LoadDataAsync();
        }
        catch (BusinessRuleException ex)
        {
            ShowToast("error", ex.Message);
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Une erreur est survenue. Réessayez.", "حدث خطأ أثناء الحفظ"));
        }
        finally
        {
            submitting = false;
        }
    }

    /// <summary>openC12Modal(singleEq) : le matériel d'une ligne ou d'une carte, sinon la sélection du registre.</summary>
    private void OpenC12(EquipmentListItem? single)
    {
        c12Single = single;
        c12SelectedIds = single is null ? selectedIds.ToList() : [];
        c12Version++;
        showC12Modal = true;
    }

    private void ShowError(string message) => ShowToast("error", message);

    private async Task SubmitC12Async(CreateC12Command command)
    {
        submitting = true;
        try
        {
            var message = await Dispatcher.SendAsync(command);
            ShowToast("success", message);
            showC12Modal = false;
            selectedIds.Clear();
            await LoadDataAsync();
        }
        catch (BusinessRuleException ex)
        {
            ShowToast("error", ex.Message);
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Une erreur est survenue. Réessayez.", "حدث خطأ أثناء الحفظ"));
        }
        finally
        {
            submitting = false;
        }
    }

    private string ExportUrl()
    {
        var f = Filter();
        var query = new List<string>();
        void Add(string key, string? value)
        {
            if (!string.IsNullOrEmpty(value)) query.Add($"{key}={Uri.EscapeDataString(value)}");
        }
        Add("search", f.Search);
        Add("categoryId", f.CategoryId);
        Add("logisticState", f.LogisticState);
        Add("technicalState", f.TechnicalState);
        Add("unitId", f.UnitId);
        Add("location", f.Location);
        if (f.ReformCandidates) Add("reformCandidates", "1");
        Add("sortBy", f.SortBy);
        Add("sortDirection", f.SortDirection);
        Add("lang", L.Language);
        return $"/equipment/export.xlsx?{string.Join('&', query)}";
    }

    private async Task ExportAsync() => await JS.InvokeVoidAsync("gemi.download", ExportUrl());

    private async Task PrintAsync() => await JS.InvokeVoidAsync("gemi.print");
}
