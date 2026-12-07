'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Warehouse,
  Boxes,
  Package,
  Monitor,
  Search,
  FileSpreadsheet,
  Layers,
  ArrowRightLeft,
  CheckCircle2,
  AlertTriangle,
  Clock,
  User,
  Building2,
  Eye,
  RefreshCw,
  Cpu,
  FileText,
  Laptop,
  Printer,
  HardDrive,
  Zap,
  Network,
  BarChart3,
  Filter,
  X,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { downloadExcel } from '@/lib/excel-client';
import { technicalStateLabel } from '@/lib/equipment-states';
import { printSituation } from '@/lib/situation-print';
import EquipmentDetailModal from '@/components/EquipmentDetailModal';
import { onDataChanged } from '@/lib/data-events';
import { 
  getWarehouseDisplayName,
  formatPersonName,
  getUnitDisplayName,
  formatQuantityWithUnit,
} from '@/lib/metadata-fields';
import {
  parseEquipmentComponents,
  getLotStatusInfo,
  INVENTORY_HARDWARE_FAMILIES,
  computeHardwareFamilyStats,
  flattenEquipmentToComponentRows,
} from '@/lib/equipment-components';
import { formatDate } from '@/lib/date-format';
import { formatDocumentNumber } from '@/lib/c12-display';

// Export column for composite sets: a set has no serial number of its own, so list its
// components with their serial numbers (and counted accessories with their quantity).
function componentsExportSummary(equipment) {
  return parseEquipmentComponents(equipment?.components_json)
    .map((component) => {
      const name = component.designation || component.component_type;
      if (component.serial_number) return `${name}: ${component.serial_number}`;
      const quantity = Number(component.quantity) || 1;
      return quantity > 1 ? `${name} ×${quantity}` : name;
    })
    .join(' | ');
}

function renderFamilyIcon(iconName, className = 'h-4 w-4') {
  switch (iconName) {
    case 'Monitor':
      return <Monitor className={className} />;
    case 'Cpu':
      return <Cpu className={className} />;
    case 'Laptop':
      return <Laptop className={className} />;
    case 'Printer':
      return <Printer className={className} />;
    case 'HardDrive':
      return <HardDrive className={className} />;
    case 'Zap':
      return <Zap className={className} />;
    case 'Network':
      return <Network className={className} />;
    case 'Layers':
    default:
      return <Layers className={className} />;
  }
}

export default function InventoryMagasinPage() {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  return (
    <React.Suspense fallback={<div className="p-12 text-center text-slate-500 font-bold">{isAr ? 'جاري تحميل الجرد...' : 'Chargement de l’inventaire...'}</div>}>
      <InventoryMagasinContent />
    </React.Suspense>
  );
}

function InventoryMagasinContent() {
  const { language, t } = useLanguage();
  const isAr = language === 'ar';
  const searchParams = useSearchParams();
  const router = useRouter();

  const urlCategory = searchParams.get('category');
  const urlType = searchParams.get('type');
  const urlFamily = searchParams.get('family');

  // Main Category Tab: 'magasin' (Inventaire Magasin) vs 'distributed' (Matériel Distribué)
  const [activeCategory, setActiveCategory] = useState(urlCategory === 'distributed' ? 'distributed' : 'magasin');
  // Sub-filter: 'equipment' | 'consumables' (defaults cleanly without duplicate 'all')
  const [subType, setSubType] = useState(urlType === 'consumables' ? 'consumables' : 'equipment');
  const [selectedFamily, setSelectedFamily] = useState(urlFamily || 'all');
  const [viewMode, setViewMode] = useState('equipment'); // 'equipment' | 'pieces'
  const [showSyntheseModal, setShowSyntheseModal] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [organization, setOrganization] = useState(null);

  // Situation filters, specific to the active tab (magasin/distributed × equipment/consumables).
  const EMPTY_FILTERS = { category: '', place: '', state: '', from: '', to: '' };
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  useEffect(() => { setFilters(EMPTY_FILTERS); }, [activeCategory, subType]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeKind = `${activeCategory === 'magasin' ? 'm' : 'd'}${subType === 'equipment' ? 'Eq' : 'Cons'}`;

  // Value of each filterable facet for one row of a given list kind.
  const facet = useMemo(() => ({
    category: (kind, it) => (kind.endsWith('Eq')
      ? (isAr ? (it.category_name_ar || it.category_name) : (it.category_name_fr || it.category_name))
      : (isAr ? (it.category_name_ar || it.category_name) : (it.category_name || it.category_name_ar))) || '—',
    place: (kind, it) => ({
      mEq: () => getWarehouseDisplayName(it, language),
      mCons: () => getWarehouseDisplayName(it.warehouse_name, language),
      dEq: () => (isAr ? it.custodian_unit_name : (it.custodian_unit_name_fr || it.custodian_unit_name)),
      dCons: () => (isAr ? it.unit_name : (it.unit_name_fr || it.unit_name)),
    }[kind]?.() || '—'),
    state: (kind, it) => {
      if (kind === 'mEq') return it.technical_state || 'Functional';
      if (kind === 'mCons') {
        if (Number(it.stock_quantity) <= 0) return 'empty';
        return Number(it.stock_quantity) <= Number(it.minimum_stock || 0) ? 'low' : 'ok';
      }
      return '';
    },
    date: (kind, it) => String((kind === 'dEq' ? it.assigned_at : (it.document_date || it.occurred_at)) || '').slice(0, 10),
  }), [isAr, language]);

  const matchesFilters = (kind, it) => {
    if (kind !== activeKind) return true;
    if (filters.category && facet.category(kind, it) !== filters.category) return false;
    if (filters.place && facet.place(kind, it) !== filters.place) return false;
    if (filters.state && facet.state(kind, it) !== filters.state) return false;
    if (filters.from || filters.to) {
      const day = facet.date(kind, it);
      if (!day) return false;
      if (filters.from && day < filters.from) return false;
      if (filters.to && day > filters.to) return false;
    }
    return true;
  };

  useEffect(() => {
    if (urlCategory === 'distributed' || urlCategory === 'magasin') {
      setActiveCategory(urlCategory);
    }
    if (urlType === 'consumables' || urlType === 'equipment') {
      setSubType(urlType);
    } else {
      setSubType('equipment');
    }
  }, [urlCategory, urlType]);
  const [data, setData] = useState({
    magasin: { equipment: [], consumables: [], totalEquipmentCount: 0, totalConsumablesCount: 0 },
    distributed: { equipment: [], consumables: [], totalEquipmentCount: 0, totalConsumablesCount: 0 },
  });

  // Modal inspection for equipment (C1 card)
  const [selectedEquipment, setSelectedEquipment] = useState(null);
  const [categories, setCategories] = useState([]);

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((d) => {
        if (d?.categories) setCategories(d.categories);
        if (d?.organization) setOrganization(d.organization);
      })
      .catch(() => {});
  }, []);

  // silent: refresh figures in place (after an operation) without the loading state
  const loadData = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/inventory');
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error('Failed to load inventory data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    return onDataChanged(() => loadData({ silent: true }));
  }, []);

  // Filtered lists based on search
  const q = search.trim().toLowerCase();

  // Family aggregate statistics across the entire organization
  const familyStats = useMemo(() => {
    return computeHardwareFamilyStats(data.magasin?.equipment || [], data.distributed?.equipment || []);
  }, [data.magasin?.equipment, data.distributed?.equipment]);

  const currentFamilyObj = useMemo(() => {
    return INVENTORY_HARDWARE_FAMILIES.find((f) => f.id === selectedFamily) || INVENTORY_HARDWARE_FAMILIES[0];
  }, [selectedFamily]);

  const currentFamilyStat = selectedFamily !== 'all' ? familyStats[selectedFamily] : null;

  const filteredMagasinEquipment = useMemo(() => {
    let list = (data.magasin?.equipment || []).filter((it) => matchesFilters('mEq', it));

    // Family filter
    if (selectedFamily && selectedFamily !== 'all') {
      const fam = INVENTORY_HARDWARE_FAMILIES.find((f) => f.id === selectedFamily);
      if (fam) {
        list = list.filter((item) => {
          const lotInfo = getLotStatusInfo(item);
          if (!lotInfo.isLot) {
            return fam.matchStandalone(item);
          }
          return lotInfo.activeComps.some((c) => fam.matchComponent(c));
        });
      }
    }

    if (!q) return list;
    return list.filter((item) => {
      const designation = (item.designation || '').toLowerCase();
      const inv = (item.inventory_number || '').toLowerCase();
      const sn = (item.serial_number || '').toLowerCase();
      const brand = (item.brand || '').toLowerCase();
      const model = (item.model || '').toLowerCase();
      const cat = (item.category_name || '').toLowerCase();
      const loc = (item.location_name || '').toLowerCase();
      if (designation.includes(q) || inv.includes(q) || sn.includes(q) || brand.includes(q) || model.includes(q) || cat.includes(q) || loc.includes(q)) {
        return true;
      }
      // Check sub-components (S/N, brand, model, designation, inventory_number)
      if (item.components_json) {
        try {
          const comps = typeof item.components_json === 'string' ? JSON.parse(item.components_json) : item.components_json;
          if (Array.isArray(comps)) {
            return comps.some(c => 
              (c.serial_number || '').toLowerCase().includes(q) ||
              (c.brand || '').toLowerCase().includes(q) ||
              (c.model || '').toLowerCase().includes(q) ||
              (c.designation || '').toLowerCase().includes(q) ||
              (c.inventory_number || '').toLowerCase().includes(q)
            );
          }
        } catch (_) {}
      }
      return false;
    });
  }, [data.magasin?.equipment, selectedFamily, q, filters, activeKind, facet]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredMagasinConsumables = useMemo(() => {
    const list = (data.magasin?.consumables || []).filter((it) => matchesFilters('mCons', it));
    if (!q) return list;
    return list.filter((item) => {
      const desig = (item.designation || '').toLowerCase();
      const code = (item.code || '').toLowerCase();
      const cat = (item.category_name || item.category_name_ar || '').toLowerCase();
      return desig.includes(q) || code.includes(q) || cat.includes(q);
    });
  }, [data.magasin?.consumables, q, filters, activeKind, facet]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredDistributedEquipment = useMemo(() => {
    let list = (data.distributed?.equipment || []).filter((it) => matchesFilters('dEq', it));

    // Family filter
    if (selectedFamily && selectedFamily !== 'all') {
      const fam = INVENTORY_HARDWARE_FAMILIES.find((f) => f.id === selectedFamily);
      if (fam) {
        list = list.filter((item) => {
          const lotInfo = getLotStatusInfo(item);
          if (!lotInfo.isLot) {
            return fam.matchStandalone(item);
          }
          return lotInfo.activeComps.some((c) => fam.matchComponent(c));
        });
      }
    }

    if (!q) return list;
    return list.filter((item) => {
      const desig = (item.designation || '').toLowerCase();
      const inv = (item.inventory_number || '').toLowerCase();
      const sn = (item.serial_number || '').toLowerCase();
      const holder = (item.holder_name_ar || item.holder_name_fr || '').toLowerCase();
      const unit = (item.custodian_unit_name || '').toLowerCase();
      const c12 = (item.c12_number || '').toLowerCase();
      if (desig.includes(q) || inv.includes(q) || sn.includes(q) || holder.includes(q) || unit.includes(q) || c12.includes(q)) {
        return true;
      }
      // Check sub-components
      if (item.components_json) {
        try {
          const comps = typeof item.components_json === 'string' ? JSON.parse(item.components_json) : item.components_json;
          if (Array.isArray(comps)) {
            return comps.some(c => 
              (c.serial_number || '').toLowerCase().includes(q) ||
              (c.brand || '').toLowerCase().includes(q) ||
              (c.model || '').toLowerCase().includes(q) ||
              (c.designation || '').toLowerCase().includes(q) ||
              (c.inventory_number || '').toLowerCase().includes(q)
            );
          }
        } catch (_) {}
      }
      return false;
    });
  }, [data.distributed?.equipment, selectedFamily, q, filters, activeKind, facet]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredDistributedConsumables = useMemo(() => {
    const list = (data.distributed?.consumables || []).filter((it) => matchesFilters('dCons', it));
    if (!q) return list;
    return list.filter((item) => {
      const desig = (item.consumable_designation || '').toLowerCase();
      const code = (item.consumable_code || '').toLowerCase();
      const ben = (item.beneficiary_full_name_ar || item.beneficiary_full_name_fr || '').toLowerCase();
      const unit = (item.unit_name || '').toLowerCase();
      const c12 = (item.c12_number || '').toLowerCase();
      return desig.includes(q) || code.includes(q) || ben.includes(q) || unit.includes(q) || c12.includes(q);
    });
  }, [data.distributed?.consumables, q, filters, activeKind, facet]); // eslint-disable-line react-hooks/exhaustive-deps

  // Choices offered by the filter selects, from the unfiltered list of the active tab.
  const filterOptions = useMemo(() => {
    const base = {
      mEq: data.magasin?.equipment, mCons: data.magasin?.consumables,
      dEq: data.distributed?.equipment, dCons: data.distributed?.consumables,
    }[activeKind] || [];
    const uniq = (fn) => [...new Set(base.map((it) => fn(activeKind, it)).filter((v) => v && v !== '—'))]
      .sort((a, b) => String(a).localeCompare(String(b), isAr ? 'ar' : 'fr'));
    return {
      categories: uniq(facet.category),
      places: uniq(facet.place),
      states: activeKind === 'mEq'
        ? uniq(facet.state).map((code) => ({ value: code, label: technicalStateLabel(code, isAr ? 'ar' : 'fr') }))
        : activeKind === 'mCons'
          ? [{ value: 'ok', label: isAr ? 'مخزون عادي' : 'Stock normal' }, { value: 'low', label: isAr ? 'تحت عتبة التنبيه' : 'Sous le seuil d’alerte' }, { value: 'empty', label: isAr ? 'رصيد صفر' : 'Stock nul' }]
          : [],
    };
  }, [data, activeKind, facet, isAr]);
  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  // Flattened piece lists for detailed view
  const magasinPieceRows = useMemo(() => {
    return flattenEquipmentToComponentRows(filteredMagasinEquipment, selectedFamily, language);
  }, [filteredMagasinEquipment, selectedFamily, language]);

  const distributedPieceRows = useMemo(() => {
    return flattenEquipmentToComponentRows(filteredDistributedEquipment, selectedFamily, language);
  }, [filteredDistributedEquipment, selectedFamily, language]);

  // ---------------------------------------------------------------------------
  // « Situation » of the active tab: equipment and consumables are kept separate,
  // each with its own columns. Shared by the Excel export and the print.
  // ---------------------------------------------------------------------------
  const tr2 = (fr, ar) => (isAr ? ar : fr);
  const lang = isAr ? 'ar' : 'fr';
  const shortDate = (value) => (value ? formatDate(value) : '—');
  const rankAndPost = (rankAr, rankFr, postAr, postFr) => [
    isAr ? rankAr : (rankFr || rankAr),
    isAr ? postAr : (postFr || postAr),
  ].filter(Boolean).join(' · ') || '—';
  const quantitiesByUnit = (items, quantityOf) => {
    const totals = new Map();
    items.forEach((item) => {
      const unit = item.unit_of_measure || tr2('Unité', 'وحدة');
      totals.set(unit, (totals.get(unit) || 0) + Math.abs(Number(quantityOf(item)) || 0));
    });
    return [...totals].map(([unit, quantity]) => formatQuantityWithUnit(quantity, unit, language)).join(' · ') || '0';
  };

  const buildSituation = () => {
    const signatures = activeCategory === 'magasin'
      ? [tr2('Le magasinier', 'أمين المخزن'), tr2('Le chef de service', 'رئيس المصلحة')]
      : [tr2('Le comptable matières', 'المحاسب المادي'), tr2('Le chef de service', 'رئيس المصلحة')];

    if (activeKind === 'mEq') {
      return {
        title: tr2('Situation des équipements en magasin', 'وضعية العتاد بالمخزن'),
        sheet: 'Equipements magasin',
        file: 'situation-equipements-magasin',
        columns: [
          { key: 'inv', fr: 'N° inventaire', ar: 'رقم الجرد', mono: true },
          { key: 'des', fr: 'Désignation', ar: 'التسمية' },
          { key: 'bm', fr: 'Marque & modèle', ar: 'العلامة والنموذج' },
          { key: 'sn', fr: 'N° de série', ar: 'الرقم التسلسلي', mono: true },
          { key: 'cat', fr: 'Catégorie', ar: 'الصنف' },
          { key: 'place', fr: 'Emplacement', ar: 'مكان التخزين' },
          { key: 'state', fr: 'État technique', ar: 'الحالة التقنية' },
          { key: 'comp', fr: 'Composants (lot)', ar: 'المكوّنات (حزمة)' },
        ],
        rows: filteredMagasinEquipment.map((eq) => ({
          inv: eq.inventory_number,
          des: eq.designation,
          bm: [eq.brand, eq.model].filter(Boolean).join(' - ') || '—',
          sn: eq.serial_number || '—',
          cat: facet.category('mEq', eq),
          place: facet.place('mEq', eq),
          state: technicalStateLabel(eq.technical_state || 'Functional', lang),
          comp: componentsExportSummary(eq) || '—',
        })),
        totals: [{ label: tr2('Nombre d’équipements', 'عدد الأجهزة'), value: filteredMagasinEquipment.length }],
        signatures,
      };
    }

    if (activeKind === 'mCons') {
      const low = filteredMagasinConsumables.filter((c) => facet.state('mCons', c) === 'low').length;
      return {
        title: tr2('Situation des consommables en magasin', 'وضعية المستهلكات بالمخزن'),
        sheet: 'Consommables magasin',
        file: 'situation-consommables-magasin',
        columns: [
          { key: 'code', fr: 'Code', ar: 'الرمز', mono: true },
          { key: 'des', fr: 'Désignation', ar: 'التسمية' },
          { key: 'cat', fr: 'Catégorie', ar: 'الصنف' },
          { key: 'place', fr: 'Magasin', ar: 'المخزن' },
          { key: 'qty', fr: 'Quantité en stock', ar: 'الكمية بالمخزون', align: 'end' },
          { key: 'min', fr: 'Seuil d’alerte', ar: 'عتبة التنبيه', align: 'end' },
          { key: 'state', fr: 'Niveau de stock', ar: 'مستوى المخزون' },
        ],
        rows: filteredMagasinConsumables.map((c) => ({
          code: c.code,
          des: c.designation,
          cat: facet.category('mCons', c),
          place: facet.place('mCons', c),
          qty: formatQuantityWithUnit(c.stock_quantity, c.unit_of_measure, language),
          min: formatQuantityWithUnit(c.minimum_stock || 0, c.unit_of_measure, language),
          state: facet.state('mCons', c) === 'low' ? tr2('Sous le seuil', 'تحت العتبة') : tr2('Normal', 'عادي'),
        })),
        totals: [
          { label: tr2('Articles', 'عدد المواد'), value: filteredMagasinConsumables.length },
          { label: tr2('Sous le seuil d’alerte', 'تحت عتبة التنبيه'), value: low },
          { label: tr2('Quantités', 'الكميات'), value: quantitiesByUnit(filteredMagasinConsumables, (c) => c.stock_quantity) },
        ],
        signatures,
      };
    }

    if (activeKind === 'dEq') {
      return {
        title: tr2('Situation des équipements distribués', 'وضعية العتاد الموزع'),
        sheet: 'Equipements distribues',
        file: 'situation-equipements-distribues',
        columns: [
          { key: 'inv', fr: 'N° inventaire', ar: 'رقم الجرد', mono: true },
          { key: 'des', fr: 'Désignation', ar: 'التسمية' },
          { key: 'sn', fr: 'N° de série', ar: 'الرقم التسلسلي', mono: true },
          { key: 'comp', fr: 'Composants (lot)', ar: 'المكوّنات (حزمة)' },
          { key: 'who', fr: 'Bénéficiaire', ar: 'الحائز' },
          { key: 'rank', fr: 'Grade & poste', ar: 'الرتبة والمهمة' },
          { key: 'place', fr: 'Structure', ar: 'الهيكل' },
          { key: 'c12', fr: 'N° C12', ar: 'سند C12', mono: true },
          { key: 'date', fr: 'Date d’affectation', ar: 'تاريخ التسليم', align: 'center' },
        ],
        rows: filteredDistributedEquipment.map((eq) => ({
          inv: eq.inventory_number,
          des: [eq.designation, [eq.brand, eq.model].filter(Boolean).join(' ')].filter(Boolean).join(' — '),
          sn: eq.serial_number || '—',
          comp: componentsExportSummary(eq) || '—',
          who: formatPersonName(eq, language) || '—',
          rank: rankAndPost(eq.holder_rank_ar, eq.holder_rank_fr, eq.holder_position_ar, eq.holder_position_fr),
          place: facet.place('dEq', eq),
          c12: formatDocumentNumber(eq.c12_number) || '—',
          date: shortDate(eq.assigned_at),
        })),
        totals: [{ label: tr2('Nombre d’équipements', 'عدد الأجهزة'), value: filteredDistributedEquipment.length }],
        signatures,
      };
    }

    return {
      title: tr2('Situation des consommables distribués', 'وضعية المستهلكات الموزعة'),
      sheet: 'Consommables distribues',
      file: 'situation-consommables-distribues',
      columns: [
        { key: 'date', fr: 'Date', ar: 'التاريخ', align: 'center' },
        { key: 'c12', fr: 'N° C12', ar: 'سند C12', mono: true },
        { key: 'code', fr: 'Code', ar: 'الرمز', mono: true },
        { key: 'des', fr: 'Désignation', ar: 'التسمية' },
        { key: 'cat', fr: 'Catégorie', ar: 'الصنف' },
        { key: 'qty', fr: 'Quantité', ar: 'الكمية', align: 'end' },
        { key: 'who', fr: 'Bénéficiaire', ar: 'المستفيد' },
        { key: 'rank', fr: 'Grade & poste', ar: 'الرتبة والمهمة' },
        { key: 'place', fr: 'Structure', ar: 'الهيكل' },
      ],
      rows: filteredDistributedConsumables.map((m) => ({
        date: shortDate(m.document_date || m.occurred_at),
        c12: formatDocumentNumber(m.c12_number) || '—',
        code: m.consumable_code,
        des: m.consumable_designation,
        cat: facet.category('dCons', m),
        qty: formatQuantityWithUnit(Math.abs(Number(m.quantity)), m.unit_of_measure, language),
        who: formatPersonName(m, language) || '—',
        rank: rankAndPost(m.beneficiary_rank_ar, m.beneficiary_rank_fr, m.beneficiary_position_ar, m.beneficiary_position_fr),
        place: facet.place('dCons', m),
      })),
      totals: [
        { label: tr2('Sorties', 'عدد الحركات'), value: filteredDistributedConsumables.length },
        { label: tr2('Quantités distribuées', 'الكميات الموزعة'), value: quantitiesByUnit(filteredDistributedConsumables, (m) => m.quantity) },
      ],
      signatures,
    };
  };

  // Human-readable list of the filters in force, printed under the title.
  const situationFilterSummary = () => {
    const summary = [];
    if (subType === 'equipment' && selectedFamily !== 'all') {
      summary.push({ label: tr2('Famille', 'العائلة'), value: isAr ? currentFamilyObj.label_ar : currentFamilyObj.label_fr });
    }
    if (filters.category) summary.push({ label: tr2('Catégorie', 'الصنف'), value: filters.category });
    if (filters.place) {
      const placeLabel = { mEq: tr2('Emplacement', 'مكان التخزين'), mCons: tr2('Magasin', 'المخزن') }[activeKind] || tr2('Structure', 'الهيكل');
      summary.push({ label: placeLabel, value: filters.place });
    }
    if (filters.state) {
      summary.push({
        label: activeKind === 'mEq' ? tr2('État technique', 'الحالة التقنية') : tr2('Niveau de stock', 'مستوى المخزون'),
        value: filterOptions.states.find((s) => s.value === filters.state)?.label || filters.state,
      });
    }
    if (filters.from || filters.to) {
      summary.push({
        label: tr2('Période', 'الفترة'),
        value: `${filters.from ? shortDate(filters.from) : '…'} → ${filters.to ? shortDate(filters.to) : '…'}`,
      });
    }
    if (q) summary.push({ label: tr2('Recherche', 'بحث'), value: search.trim() });
    return summary;
  };

  // Excel Export Handler
  const handleExportExcel = async () => {
    // 1. Detailed Piece View Export (equipment tab only)
    if (viewMode === 'pieces' && subType === 'equipment') {
      const targetPieces = activeCategory === 'magasin' ? magasinPieceRows : distributedPieceRows;
      const rows = targetPieces.map((p) => ({
        'النوع / Type': activeCategory === 'magasin' ? 'مكوّن / قطعة بالمخزن' : 'مكوّن / قطعة موزعة C12',
        'الصنف / Catégorie': p.category_name || '—',
        'رقم الجرد / N° Inv': p.inventory_number,
        'التسمية / Désignation': p.designation,
        'الرقم التسلسلي / S/N': p.serial_number || '—',
        'الكمية / Quantité': Number(p.raw_component?.quantity) || 1,
        'الماركة والنموذج / Marque & Modèle': [p.brand, p.model].filter(Boolean).join(' - ') || '—',
        'الطبيعة البنيوية / Nature': isAr ? p.nature_label_ar : p.nature_label_fr,
        'حزمة الأصل / Lot Parent': p.parent_lot_number || '—',
        'الموقع أو الحائز / Emplacement ou Bénéficiaire': activeCategory === 'magasin'
          ? getWarehouseDisplayName(p.location_name, language)
          : [formatPersonName(p, language), isAr ? p.custodian_unit_name : (p.custodian_unit_name_fr || p.custodian_unit_name)].filter(Boolean).join(' - '),
        'سند C12 / N° C12': formatDocumentNumber(p.c12_number) || '—',
      }));

      await downloadExcel(
        rows,
        activeCategory === 'magasin' ? 'Pieces magasin' : 'Pieces distribuees',
        `inventaire-pieces-${selectedFamily}-${activeCategory}-${new Date().toISOString().slice(0, 10)}.xlsx`,
        ['النوع / Type', 'الصنف / Catégorie', 'رقم الجرد / N° Inv', 'التسمية / Désignation', 'الرقم التسلسلي / S/N', 'الكمية / Quantité', 'الماركة والنموذج / Marque & Modèle', 'الطبيعة البنيوية / Nature', 'حزمة الأصل / Lot Parent', 'الموقع أو الحائز / Emplacement ou Bénéficiaire', 'سند C12 / N° C12'],
      );
      return;
    }

    // 2. Situation of the active tab only (equipment OR consumables), filters applied.
    const situation = buildSituation();
    const header = (col) => `${col.ar} / ${col.fr}`;
    await downloadExcel(
      situation.rows.map((row) => Object.fromEntries(situation.columns.map((col) => [header(col), row[col.key] ?? '']))),
      situation.sheet,
      `${situation.file}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      situation.columns.map(header),
    );
  };

  const handlePrintSituation = () => {
    const situation = buildSituation();
    const org = organization || {};
    printSituation({
      isAr,
      institution: isAr ? (org.institution_name_ar || org.institution_name || '') : (org.institution_name_fr || org.institution_name || ''),
      service: isAr ? (org.managing_service_ar || org.managing_service || '') : (org.managing_service_fr || org.managing_service || ''),
      title: situation.title,
      subtitle: situation.subtitle,
      filters: situationFilterSummary(),
      columns: situation.columns.map((col) => ({ key: col.key, label: isAr ? col.ar : col.fr, mono: col.mono, align: col.align })),
      rows: situation.rows,
      totals: situation.totals,
      signatures: situation.signatures,
    });
  };

  // Excel Export Handler for Global Synthèse
  const handleExportSyntheseExcel = async () => {
    const rows = [];
    INVENTORY_HARDWARE_FAMILIES.filter((f) => f.id !== 'all').forEach((fam) => {
      const s = familyStats[fam.id];
      if (!s) return;
      rows.push({
        'صنف العتاد / Famille': isAr ? fam.label_ar : fam.label_fr,
        'المجموع العام بالمؤسسة / Total Parc': s.grandTotal,
        'عتاد مستقل كلياً / Autonome Total': s.grandStandalone,
        'مكوّنات داخل حزم / En Lots Total': s.grandInLot,
        'بالمخزن: مستقل / Stock Autonome': s.stock.standalone,
        'بالمخزن: داخل حزم / Stock en Lot': s.stock.inLot,
        'إجمالي المخزن / Total Stock': s.stock.total,
        'موزع: مستقل / Déployé Autonome': s.distributed.standalone,
        'موزع: داخل حزم / Déployé en Lot': s.distributed.inLot,
        'إجمالي الموزع في الخدمة / Total Déployé': s.distributed.total,
        'نسبة التوزيع / Taux Déploiement (%)': `${s.deploymentRate}%`,
      });
    });

    await downloadExcel(
      rows,
      'Synthese du parc',
      `synthese-parc-equipements-${new Date().toISOString().slice(0, 10)}.xlsx`,
      [
        'صنف العتاد / Famille',
        'المجموع العام بالمؤسسة / Total Parc',
        'عتاد مستقل كلياً / Autonome Total',
        'مكوّنات داخل حزم / En Lots Total',
        'بالمخزن: مستقل / Stock Autonome',
        'بالمخزن: داخل حزم / Stock en Lot',
        'إجمالي المخزن / Total Stock',
        'موزع: مستقل / Déployé Autonome',
        'موزع: داخل حزم / Déployé en Lot',
        'إجمالي الموزع في الخدمة / Total Déployé',
        'نسبة التوزيع / Taux Déploiement (%)',
      ],
    );
  };

  return (
    <div className="space-y-6 pb-12">
      {/* HEADER BANNER */}
      <div className={`rounded-3xl border p-6 text-white shadow-xl transition-all ${
        activeCategory === 'magasin'
          ? 'border-teal-900/50 bg-[#071b28]'
          : 'border-amber-900/50 bg-[#1a140f]'
      }`}>
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-black uppercase tracking-wider border ${
                activeCategory === 'magasin'
                  ? 'bg-teal-500/20 text-teal-300 border-teal-500/30'
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
              }`}>
                {activeCategory === 'magasin'
                  ? (isAr ? 'إدارة المخزن والمستودع' : 'Inventaire Magasin')
                  : (isAr ? 'المواد الموزعة في الخدمة' : 'Matériel Distribué')}
              </span>
              <span className={`rounded-full px-3 py-1 text-xs font-bold border ${
                activeCategory === 'magasin'
                  ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                  : 'bg-purple-500/20 text-purple-300 border-purple-500/30'
              }`}>
                {activeCategory === 'magasin'
                  ? (isAr ? 'رصيد متاح للتوزيع' : 'Stock Magasin Disponible')
                  : (isAr ? 'سندات C12 الرسمية' : 'Affectations & Sorties C12')}
              </span>
            </div>
            <h1 className="text-2xl font-black sm:text-3xl !text-white" style={{ color: '#ffffff' }}>
              {activeCategory === 'magasin'
                ? (isAr ? 'جرد المخزن' : 'Inventaire Magasin')
                : (isAr ? 'المواد والعتاد الموزع' : 'Matériel & Consommables Distribués')}
            </h1>
            <p className="mt-1 text-xs text-slate-200 sm:text-sm font-medium">
              {activeCategory === 'magasin'
                ? (isAr
                    ? 'العتاد والتجهيزات والمواد المستهلكة المتوفرة حالياً في رصيد المخزن وجاهزة للصرف والتوزيع'
                    : 'Matériels, équipements informatiques et consommables actuellement en stock dans les magasins.')
                : (isAr
                    ? 'العتاد والتجهيزات والمواد المستهلكة الموزعة على مختلف المصالح والأفراد والمسجلة بسندات C12'
                    : 'Équipements et consommables affectés aux structures et aux personnes, en cours d’utilisation.')}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-all flex items-center gap-1.5 backdrop-blur-xs cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isAr ? 'تحديث البيانات' : 'Actualiser'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSyntheseModal(true)}
              className="px-3.5 py-2 rounded-xl bg-blue-600/90 hover:bg-blue-600 text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
            >
              <BarChart3 className="h-4 w-4" />
              <span>{isAr ? 'لوحة الإحصائيات الشاملة (Synthèse)' : 'Synthèse du Parc'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className={`px-4 py-2 rounded-xl text-white text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer ${
                activeCategory === 'magasin'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-amber-600 hover:bg-amber-500'
              }`}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>{isAr ? 'تصدير إلى Excel' : 'Exporter Excel'}</span>
            </button>
          </div>
        </div>

        {/* STATS OVERVIEW CARDS: Strictly separated per active category */}
        {activeCategory === 'magasin' ? (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 pt-4 border-t border-white/10">
            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'عتاد بالرصيد' : 'Équipements en Magasin'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono text-teal-400">{data.magasin?.totalEquipmentCount || 0}</span>
                <span className="text-[10px] text-slate-400">{isAr ? 'قطعة جاهزة' : 'unités'}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'أصناف المستهلكات المسجلة' : 'Références de consommables'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono text-blue-400">{data.magasin?.totalConsumablesCount || 0}</span>
                <span className="text-[10px] text-slate-400">{isAr ? 'صنف، بما فيها ذات الرصيد صفر' : 'dont stock nul'}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'إجمالي مخزون المواد' : 'Total Stock Magasin'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono text-emerald-400">
                  {(data.magasin?.totalEquipmentCount || 0) + (data.magasin?.totalConsumablesCount || 0)}
                </span>
                <span className="text-[10px] text-slate-400">{isAr ? 'عنصر بالمخزن' : 'articles & matériels'}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'حالة المخازن' : 'Emplacements Magasins'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-sm font-black text-slate-200">{isAr ? 'المخزن الرئيسي و 2' : 'Magasin Principal & 2'}</span>
                <span className="text-[10px] text-teal-300">{isAr ? 'جاهزة للجرد' : 'actifs'}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 pt-4 border-t border-white/10">
            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'عتاد موزع في الخدمة' : 'Équipements Distribués'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono text-amber-400">{data.distributed?.totalEquipmentCount || 0}</span>
                <span className="text-[10px] text-slate-400">{isAr ? 'في الخدمة' : 'en service'}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'مستهلكات موزعة' : 'Consommables Distribués'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono text-purple-400">{data.distributed?.totalConsumablesCount || 0}</span>
                <span className="text-[10px] text-slate-400">{isAr ? 'سند C12' : 'sorties C12'}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'إجمالي الموزع في الخدمة' : 'Total Distribué'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono text-orange-400">
                  {(data.distributed?.totalEquipmentCount || 0) + (data.distributed?.totalConsumablesCount || 0)}
                </span>
                <span className="text-[10px] text-slate-400">{isAr ? 'عنصر في الخدمة' : 'éléments en service'}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
              <span className="block text-[11px] text-slate-300 font-semibold">{isAr ? 'التوثيق الإداري' : 'Traçabilité C12'}</span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-sm font-black text-slate-200">{isAr ? 'سندات إسناد C12' : 'Bons d’affectation C12'}</span>
                <span className="text-[10px] text-amber-300">{isAr ? 'موثقة' : 'validés'}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SECTION HEADER & SUB-TYPE SWITCHER (بدون تكرار) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        {/* Category Title & Context */}
        <div className="flex items-center gap-3">
          <div className={`h-11 w-11 rounded-2xl flex items-center justify-center text-white shadow-sm shrink-0 ${
            activeCategory === 'magasin' ? 'bg-teal-700' : 'bg-amber-600'
          }`}>
            {activeCategory === 'magasin' ? (
              <Warehouse className="h-6 w-6" />
            ) : (
              <ArrowRightLeft className="h-6 w-6" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-black text-slate-900 sm:text-lg">
                {activeCategory === 'magasin'
                  ? (isAr ? 'جرد المخزن' : 'Inventaire Magasin')
                  : (isAr ? 'المواد الموزعة' : 'Matériel & Consommables Distribués')}
              </h2>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-mono font-black border ${
                activeCategory === 'magasin'
                  ? 'bg-teal-50 text-teal-800 border-teal-200'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}>
                {activeCategory === 'magasin'
                  ? (data.magasin?.totalEquipmentCount || 0) + (data.magasin?.totalConsumablesCount || 0)
                  : (data.distributed?.totalEquipmentCount || 0) + (data.distributed?.totalConsumablesCount || 0)}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 font-medium">
              {activeCategory === 'magasin'
                ? (isAr
                    ? (subType === 'consumables' ? 'جميع أصناف المستهلكات المسجلة، بما فيها ذات الرصيد صفر' : 'العتاد والحزم المتوفرة حالياً برصيد المخزن')
                    : (subType === 'consumables' ? 'Toutes les références de consommables, y compris à stock nul' : 'Équipements et lots actuellement disponibles en magasin'))
                : (isAr
                    ? (subType === 'consumables' ? 'سجل حركات خروج وصرف المستهلكات بسندات C12' : 'العتاد الموزع حالياً في الخدمة ولدى الأفراد والمصالح')
                    : (subType === 'consumables' ? 'Historique des sorties de consommables par bons C12' : 'Équipements actuellement en service auprès des bénéficiaires'))}
            </p>
          </div>
        </div>

        {/* Clean 2-Way Segmented Control: [العتاد | المستهلكات] */}
        <div className="flex items-center p-1 bg-slate-100 rounded-2xl border border-slate-200 shadow-2xs self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setSubType('equipment');
              router.push(`/inventory?category=${activeCategory}&type=equipment`);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
              subType === 'equipment'
                ? (activeCategory === 'magasin' ? 'bg-teal-700 text-white shadow-xs' : 'bg-amber-600 text-white shadow-xs')
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
          >
            <Monitor className="h-4 w-4" />
            <span>{isAr ? 'العتاد' : 'Équipements'}</span>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
              subType === 'equipment' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700 font-bold'
            }`}>
              {activeCategory === 'magasin' ? data.magasin?.totalEquipmentCount || 0 : data.distributed?.totalEquipmentCount || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubType('consumables');
              router.push(`/inventory?category=${activeCategory}&type=consumables`);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
              subType === 'consumables'
                ? (activeCategory === 'magasin' ? 'bg-teal-700 text-white shadow-xs' : 'bg-amber-600 text-white shadow-xs')
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
          >
            <Package className="h-4 w-4" />
            <span>{isAr ? 'المستهلكات' : 'Consommables'}</span>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
              subType === 'consumables' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700 font-bold'
            }`}>
              {activeCategory === 'magasin' ? data.magasin?.totalConsumablesCount || 0 : data.distributed?.totalConsumablesCount || 0}
            </span>
          </button>
        </div>
      </div>

      {/* HARDWARE FAMILY FILTER CHIPS & STATISTICAL SYNTHESIS BAR (Only when viewing equipment) */}
      {subType === 'equipment' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Filter className={`h-4 w-4 ${activeCategory === 'magasin' ? 'text-teal-700' : 'text-amber-700'}`} />
              <span className="text-xs font-black text-slate-800">
                {isAr
                  ? 'تصفية العتاد حسب صنف القطعة (يشمل الأجهزة المستقلة + المكونات داخل حزم Lots):'
                  : 'Filtrer par famille de matériel & composants (autonomes + intégrés dans lots) :'}
              </span>
            </div>
            {selectedFamily !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedFamily('all')}
                className="text-[11px] font-bold text-slate-500 hover:text-rose-600 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>{isAr ? 'إلغاء التصفية (عرض كل العتاد)' : 'Réinitialiser le filtre'}</span>
              </button>
            )}
          </div>

          {/* Scrollable chip buttons */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs no-scrollbar">
            {INVENTORY_HARDWARE_FAMILIES.map((fam) => {
              const isSelected = selectedFamily === fam.id;
              const stat = fam.id !== 'all' ? familyStats[fam.id] : null;
              const count = fam.id === 'all'
                ? (activeCategory === 'magasin' ? (data.magasin?.totalEquipmentCount || 0) : (data.distributed?.totalEquipmentCount || 0))
                : (activeCategory === 'magasin' ? stat?.stock?.total || 0 : stat?.distributed?.total || 0);
              const grandTotal = stat ? stat.grandTotal : null;

              return (
                <button
                  key={fam.id}
                  type="button"
                  onClick={() => setSelectedFamily(fam.id)}
                  className={`shrink-0 px-3.5 py-2 rounded-2xl font-bold flex items-center gap-2 transition-all cursor-pointer border ${
                    isSelected
                      ? (activeCategory === 'magasin'
                          ? 'bg-teal-700 text-white border-teal-800 shadow-md ring-2 ring-teal-500/20'
                          : 'bg-amber-600 text-white border-amber-700 shadow-md ring-2 ring-amber-500/20')
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-2xs'
                  }`}
                >
                  {renderFamilyIcon(fam.icon, `h-4 w-4 ${isSelected ? 'text-white' : 'text-slate-500'}`)}
                  <span>{isAr ? fam.label_ar : fam.label_fr}</span>
                  <span className={`text-[10.5px] font-mono px-2 py-0.5 rounded-full font-black ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-800'
                  }`}>
                    {count}
                  </span>
                  {grandTotal !== null && (
                    <span className={`text-[9.5px] font-mono opacity-80 ${isSelected ? 'text-teal-100' : 'text-slate-400'}`} title={isAr ? `إجمالي المؤسسة: ${grandTotal}` : `Total parc: ${grandTotal}`}>
                      ({isAr ? `إجمالي: ${grandTotal}` : `tot: ${grandTotal}`})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* ACTIVE FAMILY STATISTICAL INSIGHT BANNER */}
          {selectedFamily !== 'all' && currentFamilyStat && (
            <div className="rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50/95 via-sky-50/90 to-indigo-50/95 p-4 shadow-xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    {renderFamilyIcon(currentFamilyObj.icon, 'h-5 w-5')}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-blue-950 uppercase tracking-wider">
                        {isAr ? `إحصاء شامل: ${currentFamilyObj.label_ar}` : `Synthèse : ${currentFamilyObj.label_fr}`}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-black bg-blue-600 text-white font-mono shadow-2xs">
                        {isAr ? `${currentFamilyStat.grandTotal} في كامل المؤسسة` : `${currentFamilyStat.grandTotal} au total`}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-blue-900 font-medium mt-0.5">
                      {isAr
                        ? `يتضمن هذا المجموع ${currentFamilyStat.grandStandalone} جهازاً مسجلاً بشكل مستقل و ${currentFamilyStat.grandInLot} مكوّناً مدمجاً داخل حزم مركبة (Lots).`
                        : `Comprend ${currentFamilyStat.grandStandalone} équipement(s) autonome(s) et ${currentFamilyStat.grandInLot} composant(s) intégré(s) dans des lots.`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap text-xs">
                  {/* Stock pill */}
                  <div className="bg-white/90 border border-blue-200 rounded-xl px-3 py-1.5 shadow-2xs">
                    <span className="text-[10px] text-slate-500 font-bold block">{isAr ? 'في رصيد المخزن' : 'En Magasin'}</span>
                    <span className="font-mono font-black text-teal-800 text-sm">
                      {currentFamilyStat.stock.total}{' '}
                      <span className="text-[10px] font-normal text-slate-500 font-sans">
                        ({currentFamilyStat.stock.standalone} {isAr ? 'مستقل' : 'auto'} + {currentFamilyStat.stock.inLot} {isAr ? 'في Lot' : 'lot'})
                      </span>
                    </span>
                  </div>

                  {/* Distributed pill */}
                  <div className="bg-white/90 border border-blue-200 rounded-xl px-3 py-1.5 shadow-2xs">
                    <span className="text-[10px] text-slate-500 font-bold block">{isAr ? 'موزعة في الخدمة' : 'En Service C12'}</span>
                    <span className="font-mono font-black text-amber-800 text-sm">
                      {currentFamilyStat.distributed.total}{' '}
                      <span className="text-[10px] font-normal text-slate-500 font-sans">
                        ({currentFamilyStat.distributed.standalone} {isAr ? 'مستقل' : 'auto'} + {currentFamilyStat.distributed.inLot} {isAr ? 'في Lot' : 'lot'})
                      </span>
                    </span>
                  </div>

                  {/* Taux pill */}
                  <div className="bg-white/90 border border-blue-200 rounded-xl px-3 py-1.5 shadow-2xs">
                    <span className="text-[10px] text-slate-500 font-bold block">{isAr ? 'نسبة الاستغلال' : 'Taux Déploiement'}</span>
                    <span className="font-mono font-black text-indigo-700 text-sm">{currentFamilyStat.deploymentRate}%</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SEARCH BAR */}
      <div className="relative">
        <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            activeCategory === 'magasin'
              ? (subType === 'consumables'
                  ? (isAr ? 'ابحث في رصيد المستهلكات بالاسم، الرمز (Code)، الفئة، أو المخزن...' : 'Rechercher les consommables par désignation, code, catégorie...')
                  : (isAr ? 'ابحث في عتاد المخزن بالاسم، رقم الجرد، الرمز S/N، الماركة، أو مكوّن الحزمة...' : 'Rechercher en magasin par désignation, N° inventaire, S/N, emplacement...'))
              : (subType === 'consumables'
                  ? (isAr ? 'ابحث في المستهلكات الموزعة باسم المستفيد، المصلحة، رقم سند C12...' : 'Rechercher les consommables distribués par bénéficiaire, unité, N° C12...')
                  : (isAr ? 'ابحث في العتاد الموزع باسم الحائز، المصلحة، رقم سند C12، رقم الجرد...' : 'Rechercher les équipements distribués par bénéficiaire, unité, N° C12, N° inventaire...'))
          }
          className="w-full ps-10 pe-4 py-2.5 rounded-2xl border border-slate-200 bg-white text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600 shadow-xs"
        />
      </div>

      {/* SITUATION FILTERS + PRINT / EXPORT (active tab only: equipment OR consumables) */}
      <div className={`rounded-2xl border p-3 shadow-xs ${activeCategory === 'magasin' ? 'border-teal-200 bg-teal-50/40' : 'border-amber-200 bg-amber-50/40'}`}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1.5 pb-2 text-xs font-black text-slate-800">
            <Filter className="h-4 w-4" />
            {subType === 'equipment' ? tr2('Filtres — équipements', 'تصفية — العتاد') : tr2('Filtres — consommables', 'تصفية — المستهلكات')}
          </div>

          <label className="min-w-[180px]">
            <span className="mb-1 block text-[11px] font-bold text-slate-600">{tr2('Catégorie', 'الصنف')}</span>
            <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold">
              <option value="">{tr2('Toutes', 'الكل')}</option>
              {filterOptions.categories.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>

          <label className="min-w-[180px]">
            <span className="mb-1 block text-[11px] font-bold text-slate-600">
              {{ mEq: tr2('Emplacement', 'مكان التخزين'), mCons: tr2('Magasin', 'المخزن') }[activeKind] || tr2('Structure', 'الهيكل')}
            </span>
            <select value={filters.place} onChange={(e) => setFilters({ ...filters, place: e.target.value })} className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold">
              <option value="">{tr2('Tous', 'الكل')}</option>
              {filterOptions.places.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>

          {activeCategory === 'magasin' ? (
            <label className="min-w-[170px]">
              <span className="mb-1 block text-[11px] font-bold text-slate-600">
                {subType === 'equipment' ? tr2('État technique', 'الحالة التقنية') : tr2('Niveau de stock', 'مستوى المخزون')}
              </span>
              <select value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })} className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold">
                <option value="">{tr2('Tous', 'الكل')}</option>
                {filterOptions.states.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
          ) : (
            <>
              <label>
                <span className="mb-1 block text-[11px] font-bold text-slate-600">
                  {subType === 'equipment' ? tr2('Affecté du', 'مسلّم من') : tr2('Sorti du', 'صُرف من')}
                </span>
                <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold" />
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-bold text-slate-600">{tr2('au', 'إلى')}</span>
                <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold" />
              </label>
            </>
          )}

          {activeFilterCount > 0 && (
            <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="mb-0.5 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-500 hover:text-rose-600">
              <X className="h-3.5 w-3.5" />{tr2('Réinitialiser', 'إلغاء التصفية')}
            </button>
          )}

          <div className="ms-auto flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-slate-600">
              {(() => {
                const count = { mEq: filteredMagasinEquipment, mCons: filteredMagasinConsumables, dEq: filteredDistributedEquipment, dCons: filteredDistributedConsumables }[activeKind].length;
                return `${count} ${subType === 'equipment' ? tr2('équipement(s)', 'جهاز') : (activeCategory === 'magasin' ? tr2('article(s)', 'مادة') : tr2('sortie(s)', 'حركة'))}`;
              })()}
            </span>
            <button
              type="button"
              onClick={handlePrintSituation}
              disabled={loading}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black text-white shadow-sm disabled:opacity-50 ${activeCategory === 'magasin' ? 'bg-teal-700 hover:bg-teal-800' : 'bg-amber-600 hover:bg-amber-700'}`}
            >
              <Printer className="h-4 w-4" />
              {subType === 'equipment' ? tr2('Imprimer la situation des équipements', 'طباعة وضعية العتاد') : tr2('Imprimer la situation des consommables', 'طباعة وضعية المستهلكات')}
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-black text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />Excel
            </button>
            <button
              type="button"
              onClick={() => router.push(`/reports?type=${activeKind}`)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3.5 py-2 text-xs font-black text-teal-800 shadow-sm hover:bg-teal-50"
              title={tr2('Filtres avancés et colonnes au choix', 'تصفية متقدمة واختيار الأعمدة')}
            >
              <FileText className="h-4 w-4" />{tr2('État PDF personnalisé', 'كشف PDF مخصص')}
            </button>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 1. SECTION: CATEGORIE INVENTAIRE MAGASIN (جرد المخزن) */}
      {/* ======================================================== */}
      {activeCategory === 'magasin' && (
        <div className="space-y-6">
          {/* A. MAGASIN EQUIPMENT TABLE */}
          {(subType === 'all' || subType === 'equipment') && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="bg-slate-50/80 px-4 py-3 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Monitor className="h-4 w-4 text-teal-700" />
                  <h3 className="text-xs font-black text-slate-900">
                    {isAr ? 'العتاد المتوفر بالمخزن (Matériel en Stock)' : 'Équipements disponibles en magasin'}
                  </h3>
                  <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-800 font-mono">
                    {viewMode === 'pieces' ? magasinPieceRows.length : filteredMagasinEquipment.length}
                  </span>
                </div>

                {/* View Mode Toggle: [الأجهزة والحزم | تفصيل كل قطعة] */}
                <div className="flex items-center bg-white rounded-xl border border-slate-200 p-0.5 shadow-2xs text-[11px]">
                  <button
                    type="button"
                    onClick={() => setViewMode('equipment')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      viewMode === 'equipment' ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isAr ? 'عرض الأجهزة والحزم' : 'Lots & Équipements'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('pieces')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      viewMode === 'pieces' ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isAr ? 'عرض تفصيلي للقطع' : 'Détail des pièces'}
                  </button>
                </div>
              </div>

              {/* DETAILED PIECES VIEW */}
              {viewMode === 'pieces' ? (
                magasinPieceRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    {isAr ? 'لا توجد قطع بالمخزن تطابق شروط التصفية والبحث' : 'Aucune pièce en magasin correspondante.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="inventory-table w-full text-start">
                      <thead className="bg-slate-100 text-[11px] text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 text-start">#</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'رقم الجرد (القطعة)' : 'N° Inv (Pièce)'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'تسمية القطعة' : 'Désignation de la pièce'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الصنف' : 'Catégorie'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الرقم التسلسلي S/N' : 'N° Série (S/N)'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الماركة والنموذج' : 'Marque & Modèle'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الطبيعة والانتماء' : 'Nature & Rattachement'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'مكان التواجد بالمخزن' : 'Emplacement'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'الحالة' : 'État'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'بطاقة الأصل' : 'Fiche C1'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {magasinPieceRows.map((piece, pIdx) => (
                          <tr key={piece.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-3 font-mono text-[11px] text-slate-400">{pIdx + 1}</td>
                            <td className="py-3 px-3">
                              <span className="font-mono font-black text-xs text-teal-950 bg-teal-50 px-2 py-0.5 rounded border border-teal-200" dir="ltr">
                                {piece.inventory_number}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <span className="font-bold text-slate-900 block">{piece.designation}</span>
                            </td>
                            <td className="py-3 px-3">
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 font-bold border border-slate-200 inline-block">
                                {piece.category_name || (isAr ? 'بدون صنف' : 'Sans catégorie')}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-700">
                              {piece.serial_number ? (
                                <span className="inventory-serial" dir="ltr">
                                  {piece.serial_number}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-600">
                              {[piece.brand, piece.model].filter(Boolean).join(' - ') || '—'}
                            </td>
                            <td className="py-3 px-3">
                              {piece.is_in_lot ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 text-blue-900 px-2 py-0.5 rounded-full border border-blue-200">
                                  <Cpu className="h-3 w-3 text-blue-600" />
                                  <span>{isAr ? `مكوّن ضمن Lot (${piece.parent_lot_number})` : `Composant Lot (${piece.parent_lot_number})`}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  <span>{isAr ? 'عتاد مستقل' : 'Équipement autonome'}</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-600">
                              <div className="flex items-center gap-1">
                                <Warehouse className="h-3.5 w-3.5 text-slate-400" />
                                <span>{getWarehouseDisplayName(piece.location_name, language)}</span>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-center">
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                {isAr ? 'بالمخزن' : 'En Stock'}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => setSelectedEquipment(piece.raw_equipment)}
                                className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold border border-teal-200 flex items-center gap-1 mx-auto transition-colors cursor-pointer"
                              >
                                <Eye className="h-3 w-3" />
                                <span>{isAr ? 'بطاقة C1' : 'Fiche C1'}</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                /* STANDARD EQUIPMENT TABLE */
                filteredMagasinEquipment.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    {loading ? (isAr ? 'جاري التحميل...' : 'Chargement…') : (isAr ? 'لا يوجد عتاد متوفر بالمخزن يطابق شروط البحث والتصفية' : 'Aucun équipement en magasin correspondant.')}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="inventory-table w-full text-start">
                      <thead className="bg-slate-100 text-[11px] text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 text-start">#</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'رقم الجرد' : 'N° Inventaire'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'التسمية والمواصفات' : 'Désignation & Modèle'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الرقم التسلسلي S/N' : 'N° Série (S/N)'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الفئة وطبيعة العتاد' : 'Catégorie & Type'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'مكان التواجد بالمخزن' : 'Emplacement'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'الحالة' : 'État'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'إجراء' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredMagasinEquipment.map((eq, idx) => {
                          const lotInfo = getLotStatusInfo(eq, language);
                          const comps = lotInfo.activeComps;
                          const matchedComp = q ? [...comps, ...lotInfo.detachedComps].find(c => 
                            (c.serial_number || '').toLowerCase().includes(q) ||
                            (c.brand || '').toLowerCase().includes(q) ||
                            (c.model || '').toLowerCase().includes(q) ||
                            (c.designation || '').toLowerCase().includes(q)
                          ) : null;
                          return (
                            <tr key={eq.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3 px-3 font-mono text-[11px] text-slate-400">{idx + 1}</td>
                              <td className="py-3 px-3">
                                <span className="font-mono font-black text-xs text-teal-950 bg-teal-50 px-2 py-0.5 rounded border border-teal-200" dir="ltr">
                                  {eq.inventory_number}
                                </span>
                                {eq.parent_lot_number && eq.parent_lot_number !== eq.inventory_number && (
                                  <span className="block mt-1 text-[9px] font-bold text-blue-700">
                                    {isAr ? `أصل: Lot ${eq.parent_lot_number}` : `Origine: Lot ${eq.parent_lot_number}`}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 min-w-[200px]">
                                <span className="font-bold text-slate-900 block">{eq.designation}</span>
                                {(eq.brand || eq.model) && (
                                  <span className="text-[11px] text-slate-500 block">
                                    {[eq.brand, eq.model].filter(Boolean).join(' - ')}
                                  </span>
                                )}
                                {lotInfo.isIncomplete ? (
                                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className="inline-flex items-center gap-1 text-[10px] font-black bg-amber-100 text-amber-950 px-2.5 py-0.5 rounded-full border border-amber-300 shadow-2xs"
                                      title={lotInfo.tooltipText}
                                    >
                                      <AlertTriangle className="h-3 w-3 text-amber-700 shrink-0" />
                                      <span>{isAr ? `Lot منقوص (${lotInfo.activeCount}/${lotInfo.totalCount})` : `Lot incomplet (${lotInfo.activeCount}/${lotInfo.totalCount})`}</span>
                                    </span>
                                    {lotInfo.detachedSummary && (
                                      <span className="text-[9.5px] font-bold text-amber-900 bg-amber-50 px-2 py-0.2 rounded border border-amber-200" title={isAr ? `المكوّنات المقتطعة: ${lotInfo.detachedSummary}` : `Composants détachés : ${lotInfo.detachedSummary}`}>
                                        {isAr ? `مقتطع: ${lotInfo.detachedSummary}` : `Détaché : ${lotInfo.detachedSummary}`}
                                      </span>
                                    )}
                                    {matchedComp && (
                                      <span className="text-[10px] font-bold bg-blue-100 text-blue-900 px-2 py-0.2 rounded-full border border-blue-300">
                                        {isAr ? `مكوّن مطابق: ${matchedComp.designation}` : `Composant : ${matchedComp.designation}`}
                                        {matchedComp.serial_number && ` (S/N: ${matchedComp.serial_number})`}
                                      </span>
                                    )}
                                  </div>
                                ) : lotInfo.isLot ? (
                                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-black bg-teal-100 text-teal-900 px-2 py-0.2 rounded-full border border-teal-200 flex items-center gap-1">
                                      <Cpu className="h-3 w-3 text-teal-700" />
                                      <span>{isAr ? `حزمة مركبة (Lot · ${lotInfo.activeCount} مكوّنات)` : `Lot composite (${lotInfo.activeCount} composants)`}</span>
                                    </span>
                                    {matchedComp && (
                                      <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.2 rounded-full border border-amber-300">
                                        {isAr ? `مكوّن مطابق: ${matchedComp.designation}` : `Composant : ${matchedComp.designation}`}
                                        {matchedComp.serial_number && ` (S/N: ${matchedComp.serial_number})`}
                                      </span>
                                    )}
                                  </div>
                                ) : null}

                                {/* MATCHING FAMILY COMPONENT HIGHLIGHT INSIDE LOT */}
                                {selectedFamily !== 'all' && currentFamilyObj && lotInfo.isLot && (
                                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                    {lotInfo.activeComps
                                      .filter((c) => currentFamilyObj.matchComponent(c))
                                      .map((c, cIdx) => (
                                        <span
                                          key={c.id || cIdx}
                                          className="inline-flex items-center gap-1 text-[10px] font-black bg-blue-100 text-blue-950 px-2.5 py-0.5 rounded-full border border-blue-300 shadow-2xs"
                                        >
                                          {renderFamilyIcon(currentFamilyObj.icon, 'h-3 w-3 text-blue-700')}
                                          <span>
                                            {isAr ? `${currentFamilyObj.short_ar} في الحزمة:` : `${currentFamilyObj.short_fr} dans lot :`}{' '}
                                            <strong>{c.designation || currentFamilyObj.short_fr}</strong>
                                          </span>
                                          {c.serial_number && (
                                            <span className="font-mono bg-white/80 text-blue-900 px-1 rounded text-[9.5px]" dir="ltr">
                                              S/N: {c.serial_number}
                                            </span>
                                          )}
                                          {c.inventory_number && (
                                            <span className="font-mono text-blue-800 text-[9.5px]" dir="ltr">
                                              ({c.inventory_number})
                                            </span>
                                          )}
                                        </span>
                                      ))}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 font-mono text-slate-700">
                                {eq.serial_number ? (
                                  <span className="inventory-serial" dir="ltr">
                                    {eq.serial_number}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold border border-slate-200">
                                  {isAr ? (eq.category_name_ar || eq.category_name || '—') : (eq.category_name_fr || eq.category_name || '—')}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-slate-600">
                                <div className="flex items-center gap-1">
                                  <Warehouse className="h-3.5 w-3.5 text-slate-400" />
                                  <span>{getWarehouseDisplayName(eq, language)}</span>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-center">
                                <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  {isAr ? 'بالمخزن' : 'En Stock'}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => setSelectedEquipment(eq)}
                                  className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold border border-teal-200 flex items-center gap-1 mx-auto transition-colors"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>{isAr ? 'بطاقة C1' : 'Fiche C1'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          )}

          {/* B. MAGASIN CONSUMABLES TABLE */}
          {(subType === 'all' || subType === 'consumables') && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="bg-slate-50/80 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-blue-700" />
                  <h3 className="text-xs font-black text-slate-900">
                    {isAr ? 'أصناف المستهلكات المسجلة بالمخزن' : 'Références de consommables en magasin'}
                  </h3>
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-black text-blue-800">
                    {filteredMagasinConsumables.length}
                  </span>
                </div>
              </div>

              {filteredMagasinConsumables.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  {isAr ? 'لا توجد مواد مستهلكة بالمخزن تطابق شروط البحث' : 'Aucun consommable en magasin correspondant.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="inventory-table w-full text-start">
                    <thead className="bg-slate-100 text-[11px] text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 text-start">#</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'كود المادة' : 'Code Article'}</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'التسمية' : 'Désignation'}</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'الفئة' : 'Catégorie'}</th>
                        <th className="py-2.5 px-3 text-center">{isAr ? 'المتوفر بالمخزن' : 'Stock Magasin'}</th>
                        <th className="py-2.5 px-3 text-center">{isAr ? 'الحد الأدنى' : 'Seuil Min'}</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'المستودع' : 'Entrepôt'}</th>
                        <th className="py-2.5 px-3 text-center">{isAr ? 'الحالة' : 'Statut'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredMagasinConsumables.map((c, idx) => {
                        const isEmpty = Number(c.stock_quantity) <= 0;
                        const isLow = !isEmpty && Number(c.stock_quantity) <= Number(c.minimum_stock);
                        return (
                          <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-3 font-mono text-[11px] text-slate-400">{idx + 1}</td>
                            <td className="py-3 px-3 font-mono font-bold text-slate-900" dir="ltr">
                              {c.code}
                            </td>
                            <td className="py-3 px-3 font-bold text-slate-900">
                              {c.designation}
                            </td>
                            <td className="py-3 px-3 text-slate-600">
                              {isAr ? (c.category_name_ar || c.category_name || '—') : (c.category_name || c.category_name_ar || '—')}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <span className="font-mono font-black text-sm text-slate-950 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                                {formatQuantityWithUnit(c.stock_quantity, c.unit_of_measure, language)}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-center font-mono text-slate-500">
                              {formatQuantityWithUnit(c.minimum_stock, c.unit_of_measure, language)}
                            </td>
                            <td className="py-3 px-3 text-slate-600">
                              {getWarehouseDisplayName(c, language)}
                            </td>
                            <td className="py-3 px-3 text-center">
                              {isEmpty ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-300">
                                  {isAr ? 'رصيد صفر' : 'Stock nul'}
                                </span>
                              ) : isLow ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                  {isAr ? 'وشك النفاذ' : 'Stock Faible'}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  {isAr ? 'متوفر' : 'Disponible'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 2. SECTION: CATEGORIE MATERIEL DISTRIBUE (العتاد الموزع) */}
      {/* ======================================================== */}
      {activeCategory === 'distributed' && (
        <div className="space-y-6">
          {/* A. DISTRIBUTED EQUIPMENT TABLE */}
          {(subType === 'all' || subType === 'equipment') && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="bg-slate-50/80 px-4 py-3 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="h-4 w-4 text-amber-700" />
                  <h3 className="text-xs font-black text-slate-900">
                    {isAr ? 'العتاد الموزع في الخدمة (Matériel Déployé / En Dotation)' : 'Équipements distribués en service'}
                  </h3>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900 font-mono">
                    {viewMode === 'pieces' ? distributedPieceRows.length : filteredDistributedEquipment.length}
                  </span>
                </div>

                {/* View Mode Toggle: [الأجهزة والحزم | تفصيل كل قطعة] */}
                <div className="flex items-center bg-white rounded-xl border border-slate-200 p-0.5 shadow-2xs text-[11px]">
                  <button
                    type="button"
                    onClick={() => setViewMode('equipment')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      viewMode === 'equipment' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isAr ? 'عرض الأجهزة والحزم' : 'Lots & Équipements'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('pieces')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      viewMode === 'pieces' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isAr ? 'عرض تفصيلي للقطع' : 'Détail des pièces'}
                  </button>
                </div>
              </div>

              {/* DETAILED PIECES VIEW */}
              {viewMode === 'pieces' ? (
                distributedPieceRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    {isAr ? 'لا توجد قطع موزعة تطابق شروط التصفية والبحث' : 'Aucune pièce distribuée correspondante.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="inventory-table w-full text-start">
                      <thead className="bg-slate-100 text-[11px] text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 text-start">#</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'رقم الجرد (القطعة)' : 'N° Inv (Pièce)'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'تسمية القطعة' : 'Désignation de la pièce'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الصنف' : 'Catégorie'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الرقم التسلسلي S/N' : 'N° Série (S/N)'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الماركة والنموذج' : 'Marque & Modèle'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الطبيعة والانتماء' : 'Nature & Rattachement'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الشخص والمصلحة الحائزة' : 'Bénéficiaire & Structure'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'سند C12' : 'N° C12'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'بطاقة الأصل' : 'Fiche C1'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {distributedPieceRows.map((piece, pIdx) => (
                          <tr key={piece.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-3 font-mono text-[11px] text-slate-400">{pIdx + 1}</td>
                            <td className="py-3 px-3">
                              <span className="font-mono font-black text-xs text-amber-950 bg-amber-50 px-2 py-0.5 rounded border border-amber-200" dir="ltr">
                                {piece.inventory_number}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <span className="font-bold text-slate-900 block">{piece.designation}</span>
                            </td>
                            <td className="py-3 px-3">
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 font-bold border border-slate-200 inline-block">
                                {piece.category_name || (isAr ? 'بدون صنف' : 'Sans catégorie')}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-700">
                              {piece.serial_number ? (
                                <span className="inventory-serial" dir="ltr">
                                  {piece.serial_number}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-600">
                              {[piece.brand, piece.model].filter(Boolean).join(' - ') || '—'}
                            </td>
                            <td className="py-3 px-3">
                              {piece.is_in_lot ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 text-blue-900 px-2 py-0.5 rounded-full border border-blue-200">
                                  <Cpu className="h-3 w-3 text-blue-600" />
                                  <span>{isAr ? `مكوّن ضمن Lot (${piece.parent_lot_number})` : `Composant Lot (${piece.parent_lot_number})`}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  <span>{isAr ? 'عتاد مستقل' : 'Équipement autonome'}</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-600">
                              <div>
                                <span className="font-bold text-slate-900 block">
                                  {formatPersonName(piece, language)}
                                </span>
                                <span className="text-[10px] text-slate-500 block">
                                  {isAr ? (piece.custodian_unit_name || '—') : (piece.custodian_unit_name_fr || piece.custodian_unit_name || '—')}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-center">
                              {piece.c12_number ? (
                                <span className="font-mono font-bold text-xs bg-teal-50 text-teal-800 px-2 py-0.5 rounded border border-teal-200" dir="ltr">
                                  {formatDocumentNumber(piece.c12_number)}
                                </span>
                              ) : (
                                <span className="text-slate-400 font-mono text-[11px]">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => setSelectedEquipment(piece.raw_equipment)}
                                className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold border border-teal-200 flex items-center gap-1 mx-auto transition-colors cursor-pointer"
                              >
                                <Eye className="h-3 w-3" />
                                <span>{isAr ? 'بطاقة C1' : 'Fiche C1'}</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                /* STANDARD EQUIPMENT TABLE */
                filteredDistributedEquipment.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    {loading ? (isAr ? 'جاري التحميل...' : 'Chargement…') : (isAr ? 'لا يوجد عتاد موزع يطابق شروط البحث والتصفية' : 'Aucun équipement distribué correspondant.')}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="inventory-table w-full text-start">
                      <thead className="bg-slate-100 text-[11px] text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 text-start">#</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'رقم الجرد' : 'N° Inventaire'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'التسمية والمواصفات' : 'Désignation & Modèle'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الرقم التسلسلي S/N' : 'N° Série (S/N)'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الشخص الحائز (العهدة)' : 'Bénéficiaire / Titulaire'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'الهيكل / المصلحة' : 'Structure / Unité'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'سند C12' : 'N° C12'}</th>
                          <th className="py-2.5 px-3 text-center">{isAr ? 'إجراء' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredDistributedEquipment.map((eq, idx) => {
                          const lotInfo = getLotStatusInfo(eq, language);
                          const comps = lotInfo.activeComps;
                          const matchedComp = q ? [...comps, ...lotInfo.detachedComps].find(c => 
                            (c.serial_number || '').toLowerCase().includes(q) ||
                            (c.brand || '').toLowerCase().includes(q) ||
                            (c.model || '').toLowerCase().includes(q) ||
                            (c.designation || '').toLowerCase().includes(q)
                          ) : null;
                          return (
                            <tr key={eq.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3 px-3 font-mono text-[11px] text-slate-400">{idx + 1}</td>
                              <td className="py-3 px-3">
                                <span className="font-mono font-black text-xs text-amber-950 bg-amber-50 px-2 py-0.5 rounded border border-amber-200" dir="ltr">
                                  {eq.inventory_number}
                                </span>
                                {eq.parent_lot_number && eq.parent_lot_number !== eq.inventory_number && (
                                  <span className="block mt-1 text-[9px] font-bold text-blue-700">
                                    {isAr ? `أصل: Lot ${eq.parent_lot_number}` : `Origine: Lot ${eq.parent_lot_number}`}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 min-w-[200px]">
                                <span className="font-bold text-slate-900 block">{eq.designation}</span>
                                {(eq.brand || eq.model) && (
                                  <span className="text-[11px] text-slate-500 block">
                                    {[eq.brand, eq.model].filter(Boolean).join(' - ')}
                                  </span>
                                )}
                                {lotInfo.isIncomplete ? (
                                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className="inline-flex items-center gap-1 text-[10px] font-black bg-amber-100 text-amber-950 px-2.5 py-0.5 rounded-full border border-amber-300 shadow-2xs"
                                      title={lotInfo.tooltipText}
                                    >
                                      <AlertTriangle className="h-3 w-3 text-amber-700 shrink-0" />
                                      <span>{isAr ? `Lot منقوص (${lotInfo.activeCount}/${lotInfo.totalCount})` : `Lot incomplet (${lotInfo.activeCount}/${lotInfo.totalCount})`}</span>
                                    </span>
                                    {lotInfo.detachedSummary && (
                                      <span className="text-[9.5px] font-bold text-amber-900 bg-amber-50 px-2 py-0.2 rounded border border-amber-200" title={isAr ? `المكوّنات المقتطعة: ${lotInfo.detachedSummary}` : `Composants détachés : ${lotInfo.detachedSummary}`}>
                                        {isAr ? `مقتطع: ${lotInfo.detachedSummary}` : `Détaché : ${lotInfo.detachedSummary}`}
                                      </span>
                                    )}
                                    {matchedComp && (
                                      <span className="text-[10px] font-bold bg-blue-100 text-blue-900 px-2 py-0.2 rounded-full border border-blue-300">
                                        {isAr ? `مكوّن مطابق: ${matchedComp.designation}` : `Composant : ${matchedComp.designation}`}
                                        {matchedComp.serial_number && ` (S/N: ${matchedComp.serial_number})`}
                                      </span>
                                    )}
                                  </div>
                                ) : lotInfo.isLot ? (
                                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.2 rounded-full border border-slate-200">
                                      <Cpu className="h-3 w-3 text-slate-600" />
                                      <span>{isAr ? `Lot · ${lotInfo.activeCount} مكوّنات` : `Lot · ${lotInfo.activeCount} composants`}</span>
                                    </span>
                                    {matchedComp && (
                                      <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.2 rounded-full border border-amber-300">
                                        {isAr ? `مكوّن مطابق: ${matchedComp.designation}` : `Composant : ${matchedComp.designation}`}
                                        {matchedComp.serial_number && ` (S/N: ${matchedComp.serial_number})`}
                                      </span>
                                    )}
                                  </div>
                                ) : null}

                                {/* MATCHING FAMILY COMPONENT HIGHLIGHT INSIDE LOT */}
                                {selectedFamily !== 'all' && currentFamilyObj && lotInfo.isLot && (
                                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                    {lotInfo.activeComps
                                      .filter((c) => currentFamilyObj.matchComponent(c))
                                      .map((c, cIdx) => (
                                        <span
                                          key={c.id || cIdx}
                                          className="inline-flex items-center gap-1 text-[10px] font-black bg-blue-100 text-blue-950 px-2.5 py-0.5 rounded-full border border-blue-300 shadow-2xs"
                                        >
                                          {renderFamilyIcon(currentFamilyObj.icon, 'h-3 w-3 text-blue-700')}
                                          <span>
                                            {isAr ? `${currentFamilyObj.short_ar} في الحزمة:` : `${currentFamilyObj.short_fr} dans lot :`}{' '}
                                            <strong>{c.designation || currentFamilyObj.short_fr}</strong>
                                          </span>
                                          {c.serial_number && (
                                            <span className="font-mono bg-white/80 text-blue-900 px-1 rounded text-[9.5px]" dir="ltr">
                                              S/N: {c.serial_number}
                                            </span>
                                          )}
                                          {c.inventory_number && (
                                            <span className="font-mono text-blue-800 text-[9.5px]" dir="ltr">
                                              ({c.inventory_number})
                                            </span>
                                          )}
                                        </span>
                                      ))}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 font-mono text-slate-700">
                                {eq.serial_number ? (
                                  <span className="inventory-serial" dir="ltr">
                                    {eq.serial_number}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3 min-w-[170px]">
                                <div className="flex items-center gap-1.5">
                                  <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                  <div>
                                    <span className="font-bold text-slate-900 block">
                                      {formatPersonName(eq, language)}
                                    </span>
                                    {(eq.holder_rank_ar || eq.holder_position_ar || eq.holder_rank_fr || eq.holder_position_fr) && (
                                      <span className="text-[10px] text-slate-500 block">
                                        {isAr
                                          ? [eq.holder_rank_ar, eq.holder_position_ar].filter(Boolean).join(' · ')
                                          : [eq.holder_rank_fr || eq.holder_rank_ar, eq.holder_position_fr || eq.holder_position_ar].filter(Boolean).join(' · ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-slate-600">
                                <div className="flex items-center gap-1">
                                  <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                  <span>{isAr ? (eq.custodian_unit_name || '—') : (eq.custodian_unit_name_fr || eq.custodian_unit_name || '—')}</span>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-center">
                                {eq.c12_number ? (
                                  <span className="font-mono font-bold text-xs bg-teal-50 text-teal-800 px-2 py-0.5 rounded border border-teal-200" dir="ltr">
                                    {formatDocumentNumber(eq.c12_number)}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 font-mono text-[11px]">{isAr ? 'موزع' : 'Déployé'}</span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => setSelectedEquipment(eq)}
                                  className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold border border-teal-200 flex items-center gap-1 mx-auto transition-colors"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>{isAr ? 'بطاقة C1' : 'Fiche C1'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          )}

          {/* B. DISTRIBUTED CONSUMABLES TABLE */}
          {(subType === 'all' || subType === 'consumables') && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="bg-slate-50/80 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-purple-700" />
                  <h3 className="text-xs font-black text-slate-900">
                    {isAr ? 'حركات المستهلكات المصروفة والموزعة (Sorties C12)' : 'Consommables distribués via C12'}
                  </h3>
                  <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-black text-purple-900">
                    {filteredDistributedConsumables.length}
                  </span>
                </div>
              </div>

              {filteredDistributedConsumables.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  {isAr ? 'لا توجد حركات توزيع مستهلكات تطابق شروط البحث' : 'Aucune distribution de consommable correspondante.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="inventory-table w-full text-start">
                    <thead className="bg-slate-100 text-[11px] text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 text-start">#</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'كود المادة' : 'Code'}</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'التسمية' : 'Désignation'}</th>
                        <th className="py-2.5 px-3 text-center">{isAr ? 'الكمية المصروفة' : 'Qté Distribuée'}</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'المستفيد / الحائز' : 'Bénéficiaire'}</th>
                        <th className="py-2.5 px-3 text-start">{isAr ? 'المصلحة المستلمة' : 'Structure'}</th>
                        <th className="py-2.5 px-3 text-center">{isAr ? 'سند C12' : 'N° C12'}</th>
                        <th className="py-2.5 px-3 text-center">{isAr ? 'التاريخ' : 'Date'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDistributedConsumables.map((m, idx) => (
                        <tr key={m.id || idx} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-3 font-mono text-[11px] text-slate-400">{idx + 1}</td>
                          <td className="py-3 px-3 font-mono font-bold text-purple-950" dir="ltr">
                            {m.consumable_code}
                          </td>
                          <td className="py-3 px-3 font-bold text-slate-900">
                            {m.consumable_designation}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span className="font-mono font-black text-sm text-purple-900 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                              {formatQuantityWithUnit(Math.abs(Number(m.quantity)), m.unit_of_measure, language)}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-700">
                            <div>
                              <span className="font-bold text-slate-900 block">
                                {formatPersonName(m, language)}
                              </span>
                              {(m.beneficiary_rank_ar || m.beneficiary_position_ar || m.beneficiary_rank_fr || m.beneficiary_position_fr) && (
                                <span className="text-[10px] text-slate-500 block">
                                  {isAr 
                                    ? [m.beneficiary_rank_ar, m.beneficiary_position_ar].filter(Boolean).join(' · ')
                                    : [m.beneficiary_rank_fr || m.beneficiary_rank_ar, m.beneficiary_position_fr || m.beneficiary_position_ar].filter(Boolean).join(' · ')
                                  }
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-600">
                            {isAr ? (m.unit_name || '—') : (m.unit_name_fr || m.unit_name || '—')}
                          </td>
                          <td className="py-3 px-3 text-center font-mono font-bold text-teal-800" dir="ltr">
                            {formatDocumentNumber(m.c12_number) || '—'}
                          </td>
                          <td className="py-3 px-3 text-center font-mono text-slate-500">
                            {m.document_date || m.occurred_at ? formatDate(m.document_date || m.occurred_at) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SYNTHESE GLOBALE DU PARC MODAL */}
      {showSyntheseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-fade-in">
          <div className="relative w-full max-w-5xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-6 py-4 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black sm:text-lg">
                    {isAr ? 'لوحة الإحصائيات الشاملة للعتاد والمكونات' : 'Synthèse Globale du Parc Informatique'}
                  </h3>
                  <p className="text-xs text-slate-300 font-medium">
                    {isAr
                      ? 'إحصاء تفكيكي لجميع أصناف العتاد: أجهزة مستقلة + مكونات مدمجة داخل حزم (Lots) + رصيد المخزن والموزع'
                      : 'Répartition détaillée de tous les équipements : matériels autonomes, composants dans les lots, stock et déployé.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSyntheseModal(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto p-6 space-y-6">
              {/* Macro KPIs */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
                  <span className="text-xs font-bold text-blue-900">{isAr ? 'المجموع الإجمالي للقطع' : 'Total Composants & Parc'}</span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-black font-mono text-blue-950">
                      {Object.values(familyStats).reduce((sum, s) => sum + s.grandTotal, 0)}
                    </span>
                    <span className="text-[11px] text-blue-700">{isAr ? 'قطعة/جهاز' : 'unités'}</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-teal-100 bg-teal-50/50 p-4">
                  <span className="text-xs font-bold text-teal-900">{isAr ? 'برصيد المخزن' : 'En Stock Magasin'}</span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-black font-mono text-teal-950">
                      {Object.values(familyStats).reduce((sum, s) => sum + s.stock.total, 0)}
                    </span>
                    <span className="text-[11px] text-teal-700">{isAr ? 'متاحة للتوزيع' : 'disponibles'}</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-amber-100 bg-amber-50/50 p-4">
                  <span className="text-xs font-bold text-amber-900">{isAr ? 'موزعة في الخدمة' : 'En Service Déployé'}</span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-black font-mono text-amber-950">
                      {Object.values(familyStats).reduce((sum, s) => sum + s.distributed.total, 0)}
                    </span>
                    <span className="text-[11px] text-amber-700">{isAr ? 'بسندات C12' : 'affectées'}</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-purple-100 bg-purple-50/50 p-4">
                  <span className="text-xs font-bold text-purple-900">{isAr ? 'نسبة الاستغلال الإجمالية' : 'Taux Global de Déploiement'}</span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-black font-mono text-purple-950">
                      {(() => {
                        const grandTot = Object.values(familyStats).reduce((sum, s) => sum + s.grandTotal, 0);
                        const distTot = Object.values(familyStats).reduce((sum, s) => sum + s.distributed.total, 0);
                        return grandTot > 0 ? Math.round((distTot / grandTot) * 100) : 0;
                      })()}%
                    </span>
                    <span className="text-[11px] text-purple-700">{isAr ? 'في النشاط' : 'du parc'}</span>
                  </div>
                </div>
              </div>

              {/* Full Comparative Matrix Table */}
              <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                <table className="inventory-table w-full text-start">
                  <thead className="bg-slate-100 text-[11px] text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-3 text-start">{isAr ? 'الصنف / الفئة' : 'Famille de Matériel'}</th>
                      <th className="py-3 px-3 text-center bg-blue-50/50">{isAr ? 'المجموع العام بالمؤسسة' : 'Total Parc'}</th>
                      <th className="py-3 px-3 text-center" colSpan={3}>
                        <div className="border-b border-slate-200 pb-1 text-teal-800 font-black">{isAr ? 'رصيد المخزن (En Stock)' : 'Stock Magasin'}</div>
                        <div className="grid grid-cols-3 pt-1 text-[10px] text-slate-500 font-normal">
                          <span>{isAr ? 'مستقل' : 'Auto'}</span>
                          <span>{isAr ? 'في حزمة' : 'Lot'}</span>
                          <span className="font-bold text-slate-800">{isAr ? 'المجموع' : 'Total'}</span>
                        </div>
                      </th>
                      <th className="py-3 px-3 text-center" colSpan={3}>
                        <div className="border-b border-slate-200 pb-1 text-amber-800 font-black">{isAr ? 'موزع في الخدمة (Déployé)' : 'En Service C12'}</div>
                        <div className="grid grid-cols-3 pt-1 text-[10px] text-slate-500 font-normal">
                          <span>{isAr ? 'مستقل' : 'Auto'}</span>
                          <span>{isAr ? 'في حزمة' : 'Lot'}</span>
                          <span className="font-bold text-slate-800">{isAr ? 'المجموع' : 'Total'}</span>
                        </div>
                      </th>
                      <th className="py-3 px-3 text-center">{isAr ? 'نسبة الاستغلال' : 'Taux'}</th>
                      <th className="py-3 px-3 text-center">{isAr ? 'تصفية في الجرد' : 'Filtrer'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {INVENTORY_HARDWARE_FAMILIES.filter((f) => f.id !== 'all').map((fam) => {
                      const stat = familyStats[fam.id];
                      if (!stat) return null;
                      return (
                        <tr key={fam.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2">
                              <div className="h-7 w-7 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
                                {renderFamilyIcon(fam.icon, 'h-4 w-4')}
                              </div>
                              <div>
                                <span className="font-bold text-slate-900 block">{isAr ? fam.label_ar : fam.label_fr}</span>
                                <span className="text-[10px] text-slate-500 block">
                                  {stat.grandStandalone} {isAr ? 'مستقل' : 'autonome'} · {stat.grandInLot} {isAr ? 'ضمن حزم' : 'dans lots'}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center bg-blue-50/30">
                            <span className="font-mono font-black text-sm text-blue-950 bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-200">
                              {stat.grandTotal}
                            </span>
                          </td>
                          {/* Stock columns */}
                          <td className="py-3 px-2 text-center font-mono text-slate-600">{stat.stock.standalone}</td>
                          <td className="py-3 px-2 text-center font-mono text-slate-600">{stat.stock.inLot}</td>
                          <td className="py-3 px-2 text-center font-mono font-bold text-teal-800 bg-teal-50/50">{stat.stock.total}</td>
                          {/* Distributed columns */}
                          <td className="py-3 px-2 text-center font-mono text-slate-600">{stat.distributed.standalone}</td>
                          <td className="py-3 px-2 text-center font-mono text-slate-600">{stat.distributed.inLot}</td>
                          <td className="py-3 px-2 text-center font-mono font-bold text-amber-800 bg-amber-50/50">{stat.distributed.total}</td>
                          {/* Deployment rate */}
                          <td className="py-3 px-3 text-center">
                            <div className="flex flex-col items-center gap-1">
                              <span className="font-mono font-bold text-[11px] text-slate-700">{stat.deploymentRate}%</span>
                              <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-blue-600 rounded-full"
                                  style={{ width: `${Math.min(100, stat.deploymentRate)}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          {/* Filter button */}
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedFamily(fam.id);
                                setShowSyntheseModal(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 text-[11px] font-bold border border-slate-200 transition-colors cursor-pointer"
                            >
                              {isAr ? 'عرض وتصفية' : 'Afficher'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5 flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportSyntheseExcel}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>{isAr ? 'تصدير جدول الإحصائيات الشاملة إلى Excel' : 'Exporter la synthèse en Excel'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSyntheseModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-all cursor-pointer"
              >
                {isAr ? 'إغلاق النافذة' : 'Fermer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EQUIPMENT DETAIL MODAL (C1 ASSET CARD) */}
      {selectedEquipment && (
        <EquipmentDetailModal
          equipment={selectedEquipment}
          categories={categories}
          onClose={() => setSelectedEquipment(null)}
          onClone={() => {}}
          onUpdated={loadData}
        />
      )}
    </div>
  );
}
