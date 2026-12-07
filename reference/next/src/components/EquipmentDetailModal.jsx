'use client';

import React, { useState, useEffect } from 'react';
import {
  EQUIPMENT_METADATA_TEMPLATES,
  getCategoryDisplayName,
  getWarehouseDisplayName,
  metadataFieldsForCategory,
  parseJsonObject,
} from '@/lib/metadata-fields';
import CategorySelectGroup from '@/components/CategorySelectGroup';
import StateBadge from '@/components/StateBadge';
import {
  parseEquipmentComponents,
  EQUIPMENT_COMPONENT_TYPES,
  getComponentTypeLabel,
  getDefaultCategoryForComponentType,
  isSerialLessComponentType,
} from '@/lib/equipment-components';
import { 
  Monitor, 
  X, 
  Printer, 
  History, 
  Building2, 
  MapPin, 
  Tag, 
  Hash, 
  Wrench, 
  ArrowRightLeft, 
  CheckCircle2, 
  AlertTriangle,
  QrCode,
  FileSpreadsheet,
  CopyPlus,
  Cpu,
  Layers,
  ArrowUpRight,
  ExternalLink,
  Edit3,
  Trash2,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { formatDate } from '@/lib/date-format';
import { formatDocumentNumber } from '@/lib/c12-display';

export default function EquipmentDetailModal({ equipment, categories: passedCategories = [], onClose, onClone, onUpdated }) {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [categories, setCategories] = useState(passedCategories);

  useEffect(() => {
    if (passedCategories && passedCategories.length > 0) {
      setCategories(passedCategories);
    } else {
      fetch('/api/settings')
        .then((res) => res.json())
        .then((data) => {
          if (data?.categories) setCategories(data.categories);
        })
        .catch(() => {});
    }
  }, [passedCategories]);

  const [activeTab, setActiveTab] = useState('movements'); // movements, maintenance
  const [movements, setMovements] = useState([]);
  const [interventions, setInterventions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentEq, setCurrentEq] = useState(equipment);

  // Component action dialog state
  const [actionComponent, setActionComponent] = useState(null);
  const [actionType, setActionType] = useState('convert'); // 'convert' | 'transfer' | 'detach'
  const [actionCategoryId, setActionCategoryId] = useState('');
  const [targetEqId, setTargetEqId] = useState('');
  const [customInvNumber, setCustomInvNumber] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [otherEquipment, setOtherEquipment] = useState([]);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState({ type: '', text: '' });

  // Edit / Swap component state
  const [editingComponent, setEditingComponent] = useState(null);
  const [editCompForm, setEditCompForm] = useState({
    category_id: '', designation: '', brand: '', model: '', serial_number: '', inventory_number: '', notes: ''
  });
  const [editCompSubmitting, setEditCompSubmitting] = useState(false);
  const [editCompFeedback, setEditCompFeedback] = useState({ type: '', text: '' });

  // Add component state & warehouse stock search
  const [showAddComponentModal, setShowAddComponentModal] = useState(false);
  const [addCompForm, setAddCompForm] = useState({
    component_type: 'OTHER', category_id: '', designation: '', brand: '', model: '', serial_number: '', inventory_number: '', notes: '', source_type: null, source_item_id: null
  });
  const [addCompSubmitting, setAddCompSubmitting] = useState(false);
  const [addCompFeedback, setAddCompFeedback] = useState({ type: '', text: '' });

  // Warehouse stock search state
  const [stockItems, setStockItems] = useState([]);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockSearchQuery, setStockSearchQuery] = useState('');
  const [isStockSearchOpen, setIsStockSearchOpen] = useState(false);
  const [selectedStockSource, setSelectedStockSource] = useState(null);

  const loadEquipmentData = () => {
    if (!equipment?.id) return;
    setLoading(true);

    Promise.all([
      fetch(`/api/equipment/${equipment.id}/history`).then(res => res.json()).catch(() => ({})),
      fetch(`/api/maintenance?equipmentId=${equipment.id}`).then(res => res.json()).catch(() => ({})),
      fetch(`/api/equipment?id=${encodeURIComponent(equipment.id)}`).then(res => res.json()).catch(() => ({})),
      fetch('/api/equipment?limit=100').then(res => res.json()).catch(() => ({})),
    ])
      .then(([movData, maintData, singleData, allEqData]) => {
        if (movData?.movements) setMovements(movData.movements);
        if (maintData?.interventions) setInterventions(maintData.interventions);
        const freshEq = singleData?.items?.[0] || singleData?.equipment?.[0];
        if (freshEq) setCurrentEq(freshEq);
        const allList = allEqData?.items || allEqData?.equipment || [];
        if (allList.length > 0) {
          setOtherEquipment(allList.filter((item) => item.id !== equipment.id));
        }
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setCurrentEq(equipment);
    loadEquipmentData();
  }, [equipment]);

  // Hooks must stay above the early return below (same hook order on every render).
  const currentEqId = currentEq?.id;
  const filteredStockItems = React.useMemo(() => {
    if (!stockSearchQuery.trim()) return [];
    const q = stockSearchQuery.trim().toLowerCase();
    return stockItems.filter((item) => {
      if (item.id === currentEqId) return false;
      const desig = (item.designation || '').toLowerCase();
      const sn = (item.serial_number || '').toLowerCase();
      const brand = (item.brand || '').toLowerCase();
      const model = (item.model || '').toLowerCase();
      const inv = (item.inventory_number || '').toLowerCase();
      return sn.includes(q) || brand.includes(q) || desig.includes(q) || model.includes(q) || inv.includes(q);
    });
  }, [stockItems, stockSearchQuery, currentEqId]);

  if (!currentEq) return null;
  const metadata = parseJsonObject(currentEq.metadata_json);
  const metadataFields = metadataFieldsForCategory({
    code: currentEq.category_code,
    metadata_schema: currentEq.category_metadata_schema,
  }, EQUIPMENT_METADATA_TEMPLATES);
  const populatedMetadata = metadataFields.filter((item) => (
    metadata[item.key] !== undefined && metadata[item.key] !== null && String(metadata[item.key]).trim() !== ''
  ));

  const allComponents = parseEquipmentComponents(currentEq.all_components_json || currentEq.components_json);
  const activeComponents = allComponents.filter((c) => c.is_active !== 0 && c.status !== 'Detached' && c.status !== 'ConvertedToAsset');
  const detachedComponents = allComponents.filter((c) => c.is_active === 0 || c.status === 'Detached' || c.status === 'ConvertedToAsset');

  const openActionModal = (component) => {
    setActionComponent(component);
    setActionType('convert');
    const defaultCat = component.category_id || getDefaultCategoryForComponentType(component.component_type, categories)?.id || '';
    setActionCategoryId(defaultCat);
    setCustomInvNumber(`${currentEq.inventory_number}-${component.component_type === 'MONITOR' ? 'ECR' : 'CMP'}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`);
    setTargetEqId(otherEquipment[0]?.id || '');
    setActionReason('');
    setActionFeedback({ type: '', text: '' });
  };

  const handleComponentActionSubmit = async (e) => {
    e.preventDefault();
    if (!actionComponent) return;
    setActionSubmitting(true);
    setActionFeedback({ type: '', text: '' });

    try {
      let payload = {
        id: currentEq?.id || actionComponent?.equipment_id,
        equipment_id: currentEq?.id || actionComponent?.equipment_id,
        component_id: actionComponent?.id,
      };

      if (actionType === 'detach') {
        payload = {
          ...payload,
          action: 'detach_component',
          reason: actionReason || 'اقتطاع مكوّن وإبقاؤه بالمخزن',
        };
      } else if (actionType === 'transfer') {
        if (!targetEqId) throw new Error('يرجى تحديد العتاد المستهدف لنقل المكوّن');
        payload = {
          ...payload,
          action: 'transfer_component',
          source_equipment_id: currentEq.id,
          target_equipment_id: targetEqId,
          component_id: actionComponent.id,
          notes: actionReason,
        };
      } else if (actionType === 'convert') {
        payload = {
          ...payload,
          action: 'convert_component_to_asset',
          category_id: actionCategoryId || actionComponent.category_id,
          inventory_number: customInvNumber.trim(),
          designation: `${actionComponent.designation} (${currentEq.designation})`,
          notes: actionReason,
        };
      }

      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشلت العملية');

      setActionFeedback({ type: 'success', text: data.message });
      setTimeout(() => {
        setActionComponent(null);
        loadEquipmentData();
        onUpdated?.();
      }, 1000);
    } catch (err) {
      setActionFeedback({ type: 'error', text: err.message });
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleReintegrate = async (comp) => {
    if (!confirm(isAr
      ? `هل أنت متأكد من إعادة لم الشمل وضم المكوّن «${comp.designation}» إلى هذه الحزمة الأصلية؟`
      : `Voulez-vous vraiment réintégrer le composant «${comp.designation}» dans ce lot d'origine ?`)) {
      return;
    }
    setActionSubmitting(true);
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reintegrate_component',
          component_id: comp.id,
          equipment_id: currentEq.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشلت إعادة الضم');
      loadEquipmentData();
      onUpdated?.();
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء إعادة الضم');
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleReintegrateStandalone = async () => {
    if (!confirm(isAr
      ? `هل أنت متأكد من إعادة ضم هذا العتاد المستقل كعنصر داخل الحزمة الأصلية (${currentEq.parent_lot_number})؟ سيتم أرشفة هذا الرقم المنفصل وإرجاع المكوّن للحزمة بالمخزن.`
      : `Voulez-vous vraiment réintégrer cet équipement autonome dans son lot d'origine (${currentEq.parent_lot_number}) ?`)) {
      return;
    }
    setActionSubmitting(true);
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reintegrate_component',
          standalone_equipment_id: currentEq.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشلت إعادة الضم');
      onUpdated?.();
      onClose();
    } catch (err) {
      alert(err.message || 'حدث خطأ أثناء إعادة الضم');
    } finally {
      setActionSubmitting(false);
    }
  };

  const openEditComponentModal = (component) => {
    setEditingComponent(component);
    const defaultCat = getDefaultCategoryForComponentType(component.component_type, categories);
    setEditCompForm({
      category_id: component.category_id || defaultCat?.id || '',
      designation: component.designation || '',
      brand: component.brand || '',
      model: component.model || '',
      serial_number: component.serial_number || '',
      inventory_number: component.inventory_number || `${currentEq.inventory_number}/${String(component.sort_order || 1).padStart(2, '0')}`,
      notes: component.notes || '',
    });
    setEditCompFeedback({ type: '', text: '' });
  };

  const handleEditComponentSubmit = async (e) => {
    e.preventDefault();
    if (!editingComponent) return;
    setEditCompSubmitting(true);
    setEditCompFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_component',
          id: currentEq.id,
          equipment_id: currentEq.id,
          component_id: editingComponent.id,
          ...editCompForm,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل تعديل المكوّن');
      setEditCompFeedback({ type: 'success', text: data.message });
      setTimeout(() => {
        setEditingComponent(null);
        loadEquipmentData();
        onUpdated?.();
      }, 700);
    } catch (err) {
      setEditCompFeedback({ type: 'error', text: err.message });
    } finally {
      setEditCompSubmitting(false);
    }
  };

  const loadWarehouseStock = async () => {
    setStockLoading(true);
    try {
      const res = await fetch('/api/equipment?warehouseStock=1');
      if (res.ok) {
        const data = await res.json();
        setStockItems(data.stock_items || []);
      }
    } catch (err) {
      console.error('Failed to load warehouse stock:', err);
    } finally {
      setStockLoading(false);
    }
  };

  const openAddComponentModal = () => {
    const nextSort = activeComponents.length + 1;
    const defaultCat = getDefaultCategoryForComponentType('OTHER', categories);
    setAddCompForm({
      component_type: 'OTHER',
      category_id: defaultCat?.id || '',
      designation: '',
      brand: currentEq.brand || '',
      model: '',
      serial_number: '',
      inventory_number: `${currentEq.inventory_number}/${String(nextSort).padStart(2, '0')}`,
      notes: '',
      source_type: null,
      source_item_id: null,
    });
    setStockSearchQuery('');
    setIsStockSearchOpen(false);
    setSelectedStockSource(null);
    setAddCompFeedback({ type: '', text: '' });
    setShowAddComponentModal(true);
    loadWarehouseStock();
  };

  const handleSelectStockItem = (item) => {
    setSelectedStockSource(item);
    setIsStockSearchOpen(false);

    let cType = item.component_type || 'OTHER';
    if (!EQUIPMENT_COMPONENT_TYPES.some((t) => t.value === cType)) {
      cType = 'OTHER';
    }

    const defaultCat = getDefaultCategoryForComponentType(cType, categories);
    const catId = item.category_id || defaultCat?.id || '';

    const nextSort = activeComponents.length + 1;
    const defaultLotInv = `${currentEq.inventory_number}/${String(nextSort).padStart(2, '0')}`;
    const invNum = item.inventory_number && item.source_type === 'detached_component'
      ? item.inventory_number
      : defaultLotInv;

    setAddCompForm({
      component_type: cType,
      category_id: catId,
      designation: item.designation || '',
      brand: item.brand || '',
      model: item.model || '',
      serial_number: item.serial_number || '',
      inventory_number: invNum,
      notes: item.notes || (item.source_type === 'detached_component' ? `مكوّن معزول سابقاً من ${item.parent_lot_number || 'المخزن'}` : `عتاد مستقل من المخزن (${item.inventory_number})`),
      source_type: item.source_type,
      source_item_id: item.id,
    });
  };

  const handleClearStockSource = () => {
    setSelectedStockSource(null);
    const nextSort = activeComponents.length + 1;
    setAddCompForm((prev) => ({
      ...prev,
      source_type: null,
      source_item_id: null,
      inventory_number: `${currentEq.inventory_number}/${String(nextSort).padStart(2, '0')}`,
    }));
  };

  const handleAddCompSubmit = async (e) => {
    e.preventDefault();
    setAddCompSubmitting(true);
    setAddCompFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_component',
          id: currentEq.id,
          equipment_id: currentEq.id,
          ...addCompForm,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشلت إضافة المكوّن');
      setAddCompFeedback({ type: 'success', text: data.message });
      setTimeout(() => {
        setShowAddComponentModal(false);
        loadEquipmentData();
        onUpdated?.();
      }, 700);
    } catch (err) {
      setAddCompFeedback({ type: 'error', text: err.message });
    } finally {
      setAddCompSubmitting(false);
    }
  };

  const handleDeleteComponent = async (component) => {
    if (!confirm(`هل أنت متأكد من حذف المكوّن «${component.designation}» من هذه الحزمة؟`)) return;
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_component',
          id: currentEq.id,
          equipment_id: currentEq.id,
          component_id: component.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل حذف المكوّن');
      loadEquipmentData();
      onUpdated?.();
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div id="c1-print-area" className="bg-white rounded-2xl w-[75vw] max-w-[1100px] shadow-2xl border border-slate-300 my-auto overflow-hidden">
        {/* Printed header (the on-screen toolbar is hidden when printing) */}
        <div className="c1-print-only mb-4 border-b-2 border-slate-900 pb-2 text-center">
          <div className="text-[9pt] font-bold uppercase tracking-wider">
            {isAr ? 'المدرسة العليا الحربية — مصلحة منظومات الإعلام الآلي' : 'École Supérieure de Guerre — Service des systèmes d’information'}
          </div>
          <div className="mt-1 text-[14pt] font-black">
            {isAr ? 'بطاقة تعريف وسجل حياة العتاد (C1)' : 'Fiche d’inventaire et de vie du matériel (C1)'}
          </div>
          <div className="text-[9pt] text-slate-600">
            {isAr ? 'تاريخ الطباعة' : 'Imprimée le'} {formatDate(new Date())}
          </div>
        </div>
        {/* Header toolbar */}
        <div className="bg-[#0f2744] text-white px-6 py-4 flex items-center justify-between no-print">
          <div className="flex items-center space-x-3 space-x-reverse">
            <div className="h-9 w-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white">
              <Monitor className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-sm text-white">{isAr ? 'بطاقة تعريف وسجل حياة العتاد (C1)' : 'Fiche d’Inventaire et de Vie du Matériel (C1)'}</h3>
                {detachedComponents.length > 0 ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/30 text-amber-200 border border-amber-400/60 text-[10px] font-black flex items-center gap-1 shadow-sm">
                    <AlertTriangle className="h-3 w-3 text-amber-300 shrink-0" />
                    <span>{isAr ? `Lot منقوص (${activeComponents.length}/${allComponents.length} متبقي)` : `Lot incomplet (${activeComponents.length}/${allComponents.length})`}</span>
                  </span>
                ) : activeComponents.length > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-400/40 text-[10px] font-bold">
                    {isAr ? `حزمة عتاد مركب (Lot · ${activeComponents.length} مكوّنات)` : `Lot composite (${activeComponents.length} composants)`}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-slate-300 font-mono">{currentEq.inventory_number}</p>
            </div>
          </div>

          <div className="flex items-center space-x-2 space-x-reverse">
            {onClone && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onClone(currentEq);
                }}
                className="flex items-center space-x-1.5 space-x-reverse px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
                title={isAr ? 'إدخال عتاد جديد بنفس المواصفات الفنية' : 'Dupliquer cet équipement'}
              >
                <CopyPlus className="h-4 w-4" />
                <span>{isAr ? 'إدخال عتاد مثيل' : 'Dupliquer'}</span>
              </button>
            )}
            <button
              onClick={() => window.print()}
              className="flex items-center space-x-1.5 space-x-reverse px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold transition-colors"
            >
              <Printer className="h-4 w-4 text-emerald-400" />
              <span>{isAr ? 'طباعة البطاقة' : 'Imprimer la fiche'}</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="c1-print-body p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {/* Printable Asset Sticker Card */}
          <div className="p-4 rounded-xl border-2 border-slate-800 bg-slate-50 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                {isAr ? 'المدرسة العليا الحربية — بطاقة جرد العتاد' : 'École Supérieure de Guerre — Fiche d’Inventaire'}
              </span>
              <div className="text-xl font-black font-mono text-emerald-800 tracking-wider">
                {currentEq.inventory_number}
              </div>
              <p className="text-xs font-bold text-slate-800">{currentEq.designation}</p>
              <p className="text-[11px] font-mono text-slate-600">
                {currentEq.serial_number || activeComponents.length === 0
                  ? <>S/N: {currentEq.serial_number || (isAr ? 'غير متوفر' : 'Non disponible')}</>
                  : <>{isAr ? `حزمة مركبة — الأرقام التسلسلية على المكوّنات (${activeComponents.length})` : `Lot composite — N° de série portés par les composants (${activeComponents.length})`}</>}
                {(currentEq.brand || currentEq.model) && <> | {currentEq.brand} {currentEq.model}</>}
              </p>
            </div>

            <div className="flex flex-col items-center justify-center p-3 bg-white rounded-xl border border-slate-300 text-center font-mono">
              <QrCode className="h-12 w-12 text-slate-800" />
              <span className="text-[9px] text-slate-500 mt-1 font-bold">C1 ASSET TAG</span>
            </div>
          </div>

          {/* PARENT LOT ORIGIN BANNER IF EXTRACTED / DETACHED */}
          {currentEq.parent_lot_number && (
            <div className="p-3.5 rounded-xl bg-blue-50 border-2 border-blue-300 flex items-center justify-between gap-3 text-xs shadow-xs flex-wrap">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-blue-700 text-white flex items-center justify-center font-bold shrink-0 shadow-xs">
                  <Cpu className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-black text-blue-950 flex items-center gap-2 flex-wrap">
                    <span className="text-sm">{isAr ? 'أصل العتاد: مقتطع / مستخرج من الحزمة المركبة (Lot)' : 'Origine : Extrait de la composition du lot'}</span>
                    <span className="font-mono text-xs px-2.5 py-0.5 rounded-lg bg-blue-200/90 text-blue-950 font-black border border-blue-300" dir="ltr">
                      {currentEq.parent_lot_number}
                    </span>
                  </div>
                  <p className="text-[11px] text-blue-800 mt-0.5 font-medium">
                    {isAr
                      ? `تم نزع وتوزيع هذا الجهاز بشكل مستقل مع الاحتفاظ الدائم بسجل نسبه للحزمة الأصلية «${currentEq.parent_lot_number}» لضمان التتبع المحاسبي الكامل.`
                      : `Cet équipement a été extrait et géré de manière autonome tout en conservant la traçabilité permanente de son lot d’origine «${currentEq.parent_lot_number}».`}
                  </p>
                </div>
              </div>
              {currentEq.logistic_state === 'InStock' ? (
                <button
                  type="button"
                  onClick={handleReintegrateStandalone}
                  disabled={actionSubmitting}
                  className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${actionSubmitting ? 'animate-spin' : ''}`} />
                  <span>{isAr ? `إعادة لم الشمل للحزمة (${currentEq.parent_lot_number})` : `Réintégrer au Lot (${currentEq.parent_lot_number})`}</span>
                </button>
              ) : (
                <div className="text-[11px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-3 py-1.5 rounded-xl shrink-0 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                  <span>
                    {isAr 
                      ? `موزع حالياً في الخدمة. عند استرجاعه للمخزن بسند C12، يمكن إعادة لم شمله وضمه إلى الحزمة (${currentEq.parent_lot_number})` 
                      : `Actuellement en service. Après retour au magasin par bon C12, il pourra être réuni à son lot d'origine.`}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Details Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 font-bold block mb-1">{isAr ? 'الصنف' : 'Catégorie'}</span>
              <span className="font-bold text-slate-900">
                {(() => {
                  const eqCat = categories.find((c) => String(c.id) === String(currentEq.category_id));
                  return eqCat
                    ? getCategoryDisplayName(eqCat, language)
                    : (isAr
                        ? (currentEq.category_name_ar || currentEq.category_name || getCategoryDisplayName(currentEq.category_code, 'ar'))
                        : (currentEq.category_name_fr || getCategoryDisplayName(currentEq.category_code || currentEq.category_name, 'fr') || currentEq.category_name)
                      ) || '—';
                })()}
              </span>
            </div>
            {currentEq.parent_lot_number && (
              <div className="p-3 rounded-xl bg-blue-50/80 border border-blue-200">
                <span className="text-blue-700 font-bold block mb-1">{isAr ? 'الحزمة الأصلية (Lot)' : 'Lot d’origine'}</span>
                <span className="font-mono font-black text-blue-950" dir="ltr">{currentEq.parent_lot_number}</span>
              </div>
            )}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 font-bold block mb-1">{isAr ? 'الحالة التقنية' : 'État technique'}</span>
              <StateBadge kind="technical" state={currentEq.technical_state} />
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 font-bold block mb-1">{isAr ? 'الوضعية اللوجستية' : 'Situation logistique'}</span>
              <StateBadge kind="logistic" state={currentEq.logistic_state} />
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 font-bold block mb-1">{isAr ? 'الوحدة المحاسبية' : 'Unité comptable'}</span>
              <span className="font-bold text-slate-900">
                {(!isAr && currentEq.accounting_unit_name_fr) ? currentEq.accounting_unit_name_fr : (currentEq.accounting_unit_name || '—')}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 font-bold block mb-1">{isAr ? 'الوحدة الحائزة' : 'Unité détentrice'}</span>
              <span className="font-bold text-slate-900">
                {(!isAr && currentEq.custodian_unit_name_fr) ? currentEq.custodian_unit_name_fr : (currentEq.custodian_unit_name || '—')}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 font-bold block mb-1">{isAr ? 'مكان التواجد' : 'Emplacement'}</span>
              <span className="font-bold text-slate-900">
                {currentEq.logistic_state === 'InService' || currentEq.logistic_state === 'Deployed'
                  ? (isAr ? 'موزع' : 'Déployé')
                  : getWarehouseDisplayName(currentEq, language)}
              </span>
            </div>
          </div>

          {populatedMetadata.length > 0 && (
            <div className="rounded-2xl border border-cyan-200 bg-cyan-50/60 p-4">
              <h4 className="mb-3 text-xs font-black text-cyan-950">
                {isAr ? 'الخصائص التقنية الخاصة بالصنف' : 'Caractéristiques techniques de la catégorie'}
              </h4>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {populatedMetadata.map((item) => (
                  <div key={item.key} className="rounded-xl border border-cyan-100 bg-white p-2.5 text-xs">
                    <span className="block text-[10px] font-bold text-slate-500">
                      {isAr ? item.label_ar : (item.label_fr || item.label_ar)}
                    </span>
                    <strong className="text-slate-900">{metadata[item.key]}{item.unit ? ` ${item.unit}` : ''}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ACTIVE COMPONENTS SECTION */}
          <div className="rounded-2xl border-2 border-teal-200 bg-teal-50/60 p-4">
            {detachedComponents.length > 0 && (
              <div className="mb-3.5 p-3 bg-amber-100 border border-amber-300 rounded-xl text-xs text-amber-950 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  <div>
                    <span className="font-bold text-amber-900">
                      {isAr ? 'حزمة عتاد منقوصة (Lot Incomplet)' : 'Lot de matériel incomplet'}
                    </span>
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      {isAr
                        ? `تم اقتطاع ${detachedComponents.length} مكوّن من هذه الحزمة (${detachedComponents.map(c => c.designation).join('، ')}). راجع جدول المكوّنات المقتطعة بالأسفل.`
                        : `${detachedComponents.length} composant(s) ont été détachés de ce lot (${detachedComponents.map(c => c.designation).join(', ')}). Consultez l'historique ci-dessous.`}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-mono font-bold bg-amber-200 text-amber-950 px-2.5 py-1 rounded-lg border border-amber-400">
                  {activeComponents.length} / {allComponents.length} {isAr ? 'متبقي' : 'restants'}
                </span>
              </div>
            )}
            <div className="mb-3 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-black text-slate-950">
                  <Cpu className="h-4 w-4 text-teal-700" />
                  {isAr ? 'مكوّنات الحزمة المتتبعة داخل هذا العتاد (Lot Constituents)' : 'Composants suivis dans ce lot (Composition)'}
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {isAr
                    ? 'لكل عنصر رقم جرد ورقم تسلسلي خاص به. تظهر تفصيلياً في سند C12، مع إمكانية تعديل، تبديل، اقتطاع أو حذف أي عنصر.'
                    : 'Chaque élément possède son propre N° d’inventaire et N° de série. Ils figurent en détail sur le C12 avec possibilité de détacher, transférer ou modifier.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openAddComponentModal}
                  className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isAr ? 'إضافة مكوّن جديد' : 'Ajouter un composant'}</span>
                </button>
                <span className="rounded-full bg-teal-800 px-3 py-1 text-xs font-black text-white">
                  {isAr ? `${activeComponents.length} مكوّن نشط` : `${activeComponents.length} composant(s)`}
                </span>
              </div>
            </div>

            {activeComponents.length === 0 ? (
              <p className="rounded-xl border-2 border-dashed border-teal-300 bg-white p-6 text-center text-xs font-bold text-slate-600">
                {isAr ? 'لا توجد مكوّنات داخلية مسجلة لهذا العتاد حالياً.' : 'Aucun composant interne enregistré pour cet équipement actuellement.'}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {activeComponents.map((component) => {
                  const wasTransferred = component.parent_lot_number && component.parent_lot_number !== currentEq.inventory_number;
                  const compInv = component.inventory_number || `${currentEq.inventory_number}/${String(component.sort_order || 1).padStart(2, '0')}`;
                  const parentLot = component.parent_lot_number || currentEq.inventory_number;
                  const compDesignation = isAr ? component.designation : (getComponentTypeLabel(component.component_type, 'fr') || component.designation);
                  const matchedCat = categories.find((c) => String(c.id) === String(component.category_id));
                  const compCatName = matchedCat
                    ? getCategoryDisplayName(matchedCat, language)
                    : (isAr
                        ? (component.category_name_ar || component.category_name || getCategoryDisplayName(component.category_code, 'ar'))
                        : (component.category_name_fr || getCategoryDisplayName(component.category_code || component.category_name, 'fr') || component.category_name)
                      ) || (isAr ? 'بدون صنف' : 'Sans catégorie');

                  return (
                    <div key={component.id} className="rounded-xl border-2 border-slate-300 bg-white p-3.5 text-xs shadow-sm flex flex-col justify-between space-y-3">
                      <div>
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <strong className="text-sm font-black text-slate-950 truncate">
                            {compDesignation}
                          </strong>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 shrink-0 border border-emerald-200">
                            {isAr ? 'بالحزمة' : 'Dans le lot'}
                          </span>
                        </div>
                        <span className="block font-bold text-slate-600 truncate text-[11px]">
                          {[component.brand, component.model].filter(Boolean).join(' ') || (isAr ? 'بدون علامة أو نموذج' : 'Sans marque ni modèle')}
                        </span>

                        {/* Component's Own Category */}
                        <div className="mt-2 flex items-center justify-between gap-1 text-[11px] bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                          <span className="text-slate-600 font-sans font-bold text-[10px] flex items-center gap-1">
                            <Tag className="h-3 w-3 text-slate-500" />
                            {isAr ? 'صنف المكوّن:' : 'Catégorie :'}
                          </span>
                          <span className="font-bold text-slate-900 truncate" title={compCatName}>
                            {compCatName}
                          </span>
                        </div>

                        {/* Distinct Inventory Number */}
                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] font-mono bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">
                          <span className="text-blue-700 font-sans font-bold text-[10px]">{isAr ? 'رقم الجرد الخاص:' : 'N° Inventaire Propre :'}</span>
                          <span className="font-black text-blue-950 font-mono" dir="ltr">{compInv}</span>
                        </div>

                        {/* Lot Connection Indicator - Always shown */}
                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                          <span className="text-amber-800 font-sans font-bold text-[10px] flex items-center gap-1">
                            <Layers className="h-3 w-3 text-amber-700" />
                            {isAr ? 'صلة العتاد بالحزمة (Lot):' : 'Affiliation au Lot :'}
                          </span>
                          <span className="font-black text-amber-950 font-mono" dir="ltr">
                            Lot {parentLot}
                          </span>
                        </div>

                        {/* Serial Number, or quantity for counted accessories (cables...) */}
                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] font-mono bg-slate-900 text-white px-2.5 py-1 rounded-lg">
                          {!component.serial_number && isSerialLessComponentType(component.component_type) ? (
                            <>
                              <span className="text-slate-400 font-sans font-bold text-[10px]">{isAr ? 'الكمية:' : 'Quantité :'}</span>
                              <span className="font-black font-mono" dir="ltr">× {Number(component.quantity) || 1}</span>
                            </>
                          ) : (
                            <>
                              <span className="text-slate-400 font-sans font-bold text-[10px]">S/N:</span>
                              <span className="font-black font-mono truncate" dir="ltr">{component.serial_number || (isAr ? 'غير متوفر' : 'Non disponible')}</span>
                            </>
                          )}
                        </div>

                        {wasTransferred && (
                          <span className="mt-1.5 block text-[10px] text-purple-700 font-bold bg-purple-50 px-2 py-0.5 rounded border border-purple-200 truncate">
                            {isAr ? `ملاحظة: نُقل سابقاً من الحزمة الأصلية ${component.parent_lot_number}` : `Note : Transféré précédemment du lot d’origine ${component.parent_lot_number}`}
                          </span>
                        )}
                        {component.notes && (
                          <p className="mt-1 text-[10px] text-slate-500 italic truncate" title={component.notes}>{component.notes}</p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openEditComponentModal(component)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors"
                          title={isAr ? 'تعديل أو تبديل بيانات المكوّن' : 'Modifier ou remplacer ce composant'}
                        >
                          <Edit3 className="h-3 w-3 text-slate-600" />
                          <span>{isAr ? 'تعديل / تبديل' : 'Modifier'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openActionModal(component)}
                          className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-lg text-[10px] font-bold border border-teal-200 flex items-center gap-1 transition-colors"
                          title={isAr ? 'اقتطاع للمخزن أو نقل لعتاد آخر أو تحويل لعتاد مستقل' : 'Détacher ou transférer ce composant'}
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          <span>{isAr ? 'اقتطاع / نقل' : 'Détacher / Transférer'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteComponent(component)}
                          className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title={isAr ? 'حذف المكوّن من الحزمة' : 'Supprimer le composant'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* DETACHED / TRANSFERRED COMPONENTS HISTORY */}
          {detachedComponents.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                  <History className="h-4 w-4 text-amber-700" />
                  {isAr ? `سجل المكوّنات المقتطعة والمنقولة سابقاً من هذه الحزمة (${detachedComponents.length})` : `Historique des composants détachés ou transférés (${detachedComponents.length})`}
                </h4>
              </div>
              <div className="divide-y divide-amber-200/60 bg-white rounded-xl border border-amber-200 overflow-hidden text-xs">
                {detachedComponents.map((comp) => (
                  <div key={comp.id} className="p-3 flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-800">{comp.designation}</span>
                        {comp.inventory_number && (
                          <span className="font-mono text-blue-700 text-[10px] bg-blue-50 px-2 py-0.5 rounded border border-blue-200" dir="ltr">
                            {comp.inventory_number}
                          </span>
                        )}
                        <span className="font-mono text-slate-500 text-[11px]" dir="ltr">
                          {comp.serial_number ? `S/N: ${comp.serial_number}` : ''}
                        </span>
                        {/* Status Badges */}
                        {comp.status === 'ConvertedToAsset' ? (
                          comp.standalone_logistic_state === 'InService' ? (
                            <span className="text-[10px] px-2 py-0.5 rounded font-black bg-purple-100 text-purple-900 border border-purple-300">
                              {isAr ? 'عتاد مستقل موزع حالياً بالخدمة (C12)' : 'Équipement autonome en service'}
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded font-black bg-emerald-100 text-emerald-900 border border-emerald-300">
                              {isAr ? 'عتاد مستقل متوفر بالمخزن (جاهز للضم)' : 'En stock magasin (Prêt à réintégrer)'}
                            </span>
                          )
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded font-black bg-amber-100 text-amber-900 border border-amber-300">
                            {isAr ? 'مقتطع كقطعة غيار بالمخزن' : 'Détaché en stock magasin'}
                          </span>
                        )}
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-blue-100 text-blue-800 border border-blue-200">
                          {isAr ? `أصل: Lot ${comp.parent_lot_number || currentEq.inventory_number}` : `Origine : Lot ${comp.parent_lot_number || currentEq.inventory_number}`}
                        </span>
                      </div>
                      {comp.source_notes && (
                        <p className="text-[11px] text-slate-600 mt-0.5">{comp.source_notes}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {comp.status === 'ConvertedToAsset' && comp.standalone_logistic_state === 'InService' ? (
                        <span 
                          className="px-2.5 py-1 bg-slate-100 text-slate-500 rounded-lg text-[11px] font-bold border border-slate-200 flex items-center gap-1"
                          title={isAr ? 'هذا العتاد موزع حالياً. يجب إرجاعه للمخزن بسند استرجاع C12 لإعادة لم شمله بالحزمة' : 'Équipement en service. Retournez-le en magasin par bon C12 avant réintégration.'}
                        >
                          <AlertTriangle className="h-3 w-3 text-amber-500" />
                          <span>{isAr ? 'يُضم بعد استرجاعه للمخزن' : 'Retour magasin requis'}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReintegrate(comp)}
                          disabled={actionSubmitting}
                          className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-[11px] font-black border border-emerald-800 flex items-center gap-1 transition-colors shadow-2xs cursor-pointer"
                          title={isAr ? 'إعادة لم الشمل وضم هذا المكوّن إلى هذه الحزمة الأصلية' : 'Réintégrer ce composant dans ce lot'}
                        >
                          <RefreshCw className={`h-3 w-3 ${actionSubmitting ? 'animate-spin' : ''}`} />
                          <span>{isAr ? 'إعادة لم الشمل للحزمة' : 'Réintégrer au Lot'}</span>
                        </button>
                      )}
                      {comp.status !== 'ConvertedToAsset' && (
                        <button
                          type="button"
                          onClick={() => openActionModal(comp)}
                          className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-lg text-[11px] font-bold border border-teal-200 flex items-center gap-1 transition-colors shadow-2xs"
                          title={isAr ? 'تحويل هذا المكوّن المقتطع إلى عتاد مستقل لتوزيعه بسند C12' : 'Convertir en équipement autonome et distribuer'}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{isAr ? 'تحويل لعتاد مستقل وتوزيعه' : 'Convertir en équipement'}</span>
                        </button>
                      )}
                      {comp.detached_at && (
                        <span className="text-[10px] text-slate-400 font-mono">
                          {formatDate(comp.detached_at)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tabs for Timeline vs Maintenance */}
          <div className="border-b border-slate-200 flex items-center space-x-4 space-x-reverse text-xs font-bold no-print">
            <button
              onClick={() => setActiveTab('movements')}
              className={`pb-2.5 flex items-center space-x-1.5 space-x-reverse border-b-2 transition-colors ${
                activeTab === 'movements' 
                  ? 'border-emerald-600 text-emerald-700' 
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <History className="h-4 w-4" />
              <span>{isAr ? `سجل الحركات المحاسبية (${movements.length})` : `Mouvements comptables (${movements.length})`}</span>
            </button>
            <button
              onClick={() => setActiveTab('maintenance')}
              className={`pb-2.5 flex items-center space-x-1.5 space-x-reverse border-b-2 transition-colors ${
                activeTab === 'maintenance' 
                  ? 'border-emerald-600 text-emerald-700' 
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Wrench className="h-4 w-4" />
              <span>{isAr ? `سجل بطاقات الصيانة والتدخل (${interventions.length})` : `Interventions de maintenance (${interventions.length})`}</span>
            </button>
          </div>

          {/* TAB 1: Movements Timeline */}
          {activeTab === 'movements' && (
            <div className="space-y-3">
              {loading ? (
                <p className="text-center py-4 text-xs text-slate-400">جاري تحميل السجل...</p>
              ) : movements.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 text-center text-xs text-slate-500">
                  الحركة الأولية: تم تسجيل الدخول الخارجي للمؤسسة بسند C11.
                </div>
              ) : (
                <div className="space-y-3 relative before:absolute before:inset-0 before:right-3.5 before:w-0.5 before:bg-slate-200">
                  {movements.map((m, idx) => (
                    <div key={idx} className="relative flex items-start space-x-3 space-x-reverse text-xs">
                      <div className="h-7 w-7 rounded-full bg-emerald-600 text-white flex items-center justify-center flex-shrink-0 z-10 font-mono text-[10px] font-bold">
                        {idx + 1}
                      </div>
                      <div className="flex-1 bg-slate-50 p-3 rounded-xl border border-slate-200">
                        <div className="flex items-center justify-between font-bold">
                          <span className="text-emerald-800 font-mono">{m.document_type} · {formatDocumentNumber(m.document_number)}</span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {formatDate(m.occurred_at)}
                          </span>
                        </div>
                        <p className="text-slate-700 mt-1 font-medium">{m.movement_type}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">الأثر المحاسبي: {m.impacts}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Maintenance Interventions */}
          {activeTab === 'maintenance' && (
            <div className="space-y-3">
              {loading ? (
                <p className="text-center py-4 text-xs text-slate-400">جاري تحميل بطاقات الصيانة...</p>
              ) : interventions.length === 0 ? (
                <div className="p-6 rounded-xl bg-slate-50 text-center text-xs text-slate-500 border border-slate-200">
                  لا توجد تدخلات صيانة مسجلة لهذا الجهاز حتى الآن.
                </div>
              ) : (
                <div className="space-y-3">
                  {interventions.map((it) => (
                    <div key={it.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-slate-800 flex items-center space-x-1.5 space-x-reverse">
                          <Wrench className="h-3.5 w-3.5 text-amber-600" />
                          <span>{it.fault_description}</span>
                        </span>
                        <span className="text-slate-400 font-mono text-[11px]">
                          {formatDate(it.completed_at || it.created_at)}
                        </span>
                      </div>
                      {it.work_performed && (
                        <p className="text-slate-600">
                          <b className="text-slate-700">الأشغال المنجزة:</b> {it.work_performed}
                        </p>
                      )}
                      {it.parts_replaced && (
                        <p className="text-slate-600">
                          <b className="text-slate-700">القطع المستبدلة:</b> {it.parts_replaced}
                        </p>
                      )}
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                        <span>الفني: {it.technician_name || 'ورشة الصيانة'}</span>
                        <span className="text-emerald-700 font-bold">الحالة: {it.result_status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* COMPONENT ACTION MODAL (DETACH / TRANSFER / CONVERT) */}
      {actionComponent && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-slate-300 overflow-hidden">
            <div className="bg-teal-900 text-white px-5 py-3.5 flex items-center justify-between">
              <h4 className="font-black text-sm flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4" />
                {isAr ? `اقتطاع أو نقل المكوّن: ${actionComponent.designation}` : `Détacher ou Transférer le Composant : ${actionComponent.designation}`}
              </h4>
              <button
                type="button"
                onClick={() => setActionComponent(null)}
                className="p-1 rounded-lg text-teal-200 hover:text-white hover:bg-teal-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleComponentActionSubmit} className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">{isAr ? 'المكوّن:' : 'Composant :'}</span>
                  <span className="font-black text-slate-900">{actionComponent.designation}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">{isAr ? 'الرقم التسلسلي:' : 'N° Série :'}</span>
                  <span className="font-mono font-bold text-slate-800" dir="ltr">{actionComponent.serial_number || (isAr ? 'بدون' : 'Aucun')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">{isAr ? 'الحزمة الحالية:' : 'Lot Actuel :'}</span>
                  <span className="font-mono font-bold text-blue-800" dir="ltr">{currentEq.inventory_number}</span>
                </div>
              </div>

              <div>
                <label className="block font-black text-slate-800 mb-1.5">{isAr ? 'اختر نوع العملية:' : 'Type d’opération :'}</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setActionType('convert')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all ${actionType === 'convert' ? 'bg-teal-50 border-teal-600 text-teal-900 ring-2 ring-teal-200' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                  >
                    <div className="font-black">{isAr ? 'تحويل لعتاد مستقل' : 'Équipement Autonome'}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{isAr ? 'برقم جرد خاص لتوزيعه لوحده' : 'N° inv propre pour distribution'}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionType('transfer')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all ${actionType === 'transfer' ? 'bg-blue-50 border-blue-600 text-blue-900 ring-2 ring-blue-200' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                  >
                    <div className="font-black">{isAr ? 'نقل إلى عتاد آخر' : 'Transférer vers un PC'}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{isAr ? 'ضمه لحاسوب أو حزمة أخرى' : 'Associer à un autre lot'}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionType('detach')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all ${actionType === 'detach' ? 'bg-amber-50 border-amber-600 text-amber-900 ring-2 ring-amber-200' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                  >
                    <div className="font-black">{isAr ? 'فصل وإبقاء بالمخزن' : 'Détacher en Stock'}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{isAr ? 'قطعة غيار أو رصيد متبقٍ' : 'Pièce de rechange en magasin'}</div>
                  </button>
                </div>
              </div>

              {actionType === 'convert' && (
                <div className="space-y-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isAr ? 'صنف العتاد المستقل الجديد:' : 'Catégorie du nouvel équipement :'}
                    </label>
                    <select
                      value={actionCategoryId}
                      onChange={(e) => setActionCategoryId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                    >
                      <option value="">{isAr ? '— اختر الصنف —' : '— Choisir la catégorie —'}</option>
                      <CategorySelectGroup categories={categories} language={language} isConsumable={false} />
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isAr ? 'رقم جرد العتاد الجديد المستقل:' : 'N° Inventaire du nouvel équipement :'} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={customInvNumber}
                      onChange={(e) => setCustomInvNumber(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border-2 border-teal-300 font-mono text-xs font-bold text-slate-900 outline-none focus:border-teal-600"
                      placeholder="2026/042-ECR..."
                      dir="ltr"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      {isAr
                        ? 'سيصبح هذا المكوّن (مثل الشاشة) جهازاً مستقلاً مسجلاً في المخزن، يمكن إدراجه في سند C12 بمفرده أو مع أي عتاد آخر.'
                        : 'Ce composant (ex. écran) deviendra un équipement autonome en stock, distribuable via C12 seul ou avec d’autres matériels.'}
                    </p>
                  </div>
                </div>
              )}

              {actionType === 'transfer' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'اختر العتاد المستهدف لضم هذا المكوّن إليه:' : 'Sélectionner l’équipement cible pour intégrer ce composant :'} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={targetEqId}
                    onChange={(e) => setTargetEqId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  >
                    <option value="">{isAr ? '— اختر العتاد المستهدف —' : '— Sélectionner l’équipement cible —'}</option>
                    {otherEquipment.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.inventory_number} — {eq.designation} ({eq.custodian_unit_name || 'المخزن'})
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {isAr
                      ? 'سينتقل المكوّن إلى الحزمة المستهدفة مع الاحتفاظ بكامل سجل التتبع ورقم الحزمة الأصلية.'
                      : 'Le composant sera transféré vers le lot cible tout en préservant l’historique complet et l’affiliation d’origine.'}
                  </p>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isAr ? 'سبب أو ملاحظة العملية:' : 'Motif ou observation de l’opération :'}
                </label>
                <input
                  type="text"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder={isAr ? 'مثال: اقتطاع الشاشة لتوزيعها لمكتب آخر أو استبدال شاشة تالفة...' : 'Ex : Détachement de l’écran pour distribution individuelle ou remplacement...'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              {actionFeedback.text && (
                <div className={`p-3 rounded-xl text-xs font-bold ${actionFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
                  {actionFeedback.text}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setActionComponent(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={actionSubmitting}
                  className="px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-sm"
                >
                  {actionSubmitting ? (isAr ? 'جاري التنفيذ...' : 'En cours...') : (isAr ? 'تأكيد العملية والتتبع' : 'Confirmer l’opération')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT / SWAP COMPONENT MODAL */}
      {editingComponent && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-slate-300 overflow-hidden">
            <div className="bg-[#0f2744] text-white px-5 py-3.5 flex items-center justify-between">
              <h4 className="font-black text-sm flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-emerald-400" />
                {isAr
                  ? `تعديل / تبديل مكوّن: ${editingComponent.designation}`
                  : `Modifier / Remplacer composant : ${getComponentTypeLabel(editingComponent.component_type, 'fr') || editingComponent.designation}`}
              </h4>
              <button
                type="button"
                onClick={() => setEditingComponent(null)}
                className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleEditComponentSubmit} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isAr ? 'تسمية المكوّن:' : 'Désignation du composant :'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editCompForm.designation}
                  onChange={(e) => setEditCompForm({ ...editCompForm, designation: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  placeholder={isAr ? 'مثال: الشاشة، الوحدة المركزية...' : 'Ex : Écran, Unité centrale...'}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isAr ? 'الصنف الخاص بالمكوّن (Catégorie):' : 'Catégorie du composant :'}
                </label>
                <select
                  value={editCompForm.category_id}
                  onChange={(e) => setEditCompForm({ ...editCompForm, category_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                >
                  <option value="">{isAr ? '— اختر الصنف —' : '— Choisir la catégorie —'}</option>
                  <CategorySelectGroup categories={categories} language={language} isConsumable={false} />
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'الماركة (Brand):' : 'Marque :'}
                  </label>
                  <input
                    type="text"
                    value={editCompForm.brand}
                    onChange={(e) => setEditCompForm({ ...editCompForm, brand: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    placeholder="Fujitsu, HP..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'النموذج (Model):' : 'Modèle :'}
                  </label>
                  <input
                    type="text"
                    value={editCompForm.model}
                    onChange={(e) => setEditCompForm({ ...editCompForm, model: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    placeholder="B24W-7..."
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isAr ? 'الرقم التسلسلي للمكوّن (S/N):' : 'N° de série (S/N) :'}
                </label>
                <input
                  type="text"
                  value={editCompForm.serial_number}
                  onChange={(e) => setEditCompForm({ ...editCompForm, serial_number: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs font-bold text-slate-900 bg-slate-50"
                  placeholder={isAr ? 'الرقم التسلسلي...' : 'N° de série...'}
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isAr ? 'رقم الجرد الخاص بهذا المكوّن:' : 'N° inventaire propre au composant :'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editCompForm.inventory_number}
                  onChange={(e) => setEditCompForm({ ...editCompForm, inventory_number: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border-2 border-blue-300 font-mono text-xs font-black text-blue-950 bg-blue-50/60"
                  placeholder="مثال: INV-2026-0015/02"
                  dir="ltr"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  {isAr ? 'رقم الجرد الفرعي والمميز لهذا العنصر داخل الحزمة' : 'Numéro d’inventaire distinct attribué à cet élément dans le lot'}
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isAr ? 'ملاحظات أو سبب التبديل:' : 'Observations / Motif du remplacement :'}
                </label>
                <input
                  type="text"
                  value={editCompForm.notes}
                  onChange={(e) => setEditCompForm({ ...editCompForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  placeholder={isAr ? 'مثال: استبدال شاشة قديمة بأخرى جديدة...' : 'Ex : Remplacement d’un écran défectueux...'}
                />
              </div>

              {editCompFeedback.text && (
                <div className={`p-2.5 rounded-xl text-xs font-bold ${editCompFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
                  {editCompFeedback.text}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingComponent(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={editCompSubmitting}
                  className="px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-sm"
                >
                  {editCompSubmitting ? (isAr ? 'جاري الحفظ...' : 'En cours...') : (isAr ? 'حفظ التعديلات' : 'Enregistrer les modifications')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD COMPONENT MODAL */}
      {showAddComponentModal && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl w-full max-w-xl shadow-2xl border border-slate-300 overflow-hidden flex flex-col max-h-[92vh]">
            <div className="bg-teal-800 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
              <h4 className="font-black text-sm flex items-center gap-2">
                <Plus className="h-4 w-4" />
                {isAr ? 'إضافة مكوّن جديد إلى الحزمة' : 'Ajouter un nouveau composant au lot'}
              </h4>
              <button
                type="button"
                onClick={() => setShowAddComponentModal(false)}
                className="p-1 rounded-lg text-teal-200 hover:text-white hover:bg-teal-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4 text-xs">
              {/* Quick warehouse stock search section */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <Search className="h-3.5 w-3.5 text-teal-700" />
                    <span>{isAr ? 'البحث عن مكوّن أو عتاد متوفر بالمخزن:' : 'Rechercher un composant ou équipement en stock magasin :'}</span>
                  </label>
                  {stockLoading && (
                    <span className="text-[10px] text-slate-500 flex items-center gap-1">
                      <RefreshCw className="h-3 w-3 animate-spin text-teal-600" />
                      <span>{isAr ? 'جاري التحميل...' : 'Chargement...'}</span>
                    </span>
                  )}
                </div>

                <div className="relative">
                  <Search className="absolute start-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={stockSearchQuery}
                    onChange={(e) => {
                      setStockSearchQuery(e.target.value);
                      setIsStockSearchOpen(true);
                    }}
                    onFocus={() => setIsStockSearchOpen(true)}
                    placeholder={isAr ? 'ابحث بالرقم التسلسلي (S/N) أو العلامة (Marque) أو الاسم من المخزن...' : 'Recherche par S/N, marque ou nom depuis le magasin...'}
                    className="w-full ps-9 pe-8 py-2 rounded-xl border border-slate-300 text-xs font-bold focus:ring-2 focus:ring-teal-500 bg-white placeholder-slate-400"
                  />
                  {stockSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setStockSearchQuery('');
                        setIsStockSearchOpen(false);
                      }}
                      className="absolute end-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Stock search results dropdown / panel */}
                {isStockSearchOpen && stockSearchQuery.trim().length > 0 && (
                  <div className="max-h-48 overflow-y-auto space-y-1 bg-white border border-slate-200 rounded-xl p-1.5 shadow-lg mt-1">
                    {filteredStockItems.length === 0 ? (
                      <div className="p-3 text-center text-slate-400 text-xs font-bold">
                        {isAr ? 'لا توجد عناصر مطابقة بالمخزن' : 'Aucun élément correspondant en stock magasin'}
                      </div>
                    ) : (
                      filteredStockItems.map((item) => (
                        <button
                          key={`${item.source_type}-${item.id}`}
                          type="button"
                          onClick={() => handleSelectStockItem(item)}
                          className="w-full text-start p-2 rounded-lg hover:bg-teal-50 hover:border-teal-200 border border-transparent transition-colors flex items-center justify-between gap-2 group cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-black text-slate-900 text-xs truncate group-hover:text-teal-900 flex items-center gap-1.5 flex-wrap">
                              <span>{item.designation}</span>
                              {item.source_type === 'detached_component' ? (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-900 border border-amber-200">
                                  {isAr ? 'قطع غيار / مكوّن بالمخزن' : 'Composant en stock'}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-sky-100 text-sky-900 border border-sky-200">
                                  {isAr ? 'عتاد مستقل بالمخزن' : 'Équipement en magasin'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                              {item.brand && <span>{isAr ? 'العلامة:' : 'Marque :'} <strong className="text-slate-800">{item.brand}</strong></span>}
                              {item.model && <span>{isAr ? 'النموذج:' : 'Modèle :'} {item.model}</span>}
                              {item.serial_number && (
                                <span className="font-mono text-emerald-800 bg-emerald-50 px-1 py-0.2 rounded font-bold border border-emerald-200" dir="ltr">
                                  S/N: {item.serial_number}
                                </span>
                              )}
                              {item.inventory_number && (
                                <span className="font-mono text-slate-600 bg-slate-100 px-1 py-0.2 rounded" dir="ltr">
                                  N°: {item.inventory_number}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className="px-2.5 py-1 text-[10px] font-black bg-teal-700 hover:bg-teal-800 text-white rounded-lg shrink-0 shadow-xs">
                            {isAr ? 'اختيار' : 'Choisir'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}

                {/* Selected stock source banner */}
                {selectedStockSource && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="text-emerald-950 flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <div className="truncate">
                        <span className="font-bold">
                          {isAr ? 'تم جلب المكوّن من المخزن:' : 'Élément sélectionné depuis le magasin :'}
                        </span>{' '}
                        <strong className="underline text-emerald-900">{selectedStockSource.designation}</strong>
                        {selectedStockSource.serial_number && (
                          <span className="ms-1.5 font-mono text-[11px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold" dir="ltr">
                            S/N: {selectedStockSource.serial_number}
                          </span>
                        )}
                        {selectedStockSource.brand && (
                          <span className="ms-1 font-bold text-slate-600">
                            ({selectedStockSource.brand})
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearStockSource}
                      className="text-slate-400 hover:text-rose-600 text-[11px] font-black px-2 py-1 rounded hover:bg-rose-50 transition-colors shrink-0"
                    >
                      {isAr ? 'مسح الاختيار' : 'Effacer'}
                    </button>
                  </div>
                )}
              </div>

              <form onSubmit={handleAddCompSubmit} className="space-y-3.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'نوع المكوّن:' : 'Type de composant :'}
                  </label>
                  <select
                    value={addCompForm.component_type}
                    onChange={(e) => {
                      const opt = EQUIPMENT_COMPONENT_TYPES.find(t => t.value === e.target.value);
                      const defaultDesig = isAr ? opt?.label_ar : opt?.label_fr;
                      const autoCat = getDefaultCategoryForComponentType(e.target.value, categories);
                      setAddCompForm({
                        ...addCompForm,
                        component_type: e.target.value,
                        category_id: autoCat?.id || addCompForm.category_id,
                        designation: addCompForm.designation || defaultDesig || opt?.label || '',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    {EQUIPMENT_COMPONENT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{getComponentTypeLabel(t.value, language)}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'صنف المكوّن (Catégorie):' : 'Catégorie du composant :'}
                  </label>
                  <select
                    value={addCompForm.category_id}
                    onChange={(e) => setAddCompForm({ ...addCompForm, category_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    <option value="">{isAr ? '— اختر الصنف —' : '— Choisir la catégorie —'}</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {getCategoryDisplayName(c, language)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'تسمية المكوّن:' : 'Désignation du composant :'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={addCompForm.designation}
                    onChange={(e) => setAddCompForm({ ...addCompForm, designation: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                    placeholder={isAr ? 'مثال: الشاشة، كابل إضافي، ذاكرة RAM...' : 'Ex : Écran, Câble supplémentaire, RAM...'}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isAr ? 'الماركة (Brand):' : 'Marque :'}
                    </label>
                    <input
                      type="text"
                      value={addCompForm.brand}
                      onChange={(e) => setAddCompForm({ ...addCompForm, brand: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      placeholder="HP, Kingston, Dell..."
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isAr ? 'النموذج (Model):' : 'Modèle :'}
                    </label>
                    <input
                      type="text"
                      value={addCompForm.model}
                      onChange={(e) => setAddCompForm({ ...addCompForm, model: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      placeholder="16GB DDR4..."
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'الرقم التسلسلي (S/N):' : 'N° de série (S/N) :'}
                  </label>
                  <input
                    type="text"
                    value={addCompForm.serial_number}
                    onChange={(e) => setAddCompForm({ ...addCompForm, serial_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs font-bold"
                    placeholder={isAr ? 'الرقم التسلسلي إن وجد...' : 'N° de série si disponible...'}
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'رقم الجرد الخاص بالمكوّن:' : 'N° d’inventaire propre au composant :'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={addCompForm.inventory_number}
                    onChange={(e) => setAddCompForm({ ...addCompForm, inventory_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border-2 border-teal-300 font-mono text-xs font-black text-teal-950 bg-teal-50/50"
                    placeholder="مثال: INV-2026-0015/06"
                    dir="ltr"
                  />
                </div>

                {addCompFeedback.text && (
                  <div className={`p-2.5 rounded-xl text-xs font-bold ${addCompFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
                    {addCompFeedback.text}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowAddComponentModal(false)}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                  >
                    {isAr ? 'إلغاء' : 'Annuler'}
                  </button>
                  <button
                    type="submit"
                    disabled={addCompSubmitting}
                    className="px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-sm"
                  >
                    {addCompSubmitting ? (isAr ? 'جاري الإضافة...' : 'En cours...') : (isAr ? 'إضافة المكوّن' : 'Ajouter le composant')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
