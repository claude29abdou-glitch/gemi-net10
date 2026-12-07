using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Maintenance.Core.Features.Cases;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace GEMI.Modules.Maintenance.Web.Components;

public partial class MaintenancePage
{
    /// <summary>?equipmentId= ouvre directement le dépôt de ce matériel (lien depuis la fiche C1).</summary>
    [Parameter] public string? EquipmentId { get; set; }

    private string tab = "open";
    private IReadOnlyList<MaintenanceCaseRow> cases = [];
    private IReadOnlyDictionary<string, int> counts = new Dictionary<string, int>();
    private bool loading;
    private string feedbackType = "";
    private string feedbackMessage = "";
    private int feedbackVersion;
    private MaintenanceReferences references = new([], null);
    private IReadOnlyList<MaintenanceUnitOption> units = [];
    private string? modalType;
    private MaintenanceCaseRow? modalCase;
    private string? modalEquipmentId;
    private bool saving;
    private DocumentRow? printDoc;
    private readonly HashSet<string> openHistory = [];
    private int requestId;

    private bool canRepair => CurrentUser.CanPerform(Operation.Repair);

    private int OpenCount => counts.GetValueOrDefault("Internal") + counts.GetValueOrDefault("External");

    private int ClosedCount => counts.GetValueOrDefault("Repaired") + counts.GetValueOrDefault("Irreparable");

    protected override async Task OnInitializedAsync()
    {
        DataChanges.Changed += OnDataChanged;
        try
        {
            references = await Dispatcher.QueryAsync(new GetMaintenanceReferencesQuery());
            units = references.Units;
        }
        catch (Exception)
        {
            // Comme fetch('/api/settings').catch(() => {}) : la page reste utilisable sans la liste des structures.
        }
        if (!string.IsNullOrEmpty(EquipmentId) && canRepair)
        {
            modalType = "deposit";
            modalEquipmentId = EquipmentId;
        }
        await LoadCasesAsync();
    }

    public void Dispose() => DataChanges.Changed -= OnDataChanged;

    private void OnDataChanged(string _) => InvokeAsync(async () =>
    {
        if (!saving) await LoadCasesAsync();
    });

    private void Notify(string type, string message)
    {
        feedbackType = type;
        feedbackMessage = message;
        var version = ++feedbackVersion;
        if (type != "success") return;
        _ = Task.Delay(6000).ContinueWith(_ => InvokeAsync(() =>
        {
            if (version != feedbackVersion) return;
            feedbackType = "";
            feedbackMessage = "";
            StateHasChanged();
        }), TaskScheduler.Default);
    }

    private async Task SetTab(string id)
    {
        tab = id;
        await LoadCasesAsync();
    }

    private async Task LoadCasesAsync()
    {
        var current = ++requestId;
        loading = true;
        StateHasChanged();
        try
        {
            var data = await Dispatcher.QueryAsync(new GetMaintenanceCasesQuery(tab));
            if (current != requestId) return;
            cases = data.Cases;
            counts = data.Counts;
        }
        catch (Exception ex)
        {
            if (current == requestId) Notify("error", ex is BusinessRuleException ? ex.Message : "Erreur");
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

    private void OpenModal(string type, MaintenanceCaseRow? caseRow)
    {
        modalType = type;
        modalCase = caseRow;
        modalEquipmentId = null;
    }

    private void CloseModal()
    {
        modalType = null;
        modalCase = null;
        modalEquipmentId = null;
    }

    private void ToggleHistory(string caseId)
    {
        if (!openHistory.Remove(caseId)) openHistory.Add(caseId);
    }

    private Task PrintHtml(string html) => JS.InvokeVoidAsync("gemi.printHtml", html).AsTask();

    private async Task OpenPrintDocument(string documentId)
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

    private Task SubmitDeposit(DepositForm form) => RunAsync("deposit", () => Dispatcher.SendAsync(new DepositEquipmentCommand(form)));

    private Task Post(string action, CaseForm form)
    {
        var caseId = modalCase?.Id ?? "";
        return RunAsync(action, () => action switch
        {
            "edit_case" => Dispatcher.SendAsync(new EditMaintenanceCaseCommand(caseId, form)),
            "repaired_internal" => Dispatcher.SendAsync(new RepairedInternalCommand(caseId, form)),
            "send_external" => Dispatcher.SendAsync(new SendExternalCommand(caseId, form)),
            "external_repaired" => Dispatcher.SendAsync(new ExternalRepairedCommand(caseId, form)),
            "declare_irreparable" => Dispatcher.SendAsync(new DeclareIrreparableCommand(caseId, form)),
            _ => throw new BusinessRuleException("إجراء غير مدعوم", 400),
        }, caseId);
    }

    private async Task DeleteCase(MaintenanceCaseRow caseRow)
    {
        var ok = await Confirm.AskAsync(new ConfirmRequest(
            Title: L.Tr($"Supprimer le bon de dépôt {caseRow.DepositNumber} ?", $"حذف وصل الإيداع {caseRow.DepositNumber}؟"),
            Message: L.Tr("Le dossier de réparation, le C7, le bon d’enlèvement et le C12 de réintégration éventuellement liés seront supprimés en cascade. L’état antérieur du matériel sera restauré.",
                "سيتم حذف ملف التصليح وC7 ووصل السحب وC12 الاسترجاع المرتبطة بالتتابع، مع استعادة الحالة السابقة للعتاد."),
            ConfirmLabel: L.Tr("Supprimer en cascade", "حذف بالتتابع")));
        if (ok) await RunAsync("delete_case", () => Dispatcher.SendAsync(new DeleteMaintenanceCaseCommand(caseRow.Id)), caseRow.Id);
    }

    /// <summary>post() de la page d'origine : exécute l'étape, rafraîchit, puis imprime le document de l'étape.</summary>
    private async Task RunAsync(string action, Func<Task<MaintenanceStepResult>> work, string? caseId = null)
    {
        saving = true;
        try
        {
            var data = await work();
            Notify("success", data.Message);
            CloseModal();
            var refreshed = await Dispatcher.QueryAsync(new GetMaintenanceCasesQuery("all"));
            var caseRow = refreshed.Cases.FirstOrDefault(c => c.Id == (string.IsNullOrEmpty(caseId) ? data.CaseId : caseId));
            await LoadCasesAsync();
            if (caseRow is not null && action == "deposit") await PrintHtml(MaintenanceVouchers.BonDepot(caseRow));
            if (caseRow is not null && action is "repaired_internal" or "external_repaired") await PrintHtml(MaintenanceVouchers.BonEnlevement(caseRow));
            if (!string.IsNullOrEmpty(data.DocumentId) && action is "send_external" or "declare_irreparable") await OpenPrintDocument(data.DocumentId);
        }
        catch (BusinessRuleException ex)
        {
            Notify("error", ex.Message);
        }
        catch (Exception ex)
        {
            Notify("error", string.IsNullOrEmpty(ex.Message) ? "Erreur" : ex.Message);
        }
        finally
        {
            saving = false;
        }
    }
}
