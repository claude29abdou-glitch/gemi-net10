// C7 follows the same yearly numbering rule as the other official vouchers:
// 01/YYYY, 02/YYYY, ... (stored with its type prefix to keep the globally
// unique accounting_documents.number column unambiguous).
const ANNUAL_DOCUMENT_TYPES = new Set(['C7', 'C11', 'C12']);

export function isAnnualDocumentType(type) {
  return ANNUAL_DOCUMENT_TYPES.has(String(type || '').trim().toUpperCase());
}

export function documentYear(dateValue, fallbackDate = new Date()) {
  const match = String(dateValue || '').trim().match(/^(\d{4})-/);
  if (match) return Number(match[1]);
  return fallbackDate.getFullYear();
}

// Cancelled documents normally have their number renamed to "<number>_ANNULE_<suffix>"
// so it can be reused. Rows cancelled before that rule existed still hold the plain
// number, which makes the UNIQUE constraint fail when the number is handed out again.
export function freeCancelledDocumentNumbers(database, type = null) {
  const normalizedType = type ? String(type).trim().toUpperCase() : null;
  database.prepare(`
    UPDATE accounting_documents
    SET cancelled_original_number = COALESCE(cancelled_original_number, number),
        number = number || '_ANNULE_' || substr(id, -6),
        updated_at = CURRENT_TIMESTAMP
    WHERE status = 'Cancelled'
      AND number IS NOT NULL
      AND number NOT LIKE '%_ANNULE_%'
      AND (? IS NULL OR type = ?)
  `).run(normalizedType, normalizedType);
}

// C12 réintégrations (movement kind "restitution") have their own yearly sequence,
// running in parallel with distributions. They are stored as "C12R NN/YYYY" so the
// UNIQUE number column stays unambiguous; the printed/displayed number drops the
// prefix (see formatC12DisplayNumber), so both read "NN/YYYY".
export const C12_RESTITUTION_PREFIX = 'C12R';

// C12 distributions that contain only consumables have their own yearly sequence too,
// stored as "C12C NN/YYYY" and displayed as "C12 NN/YYYY". A C12 that mixes equipment
// and consumables is an equipment distribution and uses the main "C12" series.
export const C12_CONSUMABLE_PREFIX = 'C12C';

export function annualSeriesPrefix(type, movementKind = null, { consumablesOnly = false } = {}) {
  const normalizedType = String(type || '').trim().toUpperCase();
  if (normalizedType === 'C12' && movementKind === 'restitution') return C12_RESTITUTION_PREFIX;
  if (normalizedType === 'C12' && consumablesOnly && (!movementKind || movementKind === 'distribution')) {
    return C12_CONSUMABLE_PREFIX;
  }
  return normalizedType;
}

export function nextAnnualDocumentNumber(database, type, year = new Date().getFullYear(), { movementKind = null, consumablesOnly = false } = {}) {
  const normalizedType = String(type || '').trim().toUpperCase();
  const normalizedYear = Number(year);
  const prefix = annualSeriesPrefix(normalizedType, movementKind, { consumablesOnly });

  if (!isAnnualDocumentType(normalizedType)) {
    throw new Error(`Le type ${normalizedType || 'inconnu'} ne possède pas de séquence annuelle`);
  }
  if (!Number.isInteger(normalizedYear) || normalizedYear < 1900 || normalizedYear > 9999) {
    throw new Error('Année de numérotation invalide');
  }

  freeCancelledDocumentNumbers(database, normalizedType);
  const rows = database
    .prepare("SELECT number FROM accounting_documents WHERE type = ? AND status != 'Cancelled' AND number NOT LIKE '%_ANNULE_%'")
    .all(normalizedType);
  // The main series also accepts bare "NN/YYYY"; the C12R / C12C series require their prefix.
  const pattern = prefix === normalizedType
    ? new RegExp(`^(?:${normalizedType}[\\s-]*)?(\\d+)\\/${normalizedYear}$`, 'i')
    : new RegExp(`^${prefix}[\\s-]*(\\d+)\\/${normalizedYear}$`, 'i');
  const usedSequences = new Set();

  for (const row of rows) {
    const match = String(row.number || '').trim().match(pattern);
    if (!match) continue;
    const sequence = Number(match[1]);
    if (Number.isInteger(sequence) && sequence > 0) {
      usedSequences.add(sequence);
    }
  }

  let candidate = 1;
  while (usedSequences.has(candidate)) {
    candidate += 1;
  }

  return `${prefix} ${String(candidate).padStart(2, '0')}/${normalizedYear}`;
}

export function nextSequentialDocumentNumber(database, type) {
  const normalizedType = String(type || '').trim().toUpperCase();
  const ranges = {
    C7: [70001, 79999],
    C11: [110001, 119999],
    C12: [120001, 129999],
  };
  const [start, end] = ranges[normalizedType] || [1, 999999];
  freeCancelledDocumentNumbers(database, normalizedType);
  const rows = database
    .prepare("SELECT number FROM accounting_documents WHERE type = ? AND status != 'Cancelled' AND number NOT LIKE '%_ANNULE_%'")
    .all(normalizedType);
  const used = new Set(
    rows
      .map((row) => Number(String(row.number || '').replace(/\D/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0)
  );
  let candidate = start;
  while (candidate <= end && used.has(candidate)) candidate += 1;
  if (candidate > end) throw new Error(`La plage de numérotation ${normalizedType} est épuisée`);
  return String(candidate);
}

