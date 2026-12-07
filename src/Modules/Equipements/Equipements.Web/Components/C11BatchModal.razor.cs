using System.Text.RegularExpressions;
using GEMI.Modules.Equipements.Core.Features.Entry;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Catalog;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;

namespace GEMI.Modules.Equipements.Web.Components;

public partial class C11BatchModal
{
    private const string FieldClass = "w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-950 outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100";
    private const string LabelClass = "mb-1.5 block text-sm font-black text-slate-900";

    [Parameter] public IReadOnlyList<CategoryRef> Categories { get; set; } = [];
    [Parameter] public IReadOnlyList<UnitOption> Units { get; set; } = [];
    [Parameter] public IReadOnlyList<LocationOption> Locations { get; set; } = [];
    /// <summary>Matériel dupliqué (« Dupliquer ») : ses spécifications servent de modèle.</summary>
    [Parameter] public EquipmentListItem? ClonedSource { get; set; }
    /// <summary>Duplication « même lot » : reprend aussi les données du bordereau C11 d'origine.</summary>
    [Parameter] public bool KeepLot { get; set; } = true;
    [Parameter] public bool Submitting { get; set; }
    [Parameter] public EventCallback OnClose { get; set; }
    [Parameter] public EventCallback<CreateC11BatchCommand> OnSubmit { get; set; }

    private sealed class ComponentTemplateDraft
    {
        public string Id { get; init; } = Guid.NewGuid().ToString();
        public string ComponentType { get; set; } = "OTHER";
        public string CategoryId { get; set; } = "";
        public string Designation { get; set; } = "";
        public string Brand { get; set; } = "";
        public string Model { get; set; } = "";
        public string Notes { get; set; } = "";
        public string SerialPaste { get; set; } = "";

        public ComponentTemplateDraft Copy() => new()
        {
            ComponentType = ComponentType, CategoryId = CategoryId, Designation = Designation,
            Brand = Brand, Model = Model, Notes = Notes,
        };
    }

    private sealed class UnitDraft
    {
        public string Id { get; } = Guid.NewGuid().ToString();
        public string InventoryNumber { get; set; } = "";
        public string SerialNumber { get; set; } = "";
        /// <summary>N° de série de chaque composant, par identifiant de modèle de composant.</summary>
        public Dictionary<string, string> ComponentSerials { get; } = [];
    }

    private sealed class GroupDraft
    {
        public string Id { get; } = Guid.NewGuid().ToString();
        public string CategoryId { get; set; } = "";
        public string Brand { get; set; } = "";
        public string Model { get; set; } = "";
        public string Designation { get; set; } = "";
        public Dictionary<string, string> Metadata { get; set; } = [];
        public string Notes { get; set; } = "";
        public string SerialPaste { get; set; } = "";
        public List<ComponentTemplateDraft> ComponentTemplates { get; set; } = [];
        public List<UnitDraft> Units { get; set; } = [];
    }

    private sealed class Draft
    {
        public string CategoryId { get; set; } = "";
        public string Brand { get; set; } = "";
        public string Model { get; set; } = "";
        public string Designation { get; set; } = "";
        public Dictionary<string, string> Metadata { get; set; } = [];
        public string Notes { get; set; } = "";
        public string CompositionProfile { get; set; } = "STANDALONE";
        public List<ComponentTemplateDraft> ComponentTemplates { get; set; } = [];
    }

    private C11SharedForm shared = new();
    private Draft draft = new();
    private int quantity = 1;
    private readonly List<GroupDraft> groups = [];
    private bool copyTemplateDocument = true;
    private bool manualDesignation;
    private string error = "";
    private IReadOnlyList<EquipmentListItem> catalogItems = [];
    private int templateSelectVersion;
    private int draftVersion;

    private bool isAr => L.IsAr;
    private int TotalItems => groups.Sum(g => g.Units.Count);

    private IReadOnlyList<MetadataField> DraftMetadataFields
    {
        get
        {
            var category = Categories.FirstOrDefault(c => c.Id == draft.CategoryId);
            return category is null ? [] : EquipmentCatalog.MetadataFieldsFor(category.Code, category.MetadataSchema);
        }
    }

    private string InventoryYear
    {
        get
        {
            var value = shared.DocumentDate?.Length >= 4 ? shared.DocumentDate[..4] : "";
            return Regex.IsMatch(value, @"^\d{4}$") ? value : DateTime.Today.Year.ToString();
        }
    }

    private bool initialized;

    protected override async Task OnInitializedAsync()
    {
        // Catalogue complet (modèles de spécifications et numéros d'inventaire déjà utilisés).
        var result = await Dispatcher.QueryAsync(new GetEquipmentListQuery(new EquipmentFilter()));
        catalogItems = result.Items;
    }

    /// <summary>
    /// Les valeurs par défaut sont posées dès que les référentiels sont là : ouverte par ?action=new_c11,
    /// la fenêtre peut s'afficher avant leur chargement (useEffect sur units / categories de l'original).
    /// </summary>
    protected override async Task OnParametersSetAsync()
    {
        if (initialized || Units.Count == 0 || Categories.Count == 0) return;
        initialized = true;
        await InitializeFormAsync();
    }

    private async Task InitializeFormAsync()
    {
        var source = ClonedSource;
        var keep = source is not null && KeepLot;
        var defaults = await Dispatcher.QueryAsync(new GetC11DefaultsQuery(Units));
        // initialShared : les structures de l'élément dupliqué sont conservées, sinon DCNSI → établissement.
        shared = new C11SharedForm
        {
            DocumentNumber = keep ? source!.C11Number ?? "" : "",
            MovementOrderNumber = keep ? source!.C11MovementOrderNumber ?? "" : "",
            MovementOrderDate = keep ? source!.C11MovementOrderDate ?? "" : "",
            EquipmentPlanYear = keep && !string.IsNullOrEmpty(source!.C11EquipmentPlanYear) ? source.C11EquipmentPlanYear : DateTime.Today.Year.ToString(),
            DocumentDate = keep && source!.C11Date is { } date ? date.ToString("yyyy-MM-dd") : DateTime.Today.ToString("yyyy-MM-dd"),
            ExitVoucherNumber = keep ? source!.C11ExitVoucherNumber ?? "" : "",
            ExitVoucherDate = keep ? source!.C11ExitVoucherDate ?? "" : "",
            IsOutOfPlan = keep && source!.C11IsOutOfPlan == true,
            AccountingUnitId = source is not null && !string.IsNullOrEmpty(source.AccountingUnitId) ? source.AccountingUnitId : defaults.SupplierUnitId,
            CustodianUnitId = source is not null && !string.IsNullOrEmpty(source.CustodianUnitId) ? source.CustodianUnitId : defaults.BeneficiaryUnitId,
            LocationId = !string.IsNullOrEmpty(source?.LocationId) ? source.LocationId : Locations.FirstOrDefault()?.Id ?? "",
            Notes = source?.Notes ?? "",
        };
        draft = source is not null ? DraftFrom(source) : InitialDraft();
        manualDesignation = source is not null && !string.IsNullOrEmpty(source.Designation);
        draftVersion++;
    }

    private Draft InitialDraft()
    {
        var category = Categories.FirstOrDefault();
        var profile = EquipmentCatalog.DefaultCompositionProfile(category);
        return new Draft
        {
            CategoryId = category?.Id ?? "",
            Designation = EquipmentCatalog.ComposeDesignation(category, "", ""),
            CompositionProfile = profile,
            ComponentTemplates = TemplatesFor(profile, "", ""),
        };
    }

    /// <summary>initialDraft / selectTemplate : reprend les spécifications d'un matériel existant.</summary>
    private Draft DraftFrom(EquipmentListItem equipment)
    {
        var saved = equipment.Components;
        var category = Categories.FirstOrDefault(c => c.Id == equipment.CategoryId) ?? Categories.FirstOrDefault();
        var profile = saved.Count > 0 ? "CUSTOM" : EquipmentCatalog.DefaultCompositionProfile(category);
        var metadata = EquipmentCatalog.ParseJsonObject(equipment.MetadataJson)
            .ToDictionary(p => p.Key, p => EquipmentCatalog.MetadataText(p.Value));
        return new Draft
        {
            CategoryId = category?.Id ?? "",
            Brand = equipment.Brand ?? "",
            Model = equipment.Model ?? "",
            Designation = !string.IsNullOrEmpty(equipment.Designation)
                ? equipment.Designation
                : EquipmentCatalog.ComposeDesignation(category, equipment.Brand, equipment.Model),
            Metadata = metadata,
            Notes = equipment.Notes ?? "",
            CompositionProfile = profile,
            ComponentTemplates = saved.Count > 0
                ? saved.Select(c => new ComponentTemplateDraft
                {
                    ComponentType = c.ComponentType ?? "OTHER",
                    CategoryId = c.CategoryId ?? "",
                    Designation = c.Designation ?? "",
                    Brand = c.Brand ?? "",
                    Model = c.Model ?? "",
                    Notes = c.Notes ?? "",
                }).ToList()
                : TemplatesFor(profile, equipment.Brand, equipment.Model),
        };
    }

    private List<ComponentTemplateDraft> TemplatesFor(string profile, string? brand, string? model) =>
        EquipmentCatalog.ComponentTemplatesForProfile(profile, brand, model, L.Language, Categories)
            .Select(t => new ComponentTemplateDraft
            {
                ComponentType = t.ComponentType,
                CategoryId = t.CategoryId ?? "",
                Designation = t.Designation,
                Brand = t.Brand,
                Model = t.Model,
            })
            .ToList();

    private string RecomposeDesignation() =>
        EquipmentCatalog.ComposeDesignation(Categories.FirstOrDefault(c => c.Id == draft.CategoryId), draft.Brand, draft.Model);

    private void RecomposeDraftDesignation()
    {
        draft.Designation = RecomposeDesignation();
        manualDesignation = false;
    }

    /// <summary>updateDraftIdentity : la marque et le modèle suivent sur l'unité centrale tant qu'elle n'a pas été modifiée.</summary>
    private void UpdateDraftIdentity(string? brand = null, string? model = null)
    {
        foreach (var component in draft.ComponentTemplates.Where(c => c.ComponentType == "SYSTEM_UNIT"))
        {
            if (brand is not null && (component.Brand.Length == 0 || component.Brand == draft.Brand)) component.Brand = brand;
            if (model is not null && (component.Model.Length == 0 || component.Model == draft.Model)) component.Model = model;
        }
        if (brand is not null) draft.Brand = brand;
        if (model is not null) draft.Model = model;
        if (!manualDesignation) draft.Designation = RecomposeDesignation();
    }

    private void ChangeDraftCategory(ChangeEventArgs e)
    {
        draft.CategoryId = e.Value?.ToString() ?? "";
        var category = Categories.FirstOrDefault(c => c.Id == draft.CategoryId);
        draft.Metadata = [];
        draft.CompositionProfile = EquipmentCatalog.DefaultCompositionProfile(category);
        draft.ComponentTemplates = TemplatesFor(draft.CompositionProfile, draft.Brand, draft.Model);
        if (!manualDesignation) draft.Designation = RecomposeDesignation();
        draftVersion++;
    }

    private void ChangeDraftProfile(ChangeEventArgs e)
    {
        draft.CompositionProfile = e.Value?.ToString() ?? "";
        draft.ComponentTemplates = TemplatesFor(draft.CompositionProfile, draft.Brand, draft.Model);
    }

    private void ToggleOutOfPlan(ChangeEventArgs e)
    {
        shared.IsOutOfPlan = e.Value is true;
        if (shared.IsOutOfPlan)
        {
            shared.MovementOrderNumber = "";
            shared.MovementOrderDate = "";
        }
    }

    /// <summary>Le N° de bon de sortie suit l'O.M tant qu'il est vide ou identique.</summary>
    private void UpdateMovementOrderNumber(ChangeEventArgs e)
    {
        var value = e.Value?.ToString() ?? "";
        if (shared.ExitVoucherNumber.Length == 0 || shared.ExitVoucherNumber == shared.MovementOrderNumber) shared.ExitVoucherNumber = value;
        shared.MovementOrderNumber = value;
    }

    private List<string> NextInventoryNumbers(int count)
    {
        var used = catalogItems.Select(i => i.InventoryNumber)
            .Concat(groups.SelectMany(g => g.Units.Select(u => u.InventoryNumber)))
            .ToList();
        var numbers = new List<string>();
        var cursor = $"INV-{InventoryYear}-0000";
        for (var index = 0; index < count; index++)
        {
            cursor = EquipmentCatalog.SuggestNextInventoryNumber(cursor, used.Concat(numbers));
            numbers.Add(cursor);
        }
        return numbers;
    }

    private void AddGroup()
    {
        var count = Math.Min(200, Math.Max(1, quantity));
        if (draft.CategoryId.Length == 0)
        {
            error = "اختر صنف العتاد قبل إضافة المجموعة.";
            return;
        }
        var designation = draft.Designation.Trim();
        if (designation.Length == 0) designation = RecomposeDesignation();
        if (designation.Length == 0)
        {
            error = "أدخل العلامة أو النموذج أو تسمية العتاد.";
            return;
        }
        var templates = draft.ComponentTemplates.Select(t => t.Copy()).ToList();
        groups.Add(new GroupDraft
        {
            CategoryId = draft.CategoryId,
            Brand = draft.Brand,
            Model = draft.Model,
            Designation = designation,
            Metadata = new Dictionary<string, string>(draft.Metadata),
            Notes = draft.Notes,
            ComponentTemplates = templates,
            Units = NextInventoryNumbers(count).Select(n => new UnitDraft { InventoryNumber = n }).ToList(),
        });
        error = "";
    }

    private void AddGroupComponent(GroupDraft group)
    {
        group.ComponentTemplates.Add(new ComponentTemplateDraft
        {
            ComponentType = "OTHER",
            CategoryId = EquipmentCatalog.DefaultCategoryForComponentType("OTHER", Categories)?.Id ?? "",
            Designation = isAr ? "مكوّن آخر" : "Autre composant",
        });
    }

    private static void RemoveGroupComponent(GroupDraft group, ComponentTemplateDraft template)
    {
        group.ComponentTemplates.Remove(template);
        foreach (var unit in group.Units) unit.ComponentSerials.Remove(template.Id);
    }

    private void ChangeComponentType(ComponentTemplateDraft template, string? type)
    {
        type ??= "OTHER";
        var autoCategory = EquipmentCatalog.DefaultCategoryForComponentType(type, Categories);
        template.ComponentType = type;
        template.CategoryId = autoCategory?.Id ?? template.CategoryId;
        if (template.Designation is "مكوّن آخر" or "Autre composant") template.Designation = EquipmentCatalog.ComponentTypeLabel(type, L.Language);
    }

    private static string[] SplitSerials(string? text) =>
        Regex.Split(text ?? "", @"[\n;\t]+").Select(v => v.Trim()).Where(v => v.Length > 0).ToArray();

    private static void ApplySerialPaste(GroupDraft group)
    {
        var serials = SplitSerials(group.SerialPaste);
        for (var i = 0; i < group.Units.Count && i < serials.Length; i++) group.Units[i].SerialNumber = serials[i];
    }

    private static void ApplyComponentSerialPaste(GroupDraft group, ComponentTemplateDraft template)
    {
        var serials = SplitSerials(template.SerialPaste);
        for (var i = 0; i < group.Units.Count && i < serials.Length; i++) group.Units[i].ComponentSerials[template.Id] = serials[i];
    }

    private void SelectTemplate(ChangeEventArgs e)
    {
        var equipment = catalogItems.FirstOrDefault(i => i.Id == e.Value?.ToString());
        templateSelectVersion++;
        if (equipment is null) return;
        draft = DraftFrom(equipment);
        draftVersion++;
        manualDesignation = true;
        if (copyTemplateDocument)
        {
            shared.MovementOrderNumber = Or(equipment.C11MovementOrderNumber, shared.MovementOrderNumber);
            shared.MovementOrderDate = Or(equipment.C11MovementOrderDate, shared.MovementOrderDate);
            shared.EquipmentPlanYear = Or(equipment.C11EquipmentPlanYear, shared.EquipmentPlanYear);
            shared.DocumentDate = equipment.C11Date is { } date ? date.ToString("yyyy-MM-dd") : shared.DocumentDate;
            shared.ExitVoucherNumber = Or(equipment.C11ExitVoucherNumber, shared.ExitVoucherNumber);
            shared.ExitVoucherDate = Or(equipment.C11ExitVoucherDate, shared.ExitVoucherDate);
            shared.IsOutOfPlan = equipment.C11IsOutOfPlan == true;
        }
    }

    private static string Or(string? value, string fallback) => string.IsNullOrEmpty(value) ? fallback : value;

    private async Task SubmitBatch()
    {
        if (groups.Count == 0)
        {
            error = isAr ? "أضف مجموعة عتاد واحدة على الأقل قبل الحفظ." : "Ajoutez au moins un groupe d’équipements avant d’enregistrer.";
            return;
        }
        var flattened = groups.SelectMany(group => group.Units.Select(unit => new C11ItemForm
        {
            InventoryNumber = unit.InventoryNumber.Trim(),
            SerialNumber = unit.SerialNumber.Trim(),
            CategoryId = group.CategoryId,
            Brand = group.Brand,
            Model = group.Model,
            Designation = group.Designation,
            Metadata = new Dictionary<string, string>(group.Metadata),
            Notes = group.Notes,
            Components = group.ComponentTemplates.Select(template => new ComponentForm
            {
                Id = "",
                ComponentType = template.ComponentType,
                CategoryId = !string.IsNullOrEmpty(template.CategoryId)
                    ? template.CategoryId
                    : EquipmentCatalog.DefaultCategoryForComponentType(template.ComponentType, Categories)?.Id,
                Designation = template.Designation,
                Brand = template.Brand,
                Model = template.Model,
                Notes = template.Notes,
                SerialNumber = unit.ComponentSerials.GetValueOrDefault(template.Id, "").Trim(),
            }).ToList(),
        })).ToList();

        if (flattened.Any(i => i.InventoryNumber.Length == 0))
        {
            error = isAr ? "رقم الجرد مطلوب لكل جهاز." : "Le numéro d’inventaire est requis pour chaque équipement.";
            return;
        }
        var inventories = flattened.Select(i => i.InventoryNumber.ToUpperInvariant()).ToList();
        if (inventories.Distinct().Count() != inventories.Count)
        {
            error = isAr ? "يوجد رقم جرد مكرر داخل القائمة." : "Un numéro d’inventaire en double a été détecté dans la liste.";
            return;
        }
        var serials = flattened.SelectMany(i => new[] { i.SerialNumber }.Concat(i.Components.Select(c => c.SerialNumber)))
            .Select(s => s.ToUpperInvariant()).Where(s => s.Length > 0).ToList();
        if (serials.Distinct().Count() != serials.Count)
        {
            error = isAr ? "يوجد رقم تسلسلي مكرر بين الأجهزة أو مكوّناتها داخل القائمة." : "Un numéro de série en double a été détecté dans la liste.";
            return;
        }
        error = "";
        await OnSubmit.InvokeAsync(new CreateC11BatchCommand(shared, flattened));
    }
}
