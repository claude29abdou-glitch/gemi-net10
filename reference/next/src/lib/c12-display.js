// Strips the C12 / C12R / C12C prefix: réintégrations ("C12R NN/YYYY") and consumable
// distributions ("C12C NN/YYYY") have their own sequences but are printed with the same
// "NN/YYYY" form as equipment distributions.
export function formatC12DisplayNumber(value) {
  const number = String(value || '').trim();
  if (!number) return '';
  return number.replace(/^C\s*12[RC]?(?![A-Z0-9])[\s\-–—/:]*/i, '').trim();
}

// Full number for lists and headers: "C12R 01/2026" / "C12C 01/2026" are shown as "C12 01/2026".
export function formatDocumentNumber(value) {
  return String(value || '').trim().replace(/^C12[RC](?=[\s-])/i, 'C12');
}

export function defineArabicRank(value) {
  const rank = String(value || '').trim();
  if (!rank) return '';
  return rank.startsWith('ال') ? rank : `ال${rank}`;
}

export function formatC12BeneficiaryIdentity(rank, fullName) {
  return [defineArabicRank(rank), String(fullName || '').trim()].filter(Boolean).join(' ');
}

// Printed designation of an equipment line: "Micro portable - HP ProBook 450".
// Brand or model already written in the designation is not repeated.
export function formatC12LineDesignation(designation, brand, model) {
  const base = String(designation || '').trim();
  const lower = base.toLowerCase();
  const extra = [brand, model]
    .map((value) => String(value || '').trim())
    .filter((value) => value && !lower.includes(value.toLowerCase()));
  if (extra.length === 0) return base;
  return base ? `${base} - ${extra.join(' ')}` : extra.join(' ');
}

export function hasC12ConsumableItems(items) {
  return Array.isArray(items) && items.some((item) => Boolean(item?.consumable_id));
}

export const KNOWN_UNIT_ARABIC_MAP = {
  'Centre Informatique': 'مركز الإعلام الآلي',
  'Division Informatique et Documentation': 'قسم الإعلام الآلي والتوثيق',
  'Division des Enseignements': 'قسم التعليم',
  'Departement Art Militaire': 'دائرة الفن العسكري',
  'Cours Simulation et Automatisation': 'دروس المحاكاة والأتمتة',
  'Professeur Informatique': 'أستاذ الإعلام الآلي',
  'Bureau gestion et maintenance': 'مكتب التسيير وصيانة عتاد الإعلام الآلي',
  'Commandement Général - École Supérieure de Guerre': 'القيادة العامة - المدرسة العليا الحربية',
  'DCNSI — Service Approvisionneur Externe': 'DCNSI — المصلحة الممونة الخارجية',
  "Direction de l'Ecole": 'مديرية المدرسة',
  "Direction de l'École": 'مديرية المدرسة',
  'Bureau Suivi et Maintenance': 'مكتب التسيير والصيانة',
  'Magasin Principal': 'المخزن الرئيسي',
  'Magasin 2': 'المخزن 2',
};

export function toArabicUnitName(val) {
  if (!val) return '';
  if (typeof val === 'object') {
    return val.name_ar || val.label_ar || toArabicUnitName(val.name || val.label);
  }
  const str = String(val).trim();
  if (/[\u0600-\u06FF]/.test(str)) return str;
  if (KNOWN_UNIT_ARABIC_MAP[str]) return KNOWN_UNIT_ARABIC_MAP[str];
  const found = Object.entries(KNOWN_UNIT_ARABIC_MAP).find(
    ([k]) => k.toLowerCase() === str.toLowerCase()
  );
  if (found) return found[1];
  return str;
}

export function cleanLineNomenclature(nom, isComponent = false) {
  if (!nom) return '';
  // Match "LotTitle (ComponentDesignation)"
  const match = isComponent && String(nom).match(/^(.+?)\s*\((.+?)\)(?:\s*\[.+?\])?$/);
  if (match) {
    return match[2].trim();
  }
  return String(nom).replace(/\s*\[أصل:.*?\]/g, '').trim();
}

// Official documents (C7 / C11 / C12) show the device serial number only, never the
// inventory number: strips "[أصل: INV]", "[INV]", "أصل الحزمة: INV" and similar references.
export function stripInventoryRefs(text) {
  if (!text) return '';
  return String(text)
    .replace(/\s*\[\s*(?:أصل|Lot)\s*:[^\]]*\]/gi, '')
    .replace(/\s*\[\s*[A-Za-z\-]*[\d][\w\-\/]*\s*\]/g, '')
    .replace(/(?:^|\s+-\s+)(?:أصل الحزمة|مقتطع من الحزمة)\s*:\s*\S+/g, '')
    .replace(/^\s*-\s+/, '')
    .trim();
}

export function extractC12LotHeaders(doc, lines = []) {
  const rawSnapshot = doc?.snapshot;
  const snapshot = typeof rawSnapshot === 'string'
    ? (() => { try { return JSON.parse(rawSnapshot); } catch { return {}; } })()
    : (rawSnapshot || {});

  const headers = [];
  const seen = new Set();

  // 1. From snapshot.lots
  if (Array.isArray(snapshot.lots)) {
    snapshot.lots.forEach((lot) => {
      if (!lot) return;
      const title = stripInventoryRefs(lot.title || lot.designation);
      if (title && !seen.has(title)) {
        seen.add(title);
        headers.push({ text: title, isDetached: Boolean(lot.is_detached) });
      }
    });
  }

  // 2. From snapshot.lot_titles
  if (Array.isArray(snapshot.lot_titles)) {
    snapshot.lot_titles.forEach((t) => {
      if (t && !seen.has(t)) {
        seen.add(t);
        const clean = stripInventoryRefs(t);
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          headers.push({ text: clean, isDetached: false });
        }
      }
    });
  }

  // 3. From lines (inspecting nomenclature and parent_inventory_number)
  const items = (lines && lines.length) ? lines : (doc?.items || []);
  items.forEach((line) => {
    if (!line) return;
    const nom = line.nomenclature || '';
    const match = String(nom).match(/^(.+?)\s*\((.+?)\)(?:\s*\[.+?\])?$/);
    if (match) {
      const lotName = match[1].trim();
      if (lotName && !seen.has(lotName)) {
        seen.add(lotName);
        headers.push({ text: lotName, isDetached: false });
      }
    }
  });

  return headers;
}

