using GEMI.Modules.Organisation.Core.Features.Settings;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace GEMI.Modules.Organisation.Web.Components;

public partial class SettingsPage
{
    /// <summary>Onglet initial (?tab=…), « structures » par défaut.</summary>
    [Parameter] public string? InitialTab { get; set; }

    private sealed record TabInfo(string Id, string Label, string Icon);

    private sealed record TreeNode(StructureRow Item, int Depth, bool HasChildren, bool IsCollapsed, int ChildrenCount);

    private static readonly SettingsPageData Empty = new(new OrganizationProfileForm(), [], [], [], [], [], [], []);

    private SettingsPageData data = Empty;
    private OrganizationProfileForm org = new();
    private string activeTab = "structures";
    private bool loading = true;
    private bool saving;
    private string feedbackType = "";
    private string feedbackMessage = "";
    private int feedbackVersion;

    private string structureSearch = "";
    private bool showArchivedStructures;
    private readonly HashSet<string> collapsed = [];

    private string personnelSearch = "";
    private string personnelStructureFilter = "";
    private string personnelRoleFilter = "";

    private string categorySubTab = "equipment";
    private string categorySearch = "";

    private bool showStructureModal, showPersonModal, showDossier, loadingDossier, showWarehouseModal,
        showCategoryModal, showConsumableModal, showRankModal, showImport, showExportModal;
    private StructureForm structureForm = new();
    private PersonForm personForm = new();
    private WarehouseForm warehouseForm = new();
    private CategoryForm categoryForm = new();
    private ConsumableCategoryForm consumableForm = new();
    private RankForm rankForm = new();
    private PersonRow? selectedPerson;
    private PersonDossier dossier = new([], [], []);

    private bool IsAdmin => CurrentUser.IsAdmin();

    private string Tr(string fr, string ar) => L.Tr(fr, ar);

    private static string First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";

    private IReadOnlyList<TabInfo> Tabs =>
    [
        new("structures", Tr("Structures et services", "الهياكل والمصالح"), "Layers"),
        new("personnel", Tr("Personnel & Dossiers", "الأفراد والملفات"), "Users"),
        new("organization", Tr("Identité de l’installation", "هوية المؤسسة والمصلحة"), "Building2"),
        new("warehouses", Tr("Magasins & Emplacements", "المخازن وأماكن الحفظ"), "Warehouse"),
        new("categories", Tr("Catégories de matériel", "أصناف العتاد والمستهلكات"), "Tag"),
        new("ranks", Tr("Grades militaires", "الرتب العسكرية"), "Award"),
        .. (IsAdmin ? new[] { new TabInfo("sqlserver", Tr("SQL Server & synchronisation", "SQL Server والمزامنة"), "Database") } : []),
    ];

    protected override async Task OnInitializedAsync()
    {
        activeTab = string.IsNullOrEmpty(InitialTab) ? "structures" : InitialTab;
        DataChanges.Changed += OnDataChanged;
        await LoadAsync();
    }

    private void OnDataChanged(string _) => InvokeAsync(async () =>
    {
        // Rafraîchit les compteurs quand un autre utilisateur modifie les données (ex-visibilitychange).
        if (!saving) await LoadAsync(keepOrganization: true);
    });

    public void Dispose() => DataChanges.Changed -= OnDataChanged;

    private Task LoadAsync() => LoadAsync(keepOrganization: false);

    private async Task LoadAsync(bool keepOrganization)
    {
        loading = true;
        try
        {
            data = await Dispatcher.QueryAsync(new GetSettingsPageQuery(IsAdmin));
            if (!keepOrganization) org = data.Organization;
        }
        catch (Exception)
        {
            ShowToast("error", Tr("Échec du chargement des paramètres", "تعذر تحميل الإعدادات من الخادم"));
        }
        finally
        {
            loading = false;
            StateHasChanged();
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

    /// <summary>Exécute une action et affiche son erreur métier comme le faisait le catch des pages React.</summary>
    private async Task<bool> RunAsync(Func<Task> action, bool useSaving = true)
    {
        if (useSaving) saving = true;
        try
        {
            await action();
            return true;
        }
        catch (BusinessRuleException ex)
        {
            ShowToast("error", ex.Message);
            return false;
        }
        catch (Exception)
        {
            ShowToast("error", Tr("Une erreur est survenue. Réessayez.", "حدث خطأ أثناء حفظ الإعدادات"));
            return false;
        }
        finally
        {
            if (useSaving) saving = false;
        }
    }

    private async Task<bool> AskAsync(string fr, string ar) =>
        await Confirm.AskAsync(new ConfirmRequest(Message: Tr(fr, ar), Tone: "danger"));

    // ---- Identité ----

    private async Task SaveOrgAsync() =>
        await RunAsync(async () =>
        {
            org = await Dispatcher.SendAsync(new UpdateProfileCommand(org));
            ShowToast("success", Tr("Identité de l’installation enregistrée", "تم حفظ بيانات المؤسسة بنجاح"));
        });

    // ---- Structures ----

    private string NameOf(StructureRow item) =>
        L.IsAr ? First(item.NameAr, item.Name, item.NameFr) : First(item.NameFr, item.Name, item.NameAr);

    private List<StructureRow> FilteredStructures
    {
        get
        {
            var visible = data.Structures.Where(s => showArchivedStructures || s.IsActive);
            var q = structureSearch.Trim().ToLowerInvariant();
            if (q == "") return visible.ToList();
            return visible.Where(s =>
                s.Code.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                First(s.NameFr, s.Name).Contains(q, StringComparison.OrdinalIgnoreCase) ||
                (s.NameAr ?? "").Contains(q, StringComparison.OrdinalIgnoreCase)).ToList();
        }
    }

    private List<TreeNode> StructureTree
    {
        get
        {
            var filtered = FilteredStructures;
            if (structureSearch.Trim() != "") return filtered.Select(s => new TreeNode(s, 0, false, false, 0)).ToList();
            var ids = filtered.Select(s => s.Id).ToHashSet();
            var children = filtered.Where(s => s.ParentId is not null && ids.Contains(s.ParentId))
                .GroupBy(s => s.ParentId!).ToDictionary(g => g.Key, g => g.ToList());
            var roots = filtered.Where(s => s.ParentId is null || !ids.Contains(s.ParentId));
            var flat = new List<TreeNode>();
            void Traverse(StructureRow node, int depth, bool visible)
            {
                var kids = children.GetValueOrDefault(node.Id) ?? [];
                var isCollapsed = collapsed.Contains(node.Id);
                if (visible) flat.Add(new TreeNode(node, depth, kids.Count > 0, isCollapsed, kids.Count));
                foreach (var child in kids) Traverse(child, depth + 1, visible && !isCollapsed);
            }
            foreach (var root in roots) Traverse(root, 0, true);
            return flat;
        }
    }

    private void Toggle(string id)
    {
        if (!collapsed.Remove(id)) collapsed.Add(id);
    }

    private void CollapseAll()
    {
        collapsed.Clear();
        foreach (var s in data.Structures.Where(s => data.Structures.Any(c => c.ParentId == s.Id))) collapsed.Add(s.Id);
    }

    private void OpenStructure(StructureForm form)
    {
        structureForm = form;
        showStructureModal = true;
    }

    private void EditStructure(StructureRow item) => OpenStructure(new StructureForm
    {
        Id = item.Id,
        Code = item.Code,
        NameFr = item.NameFr,
        NameAr = item.NameAr,
        ParentId = item.ParentId ?? "",
        ResponsiblePersonId = item.ResponsiblePersonId ?? "",
        Observations = item.Observations,
        IsAccountingEntity = item.IsAccountingEntity,
        IsActive = item.IsActive,
    });

    private async Task SaveStructureAsync()
    {
        SettingsResult? result = null;
        if (await RunAsync(async () => result = await Dispatcher.SendAsync(new SaveStructureCommand(structureForm))))
        {
            ShowToast("success", result!.Message);
            showStructureModal = false;
            structureForm = new StructureForm();
            await LoadAsync(keepOrganization: true);
        }
    }

    private async Task ArchiveStructureAsync(string id)
    {
        if (!await AskAsync("Voulez-vous archiver cette structure ?", "هل أنت متأكد من أرشفة هذا الهيكل؟")) return;
        SettingsResult? result = null;
        if (await RunAsync(async () => result = await Dispatcher.SendAsync(new ArchiveStructureCommand(id)), useSaving: false))
        {
            ShowToast("success", result!.Message);
            await LoadAsync(keepOrganization: true);
        }
    }

    // ---- Import / export ----

    private void OpenImport() => showImport = true;

    private async Task OnImportedAsync(string message)
    {
        showImport = false;
        ShowToast("success", message);
        await LoadAsync(keepOrganization: true);
    }

    private async Task PrintAsync()
    {
        showExportModal = false;
        StateHasChanged();
        await Task.Delay(250);
        await JS.InvokeVoidAsync("gemi.print");
    }

    // ---- Personnel ----

    private List<PersonRow> FilteredPersonnel
    {
        get
        {
            var q = personnelSearch.Trim().ToLowerInvariant();
            return data.Personnel.Where(p =>
            {
                if (personnelStructureFilter != "" && p.OrganizationalUnitId != personnelStructureFilter) return false;
                if (personnelRoleFilter == "head" && !p.IsUnitHead) return false;
                if (personnelRoleFilter == "member" && p.IsUnitHead) return false;
                if (q == "") return true;
                string?[] terms = [p.Matricule, p.LastName, p.FirstName, p.FullNameAr, p.RankLabelAr, p.RankLabelFr, p.RankTitle, p.StructureNameAr, p.StructureNameFr];
                return terms.Any(t => (t ?? "").Contains(q, StringComparison.OrdinalIgnoreCase));
            }).ToList();
        }
    }

    private void OpenPerson(PersonForm form)
    {
        personForm = form;
        showPersonModal = true;
    }

    private void EditPerson(PersonRow item) => OpenPerson(new PersonForm
    {
        Id = item.Id,
        Matricule = item.Matricule,
        LastName = item.LastName,
        FirstName = item.FirstName,
        FullNameAr = item.FullNameAr,
        RankId = item.RankId ?? "",
        RankTitle = First(item.RankTitle, item.RankLabelAr),
        IsUnitHead = item.IsUnitHead,
        OrganizationalUnitId = item.OrganizationalUnitId ?? "",
        Status = item.Status,
        AssignmentDate = item.AssignmentDate,
        Observations = item.Observations,
        ExpectedUpdatedAt = item.UpdatedAt,
    });

    private async Task SavePersonAsync()
    {
        SettingsResult? result = null;
        if (await RunAsync(async () => result = await Dispatcher.SendAsync(new SavePersonnelCommand(personForm))))
        {
            ShowToast("success", result!.Message);
            showPersonModal = false;
            personForm = new PersonForm();
            await LoadAsync(keepOrganization: true);
        }
    }

    private async Task ArchivePersonAsync(string id)
    {
        if (!await AskAsync("Voulez-vous archiver ce personnel ?", "هل أنت متأكد من أرشفة هذا الفرد؟")) return;
        SettingsResult? result = null;
        if (await RunAsync(async () => result = await Dispatcher.SendAsync(new ArchivePersonnelCommand(id)), useSaving: false))
        {
            ShowToast("success", result!.Message);
            await LoadAsync(keepOrganization: true);
        }
    }

    private async Task ShowDossierAsync(PersonRow person)
    {
        selectedPerson = person;
        showDossier = true;
        loadingDossier = true;
        dossier = new PersonDossier([], [], []);
        try
        {
            dossier = await Dispatcher.QueryAsync(new GetPersonDossierQuery(person.Id));
        }
        catch (Exception)
        {
            ShowToast("error", Tr("Erreur de chargement du dossier", "تعذر تحميل ملف الفرد"));
        }
        finally
        {
            loadingDossier = false;
        }
    }

    // ---- Magasins ----

    private void NewWarehouse()
    {
        var defaultUnit = data.Structures.FirstOrDefault(u => u.Code == "C.I" && u.IsActive)?.Id
            ?? data.Structures.FirstOrDefault(u => u.IsAccountingEntity && u.ParentId is not null && u.IsActive)?.Id ?? "";
        warehouseForm = new WarehouseForm { OrganizationalUnitId = defaultUnit };
        showWarehouseModal = true;
    }

    private void EditWarehouse(WarehouseRow w)
    {
        warehouseForm = new WarehouseForm { Id = w.Id, Code = w.Code, NameAr = First(w.NameAr, w.Name), NameFr = w.NameFr ?? "", OrganizationalUnitId = w.OrganizationalUnitId };
        showWarehouseModal = true;
    }

    private async Task SaveWarehouseAsync()
    {
        WarehouseSaveResult? result = null;
        var ok = await RunAsync(async () =>
        {
            result = await Dispatcher.SendAsync(new SaveWarehouseCommand(warehouseForm));
            if (result.RequiresConfirmation)
            {
                saving = false;
                var confirmed = await Confirm.AskAsync(new ConfirmRequest(
                    Title: Tr("Confirmer le transfert ?", "هل تؤكد نقل المسؤولية؟"),
                    Message: result.Message,
                    Details: [$"{Tr("Équipements concernés", "قطع العتاد المعنية")} : {result.AffectedEquipmentCount}"],
                    Tone: "danger",
                    ConfirmLabel: Tr("Confirmer le transfert", "تأكيد النقل")));
                if (!confirmed)
                {
                    result = null;
                    return;
                }
                saving = true;
                result = await Dispatcher.SendAsync(new SaveWarehouseCommand(warehouseForm, true, result.PreviousUnitId, result.AffectedEquipmentCount));
                if (result.RequiresConfirmation) throw new BusinessRuleException(result.Message, 409);
            }
        });
        if (ok && result is not null)
        {
            ShowToast("success", result.Message);
            showWarehouseModal = false;
            await LoadAsync(keepOrganization: true);
        }
    }

    private async Task DeleteWarehouseAsync(string id)
    {
        if (!await AskAsync("Voulez-vous supprimer ce magasin ?", "هل أنت متأكد من حذف هذا المخزن؟")) return;
        await SimpleAsync(() => Dispatcher.SendAsync(new DeleteWarehouseCommand(id)));
    }

    /// <summary>Action sans formulaire : message du serveur puis rechargement.</summary>
    private async Task SimpleAsync(Func<Task<SettingsResult>> action)
    {
        SettingsResult? result = null;
        if (await RunAsync(async () => result = await action(), useSaving: false))
        {
            ShowToast("success", result!.Message);
            await LoadAsync(keepOrganization: true);
        }
    }

    /// <summary>Enregistrement depuis une fenêtre : la ferme et recharge en cas de succès.</summary>
    private async Task SaveModalAsync(Func<Task<SettingsResult>> action, Action close)
    {
        SettingsResult? result = null;
        if (await RunAsync(async () => result = await action()))
        {
            ShowToast("success", result!.Message);
            close();
            await LoadAsync(keepOrganization: true);
        }
    }

    // ---- Catégories ----

    private List<CategoryRow> FilteredCategories
    {
        get
        {
            var q = categorySearch.Trim();
            if (q == "") return data.Categories.ToList();
            return data.Categories.Where(c => new[] { c.Code, c.Name, c.NameAr, c.NameFr }
                .Any(v => (v ?? "").Contains(q, StringComparison.OrdinalIgnoreCase))).ToList();
        }
    }

    private List<ConsumableCategoryRow> FilteredConsumableCategories
    {
        get
        {
            var q = categorySearch.Trim();
            if (q == "") return data.ConsumableCategories.ToList();
            return data.ConsumableCategories.Where(c => new[] { c.Code, c.NameAr, c.NameFr, c.Description }
                .Any(v => (v ?? "").Contains(q, StringComparison.OrdinalIgnoreCase))).ToList();
        }
    }

    private void EditCategory(CategoryRow c)
    {
        categoryForm = new CategoryForm
        {
            Id = c.Id, Code = c.Code, NameAr = First(c.NameAr, c.Name), NameFr = c.NameFr ?? "",
            RequiresInventoryNumber = c.RequiresInventoryNumber, RequiresSerialNumber = c.RequiresSerialNumber,
        };
        showCategoryModal = true;
    }

    private Task SaveCategoryAsync() =>
        SaveModalAsync(() => Dispatcher.SendAsync(new SaveCategoryCommand(categoryForm)), () => showCategoryModal = false);

    private async Task DeleteCategoryAsync(string id)
    {
        if (!await AskAsync("Voulez-vous supprimer cette catégorie ?", "هل أنت متأكد من حذف هذا الصنف؟")) return;
        await SimpleAsync(() => Dispatcher.SendAsync(new DeleteCategoryCommand(id)));
    }

    private void EditConsumableCategory(ConsumableCategoryRow c)
    {
        consumableForm = new ConsumableCategoryForm { Id = c.Id, Code = c.Code, NameAr = c.NameAr, NameFr = c.NameFr ?? "", Description = c.Description ?? "" };
        showConsumableModal = true;
    }

    private Task SaveConsumableCategoryAsync() =>
        SaveModalAsync(() => Dispatcher.SendAsync(new SaveConsumableCategoryCommand(consumableForm)), () => showConsumableModal = false);

    private async Task DeleteConsumableCategoryAsync(string id)
    {
        if (!await AskAsync("Voulez-vous supprimer cette catégorie de consommable ?", "هل أنت متأكد من حذف صنف المستهلكات هذا؟")) return;
        await SimpleAsync(() => Dispatcher.SendAsync(new DeleteConsumableCategoryCommand(id)));
    }

    // ---- Grades ----

    private string RankTone(string? category) => category switch
    {
        "OFFICER" => "bg-amber-100 text-amber-800",
        "NCO" => "bg-blue-100 text-blue-800",
        "CIVILIAN" => "bg-purple-100 text-purple-800",
        _ => "bg-slate-100 text-slate-700",
    };

    private string RankCategoryLabel(string? category) => category switch
    {
        "OFFICER" => Tr("Officier", "ضباط"),
        "NCO" => Tr("Sous-officier", "ضباط صف"),
        "CIVILIAN" => Tr("Civil assimilé", "مستخدم مدني"),
        _ => Tr("Homme du rang", "رتباء وجنود"),
    };

    private void EditRank(RankRow r)
    {
        rankForm = new RankForm { Id = r.Id, Code = r.Code, LabelAr = r.LabelAr, LabelFr = r.LabelFr ?? "", Category = r.Category ?? "OFFICER", SortOrder = r.SortOrder, IsActive = r.IsActive };
        showRankModal = true;
    }

    private Task SaveRankAsync() =>
        SaveModalAsync(() => Dispatcher.SendAsync(new SaveRankCommand(rankForm)), () => showRankModal = false);

    private async Task DeleteRankAsync(string id)
    {
        if (!await AskAsync("Voulez-vous supprimer ce grade ?", "هل أنت متأكد من حذف هذه الرتبة؟")) return;
        await SimpleAsync(() => Dispatcher.SendAsync(new DeleteRankCommand(id)));
    }
}
