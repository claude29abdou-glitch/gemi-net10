import { randomUUID } from 'node:crypto';
import { freezeDocumentReferences } from './document-history.js';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;
const nullable = (value) => (value === undefined || value === null || String(value).trim() === '' ? null : String(value).trim());

const YES = new Set(['نعم', 'oui', 'yes', 'o', 'y', '1', 'true', 'x']);
const NO = new Set(['لا', 'non', 'no', 'n', '0', 'false']);

function parseYesNo(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return null;
  if (YES.has(v)) return true;
  if (NO.has(v)) return false;
  return undefined;
}

// Bulk create / update of organizational units from the structures template.
// All-or-nothing: any row error blocks the whole write. `dry_run` returns the report only.
export function importStructures(db, body, onImported = () => {}) {
  const mode = body.mode === 'update' ? 'update' : 'skip';
  const dryRun = Boolean(body.dry_run);
  const input = Array.isArray(body.rows) ? body.rows : [];
  if (!input.length) return { error: 'Le fichier ne contient aucune structure' };
  if (input.length > 2000) return { error: 'Maximum 2000 structures par importation' };

  const existing = db.prepare('SELECT id, code, parent_id, is_accounting_entity FROM organizational_units').all();
  const byCode = new Map(existing.map((u) => [String(u.code).trim().toUpperCase(), u]));
  const byId = new Map(existing.map((u) => [u.id, u]));
  const warehouseCount = db.prepare('SELECT COUNT(*) AS count FROM warehouses WHERE organizational_unit_id = ?');

  const rows = input.map((raw, index) => {
    const row = {
      line: Number(raw.line) || index + 2,
      code: nullable(raw.code)?.toUpperCase() || '',
      name_ar: nullable(raw.name_ar),
      name_fr: nullable(raw.name_fr),
      parent_code: nullable(raw.parent_code)?.toUpperCase() || null,
      accounting: parseYesNo(raw.is_accounting_entity),
      observations: nullable(raw.observations),
      errors: [],
    };
    row.existing = row.code ? byCode.get(row.code) || null : null;
    row.status = row.existing ? (mode === 'update' ? 'update' : 'skip') : 'create';
    return row;
  });

  const fileCodes = new Map();
  for (const row of rows) {
    if (!row.code) row.errors.push('الرمز إلزامي — Code obligatoire');
    if (!row.name_ar && !row.name_fr) row.errors.push('التسمية إلزامية — Désignation obligatoire');
    if (row.accounting === undefined) row.errors.push('قيمة «جهة محاسبية» يجب أن تكون نعم أو لا — Oui/Non attendu');
    if (row.code && fileCodes.has(row.code)) row.errors.push(`رمز مكرر في الملف (السطر ${fileCodes.get(row.code)}) — Code en double`);
    else if (row.code) fileCodes.set(row.code, row.line);
  }

  // Final parent of every code after the import (file rows that are written override the DB).
  const written = rows.filter((r) => r.status !== 'skip' && r.code);
  const finalParent = new Map(existing.map((u) => [String(u.code).trim().toUpperCase(), u.parent_id ? byId.get(u.parent_id)?.code?.toUpperCase() || null : null]));
  for (const row of written) finalParent.set(row.code, row.parent_code);

  for (const row of written) {
    if (row.parent_code) {
      if (row.parent_code === row.code) row.errors.push('لا يمكن أن تكون المصلحة أماً لنفسها — Parent = elle-même');
      else if (!fileCodes.has(row.parent_code) && !byCode.has(row.parent_code)) {
        row.errors.push(`المصلحة الأم ${row.parent_code} غير موجودة — Parent introuvable`);
      }
    }
    const seen = new Set([row.code]);
    let cursor = finalParent.get(row.code);
    while (cursor) {
      if (seen.has(cursor)) { row.errors.push('حلقة في التسلسل الهرمي — Boucle hiérarchique'); break; }
      seen.add(cursor);
      cursor = finalParent.get(cursor);
    }
    if (row.status === 'update' && row.accounting === false && row.existing.is_accounting_entity
      && warehouseCount.get(row.existing.id).count) {
      row.errors.push('هذه المصلحة تسير مخازن ولا يمكن إلغاء صفتها المحاسبية — Gère des magasins');
    }
  }

  const summary = {
    total: rows.length,
    create: rows.filter((r) => r.status === 'create').length,
    update: rows.filter((r) => r.status === 'update').length,
    skip: rows.filter((r) => r.status === 'skip').length,
    errors: rows.filter((r) => r.errors.length).length,
  };
  const report = {
    success: summary.errors === 0,
    dry_run: dryRun,
    mode,
    summary,
    rows: rows.map((r) => ({
      line: r.line, code: r.code, name_ar: r.name_ar, name_fr: r.name_fr,
      parent_code: r.parent_code, status: r.status, errors: r.errors,
    })),
  };
  if (summary.errors) return { ...report, error: `${summary.errors} سطر يحتوي على أخطاء — aucune donnée enregistrée` };
  if (dryRun || !written.length) return report;

  db.transaction(() => {
    if (summary.update) freezeDocumentReferences(db);
    const insert = db.prepare(`
      INSERT INTO organizational_units (id, code, name, name_fr, name_ar, observations, is_accounting_entity, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const update = db.prepare(`
      UPDATE organizational_units SET name = ?, name_fr = COALESCE(?, name_fr), name_ar = COALESCE(?, name_ar),
        observations = COALESCE(?, observations), is_accounting_entity = COALESCE(?, is_accounting_entity),
        is_active = 1, archived_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    const ids = new Map(existing.map((u) => [String(u.code).trim().toUpperCase(), u.id]));
    // Pass 1: create / update the units themselves; pass 2: link parents once every id exists.
    for (const row of written) {
      const acc = row.accounting === null ? null : (row.accounting ? 1 : 0);
      if (row.status === 'create') {
        const id = makeId('unit');
        ids.set(row.code, id);
        insert.run(id, row.code, row.name_fr || row.name_ar, row.name_fr, row.name_ar, row.observations, acc ?? 0);
      } else {
        const name = row.name_fr || row.name_ar;
        update.run(name, row.name_fr, row.name_ar, row.observations, acc, row.existing.id);
      }
    }
    const setParent = db.prepare('UPDATE organizational_units SET parent_id = ? WHERE id = ?');
    for (const row of written) setParent.run(row.parent_code ? ids.get(row.parent_code) : null, ids.get(row.code));
    onImported({ mode, ...summary });
  }).immediate();

  return { ...report, message: `تم إنشاء ${summary.create} وتحديث ${summary.update} مصلحة` };
}
