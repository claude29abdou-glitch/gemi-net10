using System.Text.RegularExpressions;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace GEMI.Modules.Documents.Web.Components;

/// <summary>Écran /documents : liste, journal C13, création / modification, aperçu officiel (ex-app/documents/page.jsx).</summary>
public partial class DocumentsPage : IDisposable
{
    private const int PageSize = 20;

    // Paramètres de l'URL : ?type=, ?docId=, ?action=new_c12, ?scope=, ?categoryId=, ?categoryLabel=, ?kind=restitution.
    [Parameter] public string? InitialType { get; set; }
    [Parameter] public string? DocId { get; set; }
    [Parameter] public string? RequestedAction { get; set; }
    [Parameter] public string? Scope { get; set; }
    [Parameter] public string? CategoryId { get; set; }
    [Parameter] public string? CategoryLabel { get; set; }
    [Parameter] public string? Kind { get; set; }

    private IReadOnlyList<DocumentRow> documents = [];
    private IReadOnlyList<JournalEntryRow> journalEntries = [];
    private int totalDocuments;
    private bool loading = true;
    private int page = 1;
    private string filterType = "";
    private string filterStatus = "";
    private string filterService = "";
    private string search = "";
    private string sortBy = "issued_at";
    private string sortDirection = "desc";
    private int requestId;
    private CancellationTokenSource? searchDelay;

    private DocumentFormReferences? references;
    private bool referencesStale = true;
    private OrganizationProfileDto? organization;
    private DocumentRow? previewDoc;
    private bool highlightHandled;
    private bool quickActionHandled;

    private DocumentFormSeed? formSeed;
    private int formVersion;

    // Suppression sécurisée en cascade (C11 / C12 / C7 et leurs flux liés).
    private DocumentRow? deleteTarget;
    private string deleteConfirmNumber = "";
    private string deleteReason = "";
    private string deletePassword = "";
    private bool deleting;
    private string deleteError = "";

    private string feedbackType = "";
    private string feedbackMessage = "";
    private int feedbackVersion;

    private bool isAr => L.IsAr;
    private bool canManageDocuments => CurrentUser.CanPerform(Operation.Documents);
    private bool CanDeleteDocument(DocumentRow doc) => doc.Type is "C11" or "C12" or "C7" && doc.Status != "Cancelled"
        && CurrentUser.Role is Roles.Admin or Roles.MaterialAccountant;

    private string RequestedMovementKind => Kind == "restitution" ? "restitution" : "distribution";

    private static string NormalizeDocType(string? raw) => raw switch
    {
        null or "" or "all" => "",
        "C13" or "journal_c13" => "journal_c13",
        _ => raw,
    };

    protected override async Task OnInitializedAsync()
    {
        filterType = NormalizeDocType(InitialType);
        DataChanges.Changed += OnDataChanged;
        try
        {
            organization = await Dispatcher.QueryAsync(new GetOrganizationProfileForDocumentsQuery());
        }
        catch (Exception)
        {
            // L'en-tête officiel garde ses valeurs par défaut.
        }
        await LoadDocumentsAsync();
    }

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (!firstRender) return;
        // Les données des formulaires (unités, personnel, matériel, consommables) arrivent après l'affichage de la liste.
        await EnsureReferencesAsync();
        await OpenRequestedC12Async();
        StateHasChanged();
    }

    public void Dispose()
    {
        DataChanges.Changed -= OnDataChanged;
        searchDelay?.Cancel();
    }

    private void OnDataChanged(string _) => InvokeAsync(async () =>
    {
        referencesStale = true;
        if (formSeed is null && deleteTarget is null) await LoadDocumentsAsync();
    });

    // ------------------------------------------------------------------ chargement

    private async Task LoadDocumentsAsync()
    {
        var current = ++requestId;
        loading = true;
        try
        {
            if (filterType == "journal_c13")
            {
                var entries = await Dispatcher.QueryAsync(new GetJournalC13Query(search.Trim()));
                if (current != requestId) return;
                journalEntries = entries;
                documents = [];
                totalDocuments = 0;
            }
            else
            {
                var result = await Dispatcher.QueryAsync(new GetDocumentsQuery(new DocumentFilter(
                    Type: filterType.Length > 0 ? filterType : null,
                    Status: filterStatus.Length > 0 ? filterStatus : null,
                    ServiceId: filterService.Length > 0 ? filterService : null,
                    Search: search.Trim().Length > 0 ? search.Trim() : null,
                    SortBy: sortBy,
                    SortDirection: sortDirection,
                    Page: page,
                    PageSize: PageSize)));
                if (current != requestId) return;
                documents = result.Documents;
                journalEntries = [];
                totalDocuments = result.Total;
            }
        }
        catch (BusinessRuleException ex)
        {
            if (current == requestId) ShowToast("error", ex.Message);
        }
        catch (Exception)
        {
            if (current == requestId) ShowToast("error", "تعذر جلب السندات المحاسبية");
        }
        finally
        {
            if (current == requestId)
            {
                loading = false;
                await OpenHighlightedAsync();
                StateHasChanged();
            }
        }
    }

    private async Task<bool> EnsureReferencesAsync()
    {
        if (references is not null && !referencesStale) return true;
        try
        {
            references = await Dispatcher.QueryAsync(new GetDocumentFormReferencesQuery());
            referencesStale = false;
            return true;
        }
        catch (Exception)
        {
            ShowToast("error", "تعذر تحميل بيانات النماذج");
            return references is not null;
        }
    }

    /// <summary>?docId= : ouvre l'aperçu du document signalé (dans la page affichée, sinon chargé à part).</summary>
    private async Task OpenHighlightedAsync()
    {
        if (highlightHandled || string.IsNullOrEmpty(DocId) || previewDoc is not null) return;
        highlightHandled = true;
        var highlighted = documents.FirstOrDefault(d => d.Id == DocId);
        if (highlighted is not null)
        {
            previewDoc = highlighted;
            return;
        }
        try
        {
            previewDoc = await Dispatcher.QueryAsync(new GetDocumentQuery(DocId));
        }
        catch (Exception)
        {
            // Lien périmé : la liste reste affichée.
        }
    }

    private async Task OpenDocumentByIdAsync(string? id)
    {
        if (string.IsNullOrEmpty(id)) return;
        try
        {
            var doc = await Dispatcher.QueryAsync(new GetDocumentQuery(id));
            if (doc is not null) previewDoc = doc;
            else ShowToast("error", L.Tr("Document introuvable", "تعذر العثور على السند للمعاينة"));
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Erreur de chargement du document", "خطأ أثناء تحميل السند"));
        }
    }

    // ------------------------------------------------------------------ filtres

    private async Task ChangeTabAsync(string type)
    {
        filterType = type;
        page = 1;
        await JS.InvokeVoidAsync("gemi.replaceUrl", type.Length > 0 ? $"/documents?type={type}" : "/documents?type=all");
        await LoadDocumentsAsync();
    }

    private void OnSearchInput(ChangeEventArgs e)
    {
        search = e.Value?.ToString() ?? "";
        page = 1;
        searchDelay?.Cancel();
        var delay = searchDelay = new CancellationTokenSource();
        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(300, delay.Token);
            }
            catch (TaskCanceledException)
            {
                return;
            }
            await InvokeAsync(async () =>
            {
                if (!delay.IsCancellationRequested) await LoadDocumentsAsync();
            });
        });
    }

    private async Task OnServiceChanged(ChangeEventArgs e)
    {
        filterService = e.Value?.ToString() ?? "";
        page = 1;
        await LoadDocumentsAsync();
    }

    private async Task OnStatusChanged(ChangeEventArgs e)
    {
        filterStatus = e.Value?.ToString() ?? "";
        page = 1;
        await LoadDocumentsAsync();
    }

    private async Task ToggleSortAsync(string column)
    {
        if (sortBy == column) sortDirection = sortDirection == "asc" ? "desc" : "asc";
        else
        {
            sortBy = column;
            sortDirection = "asc";
        }
        page = 1;
        await LoadDocumentsAsync();
    }

    private async Task GoToPageAsync(int target)
    {
        page = target;
        await LoadDocumentsAsync();
    }

    private int PageCount => (int)Math.Ceiling(totalDocuments / (double)PageSize);

    // ------------------------------------------------------------------ actions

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

    private async Task RunActionAsync(ICommand<DocumentActionResult> command, bool refreshReferences = false)
    {
        try
        {
            var result = await Dispatcher.SendAsync(command);
            ShowToast("success", result.Message);
            if (refreshReferences) referencesStale = true;
            await LoadDocumentsAsync();
        }
        catch (BusinessRuleException ex)
        {
            ShowToast("error", ex.Message);
        }
        catch (Exception)
        {
            ShowToast("error", L.Tr("Une erreur est survenue. Réessayez.", "حدث خطأ أثناء تنفيذ العملية"));
        }
    }

    private Task ExecuteAsync(DocumentRow doc) => RunActionAsync(new ExecuteC12Command(doc.Id), refreshReferences: true);

    private Task MarkSentAsync(DocumentRow doc) => RunActionAsync(new MarkDocumentSentCommand(doc.Id));

    private async Task CancelAsync(DocumentRow doc)
    {
        if (!await Confirm.AskAsync(new ConfirmRequest(Message: L.T("documents.cancelConfirm"), Tone: "danger"))) return;
        await RunActionAsync(new CancelDocumentCommand(doc.Id), refreshReferences: true);
    }

    private async Task DeletePermanentAsync(DocumentRow doc)
    {
        var shown = doc.DisplayNumber;
        var message = isAr
            ? $"هل أنت متأكد من الحذف التام والنهائي للسند الملغى ({shown})؟ سيتم مسحه بالكامل من السجلات."
            : $"Êtes-vous sûr de vouloir supprimer définitivement le document annulé ({shown}) ? Cette action est irréversible.";
        if (!await Confirm.AskAsync(new ConfirmRequest(Message: message, Tone: "danger"))) return;
        try
        {
            var result = await Dispatcher.SendAsync(new DeleteCancelledDocumentCommand(doc.Id));
            ShowToast("success", DocumentView.First(result.Message) ?? L.Tr("Document supprimé définitivement", "تم الحذف التام للسند الملغى بنجاح"));
            await LoadDocumentsAsync();
        }
        catch (BusinessRuleException ex)
        {
            ShowToast("error", ex.Message);
        }
        catch (Exception)
        {
            ShowToast("error", "حدث خطأ أثناء حذف السند");
        }
    }

    private void OpenDelete(DocumentRow doc)
    {
        deleteTarget = doc;
        deleteConfirmNumber = "";
        deleteReason = "";
        deletePassword = "";
        deleteError = "";
    }

    private string DeleteShownNumber => deleteTarget is null ? "" : DocumentView.ListNumber(deleteTarget);

    private static string Comparable(string? value) => Regex.Replace((value ?? "").Trim().ToUpperInvariant(), @"\s+", "");

    private bool DeleteDisabled => deleting || Comparable(deleteConfirmNumber) != Comparable(DeleteShownNumber) || deleteReason.Trim().Length < 5;

    private async Task SubmitDeleteAsync()
    {
        if (deleteTarget is null || DeleteDisabled) return;
        deleting = true;
        deleteError = "";
        var target = deleteTarget;
        try
        {
            var result = await Dispatcher.SendAsync(new DeleteDocumentCascadeCommand(target.Id, deleteConfirmNumber, deleteReason, deletePassword));
            deleteTarget = null;
            ShowToast("success", result.Message);
            if (previewDoc?.Id == target.Id) previewDoc = null;
            referencesStale = true;
            await LoadDocumentsAsync();
        }
        catch (BusinessRuleException ex)
        {
            deleteError = ex.Message;
        }
        catch (Exception)
        {
            deleteError = "Suppression impossible";
        }
        finally
        {
            deleting = false;
        }
    }

    // ------------------------------------------------------------------ fenêtre de création / modification

    private string DefaultAccountingUnitId()
    {
        var accounting = (references?.Units ?? []).Where(u => u.IsAccountingEntity).ToList();
        // L'unité qui détient le plus de matériel disponible en magasin passe en premier : sinon une unité
        // comptable sans stock (ajoutée plus tard) devenait l'unité par défaut et la liste du C12 restait vide.
        var stock = (references?.Equipment ?? [])
            .Where(e => e.LogisticState == "InStock" && string.IsNullOrEmpty(e.CurrentAssignmentPersonnelId) && !string.IsNullOrEmpty(e.AccountingUnitId))
            .GroupBy(e => e.AccountingUnitId!).ToDictionary(g => g.Key, g => g.Count());
        var withStock = accounting.Where(u => !string.IsNullOrEmpty(u.ParentId) && stock.ContainsKey(u.Id))
            .OrderByDescending(u => stock[u.Id]).FirstOrDefault();
        return withStock?.Id ?? accounting.FirstOrDefault(u => !string.IsNullOrEmpty(u.ParentId))?.Id ?? accounting.FirstOrDefault()?.Id ?? "";
    }

    private async Task OpenFormAsync(DocumentFormSeed seed, bool reloadReferences = false)
    {
        if (reloadReferences) referencesStale = true;
        if (!await EnsureReferencesAsync()) return;
        formSeed = seed;
        formVersion++;
    }

    /// <summary>?action=new_c12 (raccourcis du tableau de bord et des catégories).</summary>
    private async Task OpenRequestedC12Async()
    {
        if (quickActionHandled || RequestedAction != "new_c12" || !canManageDocuments || references is null || references.Units.Count == 0) return;
        quickActionHandled = true;
        var label = CategoryLabel ?? "";
        var form = new DocumentForm
        {
            Type = "C12",
            MovementKind = RequestedMovementKind,
            SourceUnitId = DefaultAccountingUnitId(),
            Title = label.Length > 0 ? $"{(RequestedMovementKind == "restitution" ? "Réintégration" : "Distribution")} — {label}" : "",
        };
        await OpenFormAsync(new DocumentFormSeed
        {
            Form = form,
            Scope = string.IsNullOrEmpty(Scope) ? "all" : Scope,
            CategoryId = CategoryId ?? "",
            CategoryLabel = label,
        });
    }

    private Task OpenCreateAsync() => OpenFormAsync(new DocumentFormSeed
    {
        Form = new DocumentForm { SourceUnitId = DefaultAccountingUnitIdAfterLoad() },
    });

    // L'unité par défaut se calcule une fois les références chargées (premier clic avant leur arrivée).
    private string DefaultAccountingUnitIdAfterLoad() => references is null ? "" : DefaultAccountingUnitId();

    /// <summary>« Modifier » : par défaut un nouveau C12 avec un nouveau numéro remplace l'ancien (archivé).</summary>
    private Task EditC12Async(DocumentRow doc) => OpenC12EditorAsync(doc, replace: true);

    private Task OpenC12EditorAsync(DocumentRow doc, bool replace)
    {
        var snapshot = doc.Snapshot;
        var items = doc.Items;
        var equipmentIds = items.Select(i => i.EquipmentId).Where(id => !string.IsNullOrEmpty(id)).Distinct().Cast<string>().ToList();
        // Composants du lot inclus dans ce C12 (les autres étaient restés au magasin).
        var selection = new Dictionary<string, List<string>>();
        foreach (var item in items.Where(i => !string.IsNullOrEmpty(i.EquipmentId) && !string.IsNullOrEmpty(i.ComponentId)))
        {
            if (!selection.TryGetValue(item.EquipmentId!, out var list)) selection[item.EquipmentId!] = list = [];
            list.Add(item.ComponentId!);
        }
        var consumables = new Dictionary<string, decimal>();
        foreach (var item in items.Where(i => !string.IsNullOrEmpty(i.ConsumableId)))
        {
            consumables[item.ConsumableId!] = item.QuantityDelivered is > 0 ? item.QuantityDelivered.Value : 1;
        }
        var personnel = snapshot.Node("personnel");
        var form = new DocumentForm
        {
            Type = "C12",
            Number = replace ? "" : DocumentView.C12Number(doc.Number),
            IssuedAt = replace ? DateTime.Today.ToString("yyyy-MM-dd") : doc.IssuedAt.ToString("yyyy-MM-dd"),
            Title = doc.Title ?? "",
            SourceUnitId = doc.SourceUnitId ?? "",
            TargetUnitId = doc.TargetUnitId ?? "",
            PositionId = DocumentView.First(doc.PositionId, personnel["position_id"]) ?? "",
            PersonnelId = DocumentView.First(doc.PersonnelId, personnel["id"]) ?? "",
            SourcePersonnelId = snapshot.Node("source_personnel")["id"] ?? "",
            MovementKind = DocumentView.First(snapshot["movement_kind"]) ?? "distribution",
            MovementReason = snapshot["movement_reason"] ?? "",
            EquipmentReturnStates = snapshot.Map("equipment_return_states").ToDictionary(x => x.Key, x => x.Value),
            EquipmentIds = equipmentIds,
            EquipmentComponentsSelection = selection,
            ConsumableQuantities = consumables,
            Notes = doc.Notes ?? "",
        };
        return OpenFormAsync(new DocumentFormSeed
        {
            Form = form,
            EditingC12 = new EditingC12(doc.Id, doc.Number, equipmentIds, new Dictionary<string, decimal>(consumables), replace),
        }, reloadReferences: true);
    }

    private Task EditStandaloneAsync(DocumentRow doc)
    {
        var s = doc.Snapshot;
        var expected = s.Nodes("c11_expected_lines").Select(n => new ExpectedLine
        {
            Designation = n["designation"] ?? "",
            Quantity = DocumentView.First(n["quantity"]) ?? "1",
            SerialNumber = n["serial_number"] ?? "",
        }).ToList();
        var documentDate = DocumentView.First(s["c11_document_date"]) ?? doc.IssuedAt.ToString("yyyy-MM-dd");
        var form = new DocumentForm
        {
            Type = doc.Type,
            Number = doc.Number,
            IssuedAt = doc.IssuedAt.ToString("yyyy-MM-dd"),
            Title = doc.Title ?? "",
            SourceUnitId = doc.SourceUnitId ?? "",
            TargetUnitId = doc.TargetUnitId ?? "",
            Notes = doc.Notes ?? "",
            C11Operation = DocumentView.First(s["c11_operation"]) ?? "receipt",
            C11SupplierName = s["c11_supplier_name"] ?? "",
            C11RecipientName = s["c11_recipient_name"] ?? "",
            C11SupportingDocument = s["c11_supporting_document"] ?? "",
            C11RegistryNumber = s["c11_registry_number"] ?? "",
            C11DispatchReference = s["c11_dispatch_reference"] ?? "",
            C11TransferReference = s["c11_transfer_reference"] ?? "",
            C11MovementOrderNumber = s["c11_movement_order_number"] ?? "",
            C11MovementOrderDate = s["c11_movement_order_date"] ?? "",
            C11PlanYear = s["c11_plan_year"] ?? "",
            C11DocumentDate = documentDate.Length >= 10 ? documentDate[..10] : documentDate,
            C11ExitVoucherNumber = s["c11_exit_voucher_number"] ?? "",
            C11ExitVoucherDate = s["c11_exit_voucher_date"] ?? "",
            C11IsOutOfPlan = s.Flag("c11_is_out_of_plan"),
            C11ExpectedLines = expected.Count > 0 ? expected : [new ExpectedLine()],
        };
        return OpenFormAsync(new DocumentFormSeed
        {
            Form = form,
            EditingStandalone = new EditingStandalone(doc.Id, doc.Type),
        });
    }

    private Task CloneC12Async(DocumentRow doc)
    {
        var snapshot = doc.Snapshot;
        var personnel = snapshot.Node("personnel");
        var consumables = new Dictionary<string, decimal>();
        foreach (var item in doc.Items.Where(i => !string.IsNullOrEmpty(i.ConsumableId)))
        {
            consumables[item.ConsumableId!] = item.QuantityDelivered is > 0 ? item.QuantityDelivered.Value : 1;
        }
        var form = new DocumentForm
        {
            Type = "C12",
            Title = doc.Title ?? "",
            SourceUnitId = doc.SourceUnitId ?? "",
            TargetUnitId = doc.TargetUnitId ?? "",
            PositionId = DocumentView.First(doc.PositionId, personnel["position_id"]) ?? "",
            PersonnelId = DocumentView.First(doc.PersonnelId, personnel["id"]) ?? "",
            SourcePersonnelId = snapshot.Node("source_personnel")["id"] ?? "",
            MovementKind = DocumentView.First(snapshot["movement_kind"]) ?? "distribution",
            MovementReason = snapshot["movement_reason"] ?? "",
            EquipmentReturnStates = snapshot.Map("equipment_return_states").ToDictionary(x => x.Key, x => x.Value),
            CloneFromDocumentId = doc.Id,
            EquipmentIds = doc.Items.Select(i => i.EquipmentId).Where(id => !string.IsNullOrEmpty(id)).Distinct().Cast<string>().ToList(),
            EquipmentComponentsSelection = ComponentSelection(doc),
            ConsumableQuantities = consumables,
            Notes = doc.Notes ?? "",
        };
        // Nouveau C12 indépendant : tout le contenu de l'ancien est repris et reste modifiable ; l'ancien ne change pas.
        return OpenFormAsync(new DocumentFormSeed { Form = form, CloneNumber = doc.Number }, reloadReferences: true);
    }

    /// <summary>Composants des lots retenus dans un C12 (les autres étaient restés au magasin).</summary>
    private static Dictionary<string, List<string>> ComponentSelection(DocumentRow doc)
    {
        var selection = new Dictionary<string, List<string>>();
        foreach (var item in doc.Items.Where(i => !string.IsNullOrEmpty(i.EquipmentId) && !string.IsNullOrEmpty(i.ComponentId)))
        {
            if (!selection.TryGetValue(item.EquipmentId!, out var list)) selection[item.EquipmentId!] = list = [];
            list.Add(item.ComponentId!);
        }
        return selection;
    }

    private static Dictionary<string, decimal> ConsumableQuantities(DocumentRow doc)
    {
        var quantities = new Dictionary<string, decimal>();
        foreach (var item in doc.Items.Where(i => !string.IsNullOrEmpty(i.ConsumableId)))
        {
            quantities[item.ConsumableId!] = quantities.GetValueOrDefault(item.ConsumableId!)
                + (item.QuantityDelivered is > 0 ? item.QuantityDelivered.Value : 1);
        }
        return quantities;
    }

    private Task CreateRestitutionFromC12Async(DocumentRow doc)
    {
        var snapshot = doc.Snapshot;
        var number = DocumentView.C12Number(doc.Number);
        var beneficiaryPersonId = DocumentView.First(doc.PersonnelId, snapshot.Node("beneficiary_personnel")["id"], snapshot.Node("personnel")["id"]) ?? "";
        var beneficiaryUnitId = DocumentView.First(doc.TargetUnitId, snapshot["destination_unit_id"], snapshot.Node("target_unit")["id"]) ?? "";
        var form = new DocumentForm
        {
            Type = "C12",
            Title = isAr ? $"سند استرجاع C12 (مرجع: C12 توزيع رقم {number})" : $"Bon C12 Réintégration (Réf: C12 Distr. N° {number})",
            SourceUnitId = DocumentView.First(doc.SourceUnitId) ?? DefaultAccountingUnitIdAfterLoad(),
            TargetUnitId = beneficiaryUnitId,
            PersonnelId = beneficiaryPersonId,
            MovementKind = "restitution",
            MovementReason = isAr ? $"استرجاع العتاد المسلم بموجب سند C12 رقم {number}" : $"Réintégration du matériel distribué selon le C12 N° {number}",
            CloneFromDocumentId = doc.Id,
            EquipmentIds = doc.Items.Select(i => i.EquipmentId).Where(id => !string.IsNullOrEmpty(id)).Distinct().Cast<string>().ToList(),
            EquipmentComponentsSelection = ComponentSelection(doc),
            EquipmentReturnStates = doc.Items.Select(i => i.EquipmentId).Where(id => !string.IsNullOrEmpty(id)).Distinct()
                .ToDictionary(id => id!, _ => "Functional"),
            // Tout le C12 est repris : matériel et consommables (dans la limite de la dotation restante).
            ConsumableQuantities = ConsumableQuantities(doc),
            Notes = isAr ? $"استرجاع العتاد المسلم بموجب سند التوزيع C12 رقم {number}." : $"Réintégration du matériel affecté sous le C12 N° {number}.",
        };
        // Le matériel restitué est l'attribution courante : les références sont rechargées.
        return OpenFormAsync(new DocumentFormSeed { Form = form, SourceDistribution = doc }, reloadReferences: true);
    }

    private async Task CreateRestitutionFromPreviewAsync(DocumentRow doc)
    {
        previewDoc = null;
        await CreateRestitutionFromC12Async(doc);
    }

    private void CloseForm() => formSeed = null;

    private async Task OnFormSaved(DocumentActionResult result)
    {
        ShowToast("success", result.Message);
        formSeed = null;
        referencesStale = true;
        page = 1;
        await LoadDocumentsAsync();
        if (!string.IsNullOrEmpty(result.Id))
        {
            try
            {
                var created = await Dispatcher.QueryAsync(new GetDocumentQuery(result.Id));
                if (created is not null) previewDoc = created;
            }
            catch (Exception)
            {
                // L'aperçu reste disponible depuis la liste.
            }
        }
    }

    private void OnFormError(string message) => ShowToast("error", message);

    private void OnReordered(IReadOnlyList<DocumentItem> items)
    {
        if (previewDoc is null) return;
        previewDoc.Items = items;
        var row = documents.FirstOrDefault(d => d.Id == previewDoc.Id);
        if (row is not null && !ReferenceEquals(row, previewDoc)) row.Items = items;
    }

    // ------------------------------------------------------------------ affichage

    private string UnitOption(UnitDto unit) =>
        (string.IsNullOrEmpty(unit.Code) ? "" : $"[{unit.Code}] ") + (isAr ? DocumentView.First(unit.NameAr, unit.Name) : DocumentView.First(unit.NameFr, unit.Name));

    private static bool IsReplaced(DocumentRow doc) =>
        doc.Status == "Cancelled" && (doc.Notes ?? "").Contains(DocumentEngine.ReplacedMark, StringComparison.Ordinal);

    private static bool IsRestitutionRow(DocumentRow doc) =>
        doc.MovementKind == "restitution" || doc.Snapshot["movement_kind"] == "restitution" || DocumentSnapshot.IsRestitutionTitle(doc.Title);

    private static bool IsConsumablesC12(DocumentRow doc) =>
        Regex.IsMatch(DocumentView.First(doc.CancelledOriginalNumber, doc.Number) ?? "", @"^C12C(?=[\s-])", RegexOptions.IgnoreCase);

    private static bool IsEntryDirection(string? direction) =>
        (direction ?? "").Contains("entrée", StringComparison.OrdinalIgnoreCase) || (direction ?? "").Contains("دخول");
}
