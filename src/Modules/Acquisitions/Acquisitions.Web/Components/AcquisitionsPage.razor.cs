using GEMI.Modules.Acquisitions.Core.Features.Orders;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using GEMI.SharedUI.Components;
using GEMI.SharedUI.Formatting;
using GEMI.SharedUI.Reports;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace GEMI.Modules.Acquisitions.Web.Components;

public partial class AcquisitionsPage
{
    /// <summary>?tab=consumable ouvre directement les bons de commande.</summary>
    [Parameter] public string? Tab { get; set; }

    private string tab = "equipment";
    private IReadOnlyList<AcquisitionOrderRow> orders = [];
    private IReadOnlyList<AvailableEquipmentRow> availableEquipment = [];
    private IReadOnlyList<UnlinkedReceiptRow> unlinkedReceipts = [];
    private AcquisitionReferences references = new([], [], [], null, [], []);
    private bool loading;
    private string feedbackType = "";
    private string feedbackMessage = "";
    private int feedbackVersion;
    private string? modal;
    private AcquisitionOrderRow? activeOrder;
    private bool saving;
    private string modalError = "";
    private DocumentRow? printDoc;
    private int requestId;

    private bool CanWrite => CurrentUser.CanPerform(tab == "equipment" ? Operation.Equipment : Operation.Consumables);

    protected override async Task OnInitializedAsync()
    {
        if (Tab == "consumable") tab = "consumable";
        DataChanges.Changed += OnDataChanged;
        await LoadReferencesAsync();
        await LoadOrdersAsync();
    }

    public void Dispose() => DataChanges.Changed -= OnDataChanged;

    private void OnDataChanged(string _) => InvokeAsync(async () =>
    {
        if (!saving) await LoadOrdersAsync();
    });

    private void Notify(string type, string message)
    {
        feedbackType = type;
        feedbackMessage = message;
        var version = ++feedbackVersion;
        if (type != "success") return;
        _ = Task.Delay(5000).ContinueWith(_ => InvokeAsync(() =>
        {
            if (version != feedbackVersion) return;
            feedbackType = "";
            feedbackMessage = "";
            StateHasChanged();
        }), TaskScheduler.Default);
    }

    private async Task SetTabAsync(string id)
    {
        if (tab == id) return;
        tab = id;
        orders = [];
        await LoadOrdersAsync();
    }

    private async Task LoadOrdersAsync()
    {
        var current = ++requestId;
        var kind = tab;
        loading = true;
        StateHasChanged();
        try
        {
            var data = await Dispatcher.QueryAsync(new GetAcquisitionsQuery(kind));
            if (current != requestId) return;
            orders = data.Orders;
            if (kind == "equipment") availableEquipment = data.AvailableEquipment;
            if (kind == "consumable") unlinkedReceipts = data.UnlinkedConsumableReceipts;
            // La fenêtre ouverte garde l'ordre à jour (pièces jointes, quantités reçues).
            if (activeOrder is not null) activeOrder = orders.FirstOrDefault(o => o.Id == activeOrder.Id) ?? activeOrder;
        }
        catch (Exception ex)
        {
            if (current == requestId) Notify("error", ex is BusinessRuleException ? ex.Message : L.Tr("Erreur", "خطأ"));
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

    private async Task LoadReferencesAsync()
    {
        try
        {
            references = await Dispatcher.QueryAsync(new GetAcquisitionReferencesQuery());
        }
        catch (Exception ex)
        {
            Notify("error", ex is BusinessRuleException ? ex.Message : L.Tr("Erreur", "خطأ"));
        }
    }

    private void OpenModal(string type, AcquisitionOrderRow? order)
    {
        activeOrder = order;
        modal = type;
        modalError = "";
    }

    private void CloseModal()
    {
        modal = null;
        modalError = "";
    }

    private string UnitLabel(AcquisitionOrderRow order, string side) => side == "supplier"
        ? (L.IsAr ? First(order.SupplierUnitNameAr, order.SupplierUnitName) : First(order.SupplierUnitNameFr, order.SupplierUnitName))
        : (L.IsAr ? First(order.ReceivingUnitNameAr, order.ReceivingUnitName) : First(order.ReceivingUnitNameFr, order.ReceivingUnitName));

    private static string First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";

    /// <summary>post() de la page d'origine : enregistre, ferme la fenêtre, recharge la liste et les référentiels.</summary>
    private async Task<AcquisitionResult?> RunAsync(string action, Func<Task<AcquisitionResult>> work)
    {
        saving = true;
        modalError = "";
        try
        {
            var result = await work();
            Notify("success", result.Message);
            modal = null;
            activeOrder = null;
            await LoadOrdersAsync();
            if (action is not ("save_equipment_order" or "delete_order")) await LoadReferencesAsync();
            return result;
        }
        catch (Exception ex)
        {
            var message = ex is BusinessRuleException || !string.IsNullOrEmpty(ex.Message) ? ex.Message : L.Tr("Erreur", "خطأ");
            if (modal is not null) modalError = message;
            else Notify("error", message);
            return null;
        }
        finally
        {
            saving = false;
            StateHasChanged();
        }
    }

    private async Task GenerateC11Async(string documentDate)
    {
        var order = activeOrder;
        if (order is null) return;
        var result = await RunAsync("generate_c11", () => Dispatcher.SendAsync(new GenerateC11Command(order.Id, documentDate)));
        if (!string.IsNullOrEmpty(result?.DocumentId)) await OpenPrintAsync(result.DocumentId);
    }

    private async Task DeleteOrderAsync(AcquisitionOrderRow order)
    {
        var ok = await Confirm.AskAsync(new ConfirmRequest(
            Title: L.Tr($"Supprimer l'ordre de mouvement {order.ReferenceNumber} ?", $"حذف أمر التحرك {order.ReferenceNumber}؟"),
            Message: !string.IsNullOrEmpty(order.C11DocumentId)
                ? L.Tr("Le C11, le bon de sortie et les entrées en stock liés seront supprimés en cascade. Les quantités seront retirées du stock.",
                    "سيتم حذف C11 ووثيقة الخروج وإدخالات المخزون المرتبطة بالتتابع، مع طرح الكميات من المخزون.")
                : L.Tr("L’ordre de mouvement sera supprimé définitivement.", "سيتم حذف أمر التحرك نهائياً."),
            ConfirmLabel: L.Tr("Supprimer", "حذف")));
        if (ok) await RunAsync("delete_order", () => Dispatcher.SendAsync(new DeleteMovementOrderCommand(order.Id)));
    }

    private async Task OpenPrintAsync(string documentId)
    {
        try
        {
            printDoc = await Dispatcher.QueryAsync(new GetDocumentQuery(documentId))
                ?? throw new BusinessRuleException(L.Tr("Document introuvable", "السند غير موجود"), 404);
        }
        catch (Exception ex)
        {
            Notify("error", ex is BusinessRuleException ? ex.Message : L.Tr("Document introuvable", "السند غير موجود"));
        }
    }

    /// <summary>Impression du bon de sortie : matériel reçu puis accessoires / consommables.</summary>
    private async Task PrintExitVoucherAsync(AcquisitionOrderRow order)
    {
        // Les articles sans N° de série de même désignation (même marque et modèle) sont regroupés sur une ligne avec leur quantité.
        var rows = order.ReceivedEquipment
            .GroupBy(item => string.IsNullOrWhiteSpace(item.SerialNumber)
                ? $"~|{(item.Designation ?? "").Trim().ToUpperInvariant()}|{(item.Brand ?? "").Trim().ToUpperInvariant()}|{(item.Model ?? "").Trim().ToUpperInvariant()}"
                : $"#|{item.Id}")
            .Select(group => (IReadOnlyDictionary<string, string?>)new Dictionary<string, string?>
            {
                ["designation"] = group.First().Designation,
                ["inventory"] = InventoryRange(group.Select(item => item.InventoryNumber).ToList()),
                ["serial"] = group.First().SerialNumber ?? "",
                ["quantity"] = group.Count().ToString(System.Globalization.CultureInfo.InvariantCulture),
            })
            .Concat(order.ReceivedConsumables.Select(item => (IReadOnlyDictionary<string, string?>)new Dictionary<string, string?>
            {
                ["designation"] = $"{item.Code} — {item.Designation}", ["inventory"] = "", ["serial"] = "", ["quantity"] = AcqUi.Qty(item.Quantity),
            }))
            .ToList();
        var html = SituationReport.Html(L.IsAr, L.Tr("Bon de sortie", "وثيقة الخروج"),
            [
                new SituationColumn("designation", L.Tr("Désignation", "التسمية")),
                new SituationColumn("inventory", L.Tr("N° inventaire", "رقم الجرد"), Mono: true),
                new SituationColumn("serial", "S/N", Mono: true),
                new SituationColumn("quantity", L.Tr("Quantité", "الكمية"), "center"),
            ],
            rows,
            subtitle: $"{L.Tr("N°", "رقم")} {order.ExitVoucherNumber} · O.M {order.ReferenceNumber} · C11 {order.C11Number}",
            filters: [new SituationPair(L.Tr("Date", "التاريخ"), DateFormat.Date(order.ExitVoucherDate))],
            orientation: "portrait");
        await JS.InvokeVoidAsync("gemi.printHtml", html);
    }

    /// <summary>N° d'inventaire d'un groupe : liste courte, ou premier → dernier au-delà de 3.</summary>
    private static string InventoryRange(IReadOnlyList<string> numbers)
    {
        var sorted = numbers.Where(n => !string.IsNullOrWhiteSpace(n)).OrderBy(n => n, StringComparer.Ordinal).ToList();
        return sorted.Count <= 3 ? string.Join(", ", sorted) : $"{sorted[0]} → {sorted[^1]}";
    }
}
