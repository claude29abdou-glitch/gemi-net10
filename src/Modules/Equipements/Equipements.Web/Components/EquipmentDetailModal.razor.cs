using GEMI.Modules.Equipements.Core.Features.Components;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;

namespace GEMI.Modules.Equipements.Web.Components;

/// <summary>Opérations sur les composants de la fiche C1 (actions, modification, ajout depuis le magasin).</summary>
public partial class EquipmentDetailModal
{
    private sealed record Feedback(string Type, string Text);

    [Inject] private ConfirmService Confirm { get; set; } = default!;

    /// <summary>Gestionnaire du matériel : boutons d'opération sur les composants.</summary>
    [Parameter] public bool CanManage { get; set; }
    /// <summary>onUpdated : le registre se recharge après une opération.</summary>
    [Parameter] public EventCallback OnUpdated { get; set; }

    private IReadOnlyList<EquipmentListItem> otherEquipment = [];
    private string? operationError;

    // Fenêtre « Détacher ou transférer » (convert / transfer / detach).
    private EquipmentComponentDto? actionComponent;
    private string actionType = "convert";
    private string actionCategoryId = "";
    private string targetEqId = "";
    private string customInvNumber = "";
    private string actionReason = "";
    private bool actionSubmitting;
    private Feedback? actionFeedback;

    // Fenêtre « Modifier / Remplacer composant ».
    private EquipmentComponentDto? editingComponent;
    private ComponentEditForm editCompForm = new();
    private bool editCompSubmitting;
    private Feedback? editCompFeedback;

    // Fenêtre « Ajouter un composant » avec recherche dans le stock magasin.
    private bool showAddComponentModal;
    private AddComponentForm addCompForm = new();
    private bool addCompSubmitting;
    private Feedback? addCompFeedback;
    private IReadOnlyList<WarehouseStockItem> stockItems = [];
    private bool stockLoading;
    private string stockSearchQuery = "";
    private bool isStockSearchOpen;
    private WarehouseStockItem? selectedStockSource;

    private List<EquipmentComponentDto> ActiveComponents()
    {
        var all = current.AllComponents.Count > 0 ? current.AllComponents : current.Components;
        return all.Where(c => c.IsInLot).ToList();
    }

    private string DefaultCategoryId(string? componentType) =>
        EquipmentCatalog.DefaultCategoryForComponentType(componentType, Categories)?.Id ?? "";

    private string LotInventory(int order) => $"{current.InventoryNumber}/{order.ToString().PadLeft(2, '0')}";

    private async Task LoadOtherEquipmentAsync(string id)
    {
        try
        {
            var all = await Dispatcher.QueryAsync(new GetEquipmentListQuery(new EquipmentFilter()));
            if (loadedId == id) otherEquipment = all.Items.Where(i => i.Id != id).ToList();
        }
        catch (Exception)
        {
            // Liste des lots cibles indisponible : le transfert reste impossible, comme côté React.
        }
    }

    /// <summary>Après une opération : rechargement de la fiche et du registre.</summary>
    private async Task RefreshAfterOperationAsync()
    {
        await LoadAsync(current.Id);
        await OnUpdated.InvokeAsync();
    }

    private async Task<(bool Ok, string Message)> SendAsync(ICommand<string> command)
    {
        try
        {
            return (true, await Dispatcher.SendAsync(command));
        }
        catch (BusinessRuleException ex)
        {
            return (false, ex.Message);
        }
        catch (Exception)
        {
            return (false, "فشلت العملية");
        }
    }

    // ---------- Détacher / transférer / convertir ----------

    private void OpenActionModal(EquipmentComponentDto component)
    {
        actionComponent = component;
        actionType = "convert";
        actionCategoryId = EquipmentView.First(component.CategoryId) ?? DefaultCategoryId(component.ComponentType);
        customInvNumber = $"{current.InventoryNumber}-{(component.ComponentType == "MONITOR" ? "ECR" : "CMP")}-{RandomSuffix(3)}";
        targetEqId = otherEquipment.FirstOrDefault()?.Id ?? "";
        actionReason = "";
        actionFeedback = null;
    }

    private static string RandomSuffix(int length)
    {
        const string alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        return string.Concat(Enumerable.Range(0, length).Select(_ => alphabet[Random.Shared.Next(alphabet.Length)]));
    }

    private async Task SubmitComponentActionAsync()
    {
        if (actionComponent is null) return;
        actionSubmitting = true;
        actionFeedback = null;
        try
        {
            var component = actionComponent;
            var equipmentId = EquipmentView.First(current.Id) ?? "";
            ICommand<string> command;
            if (actionType == "detach")
            {
                command = new DetachComponentCommand(equipmentId, component.Id, EquipmentView.First(actionReason) ?? "اقتطاع مكوّن وإبقاؤه بالمخزن");
            }
            else if (actionType == "transfer")
            {
                if (targetEqId.Length == 0)
                {
                    actionFeedback = new Feedback("error", "يرجى تحديد العتاد المستهدف لنقل المكوّن");
                    return;
                }
                command = new TransferComponentCommand(equipmentId, targetEqId, component.Id, actionReason);
            }
            else
            {
                command = new ConvertComponentCommand(equipmentId, component.Id,
                    EquipmentView.First(actionCategoryId, component.CategoryId), customInvNumber.Trim(), null,
                    $"{component.Designation} ({current.Designation})");
            }

            var (ok, message) = await SendAsync(command);
            actionFeedback = new Feedback(ok ? "success" : "error", message);
            if (!ok) return;
            StateHasChanged();
            await Task.Delay(1000);
            actionComponent = null;
            await RefreshAfterOperationAsync();
        }
        finally
        {
            actionSubmitting = false;
        }
    }

    // ---------- Réintégration ----------

    private async Task ReintegrateAsync(EquipmentComponentDto component)
    {
        var confirmed = await Confirm.AskAsync(new ConfirmRequest(
            Message: L.IsAr
                ? $"هل أنت متأكد من إعادة لم الشمل وضم المكوّن «{component.Designation}» إلى هذه الحزمة الأصلية؟"
                : $"Voulez-vous vraiment réintégrer le composant «{component.Designation}» dans ce lot d'origine ?",
            Tone: "info"));
        if (!confirmed) return;
        actionSubmitting = true;
        operationError = null;
        try
        {
            var (ok, message) = await SendAsync(new ReintegrateComponentCommand(component.Id, null, null));
            if (!ok)
            {
                operationError = EquipmentView.First(message) ?? "حدث خطأ أثناء إعادة الضم";
                return;
            }
            await RefreshAfterOperationAsync();
        }
        finally
        {
            actionSubmitting = false;
        }
    }

    private async Task ReintegrateStandaloneAsync()
    {
        var confirmed = await Confirm.AskAsync(new ConfirmRequest(
            Message: L.IsAr
                ? $"هل أنت متأكد من إعادة ضم هذا العتاد المستقل كعنصر داخل الحزمة الأصلية ({current.ParentLotNumber})؟ سيتم أرشفة هذا الرقم المنفصل وإرجاع المكوّن للحزمة بالمخزن."
                : $"Voulez-vous vraiment réintégrer cet équipement autonome dans son lot d'origine ({current.ParentLotNumber}) ?",
            Tone: "info"));
        if (!confirmed) return;
        actionSubmitting = true;
        operationError = null;
        try
        {
            var (ok, message) = await SendAsync(new ReintegrateComponentCommand(null, current.Id, null));
            if (!ok)
            {
                operationError = EquipmentView.First(message) ?? "حدث خطأ أثناء إعادة الضم";
                return;
            }
            await OnUpdated.InvokeAsync();
            await OnClose.InvokeAsync();
        }
        finally
        {
            actionSubmitting = false;
        }
    }

    // ---------- Suppression ----------

    private async Task DeleteComponentAsync(EquipmentComponentDto component)
    {
        if (!await Confirm.AskAsync(new ConfirmRequest(Message: $"هل أنت متأكد من حذف المكوّن «{component.Designation}» من هذه الحزمة؟"))) return;
        operationError = null;
        var (ok, message) = await SendAsync(new DeleteComponentCommand(current.Id, component.Id));
        if (!ok)
        {
            operationError = message;
            return;
        }
        await RefreshAfterOperationAsync();
    }

    // ---------- Modification ----------

    private void OpenEditComponentModal(EquipmentComponentDto component)
    {
        editingComponent = component;
        editCompForm = new ComponentEditForm
        {
            CategoryId = EquipmentView.First(component.CategoryId) ?? DefaultCategoryId(component.ComponentType),
            Designation = component.Designation ?? "",
            Brand = component.Brand ?? "",
            Model = component.Model ?? "",
            SerialNumber = component.SerialNumber ?? "",
            InventoryNumber = EquipmentView.First(component.InventoryNumber) ?? LotInventory(component.SortOrder is > 0 ? component.SortOrder.Value : 1),
            Notes = component.Notes ?? "",
        };
        editCompFeedback = null;
    }

    private async Task SubmitEditComponentAsync()
    {
        if (editingComponent is null) return;
        editCompSubmitting = true;
        editCompFeedback = null;
        try
        {
            var (ok, message) = await SendAsync(new UpdateComponentCommand(current.Id, editingComponent.Id, editCompForm));
            editCompFeedback = new Feedback(ok ? "success" : "error", ok ? message : EquipmentView.First(message) ?? "فشل تعديل المكوّن");
            if (!ok) return;
            StateHasChanged();
            await Task.Delay(700);
            editingComponent = null;
            await RefreshAfterOperationAsync();
        }
        finally
        {
            editCompSubmitting = false;
        }
    }

    // ---------- Ajout (avec stock magasin) ----------

    private async Task OpenAddComponentModalAsync()
    {
        addCompForm = new AddComponentForm
        {
            ComponentType = "OTHER",
            CategoryId = DefaultCategoryId("OTHER"),
            Brand = current.Brand ?? "",
            InventoryNumber = LotInventory(ActiveComponents().Count + 1),
        };
        stockSearchQuery = "";
        isStockSearchOpen = false;
        selectedStockSource = null;
        addCompFeedback = null;
        showAddComponentModal = true;

        stockLoading = true;
        StateHasChanged();
        try
        {
            stockItems = await Dispatcher.QueryAsync(new GetWarehouseStockQuery());
        }
        catch (Exception)
        {
            // Stock indisponible : l'ajout manuel reste possible.
        }
        finally
        {
            stockLoading = false;
        }
    }

    /// <summary>filteredStockItems : uniquement avec un terme de recherche, hors matériel affiché.</summary>
    private List<WarehouseStockItem> FilteredStockItems()
    {
        var q = stockSearchQuery.Trim().ToLowerInvariant();
        if (q.Length == 0) return [];
        static bool Has(string? value, string term) => (value ?? "").ToLowerInvariant().Contains(term);
        return stockItems.Where(item => item.Id != current.Id
            && (Has(item.SerialNumber, q) || Has(item.Brand, q) || Has(item.Designation, q) || Has(item.Model, q) || Has(item.InventoryNumber, q))).ToList();
    }

    private void OnStockSearchInput(ChangeEventArgs e)
    {
        stockSearchQuery = e.Value?.ToString() ?? "";
        isStockSearchOpen = true;
    }

    private void SelectStockItem(WarehouseStockItem item)
    {
        selectedStockSource = item;
        isStockSearchOpen = false;
        var type = EquipmentView.First(item.ComponentType) ?? "OTHER";
        if (EquipmentCatalog.ComponentTypes.All(t => t.Value != type)) type = "OTHER";
        var detached = item.SourceType == "detached_component";
        addCompForm = new AddComponentForm
        {
            ComponentType = type,
            CategoryId = EquipmentView.First(item.CategoryId) ?? DefaultCategoryId(type),
            Designation = item.Designation,
            Brand = item.Brand,
            Model = item.Model,
            SerialNumber = item.SerialNumber,
            InventoryNumber = detached && item.InventoryNumber.Length > 0 ? item.InventoryNumber : LotInventory(ActiveComponents().Count + 1),
            Notes = EquipmentView.First(item.Notes)
                ?? (detached ? $"مكوّن معزول سابقاً من {EquipmentView.First(item.ParentLotNumber) ?? "المخزن"}" : $"عتاد مستقل من المخزن ({item.InventoryNumber})"),
            SourceType = item.SourceType,
            SourceItemId = item.Id,
        };
    }

    private void ClearStockSource()
    {
        selectedStockSource = null;
        addCompForm.SourceType = null;
        addCompForm.SourceItemId = null;
        addCompForm.InventoryNumber = LotInventory(ActiveComponents().Count + 1);
    }

    private void OnAddComponentTypeChanged(ChangeEventArgs e)
    {
        var value = e.Value?.ToString() ?? "OTHER";
        var option = EquipmentCatalog.ComponentTypes.FirstOrDefault(t => t.Value == value);
        var autoCategory = EquipmentCatalog.DefaultCategoryForComponentType(value, Categories);
        addCompForm.ComponentType = value;
        addCompForm.CategoryId = autoCategory?.Id ?? addCompForm.CategoryId;
        if (addCompForm.Designation.Length == 0)
        {
            addCompForm.Designation = EquipmentView.First(L.IsAr ? option?.LabelAr : option?.LabelFr, option?.Label) ?? "";
        }
    }

    private async Task SubmitAddComponentAsync()
    {
        addCompSubmitting = true;
        addCompFeedback = null;
        try
        {
            var (ok, message) = await SendAsync(new AddComponentCommand(current.Id, addCompForm));
            addCompFeedback = new Feedback(ok ? "success" : "error", ok ? message : EquipmentView.First(message) ?? "فشلت إضافة المكوّن");
            if (!ok) return;
            StateHasChanged();
            await Task.Delay(700);
            showAddComponentModal = false;
            await RefreshAfterOperationAsync();
        }
        finally
        {
            addCompSubmitting = false;
        }
    }

    private static string FeedbackClass(Feedback feedback) => feedback.Type == "success"
        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
        : "bg-rose-50 text-rose-800 border border-rose-200";
}
