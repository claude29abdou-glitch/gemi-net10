using System.Text;
using GEMI.SharedUI.Formatting;

namespace GEMI.SharedUI.Reports;

/// <summary>Colonne d'un état imprimable : clé de la ligne, libellé, alignement (center / end) et police à chasse fixe.</summary>
public sealed record SituationColumn(string Key, string Label, string? Align = null, bool Mono = false);

/// <summary>Filtre ou total affiché sous le titre ou sous le tableau.</summary>
public sealed record SituationPair(string Label, string Value);

/// <summary>
/// HTML d'un « état » imprimable (situation / état de sortie), ex-situationPrintHtml de lib/report-html.js,
/// partagé par l'impression navigateur (gemi.printHtml) et l'export PDF. Toutes les valeurs sont échappées.
/// </summary>
public static class SituationReport
{
    public static readonly string[] HeaderLines =
    [
        "REPUBLIQUE ALGERIENNE DEMOCRATIQUE ET POPULAIRE",
        "MINISTERE DE LA DEFENSE NATIONALE",
        "ETAT-MAJOR DE L’ARMEE NATIONALE POPULAIRE",
        "ECOLE SUPERIEURE DE GUERRE – DEFUNT PRESIDENT ALI KAFI",
        "DIVISION INFORMATIQUE ET DOCUMENTATION",
    ];

    public const string Signature = "LE RESPONSABLE DE MAINTENANCE";

    private static string Escape(object? value) =>
        (Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) ?? "")
            .Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;");

    private static string AlignClass(string? align) => align is "center" or "end" ? align : "";

    private static string CellClass(SituationColumn col) =>
        string.Join(' ', new[] { AlignClass(col.Align), col.Mono ? "mono" : "" }.Where(s => s.Length > 0));

    public static string Html(
        bool isAr, string title, IReadOnlyList<SituationColumn> columns, IReadOnlyList<IReadOnlyDictionary<string, string?>> rows,
        string subtitle = "", IReadOnlyList<SituationPair>? filters = null, IReadOnlyList<SituationPair>? totals = null,
        string orientation = "landscape", string printedOn = "", string logoEsg = "/branding/esg.png", string logoAnp = "/branding/anp.png")
    {
        filters ??= [];
        totals ??= [];
        var dir = isAr ? "rtl" : "ltr";
        var pageSize = orientation == "portrait" ? "A4 portrait" : "A4 landscape";
        var printedLabel = printedOn.Length > 0 ? printedOn : DateFormat.Date(DateTime.Now);
        var head = string.Concat(columns.Select(col => $"<th class=\"{AlignClass(col.Align)}\">{Escape(col.Label)}</th>"));
        var body = new StringBuilder();
        if (rows.Count > 0)
        {
            for (var index = 0; index < rows.Count; index++)
            {
                body.Append($"<tr><td class=\"num\">{index + 1}</td>");
                foreach (var col in columns)
                {
                    body.Append($"<td class=\"{CellClass(col)}\">{Escape(rows[index].TryGetValue(col.Key, out var v) ? v : "")}</td>");
                }
                body.Append("</tr>");
            }
        }
        else
        {
            body.Append($"<tr><td class=\"empty\" colspan=\"{columns.Count + 1}\">{(isAr ? "لا توجد عناصر مطابقة للتصفية" : "Aucun élément ne correspond aux filtres")}</td></tr>");
        }
        var filterText = filters.Count > 0
            ? string.Concat(filters.Select(f => $"<span><b>{Escape(f.Label)} :</b> {Escape(f.Value)}</span>"))
            : $"<span>{(isAr ? "بدون تصفية (كل العناصر)" : "Aucun filtre (tous les éléments)")}</span>";
        var font = isAr ? "'Traditional Arabic', 'Amiri', Arial" : "Arial, Helvetica";

        return $$"""
            <!doctype html><html lang="{{(isAr ? "ar" : "fr")}}" dir="{{dir}}"><head><meta charset="utf-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:">
            <title>{{Escape(title)}}</title>
            <style>
              @page { size: {{pageSize}}; margin: 0; }
              * { box-sizing: border-box; }
              body { margin: 0; padding: 10mm; box-decoration-break: clone; -webkit-box-decoration-break: clone; font-family: {{font}}, sans-serif; font-size: 9pt; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .top { display: grid; grid-template-columns: 19mm minmax(0, 1fr) 19mm; align-items: center; gap: 3mm; border-bottom: 1.5px solid #111; padding-bottom: 2mm; direction: ltr; break-inside: avoid; }
              .top img { width: 18mm; height: 18mm; object-fit: contain; }
              .top .inst { font-family: 'Times New Roman', serif; font-weight: 700; font-size: 8.3pt; line-height: 1.35; text-align: center; }
              .top .inst div { white-space: nowrap; }
              .date { margin-top: 2mm; font-size: 8pt; text-align: right; }
              h1 { margin: 4mm 0 1mm; text-align: center; font-size: 15pt; letter-spacing: .5px; }
              .subtitle { text-align: center; font-size: 9.5pt; color: #333; }
              .filters { margin: 3mm 0; padding: 2mm 3mm; border: 1px solid #999; background: #f3f4f6; display: flex; flex-wrap: wrap; gap: 2mm 6mm; font-size: 8.5pt; }
              table { width: 100%; border-collapse: collapse; }
              thead { display: table-header-group; }
              th, td { border: 1px solid #333; padding: 1.2mm 1.6mm; text-align: start; vertical-align: top; overflow-wrap: anywhere; }
              th { background: #e5e7eb; font-weight: 700; font-size: 8.5pt; }
              tr { break-inside: avoid; }
              td.num, th.num { width: 9mm; text-align: center; }
              td.center, th.center { text-align: center; }
              td.end, th.end { text-align: end; }
              td.mono { font-family: 'Courier New', monospace; direction: ltr; unicode-bidi: embed; }
              td.empty { text-align: center; padding: 6mm; color: #555; }
              .totals { margin-top: 3mm; display: flex; flex-wrap: wrap; gap: 3mm 8mm; font-weight: 700; font-size: 9.5pt; }
              .signature { margin-top: 8mm; min-height: 24mm; text-align: right; font-weight: 700; font-size: 9.5pt; break-inside: avoid; direction: ltr; }
            </style></head><body>
              <div class="top">
                <img src="{{Escape(logoEsg)}}" alt="ESG">
                <div class="inst">{{string.Concat(HeaderLines.Select(line => $"<div>{Escape(line)}</div>"))}}</div>
                <img src="{{Escape(logoAnp)}}" alt="ANP">
              </div>
              <div class="date">{{(isAr ? "تاريخ الطبع" : "Imprimé le")}} : {{Escape(printedLabel)}}</div>
              <h1>{{Escape(title)}}</h1>
              {{(subtitle.Length > 0 ? $"<div class=\"subtitle\">{Escape(subtitle)}</div>" : "")}}
              <div class="filters">{{filterText}}</div>
              <table>
                <thead><tr><th class="num">N°</th>{{head}}</tr></thead>
                <tbody>{{body}}</tbody>
              </table>
              {{(totals.Count > 0 ? $"<div class=\"totals\">{string.Concat(totals.Select(t => $"<span>{Escape(t.Label)} : {Escape(t.Value)}</span>"))}</div>" : "")}}
              <div class="signature">{{Signature}}</div>
            </body></html>
            """;
    }
}
