import { getCategoryDisplayName } from './metadata-fields.js';

export const EQUIPMENT_COMPONENT_TYPES = [
  { value: 'SYSTEM_UNIT', label: 'الوحدة المركزية / الجهاز', label_ar: 'الوحدة المركزية / الجهاز', label_fr: 'Unité Centrale / Boîtier' },
  { value: 'MONITOR', label: 'الشاشة', label_ar: 'الشاشة', label_fr: 'Écran' },
  { value: 'STORAGE_DRIVE', label: 'قرص التخزين HDD / SSD', label_ar: 'قرص التخزين HDD / SSD', label_fr: 'Disque / Stockage HDD/SSD' },
  { value: 'KEYBOARD', label: 'لوحة المفاتيح', label_ar: 'لوحة المفاتيح', label_fr: 'Clavier' },
  { value: 'MOUSE', label: 'الفأرة', label_ar: 'الفأرة', label_fr: 'Souris' },
  { value: 'VIDEO_CABLE', label: 'كابل الشاشة VGA / HDMI', label_ar: 'كابل الشاشة VGA / HDMI', label_fr: 'Câble Vidéo VGA/HDMI' },
  { value: 'POWER_CABLE', label: 'كوابل التغذية / الطاقة', label_ar: 'كوابل التغذية / الطاقة', label_fr: 'Câbles d’Alimentation' },
  { value: 'POWER_ADAPTER', label: 'الشاحن / محول الطاقة', label_ar: 'الشاحن / محول الطاقة', label_fr: 'Chargeur / Adaptateur' },
  { value: 'BATTERY', label: 'البطارية', label_ar: 'البطارية', label_fr: 'Batterie' },
  { value: 'NETWORK_MODULE', label: 'وحدة / كابل الشبكة', label_ar: 'وحدة / كابل الشبكة', label_fr: 'Module / Câble Réseau' },
  { value: 'NETWORK_CABLE', label: 'كابل الشبكة', label_ar: 'كابل الشبكة', label_fr: 'Câble Réseau' },
  { value: 'RAM', label: 'الذاكرة الحية RAM', label_ar: 'الذاكرة الحية RAM', label_fr: 'Mémoire Vive RAM' },
  { value: 'OTHER', label: 'مكوّن آخر', label_ar: 'مكوّن آخر', label_fr: 'Autre Composant' },
];

// Simple accessories counted by quantity, without a serial number.
export const SERIAL_LESS_COMPONENT_TYPES = ['VIDEO_CABLE', 'POWER_CABLE', 'NETWORK_CABLE'];

export const isSerialLessComponentType = (type) => SERIAL_LESS_COMPONENT_TYPES.includes(String(type || '').toUpperCase());

// Accessory model references may be written in S/N and shared by several articles.
// Inventory numbers continue to identify the physical items.
const REPEATABLE_ACCESSORY_TYPES = new Set(['KEYBOARD', 'MOUSE', 'POWER_ADAPTER', 'BATTERY', 'VIDEO_CABLE', 'POWER_CABLE', 'NETWORK_CABLE']);
export function allowsRepeatedAccessoryNumber(item = {}) {
  if (REPEATABLE_ACCESSORY_TYPES.has(String(item.component_type || '').toUpperCase())) return true;
  const label = [item.designation, item.name_fr, item.name_ar].filter(Boolean).join(' ').toLowerCase();
  return /clavier|souris|chargeur|adaptateur|batterie|keyboard|mouse|charger|battery|لوحة المفاتيح|فأرة|الفأرة|شاحن|بطارية|كابل|câble|cable/.test(label);
}

// Whether an item keeps a serial number of its own. A desktop set (lot) has none: its
// "Unité centrale" component carries it. A laptop or an all-in-one is one physical
// device whose components are only accessories (charger, battery, drive...), so the
// device itself carries the serial number.
export function itemCarriesOwnSerial(components = []) {
  const list = Array.isArray(components) ? components : [];
  return !list.some((component) => isSystemUnitComponent(component));
}

export function isSystemUnitComponent(component) {
  return ['SYSTEM_UNIT', 'CENTRAL_UNIT'].includes(String(component?.component_type || '').toUpperCase());
}

// Brand / model of a lot component on a C12. Only the system unit takes the device's
// brand and model; an accessory (charger, mouse, drive...) keeps its own, possibly empty.
export function componentBrandModel(component, equipment, custom = null) {
  const own = (key) => {
    const customValue = custom?.[key];
    if (typeof customValue === 'string' && customValue.trim()) return customValue.trim();
    return String(component?.[key] || '').trim();
  };
  const brand = own('brand');
  const model = own('model');
  if (!isSystemUnitComponent(component)) return { brand, model };
  return {
    brand: brand || String(equipment?.brand || '').trim(),
    model: model || String(equipment?.model || '').trim(),
  };
}

export const EQUIPMENT_COMPOSITION_PROFILES = [
  { value: 'DESKTOP_SET', label: 'حاسوب مكتبي كامل (Lot مركب)', label_ar: 'حاسوب مكتبي كامل (Lot مركب)', label_fr: 'Poste Fixe Complet (Lot composite)' },
  { value: 'WORKSTATION', label: 'محطة رسومية (Lot مركب)', label_ar: 'محطة رسومية (Lot مركب)', label_fr: 'Station graphique (Lot composite)' },
  { value: 'ALL_IN_ONE', label: 'حاسوب All-in-One', label_ar: 'حاسوب All-in-One', label_fr: 'Poste All-in-One' },
  { value: 'PORTABLE', label: 'حاسوب محمول', label_ar: 'حاسوب محمول', label_fr: 'Ordinateur Portable' },
  { value: 'SINGLE', label: 'جهاز مستقل برقم رئيسي فقط', label_ar: 'جهاز مستقل برقم رئيسي فقط', label_fr: 'Équipement Autonome' },
  { value: 'CUSTOM', label: 'تركيب مخصص', label_ar: 'تركيب مخصص', label_fr: 'Composition Personnalisée' },
];

export function getComponentTypeLabel(type, lang = 'ar') {
  const match = EQUIPMENT_COMPONENT_TYPES.find((item) => item.value === type);
  if (!match) return lang === 'fr' ? 'Autre Composant' : 'مكوّن آخر';
  return lang === 'fr' ? match.label_fr : match.label_ar;
}

export function getProfileLabel(profile, lang = 'ar') {
  const match = EQUIPMENT_COMPOSITION_PROFILES.find((item) => item.value === profile);
  if (!match) return lang === 'fr' ? 'Autre' : 'آخر';
  return lang === 'fr' ? match.label_fr : match.label_ar;
}

export function getDefaultCategoryForComponentType(type, categories = []) {
  const t = String(type || '').toUpperCase();
  let targetCode = 'PERIPHERALS';
  if (t === 'MONITOR') targetCode = 'DISPLAYS';
  else if (t === 'SYSTEM_UNIT' || t === 'CENTRAL_UNIT') targetCode = 'PC-DESK';
  else if (t === 'STORAGE_DRIVE') targetCode = 'STORAGE';
  else if (['KEYBOARD', 'MOUSE', 'VIDEO_CABLE', 'POWER_CABLE', 'NETWORK_CABLE'].includes(t)) targetCode = 'PERIPHERALS';
  else if (['POWER_ADAPTER', 'BATTERY'].includes(t)) targetCode = 'UPS';
  else if (t === 'NETWORK_MODULE') targetCode = 'NETWORK';
  else if (t === 'RAM') targetCode = 'COMPONENTS';

  if (!categories || categories.length === 0) return { code: targetCode };

  // 1. Direct match by code
  const exact = categories.find((c) => String(c.code).toUpperCase() === targetCode);
  if (exact) return exact;

  // 2. Specific matching fallbacks
  if (targetCode === 'DISPLAYS') {
    const disp = categories.find((c) => /شاش|ecran|écran|monit|display/i.test(c.name || c.name_fr || ''));
    if (disp) return disp;
  }
  if (targetCode === 'STORAGE' || targetCode === 'PERIPHERALS' || targetCode === 'COMPONENTS') {
    const pcDesk = categories.find((c) => String(c.code).toUpperCase() === 'PC-DESK');
    if (pcDesk) return pcDesk;
  }

  return categories[0] || { code: targetCode };
}

const template = (component_type, designation, brand = '', model = '', inventory_number = '', category_id = null) => ({
  component_type,
  designation,
  brand,
  model,
  serial_number: '',
  inventory_number,
  category_id,
  notes: '',
  quantity: 1,
  tracks_serial: !isSerialLessComponentType(component_type),
});

// Quantity of identical items in one component line (cables...). Serial-tracked items are always 1.
export function cleanComponentQuantity(value) {
  const quantity = Math.floor(Number(value) || 1);
  return Math.max(1, Math.min(999, quantity));
}

export function defaultCompositionProfile(category) {
  const code = String(category?.code || '').toUpperCase();
  const name = String(category?.name || '').toLowerCase();
  if (code === 'PC-DESK' || name.includes('desktop') || name.includes('مكتبي')) return 'DESKTOP_SET';
  if (name.includes('station') || name.includes('workstation') || name.includes('محطة')) return 'WORKSTATION';
  if (code === 'PC-PORT' || name.includes('laptop') || name.includes('محمول')) return 'PORTABLE';
  return 'SINGLE';
}

export function componentTemplatesForProfile(profile, brand = '', model = '', lang = 'ar', categories = []) {
  const isFr = lang === 'fr';
  const getCatId = (type) => getDefaultCategoryForComponentType(type, categories)?.id || null;

  switch (profile) {
    case 'DESKTOP_SET':
      return [
        template('SYSTEM_UNIT', isFr ? 'Unité Centrale' : 'الوحدة المركزية', brand, model, '', getCatId('SYSTEM_UNIT')),
        template('MONITOR', isFr ? 'Écran' : 'الشاشة', '', '', '', getCatId('MONITOR')),
        template('KEYBOARD', isFr ? 'Clavier' : 'لوحة المفاتيح', '', '', '', getCatId('KEYBOARD')),
        template('MOUSE', isFr ? 'Souris' : 'الفأرة', '', '', '', getCatId('MOUSE')),
        template('STORAGE_DRIVE', isFr ? 'Disque de Stockage' : 'قرص التخزين', '', '', '', getCatId('STORAGE_DRIVE')),
        template('VIDEO_CABLE', isFr ? 'Câble Vidéo' : 'كابل الشاشة', '', '', '', getCatId('VIDEO_CABLE')),
        template('POWER_CABLE', isFr ? 'Câbles d’Alimentation' : 'كوابل التغذية', '', '', '', getCatId('POWER_CABLE')),
      ];
    case 'WORKSTATION':
      return [
        template('SYSTEM_UNIT', isFr ? 'Unité Centrale (station)' : 'الوحدة المركزية (محطة)', brand, model, '', getCatId('SYSTEM_UNIT')),
        template('MONITOR', isFr ? 'Écran 1' : 'الشاشة 1', '', '', '', getCatId('MONITOR')),
        template('MONITOR', isFr ? 'Écran 2' : 'الشاشة 2', '', '', '', getCatId('MONITOR')),
        template('KEYBOARD', isFr ? 'Clavier' : 'لوحة المفاتيح', '', '', '', getCatId('KEYBOARD')),
        template('MOUSE', isFr ? 'Souris' : 'الفأرة', '', '', '', getCatId('MOUSE')),
        template('VIDEO_CABLE', isFr ? 'Câbles Vidéo' : 'كوابل الشاشة', '', '', '', getCatId('VIDEO_CABLE')),
        template('POWER_CABLE', isFr ? 'Câbles d’Alimentation' : 'كوابل التغذية', '', '', '', getCatId('POWER_CABLE')),
      ];
    case 'ALL_IN_ONE':
      return [
        template('STORAGE_DRIVE', isFr ? 'Disque de Stockage' : 'قرص التخزين', '', '', '', getCatId('STORAGE_DRIVE')),
        template('KEYBOARD', isFr ? 'Clavier' : 'لوحة المفاتيح', '', '', '', getCatId('KEYBOARD')),
        template('MOUSE', isFr ? 'Souris' : 'الفأرة', '', '', '', getCatId('MOUSE')),
        template('POWER_ADAPTER', isFr ? 'Chargeur / Adaptateur' : 'الشاحن / محول الطاقة', '', '', '', getCatId('POWER_ADAPTER')),
      ];
    case 'PORTABLE':
      return [
        template('STORAGE_DRIVE', isFr ? 'Disque de Stockage' : 'قرص التخزين', '', '', '', getCatId('STORAGE_DRIVE')),
        template('POWER_ADAPTER', isFr ? 'Chargeur' : 'الشاحن', '', '', '', getCatId('POWER_ADAPTER')),
        template('BATTERY', isFr ? 'Batterie' : 'البطارية', '', '', '', getCatId('BATTERY')),
      ];
    default:
      return [];
  }
}

export function parseEquipmentComponents(value) {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function cleanEquipmentComponents(value, { requireDesignation = true, categories = [] } = {}) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).map((component, index) => {
    const componentType = String(component?.component_type || 'OTHER').trim().toUpperCase();
    const type = EQUIPMENT_COMPONENT_TYPES.some((item) => item.value === componentType)
      ? componentType : 'OTHER';
    const typeLabel = EQUIPMENT_COMPONENT_TYPES.find((item) => item.value === type)?.label || 'مكوّن آخر';
    const designation = String(component?.designation || '').trim() || (requireDesignation ? typeLabel : '');
    const defaultCat = getDefaultCategoryForComponentType(type, categories);
    const category_id = component?.category_id || defaultCat?.id || null;

    return {
      id: String(component?.id || '').trim(),
      component_type: type,
      category_id,
      category_code: component?.category_code || defaultCat?.code || null,
      category_name: component?.category_name || defaultCat?.name || null,
      category_name_fr: component?.category_name_fr || defaultCat?.name_fr || null,
      category_name_ar: component?.category_name_ar || defaultCat?.name_ar || null,
      designation,
      brand: String(component?.brand || '').trim(),
      model: String(component?.model || '').trim(),
      serial_number: String(component?.serial_number || '').trim(),
      inventory_number: String(component?.inventory_number || '').trim(),
      quantity: String(component?.serial_number || '').trim() ? 1 : cleanComponentQuantity(component?.quantity),
      notes: String(component?.notes || '').trim(),
      sort_order: index,
      status: String(component?.status || 'InLot').trim(),
      original_equipment_id: component?.original_equipment_id || null,
      parent_lot_number: component?.parent_lot_number || null,
      source_notes: component?.source_notes || null,
      detached_at: component?.detached_at || null,
      c12_document_id: component?.c12_document_id || null,
    };
  }).filter((component) => component.designation);
}

export function componentsSerialSummary(value) {
  return parseEquipmentComponents(value)
    .filter((component) => component.serial_number)
    .map((component) => `${component.designation}: ${component.serial_number}`)
    .join(' | ');
}

export function formatComponentLineNomenclature(equipmentDesignation, componentDesignation) {
  const eq = String(equipmentDesignation || '').trim();
  const comp = String(componentDesignation || '').trim();
  if (!eq) return comp;
  if (!comp) return eq;
  return `${eq} (${comp})`;
}

export function formatComponentLineDetails(equipment, component) {
  const brand = component?.brand || equipment?.brand || '';
  const model = component?.model || equipment?.model || '';
  const notes = component?.notes || '';
  return [brand, model, notes].filter(Boolean).join(' - ');
}

export function getLotStatusInfo(equipment, lang = 'ar') {
  const isAr = lang === 'ar';
  if (!equipment) {
    return {
      isLot: false,
      isIncomplete: false,
      totalCount: 0,
      activeCount: 0,
      detachedCount: 0,
      detachedComps: [],
      activeComps: [],
      detachedNames: [],
      detachedSummary: '',
      badgeText: '',
      shortBadgeText: '',
      fullLotBadgeText: '',
      tooltipText: '',
    };
  }

  const allComps = parseEquipmentComponents(equipment.all_components_json);
  const activeComps = parseEquipmentComponents(equipment.components_json);

  const detachedComps = allComps.filter(
    (c) => c.is_active === 0 || c.status === 'Detached' || c.status === 'ConvertedToAsset' || Boolean(c.detached_at)
  );

  const realActiveComps = allComps.length > 0
    ? allComps.filter((c) => c.is_active !== 0 && c.status !== 'Detached' && c.status !== 'ConvertedToAsset')
    : activeComps;

  const detachedCount = detachedComps.length;
  const activeCount = realActiveComps.length;
  const totalCount = allComps.length > 0 ? allComps.length : (activeComps.length + detachedCount);
  const isLot = totalCount > 0;
  const isIncomplete = isLot && detachedCount > 0;

  const detachedNames = detachedComps.map((c) => c.designation || c.component_type).filter(Boolean);
  const detachedSummary = detachedNames.join(isAr ? '، ' : ', ');

  return {
    isLot,
    isIncomplete,
    totalCount,
    activeCount,
    detachedCount,
    detachedComps,
    activeComps: realActiveComps,
    detachedNames,
    detachedSummary,
    badgeText: isAr
      ? `Lot منقوص (${activeCount}/${totalCount} · مقتطع: ${detachedSummary})`
      : `Lot incomplet (${activeCount}/${totalCount} · détaché: ${detachedSummary})`,
    shortBadgeText: isAr
      ? `Lot منقوص (${activeCount}/${totalCount})`
      : `Lot incomplet (${activeCount}/${totalCount})`,
    fullLotBadgeText: isAr
      ? `حزمة مركبة (Lot · ${activeCount} مكوّنات)`
      : `Lot composite (${activeCount} composants)`,
    tooltipText: isAr
      ? `حزمة منقوصة: تم اقتطاع ${detachedCount} مكوّن (${detachedSummary}). المتبقي: ${activeCount} من أصل ${totalCount}.`
      : `Lot incomplet : ${detachedCount} composant(s) détaché(s) (${detachedSummary}). Reste : ${activeCount}/${totalCount}.`,
  };
}

export const INVENTORY_HARDWARE_FAMILIES = [
  {
    id: 'all',
    label_ar: 'كافة الأصناف',
    label_fr: 'Toutes les familles',
    short_ar: 'الكل',
    short_fr: 'Tous',
    icon: 'Layers',
    color: 'teal',
    matchStandalone: () => true,
    matchComponent: () => true,
  },
  {
    id: 'monitors',
    label_ar: 'الشاشات وأجهزة العرض',
    label_fr: 'Écrans & Moniteurs',
    short_ar: 'الشاشات',
    short_fr: 'Écrans',
    icon: 'Monitor',
    color: 'blue',
    matchStandalone: (eq) => {
      const comps = parseEquipmentComponents(eq?.components_json);
      if (comps.length > 0) return false;
      const code = String(eq?.category_code || '').toUpperCase();
      const desig = String(eq?.designation || '').toLowerCase();
      return code === 'DISPLAYS' || /écran|ecran|شاش|moniteur/i.test(desig);
    },
    matchComponent: (c) => {
      const code = String(c?.category_code || '').toUpperCase();
      const type = String(c?.component_type || '').toUpperCase();
      const desig = String(c?.designation || '').toLowerCase();
      return code === 'DISPLAYS' || type === 'MONITOR' || /écran|ecran|شاش|moniteur/i.test(desig);
    },
  },
  {
    id: 'system_units',
    label_ar: 'الوحدات المركزية',
    label_fr: 'Unités Centrales & Boîtiers',
    short_ar: 'الوحدات المركزية',
    short_fr: 'Unités Centrales',
    icon: 'Cpu',
    color: 'emerald',
    matchStandalone: (eq) => {
      const comps = parseEquipmentComponents(eq?.components_json);
      if (comps.length > 0) return false;
      const code = String(eq?.category_code || '').toUpperCase();
      const desig = String(eq?.designation || '').toLowerCase();
      return code === 'PC-DESK' || /unité centrale|unite centrale|وحدة مركزية|boîtier|boitier/i.test(desig);
    },
    matchComponent: (c) => {
      const code = String(c?.category_code || '').toUpperCase();
      const type = String(c?.component_type || '').toUpperCase();
      const desig = String(c?.designation || '').toLowerCase();
      return ['SYSTEM_UNIT', 'CENTRAL_UNIT'].includes(type) || (code === 'PC-DESK' && /unité centrale|unite centrale|وحدة مركزية|boîtier|boitier/i.test(desig));
    },
  },
  {
    id: 'laptops',
    label_ar: 'الحواسيب المحمولة',
    label_fr: 'Ordinateurs Portables',
    short_ar: 'المحمولة',
    short_fr: 'Portables',
    icon: 'Laptop',
    color: 'indigo',
    matchStandalone: (eq) => {
      const code = String(eq?.category_code || '').toUpperCase();
      const desig = String(eq?.designation || '').toLowerCase();
      return code === 'PC-PORT' || /laptop|محمول|portatif/i.test(desig);
    },
    matchComponent: () => false,
  },
  {
    id: 'printers',
    label_ar: 'الطابعات والماسحات الضوئية',
    label_fr: 'Imprimantes & Scanners',
    short_ar: 'الطابعات',
    short_fr: 'Imprimantes',
    icon: 'Printer',
    color: 'purple',
    matchStandalone: (eq) => {
      const code = String(eq?.category_code || '').toUpperCase();
      const desig = String(eq?.designation || '').toLowerCase();
      return code === 'PRINTERS' || /طابعة|imprimante|scanner|ماسح/i.test(desig);
    },
    matchComponent: () => false,
  },
  {
    id: 'storage',
    label_ar: 'أقراص التخزين HDD / SSD',
    label_fr: 'Disques & Stockage',
    short_ar: 'أقراص التخزين',
    short_fr: 'Stockage HDD/SSD',
    icon: 'HardDrive',
    color: 'amber',
    matchStandalone: (eq) => {
      const comps = parseEquipmentComponents(eq?.components_json);
      if (comps.length > 0) return false;
      const desig = String(eq?.designation || '').toLowerCase();
      return /disque|stockage|hdd|ssd|قرص/i.test(desig);
    },
    matchComponent: (c) => {
      const code = String(c?.category_code || '').toUpperCase();
      const type = String(c?.component_type || '').toUpperCase();
      const desig = String(c?.designation || '').toLowerCase();
      return code === 'STORAGE' || type === 'STORAGE_DRIVE' || /disque|stockage|hdd|ssd|قرص/i.test(desig);
    },
  },
  {
    id: 'ups_power',
    label_ar: 'المغذيات ومعدات الطاقة (UPS)',
    label_fr: 'Onduleurs & Alimentation',
    short_ar: 'المغذيات UPS',
    short_fr: 'Onduleurs',
    icon: 'Zap',
    color: 'rose',
    matchStandalone: (eq) => {
      const comps = parseEquipmentComponents(eq?.components_json);
      if (comps.length > 0) return false;
      const code = String(eq?.category_code || '').toUpperCase();
      const desig = String(eq?.designation || '').toLowerCase();
      return code === 'UPS' || /onduleur|ups|alimentation|تغذية|طاقة احتياطية/i.test(desig);
    },
    matchComponent: (c) => {
      const type = String(c?.component_type || '').toUpperCase();
      const desig = String(c?.designation || '').toLowerCase();
      return ['POWER_ADAPTER', 'BATTERY'].includes(type) || /onduleur|ups|alimentation|شاحن|تغذية/i.test(desig);
    },
  },
  {
    id: 'network',
    label_ar: 'عتاد الشبكات والموزعات',
    label_fr: 'Équipements Réseau',
    short_ar: 'الشبكات',
    short_fr: 'Réseau',
    icon: 'Network',
    color: 'cyan',
    matchStandalone: (eq) => {
      const code = String(eq?.category_code || '').toUpperCase();
      const desig = String(eq?.designation || '').toLowerCase();
      return code === 'NETWORK' || /switch|router|شبكة|موزع|راوتر/i.test(desig);
    },
    matchComponent: (c) => {
      const type = String(c?.component_type || '').toUpperCase();
      const desig = String(c?.designation || '').toLowerCase();
      return type === 'NETWORK_MODULE' || type === 'NETWORK_CABLE' || /réseau|reseau|شبكة/i.test(desig);
    },
  },
];

export function computeHardwareFamilyStats(magasinEquipment = [], distributedEquipment = []) {
  const families = INVENTORY_HARDWARE_FAMILIES.filter((f) => f.id !== 'all');
  const stats = {};

  families.forEach((fam) => {
    let stockStandalone = 0;
    let stockInLot = 0;
    let distStandalone = 0;
    let distInLot = 0;

    // Magasin
    (magasinEquipment || []).forEach((eq) => {
      const lotInfo = getLotStatusInfo(eq);
      if (fam.matchStandalone(eq)) {
        stockStandalone++;
      }
      if (lotInfo.isLot) {
        lotInfo.activeComps.forEach((c) => {
          if (fam.matchComponent(c)) {
            stockInLot++;
          }
        });
      }
    });

    // Distributed
    (distributedEquipment || []).forEach((eq) => {
      const lotInfo = getLotStatusInfo(eq);
      if (fam.matchStandalone(eq)) {
        distStandalone++;
      }
      if (lotInfo.isLot) {
        lotInfo.activeComps.forEach((c) => {
          if (fam.matchComponent(c)) {
            distInLot++;
          }
        });
      }
    });

    const stockTotal = stockStandalone + stockInLot;
    const distTotal = distStandalone + distInLot;
    const grandTotal = stockTotal + distTotal;
    const grandStandalone = stockStandalone + distStandalone;
    const grandInLot = stockInLot + distInLot;

    stats[fam.id] = {
      familyId: fam.id,
      label_ar: fam.label_ar,
      label_fr: fam.label_fr,
      short_ar: fam.short_ar,
      short_fr: fam.short_fr,
      color: fam.color,
      icon: fam.icon,
      stock: {
        standalone: stockStandalone,
        inLot: stockInLot,
        total: stockTotal,
      },
      distributed: {
        standalone: distStandalone,
        inLot: distInLot,
        total: distTotal,
      },
      grandTotal,
      grandStandalone,
      grandInLot,
      deploymentRate: grandTotal > 0 ? Math.round((distTotal / grandTotal) * 100) : 0,
    };
  });

  return stats;
}

export function flattenEquipmentToComponentRows(equipmentList = [], familyFilter = 'all', lang = 'ar') {
  const famObj = INVENTORY_HARDWARE_FAMILIES.find((f) => f.id === familyFilter);
  const rows = [];
  const isFr = lang === 'fr';

  (equipmentList || []).forEach((eq) => {
    const lotInfo = getLotStatusInfo(eq, lang);
    const comps = lotInfo.activeComps;

    // If standalone equipment matches family
    if (!lotInfo.isLot && (!famObj || famObj.id === 'all' || famObj.matchStandalone(eq))) {
      const eqCat = isFr
        ? (eq.category_name_fr || getCategoryDisplayName(eq.category_code || eq.category_name, 'fr') || eq.category_name)
        : (eq.category_name_ar || eq.category_name || getCategoryDisplayName(eq.category_code || eq.category_name, 'ar'));

      rows.push({
        id: `standalone-${eq.id}`,
        equipment_id: eq.id,
        is_in_lot: false,
        parent_lot_id: null,
        parent_lot_number: null,
        parent_lot_designation: null,
        inventory_number: eq.inventory_number,
        designation: eq.designation,
        brand: eq.brand || '',
        model: eq.model || '',
        serial_number: eq.serial_number || '',
        category_id: eq.category_id,
        category_code: eq.category_code,
        category_name: eqCat || eq.category_name || '',
        family_id: famObj?.id || 'other',
        nature_label_ar: 'جهاز مستقل',
        nature_label_fr: 'Équipement Autonome',
        location_name: eq.location_name || '',
        custodian_unit_name: eq.custodian_unit_name || '',
        custodian_unit_name_fr: eq.custodian_unit_name_fr || '',
        holder_name_ar: eq.holder_name_ar || '',
        holder_name_fr: eq.holder_name_fr || '',
        last_name: eq.last_name || '',
        first_name: eq.first_name || '',
        full_name_ar: eq.holder_name_ar || '',
        holder_rank_ar: eq.holder_rank_ar || '',
        holder_rank_fr: eq.holder_rank_fr || '',
        holder_position_ar: eq.holder_position_ar || '',
        holder_position_fr: eq.holder_position_fr || '',
        c12_number: eq.c12_number || '',
        assigned_at: eq.assigned_at || null,
        raw_equipment: eq,
      });
    }

    // If lot, inspect active components matching family
    if (lotInfo.isLot) {
      comps.forEach((c) => {
        if (!famObj || famObj.id === 'all' || famObj.matchComponent(c)) {
          const compCat = isFr
            ? (c.category_name_fr || getCategoryDisplayName(c.category_code || c.category_name, 'fr') || c.category_name)
            : (c.category_name_ar || c.category_name || getCategoryDisplayName(c.category_code || c.category_name, 'ar'));

          rows.push({
            id: `comp-${c.id || Math.random()}`,
            equipment_id: eq.id,
            is_in_lot: true,
            parent_lot_id: eq.id,
            parent_lot_number: eq.inventory_number,
            parent_lot_designation: eq.designation,
            inventory_number: c.inventory_number || `${eq.inventory_number} (مكوّن)`,
            designation: c.designation || getComponentTypeLabel(c.component_type, lang),
            brand: c.brand || eq.brand || '',
            model: c.model || eq.model || '',
            serial_number: c.serial_number || '',
            category_id: c.category_id || eq.category_id,
            category_code: c.category_code || '',
            category_name: compCat || eq.category_name || '',
            family_id: famObj?.id || 'other',
            nature_label_ar: `مكوّن ضمن Lot (${eq.inventory_number})`,
            nature_label_fr: `Composant Lot (${eq.inventory_number})`,
            location_name: eq.location_name || '',
            custodian_unit_name: eq.custodian_unit_name || '',
            custodian_unit_name_fr: eq.custodian_unit_name_fr || '',
            holder_name_ar: eq.holder_name_ar || '',
            holder_name_fr: eq.holder_name_fr || '',
            last_name: eq.last_name || '',
            first_name: eq.first_name || '',
            full_name_ar: eq.holder_name_ar || '',
            holder_rank_ar: eq.holder_rank_ar || '',
            holder_rank_fr: eq.holder_rank_fr || '',
            holder_position_ar: eq.holder_position_ar || '',
            holder_position_fr: eq.holder_position_fr || '',
            c12_number: eq.c12_number || '',
            assigned_at: eq.assigned_at || null,
            raw_equipment: eq,
            raw_component: c,
          });
        }
      });
    }
  });

  return rows;
}
