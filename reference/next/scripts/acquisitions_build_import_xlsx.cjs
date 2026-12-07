// Build import-ready Excel files (template "Équipement + O.M & C11") from acq.json
const fs = require('fs');
const path = require('path');
// Resolved from the project's node_modules (this script lives in <project>/scripts)
const ExcelJS = require('exceljs');

if (process.argv.length < 4) {
  console.error('Usage: node scripts/acquisitions_build_import_xlsx.cjs <acq.json> <dossier_sortie>');
  process.exit(1);
}

const groups = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const outDir = process.argv[3];
fs.mkdirSync(outDir, { recursive: true });

const SUPPLIER = 'DCNSI';
const RECIPIENT = 'ESG'; // O.M recipient
const HOLDER = 'C.I';    // holds and manages the equipment (stores, C12, maintenance)
const LOCATION = 'MAG-MAIN';

const HEADERS = ['N° C11', 'N° Inventaire', 'Désignation', 'Marque', 'Modèle', 'N° Série', 'Catégorie', 'N° O.M', 'Date O.M',
  'Année Plan', 'N° Bon Sortie', 'Date Bon Sortie', 'Unité Fournisseur', 'Unité Réceptrice', 'Unité Détentrice', 'Emplacement',
  'Prix Unitaire', 'Observations'];

// One import = one C11: merge register entries that share the same C11 number, date and O.M
const batches = [];
const byKey = new Map();
for (const g of groups) {
  const realC11 = /^\d{4}\/\d+$/.test(g.c11);
  const key = realC11 ? `${g.c11}|${g.date}|${g.om}` : `N${g.no}|${g.c11}`;
  if (!byKey.has(key)) {
    const b = { c11: g.c11, date: g.date, om: g.om, nos: [], notes: [], equipment: [], accessories: [] };
    byKey.set(key, b);
    batches.push(b);
  }
  const b = byKey.get(key);
  b.nos.push(g.no || '—');
  if (g.note) b.notes.push(g.note);
  for (const e of g.equipment) b.equipment.push({ ...e, no: g.no || '—' });
  for (const a of g.accessories) b.accessories.push({ ...a, no: g.no || '—' });
}

function rowFor(b, e) {
  const obs = [
    `Registre acquisitions n°${e.no}`,
    e.extra || null,
    ...b.notes,
  ].filter(Boolean).join(' — ');
  // Fields left blank in the register stay blank (no derived plan year, no default date)
  return [
    c11Number(b), '', e.designation, e.brand || '', '', e.serial, e.category || '', b.om || '', b.date || '',
    '', '', '', SUPPLIER, RECIPIENT, HOLDER, LOCATION, '', obs,
  ];
}

// Register C11 "2025/1" is kept (the app stores it as "C11 01/2025"). Entries without a real
// C11 number get a unique label so they don't take a number from the yearly sequence.
function c11Number(b) {
  if (/^\d{4}\/\d+$/.test(b.c11)) return b.c11;
  const nos = b.nos.filter((n) => n !== '—').join('-');
  return `${b.c11 || 'Sans C11'} (registre n°${nos})`;
}

function styleHeader(ws) {
  const r = ws.getRow(1);
  r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

const widths = [26, 14, 55, 12, 12, 24, 14, 12, 12, 10, 12, 12, 14, 14, 14, 12, 12, 70];
const safe = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-+/g, '-').slice(0, 60);

(async () => {
  const summary = [];
  let idx = 0;
  for (const b of batches) {
    idx++;
    if (!b.equipment.length) continue;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Modele_Import');
    ws.addRow(HEADERS);
    for (const e of b.equipment) ws.addRow(rowFor(b, e));
    ws.columns.forEach((c, i) => { c.width = widths[i]; });
    styleHeader(ws);
    const label = `${String(idx).padStart(2, '0')}_N${b.nos.filter((n) => n !== '—').join('-') || 'x'}_${/^\d/.test(b.c11) ? 'C11-' + b.c11 : (b.c11 || 'sans-C11')}_${b.equipment[0].designation.split(' ').slice(0, 3).join('-')}`;
    const file = `${safe(label)}.xlsx`;
    await wb.xlsx.writeFile(path.join(outDir, file));
    summary.push({ file, b });
  }

  // Master workbook: overview + all rows + accessories without serial (not importable as equipment)
  const wb = new ExcelJS.Workbook();
  const s = wb.addWorksheet('Lots_a_importer');
  s.addRow(['Ordre', 'Fichier à importer', 'N° registre', 'C11 (registre)', 'Date O.M', 'N° O.M', 'Nb équipements', 'Remarques']);
  summary.forEach(({ file, b }, i) => s.addRow([i + 1, file, b.nos.join(', '), b.c11 || 'Sans C11', b.date, b.om, b.equipment.length, b.notes.join(' | ')]));
  [6, 60, 12, 14, 12, 12, 14, 60].forEach((w, i) => { s.getColumn(i + 1).width = w; });
  styleHeader(s);

  const all = wb.addWorksheet('Tous_les_equipements');
  all.addRow(HEADERS);
  for (const { b } of summary) for (const e of b.equipment) all.addRow(rowFor(b, e));
  all.columns.forEach((c, i) => { c.width = widths[i]; });
  styleHeader(all);

  const acc = wb.addWorksheet('Accessoires_sans_serie');
  acc.addRow(['N° registre', 'C11 (registre)', 'Date O.M', 'N° O.M', 'Désignation', 'Quantité']);
  for (const b of batches) for (const a of b.accessories) acc.addRow([a.no, b.c11 || 'Sans C11', b.date, b.om, a.designation, a.quantity]);
  [12, 14, 12, 12, 60, 10].forEach((w, i) => { acc.getColumn(i + 1).width = w; });
  styleHeader(acc);

  await wb.xlsx.writeFile(path.join(outDir, '00_RECAPITULATIF_acquisitions.xlsx'));
  console.log(`${summary.length} import files, ${summary.reduce((n, x) => n + x.b.equipment.length, 0)} equipment rows, ` +
    `${batches.reduce((n, b) => n + b.accessories.length, 0)} accessory lines`);
})();
