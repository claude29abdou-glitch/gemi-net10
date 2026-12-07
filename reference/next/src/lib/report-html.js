// HTML of a printable « état » (situation / état de sortie), shared by the browser print
// (src/lib/situation-print.js) and the server-side PDF export (/api/reports/pdf).
// Pure function, no browser or Node API: every value is escaped here, so the server can
// render data sent by the client without letting it inject markup.
// Columns: [{ key, label, align?, mono? }]; rows: objects keyed by column key.

import { formatDate } from './date-format.js';
import { REPORT_HEADER_LINES, REPORT_SIGNATURE } from './report-branding.js';

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CELL_CLASSES = new Set(['center', 'end']);
const cellClass = (col) => [CELL_CLASSES.has(col.align) ? col.align : '', col.mono ? 'mono' : ''].join(' ').trim();

export function situationPrintHtml({
  isAr = false, title, subtitle = '', filters = [], columns, rows, totals = [],
  orientation = 'landscape', printedOn = '', logoEsg = '/branding/esg.png', logoAnp = '/branding/anp.png',
}) {
  const dir = isAr ? 'rtl' : 'ltr';
  const pageSize = orientation === 'portrait' ? 'A4 portrait' : 'A4 landscape';
  const printedLabel = printedOn || formatDate(new Date());
  const head = columns.map((col) => `<th class="${CELL_CLASSES.has(col.align) ? col.align : ''}">${escapeHtml(col.label)}</th>`).join('');
  const body = rows.length
    ? rows.map((row, index) => `<tr><td class="num">${index + 1}</td>${columns.map((col) => (
      `<td class="${cellClass(col)}">${escapeHtml(row[col.key] ?? '')}</td>`
    )).join('')}</tr>`).join('')
    : `<tr><td class="empty" colspan="${columns.length + 1}">${isAr ? 'لا توجد عناصر مطابقة للتصفية' : 'Aucun élément ne correspond aux filtres'}</td></tr>`;
  const filterText = filters.length
    ? filters.map((f) => `<span><b>${escapeHtml(f.label)} :</b> ${escapeHtml(f.value)}</span>`).join('')
    : `<span>${isAr ? 'بدون تصفية (كل العناصر)' : 'Aucun filtre (tous les éléments)'}</span>`;

  return `<!doctype html><html lang="${isAr ? 'ar' : 'fr'}" dir="${dir}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: ${pageSize}; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 10mm; box-decoration-break: clone; -webkit-box-decoration-break: clone; font-family: ${isAr ? "'Traditional Arabic', 'Amiri', Arial" : 'Arial, Helvetica'}, sans-serif; font-size: 9pt; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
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
    <img src="${escapeHtml(logoEsg)}" alt="ESG">
    <div class="inst">${REPORT_HEADER_LINES.map((line) => `<div>${escapeHtml(line)}</div>`).join('')}</div>
    <img src="${escapeHtml(logoAnp)}" alt="ANP">
  </div>
  <div class="date">${isAr ? 'تاريخ الطبع' : 'Imprimé le'} : ${escapeHtml(printedLabel)}</div>
  <h1>${escapeHtml(title)}</h1>
  ${subtitle ? `<div class="subtitle">${escapeHtml(subtitle)}</div>` : ''}
  <div class="filters">${filterText}</div>
  <table>
    <thead><tr><th class="num">N°</th>${head}</tr></thead>
    <tbody>${body}</tbody>
  </table>
  ${totals.length ? `<div class="totals">${totals.map((t) => `<span>${escapeHtml(t.label)} : ${escapeHtml(t.value)}</span>`).join('')}</div>` : ''}
  <div class="signature">${REPORT_SIGNATURE}</div>
</body></html>`;
}
