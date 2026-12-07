'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { 
  Building2, 
  Settings as SettingsIcon, 
  Layers, 
  Warehouse, 
  MapPin, 
  Tag, 
  Users, 
  Save, 
  Plus, 
  Trash2, 
  Edit, 
  Pencil,
  CheckCircle, 
  AlertCircle, 
  RefreshCw,
  Search,
  Award,
  ArrowRightLeft,
  FolderPlus,
  UserPlus,
  Crown,
  Network,
  CornerDownLeft,
  Archive,
  History,
  Database,
  X,
  Minus,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Maximize2,
  Minimize2,
  Upload,
} from 'lucide-react';
import { readExcelRows } from '@/lib/excel-client';
import { mapStructureRows } from '@/lib/structures-import';
import SqlServerSyncPanel from '@/components/SqlServerSyncPanel';
import { useLanguage } from '@/components/LanguageProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import { usePermissions } from '@/lib/use-permissions';
import { formatC12DisplayNumber, formatDocumentNumber } from '@/lib/c12-display';
import {
  getCategoryDisplayName,
} from '@/lib/metadata-fields';
import {
  downloadStructuresAndPersonnelExcel,
  downloadStructuresAndPersonnelWord,
  downloadStructuresTemplateExcel,
} from '@/lib/structures-export';

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500 font-bold">جاري تحميل صفحة الإعدادات...</div>}>
      <SettingsContent />
    </Suspense>
  );
}

const emptyStructure = { 
  id: '', 
  code: '', 
  name_fr: '', 
  name_ar: '', 
  parent_id: '', 
  responsible_person_id: '', 
  observations: '', 
  is_accounting_entity: false, 
  is_active: true 
};

const emptyPerson = { 
  id: '', 
  matricule: '', 
  last_name: '', 
  first_name: '', 
  full_name_ar: '', 
  rank_id: '', 
  rank_title: '', 
  is_unit_head: 0, 
  organizational_unit_id: '', 
  status: 'ACTIVE', 
  assignment_date: new Date().toISOString().slice(0, 10), 
  observations: '', 
};

function SettingsContent() {
  const { role, isAdmin } = usePermissions();
  const { language } = useLanguage();
  const askConfirm = useConfirm();
  const isAr = language === 'ar';
  const tr = (fr, ar) => (isAr ? ar : fr);
  const router = useRouter();
  const searchParams = useSearchParams();

  // Active Tab: Defaults to 'structures'
  const initialTab = searchParams.get('tab') || 'structures';
  const [activeTab, setActiveTab] = useState(initialTab);

  // Loading & status states
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  // Data states
  const [orgData, setOrgData] = useState({
    institution_name: '',
    institution_name_fr: '',
    institution_name_ar: '',
    institution_acronym_fr: 'E.S.G',
    unit_name: '',
    unit_name_fr: '',
    unit_name_ar: '',
    managing_service: '',
    managing_service_fr: '',
    managing_service_ar: '',
    language_code: 'fr',
    backup_directory: '',
  });

  // Structures & Personnel (Tree data from /api/administration)
  const [adminData, setAdminData] = useState({
    structures: [],
    personnel: [],
    ranks: [],
    positions: [],
  });
  const [structureSearch, setStructureSearch] = useState('');
  const [showArchivedStructures, setShowArchivedStructures] = useState(false);

  // Personnel filter & dossier states
  const [personnelSearch, setPersonnelSearch] = useState('');
  const [personnelStructureFilter, setPersonnelStructureFilter] = useState('');
  const [personnelRoleFilter, setPersonnelRoleFilter] = useState('');
  const [selectedPerson, setSelectedPerson] = useState(null);
  const [showDossierModal, setShowDossierModal] = useState(false);
  const [personDossier, setPersonDossier] = useState({ assignedEquipment: [], equipmentHistory: [], personnelDocuments: [] });
  const [loadingDossier, setLoadingDossier] = useState(false);

  // Modals for Structures & Personnel
  const [showStructureModal, setShowStructureModal] = useState(false);
  const [structureForm, setStructureForm] = useState(emptyStructure);

  const [showPersonModal, setShowPersonModal] = useState(false);
  const [personForm, setPersonForm] = useState(emptyPerson);

  // Other Settings data
  const [units, setUnits] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [locations, setLocations] = useState([]);
  const [categories, setCategories] = useState([]);
  const [ranksList, setRanksList] = useState([]);

  // Sub-forms / Modals
  const [warehouseForm, setWarehouseForm] = useState({ id: null, code: '', name: '', name_ar: '', name_fr: '', organizational_unit_id: '' });
  const [showWarehouseModal, setShowWarehouseModal] = useState(false);

  const [locationForm, setLocationForm] = useState({ id: null, code: '', name: '', warehouse_id: '' });
  const [showLocationModal, setShowLocationModal] = useState(false);

  const [categoryForm, setCategoryForm] = useState({ id: null, code: '', name_ar: '', name_fr: '', requires_inventory_number: true, requires_serial_number: true });
  const [showCategoryModal, setShowCategoryModal] = useState(false);

  const [consumableCategories, setConsumableCategories] = useState([]);
  const [categorySubTab, setCategorySubTab] = useState('equipment'); // 'equipment' | 'consumables'
  const [categorySearch, setCategorySearch] = useState('');
  const [consumableCategoryForm, setConsumableCategoryForm] = useState({ id: null, code: '', name_ar: '', name_fr: '', description: '' });
  const [showConsumableCategoryModal, setShowConsumableCategoryModal] = useState(false);

  const [rankForm, setRankForm] = useState({ id: null, code: '', label_ar: '', label_fr: '', category: 'OFFICER', sort_order: 0, is_active: true });
  const [showRankModal, setShowRankModal] = useState(false);

  // Structures (+/-) interactive collapse state & export modal
  const [collapsedStructureIds, setCollapsedStructureIds] = useState(new Set());
  const [showStructuresExportModal, setShowStructuresExportModal] = useState(false);
  const [exportingStructures, setExportingStructures] = useState(false);

  // Structures import (Excel template → organizational_units)
  const emptyStructuresImport = { open: false, file: null, rows: [], mode: 'skip', report: null, busy: false, error: '' };
  const [structuresImport, setStructuresImport] = useState(emptyStructuresImport);

  const loadAllSettings = async () => {
    try {
      setLoading(true);
      const [settingsRes, adminRes] = await Promise.all([
        fetch('/api/settings', { cache: 'no-store' }),
        fetch('/api/administration', { cache: 'no-store' })
      ]);

      if (settingsRes.status === 401 || adminRes.status === 401) {
        router.push('/login');
        return;
      }

      const settingsData = await settingsRes.json();
      const admData = await adminRes.json();

      if (settingsData?.organization) setOrgData(settingsData.organization);
      if (settingsData?.units) setUnits(settingsData.units);
      if (settingsData?.warehouses) setWarehouses(settingsData.warehouses);
      if (settingsData?.locations) setLocations(settingsData.locations);
      if (settingsData?.categories) setCategories(settingsData.categories);
      if (settingsData?.consumableCategories) setConsumableCategories(settingsData.consumableCategories);
      if (settingsData?.ranks) setRanksList(settingsData.ranks);

      if (admData?.structures) {
        setAdminData({
          structures: admData.structures || [],
          personnel: admData.personnel || [],
          ranks: admData.ranks || [],
          positions: admData.positions || [],
        });
      }
    } catch {
      setFeedback({ type: 'error', message: tr('Échec du chargement des paramètres', 'تعذر تحميل الإعدادات من الخادم') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllSettings();
    const refresh = () => { if (document.visibilityState === 'visible') loadAllSettings(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  const showToast = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback({ type: '', message: '' });
    }, 4000);
  };

  // 1. Save Organization Profile
  const handleSaveOrg = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_profile',
          ...orgData,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', tr('Identité de l’installation enregistrée', 'تم حفظ بيانات المؤسسة بنجاح'));
      if (data.organization) setOrgData(data.organization);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 2. Structures & Services (Arborescence & Direct Actions)
  const sq = structureSearch.trim().toLowerCase();
  const filteredStructures = useMemo(() => {
    const visible = (adminData.structures || []).filter((item) => showArchivedStructures || Boolean(item.is_active));
    if (!sq) return visible;
    return visible.filter((item) =>
      String(item.code || '').toLowerCase().includes(sq) ||
      String(item.name_fr || item.name || '').toLowerCase().includes(sq) ||
      String(item.name_ar || '').toLowerCase().includes(sq)
    );
  }, [adminData.structures, sq, showArchivedStructures]);

  const toggleStructureCollapse = (id) => {
    setCollapsedStructureIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAllStructures = () => {
    setCollapsedStructureIds(new Set());
  };

  const collapseAllStructures = () => {
    const parentIds = (adminData.structures || [])
      .filter((s) => (adminData.structures || []).some((child) => child.parent_id === s.id))
      .map((s) => s.id);
    setCollapsedStructureIds(new Set(parentIds));
  };

  const handleExportStructuresExcel = async () => {
    try {
      setExportingStructures(true);
      await downloadStructuresAndPersonnelExcel(adminData.structures, adminData.personnel, language);
      showToast('success', tr('Fichier Excel téléchargé avec succès', 'تم تحميل كشف المصالح والأفراد بصيغة Excel بنجاح'));
    } catch (err) {
      console.error(err);
      showToast('error', tr('Erreur lors de la génération du fichier Excel', 'حدث خطأ أثناء إنشاء ملف Excel'));
    } finally {
      setExportingStructures(false);
    }
  };

  const handleExportStructuresWord = async () => {
    try {
      setExportingStructures(true);
      await downloadStructuresAndPersonnelWord(adminData.structures, adminData.personnel, language);
      showToast('success', tr('Document Word téléchargé avec succès', 'تم تحميل كشف المصالح والأفراد بصيغة Word بنجاح'));
    } catch (err) {
      console.error(err);
      showToast('error', tr('Erreur lors de la génération du document Word', 'حدث خطأ أثناء إنشاء مستند Word'));
    } finally {
      setExportingStructures(false);
    }
  };

  const handleExportStructuresTemplate = async () => {
    try {
      setExportingStructures(true);
      await downloadStructuresTemplateExcel(language);
      showToast('success', tr('Modèle vierge téléchargé avec succès', 'تم تحميل النموذج القياسي الفارغ بنجاح'));
    } catch (err) {
      console.error(err);
      showToast('error', tr('Erreur lors du téléchargement du modèle', 'حدث خطأ أثناء تحميل النموذج'));
    } finally {
      setExportingStructures(false);
    }
  };

  const runStructuresImport = async (dryRun, override = {}) => {
    const state = { ...structuresImport, ...override };
    setStructuresImport({ ...state, busy: true, error: '', report: dryRun ? null : state.report });
    try {
      let rows = state.rows;
      if (!rows.length) {
        if (!state.file) throw new Error(tr('Choisissez un fichier Excel', 'اختر ملف Excel أولاً'));
        rows = mapStructureRows(await readExcelRows(state.file));
        if (!rows.length) throw new Error(tr('Aucune structure trouvée dans la première feuille', 'لا توجد مصالح في الورقة الأولى من الملف'));
      }
      const res = await fetch('/api/administration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import_structures', rows, mode: state.mode, dry_run: dryRun }),
      });
      const data = await res.json();
      if (!data.summary) throw new Error(data.error || tr('Importation impossible', 'تعذر الاستيراد'));
      setStructuresImport({ ...state, rows, report: data, busy: false, error: data.error || '' });
      if (!dryRun && res.ok) {
        showToast('success', data.message || tr('Structures importées', 'تم استيراد المصالح'));
        setStructuresImport(emptyStructuresImport);
        await loadAllSettings();
      }
    } catch (err) {
      setStructuresImport({ ...state, busy: false, error: err.message });
    }
  };

  const structureTree = useMemo(() => {
    if (sq) return filteredStructures.map((s) => ({ ...s, depth: 0, hasChildren: false, isCollapsed: false }));
    const map = new Map();
    filteredStructures.forEach((s) => map.set(s.id, { ...s, children: [] }));
    const roots = [];
    filteredStructures.forEach((s) => {
      const node = map.get(s.id);
      if (s.parent_id && map.has(s.parent_id)) {
        map.get(s.parent_id).children.push(node);
      } else {
        roots.push(node);
      }
    });
    const flat = [];
    function traverse(node, depth = 0, isParentVisible = true) {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const isCollapsed = collapsedStructureIds.has(node.id);

      if (isParentVisible) {
        flat.push({
          ...node,
          depth,
          hasChildren,
          isCollapsed,
          childrenCount: node.children ? node.children.length : 0,
        });
      }

      if (hasChildren) {
        const areChildrenVisible = isParentVisible && !isCollapsed;
        node.children.forEach((child) => traverse(child, depth + 1, areChildrenVisible));
      }
    }
    roots.forEach((root) => traverse(root, 0, true));
    return flat;
  }, [adminData.structures, filteredStructures, sq, collapsedStructureIds]);

  const nameOfStructure = (item) => {
    if (language === 'ar') {
      return item.name_ar || item.name || item.name_fr;
    }
    return item.name_fr || item.name || item.name_ar;
  };

  const handleSaveStructure = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/administration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_structure', ...structureForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message || tr('Structure enregistrée', 'تم حفظ الهيكل بنجاح'));
      setShowStructureModal(false);
      setStructureForm(emptyStructure);
      await loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStructure = async (id) => {
    if (!confirm(tr('Voulez-vous archiver cette structure ?', 'هل أنت متأكد من أرشفة هذا الهيكل؟'))) return;
    try {
      const res = await fetch('/api/administration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_structure', id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message || tr('Structure archivée', 'تمت أرشفة الهيكل'));
      await loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleSavePerson = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/administration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_personnel',
          ...personForm,
          is_unit_head: personForm.is_unit_head ? 1 : 0,
          position_id: null,
          job_post_id: null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message || tr('Personnel enregistré', 'تم حفظ بيانات الفرد بنجاح'));
      setShowPersonModal(false);
      setPersonForm(emptyPerson);
      await loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleArchivePerson = async (id) => {
    if (!confirm(tr('Voulez-vous archiver ce personnel ?', 'هل أنت متأكد من أرشفة هذا الفرد؟'))) return;
    try {
      const res = await fetch('/api/administration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'archive_personnel', id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message || tr('Personnel archivé', 'تمت أرشفة الفرد بنجاح'));
      await loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const showPersonDossier = async (person) => {
    setSelectedPerson(person);
    setShowDossierModal(true);
    setLoadingDossier(true);
    try {
      const res = await fetch(`/api/administration?personnel_id=${encodeURIComponent(person.id)}`);
      const data = await res.json();
      setPersonDossier({
        assignedEquipment: data.assignedEquipment || [],
        equipmentHistory: data.equipmentHistory || [],
        personnelDocuments: data.personnelDocuments || [],
      });
    } catch {
      showToast('error', tr('Erreur de chargement du dossier', 'تعذر تحميل ملف الفرد'));
    } finally {
      setLoadingDossier(false);
    }
  };

  const pq = personnelSearch.trim().toLowerCase();
  const filteredPersonnelList = useMemo(() => {
    return (adminData.personnel || []).filter((p) => {
      if (personnelStructureFilter && p.organizational_unit_id !== personnelStructureFilter) return false;
      if (personnelRoleFilter === 'head' && !p.is_unit_head) return false;
      if (personnelRoleFilter === 'member' && p.is_unit_head) return false;
      if (!pq) return true;
      const terms = [
        p.matricule,
        p.last_name,
        p.first_name,
        p.full_name_ar,
        p.rank_label_ar,
        p.rank_label_fr,
        p.rank_title,
        p.structure_name_ar,
        p.structure_name_fr,
      ];
      return terms.some((t) => String(t || '').toLowerCase().includes(pq));
    });
  }, [adminData.personnel, personnelStructureFilter, personnelRoleFilter, pq]);

  // 3. Warehouses
  const handleSaveWarehouse = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      let res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_warehouse', ...warehouseForm }),
      });
      let data = await res.json();
      if (res.status === 409 && data.requires_confirmation) {
        const ok = await askConfirm({
          tone: 'danger',
          title: tr('Confirmer le transfert ?', 'هل تؤكد نقل المسؤولية؟'),
          message: data.error,
          details: [`${tr('Équipements concernés', 'قطع العتاد المعنية')} : ${data.affected_equipment_count}`],
          confirmLabel: tr('Confirmer le transfert', 'تأكيد النقل'),
        });
        if (!ok) return;
        res = await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_warehouse', ...warehouseForm,
            confirmed_transfer: true, expected_old_unit_id: data.previous_unit_id,
            expected_equipment_count: data.affected_equipment_count }),
        });
        data = await res.json();
      }
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowWarehouseModal(false);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWarehouse = async (id) => {
    if (!confirm(tr('Voulez-vous supprimer ce magasin ?', 'هل أنت متأكد من حذف هذا المخزن؟'))) return;
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_warehouse', id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  // 4. Categories (Equipment & Consumables)
  const handleSaveCategory = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_category', ...categoryForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowCategoryModal(false);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (id) => {
    if (!confirm(tr('Voulez-vous supprimer cette catégorie ?', 'هل أنت متأكد من حذف هذا الصنف؟'))) return;
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_category', id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleSaveConsumableCategory = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_consumable_category', ...consumableCategoryForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowConsumableCategoryModal(false);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConsumableCategory = async (id) => {
    if (!confirm(tr('Voulez-vous supprimer cette catégorie de consommable ?', 'هل أنت متأكد من حذف صنف المستهلكات هذا؟'))) return;
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_consumable_category', id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  // 5. Military Ranks
  const handleSaveRank = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_rank', ...rankForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      setShowRankModal(false);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRank = async (id) => {
    if (!confirm(tr('Voulez-vous supprimer ce grade ?', 'هل أنت متأكد من حذف هذه الرتبة؟'))) return;
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_rank', id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('success', data.message);
      loadAllSettings();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  // Navigation Tabs for Settings:
  // Note: 'security', 'audit', and 'backup' have been relocated to /administration (Utilisateurs & Audit)
  const tabs = [
    { id: 'structures', label: tr('Structures et services', 'الهياكل والمصالح'), icon: Layers },
    { id: 'personnel', label: tr('Personnel & Dossiers', 'الأفراد والملفات'), icon: Users },
    { id: 'organization', label: tr('Identité de l’installation', 'هوية المؤسسة والمصلحة'), icon: Building2 },
    { id: 'warehouses', label: tr('Magasins & Emplacements', 'المخازن وأماكن الحفظ'), icon: Warehouse },
    { id: 'categories', label: tr('Catégories de matériel', 'أصناف العتاد والمستهلكات'), icon: Tag },
    { id: 'ranks', label: tr('Grades militaires', 'الرتب العسكرية'), icon: Award },
    ...(isAdmin ? [{ id: 'sqlserver', label: tr('SQL Server & synchronisation', 'SQL Server والمزامنة'), icon: Database }] : []),
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <div>
          <div className="flex items-center space-x-3 space-x-reverse">
            <div className="h-10 w-10 rounded-xl bg-[#0f2744] text-white flex items-center justify-center">
              <SettingsIcon className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-800">{tr('Structures, Services & Paramètres', 'الهياكل، المصالح والإعدادات')}</h1>
              <p className="text-sm text-slate-500 font-medium">
                {tr(
                  'Identité de l’établissement, arborescence des structures, magasins, catégories et grades militaires',
                  'إعدادات هوية المؤسسة والمصلحة، الهيكل التنظيمي الشجري للمصالح، المخازن، الأصناف والرتب'
                )}
              </p>
            </div>
          </div>
        </div>

        <button
          onClick={loadAllSettings}
          className="flex items-center space-x-2 space-x-reverse px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold transition-colors"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{tr('Actualiser', 'تحديث البيانات')}</span>
        </button>
      </div>

      {/* Global Feedback Toast */}
      {feedback.message && (
        <div className={`p-4 rounded-xl flex items-center space-x-3 space-x-reverse text-sm font-bold shadow-md transition-all ${
          feedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {feedback.type === 'success' ? <CheckCircle className="h-5 w-5 text-emerald-600" /> : <AlertCircle className="h-5 w-5 text-rose-600" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Tabs navigation */}
      <div className="flex border-b border-slate-200 bg-white rounded-t-2xl px-4 overflow-x-auto shadow-sm settings-tab-strip" role="tablist" aria-label={tr('Rubriques des paramètres', 'أقسام الإعدادات')}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              aria-selected={isActive}
              className={`flex items-center space-x-2 space-x-reverse px-4 py-3.5 text-sm font-bold border-b-2 whitespace-nowrap transition-all ${
                isActive
                  ? 'border-emerald-600 text-emerald-700 bg-emerald-50/40'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              <Icon className={`h-4 w-4 ${isActive ? 'text-emerald-600' : 'text-slate-400'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Tab Panels */}
      <div className="bg-white rounded-b-2xl p-6 shadow-sm border border-t-0 border-slate-200 min-h-[420px]">
        {activeTab === 'sqlserver' && isAdmin && <SqlServerSyncPanel tr={tr} />}

        {/* 1. TAB: ORGANIZATION & SERVICE */}
        {activeTab === 'organization' && (
          <form onSubmit={handleSaveOrg} className="w-full space-y-6">
            <div className="border-b border-slate-200 pb-4">
              <h2 className="text-lg font-black text-slate-800 flex items-center space-x-2 space-x-reverse">
                <Building2 className="h-5 w-5 text-emerald-600" />
                <span>{tr('Identité de l’institution et du service de suivi', 'بيانات المؤسسة والمصلحة المعنية بالمتابعة')}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {tr(
                  'Ce profil appartient à cette installation LOGECI. Il personnalise l’interface, les documents officiels et les impressions d’inventaire.',
                  'هذا الملف خاص بهذه النسخة من LOGECI ويُشخّص الواجهة والسندات الرسمية ومطبوعات الجرد للمصلحة المستعملة.'
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900 md:col-span-2">
                {tr(
                  'Chaque service installé sur un serveur ou un réseau distinct peut renseigner ici sa propre identité. Les documents déjà validés conservent leur instantané historique.',
                  'يمكن لكل مصلحة تستعمل نسخة مستقلة عبر خادم أو شبكة مختلفة إدخال هويتها هنا. وتحتفظ السندات المعتمدة سابقًا بنسختها التاريخية.'
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Nom de l’institution (FR)', 'اسم المؤسسة بالفرنسية')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={orgData.institution_name_fr || ''}
                  onChange={(e) => setOrgData({ ...orgData, institution_name_fr: e.target.value })}
                  placeholder="École supérieure de guerre"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Nom de l’institution (AR)', 'اسم المؤسسة بالعربية')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  dir="rtl"
                  value={orgData.institution_name_ar || ''}
                  onChange={(e) => setOrgData({ ...orgData, institution_name_ar: e.target.value })}
                  placeholder="المدرسة العليا الحربية"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-sm font-medium"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Abréviation française de l’institution — imprimée sur C12', 'اختصار المؤسسة بالفرنسية — يطبع في C12')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={orgData.institution_acronym_fr || ''}
                  onChange={(e) => setOrgData({ ...orgData, institution_acronym_fr: e.target.value.toUpperCase() })}
                  placeholder="E.S.G"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-sm font-mono font-black tracking-wider"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Unité ou direction principale (FR)', 'الوحدة أو المديرية الرئيسية بالفرنسية')}
                </label>
                <input
                  type="text"
                  value={orgData.unit_name_fr || ''}
                  onChange={(e) => setOrgData({ ...orgData, unit_name_fr: e.target.value })}
                  placeholder="Direction générale / État-major"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Unité ou direction principale (AR)', 'الوحدة أو المديرية الرئيسية بالعربية')}
                </label>
                <input
                  type="text"
                  dir="rtl"
                  value={orgData.unit_name_ar || ''}
                  onChange={(e) => setOrgData({ ...orgData, unit_name_ar: e.target.value })}
                  placeholder="المديرية العامة / قيادة الأركان"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Service chargé du suivi (FR)', 'المصلحة المعنية بالمتابعة بالفرنسية')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={orgData.managing_service_fr || ''}
                  onChange={(e) => setOrgData({ ...orgData, managing_service_fr: e.target.value })}
                  placeholder="Service des systèmes d’information"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Service chargé du suivi (AR)', 'المصلحة المعنية بالمتابعة بالعربية')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  dir="rtl"
                  value={orgData.managing_service_ar || ''}
                  onChange={(e) => setOrgData({ ...orgData, managing_service_ar: e.target.value })}
                  placeholder="مصلحة منظومات الإعلام الآلي والاتصال"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Langue par défaut de cette installation', 'اللغة الافتراضية لهذه النسخة')}
                </label>
                <select
                  value={orgData.language_code}
                  onChange={(e) => setOrgData({ ...orgData, language_code: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 text-sm font-medium"
                >
                  <option value="fr">Français</option>
                  <option value="ar">العربية</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {tr('Dossier de stockage des sauvegardes locales', 'مجلد حفظ النسخ الاحتياطية المحلية')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={orgData.backup_directory || ''}
                  onChange={(e) => setOrgData({ ...orgData, backup_directory: e.target.value })}
                  placeholder="C:\LogeciBackups"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 text-sm font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end pt-4 border-t border-slate-200">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center space-x-2 space-x-reverse px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-sm shadow-md shadow-emerald-700/20 transition-all active:scale-[0.98]"
              >
                <Save className="h-4 w-4" />
                <span>{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer l’identité', 'حفظ هوية المؤسسة')}</span>
              </button>
            </div>
          </form>
        )}

        {/* 2. TAB: STRUCTURES ET SERVICES (REPLACING OLD BASIC UNITS TABLE) */}
        {activeTab === 'structures' && (
          <div className="space-y-4">
            {/* Header with Search, Tree Controls (+/-) and Add/Export buttons */}
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-black text-slate-800 flex items-center gap-2">
                  <Layers className="h-5 w-5 text-emerald-600" />
                  <span>{tr('Structures et services (Arborescence complète)', 'الهيكل التنظيمي والمصالح (شجري وتفاعلي)')}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tr(
                    'Organigramme complet : Directions, Services, Sous-services. Vous pouvez déplier/réduire (+/-) les branches pour travailler confortablement.',
                    'الهيكل التدرجي الكامل : مديريات، مصالح، مصالح فرعية. يمكنك طي وتوسيع (+/-) أي مصلحة لتفادي الضغط البصري والعمل بأريحية.'
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Search */}
                <div className="relative flex-1 sm:w-56">
                  <Search className="absolute top-2.5 start-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={structureSearch}
                    onChange={(e) => setStructureSearch(e.target.value)}
                    placeholder={tr('Rechercher une structure...', 'بحث عن مصلحة أو هيكل...')}
                    className="w-full rounded-xl border border-slate-300 bg-white ps-9 pe-3 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                  />
                </div>

                <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700">
                  <input type="checkbox" checked={showArchivedStructures} onChange={(event) => setShowArchivedStructures(event.target.checked)} />
                  {tr('Afficher les archives', 'إظهار المؤرشف')}
                </label>

                {/* Tree Expand/Collapse Controls (+/-) */}
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={expandAllStructures}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 text-xs font-bold border border-slate-200 shadow-2xs transition-all active:scale-95"
                    title={tr('Déployer tous les services (+)', 'توسيع جميع المصالح (+)')}
                  >
                    <Plus className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="hidden sm:inline">{tr('Déployer tout', 'توسيع الكل')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={collapseAllStructures}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs transition-all active:scale-95"
                    title={tr('Réduire tous les sous-services (-)', 'طي جميع المصالح الفرعية (-)')}
                  >
                    <Minus className="h-3.5 w-3.5 text-slate-600" />
                    <span className="hidden sm:inline">{tr('Réduire tout', 'طي الكل')}</span>
                  </button>
                </div>

                {/* Download Lists & Templates Button */}
                <button
                  type="button"
                  onClick={() => setShowStructuresExportModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95 cursor-pointer"
                  title={tr('Télécharger les listes actuelles et le modèle vierge', 'تحميل قائمة المصالح والأفراد الحالية والنموذج الفارغ للاستعمال')}
                >
                  <Download className="h-4 w-4 text-emerald-400" />
                  <span>{tr('Télécharger & Modèles', 'تحميل القوائم والنماذج')}</span>
                </button>

                {/* Import Structures Button */}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setStructuresImport({ ...emptyStructuresImport, open: true })}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95"
                    title={tr('Créer les structures à partir du modèle Excel', 'إنشاء المصالح انطلاقاً من نموذج Excel')}
                  >
                    <Upload className="h-4 w-4" />
                    <span>{tr('Importer Excel', 'استيراد من Excel')}</span>
                  </button>
                )}

                {/* Add Structure Button */}
                <button
                  type="button"
                  onClick={() => {
                    setStructureForm(emptyStructure);
                    setShowStructureModal(true);
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95"
                >
                  <Plus className="h-4 w-4" />
                  <span>{tr('Ajouter une structure', 'إضافة هيكل جديد')}</span>
                </button>
              </div>
            </div>

            {/* Status bar showing count of visible vs total */}
            <div className="flex items-center justify-between text-xs text-slate-500 bg-slate-50/80 px-3.5 py-2 rounded-xl border border-slate-200">
              <div className="flex items-center gap-2">
                <FolderTree className="h-4 w-4 text-emerald-600" />
                <span>
                  {tr('Affichage :', 'المعروض :')}{' '}
                  <strong className="text-emerald-800 font-black">{structureTree.length}</strong>{' '}
                  {tr('sur', 'من إجمالي')}{' '}
                  <strong className="text-slate-800 font-black">{(adminData.structures || []).length}</strong>{' '}
                  {tr('structures et services', 'هيكل ومصلحة')}
                </span>
                {collapsedStructureIds.size > 0 && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                    {collapsedStructureIds.size} {tr('services réduits', 'مصالح مطوية')}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 hidden sm:block">
                {tr('Cliquez sur (+) ou (-) pour déplier ou réduire une branche', 'انقر على (+) أو (-) لتوسيع أو طي أي مصلحة فرعية')}
              </div>
            </div>

            {/* Comprehensive Structure Tree Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-xs">
              <table className="w-full text-sm text-start">
                <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-xs">
                  <tr>
                    <th className="p-3 text-start">{tr('Structure / Service (Arborescence)', 'الهيكل والمصلحة (شجري تفاعلي)')}</th>
                    <th className="p-3 text-start">{tr('Responsable officiel', 'المسؤول / رئيس المصلحة')}</th>
                    <th className="p-3 text-center">{tr('Personnel', 'الأفراد')}</th>
                    <th className="p-3 text-center">{tr('Statut', 'الحالة')}</th>
                    <th className="p-3 text-center">{tr('Actions directes', 'إجراءات سريعة ومباشرة')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {structureTree.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="py-12 text-center text-slate-400 font-bold">
                        {structureSearch 
                          ? tr('Aucune structure ne correspond à votre recherche', 'لا توجد مصالح مطابقة لبحثك')
                          : tr('Aucune structure enregistrée pour le moment', 'لا توجد هياكل مسجلة حالياً')}
                      </td>
                    </tr>
                  ) : (
                    structureTree.map((item) => (
                      <tr key={item.id} className={`hover:bg-slate-50/70 transition-colors ${!item.is_active ? 'opacity-55' : ''}`}>
                        <td className="p-3">
                          <div className="flex items-center gap-2" style={{ paddingInlineStart: `${item.depth * 28}px` }}>
                            {/* Interactive (+/-) toggle button */}
                            {item.hasChildren ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleStructureCollapse(item.id);
                                }}
                                className={`h-6 w-6 flex items-center justify-center rounded-lg border font-black text-xs transition-all active:scale-90 shadow-2xs cursor-pointer ${
                                  item.isCollapsed
                                    ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border-emerald-300 ring-2 ring-emerald-500/20'
                                    : 'bg-slate-200 hover:bg-slate-300 text-slate-800 border-slate-300'
                                }`}
                                title={item.isCollapsed ? (isAr ? 'توسيع المصلحة (+)' : 'Déployer (+)') : (isAr ? 'طي المصلحة (-)' : 'Réduire (-)')}
                              >
                                {item.isCollapsed ? <Plus className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
                              </button>
                            ) : (
                              <span className="h-6 w-6 flex items-center justify-center text-slate-300 text-sm font-black">•</span>
                            )}

                            {item.depth === 0 ? (
                              <span className="p-1.5 rounded-lg bg-blue-100 text-blue-700 shadow-sm flex-shrink-0" title={tr('Direction', 'مديرية')}>
                                <Building2 className="h-4 w-4" />
                              </span>
                            ) : item.depth === 1 ? (
                              <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700 shadow-sm flex-shrink-0" title={tr('Service', 'مصلحة')}>
                                <Network className="h-4 w-4" />
                              </span>
                            ) : (
                              <span className="p-1.5 rounded-lg bg-amber-100 text-amber-700 shadow-sm flex-shrink-0" title={tr('Sous-service', 'مصلحة فرعية')}>
                                <CornerDownLeft className="h-3.5 w-3.5" />
                              </span>
                            )}

                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                                <span
                                  className={`${item.hasChildren ? 'hover:text-emerald-700 cursor-pointer' : ''} transition-colors`}
                                  onClick={() => item.hasChildren && toggleStructureCollapse(item.id)}
                                >
                                  {nameOfStructure(item)}
                                </span>
                                <span className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600" dir="ltr">{item.code}</span>
                                {item.depth === 0 && <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-black">{tr('Direction', 'مديرية')}</span>}
                                {item.depth === 1 && <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black">{tr('Service', 'مصلحة')}</span>}
                                {item.depth >= 2 && <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-black">{tr('Sous-service', 'مصلحة فرعية')}</span>}
                                {Boolean(item.is_accounting_entity) && <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 font-bold">{tr('Comptable', 'محاسبية')}</span>}
                                {item.hasChildren && item.isCollapsed && (
                                  <button
                                    type="button"
                                    onClick={() => toggleStructureCollapse(item.id)}
                                    className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold border border-emerald-200 transition-colors cursor-pointer"
                                    title={tr('Cliquer pour déplier', 'انقر للتوسيع')}
                                  >
                                    +{item.childrenCount} {isAr ? 'مصالح فرعية' : 'sous-services'}
                                  </button>
                                )}
                              </div>
                              <div className="text-xs text-slate-400 mt-0.5">{language === 'ar' ? item.name_fr : item.name_ar}</div>
                            </div>
                          </div>
                        </td>
                        <td className="p-3 text-xs">
                          {item.responsible_person_name_ar || item.responsible_person_name_fr || item.responsible_person_name ? (
                            <div className="flex items-center gap-1.5 font-bold text-slate-800">
                              <Crown className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />
                              <span>
                                {item.responsible_rank_ar ? <span className="text-emerald-700 font-black me-1">{item.responsible_rank_ar}</span> : null}
                                {language === 'ar' 
                                  ? (item.responsible_person_name_ar || item.responsible_person_name_fr || item.responsible_person_name) 
                                  : (item.responsible_person_name_fr || item.responsible_person_name_ar || item.responsible_person_name)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400 italic">{tr('Non désigné', 'غير محدد')}</span>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black bg-slate-100 text-slate-700">
                            <Users className="h-3 w-3 text-slate-500" />
                            {item.personnel_count || 0}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${item.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            {item.is_active ? tr('Actif', 'نشط') : tr('Archivé', 'مؤرشف')}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            {/* Quick inline button: Add sub-service directly to this service */}
                            <button
                              type="button"
                              onClick={() => {
                                setStructureForm({ ...emptyStructure, parent_id: item.id });
                                setShowStructureModal(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-all active:scale-95 shadow-xs"
                              title={tr('Ajouter un sous-service rattaché', 'إضافة مصلحة فرعية تابعة لهذا الهيكل')}
                            >
                              <FolderPlus className="h-3.5 w-3.5" />
                              <span>{tr('+ Sous-service', '+ مصلحة فرعية')}</span>
                            </button>

                            {/* Quick inline button: Add personnel directly to this service */}
                            <button
                              type="button"
                              onClick={() => {
                                setPersonForm({ ...emptyPerson, organizational_unit_id: item.id });
                                setShowPersonModal(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition-all active:scale-95 shadow-xs"
                              title={tr('Ajouter un personnel à cette structure', 'إضافة فرد إلى هذه المصلحة')}
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span>{tr('+ Personnel', '+ إضافة فرد')}</span>
                            </button>

                            {/* Edit structure */}
                            <button
                              type="button"
                              onClick={() => {
                                setStructureForm({
                                  ...emptyStructure,
                                  ...item,
                                  parent_id: item.parent_id || '',
                                  responsible_person_id: item.responsible_person_id || '',
                                  is_active: Boolean(item.is_active),
                                  is_accounting_entity: Boolean(item.is_accounting_entity)
                                });
                                setShowStructureModal(true);
                              }}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition"
                              title={tr('Modifier', 'تعديل')}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>

                            {/* Archive structure */}
                            <button
                              type="button"
                              onClick={() => handleDeleteStructure(item.id)}
                              disabled={!isAdmin || !item.is_active}
                              className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-600 transition"
                              title={tr('Archiver', 'أرشفة')}
                            >
                              <Archive className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. TAB: PERSONNEL & DOSSIERS */}
        {activeTab === 'personnel' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-black text-slate-800 flex items-center gap-2">
                  <Users className="h-5 w-5 text-teal-600" />
                  <span>{tr('Personnel & Dossiers de dotation', 'الأفراد والملفات وسجلات العهدة')}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tr(
                    'Gestion des effectifs rattachés aux différentes structures et services (Responsables de service et personnels).',
                    'تسيير أفراد وعناصر المصالح المختلفة (رؤساء المصالح والموظفون) ومتابعة عهدة العتاد وسندات C12.'
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setPersonForm(emptyPerson);
                    setShowPersonModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition shadow-sm"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{tr('Ajouter un personnel', 'إضافة فرد جديد')}</span>
                </button>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div className="flex flex-1 flex-wrap gap-2.5 items-center">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="absolute top-2.5 start-3 h-4 w-4 text-slate-400" />
                  <input
                    value={personnelSearch}
                    onChange={(e) => setPersonnelSearch(e.target.value)}
                    placeholder={tr('Rechercher par identifiant, nom, prénom, grade...', 'بحث برقم المعرف، الاسم، اللقب، الرتبة...')}
                    className="w-full rounded-xl border border-slate-300 bg-white ps-9 pe-3 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-teal-600"
                  />
                </div>

                {/* Filter by structure */}
                <select
                  value={personnelStructureFilter}
                  onChange={(e) => setPersonnelStructureFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none"
                >
                  <option value="">{tr('Toutes les structures', 'كافة الهياكل والمصالح')}</option>
                  {(adminData.structures || []).filter((s) => s.is_active).map((s) => (
                    <option key={s.id} value={s.id}>
                      {nameOfStructure(s)} ({s.code})
                    </option>
                  ))}
                </select>

                {/* Filter by role: Chef vs Membre */}
                <select
                  value={personnelRoleFilter}
                  onChange={(e) => setPersonnelRoleFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none"
                >
                  <option value="">{tr('Tous les rôles', 'الكل (موظفون ورؤساء مصالح)')}</option>
                  <option value="head">{tr('Chefs de service uniquement', 'رؤساء المصالح فقط')}</option>
                  <option value="member">{tr('Membres / Employés uniquement', 'الموظفون فقط')}</option>
                </select>
              </div>

              <div className="text-xs font-mono font-bold text-slate-500">
                {filteredPersonnelList.length} {tr('personnel(s)', 'فرد')}
              </div>
            </div>

            {/* Personnel Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3 text-start">{tr('ID / Matricule', 'المعرف')}</th>
                    <th className="p-3 text-start">{tr('Grade', 'الرتبة')}</th>
                    <th className="p-3 text-start">{tr('Nom et prénom', 'الاسم واللقب')}</th>
                    <th className="p-3 text-start">{tr('Service / Structure', 'المصلحة / الهيكل')}</th>
                    <th className="p-3 text-center">{tr('الصفة بالمصلحة', 'الصفة بالمصلحة')}</th>
                    <th className="p-3 text-center">{tr('Équipements', 'العتاد المسند')}</th>
                    <th className="p-3 text-center">C12</th>
                    <th className="p-3 text-center">{tr('Statut', 'الحالة')}</th>
                    <th className="p-3 text-center">{tr('Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPersonnelList.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="py-8 text-center text-slate-400 font-semibold">
                        {tr('Aucun personnel trouvé', 'لا يوجد أفراد مطابقين للبحث')}
                      </td>
                    </tr>
                  ) : (
                    filteredPersonnelList.map((item) => (
                      <tr key={item.id} className={`hover:bg-slate-50/80 transition-colors ${item.status === 'ARCHIVED' ? 'opacity-60' : ''}`}>
                        <td className="p-3 font-mono font-bold text-slate-600" dir="ltr">
                          {item.matricule}
                        </td>
                        <td className="p-3">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <Award className="h-3.5 w-3.5 text-emerald-600" />
                            <span>{language === 'ar' ? (item.rank_label_ar || item.rank_title || '—') : (item.rank_label_fr || item.rank_label_ar || item.rank_title || '—')}</span>
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{item.full_name_ar || `${item.last_name} ${item.first_name}`}</div>
                          <div className="text-[11px] text-slate-400 font-mono" dir="ltr">{item.last_name} {item.first_name}</div>
                        </td>
                        <td className="p-3 font-semibold text-slate-700">
                          {language === 'ar' ? item.structure_name_ar : item.structure_name_fr}
                        </td>
                        <td className="p-3 text-center">
                          {Boolean(item.is_unit_head) ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-amber-100 text-amber-900 border border-amber-300 shadow-xs">
                              <Crown className="h-3.5 w-3.5 text-amber-600" />
                              <span>{tr('Chef de service', 'رئيس المصلحة')}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              <Users className="h-3.5 w-3.5 text-slate-500" />
                              <span>{tr('Membre / Employé', 'موظف')}</span>
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center font-black text-emerald-700">
                          {item.equipment_count || 0}
                        </td>
                        <td className="p-3 text-center font-bold text-blue-700">
                          {item.c12_count || 0}
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            item.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {item.status}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex justify-center items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setPersonForm({
                                  ...emptyPerson,
                                  ...item,
                                  expected_updated_at: item.updated_at,
                                  rank_id: item.rank_id || '',
                                  rank_title: item.rank_title || item.rank_label_ar || '',
                                  is_unit_head: item.is_unit_head ? 1 : 0,
                                  organizational_unit_id: item.organizational_unit_id || '',
                                });
                                setShowPersonModal(true);
                              }}
                              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700 transition"
                              title={tr('Modifier', 'تعديل')}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => showPersonDossier(item)}
                              className="p-1.5 rounded-lg hover:bg-teal-50 text-teal-700 transition"
                              title={tr('Dossier et matériel en dotation', 'ملف العهدة والعتاد')}
                            >
                              <History className="h-4 w-4" />
                            </button>
                            {item.status !== 'ARCHIVED' && (
                              <button
                                type="button"
                                onClick={() => handleArchivePerson(item.id)}
                                className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-700 transition"
                                title={tr('Archiver', 'أرشفة')}
                              >
                                <Archive className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. TAB: WAREHOUSES */}
        {activeTab === 'warehouses' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-black text-slate-800 flex items-center gap-2">
                  <Warehouse className="h-5 w-5 text-emerald-600" />
                  <span>{tr('Magasins et lieux de stockage', 'المخازن المعتمدة وأماكن الحفظ')}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{tr('Gestion des magasins de stockage de l’établissement', 'المخزن الرئيسي والمخزن 2 وأماكن التخزين التابعة')}</p>
              </div>
              <button
                onClick={() => {
                  setWarehouseForm({ id: null, code: '', name: '', name_ar: '', name_fr: '', organizational_unit_id:
                    adminData.structures?.find((u) => u.code === 'C.I' && u.is_active)?.id ||
                    adminData.structures?.find((u) => u.is_accounting_entity && u.parent_id && u.is_active)?.id || '' });
                  setShowWarehouseModal(true);
                }}
                className="flex items-center space-x-2 space-x-reverse px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm"
              >
                <Plus className="h-4 w-4" />
                <span>{tr('Ajouter un magasin', 'إضافة مخزن جديد')}</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">{tr('Code magasin', 'رمز المخزن')}</th>
                    <th className="py-3 px-4">{tr('Nom (Arabe)', 'الاسم (بالعربية)')}</th>
                    <th className="py-3 px-4">{tr('Nom (Français)', 'الاسم (بالفرنسية)')}</th>
                    <th className="py-3 px-4">{tr('Structure de rattachement', 'الوحدة الإدارية التابع لها')}</th>
                    <th className="py-3 px-4 text-center">{tr('Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {warehouses.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-emerald-800">{w.code}</td>
                      <td className="py-3 px-4 font-semibold text-slate-800">{w.name_ar || w.name}</td>
                      <td className="py-3 px-4 font-sans text-slate-700">{w.name_fr || '—'}</td>
                      <td className="py-3 px-4 text-slate-600 text-xs font-medium">{language === 'fr' ? (w.unit_name_fr || w.unit_name || '—') : (w.unit_name || '—')}</td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center space-x-2 space-x-reverse">
                          <button
                            onClick={() => {
                              setWarehouseForm({ id: w.id, code: w.code, name: w.name, name_ar: w.name_ar || w.name, name_fr: w.name_fr || '', organizational_unit_id: w.organizational_unit_id });
                              setShowWarehouseModal(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100"
                            title={tr('Modifier', 'تعديل')}
                          >
                            <Edit className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteWarehouse(w.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100"
                            title={tr('Supprimer', 'حذف')}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. TAB: CATEGORIES */}
        {activeTab === 'categories' && (
          <div className="space-y-4">
            <div className="flex border-b border-slate-200 gap-2 pb-1">
              <button
                type="button"
                onClick={() => {
                  setCategorySubTab('equipment');
                  setCategorySearch('');
                }}
                className={`pb-2 px-3 text-xs font-bold border-b-2 transition-colors ${
                  categorySubTab === 'equipment'
                    ? 'border-emerald-600 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {tr('Catégories de matériel permanent', 'أصناف العتاد الدائم')} ({categories.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setCategorySubTab('consumables');
                  setCategorySearch('');
                }}
                className={`pb-2 px-3 text-xs font-bold border-b-2 transition-colors ${
                  categorySubTab === 'consumables'
                    ? 'border-emerald-600 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {tr('Catégories de consommables', 'أصناف المواد المستهلكة')} ({consumableCategories.length})
              </button>
            </div>

            {categorySubTab === 'equipment' ? (
              <>
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2">
                  <div>
                    <h2 className="text-lg font-black text-slate-800">{tr('Catégories de matériel permanent', 'أصناف وفئات العتاد ')}</h2>
                    <p className="text-xs text-slate-500">{tr('Liste des catégories de matériel et règles d’inventaire', 'قائمة أصناف التجهيزات وقواعد الجرد')}</p>
                  </div>
                  <button
                    onClick={() => {
                      setCategoryForm({ id: null, code: '', name_ar: '', name_fr: '', requires_inventory_number: true, requires_serial_number: true });
                      setShowCategoryModal(true);
                    }}
                    className="flex items-center space-x-2 space-x-reverse px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{tr('Ajouter une catégorie', 'إضافة صنف جديد')}</span>
                  </button>
                </div>

                {/* Filter and Search Bar */}
                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                  <div className="relative flex-1">
                    <Search className={`absolute top-2.5 ${isAr ? 'right-3' : 'left-3'} h-4 w-4 text-slate-400`} />
                    <input
                      type="text"
                      value={categorySearch}
                      onChange={(e) => setCategorySearch(e.target.value)}
                      placeholder={tr('Rechercher un code ou une désignation...', 'بحث سريع في الرمز أو التسمية...')}
                      className={`w-full ${isAr ? 'pr-9 pl-3' : 'pl-9 pr-3'} py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500`}
                    />
                    {categorySearch && (
                      <button
                        onClick={() => setCategorySearch('')}
                        className={`absolute top-2.5 ${isAr ? 'left-3' : 'right-3'} text-slate-400 hover:text-slate-600`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {(() => {
                  let filteredList = categories;
                  if (categorySearch.trim()) {
                    const q = categorySearch.toLowerCase().trim();
                    filteredList = filteredList.filter(c =>
                      (c.code && c.code.toLowerCase().includes(q)) ||
                      (c.name && c.name.toLowerCase().includes(q)) ||
                      (c.name_ar && c.name_ar.toLowerCase().includes(q)) ||
                      (c.name_fr && c.name_fr.toLowerCase().includes(q))
                    );
                  }

                  if (filteredList.length === 0) {
                    return (
                      <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-500 font-bold text-sm">
                        {tr('Aucune catégorie trouvée correspondant à votre recherche.', 'لم يتم العثور على أي صنف يطابق معايير البحث.')}
                      </div>
                    );
                  }

                  return (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-start text-sm">
                            <thead className="bg-slate-50/50 text-slate-600 font-bold border-b border-slate-100 text-xs">
                              <tr>
                                <th className="py-2.5 px-4">{tr('Code', 'رمز الصنف')}</th>
                                <th className="py-2.5 px-4">{tr('Nom (Arabe)', 'التسمية بالعربية')}</th>
                                <th className="py-2.5 px-4">{tr('Nom (Français)', 'التسمية بالفرنسية')}</th>
                                <th className="py-2.5 px-4 text-center">{tr('N° Inventaire requis', 'جرد إلزامي')}</th>
                                <th className="py-2.5 px-4 text-center">{tr('N° Série requis', 'رقم تسلسلي')}</th>
                                <th className="py-2.5 px-4 text-center">{tr('Équipements', 'العتاد')}</th>
                                <th className="py-2.5 px-4 text-center">{tr('Actions', 'إجراءات')}</th>
                              </tr>
                            </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {filteredList.map((c) => (
                                <tr key={c.id} className="hover:bg-slate-50/70">
                                  <td className="py-2.5 px-4 font-mono font-bold text-emerald-800">{c.code}</td>
                                  <td className="py-2.5 px-4 font-bold text-slate-900">{c.name_ar || c.name}</td>
                                  <td className="py-2.5 px-4 text-slate-600">{c.name_fr || '—'}</td>
                                  <td className="py-2.5 px-4 text-center">
                                    <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                                      c.requires_inventory_number ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                                    }`}>
                                      {c.requires_inventory_number ? tr('Oui', 'نعم') : tr('Non', 'لا')}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-4 text-center">
                                    <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                                      c.requires_serial_number ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'
                                    }`}>
                                      {c.requires_serial_number ? tr('Oui', 'نعم') : tr('Non', 'لا')}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-4 text-center font-bold text-slate-700">{c.equipment_count || 0}</td>
                                  <td className="py-2.5 px-4 text-center">
                                    <div className="flex items-center justify-center space-x-1.5 space-x-reverse">
                                      <button
                                        onClick={() => {
                                          setCategoryForm({
                                            id: c.id,
                                            code: c.code,
                                            name_ar: c.name_ar || c.name || '',
                                            name_fr: c.name_fr || '',
                                            requires_inventory_number: Boolean(c.requires_inventory_number),
                                            requires_serial_number: Boolean(c.requires_serial_number),
                                          });
                                          setShowCategoryModal(true);
                                        }}
                                        className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100"
                                        title={tr('Modifier', 'تعديل')}
                                      >
                                        <Edit className="h-4 w-4" />
                                      </button>
                                      <button
                                        onClick={() => handleDeleteCategory(c.id)}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100"
                                        title={tr('Supprimer', 'حذف')}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2">
                  <div>
                    <h2 className="text-lg font-black text-slate-800">{tr('Catégories de consommables', 'أصناف المواد المستهلكة ')}</h2>
                    <p className="text-xs text-slate-500">{tr('Liste des catégories d’articles consommables', 'قائمة أصناف المواد المستهلكة')}</p>
                  </div>
                  <button
                    onClick={() => {
                      setConsumableCategoryForm({ id: null, code: '', name_ar: '', name_fr: '', description: '' });
                      setShowConsumableCategoryModal(true);
                    }}
                    className="flex items-center space-x-2 space-x-reverse px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{tr('Ajouter une catégorie', 'إضافة صنف جديد')}</span>
                  </button>
                </div>

                {/* Filter and Search Bar */}
                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                  <div className="relative flex-1">
                    <Search className={`absolute top-2.5 ${isAr ? 'right-3' : 'left-3'} h-4 w-4 text-slate-400`} />
                    <input
                      type="text"
                      value={categorySearch}
                      onChange={(e) => setCategorySearch(e.target.value)}
                      placeholder={tr('Rechercher un code, désignation ou description...', 'بحث سريع في الرمز، التسمية أو الوصف...')}
                      className={`w-full ${isAr ? 'pr-9 pl-3' : 'pl-9 pr-3'} py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500`}
                    />
                    {categorySearch && (
                      <button
                        onClick={() => setCategorySearch('')}
                        className={`absolute top-2.5 ${isAr ? 'left-3' : 'right-3'} text-slate-400 hover:text-slate-600`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {(() => {
                  let filteredList = consumableCategories;
                  if (categorySearch.trim()) {
                    const q = categorySearch.toLowerCase().trim();
                    filteredList = filteredList.filter(c =>
                      (c.code && c.code.toLowerCase().includes(q)) ||
                      (c.name_ar && c.name_ar.toLowerCase().includes(q)) ||
                      (c.name_fr && c.name_fr.toLowerCase().includes(q)) ||
                      (c.description && c.description.toLowerCase().includes(q))
                    );
                  }

                  if (filteredList.length === 0) {
                    return (
                      <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-500 font-bold text-sm">
                        {tr('Aucune catégorie trouvée correspondant à votre recherche.', 'لم يتم العثور على أي صنف يطابق معايير البحث.')}
                      </div>
                    );
                  }

                  return (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-start text-sm">
                            <thead className="bg-slate-50/50 text-slate-600 font-bold border-b border-slate-100 text-xs">
                              <tr>
                                <th className="py-2.5 px-4">{tr('Code', 'رمز الصنف')}</th>
                                <th className="py-2.5 px-4">{tr('Nom (Arabe)', 'التسمية بالعربية')}</th>
                                <th className="py-2.5 px-4">{tr('Nom (Français)', 'التسمية بالفرنسية')}</th>
                                <th className="py-2.5 px-4">{tr('Description', 'الوصف')}</th>
                                <th className="py-2.5 px-4 text-center">{tr('Articles', 'المواد')}</th>
                                <th className="py-2.5 px-4 text-center">{tr('Actions', 'إجراءات')}</th>
                              </tr>
                            </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {filteredList.map((c) => (
                                <tr key={c.id} className="hover:bg-slate-50/70">
                                  <td className="py-2.5 px-4 font-mono font-bold text-emerald-800">{c.code}</td>
                                  <td className="py-2.5 px-4 font-bold text-slate-900">{c.name_ar}</td>
                                  <td className="py-2.5 px-4 text-slate-600">{c.name_fr || '—'}</td>
                                  <td className="py-2.5 px-4 text-slate-500 text-xs max-w-xs truncate">{c.description || '—'}</td>
                                  <td className="py-2.5 px-4 text-center font-bold text-slate-700">{c.articles_count || 0}</td>
                                  <td className="py-2.5 px-4 text-center">
                                    <div className="flex items-center justify-center space-x-1.5 space-x-reverse">
                                      <button
                                        onClick={() => {
                                          setConsumableCategoryForm({
                                            id: c.id,
                                            code: c.code,
                                            name_ar: c.name_ar,
                                            name_fr: c.name_fr || '',
                                            description: c.description || '',
                                          });
                                          setShowConsumableCategoryModal(true);
                                        }}
                                        className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100"
                                        title={tr('Modifier', 'تعديل')}
                                      >
                                        <Edit className="h-4 w-4" />
                                      </button>
                                      <button
                                        onClick={() => handleDeleteConsumableCategory(c.id)}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100"
                                        title={tr('Supprimer', 'حذف')}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}

        {/* 5. TAB: MILITARY RANKS */}
        {activeTab === 'ranks' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-black text-slate-800 flex items-center gap-2">
                  <Award className="h-5 w-5 text-emerald-600" />
                  <span>{tr('Grades et rangs militaires', 'جدول الرتب العسكرية')}</span>
                </h2>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Gestion des grades en langue arabe et française, ordre hiérarchique et utilisation dans les affectations et documents',
                    'إدارة وضبط الرتب باللغة العربية والفرنسية والترتيب التسلسلي لاستعمالها في بطاقات الأفراد والسندات الرسمية'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRankForm({
                    id: null,
                    code: '',
                    label_ar: '',
                    label_fr: '',
                    category: 'OFFICER',
                    sort_order: ranksList.length + 1,
                    is_active: true,
                  });
                  setShowRankModal(true);
                }}
                className="flex items-center space-x-2 space-x-reverse px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm"
              >
                <Plus className="h-4 w-4" />
                <span>{tr('Ajouter un grade', 'إضافة رتبة جديدة')}</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 text-center w-16">{tr('Ordre', 'الترتيب')}</th>
                    <th className="py-3 px-4">{tr('Code', 'الرمز')}</th>
                    <th className="py-3 px-4">{tr('Grade (Arabe)', 'الرتبة بالعربية')}</th>
                    <th className="py-3 px-4">{tr('Grade (Français)', 'الرتبة بالفرنسية')}</th>
                    <th className="py-3 px-4 text-center">{tr('Catégorie', 'الصنف / الفئة')}</th>
                    <th className="py-3 px-4 text-center">{tr('Statut', 'الحالة')}</th>
                    <th className="py-3 px-4 text-center">{tr('Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ranksList.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="py-8 text-center text-slate-400 font-medium">
                        {tr('Aucun grade enregistré', 'لا توجد رتب مسجلة')}
                      </td>
                    </tr>
                  ) : (
                    ranksList.map((r) => (
                      <tr key={r.id} className={`hover:bg-slate-50/70 ${!r.is_active ? 'opacity-60 bg-slate-50' : ''}`}>
                        <td className="py-3 px-4 text-center font-mono font-bold text-slate-500">
                          {r.sort_order}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-700" dir="ltr">
                          {r.code}
                        </td>
                        <td className="py-3 px-4 font-black text-slate-900 text-base">
                          {r.label_ar}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-600">
                          {r.label_fr || '—'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`text-[11px] px-2.5 py-1 rounded-full font-bold ${
                            r.category === 'OFFICER' ? 'bg-amber-100 text-amber-800' :
                            r.category === 'NCO' ? 'bg-blue-100 text-blue-800' :
                            r.category === 'CIVILIAN' ? 'bg-purple-100 text-purple-800' :
                            'bg-slate-100 text-slate-700'
                          }`}>
                            {r.category === 'OFFICER' ? tr('Officier', 'ضباط') :
                             r.category === 'NCO' ? tr('Sous-officier', 'ضباط صف') :
                             r.category === 'CIVILIAN' ? tr('Civil assimilé', 'مستخدم مدني') :
                             tr('Homme du rang', 'رتباء وجنود')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                            r.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {r.is_active ? tr('Actif', 'نشط') : tr('Inactif', 'معطل')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center space-x-2 space-x-reverse">
                            <button
                              type="button"
                              onClick={() => {
                                setRankForm({
                                  id: r.id,
                                  code: r.code,
                                  label_ar: r.label_ar,
                                  label_fr: r.label_fr || '',
                                  category: r.category || 'OFFICER',
                                  sort_order: r.sort_order || 0,
                                  is_active: Boolean(r.is_active),
                                });
                                setShowRankModal(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100"
                              title={tr('Modifier', 'تعديل')}
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRank(r.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100"
                              title={tr('Supprimer', 'حذف')}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: STRUCTURE (ADD / EDIT) */}
      {showStructureModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-[86vw] max-w-[1000px] max-h-[92vh] overflow-y-auto">
            <div className="sticky top-0 bg-white z-10 px-6 py-4 border-b flex items-center justify-between">
              <h2 className="font-black text-slate-900 flex items-center gap-2">
                <Layers className="h-5 w-5 text-emerald-600" />
                <span>{structureForm.id ? tr('Modifier la structure', 'تعديل الهيكل') : tr('Ajouter une structure ou un service', 'إضافة هيكل أو مصلحة جديدة')}</span>
              </h2>
              <button type="button" onClick={() => setShowStructureModal(false)} className="p-2 rounded-lg hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStructure} className="p-6 grid sm:grid-cols-2 gap-4">
              {structureForm.id && <p className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-900">{tr('Les documents déjà émis gardent les anciennes désignations. Pour changer le service gestionnaire, modifiez le rattachement du magasin et confirmez le transfert du matériel.', 'تحتفظ السندات السابقة بالتسميات القديمة. لتغيير المصلحة المسيرة، عدّل تبعية المخزن وأكد نقل مسؤولية العتاد.')}</p>}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Code structure', 'رمز الهيكل')} <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={structureForm.code}
                  onChange={(e) => setStructureForm({ ...structureForm, code: e.target.value.toUpperCase() })}
                  placeholder="DIR-GEN, SSI, BUR-MAT..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 font-mono font-bold"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Structure parente (Rattachement)', 'الهيكل الأب (الجهة التابع لها)')}
                </label>
                <select
                  value={structureForm.parent_id || ''}
                  onChange={(e) => setStructureForm({ ...structureForm, parent_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">— {tr('Structure racine (principale)', 'هيكل رئيسي (بدون أب)')} —</option>
                  {(adminData.structures || []).filter((x) => x.id !== structureForm.id).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.code} - {nameOfStructure(x)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Désignation en français', 'التسمية بالفرنسية')}
                </label>
                <input
                  value={structureForm.name_fr || ''}
                  onChange={(e) => setStructureForm({ ...structureForm, name_fr: e.target.value })}
                  placeholder="Direction générale, Bureau de suivi..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Désignation en arabe', 'التسمية بالعربية')}
                </label>
                <input
                  value={structureForm.name_ar || ''}
                  onChange={(e) => setStructureForm({ ...structureForm, name_ar: e.target.value })}
                  placeholder="المديرية العامة، مكتب المتابعة..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                  dir="rtl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Responsable officiel', 'المسؤول / رئيس المصلحة')}
                </label>
                <select
                  value={structureForm.responsible_person_id || ''}
                  onChange={(e) => setStructureForm({ ...structureForm, responsible_person_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">— {tr('Non désigné', 'غير محدد')} —</option>
                  {(adminData.personnel || []).filter((x) => x.status === 'ACTIVE').map((x) => (
                    <option key={x.id} value={x.id}>
                      {language === 'ar' ? (x.full_name_ar || `${x.last_name} ${x.first_name}`) : `${x.last_name} ${x.first_name}`} ({x.matricule})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Observations', 'ملاحظات')}
                </label>
                <input
                  value={structureForm.observations || ''}
                  onChange={(e) => setStructureForm({ ...structureForm, observations: e.target.value })}
                  placeholder={tr('Notes...', 'ملاحظات وتفاصيل إضافية...')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="struct-accounting"
                  checked={Boolean(structureForm.is_accounting_entity)}
                  onChange={(e) => setStructureForm({ ...structureForm, is_accounting_entity: e.target.checked })}
                  className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                />
                <label htmlFor="struct-accounting" className="text-xs font-bold text-slate-700 cursor-pointer">
                  {tr('Entité comptable autonome', 'تعتبر وحدة محاسبية مستقلة')}
                </label>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="struct-active"
                  checked={Boolean(structureForm.is_active)}
                  onChange={(e) => setStructureForm({ ...structureForm, is_active: e.target.checked })}
                  className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                />
                <label htmlFor="struct-active" className="text-xs font-bold text-slate-700 cursor-pointer">
                  {tr('Structure active', 'الهيكل نشط ومتاح في الجرد')}
                </label>
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowStructureModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm"
                >
                  <Save className="h-4 w-4" />
                  <span>{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer la structure', 'حفظ الهيكل')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DIRECT ADD PERSONNEL TO STRUCTURE */}
      {showPersonModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-[86vw] max-w-[1000px] max-h-[92vh] overflow-y-auto">
            <div className="sticky top-0 bg-white z-10 px-6 py-4 border-b flex items-center justify-between">
              <h2 className="font-black text-slate-900 flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-blue-600" />
                <span>{tr('Ajouter un personnel à la structure', 'إضافة فرد وتعيينه في المصلحة')}</span>
              </h2>
              <button type="button" onClick={() => setShowPersonModal(false)} className="p-2 rounded-lg hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSavePerson} className="p-6 grid sm:grid-cols-2 gap-4">
              {personForm.id && <p className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-900">{tr('Les anciens documents et remises restent au nom du destinataire initial. Utilisez un C12 pour réaffecter le matériel à une autre personne.', 'تبقى السندات والتسليمات السابقة باسم مستلمها الأصلي. استعمل سند C12 لنقل العتاد إلى شخص آخر.')}</p>}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Identifiant (ID interne)', 'المعرّف الآلي (ID)')}
                </label>
                <input
                  value={personForm.matricule || ''}
                  onChange={(e) => setPersonForm({ ...personForm, matricule: e.target.value })}
                  placeholder={tr('Généré automatiquement (ex: ID-0001)', 'يُنشأ تلقائياً (مثال: ID-0001)')}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-600"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Grade militaire', 'الرتبة العسكرية')}
                </label>
                <select
                  value={personForm.rank_id || ''}
                  onChange={(e) => {
                    const selRank = (adminData.ranks || []).find((r) => r.id === e.target.value);
                    setPersonForm({
                      ...personForm,
                      rank_id: e.target.value,
                      rank_title: selRank ? (language === 'ar' ? selRank.label_ar : selRank.label_fr) : personForm.rank_title
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">— {tr('Choisir un grade', 'اختيار الرتبة')} —</option>
                  {(adminData.ranks || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {language === 'ar' ? r.label_ar : r.label_fr} ({r.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Nom (Français)', 'اللقب (بالفرنسية)')}
                </label>
                <input
                  value={personForm.last_name}
                  onChange={(e) => setPersonForm({ ...personForm, last_name: e.target.value })}
                  placeholder="NOM..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Prénom (Français)', 'الاسم (بالفرنسية)')}
                </label>
                <input
                  value={personForm.first_name}
                  onChange={(e) => setPersonForm({ ...personForm, first_name: e.target.value })}
                  placeholder="Prénom..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Nom et prénom complet en arabe', 'الاسم واللقب الكامل بالعربية')}
                </label>
                <input
                  value={personForm.full_name_ar || ''}
                  onChange={(e) => setPersonForm({ ...personForm, full_name_ar: e.target.value })}
                  placeholder="فلان بن فلان..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                  dir="rtl"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {tr('Structure / Service de rattachement', 'المصلحة / الهيكل التابع له')} <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={personForm.organizational_unit_id}
                  onChange={(e) => setPersonForm({ ...personForm, organizational_unit_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">— {tr('Sélectionner la structure', 'اختيار المصلحة')} —</option>
                  {(adminData.structures || []).filter((x) => x.is_active).map((x) => (
                    <option key={x.id} value={x.id}>
                      {nameOfStructure(x)} ({x.code})
                    </option>
                  ))}
                </select>
              </div>

              {/* SITUATION IN STRUCTURE */}
              <div className="sm:col-span-2 space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  {tr('Qualité dans la structure', 'الصفة والمسؤولية في المصلحة')} <span className="text-rose-500">*</span>
                </label>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className={`p-3.5 rounded-xl border flex items-start gap-3 cursor-pointer transition ${
                    personForm.is_unit_head 
                      ? 'border-amber-500 bg-amber-50/70 shadow-xs ring-1 ring-amber-400' 
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}>
                    <input
                      type="radio"
                      name="situationRadioSettings"
                      checked={Boolean(personForm.is_unit_head)}
                      onChange={() => setPersonForm({ ...personForm, is_unit_head: 1 })}
                      className="mt-1"
                    />
                    <div>
                      <div className="font-black text-xs text-amber-950 flex items-center gap-1.5">
                        <Crown className="h-4 w-4 text-amber-600" />
                        <span>{tr('Chef de la structure / Responsable', 'رئيس المصلحة (المسؤول الأول)')}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {tr('Responsable officiel de l’entité et ordonnateur des mouvements', 'المسؤول الأول المعتمد على المصلحة')}
                      </p>
                    </div>
                  </label>

                  <label className={`p-3.5 rounded-xl border flex items-start gap-3 cursor-pointer transition ${
                    !personForm.is_unit_head 
                      ? 'border-teal-500 bg-teal-50/70 shadow-xs ring-1 ring-teal-400' 
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}>
                    <input
                      type="radio"
                      name="situationRadioSettings"
                      checked={!personForm.is_unit_head}
                      onChange={() => setPersonForm({ ...personForm, is_unit_head: 0 })}
                      className="mt-1"
                    />
                    <div>
                      <div className="font-black text-xs text-teal-950 flex items-center gap-1.5">
                        <Users className="h-4 w-4 text-teal-600" />
                        <span>{tr('Membre / Personnel du service', 'موظف / فرد تابع للمصلحة')}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {tr('Fait partie de l’équipe de la structure', 'فرد يعمل ضمن طاقم وعناصر المصلحة')}
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">{tr("Date d'affectation", 'تاريخ التعيين')}</label>
                <input
                  type="date"
                  value={personForm.assignment_date || ''}
                  onChange={(e) => setPersonForm({ ...personForm, assignment_date: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">{tr('Statut', 'الحالة')}</label>
                <select
                  value={personForm.status}
                  onChange={(e) => setPersonForm({ ...personForm, status: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 font-bold"
                >
                  <option value="ACTIVE">{tr('Actif', 'نشط')}</option>
                  <option value="INACTIVE">{tr('Inactif', 'غير نشط')}</option>
                  <option value="ARCHIVED">{tr('Archivé', 'مؤرشف')}</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1.5">{tr('Observations', 'ملاحظات')}</label>
                <input
                  type="text"
                  value={personForm.observations || ''}
                  onChange={(e) => setPersonForm({ ...personForm, observations: e.target.value })}
                  placeholder={tr('Observations éventuelles...', 'ملاحظات إضافية إن وجدت...')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowPersonModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm"
                >
                  <Save className="h-4 w-4" />
                  <span>{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer le personnel', 'حفظ بيانات الفرد')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PERSON DOSSIER & DOTATION */}
      {showDossierModal && selectedPerson && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-[86vw] max-w-[1100px] max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="sticky top-0 bg-white z-10 px-6 py-4 border-b flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-teal-50 text-teal-700">
                    <Users className="h-5 w-5" />
                  </span>
                  <h3 className="font-black text-slate-900 text-lg">
                    {tr('Dossier administratif & dotation', 'الملف الإداري وسجل العهدة')} — {selectedPerson.full_name_ar || `${selectedPerson.last_name} ${selectedPerson.first_name}`}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedPerson.matricule} · {language === 'ar' ? selectedPerson.structure_name_ar : selectedPerson.structure_name_fr} · {Boolean(selectedPerson.is_unit_head) ? (language === 'ar' ? 'رئيس المصلحة' : 'Chef de service') : (language === 'ar' ? 'موظف' : 'Membre')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setShowDossierModal(false); setSelectedPerson(null); }}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {loadingDossier ? (
                <div className="py-12 text-center text-slate-400 font-bold">{tr('Chargement du dossier...', 'جاري تحميل ملف الفرد...')}</div>
              ) : (
                <>
                  <section>
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-black text-slate-900 text-sm flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
                        <span>{tr('Équipements actuellement en dotation', 'العتاد الموجود حاليًا في العهدة')}</span>
                      </h4>
                      <span className="text-xs font-mono font-bold bg-emerald-50 text-emerald-800 px-2.5 py-0.5 rounded-full border border-emerald-200">
                        {personDossier.assignedEquipment.length} {tr('unités', 'عتاد')}
                      </span>
                    </div>
                    {personDossier.assignedEquipment.length === 0 ? (
                      <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-400 font-medium">
                        {tr('Aucun équipement actuellement en dotation pour ce personnel', 'لا يوجد عتاد في عهدة هذا الفرد حالياً')}
                      </p>
                    ) : (
                      <div className="grid sm:grid-cols-2 gap-3">
                        {personDossier.assignedEquipment.map((item) => (
                          <div key={item.id} className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs font-black text-emerald-800 bg-white px-2 py-0.5 rounded border border-emerald-200" dir="ltr">
                                {item.inventory_number}
                              </span>
                              {item.document_number && (
                                <span className="text-[11px] font-mono font-bold text-slate-500">
                                  C12 N° {formatC12DisplayNumber(item.document_number)}
                                </span>
                              )}
                            </div>
                            <div className="font-bold text-sm text-slate-900 mt-2">{item.designation}</div>
                            <div className="text-xs text-slate-500 mt-1">
                              {[item.brand, item.model, item.serial_number && `S/N: ${item.serial_number}`].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section>
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-black text-slate-900 text-sm flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-blue-500"></span>
                        <span>{tr('Bons C12 associés', 'سندات C12 المرتبطة')}</span>
                      </h4>
                      <span className="text-xs font-mono font-bold bg-blue-50 text-blue-800 px-2.5 py-0.5 rounded-full border border-blue-200">
                        {personDossier.personnelDocuments.length} {tr('documents', 'سندات')}
                      </span>
                    </div>
                    {personDossier.personnelDocuments.length === 0 ? (
                      <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-400 font-medium">
                        {tr('Aucun document C12 associé', 'لا توجد سندات C12 مرتبطة بهذا الفرد')}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2.5">
                        {personDossier.personnelDocuments.map((doc) => (
                          <a
                            key={doc.id}
                            href={`/documents?docId=${encodeURIComponent(doc.id)}`}
                            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold hover:border-teal-500 hover:text-teal-700 shadow-xs transition"
                          >
                            <span className="font-mono text-teal-800" dir="ltr">{formatDocumentNumber(doc.number)}</span>
                            <span className="text-slate-400">·</span>
                            <span>{doc.title || doc.type}</span>
                            <span className="rounded px-1.5 py-0.5 text-[10px] bg-slate-100 text-slate-600">{doc.status}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </section>

                  <section>
                    <h4 className="font-black text-slate-900 text-sm mb-3 flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-slate-400"></span>
                      <span>{tr('Historique des mouvements de matériel', 'سجل حركات العتاد (إسناد / استرجاع)')}</span>
                    </h4>
                    {personDossier.equipmentHistory.length === 0 ? (
                      <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-400 font-medium">
                        {tr('Aucun historique de mouvement', 'لا توجد حركات عتاد مسجلة')}
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-slate-50 text-slate-600 font-bold">
                            <tr>
                              <th className="p-2.5 text-start">{tr('Équipement', 'العتاد')}</th>
                              <th className="p-2.5 text-center">{tr('Type de mouvement', 'نوع الحركة')}</th>
                              <th className="p-2.5 text-center">{tr('Période', 'الفترة')}</th>
                              <th className="p-2.5 text-center">C12</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {personDossier.equipmentHistory.map((item) => (
                              <tr key={item.id} className="hover:bg-slate-50/70">
                                <td className="p-2.5">
                                  <div className="font-mono font-bold text-slate-900" dir="ltr">{item.inventory_number}</div>
                                  <div className="text-[11px] text-slate-500">{item.designation}</div>
                                </td>
                                <td className="p-2.5 text-center">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                    item.assignment_type === 'ASSIGNMENT' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                  }`}>
                                    {item.assignment_type}
                                  </span>
                                </td>
                                <td className="p-2.5 text-center font-mono text-slate-600" dir="ltr">
                                  {item.effective_from} → {item.effective_to || tr('en cours', 'مستمر')}
                                </td>
                                <td className="p-2.5 text-center font-mono font-bold text-teal-800" dir="ltr">
                                  {item.document_number || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WAREHOUSE FORM */}
      {showWarehouseModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="text-base font-black text-slate-800 mb-4">
              {warehouseForm.id ? tr('Modifier le magasin', 'تعديل المخزن') : tr('Ajouter un magasin', 'إضافة مخزن جديد')}
            </h3>
            <form onSubmit={handleSaveWarehouse} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Code magasin', 'رمز المخزن')}</label>
                <input
                  type="text"
                  required
                  value={warehouseForm.code}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, code: e.target.value.toUpperCase() })}
                  placeholder="MAG-02"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom (Arabe)', 'الاسم (بالعربية)')}</label>
                <input
                  type="text"
                  required
                  value={warehouseForm.name_ar}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, name_ar: e.target.value })}
                  placeholder="المخزن الفرعي للإعلام الآلي"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  dir="rtl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom (Français)', 'الاسم (بالفرنسية)')}</label>
                <input
                  type="text"
                  value={warehouseForm.name_fr}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, name_fr: e.target.value })}
                  placeholder="Magasin Secondaire Informatique"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-sans"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Structure de rattachement', 'الوحدة التابع لها')}</label>
                <select
                  required
                  value={warehouseForm.organizational_unit_id}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, organizational_unit_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="">— {tr('Choisir la structure', 'اختر الوحدة الإدارية')} —</option>
                  {(adminData.structures || []).filter((u) => u.is_accounting_entity && u.parent_id && u.is_active).map((u) => (
                    <option key={u.id} value={u.id}>{nameOfStructure(u)} ({u.code})</option>
                  ))}
                </select>
                <p className="mt-2 text-xs text-amber-700">{tr('Changer cette structure transfère la responsabilité des équipements du magasin après confirmation. Les anciens documents sont conservés.', 'تغيير المصلحة هنا ينقل مسؤولية عتاد المخزن بعد التأكيد. تبقى السندات السابقة محفوظة.')}</p>
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowWarehouseModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                >
                  {tr('Enregistrer', 'حفظ')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CATEGORY FORM */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="text-base font-black text-slate-800 mb-4">
              {categoryForm.id ? tr('Modifier la catégorie de matériel', 'تعديل صنف العتاد') : tr('Ajouter une catégorie de matériel', 'إضافة صنف عتاد جديد')}
            </h3>
            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Code', 'رمز الصنف')} <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  required
                  value={categoryForm.code}
                  onChange={(e) => setCategoryForm({ ...categoryForm, code: e.target.value.toUpperCase() })}
                  placeholder="TABLETS"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom (Arabe)', 'التسمية بالعربية')} <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  required
                  value={categoryForm.name_ar}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name_ar: e.target.value })}
                  placeholder="أجهزة لوحية ذكية (Tablets)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                  dir="rtl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom (Français)', 'التسمية بالفرنسية')}</label>
                <input
                  type="text"
                  value={categoryForm.name_fr}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name_fr: e.target.value })}
                  placeholder="Tablettes Tactiles..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="space-y-2 pt-2">
                <div className="flex items-center space-x-2 space-x-reverse">
                  <input
                    type="checkbox"
                    id="cat-req-inv"
                    checked={categoryForm.requires_inventory_number}
                    onChange={(e) => setCategoryForm({ ...categoryForm, requires_inventory_number: e.target.checked })}
                    className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                  />
                  <label htmlFor="cat-req-inv" className="text-xs font-bold text-slate-700 cursor-pointer">
                    {tr('N° Inventaire obligatoire pour ce matériel', 'رقم الجرد إلزامي لهذا الصنف')}
                  </label>
                </div>
                <div className="flex items-center space-x-2 space-x-reverse">
                  <input
                    type="checkbox"
                    id="cat-req-sn"
                    checked={categoryForm.requires_serial_number}
                    onChange={(e) => setCategoryForm({ ...categoryForm, requires_serial_number: e.target.checked })}
                    className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                  />
                  <label htmlFor="cat-req-sn" className="text-xs font-bold text-slate-700 cursor-pointer">
                    {tr('N° de Série (S/N) obligatoire', 'الرقم التسلسلي إلزامي لهذا الصنف')}
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                >
                  {tr('Enregistrer', 'حفظ')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONSUMABLE CATEGORY FORM */}
      {showConsumableCategoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="text-base font-black text-slate-800 mb-4">
              {consumableCategoryForm.id ? tr('Modifier le صنف consommable', 'تعديل صنف المستهلكات') : tr('Ajouter un صنف consommable', 'إضافة صنف مستهلكات جديد')}
            </h3>
            <form onSubmit={handleSaveConsumableCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Code', 'رمز الصنف')} <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  required
                  value={consumableCategoryForm.code}
                  onChange={(e) => setConsumableCategoryForm({ ...consumableCategoryForm, code: e.target.value.toUpperCase() })}
                  placeholder="TONER, CABLE, PAP..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom (Arabe)', 'التسمية بالعربية')} <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  required
                  value={consumableCategoryForm.name_ar}
                  onChange={(e) => setConsumableCategoryForm({ ...consumableCategoryForm, name_ar: e.target.value })}
                  placeholder="خراطيش الحبر، كوابل ووصلات..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                  dir="rtl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom (Français)', 'التسمية بالفرنسية')}</label>
                <input
                  type="text"
                  value={consumableCategoryForm.name_fr}
                  onChange={(e) => setConsumableCategoryForm({ ...consumableCategoryForm, name_fr: e.target.value })}
                  placeholder="Cartouches et toners, Câblage..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Description', 'الوصف والملاحظات')}</label>
                <textarea
                  value={consumableCategoryForm.description}
                  onChange={(e) => setConsumableCategoryForm({ ...consumableCategoryForm, description: e.target.value })}
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowConsumableCategoryModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                >
                  {tr('Enregistrer', 'حفظ')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RANK FORM */}
      {showRankModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="text-base font-black text-slate-800 mb-4 flex items-center gap-2">
              <Award className="h-5 w-5 text-emerald-600" />
              <span>{rankForm.id ? tr('Modifier le grade', 'تعديل الرتبة العسكرية') : tr('Ajouter un grade militaire', 'إضافة رتبة عسكرية جديدة')}</span>
            </h3>
            <form onSubmit={handleSaveRank} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tr('Code du grade', 'رمز الرتبة')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={rankForm.code}
                  onChange={(e) => setRankForm({ ...rankForm, code: e.target.value.toUpperCase() })}
                  placeholder="COL, CDT, CPT..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tr('Désignation du grade (Arabe)', 'التسمية بالعربية')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={rankForm.label_ar}
                  onChange={(e) => setRankForm({ ...rankForm, label_ar: e.target.value })}
                  placeholder="عقيد، رائد، نقيب..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                  dir="rtl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tr('Désignation du grade (Français)', 'التسمية بالفرنسية')}
                </label>
                <input
                  type="text"
                  value={rankForm.label_fr}
                  onChange={(e) => setRankForm({ ...rankForm, label_fr: e.target.value })}
                  placeholder="Colonel, Commandant..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr('Catégorie', 'الصنف / الفئة')}
                  </label>
                  <select
                    value={rankForm.category}
                    onChange={(e) => setRankForm({ ...rankForm, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    <option value="OFFICER">{tr('Officier', 'ضباط')}</option>
                    <option value="NCO">{tr('Sous-officier', 'ضباط صف')}</option>
                    <option value="ENLISTED">{tr('Homme du rang', 'رتباء وجنود')}</option>
                    <option value="CIVILIAN">{tr('Personnel Civil', 'مستخدم مدني شبيه')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr('Ordre hiérarchique', 'الترتيب التسلسلي')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={rankForm.sort_order}
                    onChange={(e) => setRankForm({ ...rankForm, sort_order: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div className="flex items-center space-x-2 space-x-reverse pt-1">
                <input
                  type="checkbox"
                  id="rank-is-active"
                  checked={rankForm.is_active}
                  onChange={(e) => setRankForm({ ...rankForm, is_active: e.target.checked })}
                  className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                />
                <label htmlFor="rank-is-active" className="text-xs font-bold text-slate-700 cursor-pointer">
                  {tr('Grade actif et utilisable dans la gestion', 'رتبة نشطة ومتاحة للاستعمال في المنظومة')}
                </label>
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRankModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                >
                  {saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer', 'حفظ الرتبة')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Import Structures from Excel */}
      {structuresImport.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-[92vw] max-w-[1000px] max-h-[92vh] overflow-y-auto">
            <div className="sticky top-0 bg-white z-10 px-6 py-4 border-b flex items-center justify-between">
              <h2 className="font-black text-slate-900 flex items-center gap-2">
                <Upload className="h-5 w-5 text-teal-700" />
                <span>{tr('Importer des structures (Excel)', 'استيراد المصالح من ملف Excel')}</span>
              </h2>
              <button type="button" onClick={() => setStructuresImport(emptyStructuresImport)} className="p-2 rounded-lg hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900 leading-relaxed">
                {tr(
                  'Seule la première feuille est lue. Colonnes : Code_Structure*, Nom_Arabe*, Nom_Francais*, Code_Structure_Parente, Entite_Comptable_Oui_Non, Observations. Le parent peut être défini dans le fichier ou exister déjà dans l’application.',
                  'يقرأ التطبيق الورقة الأولى فقط. الأعمدة: رمز_المصلحة*، التسمية_بالعربية*، التسمية_بالفرنسية*، رمز_المصلحة_الأعلى، جهة_محاسبية_نعم_لا، ملاحظات_ووصف. يمكن أن تكون المصلحة الأم معرفة في الملف أو موجودة مسبقاً في التطبيق.'
                )}{' '}
                <button type="button" onClick={handleExportStructuresTemplate} className="font-black underline">
                  {tr('Télécharger le modèle vierge', 'تحميل النموذج الفارغ')}
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="block text-xs font-bold text-slate-700 mb-1">{tr('Fichier Excel (.xlsx)', 'ملف Excel (.xlsx)')}</span>
                  <input
                    type="file"
                    accept=".xlsx"
                    onChange={(e) => setStructuresImport({ ...structuresImport, file: e.target.files?.[0] || null, rows: [], report: null, error: '' })}
                    className="w-full text-xs border border-slate-300 rounded-xl p-2 bg-white"
                  />
                </label>
                <fieldset>
                  <legend className="block text-xs font-bold text-slate-700 mb-1">{tr('Codes déjà existants', 'الرموز الموجودة مسبقاً')}</legend>
                  {[
                    ['skip', tr('Ignorer (créer seulement les nouvelles)', 'تجاهلها (إنشاء الجديدة فقط)')],
                    ['update', tr('Mettre à jour (désignation, parent, comptable)', 'تحديثها (التسمية، المصلحة الأم، الصفة المحاسبية)')],
                  ].map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2 text-xs text-slate-700 py-0.5">
                      <input
                        type="radio"
                        name="structures-import-mode"
                        checked={structuresImport.mode === value}
                        onChange={() => setStructuresImport({ ...structuresImport, mode: value, report: null, error: '' })}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
              </div>

              {structuresImport.error && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800">{structuresImport.error}</p>
              )}

              {structuresImport.report && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">{tr('Nouvelles', 'جديدة')}: {structuresImport.report.summary.create}</span>
                    <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">{tr('Mises à jour', 'تحديث')}: {structuresImport.report.summary.update}</span>
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">{tr('Ignorées', 'متجاهلة')}: {structuresImport.report.summary.skip}</span>
                    <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800">{tr('Erreurs', 'أخطاء')}: {structuresImport.report.summary.errors}</span>
                  </div>
                  <div className="max-h-[45vh] overflow-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr>
                          <th className="p-2 text-start">#</th>
                          <th className="p-2 text-start">{tr('Code', 'الرمز')}</th>
                          <th className="p-2 text-start">{tr('Désignation', 'التسمية')}</th>
                          <th className="p-2 text-start">{tr('Parent', 'المصلحة الأم')}</th>
                          <th className="p-2 text-start">{tr('Action', 'الإجراء')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {structuresImport.report.rows.map((r) => (
                          <tr key={`${r.line}-${r.code}`} className={`border-t ${r.errors.length ? 'bg-rose-50' : ''}`}>
                            <td className="p-2 text-slate-400">{r.line}</td>
                            <td className="p-2 font-mono font-bold">{r.code}</td>
                            <td className="p-2">{isAr ? (r.name_ar || r.name_fr) : (r.name_fr || r.name_ar)}</td>
                            <td className="p-2 font-mono">{r.parent_code || '—'}</td>
                            <td className="p-2">
                              {r.errors.length ? (
                                <span className="text-rose-700 font-bold">{r.errors.join(' · ')}</span>
                              ) : (
                                <span className={`px-2 py-0.5 rounded-full font-bold ${r.status === 'create' ? 'bg-emerald-100 text-emerald-800' : r.status === 'update' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                                  {r.status === 'create' ? tr('Créer', 'إنشاء') : r.status === 'update' ? tr('Mettre à jour', 'تحديث') : tr('Existe — ignorée', 'موجودة — تُتجاهل')}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStructuresImport(emptyStructuresImport)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="button"
                  disabled={structuresImport.busy || !structuresImport.file}
                  onClick={() => runStructuresImport(true)}
                  className="px-4 py-2 rounded-xl bg-white border border-teal-700 text-teal-800 hover:bg-teal-50 text-xs font-bold disabled:opacity-50"
                >
                  {structuresImport.busy ? tr('Analyse...', 'جاري التحليل...') : tr('Prévisualiser', 'معاينة')}
                </button>
                <button
                  type="button"
                  disabled={
                    structuresImport.busy || !structuresImport.report || !structuresImport.report.success
                    || (structuresImport.report.summary.create + structuresImport.report.summary.update) === 0
                  }
                  onClick={() => runStructuresImport(false)}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  {tr('Confirmer l’importation', 'تأكيد الاستيراد')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Export Structures & Download Models */}
      {showStructuresExportModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-start justify-between pb-4 border-b border-slate-100 mb-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/20">
                  <FolderTree className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-800">
                    {tr('Documents de l’Organigramme & Modèles de Saisie', 'كشوف الهيكل التنظيمي ونماذج التعبئة')}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {tr(
                      'Exportez les données actuelles ou téléchargez un modèle vierge pour la saisie et l’importation.',
                      'تصدير بيانات الهياكل والمصالح مع الأفراد، أو تحميل النموذج القياسي الفارغ للاستعمال.'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStructuresExportModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Content Cards */}
            <div className="space-y-4">
              {/* Card 1: Current data Excel (.xlsx) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/50 via-white to-teal-50/30 hover:border-emerald-300 transition-all shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700 flex-shrink-0 mt-0.5">
                      <FileSpreadsheet className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-black text-slate-800">
                          {tr('Kechf complet des structures & personnels (Excel)', 'كشف المصالح والأفراد الحاليين (Excel .xlsx)')}
                        </h4>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          {tr('3 Feuilles', '3 أوراق عمل مدمجة')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {tr(
                          'Fichier Excel complet avec les structures, la liste nominative des personnels (matricules, grades) et un état synthétique hiérarchique.',
                          'ملف إكسل كامل يتضمن جدول الهياكل والمصالح، جدول الأفراد بجميع الرتب والوظائف، مع كشف تركيبي هرمي شامل يجمع كل مصلحة بأفرادها.'
                        )}
                      </p>
                      <div className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-3 font-semibold">
                        <span>• {adminData.structures?.length || 0} {tr('structures', 'مصلحة وهيكل')}</span>
                        <span>• {adminData.personnel?.length || 0} {tr('personnels', 'فرد مسجل')}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exportingStructures}
                    onClick={handleExportStructuresExcel}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold transition-all shadow-sm flex-shrink-0 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    <span>{exportingStructures ? tr('Génération...', 'جاري الإنشاء...') : tr('Télécharger Excel', 'تحميل كشف Excel')}</span>
                  </button>
                </div>
              </div>

              {/* Card 2: Current data Word (.docx) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/40 via-white to-indigo-50/20 hover:border-blue-300 transition-all shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="p-2.5 rounded-xl bg-blue-100 text-blue-700 flex-shrink-0 mt-0.5">
                      <FileText className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-black text-slate-800">
                          {tr('Document officiel de l’Organigramme (Word .docx)', 'كشف الهيكل التنظيمي الرسمي (Word .docx)')}
                        </h4>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                          {tr('Prêt à imprimer', 'جاهز للطباعة والتوقيع')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {tr(
                          'Document Word officiel mis en page selon les normes administratives, avec tableaux des structures, chefs de service et effectifs rattachés.',
                          'مستند رسمي منسق وفق المعايير الإدارية، يحتوي جداول منظمة للهياكل مع مسؤوليها وقوائم الأفراد المكلفين بكل مصلحة.'
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exportingStructures}
                    onClick={handleExportStructuresWord}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-bold transition-all shadow-sm flex-shrink-0 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    <span>{exportingStructures ? tr('Génération...', 'جاري الإنشاء...') : tr('Télécharger Word', 'تحميل مستند Word')}</span>
                  </button>
                </div>
              </div>

              {/* Card 3: Standard Empty Template (.xlsx) */}
              <div className="p-4 sm:p-5 rounded-2xl border-2 border-dashed border-teal-300 bg-teal-50/30 hover:bg-teal-50/50 transition-all">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="p-2.5 rounded-xl bg-teal-100 text-teal-800 flex-shrink-0 mt-0.5">
                      <Download className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-black text-teal-900">
                          {tr('Modèle standard vierge pour saisie (Excel .xlsx)', 'النموذج القياسي الفارغ للاستعمال والتعبئة (Excel)')}
                        </h4>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-teal-200 text-teal-900">
                          {tr('Modèle vierge recommandé', 'نموذج فارغ معتمد')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {tr(
                          'Gabarit standard prêt à l’emploi contenant les feuilles de saisie des structures, des personnels et le guide des instructions avec des exemples pratiques.',
                          'نموذج إكسل قياسي مهيأ بأعمدة المصالح، رتب وأرقام الأفراد، مع ورقة تعليمات وأمثلة عملية جاهزة للاستعمال والتوزيع لجمع البيانات.'
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exportingStructures}
                    onClick={handleExportStructuresTemplate}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-95 text-white text-xs font-bold transition-all shadow-sm flex-shrink-0 disabled:opacity-50"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span>{exportingStructures ? tr('Génération...', 'جاري الإنشاء...') : tr('Télécharger le Modèle', 'تحميل النموذج الفارغ')}</span>
                  </button>
                </div>
              </div>

              {/* Card 4: Print tree view */}
              <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 bg-slate-50/70 hover:bg-slate-50 transition-all">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-slate-200 text-slate-700 flex-shrink-0">
                      <Printer className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-800">
                        {tr('Imprimer l’arbre tel qu’affiché à l’écran', 'طباعة الشجرة كما هي معروضة حالياً على الشاشة')}
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        {tr(
                          'Prend en compte l’état actuel de déploiement et de réduction (+/-) des branches.',
                          'تراعي الطباعة حالة الطي والتوسيع الحالية للمصالح والمصالح الفرعية.'
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowStructuresExportModal(false);
                      setTimeout(() => window.print(), 250);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold transition-all shadow-2xs flex-shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>{tr('Imprimer', 'طباعة')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Note & Footer */}
            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0"></span>
                <span>
                  {tr(
                    'Les modèles sont compatibles avec Microsoft Excel, LibreOffice Calc et Google Sheets.',
                    'النماذج متوافقة مع Microsoft Excel و LibreOffice و Google Sheets.'
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowStructuresExportModal(false)}
                className="w-full sm:w-auto px-5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
              >
                {tr('Fermer', 'إغلاق')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
