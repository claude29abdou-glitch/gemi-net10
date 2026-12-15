using System.Net;
using GEMI.Modules.Maintenance.Core.Features.Cases;
using GEMI.SharedUI.Formatting;

namespace GEMI.Modules.Maintenance.Web.Components;

/// <summary>
/// « BON DE DEPOT » et « BON D'ENLEVEMENT » imprimables (A4 portrait, une page), ex-lib/maintenance-vouchers.js.
/// Imprimés depuis un cadre caché (gemi.printHtml) : les règles d'impression paysage des C11/C12 ne s'appliquent pas.
/// Comme les C7 / C11 / C12, les bons identifient l'appareil par son seul numéro de série.
/// </summary>
public static class MaintenanceVouchers
{
    private static string Escape(string? value) =>
        (value ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;");

    private static string Multiline(string? value) => Escape(value).Replace("\n", "<br>");

    private static string OrSlash(string? value) => string.IsNullOrWhiteSpace(value) ? "/" : Escape(value);

    private const string Styles = """
          @page { size: A4 portrait; margin: 0; }
          * { box-sizing: border-box; }
          html, body { margin: 0; }
          body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 10.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .sheet { width: 100%; height: 297mm; padding: 12mm 14mm; display: flex; flex-direction: column; }
          .top { display: grid; grid-template-columns: 22mm minmax(0, 1fr) 22mm; align-items: center; gap: 3mm; padding-bottom: 2mm; border-bottom: 1.5px solid #111; }
          .top img { width: 21mm; height: 21mm; object-fit: contain; }
          .republic { direction: rtl; text-align: center; font: 700 14pt 'Traditional Arabic', 'Amiri', 'Times New Roman', serif; }
          .head { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 4mm; }
          .hierarchy { direction: rtl; width: 84mm; text-align: center; font: 700 12.5pt 'Traditional Arabic', 'Amiri', 'Times New Roman', serif; line-height: 1.35; }
          .hierarchy .sep { width: 30mm; margin: 1mm auto; border-top: 1px solid #111; }
          .meta { width: 62mm; margin-top: 6mm; border: 1px solid #111; border-collapse: collapse; }
          .meta td { border: 1px solid #111; padding: 2.2mm 3mm; font-size: 10.5pt; }
          .meta td:first-child { width: 18mm; font-weight: 700; background: #eee; }
          .meta td:last-child { font-family: 'Courier New', monospace; font-weight: 700; }
          .title { margin: 8mm auto 0; padding: 3mm 12mm; border: 2px solid #111; text-align: center; }
          .title h1 { margin: 0; font: 700 16pt Arial, sans-serif; letter-spacing: 2px; }
          .title small { display: block; margin-top: 1mm; font: italic 400 10pt 'Times New Roman', serif; letter-spacing: 1px; }
          .section { margin-top: 7mm; }
          .section-title { font: 700 9pt Arial, sans-serif; letter-spacing: 1px; text-transform: uppercase; background: #111; color: #fff; padding: 1.4mm 3mm; }
          table.fields { width: 100%; border-collapse: collapse; }
          table.fields th, table.fields td { border: 1px solid #111; padding: 2.6mm 3mm; text-align: left; vertical-align: middle; }
          table.fields th { width: 42mm; background: #eee; font: 700 10pt 'Times New Roman', serif; }
          table.fields td { font-size: 10.5pt; }
          table.fields td.mono { font-family: 'Courier New', monospace; font-weight: 700; letter-spacing: .5px; }
          .panels { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; }
          .panel { border: 1px solid #111; display: flex; flex-direction: column; }
          .panel .section-title { text-align: center; }
          .panel .body { min-height: 40mm; padding: 3mm; line-height: 1.5; }
          .signatures { display: grid; gap: 5mm; }
          .signatures.two { grid-template-columns: 1fr 1fr; }
          .signatures.three { grid-template-columns: 1fr 1fr 1fr; }
          .sign { border: 1px solid #111; min-height: 40mm; display: flex; flex-direction: column; }
          .sign .label { padding: 1.8mm 2mm; border-bottom: 1px solid #111; background: #eee; text-align: center; font: 700 9.5pt Arial, sans-serif; }
          .sign .label.ar { direction: rtl; font: 700 13.5pt 'Traditional Arabic', 'Amiri', Arial, sans-serif; }
          .sign .space { flex: 1; }
          .sign.wide { grid-column: 1 / -1; width: calc(50% - 2.5mm); justify-self: center; }
          .signatures.tall { gap: 4mm 5mm; margin-top: 5mm; }
          .signatures.tall .sign { min-height: 34mm; }
          .sheet.compact .panel .body { min-height: 26mm; }
          .sheet.compact .section { margin-top: 5mm; }
          .sheet.compact .head { margin-top: 3mm; }
          .sheet.compact .meta { margin-top: 3mm; }
          .sheet.compact table.fields th, .sheet.compact table.fields td { padding: 2.1mm 3mm; }
          .sheet.compact .title { margin-top: 5mm; }
          .sheet.compact .top img { width: 16mm; height: 16mm; }
          .sheet.compact .hierarchy { font-size: 11pt; line-height: 1.35; }
          .sheet.compact .hierarchy .sep { margin: .8mm auto; }
          .sheet.compact .signatures.tall .sign { min-height: 27mm; }
          .sheet.compact .panel .body { min-height: 22mm; }
          .spacer { flex: 1; }
          .observation { margin-top: 6mm; border: 1.5px solid #111; padding: 2.5mm 4mm; font: 700 10pt 'Times New Roman', serif; text-align: center; }
          .footer { margin-top: 3mm; display: flex; justify-content: space-between; font-size: 8pt; color: #555; }
        """;

    // Titres des structures en arabe et deux logos, comme les autres états imprimés (demande utilisateur, 2026-12-09).
    private static string Header(string dateLabel, string? dateValue, string? number) => $"""
            <div class="top">
              <img src="/branding/esg.png" alt="ESG">
              <div class="republic">الجمهورية الجزائرية الديمقراطية الشعبية</div>
              <img src="/branding/anp.png" alt="ANP">
            </div>
            <div class="head">
              <table class="meta">
                <tr><td>N°</td><td>{Escape(number)}</td></tr>
                <tr><td>{dateLabel}</td><td>{Escape(DateFormat.Date(dateValue))}</td></tr>
              </table>
              <div class="hierarchy">
                <div>وزارة الدفاع الوطني</div>
                <div class="sep"></div>
                <div>أركان الجيش الوطني الشعبي</div>
                <div class="sep"></div>
                <div>المدرسة العليا الحربية<br>المرحوم الرئيس علي كافي</div>
                <div class="sep"></div>
                <div>قسم الإعلام الآلي والتوثيق</div>
              </div>
            </div>
        """;

    private static string EquipmentTable(MaintenanceCaseRow c) => $"""
            <div class="section">
              <div class="section-title">Identification du matériel</div>
              <table class="fields">
                <tr><th>Désignation</th><td>{OrSlash(c.Designation)}</td></tr>
                <tr><th>N° de série</th><td class="mono">{OrSlash(c.SerialNumber)}</td></tr>
                <tr><th>Dépositaire</th><td>{OrSlash(c.DepositorName)}</td></tr>
                <tr><th>Position</th><td>{OrSlash(c.HolderPosition)}</td></tr>
              </table>
            </div>
        """;

    private static string Panels(string leftTitle, string? leftBody, string rightTitle, string? rightBody) => $"""
            <div class="section panels">
              <div class="panel"><div class="section-title">{leftTitle}</div><div class="body">{Multiline(leftBody)}</div></div>
              <div class="panel"><div class="section-title">{rightTitle}</div><div class="body">{Multiline(rightBody)}</div></div>
            </div>
        """;

    private static string Sheet(string title, string content, string extraClass = "") =>
        $"<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><title>{title}</title><style>{Styles}</style></head>" +
        $"<body><div class=\"sheet {extraClass}\">{content}</div></body></html>";

    public static string BonDepot(MaintenanceCaseRow c) => Sheet($"Bon de dépôt {Escape(c.DepositNumber)}", $"""
            {Header("Le", c.DepositedAt, c.DepositNumber)}
            <div class="title"><h1>BON DE DEPOT</h1><small>Matériel informatique</small></div>
            {EquipmentTable(c)}
            {Panels("Résumé de la panne", c.FaultDescription, "Câbles et accessoires", c.Accessories)}
            <div class="section signatures two">
              <div class="sign"><div class="label">LE DEPOSITAIRE</div><div class="space"></div></div>
              <div class="sign"><div class="label ar">مكتب تسيير وصيانة عتاد الإعلام الآلي</div><div class="space"></div></div>
            </div>
            <div class="spacer"></div>
            <div class="observation">OBSERVATION : CE BON EST OBLIGATOIRE LORS DE LA RÉINTÉGRATION DU MATÉRIEL.</div>
        """);

    public static string BonEnlevement(MaintenanceCaseRow c)
    {
        var reference = string.IsNullOrEmpty(c.DepositNumber) ? "" :
            $"<div class=\"footer\"><span>Réf. bon de dépôt N° {Escape(c.DepositNumber)}{(string.IsNullOrEmpty(c.DepositedAt) ? "" : $" du {Escape(DateFormat.Date(c.DepositedAt))}")}</span><span></span></div>";
        return Sheet($"Bon d'enlèvement {Escape(c.PickupNumber)}", $"""
                {Header("Le", c.PickupAt, c.PickupNumber)}
                <div class="title"><h1>BON D'ENLEVEMENT</h1><small>Equipement</small></div>
                {EquipmentTable(c)}
                {reference}
                {Panels("Nature de l'intervention", c.InterventionSummary, "Câbles et accessoires", c.Accessories)}
                <div class="section signatures two tall">
                  <div class="sign wide"><div class="label ar">مكتب تسيير وصيانة عتاد الإعلام الآلي</div><div class="space"></div></div>
                  <div class="sign"><div class="label ar">رئيس مركز الإعلام الآلي</div><div class="space"></div></div>
                  <div class="sign"><div class="label ar">رئيس المصلحة المعنية</div><div class="space"></div></div>
                  <div class="sign wide"><div class="label ar">رئيس قسم الإعلام الآلي والتوثيق</div><div class="space"></div></div>
                </div>
            """, "compact");
    }
}
