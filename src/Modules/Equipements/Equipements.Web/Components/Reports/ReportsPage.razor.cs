using System.Text.Json;
using GEMI.Modules.Equipements.Core.Features.Reports;
using GEMI.SharedKernel.Export;
using GEMI.SharedUI.Formatting;
using GEMI.SharedUI.Html;
using GEMI.SharedUI.Reports;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace GEMI.Modules.Equipements.Web.Components.Reports;

/// <summary>États de sortie (ex-app/reports/page.jsx) : type d'état, filtres, colonnes, aperçu, PDF, impression et Excel.</summary>
public partial class ReportsPage
{
    private const string StorageKey = "gemi.reports.columns.v1";
    private const int PreviewPageSize = 50;

    /// <summary>?type= : état ouvert au chargement (dEq par défaut).</summary>
    [Parameter] public string? Type { get; set; }

    private sealed record Message(string Tone, string Text);
    private sealed record FilterChip(string Key, string Label, string Value, Action Clear);

    private string typeId = "dEq";
    private OutputReportData data = OutputReportData.Empty;
    private bool loading = true;
    private ReportFilters filters = new();
    private Dictionary<string, List<string>> columnsByType = new();
    private string sortKey = "";
    private string sortDirection = "asc";
    private string orientation = "landscape";
    private string customTitle = "";
    private bool withTotals = true;
    private string busy = "";
    private Message? message;
    private (string Key, int Page) previewPosition = ("", 1);
    // « Personnalisée » choisie : les deux dates restent visibles avant toute saisie.
    private bool customPeriodOpen;

    // Lignes de l'état avant filtres, recalculées seulement quand le type, les données ou la langue changent.
    private (string Type, OutputReportData Data, string Lang)? rowsKey;
    private List<ReportRow> allRowsCache = [];

    private bool isAr => L.IsAr;
    private string lang => L.Language;
    private string Tr(string fr, string ar) => isAr ? ar : fr;
    private ReportType CurrentType => OutputReports.Find(typeId);
    private List<ReportColumn> Catalog => OutputReports.Columns[typeId];

    protected override async Task OnInitializedAsync()
    {
        typeId = OutputReports.Types.Any(t => t.Id == Type) ? Type! : "dEq";
        DataChanges.Changed += OnDataChanged;
        await LoadDataAsync();
    }

    public void Dispose() => DataChanges.Changed -= OnDataChanged;

    private void OnDataChanged(string _) => InvokeAsync(() => LoadDataAsync(silent: true));

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (!firstRender) return;
        // Choix de colonnes mémorisés sur ce poste (lus après le rendu : pas de stockage pendant le prérendu).
        try
        {
            var saved = await JS.InvokeAsync<string?>("localStorage.getItem", StorageKey);
            if (!string.IsNullOrWhiteSpace(saved))
            {
                var map = JsonSerializer.Deserialize<Dictionary<string, List<string>>>(saved);
                if (map is { Count: > 0 })
                {
                    columnsByType = map;
                    StateHasChanged();
                }
            }
        }
        catch (Exception)
        {
            // Fenêtre privée / stockage bloqué : le choix n'est simplement pas mémorisé.
        }
    }

    private async Task LoadDataAsync(bool silent = false)
    {
        if (!silent) loading = true;
        try
        {
            data = await Dispatcher.QueryAsync(new GetOutputReportDataQuery());
        }
        catch (Exception)
        {
            // Comme console.error('Reports: inventory unavailable') : l'écran reste utilisable.
        }
        finally
        {
            loading = false;
            StateHasChanged();
        }
    }

    /// <summary>Un nouveau type d'état repart avec des filtres vides, son propre tri et son titre par défaut.</summary>
    private void SelectType(string id)
    {
        if (id == typeId) return;
        typeId = id;
        filters = new ReportFilters();
        sortKey = "";
        sortDirection = "asc";
        customTitle = "";
        customPeriodOpen = false;
        message = null;
    }

    // ------------------------------------------------------------------ colonnes

    private List<string> SelectedKeys
    {
        get
        {
            var saved = (columnsByType.GetValueOrDefault(typeId) ?? []).Where(k => Catalog.Any(c => c.Key == k)).ToList();
            return saved.Count > 0 ? saved : OutputReports.DefaultColumnKeys(typeId);
        }
    }

    private List<ReportColumn> SelectedColumns => SelectedKeys.Select(k => Catalog.First(c => c.Key == k)).ToList();

    private async Task UpdateColumns(List<string> keys)
    {
        columnsByType = new Dictionary<string, List<string>>(columnsByType) { [typeId] = keys };
        try
        {
            await JS.InvokeVoidAsync("localStorage.setItem", StorageKey, JsonSerializer.Serialize(columnsByType));
        }
        catch (Exception)
        {
            // Stockage indisponible : le choix vaut pour cette session.
        }
    }

    private Task ToggleColumn(string key)
    {
        var keys = SelectedKeys;
        return UpdateColumns(keys.Contains(key) ? keys.Where(k => k != key).ToList() : keys.Append(key).ToList());
    }

    private Task MoveColumn(int index, int delta)
    {
        var target = index + delta;
        var keys = SelectedKeys;
        if (target < 0 || target >= keys.Count) return Task.CompletedTask;
        (keys[index], keys[target]) = (keys[target], keys[index]);
        return UpdateColumns(keys);
    }

    // ------------------------------------------------------------------ lignes

    private List<ReportRow> AllRows
    {
        get
        {
            var key = (typeId, data, lang);
            if (rowsKey != key)
            {
                allRowsCache = OutputReports.BuildRows(typeId, data, lang);
                rowsKey = key;
            }
            return allRowsCache;
        }
    }

    private List<ReportRow> Rows() =>
        OutputReports.Sort(OutputReports.Filter(AllRows, filters, SelectedKeys), sortKey, sortDirection, lang);

    private ReportFilterOptions Options() => OutputReports.Options(typeId, AllRows, lang, data.TechnicalStates);

    private void SortBy(string key)
    {
        sortDirection = sortKey == key && sortDirection == "asc" ? "desc" : "asc";
        sortKey = key;
    }

    private string PreviewKey(int count) =>
        JsonSerializer.Serialize(new object[] { typeId, filters, sortKey, sortDirection, count });

    // ------------------------------------------------------------------ période

    private int CurrentYear => DateTime.Now.Year;

    private void SetPeriod(string from, string to)
    {
        customPeriodOpen = false;
        filters.From = from;
        filters.To = to;
    }

    private string? WholeYear =>
        filters.From.Length == 10 && filters.From.EndsWith("-01-01", StringComparison.Ordinal) && int.TryParse(filters.From[..4], out _)
            ? filters.From[..4] : null;

    private string PeriodMode =>
        customPeriodOpen ? "custom"
        : filters.From.Length == 0 && filters.To.Length == 0 ? "all"
        : WholeYear is { } year && filters.To == $"{year}-12-31" ? $"year:{year}"
        : filters.From == $"{CurrentYear - 4}-01-01" && filters.To == $"{CurrentYear}-12-31" ? "last5"
        : "custom";

    /// <summary>Années présentes dans cet état (plus récentes d'abord), plus une année choisie plus ancienne.</summary>
    private List<string> YearChoices()
    {
        var available = AllRows.Select(r => r.Date.Length >= 4 ? r.Date[..4] : "")
            .Where(y => y.Length == 4 && y.All(char.IsAsciiDigit)).Distinct()
            .OrderByDescending(y => y, StringComparer.Ordinal).Take(5).ToList();
        if (PeriodMode.StartsWith("year:", StringComparison.Ordinal) && WholeYear is { } chosen) available.Add(chosen);
        return available.Distinct().OrderByDescending(y => y, StringComparer.Ordinal).ToList();
    }

    private List<(string Id, string Label, Action Pick)> PeriodChoices()
    {
        var list = new List<(string, string, Action)> { ("all", Tr("Toutes les dates", "كل التواريخ"), () => SetPeriod("", "")) };
        foreach (var year in YearChoices()) list.Add(($"year:{year}", year, () => SetPeriod($"{year}-01-01", $"{year}-12-31")));
        list.Add(("last5", Tr("5 dernières années", "آخر 5 سنوات"), () => SetPeriod($"{CurrentYear - 4}-01-01", $"{CurrentYear}-12-31")));
        list.Add(("custom", Tr("Personnalisée…", "فترة مخصصة…"), () => customPeriodOpen = true));
        return list;
    }

    // ------------------------------------------------------------------ filtres actifs

    private string Title => customTitle.Trim() is { Length: > 0 } t ? t : CurrentType.Title(isAr);

    private List<FilterChip> ActiveFilters(ReportFilterOptions options)
    {
        var list = new List<FilterChip>();
        if (filters.Situation.Length > 0)
        {
            var label = filters.Situation switch
            {
                "stock" => Tr("En magasin", "بالمخزن"),
                "distributed" => Tr("Distribués", "موزع"),
                "internal" => Tr("Maintenance interne", "صيانة داخلية"),
                "external" => Tr("Réparation externe", "تصليح خارجي"),
                _ => filters.Situation,
            };
            list.Add(new("situation", Tr("Situation", "الوضعية"), label, () => filters.Situation = ""));
        }
        if (filters.From.Length > 0 || filters.To.Length > 0)
        {
            var value = PeriodMode.StartsWith("year:", StringComparison.Ordinal)
                ? WholeYear ?? ""
                : $"{(filters.From.Length > 0 ? DateFormat.Date(filters.From) : "…")} → {(filters.To.Length > 0 ? DateFormat.Date(filters.To) : "…")}";
            list.Add(new("period", $"{Tr("Période", "الفترة")} ({CurrentType.Period(isAr)})", value, () => SetPeriod("", "")));
        }
        if (filters.Person.Trim().Length > 0) list.Add(new("person", Tr("Personne", "الشخص"), filters.Person.Trim(), () => filters.Person = ""));
        if (filters.Service.Length > 0) list.Add(new("service", Tr("Service", "المصلحة"), filters.Service, () => filters.Service = ""));
        if (filters.Place.Length > 0) list.Add(new("place", Tr("Magasin", "المخزن"), filters.Place, () => filters.Place = ""));
        if (filters.Category.Length > 0) list.Add(new("category", Tr("Catégorie", "الصنف"), filters.Category, () => filters.Category = ""));
        if (filters.State.Length > 0)
        {
            list.Add(new("state", typeId == "mCons" ? Tr("Niveau de stock", "مستوى المخزون") : Tr("État technique", "الحالة التقنية"),
                options.States.Where(s => s.Value == filters.State).Select(s => s.Label).FirstOrDefault() ?? filters.State,
                () => filters.State = ""));
        }
        if (filters.Search.Trim().Length > 0) list.Add(new("search", Tr("Recherche", "بحث"), filters.Search.Trim(), () => filters.Search = ""));
        return list;
    }

    private void ClearAllFilters()
    {
        customPeriodOpen = false;
        filters = new ReportFilters();
    }

    // ------------------------------------------------------------------ PDF, impression, Excel

    private string FileBase => $"etat-{typeId}-{DateTime.UtcNow:yyyy-MM-dd}";

    private string ReportHtml(List<ReportRow> rows, string logoEsg = "/branding/esg.png", string logoAnp = "/branding/anp.png")
    {
        var columns = SelectedColumns;
        var options = Options();
        return SituationReport.Html(isAr, Title,
            columns.Select(c => new SituationColumn(c.Key, c.Label(isAr), c.Align, c.Mono)).ToList(),
            rows.Select(r => (IReadOnlyDictionary<string, string?>)columns.ToDictionary(c => c.Key, c => (string?)r[c.Key])).ToList(),
            filters: ActiveFilters(options).Select(f => new SituationPair(f.Label, f.Value)).ToList(),
            totals: withTotals ? OutputReports.Totals(typeId, rows, lang).Select(t => new SituationPair(t.Label, t.Value)).ToList() : [],
            orientation: orientation,
            printedOn: DateFormat.Date(DateTime.Now),
            logoEsg: logoEsg,
            logoAnp: logoAnp);
    }

    private byte[]? Branding(string name)
    {
        var file = HostEnvironment.WebRootFileProvider.GetFileInfo($"branding/{name}.png");
        if (!file.Exists) return null;
        using var stream = file.CreateReadStream();
        using var memory = new MemoryStream();
        stream.CopyTo(memory);
        return memory.ToArray();
    }

    private string DataUrl(string name) =>
        Branding(name) is { } bytes ? $"data:image/png;base64,{Convert.ToBase64String(bytes)}" : $"/branding/{name}.png";

    private async Task HandlePdf()
    {
        if (SelectedKeys.Count == 0) return;
        busy = "pdf";
        message = null;
        var rows = Rows();
        try
        {
            var html = ReportHtml(rows, DataUrl("esg"), DataUrl("anp"));
            var pdf = await Task.Run(() => ReportPdf.HtmlToPdfAsync(html));
            await JS.SaveAsync(pdf, $"{FileBase}.pdf", "application/pdf");
            message = new("ok", Tr($"PDF téléchargé ({rows.Count} ligne(s)).", $"تم تنزيل ملف PDF ({rows.Count} سطر)."));
        }
        catch (PdfBrowserMissingException)
        {
            await JS.InvokeVoidAsync("gemi.printHtml", ReportHtml(rows));
            message = new("error", "Génération PDF indisponible sur le serveur (Microsoft Edge introuvable). Utilisez « Imprimer » puis « Enregistrer en PDF ». / تعذر توليد PDF على الخادم، استعمل الطباعة ثم الحفظ بصيغة PDF.");
        }
        catch (Exception)
        {
            message = new("error", "Échec de la génération du PDF / تعذر توليد ملف PDF");
        }
        finally
        {
            busy = "";
        }
    }

    private async Task HandlePrint()
    {
        if (SelectedKeys.Count == 0) return;
        await JS.InvokeVoidAsync("gemi.printHtml", ReportHtml(Rows()));
    }

    private async Task HandleExcel()
    {
        if (SelectedKeys.Count == 0) return;
        busy = "xlsx";
        try
        {
            var columns = SelectedColumns;
            var headers = columns.Select(c => c.Label(isAr)).ToList();
            var rows = Rows().Select(r => (IReadOnlyList<object?>)columns.Select(c => (object?)r[c.Key]).ToList());
            var header = new ExcelReportHeader(Title, SituationReport.HeaderLines, SituationReport.Signature, orientation,
                Branding("esg"), Branding("anp"));
            await JS.SaveAsync(ExcelTable.Build(CurrentType.Label(isAr), headers, rows, header), $"{FileBase}.xlsx", ExcelTable.XlsxMime);
        }
        finally
        {
            busy = "";
        }
    }
}
