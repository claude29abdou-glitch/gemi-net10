// Maps rows read from the structures template (Arabic or French headers) to the
// canonical fields expected by the `import_structures` administration action.
import { normalizeKey } from './import-templates.js';

const STRUCTURE_COLUMN_ALIASES = {
  code: ['رمز المصلحة', 'رمز الهيكل', 'رمز الهيكل / المصلحة', 'الرمز', 'code structure', 'code'],
  name_ar: ['التسمية بالعربية', 'الاسم بالعربية', 'nom arabe', 'désignation (arabe)', 'designation arabe'],
  name_fr: ['التسمية بالفرنسية', 'الاسم بالفرنسية', 'nom francais', 'désignation (français)', 'designation francais'],
  parent_code: ['رمز المصلحة الأعلى', 'رمز الهيكل الأعلى', 'رمز المصلحة الام', 'code structure parente', 'code parent'],
  is_accounting_entity: ['جهة محاسبية نعم لا', 'جهة محاسبية', 'entite comptable oui non', 'entité comptable'],
  observations: ['ملاحظات ووصف', 'ملاحظات', 'observations'],
};

// Headers carry a trailing "*" on required columns and "(...)" hints; drop them before matching.
const cleanHeader = (header) => normalizeKey(String(header || '').replace(/[*]/g, '')).trim();

const ALIAS_LOOKUP = new Map(
  Object.entries(STRUCTURE_COLUMN_ALIASES).flatMap(([key, aliases]) => aliases.map((alias) => [cleanHeader(alias), key]))
);

export function mapStructureRows(rawRows = []) {
  const rows = [];
  const recognized = new Set();
  rawRows.forEach((raw, index) => {
    const row = { line: index + 2 };
    for (const [header, value] of Object.entries(raw || {})) {
      const key = ALIAS_LOOKUP.get(cleanHeader(header));
      if (!key) continue;
      recognized.add(key);
      row[key] = String(value ?? '').trim();
    }
    if (row.code || row.name_ar || row.name_fr) rows.push(row);
  });
  if (rawRows.length && !recognized.has('code')) {
    throw new Error('عمود «رمز_المصلحة» غير موجود في الورقة الأولى من الملف — Colonne « Code_Structure » introuvable');
  }
  return rows;
}
