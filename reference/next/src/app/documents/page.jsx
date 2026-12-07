'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { 
  FileText, 
  Plus, 
  CheckCircle, 
  AlertCircle, 
  Send, 
  Stamp, 
  ShieldCheck, 
  XCircle, 
  Printer, 
  RefreshCw,
  FileCheck2,
  Clock,
  ArrowRight,
  Eye,
  Search,
  Copy,
  Cpu,
  Trash2,
  Monitor,
  Package,
  Layers,
  Minus,
  Edit3,
  MinusCircle,
  ArrowLeftRight,
  Check,
  X,
  RotateCcw,
  ArrowUpRight,
  AlertTriangle,
  FileSpreadsheet
} from 'lucide-react';
import OfficialDocumentModal from '@/components/OfficialDocumentModal';
import { useLanguage } from '@/components/LanguageProvider';
import UnitPicker from '@/components/UnitPicker';
import SortableTableHeader from '@/components/SortableTableHeader';
import { formatC12DisplayNumber, formatDocumentNumber } from '@/lib/c12-display';
import { parseEquipmentComponents, getLotStatusInfo } from '@/lib/equipment-components';

import { EQUIPMENT_SEARCH_ALIASES, comparableC12, getDocTypeBadge, getBeneficiaryDisplay } from './document-display.jsx';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { StateOptions } from '@/components/StateBadge';
import { RETURN_TECHNICAL_STATES } from '@/lib/equipment-states';

// Consumables have no brand/model columns: they live in the category metadata
// (e.g. "manufacturer" / "compatible_models" for toners).
function consumableBrandModel(item) {
  let metadata = item?.metadata;
  if (!metadata || typeof metadata !== 'object') {
    try { metadata = JSON.parse(item?.metadata_json || '{}'); } catch { metadata = {}; }
  }
  const pick = (...keys) => keys.map((key) => String(metadata?.[key] ?? '').trim()).find(Boolean) || '';
  const brand = pick('brand', 'manufacturer', 'marque');
  const model = pick('model', 'modele', 'reference', 'compatible_models');
  return [brand, model].filter(Boolean).join(' · ');
}

export default function DocumentsPage() {
  const { t } = useLanguage();
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500 font-bold">{t('documents.loading')}</div>}>
      <DocumentsContent />
    </Suspense>
  );
}

// Same normalisation as the server for the typed C12 number: "C12 05/2026" ~ "5/2026"
function DocumentsContent() {
  const { language, t } = useLanguage();
  const isAr = language === 'ar';
  const searchParams = useSearchParams();
  const router = useRouter();
  const highlightedDocId = searchParams.get('docId');
  const requestedAction = searchParams.get('action');
  const requestedScope = searchParams.get('scope') || 'all';
  const requestedCategoryId = searchParams.get('categoryId') || '';
  const requestedCategoryLabel = searchParams.get('categoryLabel') || '';
  const requestedMovementKind = searchParams.get('kind') === 'restitution' ? 'restitution' : 'distribution';

  const [documents, setDocuments] = useState([]);
  // C12 being edited (add / remove items, number typed by hand): null when creating.
  const [editingC12, setEditingC12] = useState(null);
  const [editingStandalone, setEditingStandalone] = useState(null);
  // Lots of the C12 basket whose components are shown (folded by default).
  const [expandedBasketLots, setExpandedBasketLots] = useState({});
  const [journalEntries, setJournalEntries] = useState([]);
  const [units, setUnits] = useState([]);
  const [positions, setPositions] = useState([]);
  const [personnel, setPersonnel] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [consumables, setConsumables] = useState([]);
  const [reintegrableConsumables, setReintegrableConsumables] = useState([]);
  const [orgProfile, setOrgProfile] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  
  const normalizeDocType = (raw) => {
    if (!raw || raw === 'all') return '';
    if (raw === 'C13' || raw === 'journal_c13') return 'journal_c13';
    return raw;
  };

  const rawRequestedType = searchParams.get('type');
  const [page, setPage] = useState(1);
  const [filterType, setFilterType] = useState(normalizeDocType(rawRequestedType));
  const [sourceDistributionDoc, setSourceDistributionDoc] = useState(null);

  useEffect(() => {
    const raw = searchParams.get('type');
    setFilterType(normalizeDocType(raw));
    setPage(1);
  }, [searchParams]);

  const handleTabChange = (type) => {
    setFilterType(type);
    setPage(1);
    if (type) {
      router.push(`/documents?type=${type}`);
    } else {
      router.push('/documents?type=all');
    }
  };
  const [filterStatus, setFilterStatus] = useState('');
  const [filterService, setFilterService] = useState('');
  const [search, setSearch] = useState('');
  const [deferredSearch, setDeferredSearch] = useState('');
  const [sortBy, setSortBy] = useState('issued_at');
  const [sortDirection, setSortDirection] = useState('desc');
  const [totalDocuments, setTotalDocuments] = useState(0);
  const documentsRequest = React.useRef(0);
  const referencesLoaded = React.useRef(false);
  const [docModalEqSearch, setDocModalEqSearch] = useState('');
  const [docModalConsSearch, setDocModalConsSearch] = useState('');
  const [docModalActiveTab, setDocModalActiveTab] = useState('equipment');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [c12Scope, setC12Scope] = useState(requestedScope);
  const [c12CategoryId, setC12CategoryId] = useState(requestedCategoryId);
  const [c12CategoryLabel, setC12CategoryLabel] = useState(requestedCategoryLabel);
  const quickActionInitialized = React.useRef(false);
  const [createForm, setCreateForm] = useState({
    type: 'C12',
    number: '',
    issued_at: new Date().toISOString().slice(0, 10),
    title: '',
    source_unit_id: '',
    target_unit_id: '',
    position_id: '',
    personnel_id: '',
    source_personnel_id: '',
    movement_kind: 'distribution',
    movement_reason: '',
    equipment_return_states: {},
    clone_from_document_id: '',
    c11_operation: 'receipt',
    c11_supplier_name: '',
    c11_recipient_name: '',
    c11_supporting_document: '',
    c11_registry_number: '',
    c11_dispatch_reference: '',
    c11_transfer_reference: '',
    c11_movement_order_number: '',
    c11_movement_order_date: '',
    c11_plan_year: '',
    c11_document_date: new Date().toISOString().slice(0, 10),
    c11_exit_voucher_number: '',
    c11_exit_voucher_date: '',
    c11_is_out_of_plan: false,
    c11_expected_lines: [{ designation: '', quantity: 1 }],
    equipment_ids: [],
    equipment_components_selection: {},
    equipment_components_customizations: {},
    consumable_quantities: {},
    notes: '',
  });
  const [editingDocComponent, setEditingDocComponent] = useState(null);
  const automaticNumber = !editingC12 && !editingStandalone && createForm.type === 'C11';
  const [c12NumberCheck, setC12NumberCheck] = useState(null);
  const [c12NumberTouched, setC12NumberTouched] = useState(false);
  const automaticNumberYear = createForm.type === 'C11' && createForm.c11_document_date
    ? createForm.c11_document_date.slice(0, 4)
    : String(new Date().getFullYear());
  const accountingUnits = units.filter((unit) => Number(unit.is_accounting_entity) === 1);
  const defaultAccountingUnitId = accountingUnits.find((unit) => unit.parent_id)?.id || accountingUnits[0]?.id || '';

  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [canManageDocuments, setCanManageDocuments] = useState(false);
  const [userRole, setUserRole] = useState('');
  // Secure cascade deletion for C11 / C12 / C7 and their linked workflows.
  const [deleteC12Target, setDeleteC12Target] = useState(null);
  const [deleteC12Form, setDeleteC12Form] = useState({ confirm_number: '', reason: '', password: '' });
  const [deletingC12, setDeletingC12] = useState(false);
  const [deleteC12Error, setDeleteC12Error] = useState('');
  const canDeleteDocument = (doc) => ['C11', 'C12', 'C7'].includes(doc.type) && doc.status !== 'Cancelled'
    && ['ADMIN', 'MATERIAL_ACCOUNTANT'].includes(userRole);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/me', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        setUserRole(data?.user?.mustChangePassword ? '' : (data?.user?.role || ''));
        setCanManageDocuments(['ADMIN', 'MATERIAL_ACCOUNTANT', 'STOREKEEPER'].includes(data?.user?.role) && !data?.user?.mustChangePassword);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const loadDocuments = async () => {
    const requestNumber = ++documentsRequest.current;
    try {
      setLoading(true);
      const queryParams = new URLSearchParams();
      if (filterType) queryParams.set('type', filterType);
      if (filterStatus) queryParams.set('status', filterStatus);
      if (filterService) queryParams.set('serviceId', filterService);
      if (deferredSearch.trim()) queryParams.set('search', deferredSearch.trim());
      queryParams.set('page', String(page));
      queryParams.set('pageSize', '20');
      queryParams.set('sortBy', sortBy);
      queryParams.set('sortDirection', sortDirection);
      const docsRes = await fetch(`/api/documents?${queryParams.toString()}`);
      const docsData = await docsRes.json();
      if (!docsRes.ok) throw new Error(docsData?.error || 'تعذر جلب السندات المحاسبية');
      if (requestNumber === documentsRequest.current) {
        setDocuments(docsData.documents || []);
        setJournalEntries(docsData.journalEntries || []);
        setTotalDocuments(docsData.total || 0);
      }
    } catch (error) {
      if (requestNumber === documentsRequest.current) setFeedback({ type: 'error', message: error.message || 'تعذر جلب السندات المحاسبية' });
    } finally {
      if (requestNumber === documentsRequest.current) setLoading(false);
    }
  };

  const openDocumentById = async (id) => {
    if (!id) return;
    try {
      const res = await fetch(`/api/documents?id=${encodeURIComponent(id)}`);
      const data = await res.json();
      if (data?.documents?.[0]) {
        setPreviewDoc(data.documents[0]);
      } else {
        showToast('error', language === 'ar' ? 'تعذر العثور على السند للمعاينة' : 'Document introuvable');
      }
    } catch {
      showToast('error', language === 'ar' ? 'خطأ أثناء تحميل السند' : 'Erreur de chargement du document');
    }
  };

  const loadReferences = async () => {
    if (referencesLoaded.current) return;
    try {
      const [settingsRes, administrationRes, equipmentRes, consumablesRes] = await Promise.all([
        fetch('/api/settings'),
        fetch('/api/administration'),
        fetch('/api/equipment'),
        fetch('/api/consumables'),
      ]);
      if (!settingsRes.ok || !administrationRes.ok || !equipmentRes.ok || !consumablesRes.ok) {
        throw new Error('تعذر تحميل بيانات النماذج');
      }
      const settingsData = await settingsRes.json();
      const administrationData = administrationRes.ok ? await administrationRes.json() : {};
      const equipmentData = equipmentRes.ok ? await equipmentRes.json() : {};
      const consumablesData = consumablesRes.ok ? await consumablesRes.json() : {};
      if (settingsData?.units) setUnits(settingsData.units);
      if (settingsData?.organization) setOrgProfile(settingsData.organization);
      if (administrationData?.positions) setPositions(administrationData.positions);
      if (administrationData?.personnel) setPersonnel(administrationData.personnel);
      if (equipmentData?.items) setEquipment(equipmentData.items);
      if (consumablesData?.items) setConsumables(consumablesData.items);
      referencesLoaded.current = true;
    } catch {
      setFeedback({ type: 'error', message: 'تعذر تحميل بيانات النماذج' });
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => setDeferredSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    loadDocuments();
  }, [filterType, filterStatus, filterService, deferredSearch, sortBy, sortDirection, page]);

  useEffect(() => {
    loadReferences();
  }, []);

  const toggleSort = (column) => {
    if (sortBy === column) {
      setSortDirection((current) => current === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortDirection('asc');
    }
    setPage(1);
  };

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/organization-profile', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data?.organization) setOrgProfile(data.organization); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (showCreateModal || requestedAction === 'new_c12') loadReferences();
  }, [showCreateModal, requestedAction]);

  useEffect(() => {
    if (!showCreateModal || createForm.type !== 'C12') return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const quantities = Object.values(createForm.consumable_quantities || {}).some((value) => Number(value) > 0);
      const params = new URLSearchParams({
        numberPreview: 'C12',
        movementKind: createForm.movement_kind || 'distribution',
        consumablesOnly: createForm.equipment_ids?.length ? '0' : (quantities ? '1' : '0'),
      });
      if (editingC12?.id) params.set('documentId', editingC12.id);
      if ((c12NumberTouched || editingC12) && createForm.number.trim()) params.set('candidate', createForm.number.trim());
      try {
        const response = await fetch(`/api/documents?${params}`, { signal: controller.signal, cache: 'no-store' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Vérification indisponible');
        setC12NumberCheck(result);
        if (!editingC12 && !c12NumberTouched) {
          setCreateForm((current) => ({ ...current, number: result.suggested }));
        }
      } catch (error) {
        if (error.name !== 'AbortError') setC12NumberCheck({ available: false, error: error.message });
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [showCreateModal, createForm.type, createForm.movement_kind, createForm.equipment_ids, createForm.consumable_quantities, createForm.number, editingC12, c12NumberTouched]);

  useEffect(() => {
    if (!showCreateModal) {
      setC12NumberTouched(false);
      setC12NumberCheck(null);
    }
  }, [showCreateModal]);

  useEffect(() => {
    if (!canManageDocuments || quickActionInitialized.current || requestedAction !== 'new_c12' || units.length === 0) return;
    quickActionInitialized.current = true;
    setCreateForm((current) => ({
      ...current,
      type: 'C12',
      movement_kind: requestedMovementKind,
      source_unit_id: current.source_unit_id || defaultAccountingUnitId,
      target_unit_id: current.target_unit_id || '',
      title: current.title || (requestedCategoryLabel
        ? `${requestedMovementKind === 'restitution' ? 'Réintégration' : 'Distribution'} — ${requestedCategoryLabel}`
        : ''),
    }));
    setShowCreateModal(true);
  }, [canManageDocuments, requestedAction, requestedCategoryLabel, requestedMovementKind, units, defaultAccountingUnitId]);

  useEffect(() => {
    if (createForm.movement_kind !== 'restitution' || !createForm.personnel_id) {
      setReintegrableConsumables([]);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/consumables?personnelId=${encodeURIComponent(createForm.personnel_id)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => setReintegrableConsumables(data?.items || []))
      .catch((error) => {
        if (error.name !== 'AbortError') setReintegrableConsumables([]);
      });
    return () => controller.abort();
  }, [createForm.movement_kind, createForm.personnel_id]);

  useEffect(() => {
    if (!highlightedDocId || previewDoc || documents.length === 0) return;
    const highlighted = documents.find((document) => document.id === highlightedDocId);
    if (highlighted) {
      setPreviewDoc(highlighted);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/documents?id=${encodeURIComponent(highlightedDocId)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data?.documents?.[0]) setPreviewDoc(data.documents[0]); })
      .catch(() => {});
    return () => controller.abort();
  }, [documents, highlightedDocId, previewDoc]);

  const showToast = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback({ type: '', message: '' }), 4000);
  };

  const handleCreateDocument = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const sanitizedForm = {
        ...createForm,
        equipment_ids: [...new Set((createForm.equipment_ids || []).filter(Boolean))],
      };
      const res = await fetch('/api/documents', {
        method: editingC12 || editingStandalone ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingC12
          ? { ...sanitizedForm, id: editingC12.id, action: 'edit_items' }
          : editingStandalone
            ? { ...sanitizedForm, id: editingStandalone.id, action: 'edit_standalone' }
            : sanitizedForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowCreateModal(false);
      setEditingC12(null);
      setEditingStandalone(null);
      referencesLoaded.current = false;
      setCreateForm({
        type: 'C12',
        number: '',
        issued_at: new Date().toISOString().slice(0, 10),
        title: '',
        source_unit_id: '',
        target_unit_id: '',
        position_id: '',
        personnel_id: '',
        source_personnel_id: '',
        movement_kind: 'distribution',
        movement_reason: '',
        equipment_return_states: {},
        clone_from_document_id: '',
        c11_operation: 'receipt',
        c11_supplier_name: '',
        c11_recipient_name: '',
        c11_supporting_document: '',
        c11_registry_number: '',
        c11_dispatch_reference: '',
        c11_transfer_reference: '',
        c11_movement_order_number: '',
        c11_movement_order_date: '',
        c11_plan_year: '',
        c11_document_date: new Date().toISOString().slice(0, 10),
        c11_exit_voucher_number: '',
        c11_exit_voucher_date: '',
        c11_is_out_of_plan: false,
        c11_expected_lines: [{ designation: '', quantity: 1 }],
        equipment_ids: [],
        consumable_quantities: {},
        notes: '',
      });
      setPage(1);
      loadDocuments();
      loadReferences();
      if (data.id) {
        const previewRes = await fetch(`/api/documents?id=${encodeURIComponent(data.id)}`);
        if (previewRes.ok) {
          const previewData = await previewRes.json();
          if (previewData.documents?.[0]) setPreviewDoc(previewData.documents[0]);
        }
      }
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (id, action) => {
    try {
      const res = await fetch('/api/documents', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      loadDocuments();
      if (action === 'execute') loadReferences();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const openDeleteC12 = (doc) => {
    setDeleteC12Target(doc);
    setDeleteC12Form({ confirm_number: '', reason: '', password: '' });
    setDeleteC12Error('');
  };

  const handleDeleteC12 = async (event) => {
    event.preventDefault();
    if (!deleteC12Target) return;
    setDeletingC12(true);
    setDeleteC12Error('');
    try {
      const res = await fetch('/api/documents', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: deleteC12Target.id, action: 'delete_document_cascade', ...deleteC12Form }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Suppression impossible');
      setDeleteC12Target(null);
      showToast('success', data.message);
      if (previewDoc?.id === deleteC12Target.id) setPreviewDoc(null);
      loadDocuments();
      loadReferences();
    } catch (err) {
      setDeleteC12Error(err.message);
    } finally {
      setDeletingC12(false);
    }
  };

  const handleDeletePermanent = async (document) => {
    const docDisplayNum = document.display_number || document.cancelled_original_number || document.number;
    const confirmMsg = language === 'ar'
      ? `هل أنت متأكد من الحذف التام والنهائي للسند الملغى (${docDisplayNum})؟ سيتم مسحه بالكامل من السجلات.`
      : `Êtes-vous sûr de vouloir supprimer définitivement le document annulé (${docDisplayNum}) ? Cette action est irréversible.`;
    if (!confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/documents?id=${encodeURIComponent(document.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حذف السند');
      showToast('success', data.message || (language === 'ar' ? 'تم الحذف التام للسند الملغى بنجاح' : 'Document supprimé définitivement'));
      loadDocuments();
    } catch (err) {
      showToast('error', err.message || 'حدث خطأ أثناء حذف السند');
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Draft':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">{t('status.Draft')}</span>;
      case 'Submitted':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">{t('status.Submitted')}</span>;
      case 'Verified':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800">{t('status.Verified')}</span>;
      case 'Approved':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800">{t('status.Approved')}</span>;
      case 'Executed':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">{t('status.Executed')}</span>;
      case 'Cancelled':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800">{t('status.Cancelled')}</span>;
      default:
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">{status}</span>;
    }
  };

  const eligiblePersonnel = personnel.filter((person) => {
    if (person.status !== 'ACTIVE') return false;
    if (createForm.position_id && person.position_id !== createForm.position_id) return false;
    if (createForm.target_unit_id && person.organizational_unit_id !== createForm.target_unit_id) return false;
    return true;
  });

  const eligibleEquipment = equipment.filter((item) => {
    if (c12Scope === 'consumables') return false;
    if (c12CategoryId && item.category_id !== c12CategoryId) return false;
    if (createForm.source_unit_id && item.accounting_unit_id !== createForm.source_unit_id) return false;
    // Items of the C12 being edited are held through this C12 itself.
    if (editingC12?.equipmentIds?.includes(item.id)) return true;
    if (createForm.movement_kind === 'restitution') {
      return Boolean(createForm.personnel_id) && item.current_assignment_personnel_id === createForm.personnel_id;
    }
    if (createForm.movement_kind === 'reassignment') {
      return Boolean(createForm.source_personnel_id) && item.current_assignment_personnel_id === createForm.source_personnel_id;
    }
    return !item.current_assignment_personnel_id && item.logistic_state === 'InStock';
  });

  const unselectedEligibleEquipment = eligibleEquipment.filter(
    (item) => !(createForm.equipment_ids || []).includes(item.id)
  );

  const filteredEligibleEquipment = unselectedEligibleEquipment.filter((item) => {
    if (!docModalEqSearch.trim()) return true;
    const term = docModalEqSearch.trim().toLowerCase();
    const searchText = [
      item.designation,
      item.inventory_number,
      item.serial_number,
      item.category_name,
      item.category_code,
      item.brand,
      item.model,
    ].filter(Boolean).join(' ').toLowerCase();
    const expandedTerms = [term, ...(EQUIPMENT_SEARCH_ALIASES[term] || [])];
    return expandedTerms.some((candidate) => searchText.includes(candidate.toLowerCase()));
  });

  // Quantity that can be put on the C12: stock, plus what the C12 being edited already took.
  const consumableMaxQuantity = (item) => (createForm.movement_kind === 'restitution'
    ? Number(item?.outstanding_quantity || 0)
    : Number(item?.stock_quantity || 0) + Number(editingC12?.consumables?.[item?.id] || 0));

  const consumableSource = createForm.movement_kind === 'restitution' ? reintegrableConsumables : consumables;
  const filteredEligibleConsumables = consumableSource.filter((item) => {
    if (c12Scope === 'equipment' || createForm.movement_kind === 'reassignment') return false;
    if (c12CategoryId && item.category_id !== c12CategoryId) return false;
    if (createForm.movement_kind === 'restitution') {
      if (Number(item.outstanding_quantity) <= 0) return false;
    } else if (consumableMaxQuantity(item) <= 0) return false;
    if (!docModalConsSearch.trim()) return true;
    const term = docModalConsSearch.trim().toLowerCase();
    return (
      (item.designation || '').toLowerCase().includes(term) ||
      (item.code || '').toLowerCase().includes(term) ||
      (item.category_name || '').toLowerCase().includes(term)
    );
  });

  const selectedEquipmentItems = (createForm.equipment_ids || [])
    .map((id) => equipment.find((e) => e.id === id))
    .filter(Boolean);

  const selectedConsumableItems = Object.entries(createForm.consumable_quantities || {})
    .map(([id, qty]) => {
      const cons = (createForm.movement_kind === 'restitution' ? reintegrableConsumables : consumables).find((c) => c.id === id);
      return cons ? { ...cons, selected_quantity: Number(qty) } : null;
    })
    .filter((item) => item && item.selected_quantity > 0);

  const addEquipmentToSelection = (equipmentId) => {
    setCreateForm((prev) => {
      const selected = prev.equipment_ids || [];
      if (selected.includes(equipmentId)) return prev;
      const nextReturnStates = { ...(prev.equipment_return_states || {}) };
      const nextCompSelections = { ...(prev.equipment_components_selection || {}) };
      if (prev.movement_kind === 'restitution') nextReturnStates[equipmentId] = 'Functional';
      const targetEq = equipment.find((i) => i.id === equipmentId);
      const comps = parseEquipmentComponents(targetEq?.components_json);
      if (comps.length > 0) {
        nextCompSelections[equipmentId] = comps.map((c) => c.id);
      }
      return {
        ...prev,
        equipment_ids: [...new Set([...selected, equipmentId])],
        equipment_return_states: nextReturnStates,
        equipment_components_selection: nextCompSelections,
      };
    });
  };

  const removeEquipmentFromSelection = (equipmentId) => {
    setCreateForm((prev) => {
      const selected = prev.equipment_ids || [];
      const nextReturnStates = { ...(prev.equipment_return_states || {}) };
      const nextCompSelections = { ...(prev.equipment_components_selection || {}) };
      const nextCompCustomizations = { ...(prev.equipment_components_customizations || {}) };
      const targetEq = equipment.find((i) => i.id === equipmentId);
      const comps = parseEquipmentComponents(targetEq?.components_json);
      comps.forEach((c) => { delete nextCompCustomizations[c.id]; });
      delete nextReturnStates[equipmentId];
      delete nextCompSelections[equipmentId];
      return {
        ...prev,
        equipment_ids: selected.filter((id) => id !== equipmentId),
        equipment_return_states: nextReturnStates,
        equipment_components_selection: nextCompSelections,
        equipment_components_customizations: nextCompCustomizations,
      };
    });
  };

  const addConsumableToSelection = (consumableId) => {
    const currentQty = Number(createForm.consumable_quantities?.[consumableId] || 0);
    const targetCons = (createForm.movement_kind === 'restitution' ? reintegrableConsumables : consumables).find((c) => c.id === consumableId);
    const maxStock = targetCons ? consumableMaxQuantity(targetCons) : 9999;
    const nextQty = Math.min(maxStock, currentQty + 1);
    setCreateForm((prev) => ({
      ...prev,
      consumable_quantities: {
        ...(prev.consumable_quantities || {}),
        [consumableId]: nextQty,
      },
    }));
  };

  const removeConsumableFromSelection = (consumableId) => {
    const next = { ...(createForm.consumable_quantities || {}) };
    delete next[consumableId];
    setCreateForm((prev) => ({
      ...prev,
      consumable_quantities: next,
    }));
  };

  const clearAllSelectedItems = () => {
    setCreateForm((prev) => ({
      ...prev,
      equipment_ids: [],
      equipment_components_selection: {},
      equipment_components_customizations: {},
      equipment_return_states: {},
      consumable_quantities: {},
    }));
  };

  const toggleEquipment = (equipmentId) => {
    setCreateForm((prev) => {
      const selected = prev.equipment_ids || [];
      const isSelected = selected.includes(equipmentId);
      const nextReturnStates = { ...(prev.equipment_return_states || {}) };
      const nextCompSelections = { ...(prev.equipment_components_selection || {}) };
      if (isSelected) {
        delete nextReturnStates[equipmentId];
        delete nextCompSelections[equipmentId];
        return {
          ...prev,
          equipment_ids: selected.filter((id) => id !== equipmentId),
          equipment_return_states: nextReturnStates,
          equipment_components_selection: nextCompSelections,
        };
      } else {
        if (prev.movement_kind === 'restitution') nextReturnStates[equipmentId] = 'Functional';
        const targetEq = equipment.find((i) => i.id === equipmentId);
        const comps = parseEquipmentComponents(targetEq?.components_json);
        if (comps.length > 0) {
          nextCompSelections[equipmentId] = comps.map((c) => c.id);
        }
        return {
          ...prev,
          equipment_ids: [...new Set([...selected, equipmentId])],
          equipment_return_states: nextReturnStates,
          equipment_components_selection: nextCompSelections,
        };
      }
    });
  };

  const toggleDocModalComponent = (equipmentId, compId) => {
    setCreateForm((prev) => {
      const targetEq = equipment.find((i) => i.id === equipmentId);
      const comps = parseEquipmentComponents(targetEq?.components_json);
      const current = prev.equipment_components_selection?.[equipmentId] ?? comps.map((c) => c.id);
      const next = current.includes(compId)
        ? current.filter((id) => id !== compId)
        : [...current, compId];
      return {
        ...prev,
        equipment_components_selection: {
          ...(prev.equipment_components_selection || {}),
          [equipmentId]: next,
        },
      };
    });
  };

  const selectAllDocModalComponents = (equipmentId) => {
    const targetEq = equipment.find((i) => i.id === equipmentId);
    const comps = parseEquipmentComponents(targetEq?.components_json);
    setCreateForm((prev) => ({
      ...prev,
      equipment_components_selection: {
        ...(prev.equipment_components_selection || {}),
        [equipmentId]: comps.map((c) => c.id),
      },
    }));
  };

  const clearAllDocModalComponents = (equipmentId) => {
    setCreateForm((prev) => ({
      ...prev,
      equipment_components_selection: {
        ...(prev.equipment_components_selection || {}),
        [equipmentId]: [],
      },
    }));
  };

  const saveDocComponentCustomization = (compId, newVals) => {
    setCreateForm((prev) => ({
      ...prev,
      equipment_components_customizations: {
        ...(prev.equipment_components_customizations || {}),
        [compId]: newVals,
      },
    }));
    setEditingDocComponent(null);
  };

  const resetDocComponentCustomization = (compId) => {
    setCreateForm((prev) => {
      const next = { ...(prev.equipment_components_customizations || {}) };
      delete next[compId];
      return {
        ...prev,
        equipment_components_customizations: next,
      };
    });
    setEditingDocComponent(null);
  };

  const setConsumableQuantity = (consumableId, value) => {
    const quantity = Math.max(0, Math.floor(Number(value) || 0));
    const next = { ...(createForm.consumable_quantities || {}) };
    if (quantity > 0) next[consumableId] = quantity;
    else delete next[consumableId];
    setCreateForm({ ...createForm, consumable_quantities: next });
  };

  const isDurableConsumable = (itemOrName) => {
    const name = typeof itemOrName === 'string'
      ? itemOrName
      : (itemOrName?.designation || itemOrName?.article_name || itemOrName?.name || itemOrName?.category_name || '');
    return /disque|stockage|hdd|ssd|flash|usb|cl[ée]|externe|lecteur/i.test(name);
  };

  const editC12 = (document) => {
    setC12Scope('all');
    setC12CategoryId('');
    setC12CategoryLabel('');
    setSourceDistributionDoc(null);
    const snapshot = document.snapshot || {};
    const items = document.items || [];
    const equipmentIds = [...new Set(items.map((item) => item.equipment_id).filter(Boolean))];
    // Lot components included in this C12 (the others had been left in the store).
    const componentSelection = {};
    items.filter((item) => item.equipment_id && item.component_id).forEach((item) => {
      componentSelection[item.equipment_id] = [...(componentSelection[item.equipment_id] || []), item.component_id];
    });
    const consumableQuantities = Object.fromEntries(
      items.filter((item) => item.consumable_id).map((item) => [item.consumable_id, Number(item.quantity_delivered) || 1])
    );
    setEditingC12({
      id: document.id,
      number: document.number,
      equipmentIds,
      consumables: consumableQuantities,
    });
    setCreateForm((current) => ({
      ...current,
      type: 'C12',
      number: formatC12DisplayNumber(document.number),
      issued_at: String(document.issued_at || '').slice(0, 10),
      title: document.title || '',
      source_unit_id: document.source_unit_id || '',
      target_unit_id: document.target_unit_id || '',
      position_id: document.position_id || snapshot.personnel?.position_id || '',
      personnel_id: document.personnel_id || snapshot.personnel?.id || '',
      source_personnel_id: snapshot.source_personnel?.id || '',
      movement_kind: snapshot.movement_kind || 'distribution',
      movement_reason: snapshot.movement_reason || '',
      equipment_return_states: { ...(snapshot.equipment_return_states || {}) },
      clone_from_document_id: '',
      equipment_ids: equipmentIds,
      equipment_components_selection: componentSelection,
      equipment_components_customizations: {},
      consumable_quantities: consumableQuantities,
      notes: document.notes || '',
    }));
    referencesLoaded.current = false;
    setShowCreateModal(true);
  };

  const editStandalone = (document) => {
    const snapshot = document.snapshot || {};
    setEditingC12(null);
    setEditingStandalone({ id: document.id, type: document.type });
    setCreateForm((current) => ({
      ...current,
      type: document.type,
      number: document.number || '',
      issued_at: String(document.issued_at || '').slice(0, 10),
      title: document.title || '',
      source_unit_id: document.source_unit_id || '',
      target_unit_id: document.target_unit_id || '',
      notes: document.notes || '',
      c11_operation: snapshot.c11_operation || 'receipt',
      c11_supplier_name: snapshot.c11_supplier_name || '',
      c11_recipient_name: snapshot.c11_recipient_name || '',
      c11_supporting_document: snapshot.c11_supporting_document || '',
      c11_registry_number: snapshot.c11_registry_number || '',
      c11_dispatch_reference: snapshot.c11_dispatch_reference || '',
      c11_transfer_reference: snapshot.c11_transfer_reference || '',
      c11_movement_order_number: snapshot.c11_movement_order_number || '',
      c11_movement_order_date: snapshot.c11_movement_order_date || '',
      c11_plan_year: snapshot.c11_plan_year || '',
      c11_document_date: String(snapshot.c11_document_date || document.issued_at || '').slice(0, 10),
      c11_exit_voucher_number: snapshot.c11_exit_voucher_number || '',
      c11_exit_voucher_date: snapshot.c11_exit_voucher_date || '',
      c11_is_out_of_plan: Boolean(snapshot.c11_is_out_of_plan),
      c11_expected_lines: snapshot.c11_expected_lines?.length ? snapshot.c11_expected_lines : [{ designation: '', quantity: 1 }],
    }));
    setShowCreateModal(true);
  };

  const cloneC12 = (document) => {
    setC12Scope('all');
    setC12CategoryId('');
    setC12CategoryLabel('');
    setSourceDistributionDoc(null);
    const snapshot = document.snapshot || {};
    setCreateForm({
      type: 'C12',
      number: '',
      issued_at: new Date().toISOString().slice(0, 10),
      title: document.title || '',
      source_unit_id: document.source_unit_id || '',
      target_unit_id: document.target_unit_id || '',
      position_id: document.position_id || snapshot.personnel?.position_id || '',
      personnel_id: document.personnel_id || snapshot.personnel?.id || '',
      source_personnel_id: snapshot.source_personnel?.id || '',
      movement_kind: snapshot.movement_kind || 'distribution',
      movement_reason: snapshot.movement_reason || '',
      equipment_return_states: { ...(snapshot.equipment_return_states || {}) },
      clone_from_document_id: document.id,
      c11_operation: 'receipt',
      c11_supplier_name: '',
      c11_recipient_name: '',
      c11_supporting_document: '',
      c11_registry_number: '',
      c11_dispatch_reference: '',
      c11_transfer_reference: '',
      c11_movement_order_number: '',
      c11_movement_order_date: '',
      c11_plan_year: '',
      c11_document_date: new Date().toISOString().slice(0, 10),
      c11_exit_voucher_number: '',
      c11_exit_voucher_date: '',
      c11_is_out_of_plan: false,
      c11_expected_lines: [{ designation: '', quantity: 1 }],
      equipment_ids: [...new Set((document.items || []).map((item) => item.equipment_id).filter(Boolean))],
      consumable_quantities: Object.fromEntries(
        (document.items || []).filter((item) => item.consumable_id).map((item) => [item.consumable_id, item.quantity_delivered || 1])
      ),
      notes: document.notes || '',
    });
    setShowCreateModal(true);
  };

  const createRestitutionFromC12 = async (document) => {
    setC12Scope('all');
    setC12CategoryId('');
    setC12CategoryLabel('');
    setSourceDistributionDoc(document);

    const snapshot = document.snapshot || {};
    const beneficiaryPersonId = document.personnel_id || snapshot.beneficiary_personnel?.id || snapshot.personnel?.id || '';
    const beneficiaryUnitId = document.target_unit_id || document.destination_unit_id || snapshot.target_unit?.id || '';

    // Collect all equipment IDs from this C12
    const sourceEquipmentIds = [...new Set((document.items || []).map((item) => item.equipment_id).filter(Boolean))];

    // Omit ordinary consumables by default per user request, but allow easy 1-click inclusion of durable media (disks, flash drives)
    setCreateForm({
      type: 'C12',
      number: '',
      issued_at: new Date().toISOString().slice(0, 10),
      title: isAr
        ? `سند استرجاع C12 (مرجع: C12 توزيع رقم ${formatC12DisplayNumber(document.number)})`
        : `Bon C12 Réintégration (Réf: C12 Distr. N° ${formatC12DisplayNumber(document.number)})`,
      source_unit_id: document.source_unit_id || defaultAccountingUnitId,
      target_unit_id: beneficiaryUnitId,
      position_id: '',
      personnel_id: beneficiaryPersonId,
      source_personnel_id: '',
      movement_kind: 'restitution',
      movement_reason: isAr
        ? `استرجاع العتاد المسلم بموجب سند C12 رقم ${formatC12DisplayNumber(document.number)}`
        : `Réintégration du matériel distribué selon le C12 N° ${formatC12DisplayNumber(document.number)}`,
      equipment_return_states: {},
      clone_from_document_id: document.id,
      c11_operation: 'receipt',
      c11_supplier_name: '',
      c11_recipient_name: '',
      c11_supporting_document: '',
      c11_registry_number: '',
      c11_dispatch_reference: '',
      c11_transfer_reference: '',
      c11_movement_order_number: '',
      c11_movement_order_date: '',
      c11_plan_year: '',
      c11_document_date: new Date().toISOString().slice(0, 10),
      c11_exit_voucher_number: '',
      c11_exit_voucher_date: '',
      c11_is_out_of_plan: false,
      c11_expected_lines: [{ designation: '', quantity: 1 }],
      equipment_ids: sourceEquipmentIds,
      equipment_components_selection: {},
      equipment_components_customizations: {},
      consumable_quantities: {},
      notes: isAr
        ? `استرجاع العتاد المسلم بموجب سند التوزيع C12 رقم ${formatC12DisplayNumber(document.number)}.`
        : `Réintégration du matériel affecté sous le C12 N° ${formatC12DisplayNumber(document.number)}.`,
    });

    if (beneficiaryPersonId) {
      fetch(`/api/consumables?personnelId=${encodeURIComponent(beneficiaryPersonId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.consumables) setReintegrableConsumables(d.consumables);
        })
        .catch(() => {});
    }

    setShowCreateModal(true);
  };

  const includeOnlyDurableConsumablesFromSource = () => {
    if (!sourceDistributionDoc) return;
    const items = (sourceDistributionDoc.items || []).filter((item) => item.consumable_id && isDurableConsumable(item));
    const next = {};
    for (const item of items) {
      next[item.consumable_id] = item.quantity_delivered || 1;
    }
    setCreateForm((prev) => ({ ...prev, consumable_quantities: next }));
  };

  const includeAllSourceConsumables = () => {
    if (!sourceDistributionDoc) return;
    const items = (sourceDistributionDoc.items || []).filter((item) => item.consumable_id);
    const next = {};
    for (const item of items) {
      next[item.consumable_id] = item.quantity_delivered || 1;
    }
    setCreateForm((prev) => ({ ...prev, consumable_quantities: next }));
  };

  const clearAllConsumables = () => {
    setCreateForm((prev) => ({ ...prev, consumable_quantities: {} }));
  };

  const openCreateDocument = () => {
    setC12Scope('all');
    setC12CategoryId('');
    setC12CategoryLabel('');
    setSourceDistributionDoc(null);
    setCreateForm((current) => ({
      ...current,
      source_unit_id: current.source_unit_id || defaultAccountingUnitId,
      target_unit_id: current.target_unit_id || '',
    }));
    setShowCreateModal(true);
  };

  return (
    <div className="documents-page space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <div>
          <div className="flex items-center space-x-3 space-x-reverse">
            <div className="h-10 w-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-md">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-800">{t('documents.title')}</h1>
              <p className="text-sm text-slate-500 font-medium">
                {t('documents.subtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-2 space-x-reverse">
          <Link
            href="/import?type=c11"
            className="flex items-center space-x-1.5 space-x-reverse px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all shadow-2xs"
            title={language === 'ar' ? 'استيراد السندات C11 / C12 وتحميل النماذج' : 'Importer des documents C11 / C12 et télécharger les modèles'}
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            <span>{language === 'ar' ? 'النماذج والاستيراد' : 'Modèles & Importation'}</span>
          </Link>
          {canManageDocuments && <button
            onClick={openCreateDocument}
            className="flex items-center space-x-2 space-x-reverse px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" />
            <span>{t('documents.create')}</span>
          </button>}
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

      {/* Filter tabs */}
      <div className="documents-filters bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-2">
          {[
            { id: '', label: language === 'ar' ? 'كافة السندات' : 'Tous les documents' },
            { id: 'C12', label: language === 'ar' ? 'سندات C12 (توزيع / إرجاع)' : 'Bons C12 Distribution / Réintégration' },
            { id: 'C11', label: language === 'ar' ? 'سندات الإدخال C11' : 'Bons d’Entrée C11' },
            { id: 'C7', label: language === 'ar' ? 'أوامر الإصلاح C7' : 'Ordres de Réparation C7' },
            { id: 'journal_c13', label: language === 'ar' ? 'دفتر حركة المواد C13' : 'Journal des mouvements C13' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                filterType === tab.id 
                  ? 'bg-teal-700 text-white shadow-sm' 
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2">
          <div className="relative min-w-[18rem] flex-[2_1_22rem]">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              placeholder={filterType === 'journal_c13'
                ? (language === 'ar' ? 'بحث في دفتر اليومية C13 بالرقم، التعيين أو العتاد...' : 'Recherche journal C13 par n°, détails, matériel...')
                : (language === 'ar' ? 'بحث برقم السند، المصلحة (الرمز أو الاسم)، المستفيد، العتاد...' : 'Recherche par n°, service (code ou nom), bénéficiaire, matériel...')}
              className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </div>
          {filterType !== 'journal_c13' && (
            <>
              <select
                value={filterService}
                onChange={(e) => { setFilterService(e.target.value); setPage(1); }}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 outline-none focus:border-teal-600 max-w-[220px]"
                title={language === 'ar' ? 'تصفية حسب المصلحة / الهيكل' : 'Filtrer par structure / service'}
              >
                <option value="">{language === 'ar' ? 'كافة المصالح والهياكل' : 'Toutes les structures'}</option>
                {units.filter((u) => u.is_active).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code ? `[${u.code}] ` : ''}{language === 'ar' ? (u.name_ar || u.name) : (u.name_fr || u.name)}
                  </option>
                ))}
              </select>

              <select
                value={filterStatus}
                onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 outline-none"
              >
                <option value="">{t('documents.allStatuses')}</option>
                <option value="Draft">{t('status.Draft')}</option>
                <option value="Approved">{t('status.Approved')}</option>
                <option value="Executed">{t('status.Executed')}</option>
                <option value="Cancelled">{t('status.Cancelled')}</option>
              </select>
            </>
          )}
        </div>
      </div>

      {filterType === 'journal_c13' ? (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-slate-800 font-black text-sm">
              <FileCheck2 className="h-4 w-4 text-teal-700" />
              <span>{language === 'ar' ? 'دفتر اليومية لتسجيل حركة المواد (سجل C13)' : 'Journal des mouvements de matières (Registre C13)'}</span>
            </div>
            <span className="text-xs font-mono font-bold bg-teal-50 text-teal-800 px-3 py-1 rounded-full border border-teal-200">
              {journalEntries.length} {language === 'ar' ? 'حركة مسجلة' : 'enregistrements'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="documents-list-table w-full text-right">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-xs uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-4 text-center">{language === 'ar' ? 'رقم السند المرجعي' : 'N° Document'}</th>
                  <th className="py-3.5 px-4 text-center">{language === 'ar' ? 'اتجاه الحركة' : 'Direction'}</th>
                  <th className="py-3.5 px-4">{language === 'ar' ? 'تاريخ وقيد الحركة' : 'Date d’enregistrement'}</th>
                  <th className="py-3.5 px-4">{language === 'ar' ? 'العتاد ورقم الجرد' : 'Équipement / Inventaire'}</th>
                  <th className="py-3.5 px-4">{language === 'ar' ? 'التفاصيل والبيان' : 'Détails & libellé'}</th>
                  <th className="py-3.5 px-4 text-center">{language === 'ar' ? 'معاينة' : 'Aperçu'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="py-12 text-center text-slate-400 font-bold">{t('documents.loading')}</td>
                  </tr>
                ) : journalEntries.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-12 text-center text-slate-400 font-semibold">{t('documents.noResults')}</td>
                  </tr>
                ) : (
                  journalEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-center">
                        <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 font-black border border-teal-200">
                          {formatDocumentNumber(entry.document_number)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                          entry.direction?.toLowerCase().includes('entrée') || entry.direction?.includes('دخول')
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {entry.direction}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                        {entry.recorded_at ? formatDateTime(entry.recorded_at) : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{entry.inventory_number || '—'}</div>
                        <div className="text-[11px] text-slate-500">{entry.equipment_designation || entry.model || ''}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-md">
                        <div className="line-clamp-2" title={entry.details}>{entry.details || '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {entry.doc_id ? (
                          <button
                            type="button"
                            onClick={() => openDocumentById(entry.doc_id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-lg font-bold border border-teal-200 text-xs"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{language === 'ar' ? 'معاينة' : 'Aperçu'}</span>
                          </button>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Documents Table */
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="documents-list-table w-full text-start">
            <colgroup>
              <col style={{ width: '13%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '17%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '15%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '12%' }} />
            </colgroup>
            <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-xs uppercase tracking-wider">
              <tr>
                <SortableTableHeader column="type" label={t('documents.type')} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="number" label={language === 'ar' ? 'رقم السند' : 'N° Document'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="issued_at" label={t('documents.issueDate')} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <SortableTableHeader column="units" label={language === 'ar' ? 'المصلحة المستفيدة' : 'Service destinataire'} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} className="py-3.5 px-4" />
                <th className="py-3.5 px-4 text-start font-bold">{language === 'ar' ? 'المستفيد / الفرد' : 'Bénéficiaire'}</th>
                <th className="py-3.5 px-4 text-start font-bold">{language === 'ar' ? 'الغرض / الملاحظة' : 'Objet / Remarque'}</th>
                <SortableTableHeader column="status" label={t('documents.status')} sortBy={sortBy} sortDirection={sortDirection} onSort={toggleSort} align="center" className="py-3.5 px-4 text-center" />
                <th className="py-3.5 px-4 text-center font-bold">{t('documents.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400 font-bold">
                    {t('documents.loading')}
                  </td>
                </tr>
              ) : documents.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400 font-semibold">
                    {t('documents.noResults')}
                  </td>
                </tr>
              ) : (
                documents.map((doc) => {
                  const isHighlighted = highlightedDocId === doc.id;
                  const isFullyReintegrated = Boolean(doc.reintegration_info?.is_fully_reintegrated);
                  const isPartialReintegrated = Boolean(doc.reintegration_info?.is_partially_reintegrated);
                  const restNumbers = doc.reintegration_info?.reintegration_numbers || [];

                  return (
                    <tr key={doc.id} className={`transition-colors ${
                      isHighlighted ? 'bg-teal-50/70 border-r-4 border-teal-600' :
                      isFullyReintegrated ? 'bg-slate-50/70 hover:bg-slate-100/80 opacity-95' :
                      'hover:bg-slate-50/80'
                    }`}>
                      {/* 1. Type Badge */}
                      <td className="py-3 px-4 font-black">
                        {getDocTypeBadge(doc, language)}
                      </td>

                      {/* 2. Numéro (only the number) */}
                      <td className="py-3 px-4 font-mono font-black text-slate-900 text-sm" dir="ltr">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>
                            {doc.type === 'C12' 
                              ? formatC12DisplayNumber(doc.display_number || doc.cancelled_original_number || doc.number) 
                              : (doc.display_number || doc.cancelled_original_number || doc.number)}
                          </span>
                          {isFullyReintegrated && (
                            <span
                              className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs"
                              title={language === 'ar' ? `هذا السند غير ساري المفعول لأن جميع عتاده استُرجع بموجب ${restNumbers.join('، ') || 'سند استرجاع'}` : `Ce document n'est plus valable : tout le matériel a été réintégré via ${restNumbers.join(', ') || 'C12R'}`}
                            >
                              {language === 'ar' ? 'غير ساري (مُسترجع)' : 'Caduc (Réintégré)'}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 3. Date d'émission */}
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">
                        {formatDate(doc.issued_at)}
                      </td>

                      {/* 4. Service destinataire (Structure émettrice enlevée) */}
                      <td className="py-3 px-4">
                        {doc.target_unit_name ? (
                          <div className="text-xs">
                            <div className="font-bold text-slate-900">
                              {language === 'ar' ? (doc.target_unit_name_ar || doc.target_unit_name) : (doc.target_unit_name_fr || doc.target_unit_name)}
                            </div>
                            {doc.target_unit_code && (
                              <span className="inline-block mt-0.5 font-mono text-[10px] text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200" dir="ltr">
                                {doc.target_unit_code}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>

                      {/* 5. Personne / Bénéficiaire */}
                      <td className="py-3 px-4">
                        {getBeneficiaryDisplay(doc, language)}
                      </td>

                      {/* 6. Objet / Remarque */}
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                        <div className="line-clamp-2" title={doc.notes || doc.title || ''}>
                          {doc.notes || doc.title || '—'}
                        </div>
                        {doc.type === 'C7' && doc.items?.[0] && (
                          <div className="mt-1 font-mono text-[11px] font-bold text-amber-800 bg-amber-50/90 px-2 py-0.5 rounded border border-amber-200/90 inline-block">
                            {doc.items[0].inventory_number || doc.items[0].registration_number}
                          </div>
                        )}
                      </td>

                      {/* 7. Statut */}
                      <td className="py-3 px-4 text-center">
                        <div className="flex flex-col items-center gap-1">
                          {getStatusBadge(doc.status)}
                          {isFullyReintegrated ? (
                            <span
                              className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-700 border border-slate-300"
                              title={language === 'ar' ? `تم استرجاع كامل العتاد بموجب ${restNumbers.join('، ') || 'سند استرجاع'}` : `Réintégré par ${restNumbers.join(', ') || 'C12R'}`}
                            >
                              {language === 'ar' ? 'مُسترجع كلياً' : 'Totalement réintégré'}
                            </span>
                          ) : isPartialReintegrated ? (
                            <span
                              className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200"
                              title={language === 'ar' ? `تم استرجاع ${doc.reintegration_info.reintegrated_equipment_count} من أصل ${doc.reintegration_info.total_equipment_count} عتاد` : `Réintégré ${doc.reintegration_info.reintegrated_equipment_count}/${doc.reintegration_info.total_equipment_count} équipement(s)`}
                            >
                              {language === 'ar' ? 'استرجاع جزئي' : 'Réintégration partielle'}
                            </span>
                          ) : null}
                          {doc.sent_at && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800" title={formatDateTime(doc.sent_at)}>{t('documents.sent')}</span>}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="documents-row-actions">
                          {canManageDocuments && doc.type === 'C12' && doc.status !== 'Cancelled' && !doc.snapshot?.maintenance_case_id && (
                            <button
                              onClick={() => editC12(doc)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100"
                              title={isAr ? 'تعديل عناصر السند أو رقمه' : 'Modifier les articles ou le numéro du C12'}
                              aria-label={isAr ? 'تعديل السند' : 'Modifier le C12'}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>{isAr ? 'تعديل' : 'Modifier'}</span>
                            </button>
                          )}
                          {canManageDocuments && ['C11', 'C7'].includes(doc.type) && doc.status !== 'Cancelled' && !doc.acquisition_order_id && !doc.snapshot?.maintenance_case_id && (
                            <button type="button" onClick={() => editStandalone(doc)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100">
                              <Edit3 className="h-3.5 w-3.5" /><span>{isAr ? 'تعديل' : 'Modifier'}</span>
                            </button>
                          )}
                          {canManageDocuments && doc.type === 'C12' && (
                            <button
                              onClick={() => cloneC12(doc)}
                              className="p-1.5 text-blue-700 hover:bg-blue-50 rounded-lg"
                              title={t('documents.clone')}
                              aria-label={t('documents.clone')}
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                          )}
                          {canManageDocuments && doc.type === 'C12' && doc.movement_kind !== 'restitution' && doc.snapshot?.movement_kind !== 'restitution' && !/restitution|reintegration|استرجاع/i.test(doc.title || '') && (
                            isFullyReintegrated ? (
                              <span
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 font-bold text-xs border border-slate-200 cursor-not-allowed select-none"
                                title={language === 'ar' ? `تم استرجاع كامل العتاد المسجل في هذا السند مسبقاً بموجب ${restNumbers.join('، ') || 'سند استرجاع'}` : `Tout le matériel de ce bon a déjà été réintégré via ${restNumbers.join(', ') || 'C12R'}`}
                              >
                                <CheckCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                <span>{language === 'ar' ? 'تم الاسترجاع' : 'Tout réintégré'}</span>
                              </span>
                            ) : (
                              <button
                                onClick={() => createRestitutionFromC12(doc)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-900 hover:text-white font-black text-xs border border-amber-500/30 transition shadow-2xs"
                                title={language === 'ar' ? 'تحرير سند C12 استرجاع لهذا العتاد' : 'Créer un C12 de réintégration pour ce matériel'}
                                aria-label={language === 'ar' ? 'تحرير سند C12 استرجاع' : 'Créer C12 réintégration'}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>{language === 'ar' ? 'C12 استرجاع' : 'C12 Réintégration'}</span>
                              </button>
                            )
                          )}
                          {/* Official Form Preview & Print */}
                          <button
                            onClick={() => setPreviewDoc(doc)}
                            className="documents-preview-action inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 font-bold text-teal-800 hover:bg-teal-100"
                            title={t('documents.preview')}
                          >
                            <Eye className="h-4 w-4" />
                            <span>{language === 'ar' ? 'معاينة' : 'Aperçu'}</span>
                          </button>

                          {canManageDocuments && ['Draft', 'Submitted', 'Verified', 'Approved'].includes(doc.status) && doc.type === 'C12' && (
                            <button
                              onClick={() => handleAction(doc.id, 'execute')}
                              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg font-bold flex items-center space-x-1 space-x-reverse"
                              title={t('documents.completeLegacy')}
                            >
                              <CheckCircle className="h-3.5 w-3.5" />
                              <span>{t('documents.completeLegacy')}</span>
                            </button>
                          )}
                          {canManageDocuments && !doc.sent_at && ['Executed', 'Approved'].includes(doc.status) && (
                            <button
                              onClick={() => handleAction(doc.id, 'mark_sent')}
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 font-bold text-blue-800 hover:bg-blue-100"
                              title={t('documents.markSent')}
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>{t('documents.markSent')}</span>
                            </button>
                          )}

                          {/* Cancel Document */}
                          {canManageDocuments && !doc.sent_at && ['Draft', 'Submitted', 'Verified', 'Approved', 'Executed'].includes(doc.status) && (
                            <button
                              onClick={() => {
                                if (confirm(t('documents.cancelConfirm'))) {
                                  handleAction(doc.id, 'cancel');
                                }
                              }}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-lg"
                              title={t('documents.cancelHelp')}
                            >
                              <XCircle className="h-4 w-4" />
                            </button>
                          )}

                          {/* Secure cascade deletion: restores state/stock and removes linked workflow records. */}
                          {canDeleteDocument(doc) && (
                            <button
                              type="button"
                              onClick={() => openDeleteC12(doc)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-600 hover:text-white transition"
                              title={language === 'ar' ? 'حذف السند والوثائق المرتبطة بالتتابع' : 'Supprimer ce document et ses pièces liées en cascade'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{language === 'ar' ? 'حذف' : 'Supprimer'}</span>
                            </button>
                          )}

                          {/* Permanent Delete for Cancelled Document */}
                          {canManageDocuments && doc.status === 'Cancelled' && (
                            <button
                              onClick={() => handleDeletePermanent(doc)}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition"
                              title={language === 'ar' ? 'حذف تام لهذا السند الملغى' : 'Supprimer définitivement ce document annulé'}
                              aria-label={language === 'ar' ? 'حذف تام للسند الملغى' : 'Supprimer définitivement'}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {totalDocuments > 20 && filterType !== 'journal_c13' && (
        <nav className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm font-semibold" aria-label={language === 'ar' ? 'صفحات السندات' : 'Pages des documents'}>
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-teal-800 disabled:opacity-40">{language === 'ar' ? 'السابق' : 'Précédent'}</button>
          <span>{page} / {Math.ceil(totalDocuments / 20)}</span>
          <button type="button" disabled={page >= Math.ceil(totalDocuments / 20) || loading} onClick={() => setPage((current) => current + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-teal-800 disabled:opacity-40">{language === 'ar' ? 'التالي' : 'Suivant'}</button>
        </nav>
      )}

      {/* CREATE DOCUMENT MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[1.75rem] w-[97vw] max-w-[1680px] shadow-2xl border border-slate-200 max-h-[95vh] overflow-y-auto">
            <div className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 py-3 backdrop-blur-xl">
              <div>
                <div className="mb-1 flex items-center gap-2">
                  <span className="rounded-full bg-teal-100 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-teal-800">{t('documents.c12Steps')}</span>
                  {c12CategoryLabel && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-800">{c12CategoryLabel}</span>}
                </div>
                <h3 className="text-lg font-black text-slate-900">
                  {editingC12
                    ? (isAr ? `تعديل سند C12 رقم ${formatC12DisplayNumber(editingC12.number)}` : `Modifier le C12 N° ${formatC12DisplayNumber(editingC12.number)}`)
                    : editingStandalone ? (isAr ? `تعديل سند ${editingStandalone.type}` : `Modifier le ${editingStandalone.type}`)
                    : t('documents.modalTitle')}
                </h3>
                <p className="text-xs text-slate-600">{editingC12 ? (isAr ? 'صحح بيانات السند والمواد والمستفيد والتاريخ والرقم، ثم احفظ.' : 'Corrigez les données, les articles, le bénéficiaire, la date ou le numéro, puis enregistrez.') : t('documents.c12WizardHelp')}</p>
              </div>
              <button type="button" onClick={() => { setShowCreateModal(false); setSourceDistributionDoc(null); setEditingC12(null); setEditingStandalone(null); }} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-800" aria-label="Fermer">
                <XCircle className="h-5 w-5" />
              </button>
            </div>
            <div className="px-6 pt-4">
            {sourceDistributionDoc && (
              <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="rounded-xl bg-amber-500/20 p-2 text-amber-900 shrink-0">
                      <RotateCcw className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-amber-950">
                        {isAr
                          ? `تحرير سند C12 استرجاع عتاد (مرجع: C12 توزيع رقم ${formatC12DisplayNumber(sourceDistributionDoc.number)})`
                          : `Établissement C12 Réintégration (Réf: C12 N° ${formatC12DisplayNumber(sourceDistributionDoc.number)})`}
                      </h4>
                      <p className="text-[11px] text-amber-800 mt-0.5">
                        {isAr
                          ? `تم جلب العتاد المسلم تلقائياً (${createForm.equipment_ids.length} قطعة). المستهلكات لا تسترجع.`
                          : `Matériel du C12 sélectionné automatiquement (${createForm.equipment_ids.length} unités). Les consommables ne font pas l’objet de réintégration.`}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
            {createForm.clone_from_document_id && !sourceDistributionDoc && (
              <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-semibold text-blue-800">
                {t('documents.clonedHelp', {
                  number: documents.find((item) => item.id === createForm.clone_from_document_id)?.number || '',
                })}
              </div>
            )}
            <form onSubmit={handleCreateDocument} className={`grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-2 ${createForm.type === 'C12' ? 'xl:grid-cols-4 xl:grid-flow-row-dense' : ''}`}>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.documentType')}</label>
                <select
                  value={createForm.type}
                  disabled={Boolean(editingC12 || editingStandalone)}
                  onChange={(e) => setCreateForm({
                    ...createForm,
                    type: e.target.value,
                    number: e.target.value === 'C11' || e.target.value === 'C12' ? '' : createForm.number,
                  })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                >
                  <option value="C11">{t('documents.c11Type')}</option>
                  <option value="C12">{t('documents.c12Type')}</option>
                  <option value="C7">{t('documents.c7Type')}</option>
                </select>
              </div>

              <div>
                <label htmlFor="document-number-field" className="block text-xs font-bold text-slate-700 mb-1">
                  {t('documents.numberRequired')} {!automaticNumber && <span className="text-rose-500">*</span>}
                </label>
                <input
                  id="document-number-field"
                  type="text"
                  required={!automaticNumber}
                  readOnly={automaticNumber}
                  value={createForm.number}
                  onChange={(e) => { setC12NumberTouched(true); setC12NumberCheck(null); setCreateForm({ ...createForm, number: e.target.value }); }}
                  placeholder={automaticNumber
                    ? t('documents.numberAutomatic', { type: createForm.type, year: automaticNumberYear })
                    : editingC12 ? 'Ex. : 07/2026' : t('documents.numberPlaceholder')}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono font-bold ${automaticNumber ? 'border-teal-200 bg-teal-50 text-teal-800 cursor-default' : 'border-slate-300'}`}
                />
                {createForm.type === 'C12' ? (
                  <p className={`text-[11px] font-semibold mt-1 ${c12NumberCheck?.available === false ? 'text-rose-700' : 'text-teal-700'}`}>
                    {c12NumberCheck?.available === false
                      ? c12NumberCheck.error
                      : c12NumberCheck?.available
                        ? (isAr ? 'الرقم متاح ويمكن تعديله يدوياً' : 'Numéro disponible, modifiable sur place')
                        : (isAr ? 'جار التحقق من الرقم…' : 'Vérification du numéro…')}
                  </p>
                ) : <p className="text-[11px] leading-snug text-slate-600 mt-1 line-clamp-2" title={automaticNumber ? t('documents.automaticNumberHelp') : t('documents.uniqueNumber')}>{automaticNumber ? t('documents.automaticNumberHelp') : t('documents.uniqueNumber')}</p>}
              </div>

              {createForm.type !== 'C11' && <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{isAr ? 'تاريخ السند' : `Date du ${createForm.type}`}</label>
                <input type="date" required value={createForm.issued_at || ''}
                  onChange={(e) => setCreateForm({ ...createForm, issued_at: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              </div>}

              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.titleField')}</label>
                <input
                  type="text"
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                  placeholder={createForm.type === 'C12'
                    ? (isAr ? 'ملاحظة اختيارية تظهر في خانة الملاحظات بالسند' : 'Observation facultative imprimée sur le C12')
                    : t('documents.titlePlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
                {createForm.type === 'C12' && <p className="text-[11px] text-slate-600 mt-1">
                  {isAr ? 'يظهر هذا النص في خانة الملاحظات، دون إضافة الحزم تلقائيًا.' : 'Ce texte apparaît dans les observations, sans ajout automatique des lots.'}
                </p>}
              </div>

              <div className="col-span-2 grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.sourceUnit')}</label>
                  <UnitPicker
                    units={units}
                    value={createForm.source_unit_id}
                    onChange={(value) => setCreateForm((prev) => ({ ...prev, source_unit_id: value }))}
                    language={language}
                    required={createForm.type === 'C12'}
                    allowEmpty={createForm.type !== 'C12'}
                    // C12: only internal accounting units distribute (an external supplier such as DCNSI never does)
                    filterUnit={(unit) => Number(unit.is_accounting_entity) === 1 && (createForm.type !== 'C12' || Boolean(unit.parent_id))}
                    placeholder={t('documents.sourceUnit')}
                    emptyLabel={t('common.select')}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.targetUnit')}</label>
                  <UnitPicker
                    units={units}
                    value={createForm.target_unit_id}
                    onChange={(value) => setCreateForm((prev) => ({
                      ...prev,
                      target_unit_id: value,
                      personnel_id: '',
                      // A réintégration only lists the items held by the selected person, so its
                      // selection depends on that person; a distribution keeps the selected items.
                      ...(prev.movement_kind === 'restitution'
                        ? { equipment_ids: [], equipment_return_states: {}, consumable_quantities: {} }
                        : {}),
                    }))}
                    language={language}
                    placeholder={t('documents.targetUnit')}
                    emptyLabel={t('common.select')}
                  />
                </div>
              </div>

              {createForm.type === 'C11' && (
                <div className="col-span-2 space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                  <label className="flex items-center gap-2 rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={createForm.c11_is_out_of_plan}
                      onChange={(event) => setCreateForm({
                        ...createForm,
                        c11_is_out_of_plan: event.target.checked,
                        c11_movement_order_number: event.target.checked ? '' : createForm.c11_movement_order_number,
                        c11_movement_order_date: event.target.checked ? '' : createForm.c11_movement_order_date,
                      })}
                    />
                    <span>{t('documents.outOfPlan')}</span>
                  </label>
                  {!createForm.c11_is_out_of_plan && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.movementOrderNumber')}</label>
                        <input value={createForm.c11_movement_order_number} onChange={(e) => setCreateForm({ ...createForm, c11_movement_order_number: e.target.value })} placeholder="134/2026" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.movementOrderDate')}</label>
                        <input type="date" value={createForm.c11_movement_order_date} onChange={(e) => setCreateForm({ ...createForm, c11_movement_order_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.planYear')}</label>
                      <input value={createForm.c11_plan_year} onChange={(e) => setCreateForm({ ...createForm, c11_plan_year: e.target.value })} placeholder="2026" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.documentDate')}</label>
                      <input type="date" value={createForm.c11_document_date} onChange={(e) => setCreateForm({ ...createForm, c11_document_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.exitVoucherNumber')}</label>
                      <input value={createForm.c11_exit_voucher_number} onChange={(e) => setCreateForm({ ...createForm, c11_exit_voucher_number: e.target.value, c11_supporting_document: e.target.value })} placeholder="134/2026" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.exitVoucherDate')}</label>
                      <input type="date" value={createForm.c11_exit_voucher_date} onChange={(e) => setCreateForm({ ...createForm, c11_exit_voucher_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                  </div>
                  <div className="rounded-xl border border-teal-200 bg-white p-3 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-xs font-black text-slate-700">{t('documents.expectedArticles')}</label>
                      <button
                        type="button"
                        onClick={() => setCreateForm({
                          ...createForm,
                          c11_expected_lines: [...(createForm.c11_expected_lines || []), { designation: '', quantity: 1 }],
                        })}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-1 text-[10px] font-bold text-teal-700"
                      >
                        <Plus className="h-3 w-3" /> {t('documents.addExpectedArticle')}
                      </button>
                    </div>
                    {(createForm.c11_expected_lines || []).map((line, index) => (
                      <div key={index} className={`grid ${createForm.c11_operation === 'reform' ? 'grid-cols-[1fr_9rem_6rem_2rem]' : 'grid-cols-[1fr_6rem_2rem]'} gap-2 items-end`}>
                        <div>
                          <input
                            value={line.designation}
                            onChange={(event) => setCreateForm({
                              ...createForm,
                              c11_expected_lines: createForm.c11_expected_lines.map((item, itemIndex) => itemIndex === index ? { ...item, designation: event.target.value } : item),
                            })}
                            placeholder={t('documents.designationPlaceholder')}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                        {createForm.c11_operation === 'reform' && <label className="block text-[9px] font-bold text-slate-500">
                          N° de série
                          <input value={line.serial_number || ''} onChange={(event) => setCreateForm({
                            ...createForm,
                            c11_expected_lines: createForm.c11_expected_lines.map((item, itemIndex) => itemIndex === index ? { ...item, serial_number: event.target.value } : item),
                          })} placeholder="S/N" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs" dir="ltr" />
                        </label>}
                        <div>
                          <label className="block text-[9px] font-bold text-slate-500 mb-1">{t('documents.quantity')}</label>
                          <input
                            type="number"
                            min="1"
                            max={createForm.c11_operation === 'reform' ? 1 : undefined}
                            value={line.quantity}
                            onChange={(event) => setCreateForm({
                              ...createForm,
                              c11_expected_lines: createForm.c11_expected_lines.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item),
                            })}
                            className="w-full px-2 py-2 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setCreateForm({ ...createForm, c11_expected_lines: createForm.c11_expected_lines.filter((_, itemIndex) => itemIndex !== index) })}
                          className="mb-1 text-rose-500 hover:text-rose-700"
                          title={t('common.cancel')}
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.c11Operation')}</label>
                    <select
                      value={createForm.c11_operation}
                      onChange={(e) => setCreateForm({ ...createForm, c11_operation: e.target.value,
                        c11_expected_lines: e.target.value === 'reform'
                          ? createForm.c11_expected_lines.map((line) => ({ ...line, quantity: 1 }))
                          : createForm.c11_expected_lines })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    >
                      <option value="receipt">{t('documents.receipt')}</option>
                      <option value="delivery">{t('documents.delivery')}</option>
                      <option value="free_transfer">{t('documents.freeTransfer')}</option>
                      <option value="reform">{language === 'ar' ? 'إصلاح / شطب العتاد' : 'Réforme d’équipement (détail par N° de série)'}</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.supplier')}</label>
                      <input value={createForm.c11_supplier_name} onChange={(e) => setCreateForm({ ...createForm, c11_supplier_name: e.target.value })} placeholder={t('documents.supplierPlaceholder')} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.recipient')}</label>
                      <input value={createForm.c11_recipient_name} onChange={(e) => setCreateForm({ ...createForm, c11_recipient_name: e.target.value })} placeholder={t('documents.recipientPlaceholder')} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.supportingDocument')}</label>
                      <input value={createForm.c11_supporting_document} onChange={(e) => setCreateForm({ ...createForm, c11_supporting_document: e.target.value })} placeholder={t('documents.supportingDocumentPlaceholder')} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.registryNumber')}</label>
                      <input value={createForm.c11_registry_number} onChange={(e) => setCreateForm({ ...createForm, c11_registry_number: e.target.value })} placeholder={t('documents.registryNumberPlaceholder')} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.dispatchReference')}</label>
                      <input value={createForm.c11_dispatch_reference} onChange={(e) => setCreateForm({ ...createForm, c11_dispatch_reference: e.target.value })} placeholder={t('documents.dispatchReferencePlaceholder')} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.transferReference')}</label>
                      <input value={createForm.c11_transfer_reference} onChange={(e) => setCreateForm({ ...createForm, c11_transfer_reference: e.target.value })} placeholder={t('documents.transferReferencePlaceholder')} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                    </div>
                  </div>
                </div>
              )}

              {createForm.type === 'C12' && (<>
                <div className="col-span-2 grid content-start gap-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-3 sm:grid-cols-2 xl:col-start-3 xl:row-start-1 xl:row-span-3">
                  {c12CategoryLabel && (
                    <div className="sm:col-span-2 flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-white px-4 py-2 text-xs">
                      <div>
                        <span className="block font-black text-teal-900">{t('documents.categorySelection')}</span>
                        <span className="text-slate-700">{c12CategoryLabel}</span>
                      </div>
                      <button type="button" onClick={() => { setC12Scope('all'); setC12CategoryId(''); setC12CategoryLabel(''); }} className="rounded-lg bg-slate-100 px-3 py-1.5 font-bold text-slate-600 hover:bg-slate-200">
                        {t('documents.showAllCategories')}
                      </button>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.movementType')}</label>
                    <select
                      value={createForm.movement_kind}
                      onChange={(e) => setCreateForm({
                        ...createForm,
                        movement_kind: e.target.value,
                        personnel_id: '',
                        source_personnel_id: '',
                        equipment_ids: [],
                        equipment_return_states: {},
                        consumable_quantities: e.target.value === 'reassignment' ? {} : createForm.consumable_quantities,
                      })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
                    >
                      <option value="distribution">{t('documents.distribution')}</option>
                      <option value="restitution">{t('documents.restitution')}</option>
                      <option value="reassignment">{t('documents.reassignment')}</option>
                    </select>
                  </div>
                  {createForm.movement_kind === 'reassignment' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.currentHolder')}</label>
                      <select
                        value={createForm.source_personnel_id}
                        onChange={(e) => setCreateForm({ ...createForm, source_personnel_id: e.target.value, equipment_ids: [] })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
                      >
                        <option value="">{t('documents.selectCurrentHolder')}</option>
                        {personnel.filter((person) => person.status === 'ACTIVE').map((person) => (
                          <option key={person.id} value={person.id}>
                            {language === 'ar' ? (person.full_name_ar || `${person.last_name} ${person.first_name}`) : `${person.last_name} ${person.first_name}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {createForm.movement_kind === 'reassignment' ? t('documents.newBeneficiary') : t('documents.beneficiary')}
                    </label>
                    <select
                      value={createForm.personnel_id}
                      onChange={(e) => {
                        const selectedPerson = personnel.find((person) => person.id === e.target.value);
                        setCreateForm({
                          ...createForm,
                          personnel_id: e.target.value,
                          target_unit_id: selectedPerson?.organizational_unit_id || createForm.target_unit_id,
                          position_id: selectedPerson?.position_id || createForm.position_id,
                          // Only a réintégration depends on the person (it lists what they hold).
                          ...(createForm.movement_kind === 'restitution'
                            ? { equipment_ids: [], equipment_return_states: {}, consumable_quantities: {} }
                            : {}),
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
                    >
                      <option value="">{t('documents.selectPerson')}</option>
                      {eligiblePersonnel.map((person) => (
                        <option key={person.id} value={person.id}>
                          {language === 'ar' ? (person.full_name_ar || `${person.last_name} ${person.first_name}`) : `${person.last_name} ${person.first_name}`}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-600 mt-1">{t('documents.personFilterHelp')}</p>
                  </div>
                  <div className={createForm.movement_kind === 'reassignment' ? '' : 'sm:col-span-2'}>
                    <label className="block text-xs font-bold text-slate-700 mb-1">{t('documents.movementReason')}</label>
                    <input
                      value={createForm.movement_reason}
                      onChange={(e) => setCreateForm({ ...createForm, movement_reason: e.target.value })}
                      placeholder={t('documents.movementReasonPlaceholder')}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                    />
                  </div>
                </div>

                {/* Items: catalogue and basket side by side on wide screens, each scrolling on its own. */}
                <div className="col-span-2 xl:col-span-4 grid items-start gap-4 lg:grid-cols-2">
                  {/* ======================================================== */}
                  {/* ZONE 1: DEDICATED BASKET OF SELECTED ITEMS (العناصر المحددة للسند) */}
                  {/* ======================================================== */}
                  <div className="rounded-2xl border-2 border-teal-300 bg-white p-4 shadow-sm space-y-4 lg:order-2 lg:max-h-[62vh] lg:overflow-y-auto">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-teal-100">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-xl bg-teal-600 text-white flex items-center justify-center font-bold shadow-xs">
                          <Package className="h-4 w-4" />
                        </div>
                        <div>
                          <h4 className="text-sm font-black text-slate-900">
                            {t('documents.selectedBasket')}
                          </h4>
                          <p className="text-[11px] text-slate-600">
                            {isAr ? 'قائمة العتاد والمواد المستهلكة التي سيتم تسجيلها وإدراجها رسمياً في سند C12' : 'Matériels et consommables inscrits officiellement sur ce document C12'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black px-3 py-1 rounded-full bg-teal-100 text-teal-800 border border-teal-300">
                          {isAr ? (
                            <>المحدد: <strong className="font-mono text-sm">{selectedEquipmentItems.length}</strong> عتاد · <strong className="font-mono text-sm">{selectedConsumableItems.length}</strong> مستهلكات</>
                          ) : (
                            <>Sélection : <strong className="font-mono text-sm">{selectedEquipmentItems.length}</strong> matériel(s) · <strong className="font-mono text-sm">{selectedConsumableItems.length}</strong> consommable(s)</>
                          )}
                        </span>
                        {(selectedEquipmentItems.length > 0 || selectedConsumableItems.length > 0) && (
                          <button
                            type="button"
                            onClick={clearAllSelectedItems}
                            className="text-xs font-bold text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200 transition-colors"
                          >
                            {t('documents.clearBasket')}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* EMPTY STATE */}
                    {selectedEquipmentItems.length === 0 && selectedConsumableItems.length === 0 ? (
                      <div className="py-8 text-center border-2 border-dashed border-teal-200 rounded-xl bg-teal-50/20">
                        <Package className="h-8 w-8 mx-auto text-teal-300 mb-1.5" />
                        <p className="font-bold text-sm text-slate-700">{t('documents.emptyBasket')}</p>
                        <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                          {t('documents.emptyBasketHelp')}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* 1. SELECTED EQUIPMENT LIST */}
                        {selectedEquipmentItems.length > 0 && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs font-black text-slate-700 px-1">
                              <span className="flex items-center gap-1.5">
                                <Monitor className="h-3.5 w-3.5 text-teal-700" />
                                {t('documents.selectedEquipment')} ({selectedEquipmentItems.length}):
                              </span>
                            </div>

                            <div className="space-y-2.5">
                              {selectedEquipmentItems.map((item, index) => {
                                const lotInfo = getLotStatusInfo(item, language);
                                const comps = parseEquipmentComponents(item.components_json);
                                const selectedCompIds = createForm.equipment_components_selection?.[item.id] ?? comps.map((c) => c.id);
                                const isPartial = comps.length > 0 && selectedCompIds.length < comps.length;

                                return (
                                  <div
                                    key={item.id}
                                    className={`px-3 py-2 rounded-xl bg-white border transition-all ${
                                      isPartial ? 'border-amber-300 ring-1 ring-amber-100' : 'border-slate-200 hover:border-teal-300'
                                    } space-y-2`}
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="flex items-start gap-2.5 min-w-0">
                                        <span className="mt-0.5 h-5 min-w-6 px-1 rounded bg-teal-100 text-teal-900 font-mono font-black text-[11px] flex items-center justify-center shrink-0">
                                          {index + 1}
                                        </span>
                                        <div
                                          className="min-w-0"
                                          title={`${(!isAr && (item.custodian_unit_name_fr || item.accounting_unit_name_fr)) ? (item.custodian_unit_name_fr || item.accounting_unit_name_fr) : (item.custodian_unit_name || item.accounting_unit_name) || ''} · ${isAr ? (item.location_name || 'المخزن الرئيسي') : (item.location_name === 'المخزن 2' ? 'Magasin 2' : (item.location_name === 'موزع' ? 'Déployé' : 'Magasin Principal'))}`}
                                        >
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-black text-sm text-slate-900 truncate">
                                              {item.designation}
                                            </span>
                                            {item.category_name && (
                                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold border border-slate-200">
                                                {isAr ? (item.category_name_ar || item.category_name) : (item.category_name_fr || item.category_name)}
                                              </span>
                                            )}
                                            {lotInfo.isIncomplete && (
                                              <span
                                                className="text-[10px] px-2 py-0.5 rounded-full font-black bg-amber-100 text-amber-950 border border-amber-300 flex items-center gap-1 shadow-2xs"
                                                title={lotInfo.tooltipText}
                                              >
                                                <AlertTriangle className="h-3 w-3 text-amber-700 shrink-0" />
                                                <span>{isAr ? `Lot منقوص (${lotInfo.activeCount}/${lotInfo.totalCount})` : `Lot incomplet (${lotInfo.activeCount}/${lotInfo.totalCount})`}</span>
                                              </span>
                                            )}
                                            {comps.length > 0 && (
                                              <button
                                                type="button"
                                                onClick={() => setExpandedBasketLots((current) => ({ ...current, [item.id]: !current[item.id] }))}
                                                aria-expanded={Boolean(expandedBasketLots[item.id])}
                                                className={`text-[11px] px-2 py-0.5 rounded-full font-black inline-flex items-center gap-1 ${
                                                  isPartial ? 'bg-amber-100 text-amber-950 border border-amber-400' : 'bg-teal-100 text-teal-950 border border-teal-300'
                                                } hover:brightness-95`}
                                              >
                                                <Cpu className="h-3 w-3" />
                                                {isPartial
                                                  ? (isAr ? `توزيع جزئي ${selectedCompIds.length}/${comps.length}` : `Partiel ${selectedCompIds.length}/${comps.length}`)
                                                  : (isAr ? `المكوّنات ${comps.length}` : `Composants ${comps.length}`)}
                                                <span aria-hidden="true">{expandedBasketLots[item.id] ? '▴' : '▾'}</span>
                                              </button>
                                            )}
                                            {item.parent_lot_number && (
                                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-blue-100 text-blue-900 border border-blue-300">
                                                {isAr ? `أصل: Lot ${item.parent_lot_number}` : `Origine : Lot ${item.parent_lot_number}`}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-2 text-xs mt-1 flex-wrap">
                                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 font-mono font-bold text-white" dir="ltr">
                                              <span className="text-slate-400 font-sans text-[10px]">S/N</span>
                                              {item.serial_number || (isAr ? 'غير متوفر' : 'Non disponible')}
                                            </span>
                                            <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 font-bold text-teal-900">
                                              <span className="text-teal-600 text-[10px]">{isAr ? 'العلامة / الطراز' : 'Marque / Modèle'}</span>
                                              <span dir="ltr">{[item.brand, item.model].filter(Boolean).join(' · ') || '—'}</span>
                                            </span>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        {createForm.movement_kind === 'restitution' && (
                                          <div className="w-36">
                                            <select
                                              value={createForm.equipment_return_states?.[item.id] || 'Functional'}
                                              onChange={(event) => setCreateForm({
                                                ...createForm,
                                                equipment_return_states: {
                                                  ...(createForm.equipment_return_states || {}),
                                                  [item.id]: event.target.value,
                                                },
                                              })}
                                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold"
                                            >
                                              <StateOptions states={RETURN_TECHNICAL_STATES} />
                                            </select>
                                          </div>
                                        )}

                                        {/* RED DELETE BUTTON */}
                                        <button
                                          type="button"
                                          onClick={() => removeEquipmentFromSelection(item.id)}
                                          className="p-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-600 hover:text-white transition-colors"
                                          title={t('documents.removeFromDocument')}
                                          aria-label={`${t('documents.removeFromDocument')} : ${item.designation}`}
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* LOT COMPONENT BREAKDOWN & EDITING (folded by default) */}
                                    {comps.length > 0 && expandedBasketLots[item.id] && (
                                      <div className="ms-6 p-2.5 rounded-xl bg-slate-50 border border-teal-200 space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                          <span className="font-black text-teal-950 flex items-center gap-1.5">
                                            <Cpu className="h-3.5 w-3.5 text-teal-700" />
                                            {isAr ? `مكوّنات الحزمة الموزعة في سند C12 (${selectedCompIds.length} من ${comps.length}):` : `Composants du lot inclus dans le C12 (${selectedCompIds.length}/${comps.length}) :`}
                                          </span>
                                          <div className="flex items-center gap-2 text-[10px]">
                                            <button
                                              type="button"
                                              onClick={() => selectAllDocModalComponents(item.id)}
                                              className="text-teal-700 hover:text-teal-900 font-bold hover:underline"
                                            >
                                              {isAr ? 'توزيع كامل (Lot)' : 'Tout inclure (Lot)'}
                                            </button>
                                            <span className="text-slate-300">|</span>
                                            <button
                                              type="button"
                                              onClick={() => clearAllDocModalComponents(item.id)}
                                              className="text-amber-700 hover:text-amber-900 font-bold hover:underline"
                                            >
                                              {isAr ? 'إلغاء التحديد' : 'Désélectionner'}
                                            </button>
                                          </div>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2.5">
                                          {comps.map((comp) => {
                                            const isChecked = selectedCompIds.includes(comp.id);
                                            const custom = createForm.equipment_components_customizations?.[comp.id];
                                            const effectiveDesig = custom?.designation?.trim() || comp.designation;
                                            const effectiveSerial = custom?.serial_number !== undefined
                                              ? custom.serial_number
                                              : (comp.serial_number || (comp.component_type === 'SYSTEM_UNIT' ? item.serial_number : null));
                                            const effectiveBrand = custom?.brand !== undefined ? custom.brand : (comp.brand || item.brand);
                                            const effectiveModel = custom?.model !== undefined ? custom.model : (comp.model || item.model);
                                            const effectiveInv = custom?.inventory_number?.trim()
                                              || comp.inventory_number
                                              || `${item.inventory_number}/${String(comp.sort_order || 1).padStart(2, '0')}`;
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
                                                        onChange={() => toggleDocModalComponent(item.id, comp.id)}
                                                        className="rounded text-teal-600 focus:ring-teal-500 h-4 w-4 shrink-0"
                                                      />
                                                      <span className={`font-black text-xs truncate ${isChecked ? 'text-slate-900' : 'line-through text-slate-400'}`}>
                                                        {effectiveDesig}
                                                      </span>
                                                    </label>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                      {comp.parent_lot_number && comp.parent_lot_number !== item.inventory_number && (
                                                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold border border-blue-200" title={isAr ? `أصل المكوّن: مقتطع من ${comp.parent_lot_number}` : `Origine : extrait de ${comp.parent_lot_number}`}>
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
                                                          {isAr ? 'في C12' : 'Inclus C12'}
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
                                                      <span className="text-amber-800 font-sans font-bold text-[9px]">{isAr ? 'صلة الحزمة (Lot):' : 'Lien du lot :'}</span>
                                                      <span className="font-bold text-amber-950 font-mono" dir="ltr">Lot {comp.parent_lot_number || item.inventory_number}</span>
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
                                                    onClick={() => setEditingDocComponent({
                                                      equipmentId: item.id,
                                                      parentInventoryNumber: item.inventory_number,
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
                                                      onClick={() => toggleDocModalComponent(item.id, comp.id)}
                                                      className="text-amber-700 hover:text-amber-900 font-bold flex items-center gap-1 hover:underline p-1 rounded hover:bg-amber-50 transition-colors"
                                                      title={isAr ? "اقتطاع هذا المكوّن وعدم إدراجه في السند" : "Détacher ce composant"}
                                                    >
                                                      <MinusCircle className="h-3 w-3" />
                                                      <span>{isAr ? 'اقتطاع' : 'Détacher'}</span>
                                                    </button>
                                                  ) : (
                                                    <button
                                                      type="button"
                                                      onClick={() => toggleDocModalComponent(item.id, comp.id)}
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

                        {/* 2. SELECTED CONSUMABLES LIST */}
                        {selectedConsumableItems.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between text-xs font-black text-slate-700 px-1">
                              <span className="flex items-center gap-1.5">
                                <Package className="h-3.5 w-3.5 text-teal-700" />
                                {t('documents.selectedConsumables')} ({selectedConsumableItems.length}):
                              </span>
                            </div>

                            <div className="grid grid-cols-1 2xl:grid-cols-2 gap-2">
                              {selectedConsumableItems.map((item) => {
                                const maxStock = consumableMaxQuantity(item);
                                return (
                                  <div
                                    key={item.id}
                                    className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-teal-300 flex items-center justify-between gap-3"
                                  >
                                    <div className="min-w-0">
                                      <span className="block text-sm font-black text-slate-900 truncate">{item.designation}</span>
                                      {consumableBrandModel(item) && (
                                        <span className="mt-0.5 inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-bold text-teal-900">
                                          <span className="text-teal-600 text-[10px]">{isAr ? 'العلامة / الطراز' : 'Marque / Modèle'}</span>
                                          <span dir="ltr">{consumableBrandModel(item)}</span>
                                        </span>
                                      )}
                                      <span className="block text-[10px] text-slate-500 font-mono mt-0.5">
                                        {createForm.movement_kind === 'restitution' ? t('documents.remainingAllocation') : t('documents.availableStock')}: {maxStock} {item.unit_of_measure}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const current = Number(createForm.consumable_quantities?.[item.id] || 0);
                                            if (current <= 1) removeConsumableFromSelection(item.id);
                                            else setConsumableQuantity(item.id, current - 1);
                                          }}
                                          className="px-2 py-1 text-slate-600 hover:bg-slate-100 text-xs font-bold"
                                          title="إنقاص"
                                        >
                                          -
                                        </button>
                                        <input
                                          type="number"
                                          min="1"
                                          max={maxStock}
                                          value={createForm.consumable_quantities?.[item.id] || 1}
                                          onChange={(e) => setConsumableQuantity(item.id, e.target.value)}
                                          className="w-12 text-center text-xs font-black font-mono py-1 focus:outline-none"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const current = Number(createForm.consumable_quantities?.[item.id] || 0);
                                            if (current < maxStock) setConsumableQuantity(item.id, current + 1);
                                          }}
                                          className="px-2 py-1 text-slate-600 hover:bg-slate-100 text-xs font-bold"
                                          title="زيادة"
                                        >
                                          +
                                        </button>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => removeConsumableFromSelection(item.id)}
                                        className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                                        title={t('documents.removeFromDocument')}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ======================================================== */}
                  {/* ZONE 2: ADDING ITEMS / SEARCH & PICKER */}
                  {/* ======================================================== */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3 lg:order-1">
                    {/* TABS */}
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2 flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        {c12Scope !== 'consumables' && (
                          <button
                            type="button"
                            onClick={() => setDocModalActiveTab('equipment')}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 ${
                              docModalActiveTab === 'equipment'
                                ? 'bg-teal-700 text-white shadow-xs'
                                : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                            }`}
                          >
                            <Monitor className="h-3.5 w-3.5" />
                            <span>{t('documents.tabEquipment')}</span>
                            <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${docModalActiveTab === 'equipment' ? 'bg-white/25 text-white' : 'bg-slate-300 text-slate-900'}`}>
                              {unselectedEligibleEquipment.length}
                            </span>
                          </button>
                        )}

                        {!['reassignment', 'restitution'].includes(createForm.movement_kind) && c12Scope !== 'equipment' && (
                          <button
                            type="button"
                            onClick={() => setDocModalActiveTab('consumables')}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 ${
                              docModalActiveTab === 'consumables'
                                ? 'bg-teal-700 text-white shadow-xs'
                                : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                            }`}
                          >
                            <Package className="h-3.5 w-3.5" />
                            <span>{t('documents.tabConsumables')}</span>
                            <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${docModalActiveTab === 'consumables' ? 'bg-white/25 text-white' : 'bg-slate-300 text-slate-900'}`}>
                              {consumableSource.length}
                            </span>
                          </button>
                        )}
                      </div>

                      <span className="text-[11px] text-slate-600 font-medium">
                        {isAr ? 'انقر على السطر أو اضغط Entrée بعد البحث لإضافته' : 'Cliquez sur une ligne, ou Entrée après la recherche, pour l’ajouter'}
                      </span>
                    </div>

                    {/* TAB 1: AVAILABLE EQUIPMENT */}
                    {docModalActiveTab === 'equipment' && c12Scope !== 'consumables' && (
                      <div className="space-y-2.5">
                        <div className="relative">
                          <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                          <input
                            type="search"
                            value={docModalEqSearch}
                            onChange={(e) => setDocModalEqSearch(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter') return;
                              // Never submit the C12 from the search field (barcode scanners send Enter).
                              e.preventDefault();
                              const term = docModalEqSearch.trim().toLowerCase();
                              if (!term) return;
                              const exact = filteredEligibleEquipment.find((item) => [item.serial_number, item.inventory_number]
                                .some((value) => String(value || '').trim().toLowerCase() === term));
                              const target = exact || (filteredEligibleEquipment.length === 1 ? filteredEligibleEquipment[0] : null);
                              if (target) {
                                addEquipmentToSelection(target.id);
                                setDocModalEqSearch('');
                              }
                            }}
                            autoComplete="off"
                            placeholder={isAr ? "ابحث بالاسم، الماركة، الموديل، S/N أو رقم الجرد — Entrée للإضافة" : "Nom, marque, modèle, S/N ou N° inventaire — Entrée pour ajouter"}
                            className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-300 text-xs bg-white placeholder-slate-400 outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                          />
                        </div>

                        <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                          {filteredEligibleEquipment.length === 0 ? (
                            <p className="p-6 text-center text-xs text-slate-600">
                              {(createForm.movement_kind === 'restitution' && !createForm.personnel_id)
                                || (createForm.movement_kind === 'reassignment' && !createForm.source_personnel_id)
                                ? t('documents.selectPersonFirst')
                                : (isAr ? 'لا يوجد عتاد متاح يطابق البحث أو تم اختيار كل العتاد المتاح' : 'Aucun matériel disponible ou tout le matériel est déjà sélectionné')}
                            </p>
                          ) : filteredEligibleEquipment.map((item) => {
                            const lotInfo = getLotStatusInfo(item, language);
                            const comps = lotInfo.activeComps;

                            return (
                              <div
                                key={item.id}
                                onClick={() => addEquipmentToSelection(item.id)}
                                className="px-3 py-2 flex items-center justify-between gap-3 cursor-pointer hover:bg-teal-50 transition-colors"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-sm text-slate-900 truncate">
                                      {item.designation}
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                                      {item.inventory_number}
                                    </span>
                                    {item.category_name && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-semibold">
                                        {isAr ? (item.category_name_ar || item.category_name) : (item.category_name_fr || item.category_name)}
                                      </span>
                                    )}
                                    {lotInfo.isIncomplete ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span
                                          className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-950 border border-amber-300 flex items-center gap-1 shadow-2xs"
                                          title={lotInfo.tooltipText}
                                        >
                                          <AlertTriangle className="h-3 w-3 text-amber-700" />
                                          <span>{isAr ? `Lot منقوص (${lotInfo.activeCount}/${lotInfo.totalCount})` : `Lot incomplet (${lotInfo.activeCount}/${lotInfo.totalCount})`}</span>
                                        </span>
                                        {lotInfo.detachedSummary && (
                                          <span className="text-[9px] font-bold text-amber-900 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                            {isAr ? `مقتطع: ${lotInfo.detachedSummary}` : `Détaché : ${lotInfo.detachedSummary}`}
                                          </span>
                                        )}
                                      </div>
                                    ) : lotInfo.isLot ? (
                                      <span className="text-[10px] px-2 py-0.2 rounded-full font-bold bg-teal-100 text-teal-800 border border-teal-200">
                                        {isAr ? `Lot مركب (${lotInfo.activeCount} مكوّنات)` : `Lot composite (${lotInfo.activeCount} composants)`}
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="flex items-center gap-3 text-xs text-slate-600 mt-0.5 flex-wrap">
                                    {item.serial_number && (
                                      <span className="font-mono font-bold text-slate-900" dir="ltr">S/N: {item.serial_number}</span>
                                    )}
                                    {(item.brand || item.model) && (
                                      <span className="font-semibold text-teal-900" dir="ltr">{[item.brand, item.model].filter(Boolean).join(' · ')}</span>
                                    )}
                                    <span className="text-[11px] text-slate-500">
                                      {(!isAr && (item.custodian_unit_name_fr || item.accounting_unit_name_fr)) ? (item.custodian_unit_name_fr || item.accounting_unit_name_fr) : (item.custodian_unit_name || item.accounting_unit_name)} · {isAr ? (item.location_name || 'المخزن الرئيسي') : (item.location_name === 'المخزن 2' ? 'Magasin 2' : (item.location_name === 'موزع' ? 'Déployé' : 'Magasin Principal'))}
                                    </span>
                                  </div>
                                </div>

                                <div className="shrink-0">
                                  <button
                                    type="button"
                                    onClick={(event) => { event.stopPropagation(); addEquipmentToSelection(item.id); }}
                                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition-all shadow-2xs flex items-center gap-1"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    <span>{t('documents.addToDocument')}</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* TAB 2: AVAILABLE CONSUMABLES */}
                    {docModalActiveTab === 'consumables' && !['reassignment', 'restitution'].includes(createForm.movement_kind) && c12Scope !== 'equipment' && (
                      <div className="space-y-2.5">
                        <div className="relative">
                          <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                          <input
                            type="search"
                            value={docModalConsSearch}
                            onChange={(e) => setDocModalConsSearch(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter') return;
                              e.preventDefault();
                              const term = docModalConsSearch.trim().toLowerCase();
                              if (!term) return;
                              const exact = filteredEligibleConsumables.find((item) => String(item.code || '').trim().toLowerCase() === term);
                              const target = exact || (filteredEligibleConsumables.length === 1 ? filteredEligibleConsumables[0] : null);
                              if (target) {
                                addConsumableToSelection(target.id);
                                setDocModalConsSearch('');
                              }
                            }}
                            autoComplete="off"
                            placeholder={isAr ? "ابحث عن مادة مستهلكة بالكود أو الاسم..." : "Rechercher un consommable par code ou désignation..."}
                            className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-300 text-xs bg-white placeholder-slate-400 outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                          />
                        </div>

                        <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                          {filteredEligibleConsumables.length === 0 ? (
                            <p className="p-6 text-center text-xs text-slate-600">{t('documents.noConsumables')}</p>
                          ) : filteredEligibleConsumables.map((item) => {
                            const currentQty = Number(createForm.consumable_quantities?.[item.id] || 0);
                            const maxStock = consumableMaxQuantity(item);

                            return (
                              <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-3 hover:bg-slate-50">
                                <div className="min-w-0 flex-1">
                                  <span className="block text-sm font-bold text-slate-900 truncate">{item.designation}</span>
                                  <span className="block font-mono text-[11px] text-slate-500" dir="ltr">{item.code}</span>
                                  <span className="block text-[11px] text-slate-600 mt-0.5">
                                    {createForm.movement_kind === 'restitution' ? t('documents.remainingAllocation') : t('documents.availableStock')}: {maxStock} {isAr ? (item.unit_of_measure || 'وحدة') : (item.unit_of_measure === 'وحدة' ? 'unité(s)' : (item.unit_of_measure === 'علبة' ? 'boîte(s)' : (item.unit_of_measure === 'لفة' ? 'rouleau(x)' : (item.unit_of_measure || 'unité(s)'))))}
                                  </span>
                                </div>

                                <div className="shrink-0">
                                  {currentQty > 0 ? (
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[11px] font-bold text-teal-700 bg-teal-50 px-2 py-1 rounded-lg border border-teal-200">
                                        {isAr ? `مضاف (${currentQty})` : `Ajouté (${currentQty})`}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => removeConsumableFromSelection(item.id)}
                                        className="text-rose-600 hover:text-rose-800 text-xs font-bold px-2 py-1 hover:bg-rose-50 rounded"
                                      >
                                        {isAr ? 'إزالة' : 'Retirer'}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => addConsumableToSelection(item.id)}
                                      className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition-all shadow-2xs flex items-center gap-1"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                      <span>{t('documents.addToDocument')}</span>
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
                </div>
              </>)}

              {/* Actions stay visible at the bottom of the window. */}
              <div className={`col-span-2 ${createForm.type === 'C12' ? 'xl:col-span-4' : ''} sticky bottom-0 z-10 -mx-6 flex items-center justify-end gap-2 border-t border-slate-200 bg-white/95 px-6 py-3 backdrop-blur`}>
                <button
                  type="button"
                  onClick={() => { setShowCreateModal(false); setEditingC12(null); setEditingStandalone(null); }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-sm font-bold"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting || (createForm.type === 'C12' && c12NumberCheck?.available === false)}
                  className="px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-sm font-bold disabled:opacity-60"
                >
                  {submitting
                    ? t('common.saving')
                    : editingC12
                      ? (isAr ? 'حفظ التعديلات' : 'Enregistrer les modifications')
                      : t('documents.createAndApprove')}
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT / SWAP COMPONENT IN C12 */}
      {editingDocComponent && (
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
                    {isAr ? `الحزمة الأصلية: ${editingDocComponent.parentInventoryNumber}` : `Lot d’origine : ${editingDocComponent.parentInventoryNumber}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingDocComponent(null)}
                className="text-slate-300 hover:text-white p-1 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveDocComponentCustomization(editingDocComponent.component.id, editingDocComponent.form);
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
                  value={editingDocComponent.form.designation}
                  onChange={(e) => setEditingDocComponent({
                    ...editingDocComponent,
                    form: { ...editingDocComponent.form, designation: e.target.value }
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
                    value={editingDocComponent.form.inventory_number}
                    onChange={(e) => setEditingDocComponent({
                      ...editingDocComponent,
                      form: { ...editingDocComponent.form, inventory_number: e.target.value }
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
                    value={editingDocComponent.form.serial_number}
                    onChange={(e) => setEditingDocComponent({
                      ...editingDocComponent,
                      form: { ...editingDocComponent.form, serial_number: e.target.value }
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
                    value={editingDocComponent.form.brand}
                    onChange={(e) => setEditingDocComponent({
                      ...editingDocComponent,
                      form: { ...editingDocComponent.form, brand: e.target.value }
                    })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold focus:ring-2 focus:ring-teal-500"
                    placeholder="Dell, HP, Lenovo..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{isAr ? 'النموذج (Model)' : 'Modèle'}</label>
                  <input
                    type="text"
                    value={editingDocComponent.form.model}
                    onChange={(e) => setEditingDocComponent({
                      ...editingDocComponent,
                      form: { ...editingDocComponent.form, model: e.target.value }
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
                  value={editingDocComponent.form.notes}
                  onChange={(e) => setEditingDocComponent({
                    ...editingDocComponent,
                    form: { ...editingDocComponent.form, notes: e.target.value }
                  })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-teal-500"
                  placeholder={isAr ? "مثال: تم استبدال الشاشة بشاشة أخرى مطابقة..." : "Ex: Écran remplacé par un modèle identique..."}
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                <div>
                  {createForm.equipment_components_customizations?.[editingDocComponent.component.id] && (
                    <button
                      type="button"
                      onClick={() => resetDocComponentCustomization(editingDocComponent.component.id)}
                      className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 transition-colors"
                    >
                      {isAr ? 'استرجاع البيانات الأصلية' : 'Rétablir données d’origine'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingDocComponent(null)}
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

      {/* MODAL: SECURE C12 DELETION */}
      {deleteC12Target && (() => {
        const shownNumber = deleteC12Target.type === 'C12'
          ? formatC12DisplayNumber(deleteC12Target.display_number || deleteC12Target.cancelled_original_number || deleteC12Target.number)
          : (deleteC12Target.display_number || deleteC12Target.cancelled_original_number || deleteC12Target.number);
        const executed = deleteC12Target.status === 'Executed';
        const isAr = language === 'ar';
        const cascadeLabel = deleteC12Target.type === 'C11'
          ? (deleteC12Target.acquisition_order_id ? (isAr ? 'سيتم أيضاً حذف أمر التحرك ووثيقة الخروج وإدخالات المخزون المرتبطة.' : 'L’O.M, le bon de sortie et les entrées en stock liés seront également supprimés.') : '')
          : deleteC12Target.type === 'C7'
            ? (deleteC12Target.snapshot?.maintenance_case_id ? (isAr ? 'سيتم أيضاً حذف وصل الإيداع وملف التصليح والوثائق المرتبطة.' : 'Le bon de dépôt, le dossier de réparation et ses pièces liées seront également supprimés.') : '')
            : '';
        const field = 'w-full rounded-xl border border-slate-300 px-3 py-2 text-sm';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" dir={isAr ? 'rtl' : 'ltr'}>
            <form onSubmit={handleDeleteC12} className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {isAr ? `حذف السند ${deleteC12Target.type} ${shownNumber}` : `Supprimer le ${deleteC12Target.type} ${shownNumber}`}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    {deleteC12Target.type === 'C12' && executed
                      ? (isAr
                        ? 'سيتم إرجاع كل العتاد والمستهلكات المسجلة في هذا السند إلى المخزن (الحالة والموقع السابقين)، ثم حذف السند نهائياً.'
                        : 'Tout le matériel et les consommables de ce bon seront remis au magasin (état et emplacement d’avant), puis le bon sera supprimé définitivement.')
                      : (cascadeLabel || (isAr ? 'سيتم حذف السند نهائياً مع كل بياناته التابعة.' : 'Le document et toutes ses données dépendantes seront supprimés définitivement.'))}
                  </p>
                  {deleteC12Target.sent_at && (
                    <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800">
                      {isAr ? 'تنبيه: هذا السند مسجل كمرسل إلى المستلم.' : 'Attention : ce bon est enregistré comme envoyé au destinataire.'}
                    </p>
                  )}
                  <p className="mt-2 text-[11px] text-slate-500">
                    {isAr ? 'العملية لا رجعة فيها ويتم تسجيلها في سجل التدقيق.' : 'Action irréversible, enregistrée dans le journal d’audit.'}
                  </p>
                </div>
              </div>

              <label className="block text-xs font-bold text-slate-700">
                {isAr ? <>اكتب رقم السند للتأكيد: <span className="font-mono text-rose-700" dir="ltr">{shownNumber}</span></> : <>Tapez le numéro du bon pour confirmer : <span className="font-mono text-rose-700">{shownNumber}</span></>}
                <input required autoFocus dir="ltr" value={deleteC12Form.confirm_number}
                  onChange={(e) => setDeleteC12Form({ ...deleteC12Form, confirm_number: e.target.value })}
                  className={`${field} mt-1 font-mono`} placeholder={shownNumber} />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                {isAr ? 'سبب الحذف' : 'Motif de la suppression'}
                <textarea required minLength={5} rows={2} value={deleteC12Form.reason}
                  onChange={(e) => setDeleteC12Form({ ...deleteC12Form, reason: e.target.value })}
                  className={`${field} mt-1`} placeholder={isAr ? 'مثال: خطأ في الإدخال' : 'Ex. : erreur de saisie, bon établi en double…'} />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                {isAr ? 'كلمة المرور الخاصة بك' : 'Votre mot de passe'}
                <input type="password" autoComplete="current-password" value={deleteC12Form.password}
                  onChange={(e) => setDeleteC12Form({ ...deleteC12Form, password: e.target.value })}
                  className={`${field} mt-1`} />
              </label>

              {deleteC12Error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">{deleteC12Error}</div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button type="button" onClick={() => setDeleteC12Target(null)} disabled={deletingC12}
                  className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200">
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button type="submit"
                  disabled={deletingC12 || String(deleteC12Form.confirm_number).trim().toUpperCase().replace(/\s+/g, '') !== String(shownNumber).trim().toUpperCase().replace(/\s+/g, '') || deleteC12Form.reason.trim().length < 5}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white hover:bg-rose-700 disabled:opacity-40">
                  {deletingC12 ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  <span>{deleteC12Target.type === 'C12' && executed ? (isAr ? 'حذف وإرجاع إلى المخزن' : 'Supprimer et remettre au magasin') : (isAr ? 'حذف بالتتابع' : 'Supprimer en cascade')}</span>
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* OFFICIAL DOCUMENT MODAL */}
      {previewDoc && (
        <OfficialDocumentModal
          document={previewDoc}
          organization={orgProfile}
          canReorder={canManageDocuments && previewDoc.type === 'C12'}
          onReordered={(items) => {
            setPreviewDoc((current) => current?.id === previewDoc.id ? { ...current, items } : current);
            setDocuments((current) => current.map((document) => document.id === previewDoc.id ? { ...document, items } : document));
          }}
          onClose={() => setPreviewDoc(null)}
          onCreateRestitution={(doc) => {
            setPreviewDoc(null);
            createRestitutionFromC12(doc);
          }}
        />
      )}
    </div>
  );
}
