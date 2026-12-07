// « États de sortie » : report types, their columns and filters, built from /api/inventory.
// Each row carries its display values (one per column key) plus "_" facets used for filtering
// and "<key>__sort" values when the display value does not sort correctly (dates).

import { technicalStateLabel } from '@/lib/equipment-states';
import {
  getWarehouseDisplayName,
  formatPersonName,
  formatQuantityWithUnit,
} from '@/lib/metadata-fields';
import { parseEquipmentComponents } from '@/lib/equipment-components';
import { formatDate } from '@/lib/date-format';
import { formatDocumentNumber } from '@/lib/c12-display';

export const REPORT_TYPES = [
  {
    id: 'aEq', fr: 'Entrées d’équipements', ar: 'دخول العتاد',
    title: { fr: 'État des acquisitions d’équipements', ar: 'كشف اقتناءات العتاد' },
    filters: ['period', 'place', 'category', 'state'],
    periodLabel: { fr: 'Date d’entrée au magasin', ar: 'تاريخ الدخول إلى المخزن' },
  },
  {
    id: 'aCons', fr: 'Entrées de consommables', ar: 'دخول المستهلكات',
    title: { fr: 'État des acquisitions de consommables', ar: 'كشف اقتناءات المستهلكات' },
    filters: ['period', 'place', 'category'],
    periodLabel: { fr: 'Date d’entrée au magasin', ar: 'تاريخ الدخول إلى المخزن' },
  },
  {
    id: 'rEq', fr: 'Matériel réformé', ar: 'العتاد المصروف من الخدمة',
    title: { fr: 'État du matériel réformé ou déclaré irréparable', ar: 'كشف العتاد المصروف من الخدمة أو المصرح بعدم قابليته للإصلاح' },
    filters: ['period', 'category', 'state'],
    periodLabel: { fr: 'Date de réforme', ar: 'تاريخ الصرف' },
  },
  {
    id: 'dEq', fr: 'Équipements distribués', ar: 'العتاد الموزع',
    title: { fr: 'État des équipements distribués', ar: 'حالة العتاد الموزع' },
    filters: ['period', 'person', 'service', 'category', 'state'],
    periodLabel: { fr: 'Date d’affectation', ar: 'تاريخ التسليم' },
  },
  {
    id: 'iEq', fr: 'Maintenance interne', ar: 'الصيانة الداخلية',
    title: { fr: 'État des équipements en maintenance interne', ar: 'كشف العتاد في الصيانة الداخلية' },
    filters: ['period', 'person', 'service', 'category', 'state'],
    periodLabel: { fr: 'Date de dépôt', ar: 'تاريخ الإيداع' },
  },
  {
    id: 'xEq', fr: 'Réparation externe', ar: 'التصليح الخارجي',
    title: { fr: 'État des équipements en réparation externe', ar: 'كشف العتاد في التصليح الخارجي' },
    filters: ['period', 'person', 'service', 'category', 'state'],
    periodLabel: { fr: 'Date de dépôt', ar: 'تاريخ الإيداع' },
  },
  {
    id: 'dCons', fr: 'Consommables distribués (sorties)', ar: 'المستهلكات الموزعة (الخروج)',
    title: { fr: 'État des sorties de consommables', ar: 'حالة خروج المستهلكات' },
    filters: ['period', 'person', 'service', 'place', 'category'],
    periodLabel: { fr: 'Date de sortie', ar: 'تاريخ الخروج' },
  },
  {
    id: 'mEq', fr: 'Équipements en magasin', ar: 'العتاد بالمخزن',
    title: { fr: 'État des équipements en magasin', ar: 'حالة العتاد بالمخزن' },
    filters: ['period', 'place', 'category', 'state'],
    periodLabel: { fr: 'Date d’acquisition', ar: 'تاريخ الاقتناء' },
  },
  {
    id: 'mCons', fr: 'Consommables en magasin', ar: 'المستهلكات بالمخزن',
    title: { fr: 'État des consommables en magasin', ar: 'حالة المستهلكات بالمخزن' },
    filters: ['place', 'category', 'state'],
  },
  {
    id: 'allEq', fr: 'Tout le parc', ar: 'كل العتاد',
    title: { fr: 'État général du parc d’équipements', ar: 'الحالة العامة لحظيرة العتاد' },
    filters: ['situation', 'period', 'person', 'service', 'place', 'category', 'state'],
    periodLabel: { fr: 'Date (affectation, dépôt ou acquisition)', ar: 'التاريخ (التسليم أو الإيداع أو الاقتناء)' },
  },
];

// key, labels, alignment, monospace, shown by default.
const EQ_COLUMNS = {
  year: { fr: 'Année', ar: 'السنة', align: 'center' },
  inv: { fr: 'N° inventaire', ar: 'رقم الجرد', mono: true },
  des: { fr: 'Désignation', ar: 'التسمية' },
  cat: { fr: 'Catégorie', ar: 'الصنف' },
  brand: { fr: 'Marque', ar: 'العلامة' },
  model: { fr: 'Modèle', ar: 'النموذج' },
  bm: { fr: 'Marque & modèle', ar: 'العلامة والنموذج' },
  sn: { fr: 'N° de série', ar: 'الرقم التسلسلي', mono: true },
  comp: { fr: 'Composants (lot)', ar: 'المكوّنات (حزمة)' },
  state: { fr: 'État technique', ar: 'الحالة التقنية' },
  situation: { fr: 'Situation', ar: 'الوضعية' },
  place: { fr: 'Magasin / emplacement', ar: 'المخزن / مكان التخزين' },
  acq: { fr: 'Date d’acquisition', ar: 'تاريخ الاقتناء', align: 'center' },
  entry: { fr: 'Date d’entrée', ar: 'تاريخ الدخول', align: 'center' },
  reform: { fr: 'Date de réforme', ar: 'تاريخ الصرف', align: 'center' },
  ref: { fr: 'Référence', ar: 'المرجع', mono: true },
  source: { fr: 'Origine / décision', ar: 'المصدر / القرار' },
  who: { fr: 'Bénéficiaire', ar: 'الحائز' },
  rank: { fr: 'Grade & poste', ar: 'الرتبة والمهمة' },
  service: { fr: 'Service / structure', ar: 'المصلحة / الهيكل' },
  repairService: { fr: 'Structure de réparation', ar: 'هيكل التصليح' },
  fault: { fr: 'Panne signalée', ar: 'العطل المبلغ عنه' },
  c12: { fr: 'N° C12', ar: 'سند C12', mono: true },
  c12Date: { fr: 'Date C12', ar: 'تاريخ سند C12', align: 'center' },
  date: { fr: 'Date d’affectation', ar: 'تاريخ التسليم', align: 'center' },
  maintenanceAt: { fr: 'Date de dépôt', ar: 'تاريخ الإيداع', align: 'center' },
  c11: { fr: 'N° C11 (entrée)', ar: 'سند C11 (الدخول)', mono: true },
  c11Date: { fr: 'Date C11', ar: 'تاريخ سند C11', align: 'center' },
  notes: { fr: 'Observations', ar: 'ملاحظات' },
};

const CONS_COLUMNS = {
  year: { fr: 'Année', ar: 'السنة', align: 'center' },
  date: { fr: 'Date', ar: 'التاريخ', align: 'center' },
  c12: { fr: 'N° C12', ar: 'سند C12', mono: true },
  code: { fr: 'Code', ar: 'الرمز', mono: true },
  des: { fr: 'Désignation', ar: 'التسمية' },
  cat: { fr: 'Catégorie', ar: 'الصنف' },
  qty: { fr: 'Quantité', ar: 'الكمية', align: 'end' },
  min: { fr: 'Seuil d’alerte', ar: 'عتبة التنبيه', align: 'end' },
  level: { fr: 'Niveau de stock', ar: 'مستوى المخزون' },
  who: { fr: 'Bénéficiaire', ar: 'المستفيد' },
  rank: { fr: 'Grade & poste', ar: 'الرتبة والمهمة' },
  service: { fr: 'Service / structure', ar: 'المصلحة / الهيكل' },
  place: { fr: 'Magasin', ar: 'المخزن' },
  ref: { fr: 'Référence', ar: 'المرجع', mono: true },
  notes: { fr: 'Observations', ar: 'ملاحظات' },
};

const pickColumns = (catalog, keys, defaults) => keys.map((key) => ({ key, ...catalog[key], def: defaults.includes(key) }));

export const REPORT_COLUMNS = {
  aEq: pickColumns(EQ_COLUMNS,
    ['year', 'entry', 'ref', 'c11', 'c11Date', 'inv', 'des', 'cat', 'brand', 'model', 'bm', 'sn', 'state', 'place', 'notes'],
    ['year', 'entry', 'ref', 'inv', 'des', 'bm', 'sn', 'cat', 'place']),
  aCons: pickColumns(CONS_COLUMNS,
    ['year', 'date', 'ref', 'code', 'des', 'cat', 'qty', 'place', 'notes'],
    ['year', 'date', 'ref', 'code', 'des', 'cat', 'qty', 'place']),
  rEq: pickColumns(EQ_COLUMNS,
    ['year', 'reform', 'ref', 'inv', 'des', 'cat', 'brand', 'model', 'bm', 'sn', 'state', 'source', 'notes'],
    ['year', 'reform', 'ref', 'inv', 'des', 'bm', 'sn', 'cat', 'source']),
  dEq: pickColumns(EQ_COLUMNS,
    ['inv', 'des', 'cat', 'brand', 'model', 'bm', 'sn', 'comp', 'state', 'who', 'rank', 'service', 'c12', 'c12Date', 'date', 'c11', 'c11Date', 'acq', 'notes'],
    ['inv', 'des', 'sn', 'who', 'rank', 'service', 'c12', 'date']),
  iEq: pickColumns(EQ_COLUMNS,
    ['inv', 'des', 'cat', 'brand', 'model', 'sn', 'state', 'who', 'service', 'repairService', 'fault', 'maintenanceAt', 'notes'],
    ['inv', 'des', 'sn', 'state', 'who', 'service', 'fault', 'maintenanceAt']),
  xEq: pickColumns(EQ_COLUMNS,
    ['inv', 'des', 'cat', 'brand', 'model', 'sn', 'state', 'who', 'service', 'repairService', 'fault', 'maintenanceAt', 'notes'],
    ['inv', 'des', 'sn', 'state', 'who', 'repairService', 'fault', 'maintenanceAt']),
  dCons: pickColumns(CONS_COLUMNS,
    ['date', 'c12', 'code', 'des', 'cat', 'qty', 'who', 'rank', 'service', 'place', 'ref', 'notes'],
    ['date', 'c12', 'code', 'des', 'qty', 'who', 'service']),
  mEq: pickColumns(EQ_COLUMNS,
    ['inv', 'des', 'cat', 'brand', 'model', 'bm', 'sn', 'comp', 'state', 'place', 'c11', 'c11Date', 'acq', 'notes'],
    ['inv', 'des', 'bm', 'sn', 'cat', 'place', 'state']),
  mCons: pickColumns(CONS_COLUMNS,
    ['code', 'des', 'cat', 'place', 'qty', 'min', 'level', 'notes'],
    ['code', 'des', 'cat', 'place', 'qty', 'min', 'level']),
  allEq: pickColumns(EQ_COLUMNS,
    ['inv', 'des', 'cat', 'brand', 'model', 'bm', 'sn', 'comp', 'state', 'situation', 'place', 'c11', 'c11Date', 'acq', 'who', 'rank', 'service', 'repairService', 'fault', 'c12', 'c12Date', 'date', 'maintenanceAt', 'notes'],
    ['inv', 'des', 'sn', 'situation', 'place', 'who', 'service', 'state']),
};

export const defaultColumnKeys = (typeId) => REPORT_COLUMNS[typeId].filter((c) => c.def).map((c) => c.key);

const day = (value) => String(value || '').slice(0, 10);
const shortDate = (value) => (value ? formatDate(value) : '—');
const dash = (value) => (value === null || value === undefined || String(value).trim() === '' ? '—' : String(value));

function componentsSummary(equipment) {
  return parseEquipmentComponents(equipment?.components_json)
    .map((component) => {
      const name = component.designation || component.component_type;
      if (component.serial_number) return `${name}: ${component.serial_number}`;
      const quantity = Number(component.quantity) || 1;
      return quantity > 1 ? `${name} ×${quantity}` : name;
    })
    .join(' | ');
}

const rankAndPost = (isAr, rankAr, rankFr, postAr, postFr) => [
  isAr ? rankAr : (rankFr || rankAr),
  isAr ? postAr : (postFr || postAr),
].filter(Boolean).join(' · ') || '—';

function equipmentRow(eq, situation, language) {
  const isAr = language === 'ar';
  const distributed = situation !== 'stock';
  const inMaintenance = situation === 'internal' || situation === 'external';
  const person = distributed ? formatPersonName(eq, language) : '';
  const service = distributed ? (isAr ? eq.custodian_unit_name : (eq.custodian_unit_name_fr || eq.custodian_unit_name)) : '';
  const repairService = situation === 'external' ? eq.external_service : (isAr ? eq.maintenance_unit_name : (eq.maintenance_unit_name_fr || eq.maintenance_unit_name));
  const place = distributed ? '' : getWarehouseDisplayName(eq, language);
  const category = (isAr ? (eq.category_name_ar || eq.category_name) : (eq.category_name_fr || eq.category_name)) || '—';
  const stateCode = eq.technical_state || 'Functional';
  const dateIso = inMaintenance ? day(eq.maintenance_at) : distributed ? day(eq.assigned_at) : day(eq.acquisition_date);
  return {
    inv: dash(eq.inventory_number),
    des: dash(eq.designation),
    cat: category,
    brand: dash(eq.brand),
    model: dash(eq.model),
    bm: [eq.brand, eq.model].filter(Boolean).join(' - ') || '—',
    sn: dash(eq.serial_number),
    comp: componentsSummary(eq) || '—',
    state: technicalStateLabel(stateCode, isAr ? 'ar' : 'fr'),
    situation: situation === 'internal' ? (isAr ? 'صيانة داخلية' : 'Maintenance interne')
      : situation === 'external' ? (isAr ? 'تصليح خارجي' : 'Réparation externe')
        : distributed ? (isAr ? 'موزع' : 'Distribué') : (isAr ? 'بالمخزن' : 'En magasin'),
    place: dash(place),
    acq: shortDate(eq.acquisition_date),
    acq__sort: day(eq.acquisition_date),
    who: dash(person),
    rank: distributed ? rankAndPost(isAr, eq.holder_rank_ar, eq.holder_rank_fr, eq.holder_position_ar, eq.holder_position_fr) : '—',
    service: dash(service),
    repairService: dash(repairService),
    fault: dash(eq.maintenance_fault),
    c12: distributed ? (formatDocumentNumber(eq.c12_number) || '—') : '—',
    c12Date: distributed ? shortDate(day(eq.c12_date)) : '—',
    c12Date__sort: distributed ? day(eq.c12_date) : '',
    c11: dash(eq.c11_number),
    c11Date: shortDate(day(eq.c11_date)),
    c11Date__sort: day(eq.c11_date),
    date: distributed ? shortDate(eq.assigned_at) : '—',
    date__sort: distributed ? day(eq.assigned_at) : '',
    maintenanceAt: inMaintenance ? shortDate(eq.maintenance_at) : '—',
    maintenanceAt__sort: inMaintenance ? day(eq.maintenance_at) : '',
    notes: dash(eq.notes),
    _date: dateIso,
    _person: [eq.holder_name_ar, eq.holder_name_fr, person].filter(Boolean).join(' ').toLowerCase(),
    _service: [service, inMaintenance ? repairService : ''].filter(Boolean).join(' '),
    _place: place && place !== '—' ? place : '',
    _category: category,
    _state: stateCode,
    _situation: situation,
    _unit: '',
    _qty: 0,
  };
}

function acquiredEquipmentRow(eq, language) {
  const row = equipmentRow(eq, 'stock', language);
  const entryDate = day(eq.entry_date || eq.acquisition_date || eq.created_at);
  return {
    ...row,
    year: entryDate ? entryDate.slice(0, 4) : '—',
    year__sort: entryDate ? Number(entryDate.slice(0, 4)) : 0,
    entry: shortDate(entryDate),
    entry__sort: entryDate,
    ref: dash(eq.entry_reference),
    _date: entryDate,
  };
}

function reformEquipmentRow(eq, language) {
  const isAr = language === 'ar';
  const reformDate = day(eq.reform_date);
  const category = (isAr ? (eq.category_name_ar || eq.category_name) : (eq.category_name_fr || eq.category_name)) || '—';
  const stateCode = eq.technical_state || 'Reformed';
  const source = {
    C11: isAr ? 'سند C11 للصرف' : 'C11 de réforme',
    IRREPARABLE: isAr ? 'مصرح بعدم قابليته للإصلاح' : 'Déclaré irréparable',
    STATE: isAr ? 'حالة العتاد' : 'État de l’équipement',
  }[eq.reform_source] || dash(eq.reform_source);
  return {
    year: reformDate ? reformDate.slice(0, 4) : '—',
    year__sort: reformDate ? Number(reformDate.slice(0, 4)) : 0,
    reform: shortDate(reformDate),
    reform__sort: reformDate,
    ref: dash(eq.reform_reference),
    inv: dash(eq.inventory_number),
    des: dash(eq.designation),
    cat: category,
    brand: dash(eq.brand),
    model: dash(eq.model),
    bm: [eq.brand, eq.model].filter(Boolean).join(' - ') || '—',
    sn: dash(eq.serial_number),
    state: technicalStateLabel(stateCode, isAr ? 'ar' : 'fr'),
    source,
    notes: dash(eq.notes),
    _date: reformDate,
    _person: '',
    _service: '',
    _place: '',
    _category: category,
    _state: stateCode,
    _situation: 'reformed',
    _unit: '',
    _qty: 0,
  };
}

function magasinConsumableRow(c, language) {
  const isAr = language === 'ar';
  const place = getWarehouseDisplayName(c.warehouse_name, language);
  const stock = Number(c.stock_quantity) || 0;
  const level = stock <= 0 ? 'empty' : (stock <= Number(c.minimum_stock || 0) ? 'low' : 'ok');
  const category = (isAr ? (c.category_name_ar || c.category_name) : (c.category_name || c.category_name_ar)) || '—';
  return {
    code: dash(c.code),
    des: dash(c.designation),
    cat: category,
    place: dash(place),
    qty: formatQuantityWithUnit(c.stock_quantity, c.unit_of_measure, language),
    qty__sort: stock,
    min: formatQuantityWithUnit(c.minimum_stock || 0, c.unit_of_measure, language),
    min__sort: Number(c.minimum_stock) || 0,
    level: { ok: isAr ? 'عادي' : 'Normal', low: isAr ? 'تحت العتبة' : 'Sous le seuil', empty: isAr ? 'رصيد صفر' : 'Stock nul' }[level],
    notes: dash(c.notes),
    _date: '',
    _person: '',
    _service: '',
    _place: place && place !== '—' ? place : '',
    _category: category,
    _state: level,
    _unit: c.unit_of_measure || '',
    _qty: stock,
  };
}

function distributedConsumableRow(m, language) {
  const isAr = language === 'ar';
  const person = formatPersonName(m, language);
  const service = isAr ? m.unit_name : (m.unit_name_fr || m.unit_name);
  const place = getWarehouseDisplayName(m, language);
  const category = (isAr ? (m.category_name_ar || m.category_name) : (m.category_name || m.category_name_ar)) || '—';
  const quantity = Math.abs(Number(m.quantity)) || 0;
  const date = m.document_date || m.occurred_at;
  return {
    date: shortDate(date),
    date__sort: String(date || ''),
    c12: formatDocumentNumber(m.c12_number) || '—',
    code: dash(m.consumable_code),
    des: dash(m.consumable_designation),
    cat: category,
    qty: formatQuantityWithUnit(quantity, m.unit_of_measure, language),
    qty__sort: quantity,
    who: dash(person),
    rank: rankAndPost(isAr, m.beneficiary_rank_ar, m.beneficiary_rank_fr, m.beneficiary_position_ar, m.beneficiary_position_fr),
    service: dash(service),
    place: dash(place),
    ref: dash(m.reference_number),
    notes: dash(m.notes),
    _date: day(date),
    _person: [m.beneficiary_full_name_ar, m.beneficiary_full_name_fr, person].filter(Boolean).join(' ').toLowerCase(),
    _service: service || '',
    _place: place && place !== '—' ? place : '',
    _category: category,
    _state: '',
    _unit: m.unit_of_measure || '',
    _qty: quantity,
  };
}

function acquiredConsumableRow(m, language) {
  const isAr = language === 'ar';
  const entryDate = day(m.entry_date);
  const place = getWarehouseDisplayName(m, language);
  const category = (isAr ? (m.category_name_ar || m.category_name) : (m.category_name || m.category_name_ar)) || '—';
  const quantity = Number(m.quantity) || 0;
  return {
    year: entryDate ? entryDate.slice(0, 4) : '—',
    year__sort: entryDate ? Number(entryDate.slice(0, 4)) : 0,
    date: shortDate(entryDate),
    date__sort: entryDate,
    ref: dash(m.entry_reference),
    code: dash(m.code),
    des: dash(m.designation),
    cat: category,
    qty: formatQuantityWithUnit(quantity, m.unit_of_measure, language),
    qty__sort: quantity,
    place: dash(place),
    notes: dash(m.notes),
    _date: entryDate,
    _person: '',
    _service: '',
    _place: place && place !== '—' ? place : '',
    _category: category,
    _state: '',
    _unit: m.unit_of_measure || '',
    _qty: quantity,
    _articleId: m.consumable_id || m.code || m.designation,
  };
}

export function buildReportRows(typeId, data, language) {
  const magasin = data?.magasin || {};
  const distributed = data?.distributed || {};
  switch (typeId) {
    case 'aEq': return (data?.acquisitions?.equipment || []).map((eq) => acquiredEquipmentRow(eq, language));
    case 'aCons': return (data?.acquisitions?.consumables || []).map((row) => acquiredConsumableRow(row, language));
    case 'rEq': return (data?.reforms?.equipment || []).map((eq) => reformEquipmentRow(eq, language));
    case 'dEq': return (distributed.equipment || []).map((eq) => equipmentRow(eq, 'distributed', language));
    case 'iEq': return (data?.maintenance?.internal || []).map((eq) => equipmentRow(eq, 'internal', language));
    case 'xEq': return (data?.maintenance?.external || []).map((eq) => equipmentRow(eq, 'external', language));
    case 'mEq': return (magasin.equipment || []).map((eq) => equipmentRow(eq, 'stock', language));
    case 'allEq': return [
      ...(magasin.equipment || []).map((eq) => equipmentRow(eq, 'stock', language)),
      ...(distributed.equipment || []).map((eq) => equipmentRow(eq, 'distributed', language)),
      ...(data?.maintenance?.internal || []).map((eq) => equipmentRow(eq, 'internal', language)),
      ...(data?.maintenance?.external || []).map((eq) => equipmentRow(eq, 'external', language)),
    ];
    case 'mCons': return (magasin.consumables || []).map((c) => magasinConsumableRow(c, language));
    case 'dCons': return (distributed.consumables || []).map((m) => distributedConsumableRow(m, language));
    default: return [];
  }
}

export const EMPTY_REPORT_FILTERS = {
  from: '', to: '', person: '', service: '', place: '', category: '', state: '', situation: '', search: '',
};

export function filterReportRows(rows, filters, columnKeys) {
  const person = filters.person.trim().toLowerCase();
  const search = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.from || filters.to) {
      if (!row._date) return false;
      if (filters.from && row._date < filters.from) return false;
      if (filters.to && row._date > filters.to) return false;
    }
    if (person && !row._person.includes(person)) return false;
    if (filters.service && row._service !== filters.service) return false;
    if (filters.place && row._place !== filters.place) return false;
    if (filters.category && row._category !== filters.category) return false;
    if (filters.state && row._state !== filters.state) return false;
    if (filters.situation && row._situation !== filters.situation) return false;
    if (search) {
      const haystack = columnKeys.map((key) => row[key]).join(' ').toLowerCase();
      if (!haystack.includes(search) && !row._person.includes(search)) return false;
    }
    return true;
  });
}

export function sortReportRows(rows, sortKey, direction, language) {
  if (!sortKey) return rows;
  const factor = direction === 'desc' ? -1 : 1;
  const valueOf = (row) => (row[`${sortKey}__sort`] !== undefined ? row[`${sortKey}__sort`] : row[sortKey]);
  return [...rows].sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor;
    return String(va ?? '').localeCompare(String(vb ?? ''), language === 'ar' ? 'ar' : 'fr', { numeric: true }) * factor;
  });
}

// Distinct values offered by the filter selects, from the unfiltered rows.
export function reportFilterOptions(typeId, rows, language, technicalStates = []) {
  const isAr = language === 'ar';
  const uniq = (field) => [...new Set(rows.map((row) => row[field]).filter(Boolean))]
    .sort((a, b) => String(a).localeCompare(String(b), isAr ? 'ar' : 'fr'));
  const states = typeId === 'mCons'
    ? [
      { value: 'ok', label: isAr ? 'مخزون عادي' : 'Stock normal' },
      { value: 'low', label: isAr ? 'تحت عتبة التنبيه' : 'Sous le seuil d’alerte' },
      { value: 'empty', label: isAr ? 'رصيد صفر' : 'Stock nul' },
    ]
    : [...new Set([...technicalStates, ...rows.map((row) => row._state)].filter(Boolean))]
      .sort((a, b) => technicalStateLabel(a, isAr ? 'ar' : 'fr').localeCompare(technicalStateLabel(b, isAr ? 'ar' : 'fr'), isAr ? 'ar' : 'fr'))
      .map((code) => ({ value: code, label: technicalStateLabel(code, isAr ? 'ar' : 'fr') }));
  const persons = [...new Set(rows.map((row) => row.who).filter((v) => v && v !== '—'))]
    .sort((a, b) => a.localeCompare(b, isAr ? 'ar' : 'fr'));
  return {
    services: uniq('_service'),
    places: uniq('_place'),
    categories: uniq('_category'),
    states,
    persons,
  };
}

export function reportTotals(typeId, rows, language) {
  const isAr = language === 'ar';
  const totals = [{
    label: ['aCons', 'dCons'].includes(typeId) ? (typeId === 'aCons'
      ? (isAr ? 'عدد عمليات الدخول' : 'Nombre d’entrées')
      : (isAr ? 'عدد الحركات' : 'Nombre de sorties'))
      : typeId === 'mCons' ? (isAr ? 'عدد المواد' : 'Nombre d’articles')
        : (isAr ? 'عدد الأجهزة' : 'Nombre d’équipements'),
    value: rows.length,
  }];
  if (typeId === 'allEq') {
    totals.push(
      { label: isAr ? 'بالمخزن' : 'En magasin', value: rows.filter((r) => r._situation === 'stock').length },
      { label: isAr ? 'موزع' : 'Distribués', value: rows.filter((r) => r._situation === 'distributed').length },
      { label: isAr ? 'صيانة داخلية' : 'Maintenance interne', value: rows.filter((r) => r._situation === 'internal').length },
      { label: isAr ? 'تصليح خارجي' : 'Réparation externe', value: rows.filter((r) => r._situation === 'external').length },
    );
  }
  if (typeId === 'mCons' || typeId === 'dCons' || typeId === 'aCons') {
    const byUnit = new Map();
    rows.forEach((row) => {
      const unit = row._unit || (isAr ? 'وحدة' : 'Unité');
      byUnit.set(unit, (byUnit.get(unit) || 0) + row._qty);
    });
    totals.push({
      label: typeId === 'dCons' ? (isAr ? 'الكميات الموزعة' : 'Quantités distribuées')
        : typeId === 'aCons' ? (isAr ? 'الكميات الداخلة' : 'Quantités entrées')
          : (isAr ? 'الكميات' : 'Quantités'),
      value: [...byUnit].map(([unit, qty]) => formatQuantityWithUnit(qty, unit, language)).join(' · ') || '0',
    });
  }
  return totals;
}
