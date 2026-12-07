using System.Globalization;
using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Security;
using GEMI.SharedUI.Components;
using GEMI.SharedUI.Formatting;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace GEMI.Modules.Consommables.Web.Components;

public partial class ConsumablesPage
{
    private static readonly (string Column, string Key)[] ArticleColumns =
    [
        ("code", "code"), ("designation", "designation"), ("category", "category"), ("unit", "unit"), ("location", "location"),
        ("stock", "stock"), ("minimum", "minimum"), ("acquired", "acquired"), ("distributed", "distributed"),
    ];

    private static readonly (string Column, string Key)[] MovementColumns =
    [
        ("occurred_at", "date"), ("article", "article"), ("movement", "movement"), ("location", "location"),
        ("quantity", "quantity"), ("reference", "reference"), ("beneficiary", "beneficiary"),
    ];

    private IReadOnlyList<ConsumableArticle> items = [];
    private IReadOnlyList<ConsumableCategoryRow> categories = [];
    private IReadOnlyList<CategoryRef> categoryRefs = [];
    private IReadOnlyList<WarehouseOption> warehouses = [];
    private IReadOnlyDictionary<string, string> codeSuggestions = new Dictionary<string, string>();
    private IReadOnlyList<ConsumableMovementRow> movements = [];
    private IReadOnlyList<ConsumableReceiptRow> unassignedReceipts = [];
    private IReadOnlyList<ConsumableReceiptRow> receipts = [];
    private IReadOnlyList<PersonOption> personnel = [];
    private ConsumablesSummary summary = new(0, 0, 0);
    private bool showReceiptRegister;
    private bool loading = true;
    private bool submitting;
    private string feedbackType = "";
    private string feedbackMessage = "";
    private int feedbackVersion;

    // Fenêtres
    private bool showArticle;
    private bool showReceipt;
    private bool showAllocation;
    private bool showCategoryModal;
    private bool showCategoryFormModal;
    private bool showImportModal;

    // Formulaires
    private ConsumableArticleForm articleForm = new();
    private ConsumableCategoryForm categoryForm = new();
    private ConsumableReceiptForm receiptForm = new();
    private ConsumableAllocationForm allocationForm = new();

    // Filtres
    private string filterSearch = "";
    private string filterCategoryId = "";
    private string filterLocation = "";
    private string filterYear = "";
    private string filterPersonnelId = "";
    private string filterDocumentNumber = "";
    private string filterArticleId = "";
    private string articleSortBy = "code";
    private string articleSortDirection = "asc";
    private string movementSortBy = "occurred_at";
    private string movementSortDirection = "desc";

    private int requestId;
    private CancellationTokenSource? loadDelay;

    private bool canManageConsumables => CurrentUser.CanPerform(Operation.Consumables);

    private string T(string key) => ConsumablesView.Label(L.Language, key);

    protected override async Task OnInitializedAsync()
    {
        DataChanges.Changed += OnDataChanged;
        await LoadDataAsync();
    }

    public void Dispose()
    {
        DataChanges.Changed -= OnDataChanged;
        loadDelay?.Cancel();
    }

    // Une modification faite ailleurs (autre utilisateur, autre onglet) rafraîchit la page affichée.
    private void OnDataChanged(string _) => InvokeAsync(async () =>
    {
        if (!submitting) await LoadDataAsync();
    });

    private ConsumablesFilter Filter() => new(
        Search: filterSearch, CategoryId: filterCategoryId, Location: filterLocation, Year: filterYear,
        PersonnelId: filterPersonnelId, DocumentNumber: filterDocumentNumber, ArticleId: filterArticleId);

    /// <summary>Rechargement 150 ms après la dernière modification d'un filtre (ex-setTimeout(loadData, 150)).</summary>
    private void ScheduleLoad()
    {
        loadDelay?.Cancel();
        var delay = loadDelay = new CancellationTokenSource();
        _ = Task.Delay(150, delay.Token).ContinueWith(t =>
        {
            if (!t.IsCanceled) _ = InvokeAsync(LoadDataAsync);
        }, TaskScheduler.Default);
    }

    private async Task LoadDataAsync()
    {
        var current = ++requestId;
        loading = true;
        StateHasChanged();
        try
        {
            var data = await Dispatcher.QueryAsync(new GetConsumablesPageQuery(Filter()));
            if (current != requestId) return;
            items = data.Items;
            categories = data.Categories;
            categoryRefs = data.Categories.Select(c => c.ToRef()).ToList();
            warehouses = data.Warehouses;
            codeSuggestions = data.CodeSuggestions;
            movements = data.Movements;
            unassignedReceipts = data.UnassignedReceipts;
            receipts = data.Receipts;
            summary = data.Summary;
            personnel = data.Personnel;
        }
        catch (BusinessRuleException ex)
        {
            if (current == requestId) feedbackType = "error";
            if (current == requestId) feedbackMessage = ex.Message;
        }
        catch (Exception)
        {
            if (current == requestId)
            {
                feedbackType = "error";
                feedbackMessage = "تعذر تحميل مخزون المواد المستهلكة";
            }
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

    private IEnumerable<ConsumableArticle> SortedItems => SortRows.Sort(items, articleSortBy, articleSortDirection,
        new Dictionary<string, Func<ConsumableArticle, object?>>
        {
            ["code"] = i => i.Code,
            ["designation"] = i => i.Designation,
            ["category"] = i => L.IsAr ? ConsumablesView.First(i.CategoryNameAr, i.Category) : ConsumablesView.First(i.CategoryNameFr, i.Category),
            ["unit"] = i => i.UnitOfMeasure,
            ["location"] = i => i.LocationName,
            ["stock"] = i => i.StockQuantity,
            ["minimum"] = i => i.MinimumStock,
            ["acquired"] = i => i.TotalReceived,
            ["distributed"] = i => i.TotalDistributed,
        });

    private IEnumerable<ConsumableMovementRow> SortedMovements => SortRows.Sort(movements, movementSortBy, movementSortDirection,
        new Dictionary<string, Func<ConsumableMovementRow, object?>>
        {
            ["occurred_at"] = m => m.OccurredAt,
            ["article"] = m => $"{m.Code} {m.Designation}",
            ["movement"] = m => m.MovementType,
            ["location"] = m => m.LocationName,
            ["quantity"] = m => Math.Abs(m.Quantity),
            ["reference"] = m => ConsumablesView.First(m.DocumentNumber, m.ReferenceNumber),
            ["beneficiary"] = m => ConsumablesView.First(m.PersonnelNameAr, m.PersonnelName),
        });

    private void ToggleArticleSort(string column) =>
        (articleSortBy, articleSortDirection) = articleSortBy == column
            ? (column, articleSortDirection == "asc" ? "desc" : "asc")
            : (column, "asc");

    private void ToggleMovementSort(string column) =>
        (movementSortBy, movementSortDirection) = movementSortBy == column
            ? (column, movementSortDirection == "asc" ? "desc" : "asc")
            : (column, "asc");

    private decimal ReceiptTotalHt => receiptForm.Quantity * receiptForm.UnitPrice * (1 - receiptForm.DiscountRate / 100);

    private decimal ReceiptTotalTtc => ReceiptTotalHt * (1 + receiptForm.VatRate / 100);

    private IReadOnlyList<MetadataField> ArticleMetadataFields
    {
        get
        {
            var category = categories.FirstOrDefault(c => c.Id == articleForm.CategoryId);
            return category is null ? [] : EquipmentCatalog.MetadataFieldsFor(category.Code, category.MetadataSchema, consumable: true);
        }
    }

    private static decimal? ParseNumber(object? value) =>
        decimal.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), NumberStyles.Any, CultureInfo.InvariantCulture, out var n) ? n : null;

    private void ShowToast(string type, string message)
    {
        feedbackType = type;
        feedbackMessage = message;
        var version = ++feedbackVersion;
        _ = Task.Delay(4500).ContinueWith(_ => InvokeAsync(() =>
        {
            if (version != feedbackVersion) return;
            feedbackType = "";
            feedbackMessage = "";
            StateHasChanged();
        }), TaskScheduler.Default);
    }

    /// <summary>Exécute une écriture : message de succès, rechargement, ou message d'erreur.</summary>
    private async Task<bool> RunAsync(Func<Task<string>> work)
    {
        submitting = true;
        try
        {
            var message = await work();
            ShowToast("success", message);
            return true;
        }
        catch (BusinessRuleException ex)
        {
            ShowToast("error", ex.Message);
            return false;
        }
        catch (Exception ex)
        {
            ShowToast("error", string.IsNullOrEmpty(ex.Message) ? "تعذر حفظ العملية" : ex.Message);
            return false;
        }
        finally
        {
            submitting = false;
        }
    }

    // ------------------------------------------------------------------ Articles

    private void OpenNewArticle()
    {
        var first = categories.FirstOrDefault();
        var categoryId = first?.Id ?? "";
        articleForm = new ConsumableArticleForm
        {
            Code = codeSuggestions.GetValueOrDefault(categoryId) ?? codeSuggestions.GetValueOrDefault("default") ?? "",
            CategoryId = categoryId,
            Category = first?.NameAr ?? "",
            WarehouseId = warehouses.ElementAtOrDefault(1)?.Id ?? warehouses.FirstOrDefault()?.Id ?? "wh-cons-02",
            UnitOfMeasure = "وحدة",
        };
        showArticle = true;
    }

    private void OpenEditArticle(ConsumableArticle item)
    {
        var metadata = new Dictionary<string, string>();
        foreach (var (key, node) in EquipmentCatalog.ParseJsonObject(item.MetadataJson))
        {
            metadata[key] = EquipmentCatalog.MetadataText(node);
        }
        articleForm = new ConsumableArticleForm
        {
            Id = item.Id,
            ExpectedUpdatedAt = item.UpdatedAt,
            Code = item.Code,
            Designation = item.Designation,
            CategoryId = item.CategoryId ?? "",
            Category = item.Category ?? "",
            WarehouseId = string.IsNullOrEmpty(item.WarehouseId) ? "wh-cons-02" : item.WarehouseId,
            UnitOfMeasure = string.IsNullOrEmpty(item.UnitOfMeasure) ? "وحدة" : item.UnitOfMeasure,
            MinimumStock = item.MinimumStock,
            Metadata = metadata,
            Notes = item.Notes ?? "",
        };
        showArticle = true;
    }

    private void OnArticleCategoryChanged(ChangeEventArgs e)
    {
        var value = e.Value?.ToString() ?? "";
        var selected = categories.FirstOrDefault(c => c.Id == value);
        if (string.IsNullOrEmpty(articleForm.Id))
        {
            articleForm.Code = codeSuggestions.GetValueOrDefault(value) ?? codeSuggestions.GetValueOrDefault("default") ?? "";
        }
        articleForm.CategoryId = value;
        articleForm.Category = selected?.NameAr ?? "";
        articleForm.Metadata = [];
    }

    private async Task SubmitArticle()
    {
        if (await RunAsync(() => Dispatcher.SendAsync(new SaveConsumableArticleCommand(articleForm))))
        {
            articleForm = new ConsumableArticleForm();
            showArticle = false;
            await LoadDataAsync();
        }
    }

    // ------------------------------------------------------------------ Catégories

    private void OpenNewCategory()
    {
        categoryForm = new ConsumableCategoryForm();
        showCategoryFormModal = true;
    }

    private void OpenEditCategory(ConsumableCategoryRow category)
    {
        categoryForm = new ConsumableCategoryForm
        {
            Id = category.Id,
            Code = category.Code,
            NameAr = category.NameAr,
            NameFr = category.NameFr ?? "",
            Description = category.Description ?? "",
        };
        showCategoryFormModal = true;
    }

    private async Task SubmitCategory()
    {
        if (await RunAsync(() => Dispatcher.SendAsync(new SaveConsumableCategoryCommand(categoryForm))))
        {
            showCategoryFormModal = false;
            await LoadDataAsync();
        }
    }

    private async Task DeleteCategory(ConsumableCategoryRow category)
    {
        if (!await Confirm.AskAsync(new ConfirmRequest(Message: T("confirmDeleteCategory"), ConfirmLabel: L.Tr("Supprimer", "حذف")))) return;
        if (await RunAsync(() => Dispatcher.SendAsync(new DeleteConsumableCategoryCommand(category.Id))))
        {
            await LoadDataAsync();
        }
    }

    /// <summary>Bouton C12 d'une catégorie : nouveau C12 de consommables limité à cette catégorie.</summary>
    private void OpenCategoryC12(ConsumableCategoryRow category)
    {
        var label = L.IsAr ? category.NameAr : (string.IsNullOrEmpty(category.NameFr) ? category.NameAr : category.NameFr);
        Navigation.NavigateTo($"/documents?action=new_c12&scope=consumables&categoryId={Uri.EscapeDataString(category.Id)}&categoryLabel={Uri.EscapeDataString(label)}",
            forceLoad: true);
    }

    // ------------------------------------------------------------------ Réceptions

    private void OpenReceipt(string id)
    {
        receiptForm = new ConsumableReceiptForm { ConsumableId = id };
        showReceipt = true;
    }

    private async Task SubmitReceipt()
    {
        if (await RunAsync(() => Dispatcher.SendAsync(new ReceiveConsumableStockCommand(receiptForm))))
        {
            receiptForm = new ConsumableReceiptForm();
            showReceipt = false;
            await LoadDataAsync();
        }
    }

    private void OpenAllocation(ConsumableReceiptRow? source)
    {
        var first = source ?? unassignedReceipts.FirstOrDefault();
        allocationForm = new ConsumableAllocationForm
        {
            ReceiptId = first?.Id ?? "",
            Quantity = first is { Quantity: > 0 } ? first.Quantity : 1,
            ReceiptDate = first?.ReceiptDate ?? "",
        };
        showAllocation = true;
    }

    private void OnAllocationReceiptChanged(ChangeEventArgs e)
    {
        var value = e.Value?.ToString() ?? "";
        var selected = unassignedReceipts.FirstOrDefault(r => r.Id == value);
        allocationForm.ReceiptId = value;
        allocationForm.Quantity = selected is { Quantity: > 0 } ? selected.Quantity : 1;
        allocationForm.ReceiptDate = selected?.ReceiptDate ?? "";
    }

    private async Task SubmitAllocation()
    {
        if (await RunAsync(() => Dispatcher.SendAsync(new AssignConsumableReceiptCommand(allocationForm))))
        {
            showAllocation = false;
            await LoadDataAsync();
        }
    }

    // ------------------------------------------------------------------ Rapport et import

    private async Task ExportReport()
    {
        var query = new Dictionary<string, string?>
        {
            ["search"] = filterSearch, ["categoryId"] = filterCategoryId, ["location"] = filterLocation, ["year"] = filterYear,
            ["personnelId"] = filterPersonnelId, ["documentNumber"] = filterDocumentNumber, ["articleId"] = filterArticleId,
            ["lang"] = L.Language,
        };
        var url = "/consumables/report.xlsx?" + string.Join("&", query
            .Where(p => !string.IsNullOrEmpty(p.Value))
            .Select(p => $"{p.Key}={Uri.EscapeDataString(p.Value!)}"));
        try
        {
            await JS.InvokeVoidAsync("gemi.download", url);
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Impossible d’exporter le fichier Excel", "تعذر تصدير ملف Excel"));
        }
    }

    private async Task OnImportSuccess(string message)
    {
        ShowToast("success", message);
        await LoadDataAsync();
    }
}
