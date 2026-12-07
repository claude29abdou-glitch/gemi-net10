'use client';

import { formatDate as formatDisplayDate } from '@/lib/date-format';

// Printable « BON DE DEPOT » and « BON D'ENLEVEMENT » (A4 portrait, one page each).
// Printed from a hidden iframe so the app's landscape print rules (C11/C12) do not apply.
// Like the C7 / C11 / C12 documents, the vouchers identify the device by its serial
// number only: the inventory number is never printed.

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const multiline = (value) => escapeHtml(value).replace(/\n/g, '<br>');

function formatDate(value) {
  return formatDisplayDate(value);
}

const orSlash = (value) => (value && String(value).trim() ? escapeHtml(value) : '/');

const STYLES = `
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 10.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { width: 100%; height: 297mm; padding: 12mm 14mm; display: flex; flex-direction: column; }
  .republic { text-align: center; font: 700 11pt 'Times New Roman', serif; letter-spacing: 1.5px; padding-bottom: 2mm; border-bottom: 1.5px solid #111; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 4mm; }
  .hierarchy { width: 84mm; text-align: center; font-weight: 700; font-size: 8.8pt; line-height: 1.45; }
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
  .spacer { flex: 1; }
  .observation { margin-top: 6mm; border: 1.5px solid #111; padding: 2.5mm 4mm; font: 700 10pt 'Times New Roman', serif; text-align: center; }
  .footer { margin-top: 3mm; display: flex; justify-content: space-between; font-size: 8pt; color: #555; }
`;

function header(dateLabel, dateValue, number) {
  return `
    <div class="republic">REPUBLIQUE ALGERIENNE DEMOCRATIQUE ET POPULAIRE</div>
    <div class="head">
      <div class="hierarchy">
        <div>MINISTERE DE LA DEFENSE NATIONALE</div>
        <div class="sep"></div>
        <div>ETAT-MAJOR DE L'ARMEE NATIONALE POPULAIRE</div>
        <div class="sep"></div>
        <div>ECOLE SUPERIEURE DE GUERRE<br>LE DEFUNT PRESIDENT ALI KAFI</div>
        <div class="sep"></div>
        <div>DIVISION INFORMATIQUE ET DOCUMENTATION</div>
      </div>
      <table class="meta">
        <tr><td>N°</td><td>${escapeHtml(number)}</td></tr>
        <tr><td>${dateLabel}</td><td>${escapeHtml(formatDate(dateValue))}</td></tr>
      </table>
    </div>`;
}

function equipmentTable(caseRow) {
  return `
    <div class="section">
      <div class="section-title">Identification du matériel</div>
      <table class="fields">
        <tr><th>Désignation</th><td>${orSlash(caseRow.designation)}</td></tr>
        <tr><th>N° de série</th><td class="mono">${orSlash(caseRow.serial_number)}</td></tr>
        <tr><th>Dépositaire</th><td>${orSlash(caseRow.depositor_name)}</td></tr>
        <tr><th>Position</th><td>${orSlash(caseRow.holder_position)}</td></tr>
      </table>
    </div>`;
}

function panels(leftTitle, leftBody, rightTitle, rightBody) {
  return `
    <div class="section panels">
      <div class="panel"><div class="section-title">${leftTitle}</div><div class="body">${multiline(leftBody || '')}</div></div>
      <div class="panel"><div class="section-title">${rightTitle}</div><div class="body">${multiline(rightBody || '')}</div></div>
    </div>`;
}

function sheet(title, content, extraClass = '') {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title><style>${STYLES}</style></head>
    <body><div class="sheet ${extraClass}">${content}</div></body></html>`;
}

export function bonDepotHtml(caseRow) {
  return sheet(`Bon de dépôt ${escapeHtml(caseRow.deposit_number)}`, `
    ${header('Le', caseRow.deposited_at, caseRow.deposit_number)}
    <div class="title"><h1>BON DE DEPOT</h1><small>Matériel informatique</small></div>
    ${equipmentTable(caseRow)}
    ${panels('Résumé de la panne', caseRow.fault_description, 'Câbles et accessoires', caseRow.accessories)}
    <div class="section signatures two">
      <div class="sign"><div class="label">LE DEPOSITAIRE</div><div class="space"></div></div>
      <div class="sign"><div class="label">LE RESPONSABLE DE MAINTENANCE</div><div class="space"></div></div>
    </div>
    <div class="spacer"></div>
    <div class="observation">OBSERVATION : CE BON EST OBLIGATOIRE LORS DE LA RÉINTÉGRATION DU MATÉRIEL.</div>
  `);
}

export function bonEnlevementHtml(caseRow) {
  return sheet(`Bon d'enlèvement ${escapeHtml(caseRow.pickup_number)}`, `
    ${header('Le', caseRow.pickup_at, caseRow.pickup_number)}
    <div class="title"><h1>BON D'ENLEVEMENT</h1><small>Equipement</small></div>
    ${equipmentTable(caseRow)}
    ${caseRow.deposit_number ? `<div class="footer"><span>Réf. bon de dépôt N° ${escapeHtml(caseRow.deposit_number)}${caseRow.deposited_at ? ` du ${escapeHtml(formatDate(caseRow.deposited_at))}` : ''}</span><span></span></div>` : ''}
    ${panels("Nature de l'intervention", caseRow.intervention_summary, 'Câbles et accessoires', caseRow.accessories)}
    <div class="section signatures two tall">
      <div class="sign wide"><div class="label ar">مسؤول مكتب الصيانة</div><div class="space"></div></div>
      <div class="sign"><div class="label ar">رئيس مركز الإعلام الآلي</div><div class="space"></div></div>
      <div class="sign"><div class="label ar">رئيس المصلحة المعنية</div><div class="space"></div></div>
      <div class="sign wide"><div class="label ar">رئيس قسم الإعلام الآلي والتوثيق</div><div class="space"></div></div>
    </div>
  `, 'compact');
}

export function printHtml(html) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();
  frame.onload = null;
  const imageLoads = [...doc.images].map((image) => image.complete ? Promise.resolve() : new Promise((resolve) => {
    image.addEventListener('load', resolve, { once: true });
    image.addEventListener('error', resolve, { once: true });
  }));
  Promise.race([Promise.all(imageLoads), new Promise((resolve) => setTimeout(resolve, 1500))]).then(() => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 1000);
  });
}
