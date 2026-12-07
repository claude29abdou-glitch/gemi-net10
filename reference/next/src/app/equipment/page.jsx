'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { 
  Monitor, 
  Search, 
  PlusCircle, 
  ArrowRightLeft, 
  Wrench, 
  RotateCcw, 
  FileSpreadsheet, 
  Printer, 
  Filter, 
  Edit, 
  CheckCircle, 
  AlertCircle,
  AlertTriangle,
  Building2,
  MapPin,
  Tag,
  Hash,
  Eye,
  Upload,
  FileCheck,
  QrCode,
  Package,
  Trash2,
  X,
  Plus,
  Sparkles,
  Copy,
  CopyPlus,
  LayoutGrid,
  List,
  MoreHorizontal,
  ChevronDown,
  Cpu,
  Layers,
  Edit3,
  MinusCircle,
  ArrowLeftRight,
  Check,
} from 'lucide-react';
import { downloadExcel } from '@/lib/excel-client';
import { technicalStateLabel, logisticStateLabel, EDITABLE_TECHNICAL_STATES } from '@/lib/equipment-states';
import StateBadge, { StateOptions } from '@/components/StateBadge';
import EquipmentDetailModal from '@/components/EquipmentDetailModal';
import ExcelImportModal from '@/components/ExcelImportModal';
import BatchLabelsModal from '@/components/BatchLabelsModal';
import FicheU1Modal from '@/components/FicheU1Modal';
import C11BatchModal from '@/components/C11BatchModal';
import SortableTableHeader from '@/components/SortableTableHeader';
import MetadataFields from '@/components/MetadataFields';
import EquipmentComponentsEditor from '@/components/EquipmentComponentsEditor';
import CategorySelectGroup from '@/components/CategorySelectGroup';
import { usePermissions } from '@/lib/use-permissions';
import { useLanguage } from '@/components/LanguageProvider';
import {
  composeEquipmentDesignation,
  suggestNextInventoryNumber,
  EQUIPMENT_METADATA_TEMPLATES,
  metadataFieldsForCategory,
  parseJsonObject,
  getCategoryDisplayName,
  getWarehouseDisplayName,
} from '@/lib/metadata-fields';
import { componentsSerialSummary, parseEquipmentComponents, getLotStatusInfo } from '@/lib/equipment-components';

export default function EquipmentPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500 font-bold">...</div>}>
      <EquipmentContent />
    </Suspense>
  );
}

function EquipmentContent() {
  const { canManageEquipment, canRepair } = usePermissions();
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const searchParams = useSearchParams();
  const initialAction = searchParams.get('action');

  const [items, setItems] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [catalogItems, setCatalogItems] = useState([]);
  const [labelItems, setLabelItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const [locations, setLocations] = useState([]);
  const [organization, setOrganization] = useState({});
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('table');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDirection, setSortDirection] = useState('desc');
  const [listPage, setListPage] = useState(1);
  const visibleItems = items;
  const requestId = React.useRef(0);

  // Search & Filter state
  const urlState = searchParams.get('logisticState') || searchParams.get('state') || '';
  const urlReform = searchParams.get('reformCandidates') === '1' || searchParams.get('reform') === '1';
  const urlCategory = searchParams.get('categoryId') || searchParams.get('category') || '';
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(urlCategory);
  const [selectedState, setSelectedState] = useState(urlState);
  const [selectedTechState, setSelectedTechState] = useState(searchParams.get('technicalState') || '');
  const [selectedUnit, setSelectedUnit] = useState('');
  const [selectedLocationFilter, setSelectedLocationFilter] = useState('');
  const [reformOnly, setReformOnly] = useState(urlReform);

  useEffect(() => {
    const sState = searchParams.get('logisticState') || searchParams.get('state') || '';
    const sReform = searchParams.get('reformCandidates') === '1' || searchParams.get('reform') === '1';
    const sCat = searchParams.get('categoryId') || searchParams.get('category') || '';
    setSelectedState(sState);
    setSelectedTechState(searchParams.get('technicalState') || '');
    setReformOnly(sReform);
    setSelectedCategory(sCat);
  }, [searchParams]);

  // Modals state
  const [showC11Modal, setShowC11Modal] = useState(initialAction === 'new_c11');
  const [showC12Modal, setShowC12Modal] = useState(initialAction === 'transfer_c12');
  const [showC7Modal, setShowC7Modal] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showBatchLabelsModal, setShowBatchLabelsModal] = useState(false);
  const [showFicheU1Modal, setShowFicheU1Modal] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [detailEquipment, setDetailEquipment] = useState(null);

  const [consumablesList, setConsumablesList] = useState([]);
  const [personnelList, setPersonnelList] = useState([]);
  const [c12SelectedEqIds, setC12SelectedEqIds] = useState([]);
  const [c12CompSelections, setC12CompSelections] = useState({});
  const [c12CompCustomizations, setC12CompCustomizations] = useState({});
  const [c12EditingComponent, setC12EditingComponent] = useState(null);
  const [c12Consumables, setC12Consumables] = useState([]); // [{ id, code, designation, quantity, max }]
  const [c12EqSearch, setC12EqSearch] = useState('');
  const [c12ConsSearch, setC12ConsSearch] = useState('');
  const [isEqSearchOpen, setIsEqSearchOpen] = useState(false);
  const [isConsSearchOpen, setIsConsSearchOpen] = useState(false);
  const eqSearchInputRef = React.useRef(null);
  const consSearchInputRef = React.useRef(null);

  const [selectedEquipment, setSelectedEquipment] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const showToast = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback({ type: '', message: '' }), 4000);
  };
  const [submitting, setSubmitting] = useState(false);

  // Forms
  const [c11Form, setC11Form] = useState({
    inventory_number: '',
    designation: '',
    category_id: '',
    brand: '',
    model: '',
    serial_number: '',
    accounting_unit_id: '',
    custodian_unit_id: '',
    location_id: '',
    document_number: '',
    movement_order_number: '',
    movement_order_date: '',
    equipment_plan_year: '',
    document_date: new Date().toISOString().slice(0, 10),
    exit_voucher_number: '',
    exit_voucher_date: '',
    is_out_of_plan: false,
    metadata: {},
    components: [],
    notes: '',
  });

  const [isDesignationManual, setIsDesignationManual] = useState(false);

  const handleC11CategoryChange = (catId) => {
    const cat = categories.find((c) => c.id === catId);
    setC11Form((prev) => {
      const next = { ...prev, category_id: catId, metadata: {} };
      if (!isDesignationManual) {
        next.designation = composeEquipmentDesignation(cat, prev.brand, prev.model);
      }
      return next;
    });
  };

  const handleC11BrandChange = (brandVal) => {
    setC11Form((prev) => {
      const next = { ...prev, brand: brandVal };
      if (!isDesignationManual) {
        const cat = categories.find((c) => c.id === prev.category_id);
        next.designation = composeEquipmentDesignation(cat, brandVal, prev.model);
      }
      return next;
    });
  };

  const handleC11ModelChange = (modelVal) => {
    setC11Form((prev) => {
      const next = { ...prev, model: modelVal };
      if (!isDesignationManual) {
        const cat = categories.find((c) => c.id === prev.category_id);
        next.designation = composeEquipmentDesignation(cat, prev.brand, modelVal);
      }
      return next;
    });
  };

  const handleC11DesignationChange = (desVal) => {
    setIsDesignationManual(true);
    setC11Form((prev) => ({ ...prev, designation: desVal }));
  };

  const handleC11Recompose = () => {
    const cat = categories.find((c) => c.id === c11Form.category_id);
    const auto = composeEquipmentDesignation(cat, c11Form.brand, c11Form.model);
    setC11Form((prev) => ({ ...prev, designation: auto }));
    setIsDesignationManual(false);
  };

  const [clonedSource, setClonedSource] = useState(null);
  const [cloneSameLot, setCloneSameLot] = useState(true);

  const handleCloneEquipment = async (sourceEq, keepLot = true) => {
    if (!sourceEq) return;
    const parsedMeta = parseJsonObject(sourceEq.metadata_json);
    let currentCatalog;
    try {
      currentCatalog = catalogItems.length ? catalogItems : await loadCatalog();
    } catch (error) {
      showToast('error', error.message);
      return;
    }
    const existingInvs = currentCatalog.map((it) => it.inventory_number);
    const nextInv = suggestNextInventoryNumber(sourceEq.inventory_number, existingInvs);

    setC11Form({
      inventory_number: nextInv,
      designation: sourceEq.designation || '',
      category_id: sourceEq.category_id || categories[0]?.id || '',
      brand: sourceEq.brand || '',
      model: sourceEq.model || '',
      serial_number: '',
      accounting_unit_id: sourceEq.accounting_unit_id || units[0]?.id || '',
      custodian_unit_id: sourceEq.custodian_unit_id || units[0]?.id || '',
      location_id: sourceEq.location_id || '',
      document_number: keepLot ? (sourceEq.c11_number || '') : '',
      movement_order_number: keepLot ? (sourceEq.c11_movement_order_number || '') : '',
      movement_order_date: keepLot ? (sourceEq.c11_movement_order_date || '') : '',
      equipment_plan_year: keepLot ? (sourceEq.c11_equipment_plan_year || '') : '',
      document_date: keepLot && sourceEq.c11_date ? sourceEq.c11_date.slice(0, 10) : new Date().toISOString().slice(0, 10),
      exit_voucher_number: keepLot ? (sourceEq.c11_exit_voucher_number || '') : '',
      exit_voucher_date: keepLot ? (sourceEq.c11_exit_voucher_date || '') : '',
      is_out_of_plan: keepLot ? Boolean(sourceEq.c11_is_out_of_plan) : false,
      metadata: parsedMeta,
      components: parseEquipmentComponents(sourceEq.components_json).map((component) => ({
        ...component,
        id: crypto.randomUUID(),
        serial_number: '',
      })),
      notes: sourceEq.notes || '',
    });

    setIsDesignationManual(true);
    setClonedSource(sourceEq);
    setCloneSameLot(keepLot);
    setShowC11Modal(true);
  };

  const [c12Form, setC12Form] = useState({
    accounting_unit_id: '',
    target_custodian_unit_id: '',
    target_location_id: '',
    personnel_id: '',
    document_number: '',
    notes: '',
  });

  const [c7Form, setC7Form] = useState({
    repair_location_id: '',
    is_external: false,
    document_number: '',
    reason: '',
  });

  const [returnForm, setReturnForm] = useState({
    resulting_technical_state: 'Repaired',
    target_location_id: '',
  });

  const [editForm, setEditForm] = useState({
    designation: '',
    brand: '',
    model: '',
    serial_number: '',
    technical_state: '',
    metadata: {},
    components: [],
    notes: '',
  });
  const accountingUnits = units.filter((unit) => Number(unit.is_accounting_entity) === 1);
  const defaultAccountingUnitId = accountingUnits.find((unit) => unit.parent_id)?.id || accountingUnits[0]?.id || '';

  const equipmentQuery = () => {
    const queryParams = new URLSearchParams();
    if (search) queryParams.set('search', search);
    if (selectedCategory) queryParams.set('categoryId', selectedCategory);
    if (selectedState) queryParams.set('logisticState', selectedState);
    if (selectedTechState) queryParams.set('technicalState', selectedTechState);
    if (selectedUnit) queryParams.set('unitId', selectedUnit);
    if (selectedLocationFilter) queryParams.set('location', selectedLocationFilter);
    if (reformOnly) queryParams.set('reformCandidates', '1');
    queryParams.set('sortBy', sortBy);
    queryParams.set('sortDirection', sortDirection);
    return queryParams;
  };

  const toggleSort = (column) => {
    if (sortBy === column) {
      setSortDirection((current) => current === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortDirection('asc');
    }
    setListPage(1);
  };

  const loadCatalog = async () => {
    const response = await fetch('/api/equipment');
    if (!response.ok) throw new Error('تعذر تحميل العتاد الكامل');
    const data = await response.json();
    setCatalogItems(data.items || []);
    return data.items || [];
  };

  const loadData = async () => {
    const currentRequest = ++requestId.current;
    try {
      setLoading(true);
      const queryParams = equipmentQuery();
      queryParams.set('page', String(listPage));
      queryParams.set('pageSize', '24');

      const eqRes = await fetch(`/api/equipment?${queryParams.toString()}`);
      const eqData = await eqRes.json();
      if (eqRes.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!eqRes.ok) throw new Error(eqData?.error || 'تعذر تحميل بيانات العتاد');
      if (currentRequest !== requestId.current) return;
      if (eqData?.items) {
        setItems(eqData.items);
        setTotalItems(eqData.total ?? eqData.items.length);
      }
    } catch (error) {
      if (currentRequest === requestId.current) setFeedback({ type: 'error', message: error.message || 'تعذر تحميل بيانات العتاد' });
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  };

  const loadReferences = async () => {
    try {
      const [setRes, consRes, adminRes] = await Promise.all([
        fetch('/api/settings'),
        fetch('/api/consumables'),
        fetch('/api/administration'),
      ]);
      const setData = await setRes.json();
      const consData = await consRes.json();
      const adminData = await adminRes.json();
      if (setData?.categories) setCategories(setData.categories);
      if (setData?.units) setUnits(setData.units);
      if (setData?.locations) setLocations(setData.locations);
      if (setData?.organization) setOrganization(setData.organization);
      if (consData?.items) setConsumablesList(consData.items);
      if (adminData?.personnel) setPersonnelList(adminData.personnel);

      // Pre-fill default form IDs if empty
      if (setData?.categories?.length > 0 && !c11Form.category_id) {
        setC11Form(prev => ({
          ...prev,
          category_id: setData.categories[0].id,
          accounting_unit_id: setData.units[0]?.id || '',
          custodian_unit_id: setData.units[0]?.id || '',
          location_id: '',
        }));
      }
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || 'تعذر تحميل بيانات النماذج' });
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadData, 220);
    return () => clearTimeout(timer);
  }, [search, selectedCategory, selectedState, selectedTechState, selectedUnit, selectedLocationFilter, reformOnly, sortBy, sortDirection, listPage]);

  useEffect(() => {
    setListPage(1);
    setSelectedIds([]);
  }, [search, selectedCategory, selectedState, selectedTechState, selectedUnit, selectedLocationFilter, reformOnly, sortBy, sortDirection]);

  useEffect(() => {
    if (showC11Modal || showC12Modal || showC7Modal) loadCatalog().catch((error) => showToast('error', error.message));
  }, [showC11Modal, showC12Modal, showC7Modal]);

  useEffect(() => {
    loadReferences();
  }, []);

  // Submit C11
  const handleC11Submit = async (payload) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/equipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowC11Modal(false);
      setIsDesignationManual(false);
      setClonedSource(null);
      setC11Form({
        inventory_number: '',
        designation: '',
        category_id: categories[0]?.id || '',
        brand: '',
        model: '',
        serial_number: '',
        accounting_unit_id: units[0]?.id || '',
        custodian_unit_id: units[0]?.id || '',
        location_id: '',
        document_number: '',
        movement_order_number: '',
        movement_order_date: '',
        equipment_plan_year: '',
        document_date: new Date().toISOString().slice(0, 10),
        exit_voucher_number: '',
        exit_voucher_date: '',
        is_out_of_plan: false,
        metadata: {},
        components: [],
        notes: '',
      });
      loadData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredAvailableEquipment = React.useMemo(() => {
    const available = catalogItems.filter((it) => it.logistic_state === 'InStock' && !c12SelectedEqIds.includes(it.id));
    const term = c12EqSearch.trim().toLowerCase();
    if (!term) return available.slice(0, 10);
    return available.filter((it) => {
      const designation = (it.designation || '').toLowerCase();
      const category = (it.category_name || it.category_code || '').toLowerCase();
      const serial = (it.serial_number || '').toLowerCase();
      const inv = (it.inventory_number || '').toLowerCase();
      const brand = (it.brand || '').toLowerCase();
      const model = (it.model || '').toLowerCase();
      const components = componentsSerialSummary(it.components_json).toLowerCase();
      return (
        designation.includes(term) ||
        category.includes(term) ||
        serial.includes(term) ||
        inv.includes(term) ||
        brand.includes(term) ||
        model.includes(term) ||
        components.includes(term)
      );
    }).slice(0, 30);
  }, [catalogItems, c12SelectedEqIds, c12EqSearch]);

  const filteredAvailableConsumables = React.useMemo(() => {
    const available = consumablesList.filter((c) => c.stock_quantity > 0 && !c12Consumables.some((x) => x.id === c.id));
    const term = c12ConsSearch.trim().toLowerCase();
    if (!term) return available.slice(0, 8);
    return available.filter((c) => {
      const designation = (c.designation || '').toLowerCase();
      const code = (c.code || '').toLowerCase();
      const category = (c.category_name || c.category_code || '').toLowerCase();
      return (
        designation.includes(term) ||
        code.includes(term) ||
        category.includes(term)
      );
    }).slice(0, 20);
  }, [consumablesList, c12Consumables, c12ConsSearch]);

  const addEquipmentToC12 = (eqId) => {
    if (!eqId) return;
    if (!c12SelectedEqIds.includes(eqId)) {
      setC12SelectedEqIds((prev) => [...prev, eqId]);
      const targetEq = catalogItems.find((i) => i.id === eqId) || items.find((i) => i.id === eqId);
      const comps = parseEquipmentComponents(targetEq?.components_json);
      if (comps.length > 0) {
        setC12CompSelections((prev) => ({ ...prev, [eqId]: comps.map((c) => c.id) }));
      }
    }
    setC12EqSearch('');
    setIsEqSearchOpen(false);
    setTimeout(() => {
      eqSearchInputRef.current?.focus();
    }, 50);
  };

  const removeEquipmentFromC12 = (eqId) => {
    setC12SelectedEqIds((prev) => prev.filter((id) => id !== eqId));
    const targetEq = catalogItems.find((i) => i.id === eqId) || items.find((i) => i.id === eqId);
    const comps = parseEquipmentComponents(targetEq?.components_json);
    setC12CompCustomizations((prev) => {
      const next = { ...prev };
      comps.forEach((c) => { delete next[c.id]; });
      return next;
    });
    setC12CompSelections((prev) => {
      const next = { ...prev };
      delete next[eqId];
      return next;
    });
  };

  const saveC12ComponentCustomization = (compId, newVals) => {
    setC12CompCustomizations((prev) => ({
      ...prev,
      [compId]: newVals,
    }));
    setC12EditingComponent(null);
  };

  const resetC12ComponentCustomization = (compId) => {
    setC12CompCustomizations((prev) => {
      const next = { ...prev };
      delete next[compId];
      return next;
    });
    setC12EditingComponent(null);
  };

  const toggleC12Component = (eqId, compId) => {
    setC12CompSelections((prev) => {
      const targetEq = catalogItems.find((i) => i.id === eqId) || items.find((i) => i.id === eqId);
      const comps = parseEquipmentComponents(targetEq?.components_json);
      const current = prev[eqId] ?? comps.map((c) => c.id);
      const next = current.includes(compId)
        ? current.filter((id) => id !== compId)
        : [...current, compId];
      return { ...prev, [eqId]: next };
    });
  };

  const selectAllC12Components = (eqId) => {
    const targetEq = catalogItems.find((i) => i.id === eqId) || items.find((i) => i.id === eqId);
    const comps = parseEquipmentComponents(targetEq?.components_json);
    setC12CompSelections((prev) => ({ ...prev, [eqId]: comps.map((c) => c.id) }));
  };

  const clearAllC12Components = (eqId) => {
    setC12CompSelections((prev) => ({ ...prev, [eqId]: [] }));
  };

  const addConsumableToC12 = (targetCons, qty = 1) => {
    if (!targetCons) return;
    const existing = c12Consumables.find((x) => x.id === targetCons.id);
    const validQty = Math.min(Math.max(1, qty), targetCons.stock_quantity);
    if (existing) {
      setC12Consumables((prev) =>
        prev.map((c) => (c.id === targetCons.id ? { ...c, quantity: Math.min(c.quantity + validQty, c.max) } : c))
      );
    } else {
      setC12Consumables((prev) => [
        ...prev,
        {
          id: targetCons.id,
          code: targetCons.code,
          designation: targetCons.designation,
          quantity: validQty,
          max: targetCons.stock_quantity,
          unit: targetCons.unit_of_measure,
        },
      ]);
    }
    setC12ConsSearch('');
    setIsConsSearchOpen(false);
    setTimeout(() => {
      consSearchInputRef.current?.focus();
    }, 50);
  };

  const openC12Modal = (singleEq = null) => {
    let eqIds = [];
    if (singleEq) {
      eqIds = [singleEq.id];
      setC12Form(prev => ({
        ...prev,
        accounting_unit_id: singleEq.accounting_unit_id || defaultAccountingUnitId,
        target_custodian_unit_id: singleEq.custodian_unit_id || units[0]?.id || '',
        target_location_id: singleEq.location_id || locations[0]?.id || '',
      }));
    } else if (selectedIds.length > 0) {
      eqIds = [...selectedIds];
      setC12Form(prev => ({
        ...prev,
        accounting_unit_id: defaultAccountingUnitId,
        target_custodian_unit_id: units[0]?.id || '',
        target_location_id: locations[0]?.id || '',
      }));
    } else {
      setC12Form(prev => ({
        ...prev,
        accounting_unit_id: defaultAccountingUnitId,
        target_custodian_unit_id: units[0]?.id || '',
        target_location_id: locations[0]?.id || '',
      }));
    }
    const initialSelections = {};
    eqIds.forEach((id) => {
      const targetEq = (singleEq && singleEq.id === id) ? singleEq : (catalogItems.find((i) => i.id === id) || items.find((i) => i.id === id));
      const comps = parseEquipmentComponents(targetEq?.components_json);
      if (comps.length > 0) {
        initialSelections[id] = comps.map((c) => c.id);
      }
    });
    setC12CompSelections(initialSelections);
    setC12CompCustomizations({});
    setC12EditingComponent(null);
    setC12SelectedEqIds(eqIds);
    setC12Consumables([]);
    setC12EqSearch('');
    setC12ConsSearch('');
    setIsEqSearchOpen(false);
    setIsConsSearchOpen(false);
    setShowC12Modal(true);
    setTimeout(() => {
      eqSearchInputRef.current?.focus();
    }, 100);
  };

  // Submit C12 (flexible multi-equipment and consumables)
  const handleC12Submit = async (e) => {
    e.preventDefault();
    if (c12SelectedEqIds.length === 0 && c12Consumables.length === 0) {
      showToast('error', 'يرجى تحديد عتاد أو مستهلكات للتوزيع');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'internal_transfer_multi',
          equipment_ids: c12SelectedEqIds,
          equipment_components_selection: c12CompSelections,
          equipment_components_customizations: c12CompCustomizations,
          consumables: c12Consumables.map((c) => ({ id: c.id, quantity: Number(c.quantity) })),
          ...c12Form,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowC12Modal(false);
      setSelectedIds([]);
      loadData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Submit C7
  const handleC7Submit = async (e) => {
    e.preventDefault();
    if (!selectedEquipment) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_repair',
          id: selectedEquipment.id,
          ...c7Form,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowC7Modal(false);
      loadData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Return from Repair
  const handleReturnSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEquipment) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'return_repair',
          id: selectedEquipment.id,
          ...returnForm,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowReturnModal(false);
      loadData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Edit Info
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEquipment) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/equipment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_info',
          id: selectedEquipment.id,
          expected_updated_at: selectedEquipment.updated_at,
          ...editForm,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowEditModal(false);
      loadData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Export to Excel
  const getLocationDisplay = (eq) => {
    if (eq.logistic_state === 'InService' || eq.logistic_state === 'Deployed') return isAr ? 'موزع' : 'Déployé';
    if (!isAr) {
      if (eq.storage_location_name_fr) return eq.storage_location_name_fr;
      if (eq.warehouse_name_fr) return eq.warehouse_name_fr;
      if (eq.location_name_fr) return eq.location_name_fr;
      return getWarehouseDisplayName(eq.storage_location_name || eq.location_name || eq.warehouse_name, 'fr');
    }
    return eq.storage_location_name_ar || eq.warehouse_name_ar || eq.location_name_ar || eq.storage_location_name || eq.location_name || 'المخزن الرئيسي';
  };

  const getLocationBadge = (location) => {
    if (location === 'موزع' || location === 'Déployé') {
      return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-200">{location}</span>;
    }
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">{location || '—'}</span>;
  };

  const exportToExcel = async () => {
    let exportedItems;
    try {
      const response = await fetch(`/api/equipment?${equipmentQuery().toString()}`);
      if (!response.ok) throw new Error(isAr ? 'تعذر جلب الجرد الكامل' : 'Impossible de récupérer l’inventaire complet');
      exportedItems = (await response.json()).items || [];
    } catch (error) {
      showToast('error', error.message);
      return;
    }
    const rows = exportedItems.map((eq, i) => {
      const catName = isAr
        ? eq.category_name
        : ({
            'PC-DESK': 'Ordinateurs de Bureau (Desktops)',
            'PC-PORT': 'Ordinateurs Portables (Laptops)',
            'SERVERS': 'Serveurs et Stockage',
            'PRINTERS': 'Imprimantes et Scanners',
            'NETWORK': 'Équipements Réseau',
            'UPS': 'Onduleurs et Alimentation',
            'DISPLAYS': 'Écrans et Affichage',
          }[eq.category_code] || eq.category_name);

      if (isAr) {
        return {
          'رقم': i + 1,
          'رقم الجرد': eq.inventory_number,
          'التسمية': eq.designation,
          'الصنف': catName,
          'العلامة': eq.brand || '—',
          'النموذج': eq.model || '—',
          'الرقم التسلسلي': eq.serial_number || '—',
          'المكوّنات المتتبعة': componentsSerialSummary(eq.components_json) || '—',
          'الحالة التقنية': technicalStateLabel(eq.technical_state, 'ar'),
          'الوضعية اللوجستية': logisticStateLabel(eq.logistic_state, 'ar'),
          'الوحدة الحائزة': eq.custodian_unit_name,
          'مكان التواجد': getLocationDisplay(eq),
        };
      }
      return {
        'N°': i + 1,
        'N° Inventaire': eq.inventory_number,
        'Désignation': eq.designation,
        'Catégorie': catName,
        'Marque': eq.brand || '—',
        'Modèle': eq.model || '—',
        'N° Série (S/N)': eq.serial_number || '—',
        'Composants du lot': componentsSerialSummary(eq.components_json) || '—',
        'État technique': technicalStateLabel(eq.technical_state, 'fr'),
        'Situation logistique': logisticStateLabel(eq.logistic_state, 'fr'),
        'Structure détentrice': eq.custodian_unit_name_fr || eq.custodian_unit_name,
        'Emplacement': getLocationDisplay(eq),
      };
    });

    try {
      await downloadExcel(rows, reformOnly ? (isAr ? 'قائمة الخروج من الخدمة' : 'Reforme_Materiel') : (isAr ? 'سجل الجرد C1' : 'Registre_Inventaire_C1'),
        `${reformOnly ? 'LOGECI-Reforme' : 'LOGECI-Inventaire'}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      showToast('error', isAr ? 'تعذر تصدير ملف Excel' : 'Échec de l’export Excel');
    }
  };

  const openBatchLabels = async () => {
    try {
      const query = selectedIds.length > 0 ? '' : equipmentQuery().toString();
      const response = await fetch(`/api/equipment${query ? `?${query}` : ''}`);
      if (!response.ok) throw new Error(isAr ? 'تعذر تحميل العتاد للطباعة' : 'Échec du chargement du matériel pour étiquetage');
      const all = (await response.json()).items || [];
      setLabelItems(selectedIds.length > 0 ? all.filter((item) => selectedIds.includes(item.id)) : all);
      setShowBatchLabelsModal(true);
    } catch (error) {
      showToast('error', error.message);
    }
  };

  // State badges: wording and colours come from lib/equipment-states.js only.
  const getLogisticBadge = (state) => <StateBadge kind="logistic" state={state} />;
  const getTechnicalBadge = (state) => <StateBadge kind="technical" state={state} />;

  const c11MetadataFields = metadataFieldsForCategory(
    categories.find((category) => category.id === c11Form.category_id),
    EQUIPMENT_METADATA_TEMPLATES,
  );
  const editMetadataFields = metadataFieldsForCategory(
    categories.find((category) => category.id === selectedEquipment?.category_id),
    EQUIPMENT_METADATA_TEMPLATES,
  );

  return (
    <div className="equipment-page space-y-6">
      {/* Top Banner & Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <div>
          <div className="flex items-center space-x-3 space-x-reverse">
            <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <Monitor className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-800">{isAr ? 'جرد العتاد والتجهيزات الإعلامية' : 'Inventaire du Matériel Informatique'}</h1>
              <p className="text-sm text-slate-500 font-medium">
                {isAr ? 'سجل الأصول والعتاد غير المستهلك المعتمد وفق بطاقات C1 و U1' : 'Registre des actifs et du matériel non consommable selon les fiches C1 et U1'}
              </p>
            </div>
          </div>
        </div>

        <div className="inventory-header-actions flex flex-wrap items-center gap-2">
          {canManageEquipment && <button
            onClick={() => setShowC11Modal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-700/20 transition-all active:scale-[0.98]"
          >
            <PlusCircle className="h-4 w-4" />
            <span>{isAr ? 'تسجيل دخول عتاد (C11)' : 'Nouveau Matériel (C11)'}</span>
          </button>}

          {canManageEquipment && <button
            onClick={() => openC12Modal()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-700/20 transition-all active:scale-[0.98]"
          >
            <ArrowRightLeft className="h-4 w-4" />
            <span>{isAr ? 'توزيع عتاد ومستهلكات (C12)' : 'Distribution (C12)'} {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}</span>
          </button>}

          <details className="inventory-more-menu no-print" onClickCapture={(event) => {
            if (event.target.closest('button')) event.currentTarget.open = false;
          }}>
            <summary>
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>{isAr ? 'أدوات إضافية' : 'Outils supplémentaires'}</span>
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </summary>
            <div className="inventory-more-panel">
          <button
            onClick={openBatchLabels}
            className="flex items-center space-x-2 space-x-reverse px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow-sm transition-all"
            title={isAr ? 'طباعة ملصقات الباركود والـ QR code' : 'Imprimer les codes-barres et QR codes'}
          >
            <QrCode className="h-4 w-4 text-emerald-400" />
            <span>{isAr ? 'طباعة الملصقات' : 'Imprimer étiquettes'} {selectedIds.length > 0 ? `(${selectedIds.length})` : (isAr ? '(الكل)' : '(Tous)')}</span>
          </button>

          <button
            onClick={() => setShowFicheU1Modal(true)}
            className="flex items-center space-x-2 space-x-reverse px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-colors"
            title={isAr ? 'استخراج نموذج بطاقة الحيازة U1 المعتمدة' : 'Générer la fiche de détention U1 officielle'}
          >
            <FileCheck className="h-4 w-4 text-emerald-600" />
            <span>{isAr ? 'بطاقة الحيازة U1' : 'Fiche de détention U1'}</span>
          </button>

          {canManageEquipment && <button
            onClick={() => setShowImportModal(true)}
            className="flex items-center space-x-2 space-x-reverse px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
            title={isAr ? 'استيراد جماعي للعتاد من ملف Word أو Excel' : 'Importer du matériel depuis un fichier Word ou Excel'}
          >
            <Upload className="h-4 w-4 text-emerald-600" />
            <span>{isAr ? 'استيراد (Word / Excel)' : 'Importer (Word / Excel)'}</span>
          </button>}

          <button
            onClick={exportToExcel}
            className="flex items-center space-x-2 space-x-reverse px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>{isAr ? 'تصدير Excel' : 'Exporter Excel'}</span>
          </button>

          <button
            onClick={() => window.print()}
            className="flex items-center space-x-2 space-x-reverse px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors no-print"
          >
            <Printer className="h-4 w-4 text-slate-600" />
            <span>{isAr ? 'طباعة الصفحة' : 'Imprimer la page'}</span>
          </button>
            </div>
          </details>
        </div>
      </div>

      {/* Feedback Toast */}
      {feedback.message && (
        <div className={`p-4 rounded-xl flex items-center space-x-3 space-x-reverse text-sm font-bold shadow-md ${
          feedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {feedback.type === 'success' ? <CheckCircle className="h-5 w-5 text-emerald-600" /> : <AlertCircle className="h-5 w-5 text-rose-600" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="inventory-filters bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap gap-3 items-stretch">
        {/* Search input */}
        <div className="relative basis-full">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isAr ? "البحث برقم الجرد أو الرقم التسلسلي للجهاز أو أحد مكوّناته..." : "Rechercher par N° inventaire, N° de série ou composant..."}
            className="w-full pr-10 pl-4 py-2 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-xs font-medium outline-none"
          />
        </div>

        {/* Category filter */}
        <select
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className="min-w-[190px] flex-[1_1_190px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
        >
          <option value="">{isAr ? 'جميع الأصناف' : 'Toutes les catégories'}</option>
          <CategorySelectGroup categories={categories} language={language} isConsumable={false} />
        </select>

        {/* Logistic State filter */}
        <select
          value={selectedState}
          onChange={(e) => setSelectedState(e.target.value)}
          className="min-w-[190px] flex-[1_1_190px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
        >
          <option value="">{isAr ? 'جميع الوضعيات' : 'Toutes les situations'}</option>
          <StateOptions kind="logistic" states={['InService', 'InStock', 'InInternalRepair', 'InExternalRepair']} />
        </select>

        {/* Technical State filter (e.g. « مقترح للصرف ») */}
        <select
          value={selectedTechState}
          onChange={(e) => setSelectedTechState(e.target.value)}
          aria-label={isAr ? 'الحالة التقنية' : 'État technique'}
          className="min-w-[190px] flex-[1_1_190px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
        >
          <option value="">{isAr ? 'جميع الحالات التقنية' : 'Tous les états techniques'}</option>
          <StateOptions states={[...EDITABLE_TECHNICAL_STATES, 'Reformed']} />
        </select>

        {/* Unit filter */}
        <select
          value={selectedUnit}
          onChange={(e) => setSelectedUnit(e.target.value)}
          className="min-w-[190px] flex-[1_1_190px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
        >
          <option value="">{isAr ? 'جميع المصالح والوحدات' : 'Toutes les structures'}</option>
          {units.map(u => (
            <option key={u.id} value={u.id}>{isAr ? u.name : (u.name_fr || u.name)}</option>
          ))}
        </select>

        {/* Location filter */}
        <select
          value={selectedLocationFilter}
          onChange={(e) => setSelectedLocationFilter(e.target.value)}
          className="min-w-[190px] flex-[1_1_190px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
        >
          <option value="">{isAr ? 'جميع الأماكن' : 'Tous les emplacements'}</option>
          <option value="موزع">{isAr ? 'موزع' : 'Déployé'}</option>
          {locations.map((location) => (
            <option key={location.id} value={`loc:${location.id}`}>
              {getWarehouseDisplayName(location, language)}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => {
            setReformOnly((current) => !current);
            setSelectedState('');
          }}
          className={`flex min-h-10 flex-none items-center justify-center gap-2 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
            reformOnly
              ? 'bg-rose-600 text-white shadow-sm'
              : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
          }`}
          title={isAr ? 'حصر العتاد الموجود بالمخزن وغير القابل للاستعمال' : 'Filtrer le matériel en stock hors service ou irréparable'}
        >
          <AlertCircle className="h-4 w-4" />
          <span>{reformOnly ? (isAr ? 'العودة إلى الجرد الكامل' : 'Retour à l’inventaire complet') : (isAr ? 'عرض خارج الخدمة' : 'Afficher hors service')}</span>
        </button>
      </div>

      {reformOnly && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl px-5 py-4 flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
          <div>
            <h2 className="font-black text-rose-900">{isAr ? 'قائمة العتاد غير القابل للإصلاح أو خارج الخدمة' : 'Matériel hors service ou non réparable'}</h2>
            <p className="text-xs text-rose-700 mt-1">
              {isAr ? 'عتاد موجود في المخزن وحالته التقنية عاطل أو غير قابل للإصلاح.' : 'Matériel en magasin avec statut technique défectueux ou irréparable.'}
            </p>
          </div>
          <span className="text-xs font-black text-rose-800 bg-white border border-rose-200 rounded-full px-3 py-1.5">
            {totalItems} {isAr ? 'عتاد' : 'matériels'}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900">{isAr ? 'العتاد المسجل' : 'Matériel Enregistré'}</h2>
          <p className="text-xs text-slate-500">
            {isAr
              ? `نتيجة البحث: ${totalItems} جهاز ${selectedIds.length > 0 ? `· المحدد: ${selectedIds.length}` : ''}`
              : `Résultat : ${totalItems} équipement(s) ${selectedIds.length > 0 ? `· Sélectionné : ${selectedIds.length}` : ''}`}
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm no-print" role="group" aria-label="طريقة عرض العتاد">
          <button type="button" onClick={() => setViewMode('cards')} aria-pressed={viewMode === 'cards'} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold ${viewMode === 'cards' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            <LayoutGrid className="h-4 w-4" /> {isAr ? 'بطاقات' : 'Cartes'}
          </button>
          <button type="button" onClick={() => setViewMode('table')} aria-pressed={viewMode === 'table'} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold ${viewMode === 'table' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            <List className="h-4 w-4" /> {isAr ? 'جدول' : 'Tableau'}
          </button>
        </div>
      </div>

      {viewMode === 'cards' && (
        loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            {isAr ? 'جاري تحميل سجل الأجهزة...' : 'Chargement du registre...'}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
            {isAr ? 'لا يوجد عتاد يطابق معايير البحث' : 'Aucun équipement ne correspond aux critères de recherche'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {visibleItems.map((eq) => (
              <article key={eq.id} className={`equipment-card rounded-2xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${selectedIds.includes(eq.id) ? 'border-teal-400 ring-2 ring-teal-100' : 'border-slate-200'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700"><Monitor className="h-5 w-5" /></span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-slate-900" title={eq.designation}>{eq.designation}</div>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-bold text-teal-700">{eq.inventory_number}</span>
                        {eq.parent_lot_number && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-blue-100 text-blue-800 border border-blue-200" title={isAr ? `مقتطع من الحزمة: ${eq.parent_lot_number}` : `Extrait du lot : ${eq.parent_lot_number}`}>
                            {isAr ? `أصل: Lot ${eq.parent_lot_number}` : `Origine : Lot ${eq.parent_lot_number}`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <input type="checkbox" checked={selectedIds.includes(eq.id)} onChange={(event) => setSelectedIds((previous) => event.target.checked ? [...previous, eq.id] : previous.filter((id) => id !== eq.id))} aria-label={`تحديد ${eq.designation} ${eq.inventory_number}`} className="mt-1 h-4 w-4 accent-teal-700 no-print" />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {getLogisticBadge(eq.logistic_state)}
                  {getTechnicalBadge(eq.technical_state)}
                  {(() => {
                    const lotInfo = getLotStatusInfo(eq, language);
                    if (lotInfo.isIncomplete) {
                      return (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-black text-amber-950 border border-amber-300 shadow-2xs"
                          title={lotInfo.tooltipText}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                          <span>{isAr ? `Lot منقوص (${lotInfo.activeCount}/${lotInfo.totalCount})` : `Lot incomplet (${lotInfo.activeCount}/${lotInfo.totalCount})`}</span>
                        </span>
                      );
                    }
                    if (lotInfo.isLot) {
                      return (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-black text-teal-900 border border-teal-300">
                          <Cpu className="h-3.5 w-3.5 text-teal-700" />
                          <span>{isAr ? `Lot مركب (${lotInfo.activeCount})` : `Lot composite (${lotInfo.activeCount})`}</span>
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-slate-100 pt-4 text-xs">
                  <div className="min-w-0"><dt className="text-slate-400">{isAr ? 'الصنف' : 'Catégorie'}</dt><dd className="mt-1 truncate font-semibold text-slate-700">{isAr ? (eq.category_name_ar || eq.category_name || '—') : (eq.category_name_fr || getCategoryDisplayName(eq.category_code || eq.category_name, 'fr') || '—')}</dd></div>
                  <div className="min-w-0"><dt className="text-slate-400">{isAr ? 'العلامة والنموذج' : 'Marque / Modèle'}</dt><dd className="mt-1 truncate font-semibold text-slate-700">{[eq.brand, eq.model].filter(Boolean).join(' ') || '—'}</dd></div>
                  <div className="min-w-0"><dt className="text-slate-400">{isAr ? 'الوحدة الحائزة' : 'Structure'}</dt><dd className="mt-1 truncate font-semibold text-slate-700">{isAr ? (eq.custodian_unit_name || '—') : (eq.custodian_unit_name_fr || eq.custodian_unit_name || '—')}</dd></div>
                  <div className="min-w-0"><dt className="text-slate-400">{isAr ? 'مكان التواجد' : 'Emplacement'}</dt><dd className="mt-1 truncate font-semibold text-slate-700">{getLocationDisplay(eq)}</dd></div>
                </dl>
                <div className="mt-4 flex gap-2 border-t border-slate-100 pt-4 no-print">
                  <button type="button" onClick={() => setDetailEquipment(eq)} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800"><Eye className="h-4 w-4" /> {isAr ? 'عرض البطاقة' : 'Voir fiche C1'}</button>
                  {canManageEquipment && eq.accounting_state !== 'Decommissioned' && <button type="button" onClick={() => openC12Modal(eq)} className="flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200"><ArrowRightLeft className="h-4 w-4" /> {isAr ? 'توزيع' : 'Distribuer'}</button>}
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {/* Detailed table keeps the full set of row actions. */}
      <div className={`bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden ${viewMode === 'cards' ? 'hidden' : ''}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 uppercase tracking-wider">
              <tr>
                <th className="py-3.5 px-3 text-center w-8 no-print">
                  <input
                    type="checkbox"
                    checked={items.length > 0 && items.every((item) => selectedIds.includes(item.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds((previous) => [...new Set([...previous, ...items.map((item) => item.id)])]);
                      } else {
                        setSelectedIds((previous) => previous.filter((id) => !items.some((item) => item.id === id)));
                      }
                    }}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                    title={isAr ? 'تحديد كل الأجهزة' : 'Sélectionner tous les équipements'}
                  />
                </th>
                <SortableTableHeader column="inventory_number" label={isAr ? 'رقم الجرد' : 'N° Inventaire'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="designation" label={isAr ? 'التسمية' : 'Désignation'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="category" label={isAr ? 'الصنف' : 'Catégorie'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="brand_model" label={isAr ? 'العلامة والنموذج' : 'Marque / Modèle'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="serial_number" label={isAr ? 'الرقم التسلسلي' : 'N° Série'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="logistic_state" label={isAr ? 'الوضعية اللوجستية' : 'Situation logistique'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} align="center" className="py-3.5 px-4 text-center" />
                <SortableTableHeader column="technical_state" label={isAr ? 'الحالة التقنية' : 'État technique'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} align="center" className="py-3.5 px-4 text-center" />
                <SortableTableHeader column="custodian_unit" label={isAr ? 'الوحدة الحائزة' : 'Structure / Détenteur'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="location" label={isAr ? 'مكان التواجد' : 'Emplacement'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <th className="table-sticky-actions py-3.5 px-4 text-center no-print">{isAr ? 'إجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="11" className="py-12 text-center text-slate-400 font-bold">
                    {isAr ? 'جاري تحميل سجل الأجهزة...' : 'Chargement du registre...'}
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan="11" className="py-12 text-center text-slate-400 font-semibold">
                    {isAr ? 'لا يوجد عتاد يطابق معايير البحث' : 'Aucun équipement ne correspond aux critères de recherche'}
                  </td>
                </tr>
              ) : (
                visibleItems.map((eq) => (
                  <tr key={eq.id} className={`hover:bg-slate-50/80 transition-colors ${selectedIds.includes(eq.id) ? 'bg-emerald-50/40' : ''}`}>
                    <td className="py-3 px-3 text-center no-print">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(eq.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(prev => [...prev, eq.id]);
                          } else {
                            setSelectedIds(prev => prev.filter(i => i !== eq.id));
                          }
                        }}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-emerald-800">
                      <div>{eq.inventory_number}</div>
                      {eq.parent_lot_number && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-blue-100 text-blue-800 border border-blue-200 block w-fit mt-0.5" title={isAr ? `مقتطع من الحزمة: ${eq.parent_lot_number}` : `Extrait du lot : ${eq.parent_lot_number}`}>
                          {isAr ? `أصل: Lot ${eq.parent_lot_number}` : `Origine : Lot ${eq.parent_lot_number}`}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      <div>{eq.designation}</div>
                      {eq.parent_lot_number && (
                        <span className="text-[10px] text-blue-700 font-normal block mt-0.5">
                          {isAr ? `(مقتطع من الحزمة: ${eq.parent_lot_number})` : `(Extrait du lot : ${eq.parent_lot_number})`}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{isAr ? (eq.category_name_ar || eq.category_name) : (eq.category_name_fr || getCategoryDisplayName(eq.category_code || eq.category_name, 'fr'))}</td>
                    <td className="py-3 px-4 text-slate-600 font-mono text-[11px]">
                      {eq.brand || eq.model ? `${eq.brand || ''} ${eq.model || ''}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-[11px]">
                      <span className="font-mono font-bold text-slate-700">{eq.serial_number || '—'}</span>
                      {(() => {
                        const lotInfo = getLotStatusInfo(eq, language);
                        if (lotInfo.isIncomplete) {
                          return (
                            <div className="mt-1 flex flex-col gap-0.5">
                              <span
                                className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-black text-amber-950 border border-amber-300 text-[10px] w-fit shadow-2xs"
                                title={lotInfo.tooltipText}
                              >
                                <AlertTriangle className="h-3 w-3 text-amber-700 shrink-0" />
                                {isAr ? `Lot منقوص (${lotInfo.activeCount}/${lotInfo.totalCount})` : `Lot incomplet (${lotInfo.activeCount}/${lotInfo.totalCount})`}
                              </span>
                              {lotInfo.detachedSummary && (
                                <span className="text-[9.5px] text-amber-900 font-bold bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200 w-fit" title={isAr ? `المكوّنات المقتطعة: ${lotInfo.detachedSummary}` : `Composants détachés : ${lotInfo.detachedSummary}`}>
                                  {isAr ? `مقتطع: ${lotInfo.detachedSummary}` : `Détaché : ${lotInfo.detachedSummary}`}
                                </span>
                              )}
                            </div>
                          );
                        }
                        if (lotInfo.isLot) {
                          return (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 font-black text-teal-900 border border-teal-300 text-[10px]">
                              <Cpu className="h-3 w-3" />
                              {isAr ? `حزمة مركبة (${lotInfo.activeCount} مكوّنات)` : `Lot composite (${lotInfo.activeCount} composants)`}
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </td>
                    <td className="py-3 px-4 text-center">{getLogisticBadge(eq.logistic_state)}</td>
                    <td className="py-3 px-4 text-center">{getTechnicalBadge(eq.technical_state)}</td>
                    <td className="py-3 px-4 text-slate-700 font-medium">{isAr ? (eq.custodian_unit_name || '—') : (eq.custodian_unit_name_fr || eq.custodian_unit_name || '—')}</td>
                    <td className="py-3 px-4 text-center">{getLocationBadge(getLocationDisplay(eq))}</td>
                    <td className="table-sticky-actions py-3 px-4 text-center no-print">
                      <div className="flex items-center justify-center space-x-1 space-x-reverse">
                        {/* View Details / Barcode */}
                        <button
                          onClick={() => setDetailEquipment(eq)}
                          className="p-1.5 text-slate-600 hover:text-emerald-700 hover:bg-slate-100 rounded-lg"
                          title={isAr ? "عرض بطاقة التعريف وسجل الحركات" : "Voir fiche C1 et historique"}
                        >
                          <Eye className="h-4 w-4" />
                        </button>

                        {/* Transfer (C12) */}
                        {canManageEquipment && eq.accounting_state !== 'Decommissioned' && (
                          <button
                            onClick={() => openC12Modal(eq)}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                            title={isAr ? "تحويل وتوزيع داخلي (C12)" : "Distribution interne (C12)"}
                          >
                            <ArrowRightLeft className="h-4 w-4" />
                          </button>
                        )}

                        {/* Maintenance workflow: bon de dépôt → interne → C7 externe → enlèvement / réforme */}
                        {canRepair && eq.accounting_state !== 'Decommissioned' && eq.technical_state !== 'NotRepairable' && (
                          eq.logistic_state !== 'InInternalRepair' && eq.logistic_state !== 'InExternalRepair' ? (
                            <a
                              href={`/maintenance?equipmentId=${encodeURIComponent(eq.id)}`}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg"
                              title={isAr ? "إيداع في الصيانة (وصل الإيداع)" : "Déposer en maintenance (bon de dépôt)"}
                            >
                              <Wrench className="h-4 w-4" />
                            </a>
                          ) : (
                            <a
                              href="/maintenance"
                              className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                              title={isAr ? "متابعة ملف الصيانة" : "Suivre le dossier de maintenance"}
                            >
                              <RotateCcw className="h-4 w-4" />
                            </a>
                          )
                        )}

                        {/* Clone / Duplicate */}
                        {canManageEquipment && <button
                          onClick={() => handleCloneEquipment(eq, true)}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title={isAr ? "إدخال عتاد مثيل (نسخ المواصفات لنفس الصنف/الدفعة)" : "Dupliquer comme matériel similaire"}
                        >
                          <Copy className="h-4 w-4" />
                        </button>}

                        {/* Edit details */}
                        {canManageEquipment && <button
                          onClick={() => {
                            setSelectedEquipment(eq);
                            setEditForm({
                              designation: eq.designation,
                              brand: eq.brand || '',
                              model: eq.model || '',
                              serial_number: eq.serial_number || '',
                              technical_state: eq.technical_state,
                              metadata: parseJsonObject(eq.metadata_json),
                              components: parseEquipmentComponents(eq.components_json),
                              notes: eq.notes || '',
                            });
                            setShowEditModal(true);
                          }}
                          className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
                          title={isAr ? "تعديل التفاصيل" : "Modifier les détails"}
                        >
                          <Edit className="h-4 w-4" />
                        </button>}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex justify-between items-center">
          <span>{isAr ? 'عدد الأجهزة المعروضة:' : 'Nombre d’équipements affichés :'} <b>{totalItems}</b></span>
          <span>{isAr ? 'يمكن استيراد العتاد دون OM وC11 ثم إضافته إلى السندات لاحقًا من صفحة الاقتناءات' : 'Le matériel peut être importé sans O.M ni C11, puis rattaché ultérieurement depuis les acquisitions'}</span>
        </div>
      </div>

      {totalItems > 24 && (
        <nav className="no-print flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm font-bold text-slate-700" aria-label="صفحات العتاد">
          <button type="button" disabled={listPage <= 1 || loading} onClick={() => setListPage((current) => current - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-teal-800 disabled:opacity-40">{isAr ? 'السابق' : 'Précédent'}</button>
          <span>{listPage} / {Math.ceil(totalItems / 24)}</span>
          <button type="button" disabled={listPage >= Math.ceil(totalItems / 24) || loading} onClick={() => setListPage((current) => current + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-teal-800 disabled:opacity-40">{isAr ? 'التالي' : 'Suivant'}</button>
        </nav>
      )}

      {/* MODAL: BATCH C11 ENTRY */}
      {showC11Modal && (
        <C11BatchModal
          categories={categories}
          units={units}
          locations={locations}
          catalogItems={catalogItems}
          initialForm={c11Form}
          clonedSource={clonedSource}
          organization={organization}
          submitting={submitting}
          onClose={() => {
            setShowC11Modal(false);
            setClonedSource(null);
          }}
          onSubmit={handleC11Submit}
        />
      )}

      {/* Legacy single-item form retained temporarily for reference, but never rendered. */}
      {false && showC11Modal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-[88vw] max-w-[1400px] p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center space-x-2 space-x-reverse mb-4 pb-2 border-b border-slate-200">
              <PlusCircle className="h-6 w-6 text-emerald-600" />
              <div>
                <h3 className="text-base font-black text-slate-800">سند خروج من المصلحة الممونة / إدخال إلى المخزن (C11)</h3>
                <p className="text-xs text-slate-500">المصلحة الممونة (جهة خارجية) ← المصلحة المستلمة (مؤسستنا) | يقيّد في بطاقة المحاسبة المادية C1</p>
              </div>
            </div>

            {/* CLONED SOURCE BANNER */}
            {clonedSource && (
              <div className="mb-4 p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-sm">
                <div className="flex items-start gap-2.5">
                  <CopyPlus className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
                  <div>
                    <div className="font-bold text-blue-900 flex flex-wrap items-center gap-2">
                      <span>تم استنساخ وتوحيد المواصفات من العتاد:</span>
                      <span className="font-mono bg-blue-100 text-blue-800 px-2 py-0.5 rounded font-bold border border-blue-300">
                        {clonedSource.inventory_number}
                      </span>
                      <span className="text-blue-800 font-bold">
                        ({clonedSource.brand} {clonedSource.model})
                      </span>
                    </div>
                    <p className="text-blue-700 text-[11px] mt-0.5">
                      تم ملء الصنف والمواصفات الفنية تلقائياً لتوحيد القاعدة. يرجى إدخال الرقم التسلسلي الجديد (S/N) للعتاد المستلم.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setC11Form(prev => ({
                        ...prev,
                        document_number: '',
                        movement_order_number: '',
                        movement_order_date: '',
                        equipment_plan_year: '',
                        exit_voucher_number: '',
                        exit_voucher_date: '',
                        is_out_of_plan: false,
                      }));
                      setCloneSameLot(false);
                    }}
                    className="px-2.5 py-1 text-[11px] font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg shadow-sm transition-colors"
                    title="إفراغ أرقام السند وأمر التحرك وسند الخروج إذا كان هذا العتاد يتبع دفعة أو حصة جديدة"
                  >
                    تفريغ بيانات السند (دفعة جديدة)
                  </button>
                  <button
                    type="button"
                    onClick={() => setClonedSource(null)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                    title="إغلاق التنبيه"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* TEMPLATE PICKER */}
            <div className="mb-4 p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <CopyPlus className="w-3.5 h-3.5 text-blue-600" />
                  <span>استيراد وتوحيد المواصفات من عتاد مسجل مسبقاً (قالب مواصفات):</span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cloneSameLot}
                    onChange={(e) => setCloneSameLot(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span>نسخ بيانات نفس السند والدفعة (C11 / O.M / سند الخروج)</span>
                </label>
              </div>
              <select
                onChange={(e) => {
                  const selected = catalogItems.find(it => it.id === e.target.value);
                  if (selected) {
                    handleCloneEquipment(selected, cloneSameLot);
                    e.target.value = '';
                  }
                }}
                defaultValue=""
                className="w-full px-3 py-1.5 bg-white rounded-lg border border-slate-300 text-xs font-medium text-slate-700 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="">-- اختر عتاداً سابقاً لاستعمال كافة مواصفاته وتفاصيله الفنية مباشرة --</option>
                {catalogItems.map(it => (
                  <option key={it.id} value={it.id}>
                    {it.inventory_number} | {it.brand} {it.model} — {it.designation}
                  </option>
                ))}
              </select>
            </div>

            <form onSubmit={handleC11Submit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    رقم الجرد <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={c11Form.inventory_number}
                    onChange={(e) => setC11Form({ ...c11Form, inventory_number: e.target.value })}
                    placeholder="INV-2026-001"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    رقم السند C11
                  </label>
                  <input
                    type="text"
                    value={c11Form.document_number}
                    onChange={(e) => setC11Form({ ...c11Form, document_number: e.target.value })}
                    placeholder="110001 (أو تلقائي)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>

                <label className="sm:col-span-2 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                  <input
                    type="checkbox"
                    checked={c11Form.is_out_of_plan}
                    onChange={(e) => setC11Form({
                      ...c11Form,
                      is_out_of_plan: e.target.checked,
                      movement_order_number: e.target.checked ? '' : c11Form.movement_order_number,
                      movement_order_date: e.target.checked ? '' : c11Form.movement_order_date,
                    })}
                  />
                  <span>إدخال عتاد خارج المخطط وبدون أمر بالتحرك</span>
                </label>

                {!c11Form.is_out_of_plan && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">رقم أمر التحرك O.M</label>
                      <input value={c11Form.movement_order_number} onChange={(e) => setC11Form({ ...c11Form, movement_order_number: e.target.value })} placeholder="134/2026" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ أمر التحرك</label>
                      <input type="date" value={c11Form.movement_order_date} onChange={(e) => setC11Form({ ...c11Form, movement_order_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">سنة مخطط التجهيز</label>
                  <input value={c11Form.equipment_plan_year} onChange={(e) => setC11Form({ ...c11Form, equipment_plan_year: e.target.value })} placeholder="2026" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ C11 / الاستلام</label>
                  <input type="date" value={c11Form.document_date} onChange={(e) => setC11Form({ ...c11Form, document_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم سند الخروج</label>
                  <input value={c11Form.exit_voucher_number} onChange={(e) => setC11Form({ ...c11Form, exit_voucher_number: e.target.value })} placeholder="134/2026" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ سند الخروج</label>
                  <input type="date" value={c11Form.exit_voucher_date} onChange={(e) => setC11Form({ ...c11Form, exit_voucher_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    صنف العتاد <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={c11Form.category_id}
                    onChange={(e) => handleC11CategoryChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium"
                  >
                    <CategorySelectGroup categories={categories} language={language} isConsumable={false} />
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الرقم التسلسلي (S/N)</label>
                  <input
                    type="text"
                    value={c11Form.serial_number}
                    onChange={(e) => setC11Form({ ...c11Form, serial_number: e.target.value })}
                    placeholder="CZC9876543"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">العلامة التجارية (Marque)</label>
                  <input
                    type="text"
                    value={c11Form.brand}
                    onChange={(e) => handleC11BrandChange(e.target.value)}
                    placeholder="مثال: Dell / HP / Cisco"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">النموذج / الطراز (Modèle)</label>
                  <input
                    type="text"
                    value={c11Form.model}
                    onChange={(e) => handleC11ModelChange(e.target.value)}
                    placeholder="مثال: Alienware 17R5"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <div className="sm:col-span-2 p-3 bg-slate-50/80 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-bold text-slate-800">
                        تسمية العتاد والمواصفات <span className="text-rose-500">*</span>
                      </label>
                      {!isDesignationManual && c11Form.designation ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100/70 border border-emerald-300 px-2 py-0.5 rounded-full">
                          <Sparkles className="w-2.5 h-2.5" />
                          تركيب تلقائي
                        </span>
                      ) : isDesignationManual ? (
                        <span className="inline-flex items-center text-[10px] font-bold text-amber-700 bg-amber-100/70 border border-amber-300 px-2 py-0.5 rounded-full">
                          تعديل يدوي
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={handleC11Recompose}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg transition-all shadow-sm"
                      title="إعادة تركيب التسمية تلقائياً من الصنف، العلامة، والنموذج"
                    >
                      <Sparkles className="w-3 h-3 text-emerald-600" />
                      <span>إعادة التركيب التلقائي</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={c11Form.designation}
                    onChange={(e) => handleC11DesignationChange(e.target.value)}
                    placeholder="مثال: Laptop DELL Alienware 17R5"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    يتم تركيب التسمية تلقائياً من الصنف والعلامة والنموذج مع إمكانية تعديلها يدوياً بحرية أو إضافة مواصفات إضافية.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الوحدة المحاسبية</label>
                  <select
                    required
                    value={c11Form.accounting_unit_id}
                    onChange={(e) => setC11Form({ ...c11Form, accounting_unit_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    {units.map(u => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الوحدة الحائزة / المستفيدة</label>
                  <select
                    required
                    value={c11Form.custodian_unit_id}
                    onChange={(e) => setC11Form({ ...c11Form, custodian_unit_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    {units.map(u => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">مكان التواجد / المخزن المستلم</label>
                  <select
                    value={c11Form.location_id}
                    onChange={(e) => setC11Form({ ...c11Form, location_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  >
                    {locations.map(l => (
                      <option key={l.id} value={l.id}>{getWarehouseDisplayName(l, language)}</option>
                    ))}
                  </select>
                </div>
              </div>

              <MetadataFields
                fields={c11MetadataFields}
                value={c11Form.metadata}
                onChange={(metadata) => setC11Form({ ...c11Form, metadata })}
                language="ar"
              />

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setShowC11Modal(false);
                    setClonedSource(null);
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-700/20"
                >
                  {submitting ? 'جاري القيد والتسجيل...' : 'تنفيذ الدخول الخارجي C11'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: C12 INTERNAL TRANSFER (MULTI-ITEM & CONSUMABLES) */}
      {showC12Modal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-[90vw] max-w-[1100px] p-6 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <div className="flex items-center space-x-2 space-x-reverse">
                <ArrowRightLeft className="h-6 w-6 text-blue-600" />
                <div>
                  <h3 className="text-base font-black text-slate-800">{isAr ? 'سند توزيع وتحويل داخلي (سند C12)' : 'Bordereau de distribution interne (C12)'}</h3>
                  <p className="text-xs text-slate-500">{isAr ? 'إضافة وتوزيع العتاد والمستهلكات المتوفرة في المخزن بمرونة تامة' : 'Distribution du matériel et consommables disponibles en magasin'}</p>
                </div>
              </div>
              <button onClick={() => setShowC12Modal(false)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleC12Submit} className="space-y-5">
              {/* SECTION 1: SELECTED EQUIPMENT */}
              <div className="rounded-2xl border border-blue-200 bg-gradient-to-b from-blue-50/60 to-white p-4 sm:p-5 shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-blue-100">
                  <div className="flex items-center gap-2">
                    <div className="h-7 w-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold">
                      <Monitor className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-800">
                        {isAr ? 'العتاد المختار للتوزيع في سند C12' : 'Matériel sélectionné pour le C12'}
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        {isAr ? 'أضف العتاد واحداً تلو الآخر بالبحث بالاسم، النوع، أو الرقم التسلسلي S/N' : 'Ajoutez le matériel par recherche nom, type ou S/N'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold px-3 py-1 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                      {isAr ? (
                        <>تم اختيار: <strong className="font-mono text-sm">{c12SelectedEqIds.length}</strong> جهاز</>
                      ) : (
                        <>Sélectionné : <strong className="font-mono text-sm">{c12SelectedEqIds.length}</strong> équipement(s)</>
                      )}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      ({isAr ? 'المتوفر بالمخزن' : 'En stock'} : {catalogItems.filter(it => it.logistic_state === 'InStock' && !c12SelectedEqIds.includes(it.id)).length})
                    </span>
                  </div>
                </div>

                {/* SEARCH INPUT BAR WITH LIVE DROPDOWN AUTOCOMPLETE */}
                <div className="relative">
                  <div className="relative flex items-center">
                    <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-blue-600 pointer-events-none" />
                    <input
                      ref={eqSearchInputRef}
                      type="search"
                      value={c12EqSearch}
                      onChange={(e) => {
                        setC12EqSearch(e.target.value);
                        setIsEqSearchOpen(true);
                      }}
                      onFocus={() => setIsEqSearchOpen(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (filteredAvailableEquipment.length > 0) {
                            addEquipmentToC12(filteredAvailableEquipment[0].id);
                          }
                        } else if (e.key === 'Escape') {
                          setIsEqSearchOpen(false);
                        }
                      }}
                      placeholder={isAr ? "ابحث بالنوع، الاسم، الماركة، الرقم التسلسلي S/N أو رقم الجرد... (واضغط Enter للإضافة المباشرة)" : "Recherche par type, nom, marque, S/N ou N° inventaire... (Enter pour ajouter)"}
                      className="w-full ps-10 pe-24 py-2.5 rounded-xl border-2 border-blue-300 focus:border-blue-600 bg-white text-xs font-semibold text-slate-800 placeholder-slate-400 outline-none transition-all shadow-sm"
                    />
                    <div className="absolute end-2 flex items-center gap-1.5">
                      {c12EqSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setC12EqSearch('');
                            eqSearchInputRef.current?.focus();
                          }}
                          className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                      <span className="hidden sm:inline-block text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        {isAr ? '↵ Enter للإضافة' : '↵ Entrée pour ajouter'}
                      </span>
                    </div>
                  </div>

                  {/* LIVE DROPDOWN RESULTS */}
                  {isEqSearchOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setIsEqSearchOpen(false)}
                      />
                      <div className="absolute start-0 end-0 top-full mt-1.5 z-40 bg-white rounded-xl shadow-2xl border border-blue-200 max-h-72 overflow-y-auto divide-y divide-slate-100">
                        <div className="p-2 bg-slate-50 text-[11px] font-bold text-slate-500 flex items-center justify-between">
                          <span>
                            {c12EqSearch
                              ? (isAr ? `نتائج البحث عن "${c12EqSearch}" (${filteredAvailableEquipment.length})` : `Résultats pour "${c12EqSearch}" (${filteredAvailableEquipment.length})`)
                              : (isAr ? 'العتاد المتوفر بالمخزن (انقر أو اضغط Enter للإضافة واحداً تلو الآخر)' : 'Matériel disponible en magasin')}
                          </span>
                          <span className="text-[10px] text-blue-600 font-normal">
                            {isAr ? 'المخزن الداخلي' : 'Magasin principal'}
                          </span>
                        </div>
                        {filteredAvailableEquipment.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-400">
                            {c12EqSearch
                              ? (isAr ? 'لا يوجد عتاد متوفر بالمخزن يطابق هذا البحث (تحقق من الاسم أو الرقم التسلسلي)' : 'Aucun matériel disponible correspondant')
                              : (isAr ? 'لا يوجد عتاد متوفر في المخزن للتوزيع' : 'Aucun matériel disponible en magasin')}
                          </div>
                        ) : (
                          filteredAvailableEquipment.map((it, idx) => (
                            <div
                              key={it.id}
                              onClick={() => addEquipmentToC12(it.id)}
                              className={`p-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-blue-50/80 transition-colors ${
                                idx === 0 && c12EqSearch ? 'bg-blue-50/40' : ''
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="h-7 w-7 rounded-lg bg-blue-100 text-blue-700 font-mono font-bold text-xs flex items-center justify-center shrink-0">
                                  {idx === 0 && c12EqSearch ? '↵' : `#${idx + 1}`}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-xs text-slate-900 truncate">
                                      {it.designation}
                                    </span>
                                    {it.category_name && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                        {isAr ? (it.category_name_ar || it.category_name) : (it.category_name_fr || getCategoryDisplayName(it.category_code || it.category_name, 'fr'))}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-0.5 flex-wrap font-mono">
                                    <span className="text-blue-700 font-bold" dir="ltr">
                                      {isAr ? `رقم الجرد: ${it.inventory_number}` : `N° Inv: ${it.inventory_number}`}
                                    </span>
                                    {it.serial_number && (
                                      <span className="text-slate-600" dir="ltr">
                                        S/N: {it.serial_number}
                                      </span>
                                    )}
                                    {(it.brand || it.model) && (
                                      <span className="text-slate-400">
                                        {[it.brand, it.model].filter(Boolean).join(' ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addEquipmentToC12(it.id);
                                }}
                                className="shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>{isAr ? 'إضافة' : 'Ajouter'}</span>
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* LIST OF SELECTED EQUIPMENT FOR C12 */}
                {c12SelectedEqIds.length === 0 ? (
                  <div className="text-xs text-slate-400 py-6 text-center border-2 border-dashed border-blue-200 rounded-xl bg-blue-50/20">
                    <Monitor className="h-8 w-8 mx-auto text-blue-300 mb-1" />
                    <p className="font-bold text-slate-600">{isAr ? 'لم تتم إضافة أي عتاد بعد' : 'Aucun équipement ajouté'}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {isAr ? 'استخدم شريط البحث أعلاه لإضافة العتاد واحداً تلو الآخر حتى اكتمال التوزيع' : 'Utilisez la barre de recherche ci-dessus pour insérer le matériel'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-slate-500 flex items-center justify-between px-1">
                      <span>{isAr ? 'العتاد المدرج في سند C12 (المرقم تسلسلياً):' : 'Équipements inscrits dans le C12 :'}</span>
                      <button
                        type="button"
                        onClick={() => setC12SelectedEqIds([])}
                        className="text-rose-600 hover:text-rose-800 text-[10px] underline"
                      >
                        {isAr ? 'إفراغ قائمة العتاد' : 'Vider la liste'}
                      </button>
                    </div>
                    <div className="max-h-60 overflow-y-auto space-y-1.5 pe-1">
                      {c12SelectedEqIds.map((eqId, index) => {
                        const eq = catalogItems.find((i) => i.id === eqId) || items.find((i) => i.id === eqId);
                        const lineNum = String(index + 1).padStart(2, '0');
                        const comps = parseEquipmentComponents(eq?.components_json);
                        const selectedCompIds = c12CompSelections[eqId] ?? comps.map((c) => c.id);
                        const isPartial = comps.length > 0 && selectedCompIds.length < comps.length;

                        return (
                          <div
                            key={eqId}
                            className={`p-3 rounded-xl bg-white border ${isPartial ? 'border-amber-300 ring-2 ring-amber-100' : 'border-blue-200 hover:border-blue-300'} shadow-xs text-xs transition-all space-y-2`}
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="h-6 w-7 rounded-md bg-blue-50 text-blue-700 font-mono font-black text-xs flex items-center justify-center shrink-0 border border-blue-200">
                                  {lineNum}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-slate-900 truncate">
                                      {eq?.designation || (isAr ? 'عتاد' : 'Matériel')}
                                    </span>
                                    {eq?.category_name && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-semibold">
                                        {isAr ? (eq.category_name_ar || eq.category_name) : (eq.category_name_fr || getCategoryDisplayName(eq.category_code || eq.category_name, 'fr'))}
                                      </span>
                                    )}
                                    {eq?.parent_lot_number && (
                                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-blue-100 text-blue-900 border border-blue-300">
                                        {isAr ? `أصل: Lot ${eq.parent_lot_number}` : `Origine : Lot ${eq.parent_lot_number}`}
                                      </span>
                                    )}
                                    {comps.length > 0 && (
                                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${isPartial ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-teal-100 text-teal-900 border border-teal-300'}`}>
                                        {isPartial ? (isAr ? `اقتطاع وتوزيع جزئي (${selectedCompIds.length}/${comps.length})` : `Distribution partielle (${selectedCompIds.length}/${comps.length})`) : (isAr ? `حزمة كاملة (Lot) · ${comps.length} مكوّنات` : `Lot complet · ${comps.length} composants`)}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono mt-0.5">
                                    <span className="font-bold text-blue-800" dir="ltr">
                                      {eq?.inventory_number || eqId}
                                    </span>
                                    {eq?.serial_number && (
                                      <span className="text-slate-600" dir="ltr">
                                        S/N: {eq.serial_number}
                                      </span>
                                    )}
                                    {(eq?.brand || eq?.model) && (
                                      <span className="text-slate-400">
                                        {[eq.brand, eq.model].filter(Boolean).join(' ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeEquipmentFromC12(eqId)}
                                className="text-rose-500 hover:text-rose-700 p-1.5 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
                                title={isAr ? "إزالة هذا العتاد من السند" : "Retirer du document"}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>

                            {/* Lot constituent components checklist */}
                            {comps.length > 0 && (
                              <div className="pt-2 border-t border-slate-100">
                                <div className="flex items-center justify-between mb-1.5 text-[11px]">
                                  <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                    <Cpu className="h-3.5 w-3.5 text-teal-700" />
                                    {isAr ? `مكوّنات الحزمة المعتمدة في C12 (${selectedCompIds.length} من ${comps.length}):` : `Composants inclus dans le C12 (${selectedCompIds.length}/${comps.length}) :`}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => selectAllC12Components(eqId)}
                                      className="text-teal-700 hover:text-teal-900 font-bold"
                                    >
                                      {isAr ? 'توزيع كامل الحزمة (Lot جملة)' : 'Tout inclure (Lot)'}
                                    </button>
                                    <span className="text-slate-300">|</span>
                                    <button
                                      type="button"
                                      onClick={() => clearAllC12Components(eqId)}
                                      className="text-amber-700 hover:text-amber-900 font-bold"
                                    >
                                      {isAr ? 'إلغاء تحديد الكل' : 'Désélectionner tout'}
                                    </button>
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                  {comps.map((comp) => {
                                    const isChecked = selectedCompIds.includes(comp.id);
                                    const custom = c12CompCustomizations[comp.id];
                                    const effectiveDesig = custom?.designation?.trim() || comp.designation;
                                    const effectiveSerial = custom?.serial_number !== undefined
                                      ? custom.serial_number
                                      : (comp.serial_number || (comp.component_type === 'SYSTEM_UNIT' ? eq?.serial_number : null));
                                    const effectiveBrand = custom?.brand !== undefined ? custom.brand : (comp.brand || eq?.brand);
                                    const effectiveModel = custom?.model !== undefined ? custom.model : (comp.model || eq?.model);
                                    const effectiveInv = custom?.inventory_number?.trim()
                                      || comp.inventory_number
                                      || `${eq?.inventory_number || eqId}/${String(comp.sort_order || 1).padStart(2, '0')}`;
                                    const isCustomized = Boolean(custom);

                                    return (
                                      <div
                                        key={comp.id}
                                        className={`p-2.5 rounded-xl text-xs transition-all border flex flex-col justify-between gap-2 ${
                                          isChecked
                                            ? 'bg-white border-teal-300 shadow-2xs'
                                            : 'bg-slate-100/90 border-slate-200 opacity-80'
                                        }`}
                                      >
                                        <div>
                                          <div className="flex items-start justify-between gap-1.5 mb-1.5">
                                            <label className="flex items-center gap-2 cursor-pointer min-w-0">
                                              <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => toggleC12Component(eqId, comp.id)}
                                                className="rounded text-teal-600 focus:ring-teal-500 h-4 w-4 shrink-0"
                                              />
                                              <span className={`font-black text-xs truncate ${isChecked ? 'text-slate-900' : 'line-through text-slate-400'}`}>
                                                {effectiveDesig}
                                              </span>
                                            </label>
                                            <div className="flex items-center gap-1 shrink-0">
                                              {comp.parent_lot_number && comp.parent_lot_number !== (eq?.inventory_number || eqId) && (
                                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold border border-blue-200" title={isAr ? `أصل المكوّن: مقتطع من ${comp.parent_lot_number}` : `Origine : ${comp.parent_lot_number}`}>
                                                  {isAr ? `أصل: ${comp.parent_lot_number}` : `Origine : ${comp.parent_lot_number}`}
                                                </span>
                                              )}
                                              {isCustomized && (
                                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold border border-purple-200">
                                                  {isAr ? 'مُعدّل' : 'Modifié'}
                                                </span>
                                              )}
                                              {!isChecked ? (
                                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                                                  {isAr ? 'يُقتطع للمخزن' : 'Reste au magasin'}
                                                </span>
                                              ) : (
                                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold border border-emerald-200">
                                                  {isAr ? 'في C12' : 'Inclus'}
                                                </span>
                                              )}
                                            </div>
                                          </div>

                                          {(effectiveBrand || effectiveModel) && (
                                            <span className="block text-[10px] text-slate-500 font-medium truncate mb-1.5">
                                              {[effectiveBrand, effectiveModel].filter(Boolean).join(' ')}
                                            </span>
                                          )}

                                          {/* Individual Inventory Number & Serial Number */}
                                          <div className="space-y-1 font-mono text-[10px]">
                                            <div className="flex items-center justify-between bg-blue-50 px-2 py-0.5 rounded border border-blue-200/70">
                                              <span className="text-blue-700 font-sans font-bold text-[9px]">{isAr ? 'رقم الجرد الخاص:' : 'N° Inv individuel :'}</span>
                                              <span className="font-bold text-blue-900" dir="ltr">{effectiveInv}</span>
                                            </div>
                                            <div className="flex items-center justify-between bg-amber-50 px-2 py-0.5 rounded border border-amber-200/70">
                                              <span className="text-amber-800 font-sans font-bold text-[9px]">{isAr ? 'صلة الحزمة (Lot):' : 'Lien Lot :'}</span>
                                              <span className="font-bold text-amber-950 font-mono" dir="ltr">Lot {comp.parent_lot_number || eq?.inventory_number}</span>
                                            </div>
                                            <div className="flex items-center justify-between bg-slate-900 text-slate-100 px-2 py-0.5 rounded">
                                              <span className="text-slate-400 font-sans font-bold text-[9px]">S/N:</span>
                                              <span className="font-bold font-mono truncate" dir="ltr">{effectiveSerial || (isAr ? 'غير متوفر' : 'Non disponible')}</span>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Action buttons: Swap/Edit and Exclude/Include */}
                                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1 text-[10px]">
                                          <button
                                            type="button"
                                            onClick={() => setC12EditingComponent({
                                              equipmentId: eqId,
                                              parentInventoryNumber: eq?.inventory_number || eqId,
                                              component: comp,
                                              form: {
                                                designation: effectiveDesig,
                                                serial_number: effectiveSerial || '',
                                                inventory_number: effectiveInv,
                                                brand: effectiveBrand || '',
                                                model: effectiveModel || '',
                                                notes: custom?.notes || comp.notes || '',
                                              }
                                            })}
                                            className="text-teal-700 hover:text-teal-900 font-bold flex items-center gap-1 hover:underline p-1 rounded hover:bg-teal-50 transition-colors"
                                            title={isAr ? "تبديل أو تعديل بيانات المكوّن في سند C12" : "Modifier ou remplacer ce composant"}
                                          >
                                            <Edit3 className="h-3 w-3" />
                                            <span>{isAr ? 'تبديل / تعديل' : 'Modifier'}</span>
                                          </button>
                                          {isChecked ? (
                                            <button
                                              type="button"
                                              onClick={() => toggleC12Component(eqId, comp.id)}
                                              className="text-amber-700 hover:text-amber-900 font-bold flex items-center gap-1 hover:underline p-1 rounded hover:bg-amber-50 transition-colors"
                                              title={isAr ? "اقتطاع هذا المكوّن وعدم إدراجه في السند" : "Détacher ce composant"}
                                            >
                                              <MinusCircle className="h-3 w-3" />
                                              <span>{isAr ? 'اقتطاع' : 'Détacher'}</span>
                                            </button>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() => toggleC12Component(eqId, comp.id)}
                                              className="text-emerald-700 hover:text-emerald-900 font-bold flex items-center gap-1 hover:underline p-1 rounded hover:bg-emerald-50 transition-colors"
                                              title={isAr ? "إعادة إدراج المكوّن في السند" : "Inclure ce composant"}
                                            >
                                              <Plus className="h-3 w-3" />
                                              <span>{isAr ? 'إدراج' : 'Inclure'}</span>
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 2: CONSUMABLES */}
              <div className="rounded-2xl border border-emerald-200 bg-gradient-to-b from-emerald-50/60 to-white p-4 sm:p-5 shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-emerald-100">
                  <div className="flex items-center gap-2">
                    <div className="h-7 w-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold">
                      <Package className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-800">
                        {isAr ? 'المواد المستهلكة الموزعة في نفس السند' : 'Consommables distribués sur ce document'}
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        {isAr ? 'ابحث عن الأحبار، الكوابل، أو وسائط التخزين لإضافتها للسند مع تحديد الكمية المطلوبة' : 'Ajoutez toners, câbles ou supports de stockage avec quantité'}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                    {isAr ? (
                      <>المواد المضافة: <strong className="font-mono text-sm">{c12Consumables.length}</strong> صنف</>
                    ) : (
                      <>Consommables ajoutés : <strong className="font-mono text-sm">{c12Consumables.length}</strong></>
                    )}
                  </span>
                </div>

                {/* SEARCH INPUT BAR FOR CONSUMABLES */}
                <div className="relative">
                  <div className="relative flex items-center">
                    <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600 pointer-events-none" />
                    <input
                      ref={consSearchInputRef}
                      type="search"
                      value={c12ConsSearch}
                      onChange={(e) => {
                        setC12ConsSearch(e.target.value);
                        setIsConsSearchOpen(true);
                      }}
                      onFocus={() => setIsConsSearchOpen(true)}
                      placeholder={isAr ? "ابحث عن مادة مستهلكة بالكود أو الاسم (تونر، كابل، قرص...)..." : "Rechercher un consommable par code ou désignation..."}
                      className="w-full ps-10 pe-10 py-2.5 rounded-xl border-2 border-emerald-300 focus:border-emerald-600 bg-white text-xs font-semibold text-slate-800 placeholder-slate-400 outline-none transition-all shadow-sm"
                    />
                    {c12ConsSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setC12ConsSearch('');
                          consSearchInputRef.current?.focus();
                        }}
                        className="absolute end-2.5 p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* LIVE DROPDOWN RESULTS FOR CONSUMABLES */}
                  {isConsSearchOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setIsConsSearchOpen(false)}
                      />
                      <div className="absolute start-0 end-0 top-full mt-1.5 z-40 bg-white rounded-xl shadow-2xl border border-emerald-200 max-h-64 overflow-y-auto divide-y divide-slate-100">
                        <div className="p-2 bg-slate-50 text-[11px] font-bold text-slate-500 flex items-center justify-between">
                          <span>
                            {c12ConsSearch ? (isAr ? `نتائج البحث عن "${c12ConsSearch}" (${filteredAvailableConsumables.length})` : `Résultats pour "${c12ConsSearch}" (${filteredAvailableConsumables.length})`) : (isAr ? 'المستهلكات المتوفرة بالمخزن' : 'Consommables disponibles')}
                          </span>
                        </div>
                        {filteredAvailableConsumables.length === 0 ? (
                          <div className="p-5 text-center text-xs text-slate-400">
                            {isAr ? 'لا توجد مستهلكات مطابقة متوفرة بالمخزن' : 'Aucun consommable disponible'}
                          </div>
                        ) : (
                          filteredAvailableConsumables.map((c) => (
                            <div
                              key={c.id}
                              onClick={() => addConsumableToC12(c, 1)}
                              className="p-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-emerald-50/80 transition-colors"
                            >
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-xs text-emerald-800" dir="ltr">
                                    {c.code}
                                  </span>
                                  <span className="font-bold text-xs text-slate-900">
                                    {c.designation}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {isAr ? 'الرصيد المتوفر:' : 'Stock disponible :'} <strong className="text-emerald-700 font-mono">{c.stock_quantity}</strong> {c.unit_of_measure}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addConsumableToC12(c, 1);
                                }}
                                className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>{isAr ? 'إضافة' : 'Ajouter'}</span>
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* ADDED CONSUMABLES LIST */}
                {c12Consumables.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center border border-dashed border-emerald-200 rounded-xl bg-emerald-50/20">
                    {isAr ? 'لا توجد مستهلكات مضافة لهذا السند. (يمكن توزيع عتاد فقط أو إضافة مستهلكات من شريط البحث أعلاه).' : 'Aucun consommable ajouté. Vous pouvez distribuer uniquement du matériel ou ajouter des consommables ci-dessus.'}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {c12Consumables.map((c, idx) => (
                      <div key={c.id} className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-emerald-200 text-xs shadow-xs">
                        <div className="flex items-center gap-3">
                          <span className="h-6 w-6 rounded-md bg-emerald-50 text-emerald-700 font-mono font-bold text-xs flex items-center justify-center border border-emerald-200">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-emerald-800" dir="ltr">{c.code}</span>
                              <span className="font-semibold text-slate-800">{c.designation}</span>
                            </div>
                            <span className="text-slate-400 text-[10px]">
                              ({isAr ? 'المتوفر بالمخزن' : 'En stock'}: {c.max} {c.unit})
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-600 font-bold text-[11px]">{isAr ? 'الكمية:' : 'Quantité :'}</span>
                          <input
                            type="number"
                            min="1"
                            max={c.max}
                            value={c.quantity}
                            onChange={(e) => {
                              const val = Math.min(c.max, Math.max(1, parseInt(e.target.value) || 1));
                              setC12Consumables(prev => prev.map((item, i) => i === idx ? { ...item, quantity: val } : item));
                            }}
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-center font-mono font-bold text-xs"
                          />
                          <span className="text-slate-500 text-[11px] min-w-8">{c.unit}</span>
                          <button
                            type="button"
                            onClick={() => setC12Consumables(prev => prev.filter((_, i) => i !== idx))}
                            className="text-rose-500 hover:text-rose-700 p-1.5 hover:bg-rose-50 rounded-lg transition-colors"
                            title={isAr ? "إزالة" : "Retirer"}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SECTION 3: DESTINATION & BENEFICIARY */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isAr ? 'وحدة المحاسبة' : 'Entité comptable'} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={c12Form.accounting_unit_id}
                    onChange={(e) => setC12Form({ ...c12Form, accounting_unit_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  >
                    <option value="">{isAr ? '— اختيار وحدة المحاسبة —' : '— Entité comptable —'}</option>
                    {accountingUnits.filter((unit) => unit.parent_id).map((unit) => (
                      <option key={unit.id} value={unit.id}>{(!isAr && unit.name_fr) ? unit.name_fr : unit.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isAr ? 'المصلحة / الهيكل المستلم' : 'Structure destinataire'} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={c12Form.target_custodian_unit_id}
                    onChange={(e) => setC12Form({ ...c12Form, target_custodian_unit_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  >
                    <option value="">{isAr ? '— اختيار المصلحة —' : '— Sélectionner structure —'}</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>{(!isAr && u.name_fr) ? u.name_fr : u.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isAr ? 'مكان التواجد بعد التسليم' : 'Emplacement après livraison'}
                  </label>
                  <div className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-xs font-bold text-blue-800 flex items-center justify-between">
                    <span>{isAr ? 'موزع' : 'Déployé'}</span>
                    <span className="text-[10px] text-blue-600 font-normal">{isAr ? 'يتحول تلقائياً إلى "موزع"' : 'Attribué automatiquement'}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isAr ? 'الفرد الحائز / المستلم' : 'Détenteur / Bénéficiaire'}
                  </label>
                  <select
                    value={c12Form.personnel_id || ''}
                    onChange={(e) => setC12Form({ ...c12Form, personnel_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  >
                    <option value="">{isAr ? '— اختياري: تعيين حائز بالاسم —' : '— Optionnel : détenteur nominatif —'}</option>
                    {personnelList
                      .filter((p) => p.status === 'ACTIVE' && (!c12Form.target_custodian_unit_id || p.organizational_unit_id === c12Form.target_custodian_unit_id))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {isAr ? `${p.rank_label_ar ? `${p.rank_label_ar} ` : ''}${p.full_name_ar || `${p.last_name} ${p.first_name}`}` : `${p.rank_label_fr ? `${p.rank_label_fr} ` : ''}${p.last_name} ${p.first_name}`}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* SECTION 4: DOCUMENT DETAILS */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'رقم سند التوزيع C12' : 'N° Bordereau C12'}</label>
                  <input
                    type="text"
                    value={c12Form.document_number}
                    onChange={(e) => setC12Form({ ...c12Form, document_number: e.target.value })}
                    placeholder={isAr ? "120001 (أو تلقائي)" : "120001 (ou automatique)"}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'سبب التوزيع / ملاحظات' : 'Motif / Remarques'}</label>
                  <input
                    type="text"
                    value={c12Form.notes}
                    onChange={(e) => setC12Form({ ...c12Form, notes: e.target.value })}
                    placeholder={isAr ? "توزيع دوري، تجهيز مكتب جديد، احتياجات مصلحة..." : "Distribution périodique, nouvel équipement, etc."}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="p-3 bg-blue-50 text-blue-900 rounded-xl text-[11px] font-medium leading-relaxed">
                {isAr ? 'ملاحظة: حركة التوزيع الداخلي C12 تُحدّث بطاقات الحيازة الفردية U1 وبطاقة المحاسبة المادية C1 للمؤسسة مباشرة وبشكل متكامل.' : 'Note : La distribution interne C12 met à jour simultanément la fiche de détenteur U1 et la fiche matière C1.'}
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowC12Modal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || (c12SelectedEqIds.length === 0 && c12Consumables.length === 0)}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-700/20"
                >
                  {submitting ? (isAr ? 'جاري التنفيذ والتوزيع...' : 'Validation en cours...') : (isAr ? 'تنفيذ سند التوزيع C12' : 'Valider le C12')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT / SWAP COMPONENT IN C12 (EQUIPMENT PAGE) */}
      {c12EditingComponent && (
        <div className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-slate-300 overflow-hidden">
            <div className="bg-[#0f2744] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-teal-600 flex items-center justify-center text-white">
                  <ArrowLeftRight className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-black">{isAr ? 'تعديل أو تبديل مكوّن في سند C12' : 'Modifier ou remplacer un composant (C12)'}</h4>
                  <p className="text-[11px] text-teal-200 font-mono">
                    {isAr ? `الحزمة الأصلية: ${c12EditingComponent.parentInventoryNumber}` : `Lot d’origine : ${c12EditingComponent.parentInventoryNumber}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setC12EditingComponent(null)}
                className="text-slate-300 hover:text-white p-1 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveC12ComponentCustomization(c12EditingComponent.component.id, c12EditingComponent.form);
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11px] font-semibold space-y-1">
                <span className="font-bold block">{isAr ? 'ملاحظة محاسبية وتتبعية:' : 'Note de traçabilité comptable :'}</span>
                <p>
                  {isAr
                    ? 'يمكنك هنا تغيير أو تبديل الرقم التسلسلي، التعيين، أو رقم الجرد الفردي لهذا المكوّن. سيتم تسجيل هذه البيانات التفصيلية في السطر المخصص للمكوّن في سند C12.'
                    : 'Modifiez ou remplacez le numéro de série, la désignation ou le N° inventaire individuel. Ces données seront inscrites sur la ligne dédiée du C12.'}
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isAr ? 'تعيين المكوّن' : 'Désignation du composant'} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={c12EditingComponent.form.designation}
                  onChange={(e) => setC12EditingComponent({
                    ...c12EditingComponent,
                    form: { ...c12EditingComponent.form, designation: e.target.value }
                  })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold focus:ring-2 focus:ring-teal-500"
                  placeholder={isAr ? "مثال: الشاشة، وحدة مركزية، لوحة مفاتيح..." : "Ex: Écran, Unité centrale, Clavier..."}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'رقم الجرد الفردي للمكوّن' : 'N° Inventaire individuel'}
                  </label>
                  <input
                    type="text"
                    value={c12EditingComponent.form.inventory_number}
                    onChange={(e) => setC12EditingComponent({
                      ...c12EditingComponent,
                      form: { ...c12EditingComponent.form, inventory_number: e.target.value }
                    })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold focus:ring-2 focus:ring-teal-500"
                    placeholder="INV-2026-XXXX/01"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isAr ? 'الرقم التسلسلي (S/N) البديل/الجديد' : 'Nouveau N° de série (S/N)'}
                  </label>
                  <input
                    type="text"
                    value={c12EditingComponent.form.serial_number}
                    onChange={(e) => setC12EditingComponent({
                      ...c12EditingComponent,
                      form: { ...c12EditingComponent.form, serial_number: e.target.value }
                    })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold focus:ring-2 focus:ring-teal-500"
                    placeholder="S/N: sn-12345"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{isAr ? 'العلامة التجارية (Brand)' : 'Marque'}</label>
                  <input
                    type="text"
                    value={c12EditingComponent.form.brand}
                    onChange={(e) => setC12EditingComponent({
                      ...c12EditingComponent,
                      form: { ...c12EditingComponent.form, brand: e.target.value }
                    })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold focus:ring-2 focus:ring-teal-500"
                    placeholder="Dell, HP, Lenovo..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{isAr ? 'النموذج (Model)' : 'Modèle'}</label>
                  <input
                    type="text"
                    value={c12EditingComponent.form.model}
                    onChange={(e) => setC12EditingComponent({
                      ...c12EditingComponent,
                      form: { ...c12EditingComponent.form, model: e.target.value }
                    })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold focus:ring-2 focus:ring-teal-500"
                    placeholder="P2419H, ProDesk..."
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">{isAr ? 'ملاحظات / سبب التبديل' : 'Motif / Remarques'}</label>
                <input
                  type="text"
                  value={c12EditingComponent.form.notes}
                  onChange={(e) => setC12EditingComponent({
                    ...c12EditingComponent,
                    form: { ...c12EditingComponent.form, notes: e.target.value }
                  })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-teal-500"
                  placeholder={isAr ? "مثال: تم استبدال الشاشة بشاشة أخرى مطابقة..." : "Ex: Écran remplacé par un modèle identique..."}
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                <div>
                  {c12CompCustomizations[c12EditingComponent.component.id] && (
                    <button
                      type="button"
                      onClick={() => resetC12ComponentCustomization(c12EditingComponent.component.id)}
                      className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 transition-colors"
                    >
                      {isAr ? 'استرجاع البيانات الأصلية' : 'Rétablir données d’origine'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setC12EditingComponent(null)}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                  >
                    {isAr ? 'إلغاء' : 'Annuler'}
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
                  >
                    <Check className="h-4 w-4" />
                    <span>{isAr ? 'حفظ التعديل في السند' : 'Enregistrer dans le C12'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: C7 SEND TO REPAIR */}
      {showC7Modal && selectedEquipment && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-[65vw] max-w-[900px] p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center space-x-2 space-x-reverse mb-4 pb-2 border-b border-slate-200">
              <Wrench className="h-5 w-5 text-amber-600" />
              <div>
                <h3 className="text-base font-black text-slate-800">{isAr ? 'إيداع في الصيانة والتصليح (سند C7)' : 'Dépôt en réparation (C7)'}</h3>
                <p className="text-xs text-slate-500">{isAr ? `للجهاز: ` : `Matériel : `}<b>{selectedEquipment.inventory_number}</b></p>
              </div>
            </div>

            <form onSubmit={handleC7Submit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'نوع التصليح' : 'Type de réparation'}</label>
                <div className="flex items-center space-x-4 space-x-reverse text-xs font-bold pt-1">
                  <label className="flex items-center space-x-1.5 space-x-reverse cursor-pointer">
                    <input
                      type="radio"
                      name="repairType"
                      checked={!c7Form.is_external}
                      onChange={() => setC7Form({ ...c7Form, is_external: false })}
                    />
                    <span>{isAr ? 'تصليح داخلي (ورشة الوحدة)' : 'Réparation interne (Atelier unité)'}</span>
                  </label>
                  <label className="flex items-center space-x-1.5 space-x-reverse cursor-pointer">
                    <input
                      type="radio"
                      name="repairType"
                      checked={c7Form.is_external}
                      onChange={() => setC7Form({ ...c7Form, is_external: true })}
                    />
                    <span>{isAr ? 'تصليح خارجي (مؤسسة مختصة)' : 'Réparation externe (Prestataire)'}</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'رقم السند C7' : 'N° Bordereau C7'}</label>
                <input
                  type="text"
                  value={c7Form.document_number}
                  onChange={(e) => setC7Form({ ...c7Form, document_number: e.target.value })}
                  placeholder={isAr ? "070001 (أو تلقائي)" : "070001 (ou automatique)"}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'سبب العطل / تفاصيل الصيانة' : 'Motif de panne / Détails'}</label>
                <textarea
                  rows="3"
                  value={c7Form.reason}
                  onChange={(e) => setC7Form({ ...c7Form, reason: e.target.value })}
                  placeholder={isAr ? "عطل في مزود الطاقة، فحص اللوحة الأم، صيانة دورية..." : "Panne alimentation, diagnostic carte mère, maintenance..."}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                ></textarea>
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-2">
                <button
                  type="button"
                  onClick={() => setShowC7Modal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold"
                >
                  {submitting ? (isAr ? 'جاري الإيداع...' : 'En cours...') : (isAr ? 'تأكيد الإيداع C7' : 'Valider le dépôt C7')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RETURN FROM REPAIR */}
      {showReturnModal && selectedEquipment && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-[65vw] max-w-[900px] p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center space-x-2 space-x-reverse mb-4 pb-2 border-b border-slate-200">
              <RotateCcw className="h-5 w-5 text-emerald-600" />
              <div>
                <h3 className="text-base font-black text-slate-800">{isAr ? 'استرجاع العتاد بعد الصيانة' : 'Retour de maintenance'}</h3>
                <p className="text-xs text-slate-500">{isAr ? `للجهاز: ` : `Matériel : `}<b>{selectedEquipment.inventory_number}</b></p>
              </div>
            </div>

            <form onSubmit={handleReturnSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'الحالة الفنية الناتجة' : 'État technique résultant'}</label>
                <select
                  value={returnForm.resulting_technical_state}
                  onChange={(e) => setReturnForm({ ...returnForm, resulting_technical_state: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                >
                  <StateOptions states={['Repaired', 'Functional', 'FunctionalWithReservation', 'NotRepairable']} />
                </select>
              </div>

              <MetadataFields
                fields={editMetadataFields}
                value={editForm.metadata}
                onChange={(metadata) => setEditForm({ ...editForm, metadata })}
                language={language}
                compact
              />

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'مكان الإرجاع / التخزين' : 'Lieu de stockage retour'}</label>
                <select
                  value={returnForm.target_location_id}
                  onChange={(e) => setReturnForm({ ...returnForm, target_location_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                >
                  {locations.map(l => (
                    <option key={l.id} value={l.id}>{getWarehouseDisplayName(l, language)}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-2">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                >
                  {submitting ? (isAr ? 'جاري الاستلام...' : 'En cours...') : (isAr ? 'تأكيد الاسترجاع والجاهزية' : 'Confirmer le retour')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT EQUIPMENT INFO */}
      {showEditModal && selectedEquipment && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-h-[94vh] w-[90vw] max-w-[1200px] overflow-y-auto rounded-2xl border border-slate-300 bg-white p-6 shadow-2xl">
            <h3 className="text-base font-black text-slate-800 mb-4 pb-2 border-b border-slate-200">
              {isAr ? `تعديل تفاصيل العتاد (${selectedEquipment.inventory_number})` : `Modifier les détails du matériel (${selectedEquipment.inventory_number})`}
            </h3>
            <form onSubmit={handleEditSubmit} className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">{isAr ? 'التسمية' : 'Désignation'} <span className="text-rose-500">*</span></label>
                  <button
                    type="button"
                    onClick={() => {
                      const cat = categories.find((c) => c.id === selectedEquipment.category_id) || selectedEquipment.category_name;
                      const auto = composeEquipmentDesignation(cat, editForm.brand, editForm.model);
                      if (auto) {
                        setEditForm((prev) => ({ ...prev, designation: auto }));
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-lg transition-colors"
                    title={isAr ? "إعادة تركيب التسمية من الصنف والعلامة والنموذج" : "Recomposer automatiquement la désignation"}
                  >
                    <Sparkles className="w-3 h-3 text-emerald-600" />
                    <span>{isAr ? 'تركيب تلقائي' : 'Composition auto'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={editForm.designation}
                  onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'العلامة' : 'Marque'}</label>
                  <input
                    type="text"
                    value={editForm.brand}
                    onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'النموذج' : 'Modèle'}</label>
                  <input
                    type="text"
                    value={editForm.model}
                    onChange={(e) => setEditForm({ ...editForm, model: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'الرقم التسلسلي' : 'N° de série'}</label>
                <input
                  type="text"
                  value={editForm.serial_number}
                  onChange={(e) => setEditForm({ ...editForm, serial_number: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'الحالة التقنية' : 'État technique'}</label>
                <select
                  value={editForm.technical_state}
                  onChange={(e) => setEditForm({ ...editForm, technical_state: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                >
                  {/* Keep a state that is not editable (e.g. Réformé) selectable, so saving does not change it silently. */}
                  <StateOptions states={!editForm.technical_state || EDITABLE_TECHNICAL_STATES.includes(editForm.technical_state)
                    ? EDITABLE_TECHNICAL_STATES
                    : [editForm.technical_state, ...EDITABLE_TECHNICAL_STATES]} />
                </select>
              </div>

              <EquipmentComponentsEditor
                value={editForm.components}
                categories={categories}
                onChange={(components) => setEditForm({ ...editForm, components })}
              />

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'ملاحظات' : 'Remarques'}</label>
                <textarea
                  rows="2"
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                ></textarea>
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                >
                  {isAr ? 'حفظ التعديلات' : 'Enregistrer les modifications'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EQUIPMENT DETAIL & LIFECYCLE */}
      {detailEquipment && (
        <EquipmentDetailModal
          equipment={detailEquipment}
          categories={categories}
          onClone={canManageEquipment ? (eq) => handleCloneEquipment(eq, true) : undefined}
          onClose={() => setDetailEquipment(null)}
          onUpdated={loadData}
        />
      )}

      {/* MODAL: EXCEL IMPORT */}
      {showImportModal && (
        <ExcelImportModal
          categories={categories}
          units={units}
          locations={locations}
          onImportSuccess={(msg) => {
            showToast('success', msg);
            loadData();
          }}
          onClose={() => setShowImportModal(false)}
        />
      )}


      {/* MODAL: BATCH BARCODE & QR LABELS */}
      {showBatchLabelsModal && (
        <BatchLabelsModal
          items={labelItems}
          organization={organization}
          onClose={() => setShowBatchLabelsModal(false)}
        />
      )}

      {/* MODAL: FICHE DE DETENTEUR U1 */}
      {showFicheU1Modal && (
        <FicheU1Modal
          defaultUnitId={selectedUnit || (units.length > 0 ? units[0].id : '')}
          onClose={() => setShowFicheU1Modal(false)}
        />
      )}
    </div>
  );
}
