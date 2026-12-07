'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  CheckCircle,
  FileSpreadsheet,
  PackageOpen,
  Plus,
  Search,
  ShoppingCart,
  Tags,
  Edit,
  Trash2,
  X,
  ArrowRightLeft,
  Upload,
} from 'lucide-react';
import ConsumablesImportModal from '@/components/ConsumablesImportModal';
import CategorySelectGroup from '@/components/CategorySelectGroup';
import { downloadExcel } from '@/lib/excel-client';
import { useLanguage } from '@/components/LanguageProvider';
import { usePermissions } from '@/lib/use-permissions';
import MetadataFields from '@/components/MetadataFields';
import SortableTableHeader from '@/components/SortableTableHeader';
import { sortRows } from '@/lib/sort-rows';
import {
  CONSUMABLE_METADATA_TEMPLATES,
  metadataFieldsForCategory,
  parseJsonObject,
  getWarehouseDisplayName,
  formatPersonName,
  getUnitDisplayName,
  formatQuantityWithUnit,
} from '@/lib/metadata-fields';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { formatDocumentNumber } from '@/lib/c12-display';

const labels = {
  fr: {
    title: 'Stock des consommables', subtitle: 'Acquisitions, quantités, distribution C12 et rapports de consommation',
    newArticle: 'Nouvel article', receipt: 'Enregistrer une acquisition', articles: 'Articles', totalStock: 'Quantité en stock',
    lowStock: 'Seuil atteint', search: 'Rechercher par code ou désignation...', code: 'Code', designation: 'Désignation',
    category: 'Catégorie', unit: 'Unité de mesure', location: 'Emplacement', allLocations: 'Tous les emplacements', warehouse: 'Magasin / Emplacement', stock: 'Stock', minimum: 'Stock minimum', acquired: 'Acquis',
    distributed: 'Distribué', actions: 'Actions', receive: 'Réceptionner', edit: 'Modifier', noItems: 'Aucun consommable enregistré.',
    reports: 'Mouvements et rapports', year: 'Année', allYears: 'Toutes les années', position: 'Position',
    jobPost: 'Poste occupé', allJobPosts: 'Tous les postes',
    allPositions: 'Toutes les positions', person: 'Bénéficiaire', allPeople: 'Tous les bénéficiaires', c12: 'N° C12 / référence',
    article: 'Article', allArticles: 'Tous les articles', export: 'Exporter le rapport', date: 'Date', movement: 'Mouvement',
    quantity: 'Quantité', reference: 'Référence', beneficiary: 'Bénéficiaire / poste', acquisition: 'Acquisition',
    distribution: 'Distribution C12', reconciliation: 'Ajustement d’inventaire', noMovements: 'Aucun mouvement selon les filtres.', save: 'Enregistrer', cancel: 'Annuler',
    createTitle: 'Créer une fiche de consommable', editArticleTitle: 'Modifier la fiche du consommable', receiveTitle: 'Réception sur bon de commande', notes: 'Observations',
    purchaseOrder: 'N° bon de commande', supplier: 'Fournisseur', invoice: 'N° facture', receiptDate: 'Date de réception',
    unitPrice: 'Prix unitaire HT', vat: 'TVA (%)', discount: 'Remise (%)', totalHt: 'Total HT après remise',
    totalTtc: 'Total TTC', selectArticle: 'Sélectionner un article', saving: 'Enregistrement...',
    manageCategories: 'Catégories', allCategories: 'Toutes les catégories', selectCategory: 'Sélectionner une catégorie',
    categoriesTitle: 'Gestion des catégories de consommables', newCategory: 'Nouvelle catégorie', editCategory: 'Modifier la catégorie',
    categoryCode: 'Code de la catégorie', categoryNameAr: 'Désignation (Arabe)', categoryNameFr: 'Désignation (Français)',
    categoryDescription: 'Description & Détails', articlesCount: 'Articles liés',
    automaticCode: 'Généré automatiquement selon la catégorie',
    confirmDeleteCategory: 'Êtes-vous sûr de vouloir supprimer cette catégorie ?',
    assignReceipts: 'Compléter les bons de commande', assignReceiptTitle: 'Affecter une réception existante',
    unassignedQuantity: 'Quantité sans bon', noUnassigned: 'Aucune réception à compléter',
    receiptRegister: 'Registre des réceptions',
  },
  ar: {
    title: 'مخزون المواد المستهلكة', subtitle: 'تسيير الاقتناء والكميات والتوزيع عبر C12 وتقارير الاستهلاك',
    newArticle: 'مادة جديدة', receipt: 'تسجيل اقتناء', articles: 'المواد', totalStock: 'إجمالي الرصيد',
    lowStock: 'بلغ الحد الأدنى', search: 'البحث بالرمز أو التسمية...', code: 'الرمز', designation: 'التسمية',
    category: 'الصنف', unit: 'وحدة القياس', location: 'مكان التواجد', allLocations: 'جميع الأماكن', warehouse: 'المخزن / مكان التواجد', stock: 'الرصيد', minimum: 'الحد الأدنى', acquired: 'المقتنى',
    distributed: 'الموزع', actions: 'إجراءات', receive: 'إدخال كمية', edit: 'تعديل', noItems: 'لا توجد مواد مستهلكة مسجلة.',
    reports: 'الحركات والتقارير', year: 'السنة', allYears: 'كل السنوات', position: 'الوضعية',
    jobPost: 'المنصب المشغول', allJobPosts: 'كل المناصب',
    allPositions: 'كل الوضعيات', person: 'المستفيد', allPeople: 'كل المستفيدين', c12: 'رقم C12 / المرجع',
    article: 'المادة', allArticles: 'كل المواد', export: 'تصدير التقرير', date: 'التاريخ', movement: 'الحركة',
    quantity: 'الكمية', reference: 'المرجع', beneficiary: 'المستفيد / المنصب', acquisition: 'اقتناء',
    distribution: 'توزيع C12', reconciliation: 'تسوية جرد', noMovements: 'لا توجد حركات وفق المرشحات.', save: 'حفظ', cancel: 'إلغاء',
    createTitle: 'إنشاء بطاقة مادة مستهلكة', editArticleTitle: 'تعديل بطاقة مادة مستهلكة', receiveTitle: 'استلام بموجب طلب شراء', notes: 'ملاحظات',
    purchaseOrder: 'رقم طلب الشراء', supplier: 'المورد', invoice: 'رقم الفاتورة', receiptDate: 'تاريخ الاستلام',
    unitPrice: 'سعر الوحدة دون ضريبة', vat: 'الضريبة TVA (%)', discount: 'التخفيض (%)', totalHt: 'المجموع دون ضريبة بعد التخفيض',
    totalTtc: 'المجموع بكل الرسوم', selectArticle: 'اختيار المادة', saving: 'جاري الحفظ...',
    manageCategories: 'أصناف المستهلكات', allCategories: 'جميع الأصناف', selectCategory: 'اختر الصنف',
    categoriesTitle: 'إدارة وتخصيص أصناف المواد المستهلكة', newCategory: 'إضافة صنف جديد', editCategory: 'تعديل صنف المستهلكات',
    categoryCode: 'رمز الصنف', categoryNameAr: 'تسمية الصنف بالعربية', categoryNameFr: 'تسمية الصنف بالفرنسية',
    categoryDescription: 'الوصف وتفاصيل المحتوى', articlesCount: 'المواد المرتبطة',
    automaticCode: 'يُنشأ آليًا حسب الصنف',
    confirmDeleteCategory: 'هل أنت متأكد من رغبتك في حذف هذا الصنف؟',
    assignReceipts: 'تحيين وصولات المخزون', assignReceiptTitle: 'ربط وصل مخزون بسند طلب',
    unassignedQuantity: 'الكمية دون سند', noUnassigned: 'لا توجد وصولات تحتاج إلى تحيين',
    receiptRegister: 'سجل وصولات المستهلكات',
  },
};

const emptyArticle = { id: null, code: '', designation: '', category: '', category_id: '', warehouse_id: 'wh-cons-02', unit_of_measure: 'وحدة', minimum_stock: 0, metadata: {}, notes: '' };
const emptyCategory = { id: null, code: '', name_ar: '', name_fr: '', description: '' };
const emptyReceipt = {
  consumable_id: '', purchase_order_number: '', supplier_name: '', invoice_number: '',
  receipt_date: new Date().toISOString().slice(0, 10), quantity: 1, unit_price: 0,
  vat_rate: 19, discount_rate: 0, notes: '',
};
const emptyAllocation = {
  receipt_id: '', purchase_order_number: '', quantity: 1, supplier_name: '', invoice_number: '',
  receipt_date: '', unit_price: 0, vat_rate: 0, discount_rate: 0, notes: '',
};

export default function ConsumablesPage() {
  const { canManageConsumables } = usePermissions();
  const router = useRouter();
  const { language } = useLanguage();
  const l = labels[language] || labels.fr;
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [codeSuggestions, setCodeSuggestions] = useState({});
  const [movements, setMovements] = useState([]);
  const [unassignedReceipts, setUnassignedReceipts] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [showReceiptRegister, setShowReceiptRegister] = useState(false);
  const [summary, setSummary] = useState({ articles: 0, stock_quantity: 0, low_stock: 0 });
  const [personnel, setPersonnel] = useState([]);
  const [positions, setPositions] = useState([]);
  const [jobPosts, setJobPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  
  // Modals
  const [showArticle, setShowArticle] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [showAllocation, setShowAllocation] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showCategoryFormModal, setShowCategoryFormModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  // Forms
  const [articleForm, setArticleForm] = useState(emptyArticle);
  const [categoryForm, setCategoryForm] = useState(emptyCategory);
  const [receiptForm, setReceiptForm] = useState(emptyReceipt);
  const [allocationForm, setAllocationForm] = useState(emptyAllocation);
  
  // Filters
  const [filters, setFilters] = useState({ search: '', categoryId: '', location: '', year: '', positionId: '', jobPostId: '', personnelId: '', documentNumber: '', articleId: '' });
  const [articleSort, setArticleSort] = useState({ by: 'code', direction: 'asc' });
  const [movementSort, setMovementSort] = useState({ by: 'occurred_at', direction: 'desc' });

  const toggleTableSort = (setter, column) => {
    setter((current) => current.by === column
      ? { ...current, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { by: column, direction: 'asc' });
  };

  const sortedItems = useMemo(() => sortRows(items, articleSort.by, articleSort.direction, {
    code: (item) => item.code,
    designation: (item) => item.designation,
    category: (item) => language === 'ar' ? (item.category_name_ar || item.category) : (item.category_name_fr || item.category),
    unit: (item) => item.unit_of_measure,
    location: (item) => item.location_name,
    stock: (item) => item.stock_quantity,
    minimum: (item) => item.minimum_stock,
    acquired: (item) => item.total_received,
    distributed: (item) => item.total_distributed,
  }, language === 'ar' ? 'ar' : 'fr'), [articleSort, items, language]);

  const sortedMovements = useMemo(() => sortRows(movements, movementSort.by, movementSort.direction, {
    occurred_at: (movement) => movement.occurred_at,
    article: (movement) => `${movement.code || ''} ${movement.designation || ''}`,
    movement: (movement) => movement.movement_type,
    location: (movement) => movement.location_name,
    quantity: (movement) => Math.abs(Number(movement.quantity)),
    reference: (movement) => movement.document_number || movement.reference_number,
    beneficiary: (movement) => movement.personnel_name_ar || movement.personnel_name,
  }, language === 'ar' ? 'ar' : 'fr'), [language, movementSort, movements]);

  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => value && params.set(key, value));
      const [stockRes, adminRes] = await Promise.all([
        fetch(`/api/consumables?${params.toString()}`),
        fetch('/api/administration'),
      ]);
      const stockData = await stockRes.json();
      const adminData = adminRes.ok ? await adminRes.json() : {};
      if (!stockRes.ok) throw new Error(stockData.error);
      setItems(stockData.items || []);
      setCategories(stockData.categories || []);
      setWarehouses(stockData.warehouses || []);
      setCodeSuggestions(stockData.codeSuggestions || {});
      setMovements(stockData.movements || []);
      setUnassignedReceipts(stockData.unassignedReceipts || []);
      setReceipts(stockData.receipts || []);
      setSummary(stockData.summary || { articles: 0, stock_quantity: 0, low_stock: 0 });
      setPersonnel(adminData.personnel || []);
      setPositions(adminData.positions || []);
      setJobPosts(adminData.jobPosts || []);
    } catch (error) {
      setFeedback({ type: 'error', message: error.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadData, 150);
    return () => clearTimeout(timer);
  }, [filters.search, filters.categoryId, filters.location, filters.year, filters.positionId, filters.jobPostId, filters.personnelId, filters.documentNumber, filters.articleId]);

  const receiptTotals = useMemo(() => {
    const gross = (Number(receiptForm.quantity) || 0) * (Number(receiptForm.unit_price) || 0);
    const ht = gross * (1 - (Number(receiptForm.discount_rate) || 0) / 100);
    return { ht, ttc: ht * (1 + (Number(receiptForm.vat_rate) || 0) / 100) };
  }, [receiptForm]);

  const toast = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback({ type: '', message: '' }), 4500);
  };

  // Article CRUD
  const openNewArticle = () => {
    const categoryId = categories[0]?.id || '';
    setArticleForm({
      ...emptyArticle,
      code: codeSuggestions[categoryId] || codeSuggestions.default || '',
      category_id: categoryId,
      category: categories[0]?.name_ar || '',
      warehouse_id: warehouses[1]?.id || warehouses[0]?.id || 'wh-cons-02',
    });
    setShowArticle(true);
  };

  const openEditArticle = (item) => {
    setArticleForm({
      id: item.id,
      expected_updated_at: item.updated_at,
      code: item.code,
      designation: item.designation,
      category_id: item.category_id || '',
      category: item.category || '',
      warehouse_id: item.warehouse_id || 'wh-cons-02',
      unit_of_measure: item.unit_of_measure || 'وحدة',
      minimum_stock: item.minimum_stock || 0,
      metadata: parseJsonObject(item.metadata_json),
      notes: item.notes || '',
    });
    setShowArticle(true);
  };

  const submitArticle = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      if (articleForm.id) {
        const res = await fetch('/api/consumables', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(articleForm),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        toast('success', data.message);
      } else {
        const res = await fetch('/api/consumables', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create_article', ...articleForm }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        toast('success', data.message);
      }
      setArticleForm(emptyArticle);
      setShowArticle(false);
      await loadData();
    } catch (error) {
      toast('error', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Category CRUD
  const openNewCategory = () => {
    setCategoryForm(emptyCategory);
    setShowCategoryFormModal(true);
  };

  const openEditCategory = (cat) => {
    setCategoryForm({
      id: cat.id,
      code: cat.code,
      name_ar: cat.name_ar,
      name_fr: cat.name_fr || '',
      description: cat.description || '',
    });
    setShowCategoryFormModal(true);
  };

  const submitCategory = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/consumables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_category', ...categoryForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast('success', data.message);
      setShowCategoryFormModal(false);
      await loadData();
    } catch (error) {
      toast('error', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const deleteCategory = async (cat) => {
    if (!confirm(l.confirmDeleteCategory)) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/consumables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_category', id: cat.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast('success', data.message);
      await loadData();
    } catch (error) {
      toast('error', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Receipts
  const submitReceipt = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/consumables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'receive_stock', ...receiptForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast('success', data.message);
      setReceiptForm(emptyReceipt);
      setShowReceipt(false);
      await loadData();
    } catch (error) {
      toast('error', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openAllocation = (source) => {
    const first = source?.id ? source : unassignedReceipts[0];
    setAllocationForm({ ...emptyAllocation, receipt_id: first?.id || '',
      quantity: first?.quantity || 1, receipt_date: first?.receipt_date || '' });
    setShowAllocation(true);
  };

  const submitAllocation = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/consumables', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'assign_existing_receipt', ...allocationForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast('success', data.message);
      setShowAllocation(false);
      await loadData();
    } catch (error) {
      toast('error', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openReceipt = (id = '') => {
    setReceiptForm({ ...emptyReceipt, consumable_id: id });
    setShowReceipt(true);
  };

  const exportReport = async () => {
    const rows = movements.map((movement) => ({
      [l.date]: formatDateTime(movement.occurred_at),
      [l.code]: movement.code,
      [l.designation]: movement.designation,
      [l.movement]: movement.movement_type === 'ADJUSTMENT' ? l.reconciliation
        : movement.movement_type === 'DISTRIBUTION' ? l.distribution : l.acquisition,
      [l.location]: getWarehouseDisplayName(movement.location_name || (movement.movement_type === 'DISTRIBUTION' ? 'موزع' : 'المخزن 2'), language),
      [l.quantity]: Math.abs(Number(movement.quantity)),
      [l.unit]: getUnitDisplayName(movement.unit_of_measure, language),
      [l.reference]: formatDocumentNumber(movement.document_number || movement.reference_number || ''),
      [l.beneficiary]: formatPersonName({ last_name: movement.personnel_name, full_name_ar: movement.personnel_name_ar }, language),
      [l.position]: language === 'ar' ? (movement.position_label_ar || movement.position_label_fr || '') : (movement.position_label_fr || movement.position_label_ar || ''),
    }));
    try {
      await downloadExcel(rows, language === 'ar' ? 'الاستهلاك' : 'Consommation',
        `LOGECI-Consommables-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      toast('error', language === 'ar' ? 'تعذر تصدير ملف Excel' : 'Impossible d’exporter le fichier Excel');
    }
  };

  const articleMetadataFields = metadataFieldsForCategory(
    categories.find((category) => category.id === articleForm.category_id),
    CONSUMABLE_METADATA_TEMPLATES,
  );

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 flex flex-col lg:flex-row gap-4 lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-cyan-700 text-white flex items-center justify-center shadow-md shadow-cyan-900/20">
            <PackageOpen className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-800">{l.title}</h1>
            <p className="text-sm text-slate-500">{l.subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageConsumables && <button
            onClick={() => setShowCategoryModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all"
          >
            <Tags className="h-4 w-4 text-emerald-400" />
            <span>{l.manageCategories}</span>
            <span className="px-1.5 py-0.5 rounded-full bg-slate-700 text-[10px] text-slate-200">
              {categories.length}
            </span>
          </button>}
          {canManageConsumables && <button
            onClick={openNewArticle}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all"
          >
            <Plus className="h-4 w-4" />
            <span>{l.newArticle}</span>
          </button>}
          {canManageConsumables && <button
            onClick={() => openReceipt()}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 hover:bg-cyan-800 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all"
          >
            <ShoppingCart className="h-4 w-4" />
            <span>{l.receipt}</span>
          </button>}
          {canManageConsumables && unassignedReceipts.length > 0 && <button
            onClick={() => openAllocation()}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-700 hover:bg-violet-800 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all"
          >
            <Edit className="h-4 w-4" />
            <span>{l.assignReceipts} ({unassignedReceipts.length})</span>
          </button>}
          {canManageConsumables && (
            <button
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all"
            >
              <Upload className="h-4 w-4" />
              <span>{language === 'ar' ? 'استيراد (Word / Excel)' : 'Importer (Word / Excel)'}</span>
            </button>
          )}
        </div>
      </div>

      {feedback.message && (
        <div className={`rounded-xl border p-4 flex items-center gap-3 text-sm font-bold ${
          feedback.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          {feedback.type === 'success' ? <CheckCircle className="h-5 w-5 flex-shrink-0" /> : <AlertCircle className="h-5 w-5 flex-shrink-0" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          [l.articles, summary.articles, PackageOpen, 'text-cyan-700 bg-cyan-50 border-cyan-100'],
          [l.totalStock, summary.stock_quantity, Boxes, 'text-emerald-700 bg-emerald-50 border-emerald-100'],
          [l.lowStock, summary.low_stock, AlertTriangle, 'text-amber-700 bg-amber-50 border-amber-100'],
        ].map(([label, value, Icon, colorClass]) => (
          <div key={label} className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center gap-4 shadow-sm">
            <div className={`h-12 w-12 rounded-xl flex items-center justify-center border ${colorClass}`}>
              <Icon className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-500">{label}</div>
              <div className="text-2xl font-black text-slate-800">{value}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Main Articles Table */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-black text-slate-800">{l.articles}</h2>
            <span className="text-xs text-slate-400 font-bold">({items.length})</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <select
              value={filters.categoryId}
              onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}
              className="border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-medium"
            >
              <option value="">{l.allCategories}</option>
              <CategorySelectGroup categories={categories} language={language} isConsumable={true} includeCode={true} />
            </select>
            <select
              value={filters.location}
              onChange={(e) => setFilters({ ...filters, location: e.target.value })}
              className="border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white font-medium"
            >
              <option value="">{l.allLocations}</option>
              <option value="موزع">{language === 'fr' ? 'Distribué' : 'موزع'}</option>
              <option value="المخزن الرئيسي">{language === 'fr' ? 'Magasin Principal' : 'المخزن الرئيسي'}</option>
              <option value="المخزن 2">{language === 'fr' ? 'Magasin 2' : 'المخزن 2'}</option>
            </select>
            <div className="relative w-full sm:w-72">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                placeholder={l.search}
                className="w-full ps-10 pe-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <SortableTableHeader column="code" label={l.code} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="designation" label={l.designation} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="category" label={l.category} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="unit" label={l.unit} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="location" label={l.location} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="stock" label={l.stock} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="minimum" label={l.minimum} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="acquired" label={l.acquired} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="distributed" label={l.distributed} sortBy={articleSort.by} sortDirection={articleSort.direction} onSort={(column) => toggleTableSort(setArticleSort, column)} className="px-4 py-3 text-start" />
                <th className="px-4 py-3 text-start">{l.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan="10" className="p-10 text-center text-slate-400">...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan="10" className="p-10 text-center text-slate-400">{l.noItems}</td></tr>
              ) : (
                sortedItems.map((item) => {
                  const isLow = Number(item.stock_quantity) <= Number(item.minimum_stock);
                  const metadata = parseJsonObject(item.metadata_json);
                  const metadataFields = metadataFieldsForCategory({
                    code: item.category_code,
                    metadata_schema: item.category_metadata_schema,
                  }, CONSUMABLE_METADATA_TEMPLATES);
                  const metadataSummary = metadataFields
                    .filter((field) => metadata[field.key] !== undefined && metadata[field.key] !== '')
                    .slice(0, 3)
                    .map((field) => `${language === 'ar' ? field.label_ar : field.label_fr}: ${metadata[field.key]}${field.unit ? ` ${field.unit}` : ''}`)
                    .join(' · ');
                  return (
                    <tr key={item.id} className={`hover:bg-slate-50/70 transition-colors ${isLow ? 'bg-amber-50/40' : ''}`}>
                      <td className="px-4 py-3 whitespace-nowrap font-mono font-bold text-cyan-800">{item.code}</td>
                      <td className="min-w-[16rem] px-4 py-3 font-bold text-slate-800">
                        {item.designation}
                        {metadataSummary && <span className="mt-1 block max-w-sm text-[10px] font-medium text-cyan-700">{metadataSummary}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                          {language === 'ar' ? (item.category_name_ar || item.category || '—') : (item.category_name_fr || item.category || '—')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{getUnitDisplayName(item.unit_of_measure, language)}</td>
                      <td className="px-4 py-3">
                        {item.location_name === 'موزع' ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                            {language === 'fr' ? 'Distribué' : 'موزع'}
                          </span>
                        ) : item.location_name === 'المخزن الرئيسي' ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            {language === 'fr' ? 'Magasin Principal' : 'المخزن الرئيسي'}
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                            {language === 'fr' ? (item.warehouse_name_fr || 'Magasin 2') : (item.warehouse_name_ar || item.warehouse_name || 'المخزن 2')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-black text-slate-900">
                        <span className={isLow ? 'text-amber-700 font-black' : ''}>{item.stock_quantity}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{item.minimum_stock}</td>
                      <td className="px-4 py-3 text-emerald-700 font-semibold">{item.total_received}</td>
                      <td className="px-4 py-3 text-cyan-700 font-semibold">{item.total_distributed}</td>
                      <td className="px-4 py-3">
                        {canManageConsumables && <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => openReceipt(item.id)}
                            className="rounded-lg bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 px-2.5 py-1 font-bold transition-colors"
                          >
                            {l.receive}
                          </button>
                          <button
                            onClick={() => openEditArticle(item)}
                            className="rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 p-1.5 transition-colors"
                            title={l.edit}
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </button>
                        </div>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <button type="button" onClick={() => setShowReceiptRegister((value) => !value)}
          className="w-full p-4 flex items-center justify-between text-start font-black text-slate-800">
          <span>{l.receiptRegister} ({receipts.length})</span>
          <span className="text-xs text-cyan-700">{showReceiptRegister ? '−' : '+'}</span>
        </button>
        {showReceiptRegister && <div className="max-h-96 overflow-auto border-t border-slate-200">
          <table className="w-full text-xs text-start">
            <thead className="sticky top-0 bg-slate-50 text-slate-700">
              <tr>
                <th className="px-4 py-2 text-start">{l.article}</th>
                <th className="px-4 py-2 text-start">{l.quantity}</th>
                <th className="px-4 py-2 text-start">{l.purchaseOrder}</th>
                <th className="px-4 py-2 text-start">{l.receiptDate}</th>
                <th className="px-4 py-2 text-start">{l.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {receipts.map((receipt) => <tr key={receipt.id}>
                <td className="px-4 py-2"><strong>{receipt.code}</strong> — {receipt.designation}</td>
                <td className="px-4 py-2 whitespace-nowrap">{receipt.quantity}</td>
                <td className="px-4 py-2 whitespace-nowrap">{receipt.purchase_order_number || '—'}</td>
                <td className="px-4 py-2 whitespace-nowrap">{formatDate(receipt.receipt_date)}</td>
                <td className="px-4 py-2">
                  {canManageConsumables && !receipt.purchase_order_number && Number(receipt.quantity) > 0
                    && <button type="button" onClick={() => openAllocation(receipt)}
                      className="rounded-lg bg-violet-50 px-2 py-1 font-bold text-violet-800 hover:bg-violet-100">
                      {l.edit}
                    </button>}
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
      </section>

      {/* Movements and Consumption Reports */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-slate-800">{l.reports}</h2>
            <button onClick={exportReport} className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800 transition-colors">
              <FileSpreadsheet className="h-4 w-4" />
              <span>{l.export}</span>
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
            <select value={filters.year} onChange={(e) => setFilters({ ...filters, year: e.target.value })} className="border border-slate-300 rounded-xl px-2 py-2 text-xs">
              <option value="">{l.allYears}</option>
              {[0, 1, 2, 3, 4, 5].map((offset) => {
                const year = new Date().getFullYear() - offset;
                return <option key={year} value={year}>{year}</option>;
              })}
            </select>
            <select value={filters.personnelId} onChange={(e) => setFilters({ ...filters, personnelId: e.target.value })} className="border border-slate-300 rounded-xl px-2 py-2 text-xs">
              <option value="">{l.allPeople}</option>
              {personnel.filter((p) => p.status === 'ACTIVE').map((p) => (
                <option key={p.id} value={p.id}>{language === 'ar' ? (p.full_name_ar || `${p.last_name} ${p.first_name}`) : `${p.last_name} ${p.first_name}`}</option>
              ))}
            </select>
            <select value={filters.articleId} onChange={(e) => setFilters({ ...filters, articleId: e.target.value })} className="border border-slate-300 rounded-xl px-2 py-2 text-xs">
              <option value="">{l.allArticles}</option>
              {items.map((item) => <option key={item.id} value={item.id}>{item.code} - {item.designation}</option>)}
            </select>
            <input
              value={filters.documentNumber}
              onChange={(e) => setFilters({ ...filters, documentNumber: e.target.value })}
              placeholder={l.c12}
              className="border border-slate-300 rounded-xl px-3 py-2 text-xs"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <SortableTableHeader column="occurred_at" label={l.date} sortBy={movementSort.by} sortDirection={movementSort.direction} onSort={(column) => toggleTableSort(setMovementSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="article" label={l.article} sortBy={movementSort.by} sortDirection={movementSort.direction} onSort={(column) => toggleTableSort(setMovementSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="movement" label={l.movement} sortBy={movementSort.by} sortDirection={movementSort.direction} onSort={(column) => toggleTableSort(setMovementSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="location" label={l.location} sortBy={movementSort.by} sortDirection={movementSort.direction} onSort={(column) => toggleTableSort(setMovementSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="quantity" label={l.quantity} sortBy={movementSort.by} sortDirection={movementSort.direction} onSort={(column) => toggleTableSort(setMovementSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="reference" label={l.reference} sortBy={movementSort.by} sortDirection={movementSort.direction} onSort={(column) => toggleTableSort(setMovementSort, column)} className="px-4 py-3 text-start" />
                <SortableTableHeader column="beneficiary" label={l.beneficiary} sortBy={movementSort.by} sortDirection={movementSort.direction} onSort={(column) => toggleTableSort(setMovementSort, column)} className="px-4 py-3 text-start" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.length === 0 ? (
                <tr><td colSpan="7" className="p-10 text-center text-slate-400">{l.noMovements}</td></tr>
              ) : (
                sortedMovements.map((movement) => (
                  <tr key={movement.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">{formatDateTime(movement.occurred_at)}</td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-bold text-cyan-800">{movement.code}</span>
                      <span className="block text-slate-600">{movement.designation}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 font-bold text-[11px] ${
                        movement.movement_type === 'ADJUSTMENT' ? 'bg-violet-100 text-violet-800'
                          : movement.movement_type === 'DISTRIBUTION' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {movement.movement_type === 'ADJUSTMENT' ? l.reconciliation
                          : movement.movement_type === 'DISTRIBUTION' ? l.distribution : l.acquisition}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {movement.location_name === 'موزع' || movement.movement_type === 'DISTRIBUTION' ? (
                        <span className="rounded-full px-2.5 py-0.5 font-bold text-[11px] bg-blue-100 text-blue-800 border border-blue-200">موزع</span>
                      ) : movement.location_name === 'المخزن الرئيسي' ? (
                        <span className="rounded-full px-2.5 py-0.5 font-bold text-[11px] bg-emerald-100 text-emerald-800 border border-emerald-200">المخزن الرئيسي</span>
                      ) : (
                        <span className="rounded-full px-2.5 py-0.5 font-bold text-[11px] bg-purple-100 text-purple-800 border border-purple-200">المخزن 2</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-black text-slate-900">
                      {formatQuantityWithUnit(Math.abs(Number(movement.quantity)), movement.unit_of_measure, language)}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {formatDocumentNumber(movement.document_number || movement.reference_number) || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-800">
                        {formatPersonName({ last_name: movement.personnel_name, full_name_ar: movement.personnel_name_ar }, language)}
                      </span>
                      <span className="block text-slate-400 text-[10px]">
                        {language === 'ar' ? (movement.job_post_label_ar || movement.position_label_ar || '') : (movement.job_post_label_fr || movement.position_label_fr || '')}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal: Create / Edit Article */}
      {showArticle && (
        <Modal title={articleForm.id ? l.editArticleTitle : l.createTitle} close={() => setShowArticle(false)}>
          <form onSubmit={submitArticle} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label={`${l.code} — ${l.automaticCode}`}>
                <input
                  readOnly
                  value={articleForm.code}
                  className="input cursor-not-allowed bg-slate-100 font-mono uppercase text-slate-600"
                  placeholder={l.automaticCode}
                />
              </Field>
              <Field label={l.designation}>
                <input
                  required
                  value={articleForm.designation}
                  onChange={(e) => setArticleForm({ ...articleForm, designation: e.target.value })}
                  className="input"
                  placeholder="EX: Cartouche Toner HP LaserJet 05A (CE505A)"
                />
              </Field>

              <Field label={l.category}>
                <div className="flex gap-2">
                  <select
                    value={articleForm.category_id || ''}
                    onChange={(e) => {
                      const selCat = categories.find((c) => c.id === e.target.value);
                      setArticleForm({
                        ...articleForm,
                        code: articleForm.id
                          ? articleForm.code
                          : (codeSuggestions[e.target.value] || codeSuggestions.default || ''),
                        category_id: e.target.value,
                        category: selCat ? selCat.name_ar : '',
                        metadata: {},
                      });
                    }}
                    className="input flex-1"
                  >
                    <option value="">— {l.selectCategory} —</option>
                    <CategorySelectGroup categories={categories} language={language} isConsumable={true} includeCode={true} />
                  </select>
                  <button
                    type="button"
                    onClick={openNewCategory}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border border-slate-300 flex-shrink-0 transition-colors"
                    title={l.newCategory}
                  >
                    + {l.newCategory}
                  </button>
                </div>
              </Field>

              <Field label={l.unit}>
                <input
                  value={articleForm.unit_of_measure}
                  onChange={(e) => setArticleForm({ ...articleForm, unit_of_measure: e.target.value })}
                  className="input"
                  placeholder="Unité, Rouleau, Rame, Paquet..."
                />
              </Field>

              <Field label={l.warehouse}>
                <select
                  value={articleForm.warehouse_id || 'wh-cons-02'}
                  onChange={(e) => setArticleForm({ ...articleForm, warehouse_id: e.target.value })}
                  className="input font-semibold"
                >
                  {warehouses.length > 0 ? (
                    warehouses.map(w => (
                      <option key={w.id} value={w.id}>{getWarehouseDisplayName(w, language)}</option>
                    ))
                  ) : (
                    <>
                      <option value="wh-main-01">{language === 'fr' ? 'Magasin Principal' : 'المخزن الرئيسي'}</option>
                      <option value="wh-cons-02">{language === 'fr' ? 'Magasin 2' : 'المخزن 2'}</option>
                    </>
                  )}
                </select>
              </Field>

              <Field label={l.minimum}>
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={articleForm.minimum_stock}
                  onChange={(e) => setArticleForm({ ...articleForm, minimum_stock: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                  className="input"
                />
              </Field>
            </div>

            <MetadataFields
              fields={articleMetadataFields}
              value={articleForm.metadata}
              onChange={(metadata) => setArticleForm({ ...articleForm, metadata })}
              language={language}
            />

            <Field label={l.notes}>
              <textarea
                value={articleForm.notes}
                onChange={(e) => setArticleForm({ ...articleForm, notes: e.target.value })}
                className="input min-h-20"
                placeholder="ملاحظات وتفاصيل تقنية أو طرازات الأجهزة المتوافقة..."
              />
            </Field>

            <Actions labels={l} submitting={submitting} cancel={() => setShowArticle(false)} />
          </form>
        </Modal>
      )}

      {/* Modal: Category Management (إدارة أصناف المواد المستهلكة) */}
      {showCategoryModal && (
        <Modal title={l.categoriesTitle} close={() => setShowCategoryModal(false)}>
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <p className="text-xs text-slate-500">
                {language === 'ar'
                  ? 'أصناف المستهلكات الافتراضية مع إمكانية التعديل والإضافة والحذف وربطها بالمواد'
                  : 'Catégories par défaut des consommables avec possibilité de modification, ajout et suppression'}
              </p>
              <button
                type="button"
                onClick={openNewCategory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>{l.newCategory}</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 text-start">{l.categoryCode}</th>
                    <th className="px-4 py-3 text-start">{l.categoryNameAr}</th>
                    <th className="px-4 py-3 text-start">{l.categoryNameFr}</th>
                    <th className="px-4 py-3 text-center">{l.articlesCount}</th>
                    <th className="px-4 py-3 text-start">{l.categoryDescription}</th>
                    <th className="px-4 py-3 text-center">{l.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-emerald-800">{c.code}</td>
                      <td className="px-4 py-3 font-bold text-slate-800">{c.name_ar}</td>
                      <td className="px-4 py-3 text-slate-600 font-medium">{c.name_fr || '—'}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-cyan-100 text-cyan-800">
                          {c.articles_count || 0}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500 max-w-xs truncate" title={c.description || ''}>
                        {c.description || '—'}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => router.push(`/documents?action=new_c12&scope=consumables&categoryId=${encodeURIComponent(c.id)}&categoryLabel=${encodeURIComponent(language === 'ar' ? c.name_ar : (c.name_fr || c.name_ar))}`)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1.5 text-[11px] font-black text-teal-800 ring-1 ring-inset ring-teal-200 transition-colors hover:bg-teal-100"
                            title={language === 'ar' ? 'إنشاء سند C12 لهذا الصنف' : 'Créer un C12 pour cette catégorie'}
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            C12
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCategory(c)}
                            className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
                            title={l.edit}
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCategory(c)}
                            disabled={Boolean(c.articles_count > 0)}
                            className={`p-1.5 rounded-lg transition-colors ${
                              c.articles_count > 0
                                ? 'bg-slate-100 text-slate-300 cursor-not-allowed'
                                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                            }`}
                            title={c.articles_count > 0 ? 'لا يمكن حذف صنف مرتبط بمواد' : 'حذف'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200"
              >
                {l.cancel}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Mini-Modal: Create / Edit Category Form */}
      {showCategoryFormModal && (
        <Modal
          title={categoryForm.id ? l.editCategory : l.newCategory}
          close={() => setShowCategoryFormModal(false)}
        >
          <form onSubmit={submitCategory} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label={l.categoryCode}>
                <input
                  required
                  value={categoryForm.code}
                  onChange={(e) => setCategoryForm({ ...categoryForm, code: e.target.value.toUpperCase() })}
                  className="input font-mono uppercase"
                  placeholder="EX: TONER, CABLES, STORAGE..."
                />
              </Field>
              <Field label={l.categoryNameAr}>
                <input
                  required
                  value={categoryForm.name_ar}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name_ar: e.target.value })}
                  className="input"
                  placeholder="أحبار وخراطيش، كوابل ومحولات..."
                />
              </Field>
              <Field label={l.categoryNameFr}>
                <input
                  value={categoryForm.name_fr}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name_fr: e.target.value })}
                  className="input"
                  placeholder="Toners & Cartouches, Câbles..."
                />
              </Field>
            </div>

            <Field label={l.categoryDescription}>
              <textarea
                value={categoryForm.description}
                onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                className="input min-h-20"
                placeholder="وصف تفصيلي للأصناف والقطع المندرجة تحته..."
              />
            </Field>

            <Actions labels={l} submitting={submitting} cancel={() => setShowCategoryFormModal(false)} />
          </form>
        </Modal>
      )}

      {/* Modal: Receive Stock */}
      {showAllocation && (
        <Modal title={l.assignReceiptTitle} close={() => setShowAllocation(false)}>
          <form onSubmit={submitAllocation} className="space-y-4">
            <p className="text-xs text-slate-600">
              {language === 'ar'
                ? 'قسّم كمية الوصل حسب سندات الطلب الفعلية. الربط هنا لا يضيف كمية جديدة إلى المخزون.'
                : 'Répartissez la réception entre les bons réels. Cette affectation ne modifie pas le stock.'}
            </p>
            <Field label={l.selectArticle}>
              <select required value={allocationForm.receipt_id}
                onChange={(e) => {
                  const selected = unassignedReceipts.find((receipt) => receipt.id === e.target.value);
                  setAllocationForm({ ...allocationForm, receipt_id: e.target.value,
                    quantity: selected?.quantity || 1, receipt_date: selected?.receipt_date || '' });
                }} className="input">
                <option value="">—</option>
                {unassignedReceipts.map((receipt) => (
                  <option key={receipt.id} value={receipt.id}>
                    {receipt.code} — {receipt.designation} ({l.unassignedQuantity}: {receipt.quantity})
                  </option>
                ))}
              </select>
            </Field>
            {(() => {
              const selected = unassignedReceipts.find((receipt) => receipt.id === allocationForm.receipt_id);
              return selected && <p className="rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-900">
                {l.unassignedQuantity}: <strong>{selected.quantity}</strong> · {selected.notes || '—'}
              </p>;
            })()}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={l.purchaseOrder}>
                <input required value={allocationForm.purchase_order_number}
                  onChange={(e) => setAllocationForm({ ...allocationForm, purchase_order_number: e.target.value })}
                  className="input" />
              </Field>
              <Field label={l.quantity}>
                <input required type="number" min="1" step="1"
                  max={unassignedReceipts.find((receipt) => receipt.id === allocationForm.receipt_id)?.quantity || 1}
                  value={allocationForm.quantity}
                  onChange={(e) => setAllocationForm({ ...allocationForm, quantity: e.target.value })}
                  className="input" />
              </Field>
              <Field label={l.receiptDate}>
                <input type="date" value={allocationForm.receipt_date}
                  onChange={(e) => setAllocationForm({ ...allocationForm, receipt_date: e.target.value })}
                  className="input" />
              </Field>
              <Field label={l.supplier}>
                <input value={allocationForm.supplier_name}
                  onChange={(e) => setAllocationForm({ ...allocationForm, supplier_name: e.target.value })}
                  className="input" />
              </Field>
              <Field label={l.invoice}>
                <input value={allocationForm.invoice_number}
                  onChange={(e) => setAllocationForm({ ...allocationForm, invoice_number: e.target.value })}
                  className="input" />
              </Field>
              <Field label={l.unitPrice}>
                <input type="number" min="0" step="0.01" value={allocationForm.unit_price}
                  onChange={(e) => setAllocationForm({ ...allocationForm, unit_price: e.target.value })}
                  className="input" />
              </Field>
              <Field label={l.vat}>
                <input type="number" min="0" max="100" step="0.01" value={allocationForm.vat_rate}
                  onChange={(e) => setAllocationForm({ ...allocationForm, vat_rate: e.target.value })}
                  className="input" />
              </Field>
              <Field label={l.discount}>
                <input type="number" min="0" max="100" step="0.01" value={allocationForm.discount_rate}
                  onChange={(e) => setAllocationForm({ ...allocationForm, discount_rate: e.target.value })}
                  className="input" />
              </Field>
            </div>
            <Actions labels={l} submitting={submitting} cancel={() => setShowAllocation(false)} />
          </form>
        </Modal>
      )}

      {showReceipt && (
        <Modal title={l.receiveTitle} close={() => setShowReceipt(false)}>
          <form onSubmit={submitReceipt} className="space-y-3">
            <Field label={l.selectArticle}>
              <select
                required
                value={receiptForm.consumable_id}
                onChange={(e) => setReceiptForm({ ...receiptForm, consumable_id: e.target.value })}
                className="input"
              >
                <option value="">—</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code} - {item.designation} ({item.location_name || 'المخزن 2'} · رصيد: {item.stock_quantity})
                  </option>
                ))}
              </select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label={l.purchaseOrder}>
                <input
                  required
                  value={receiptForm.purchase_order_number}
                  onChange={(e) => setReceiptForm({ ...receiptForm, purchase_order_number: e.target.value })}
                  className="input"
                />
              </Field>
              <Field label={l.receiptDate}>
                <input
                  required
                  type="date"
                  value={receiptForm.receipt_date}
                  onChange={(e) => setReceiptForm({ ...receiptForm, receipt_date: e.target.value })}
                  className="input"
                />
              </Field>
              <Field label={l.supplier}>
                <input
                  value={receiptForm.supplier_name}
                  onChange={(e) => setReceiptForm({ ...receiptForm, supplier_name: e.target.value })}
                  className="input"
                />
              </Field>
              <Field label={l.invoice}>
                <input
                  value={receiptForm.invoice_number}
                  onChange={(e) => setReceiptForm({ ...receiptForm, invoice_number: e.target.value })}
                  className="input"
                />
              </Field>
              <Field label={l.quantity}>
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  inputMode="numeric"
                  value={receiptForm.quantity}
                  onChange={(e) => setReceiptForm({ ...receiptForm, quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                  className="input"
                />
              </Field>
              <Field label={l.unitPrice}>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={receiptForm.unit_price}
                  onChange={(e) => setReceiptForm({ ...receiptForm, unit_price: e.target.value })}
                  className="input"
                />
              </Field>
              <Field label={l.vat}>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={receiptForm.vat_rate}
                  onChange={(e) => setReceiptForm({ ...receiptForm, vat_rate: e.target.value })}
                  className="input"
                />
              </Field>
              <Field label={l.discount}>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={receiptForm.discount_rate}
                  onChange={(e) => setReceiptForm({ ...receiptForm, discount_rate: e.target.value })}
                  className="input"
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-cyan-50 border border-cyan-200 p-3">
              <div>
                <span className="block text-[10px] text-cyan-700">{l.totalHt}</span>
                <strong>{receiptTotals.ht.toFixed(2)}</strong>
              </div>
              <div>
                <span className="block text-[10px] text-cyan-700">{l.totalTtc}</span>
                <strong>{receiptTotals.ttc.toFixed(2)}</strong>
              </div>
            </div>

            <Field label={l.notes}>
              <textarea
                value={receiptForm.notes}
                onChange={(e) => setReceiptForm({ ...receiptForm, notes: e.target.value })}
                className="input min-h-16"
              />
            </Field>

            <Actions labels={l} submitting={submitting} cancel={() => setShowReceipt(false)} />
          </form>
        </Modal>
      )}

      {showImportModal && (
        <ConsumablesImportModal
          categories={categories}
          warehouses={warehouses}
          onImportSuccess={(msg) => {
            toast('success', msg);
            loadData();
          }}
          onClose={() => setShowImportModal(false)}
        />
      )}

      <style jsx global>{`
        .input {
          width: 100%;
          border: 1px solid #cbd5e1;
          border-radius: 0.75rem;
          padding: 0.55rem 0.75rem;
          font-size: 0.75rem;
          outline: none;
        }
        .input:focus {
          border-color: #0e7490;
          box-shadow: 0 0 0 2px rgba(14, 116, 144, 0.12);
        }
      `}</style>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="block text-xs font-bold text-slate-700 mb-1">{label}</span>
      {children}
    </label>
  );
}

function Modal({ title, close, children }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 p-4 flex items-center justify-center backdrop-blur-xs">
      <div className="w-[85vw] max-w-[1100px] max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="sticky top-0 bg-white border-b border-slate-200 p-4 flex items-center justify-between z-10">
          <h2 className="font-black text-slate-800 text-base">{title}</h2>
          <button type="button" onClick={close} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-800 transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function Actions({ labels: l, submitting, cancel }) {
  return (
    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
      <button
        type="button"
        onClick={cancel}
        className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 transition-colors"
      >
        {l.cancel}
      </button>
      <button
        disabled={submitting}
        className="rounded-xl bg-cyan-700 px-5 py-2 text-xs font-bold text-white hover:bg-cyan-800 transition-colors disabled:opacity-50"
      >
        {submitting ? l.saving : l.save}
      </button>
    </div>
  );
}
