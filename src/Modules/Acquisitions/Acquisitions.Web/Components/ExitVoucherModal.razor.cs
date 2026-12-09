using System.Text.RegularExpressions;
using GEMI.Modules.Acquisitions.Core.Features.Orders;
using GEMI.Modules.Equipements.Contracts;
using GEMI.SharedKernel.Catalog;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Forms;
using Microsoft.JSInterop;

namespace GEMI.Modules.Acquisitions.Web.Components;

/// <summary>Étape 3 : bon de sortie, entrée détaillée en magasin (ExitVoucherModal de acquisition-parts.jsx).</summary>
public partial class ExitVoucherModal
{
    [Inject] private IJSRuntime JS { get; set; } = default!;
    [Inject] private GEMI.SharedKernel.Application.IDispatcher Dispatcher { get; set; } = default!;

    private BrandModelChoices? brandModels;
    private BrandModelChoices Choices => brandModels ??= new BrandModelChoices(Dispatcher, message => { error = message; StateHasChanged(); });

    [Parameter, EditorRequired] public AcquisitionOrderRow Order { get; set; } = default!;
    [Parameter, EditorRequired] public AcquisitionReferences References { get; set; } = default!;
    [Parameter] public bool Saving { get; set; }
    [Parameter] public EventCallback OnClose { get; set; }
    [Parameter] public EventCallback<ExitVoucherForm> OnSubmit { get; set; }

    /// <summary>Composant ou accessoire de chaque unité d'une ligne.</summary>
    private sealed class ComponentRow
    {
        public string Key { get; } = AcqUi.NewKey();
        public string ComponentType { get; set; } = "OTHER";
        public string Designation { get; set; } = "";
        public string Brand { get; set; } = "";
        public string Model { get; set; } = "";
        public string? CategoryId { get; set; }
        public bool TracksSerial { get; set; } = true;
        public int Quantity { get; set; } = 1;
    }

    /// <summary>Une unité de la ligne : son N° de série, ceux de ses composants et son N° d'inventaire.</summary>
    private sealed class UnitRow
    {
        public string Key { get; } = AcqUi.NewKey();
        public string SerialNumber { get; set; } = "";
        public string InventoryNumber { get; set; } = "";
        public Dictionary<string, string> ComponentSerials { get; } = [];
    }

    private sealed class LineRow
    {
        public string Key { get; } = AcqUi.NewKey();
        public string LineId { get; set; } = "";
        public string Kind { get; set; } = "equipment";
        public string Designation { get; set; } = "";
        public string CategoryId { get; set; } = "";
        public string Brand { get; set; } = "";
        public string Model { get; set; } = "";
        public int Quantity { get; set; } = 1;
        public string ConsumableId { get; set; } = "";
        public string SerialPaste { get; set; } = "";
        public string PasteTarget { get; set; } = "main";
        public List<UnitRow> Rows { get; set; } = [];
        public string Profile { get; set; } = "SINGLE";
        public List<ComponentRow> Components { get; set; } = [];
        public bool CompositionTouched { get; set; }
    }

    private string voucherNumber = "";
    private string voucherDate = "";
    private string locationId = "";
    private List<LineRow> lines = [];
    private string error = "";
    private List<string> problems = [];
    private HashSet<string> invalidLines = [];
    private string importMessage = "";
    private readonly HashSet<string> selectedExistingIds = [];
    private string existingSearch = "";
    private bool initialized;

    private IReadOnlyList<CategoryRef> Categories => References.Categories;

    private List<LinkedEquipmentRow> RemainingExisting => Order.LinkedEquipment.Where(item => string.IsNullOrEmpty(item.ReceivedAt)).ToList();

    private string Subtitle => L.Tr($"O.M {Order.ReferenceNumber} · C11 {AcqUi.ShortC11(Order.C11Number)}",
        $"أمر التحرك {Order.ReferenceNumber} · سند C11 {AcqUi.ShortC11(Order.C11Number)}");

    protected override void OnParametersSet()
    {
        if (initialized) return;
        initialized = true;
        Choices.Load(References.BrandModels);
        voucherNumber = !string.IsNullOrEmpty(Order.ExitVoucherNumber) ? Order.ExitVoucherNumber : Order.ReferenceNumber;
        voucherDate = AcqUi.Today();
        lines = Order.Lines
            .Select(line => (line, remaining: Math.Max(0, line.Quantity - line.QuantityReceived)))
            .Where(x => x.remaining > 0)
            .Select(x => NewEquipmentLine(x.line.Id, x.line.Designation, (int)x.remaining))
            .ToList();
    }

    // ------------------------------------------------------------------ règles de composition (guessCategoryId, guessProfile…)

    private static List<UnitRow> MakeRows(int count, List<UnitRow>? existing = null)
    {
        var rows = (existing ?? new List<UnitRow>()).Take(count).ToList();
        while (rows.Count < count) rows.Add(new UnitRow());
        return rows;
    }

    /// <summary>L'O.M est rarement détaillé : catégorie (et composition) devinées d'après la désignation.</summary>
    private string? GuessCategoryId(string? designation)
    {
        var text = (designation ?? "").ToLowerInvariant();
        string? ByCode(string code) => Categories.FirstOrDefault(c => string.Equals(c.Code, code, StringComparison.OrdinalIgnoreCase))?.Id;
        if (Regex.IsMatch(text, "portable|laptop|notebook|محمول")) return ByCode("PC-PORT");
        if (Regex.IsMatch(text, @"station|workstation|desktop|pc\b|poste|ordinateur|unité centrale|unite centrale|مكتبي|حاسوب|محطة")) return ByCode("PC-DESK");
        if (Regex.IsMatch(text, "écran|ecran|moniteur|monitor|شاش")) return ByCode("DISPLAYS");
        if (Regex.IsMatch(text, "imprimante|printer|scanner|طابع")) return ByCode("PRINTERS");
        if (Regex.IsMatch(text, "onduleur|ups")) return ByCode("UPS");
        if (Regex.IsMatch(text, "switch|routeur|router|شبك")) return ByCode("NETWORK");
        return null;
    }

    private static string GuessProfile(string? designation, CategoryRef? category)
    {
        var text = (designation ?? "").ToLowerInvariant();
        if (Regex.IsMatch(text, "station|workstation|محطة")) return "WORKSTATION";
        if (Regex.IsMatch(text, "all[- ]?in[- ]?one|aio")) return "ALL_IN_ONE";
        return EquipmentCatalog.DefaultCompositionProfile(category);
    }

    private List<ComponentRow> ComponentsForProfile(string profile, LineRow line) =>
        EquipmentCatalog.ComponentTemplatesForProfile(profile, line.Brand, line.Model, L.IsAr ? "ar" : "fr", Categories)
            .Select(t => new ComponentRow
            {
                ComponentType = t.ComponentType, Designation = t.Designation, Brand = t.Brand, Model = t.Model, CategoryId = t.CategoryId,
                TracksSerial = !EquipmentCatalog.IsSerialLessComponentType(t.ComponentType), Quantity = 1,
            }).ToList();

    private LineRow NewEquipmentLine(string lineId = "", string designation = "", int quantity = 1)
    {
        var categoryId = GuessCategoryId(designation) ?? Categories.FirstOrDefault()?.Id ?? "";
        var category = Categories.FirstOrDefault(c => c.Id == categoryId);
        var line = new LineRow
        {
            LineId = lineId, Kind = "equipment", Designation = designation, CategoryId = categoryId, Quantity = quantity,
            Rows = MakeRows(quantity), Profile = GuessProfile(designation, category),
        };
        line.Components = ComponentsForProfile(line.Profile, line);
        return line;
    }

    private static bool ItemCarriesOwnSerial(IEnumerable<ComponentRow> components) =>
        !components.Any(c => EquipmentCatalog.IsSystemUnitComponent(c.ComponentType));

    /// <summary>
    /// Colonne qui reçoit une liste collée de N° de série : l'appareil lui-même s'il porte son propre numéro
    /// (portable, tout-en-un, matériel seul), sinon un composant qui en porte un (l'unité centrale d'un lot).
    /// </summary>
    private static string? EffectivePasteTarget(LineRow line)
    {
        var ownSerial = ItemCarriesOwnSerial(line.Components);
        var tracked = line.Components.Where(c => c.TracksSerial).ToList();
        if (line.PasteTarget == "main" && ownSerial) return "main";
        if (tracked.Any(c => c.Key == line.PasteTarget)) return line.PasteTarget;
        if (ownSerial) return "main";
        return tracked.FirstOrDefault()?.Key;
    }

    private static string ComponentLabel(string type, string lang) =>
        EquipmentCatalog.ComponentTypes.FirstOrDefault(t => t.Value == type) is { } info ? (lang == "ar" ? info.LabelAr : info.LabelFr) : "";

    // ------------------------------------------------------------------ modifications d'une ligne

    /// <summary>Une ligne modifiée n'est plus signalée en erreur.</summary>
    private void Touch(LineRow line) => invalidLines.Remove(line.Key);

    private void SetQuantity(LineRow line, object? value)
    {
        Touch(line);
        line.Quantity = int.TryParse(Convert.ToString(value), out var q) ? Math.Max(0, Math.Min(500, q)) : 0;
        line.Rows = MakeRows(line.Quantity, line.Rows);
    }

    private void SetCategory(LineRow line, string? categoryId)
    {
        Touch(line);
        line.CategoryId = categoryId ?? "";
        // Tant que la composition n'a pas été modifiée à la main, elle suit la catégorie choisie.
        if (!line.CompositionTouched)
        {
            line.Profile = GuessProfile(line.Designation, Categories.FirstOrDefault(c => c.Id == line.CategoryId));
            line.Components = ComponentsForProfile(line.Profile, line);
        }
    }

    private void SetProfile(LineRow line, string? profile)
    {
        Touch(line);
        line.Profile = profile ?? "SINGLE";
        line.CompositionTouched = true;
        if (line.Profile != "CUSTOM") line.Components = ComponentsForProfile(line.Profile, line);
    }

    private void ComponentEdited(LineRow line)
    {
        Touch(line);
        line.CompositionTouched = true;
        if (line.Profile == "SINGLE") line.Profile = "CUSTOM";
    }

    private void SetComponentType(LineRow line, ComponentRow component, string? type)
    {
        var next = string.IsNullOrEmpty(type) ? "OTHER" : type;
        var lang = L.IsAr ? "ar" : "fr";
        var previous = EquipmentCatalog.ComponentTypes.FirstOrDefault(t => t.Value == component.ComponentType);
        component.TracksSerial = !EquipmentCatalog.IsSerialLessComponentType(next);
        component.CategoryId = EquipmentCatalog.DefaultCategoryForComponentType(next, Categories)?.Id ?? component.CategoryId;
        if (string.IsNullOrEmpty(component.Designation) || component.Designation == previous?.LabelFr || component.Designation == previous?.LabelAr)
        {
            component.Designation = next == "OTHER" ? "" : ComponentLabel(next, lang);
        }
        component.ComponentType = next;
        ComponentEdited(line);
    }

    private void AddComponent(LineRow line)
    {
        line.Components.Add(new ComponentRow
        {
            ComponentType = "OTHER", TracksSerial = true, Quantity = 1,
            CategoryId = EquipmentCatalog.DefaultCategoryForComponentType("OTHER", Categories)?.Id,
        });
        ComponentEdited(line);
    }

    private void RemoveComponent(LineRow line, ComponentRow component)
    {
        Touch(line);
        line.CompositionTouched = true;
        line.Components.Remove(component);
        foreach (var row in line.Rows) row.ComponentSerials.Remove(component.Key);
    }

    private static string RowSerial(UnitRow row, string target) =>
        target == "main" ? row.SerialNumber : row.ComponentSerials.GetValueOrDefault(target, "");

    private void SetRowSerial(LineRow line, UnitRow row, string target, string? value)
    {
        Touch(line);
        if (target == "main") row.SerialNumber = value ?? "";
        else row.ComponentSerials[target] = value ?? "";
    }

    private static void ApplySerials(LineRow line, IReadOnlyList<string> serials, string target)
    {
        for (var index = 0; index < line.Rows.Count && index < serials.Count; index++)
        {
            if (target == "main") line.Rows[index].SerialNumber = serials[index];
            else line.Rows[index].ComponentSerials[target] = serials[index];
        }
    }

    /// <summary>Liste collée (un numéro par ligne) répartie sur les unités, la quantité suivant le nombre de numéros.</summary>
    private void ApplySerialPaste(LineRow line)
    {
        var serials = Regex.Split(line.SerialPaste, @"[\n;\t,]+").Select(v => v.Trim()).Where(v => v.Length > 0).ToList();
        if (serials.Count == 0) return;
        var target = EffectivePasteTarget(line);
        if (target is null) return;
        var count = Math.Max(serials.Count, line.Rows.Count);
        line.Rows = MakeRows(count, line.Rows);
        ApplySerials(line, serials, target);
        line.Quantity = count;
        line.SerialPaste = "";
    }

    private void AddExtraLine(string kind)
    {
        lines.Add(kind == "equipment"
            ? NewEquipmentLine()
            : new LineRow
            {
                Kind = kind, CategoryId = Categories.FirstOrDefault()?.Id ?? "", Quantity = 1, Rows = MakeRows(1), Profile = "SINGLE",
            });
    }

    private async Task ImportFileAsync(InputFileChangeEventArgs e)
    {
        importMessage = "";
        error = "";
        try
        {
            var rows = await AcqImport.ReadRowsAsync(e.File);
            if (rows.Count == 0) throw new InvalidOperationException(L.Tr("Fichier vide ou sans données", "الملف فارغ أو لا يحتوي على بيانات"));
            var first = rows[0];
            if (AcqImport.F(first, "exit_voucher_number").Length > 0)
            {
                voucherNumber = AcqImport.F(first, "exit_voucher_number");
                if (AcqImport.F(first, "exit_voucher_date").Length > 0) voucherDate = AcqImport.F(first, "exit_voucher_date");
            }
            var serials = rows.Select(r => AcqImport.F(r, "serial_number")).Where(v => v.Length > 0).ToList();
            if (serials.Count > 0)
            {
                var serialIndex = 0;
                foreach (var line in lines.Where(l => l.Kind == "equipment"))
                {
                    var target = EffectivePasteTarget(line);
                    var lineSerials = serials.Skip(serialIndex).Take(line.Rows.Count).ToList();
                    serialIndex += line.Rows.Count;
                    if (lineSerials.Count == 0 || target is null) continue;
                    ApplySerials(line, lineSerials, target);
                }
                importMessage = L.Tr($"{serials.Count} numéro(s) de série importé(s) avec succès !", $"تم استيراد {serials.Count} رقم تسلسلي بنجاح!");
            }
        }
        catch (Exception ex)
        {
            error = string.IsNullOrEmpty(ex.Message) ? L.Tr("Erreur lors de la lecture du fichier", "خطأ أثناء قراءة الملف") : ex.Message;
        }
    }

    // ------------------------------------------------------------------ enregistrement

    private Task SubmitExisting() => OnSubmit.InvokeAsync(new ExitVoucherForm
    {
        ExitVoucherNumber = voucherNumber,
        ExitVoucherDate = voucherDate,
        LocationId = locationId,
        ExistingEquipmentIds = selectedExistingIds.ToList(),
    });

    private async Task Submit()
    {
        var equipment = new List<ExitVoucherEquipmentForm>();
        var consumables = new List<ExitVoucherConsumableForm>();
        var found = new List<string>();
        var badLines = new HashSet<string>();
        var serialOwners = new List<(string? Value, string LineKey)>();
        void Flag(LineRow line, string message)
        {
            found.Add(message);
            badLines.Add(line.Key);
        }

        for (var index = 0; index < lines.Count; index++)
        {
            var line = lines[index];
            var quantity = line.Quantity;
            if (quantity <= 0) continue;
            var name = line.Designation.Trim().Length > 0
                ? L.Tr($"Ligne {index + 1} « {line.Designation.Trim()} »", $"السطر {index + 1} «{line.Designation.Trim()}»")
                : L.Tr($"Ligne {index + 1}", $"السطر {index + 1}");
            if (line.Kind == "equipment")
            {
                if (string.IsNullOrEmpty(line.CategoryId)) Flag(line, L.Tr($"{name} : choisissez la catégorie.", $"{name}: اختر صنف العتاد."));
                if (line.Components.Any(c => string.IsNullOrWhiteSpace(c.Designation)))
                {
                    Flag(line, L.Tr($"{name} : donnez une désignation à chaque composant.", $"{name}: أدخل تسمية كل مكوّن."));
                }
                var ownSerial = ItemCarriesOwnSerial(line.Components);
                foreach (var row in line.Rows.Take(quantity))
                {
                    if (ownSerial) serialOwners.Add((row.SerialNumber, line.Key));
                    foreach (var component in line.Components.Where(c => c.TracksSerial))
                    {
                        serialOwners.Add((row.ComponentSerials.GetValueOrDefault(component.Key), line.Key));
                    }
                }
                foreach (var row in line.Rows.Take(quantity))
                {
                    equipment.Add(new ExitVoucherEquipmentForm
                    {
                        LineId = string.IsNullOrEmpty(line.LineId) ? null : line.LineId,
                        CategoryId = line.CategoryId,
                        Designation = line.Designation,
                        Brand = line.Brand,
                        Model = line.Model,
                        // Un lot bureautique n'a pas de N° de série propre (son unité centrale le porte) ;
                        // un portable / tout-en-un garde celui de l'appareil.
                        SerialNumber = ownSerial ? row.SerialNumber : "",
                        InventoryNumber = row.InventoryNumber,
                        Components = line.Components.Select(c => new AcquiredComponentInput
                        {
                            ComponentType = c.ComponentType,
                            Designation = c.Designation.Trim(),
                            Brand = c.Brand,
                            Model = c.Model,
                            CategoryId = c.CategoryId,
                            SerialNumber = c.TracksSerial ? row.ComponentSerials.GetValueOrDefault(c.Key, "").Trim() : "",
                            Quantity = c.TracksSerial ? 1 : Math.Clamp(c.Quantity == 0 ? 1 : c.Quantity, 1, 999),
                        }).ToList(),
                    });
                }
            }
            else
            {
                var article = References.Consumables.FirstOrDefault(c => c.Id == line.ConsumableId);
                if (article is null && line.Designation.Trim().Length == 0)
                {
                    Flag(line, L.Tr($"{name} : indiquez l’article consommable.", $"{name}: حدد المادة المستهلكة."));
                }
                consumables.Add(new ExitVoucherConsumableForm
                {
                    LineId = string.IsNullOrEmpty(line.LineId) ? null : line.LineId,
                    ConsumableId = string.IsNullOrEmpty(line.ConsumableId) ? null : line.ConsumableId,
                    Designation = article?.Designation ?? line.Designation,
                    Quantity = quantity,
                });
            }
        }

        // N° de série en double : chacun cité une fois, toutes les lignes où il a été saisi signalées.
        foreach (var group in serialOwners
                     .Select(o => (Serial: (o.Value ?? "").Trim().ToUpperInvariant(), o.LineKey))
                     .Where(o => o.Serial.Length > 0)
                     .GroupBy(o => o.Serial))
        {
            var owners = group.ToList();
            if (owners.Count < 2) continue;
            found.Add(L.Tr($"Le numéro de série {group.Key} est saisi {owners.Count} fois.", $"الرقم التسلسلي {group.Key} مُدخل {owners.Count} مرات."));
            foreach (var owner in owners) badLines.Add(owner.LineKey);
        }
        if (found.Count == 0 && equipment.Count == 0 && consumables.Count == 0)
        {
            found.Add(L.Tr("Aucune ligne à enregistrer.", "لا يوجد أي سطر للحفظ."));
        }
        error = "";
        problems = found;
        invalidLines = badLines;
        if (found.Count > 0)
        {
            var firstBad = lines.FirstOrDefault(l => badLines.Contains(l.Key));
            if (firstBad is not null)
            {
                StateHasChanged();
                await JS.InvokeVoidAsync("gemi.scrollIntoView", $"bs-line-{firstBad.Key}");
            }
            return;
        }
        await OnSubmit.InvokeAsync(new ExitVoucherForm
        {
            ExitVoucherNumber = voucherNumber,
            ExitVoucherDate = voucherDate,
            LocationId = locationId,
            Equipment = equipment,
            Consumables = consumables,
        });
    }

    private int EquipmentCount => lines.Where(l => l.Kind == "equipment").Sum(l => l.Quantity);

    private int ComponentCount => lines.Where(l => l.Kind == "equipment").Sum(l => l.Quantity * l.Components.Count);

    private int ConsumableCount => lines.Where(l => l.Kind == "consumable").Sum(l => l.Quantity);

    private List<string> Errors => new[] { error }.Concat(problems).Where(m => !string.IsNullOrEmpty(m)).ToList();
}
