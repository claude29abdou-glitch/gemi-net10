'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  FileSpreadsheet, FileText, Upload, Download, CheckCircle, AlertCircle,
  PackagePlus, Monitor, ShoppingCart, Truck, Layers, RefreshCw, Eye, ArrowRight,
  FileCheck2, ShieldCheck, Database, HelpCircle, Check, X, ArrowUpRight
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { useConfirmImportDestination } from '@/components/ConfirmProvider';
import { readFileRows } from '@/lib/excel-client';
import {
  IMPORT_TEMPLATES, downloadTemplateExcel, downloadTemplateWord,
  mapRowFields, matchCategory, matchLocation, matchUnit
} from '@/lib/import-templates';
import { formatDate } from '@/lib/date-format';

export default function ImportPage() {
  const { language, direction } = useLanguage();
  const confirmDestination = useConfirmImportDestination();
  const isAr = language === 'ar';

  const [activeTemplateKey, setActiveTemplateKey] = useState('equipment_om');
  const [references, setReferences] = useState({
    units: [],
    categories: [],
    locations: [],
    warehouses: [],
    consumableCategories: [],
    consumables: [],
    stats: {},
  });
  const [loadingRefs, setLoadingRefs] = useState(true);

  // File & Parsing state
  const [file, setFile] = useState(null);
  const [parsedRows, setParsedRows] = useState([]);
  const [validationErrors, setValidationErrors] = useState([]);
  const [parsingError, setParsingError] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);

  // Batch mode: several files selected at once, each file = one import (one C11 / O.M)
  const [batchFiles, setBatchFiles] = useState([]); // [{ name, rows, errors, status, result, error }]
  const BATCH_TEMPLATES = ['equipment_om', 'c11', 'bon_de_sortie', 'consumables_stock'];
  const batchEnabled = BATCH_TEMPLATES.includes(activeTemplateKey);

  // Document options state
  const [docOptions, setDocOptions] = useState({
    document_date: new Date().toISOString().slice(0, 10),
    // Left blank on purpose: the file's own values are used, and blanks stay blank
    om_number: '',
    om_date: '',
    plan_year: '',
    exit_voucher_number: '',
    exit_voucher_date: '',
    supplier_unit_id: '',
    recipient_unit_id: '',
    location_id: '',
    warehouse_id: 'wh-cons-02',
    order_number: '',
    order_date: '',
    supplier_name: '',
    invoice_number: '',
    vat_rate: 19,
    discount_rate: 0,
    notes: '',
  });

  const activeTemplate = IMPORT_TEMPLATES[activeTemplateKey];

  // Load reference data
  const loadReferences = async () => {
    setLoadingRefs(true);
    try {
      const res = await fetch('/api/import');
      const data = await res.json();
      if (res.ok) {
        setReferences(data);
        if (data.units?.length) {
          setDocOptions((prev) => ({
            ...prev,
            supplier_unit_id: prev.supplier_unit_id || data.units[0]?.id || '',
            recipient_unit_id: prev.recipient_unit_id || data.units[1]?.id || data.units[0]?.id || '',
          }));
        }
        if (data.locations?.length) {
          setDocOptions((prev) => ({
            ...prev,
            location_id: prev.location_id || data.locations.find((loc) => loc.warehouse_id === 'wh-main-01')?.id || data.locations[0]?.id || '',
          }));
        }
        if (data.warehouses?.length) {
          setDocOptions((prev) => ({
            ...prev,
            warehouse_id: prev.warehouse_id || data.warehouses.find((warehouse) => warehouse.id === 'wh-cons-02')?.id || data.warehouses[0].id,
          }));
        }
      }
    } catch (err) {
      console.error('Failed to load references:', err);
    } finally {
      setLoadingRefs(false);
    }
  };

  useEffect(() => {
    loadReferences();
  }, []);

  // When changing template tab, reset file and parsed data
  const handleTemplateChange = (key) => {
    setActiveTemplateKey(key);
    setFile(null);
    setParsedRows([]);
    setValidationErrors([]);
    setParsingError('');
    setResult(null);
    setBatchFiles([]);
  };

  const ACTION_MAP = {
    equipment_om: 'import_equipment_om',
    acquisition_om: 'import_om',
    bon_de_sortie: 'import_bon_de_sortie',
    bon_de_commande: 'import_bon_de_commande',
    c11: 'import_c11',
    c12: 'import_c12',
    consumables_stock: 'import_consumables_stock',
  };

  const missingRequired = (canonical) => activeTemplate.fields
    .filter((f) => f.required && !canonical[f.key])
    .map((f) => (isAr ? f.ar : f.fr));

  // Parse several files; sorted by name so "01_…", "02_…" are imported in order
  const handleBatchUpload = async (selectedFiles) => {
    setFile(null);
    setParsedRows([]);
    setValidationErrors([]);
    setParsingError('');
    setResult(null);
    const sorted = [...selectedFiles].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const parsed = [];
    for (const f of sorted) {
      try {
        const rows = (await readFileRows(f)).map(mapRowFields);
        const errors = rows
          .map((r, i) => ({ i, miss: missingRequired(r) }))
          .filter((x) => x.miss.length)
          .map((x) => `${isAr ? 'السطر' : 'Ligne'} ${x.i + 1} : ${x.miss.join(', ')}`);
        parsed.push({ name: f.name, rows, errors, status: rows.length ? 'ready' : 'empty' });
      } catch (err) {
        parsed.push({ name: f.name, rows: [], errors: [], status: 'error', error: err.message || 'Lecture impossible' });
      }
    }
    const readable = parsed.filter((entry) => entry.status === 'ready');
    const consumableFiles = readable.filter((entry) => entry.rows.some((row) => row.consumable_code && row.quantity !== undefined));
    if (activeTemplateKey === 'equipment_om' && consumableFiles.length > 0) {
      if (consumableFiles.length !== readable.length) {
        setParsingError(isAr ? 'اختر ملفات العتاد والمستهلكات في عمليتين منفصلتين.' : 'Importez les fichiers d’équipement et de consommables séparément.');
        return;
      }
      setActiveTemplateKey('consumables_stock');
      parsed.forEach((entry) => {
        if (entry.status !== 'ready') return;
        entry.errors = entry.rows.flatMap((row, index) =>
          IMPORT_TEMPLATES.consumables_stock.fields
            .filter((field) => field.required && !row[field.key])
            .map((field) => `${isAr ? 'السطر' : 'Ligne'} ${index + 1} : ${isAr ? field.ar : field.fr}`));
      });
    }
    setBatchFiles(parsed);
  };

  // Import files one after the other. Only the file's own rows are sent, so each file keeps
  // its own O.M number/date, units and location (screen options are not applied in batch mode).
  const handleExecuteBatch = async () => {
    setImporting(true);
    const action = ACTION_MAP[activeTemplateKey];
    const confirmedDestinations = new Set();
    for (let i = 0; i < batchFiles.length; i++) {
      const bf = batchFiles[i];
      if (bf.status !== 'ready') continue;
      setBatchFiles((prev) => prev.map((x, j) => (j === i ? { ...x, status: 'importing' } : x)));
      try {
        const payload = { action, items: bf.rows,
          ...(activeTemplateKey === 'consumables_stock' ? {
            warehouse_id: docOptions.warehouse_id,
            confirmed_destination_key: `consumables:${docOptions.warehouse_id}`,
          } : {}),
        };
        let res = await fetch('/api/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        let data = await res.json();
        if (res.status === 409 && data.requires_destination_confirmation) {
          const confirmed = confirmedDestinations.has(data.destination_key) || await confirmDestination(data, 'lines');
          if (!confirmed) { setBatchFiles((prev) => prev.map((x, j) => (j === i ? { ...x, status: 'ready' } : x))); break; }
          confirmedDestinations.add(data.destination_key);
          res = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, confirmed_destination_key: data.destination_key }) });
          data = await res.json();
        }
        if (!res.ok) throw new Error(data.error || 'Erreur lors de l\'importation');
        setBatchFiles((prev) => prev.map((x, j) => (j === i ? { ...x, status: 'done', result: data } : x)));
      } catch (err) {
        setBatchFiles((prev) => prev.map((x, j) => (j === i ? { ...x, status: 'failed', error: err.message } : x)));
      }
    }
    setImporting(false);
    window.dispatchEvent(new Event('gemi:equipment-updated'));
    window.dispatchEvent(new Event('gemi:document-created'));
    loadReferences();
  };

  // Download template
  const handleDownloadExcel = async () => {
    try {
      await downloadTemplateExcel(activeTemplateKey, language);
    } catch (err) {
      setParsingError(err.message || 'Erreur lors du téléchargement du modèle Excel');
    }
  };

  const handleDownloadWord = async () => {
    try {
      await downloadTemplateWord(activeTemplateKey, language);
    } catch (err) {
      setParsingError(err.message || 'Erreur lors du téléchargement du modèle Word');
    }
  };

  // Handle file upload & parsing
  const handleFileUpload = async (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = ''; // allow re-selecting the same files
    if (list.length > 1 && batchEnabled) {
      await handleBatchUpload(list);
      return;
    }
    setBatchFiles([]);
    const selected = list[0];
    if (!selected) return;
    setFile(selected);
    setParsingError('');
    setResult(null);
    setParsedRows([]);
    setValidationErrors([]);

    try {
      const rawRows = await readFileRows(selected);
      if (!rawRows || rawRows.length === 0) {
        setParsingError(
          isAr
            ? 'الملف المحدد فارغ أو لا يحتوي على صفوف بيانات'
            : 'Le fichier sélectionné est vide ou ne contient aucune ligne de données'
        );
        return;
      }

      const firstMapped = mapRowFields(rawRows[0]);
      const purchaseOrderFile = firstMapped.order_number && firstMapped.designation && firstMapped.quantity !== undefined;
      const consumablesFile = !purchaseOrderFile && activeTemplateKey === 'equipment_om'
        && rawRows.some((raw) => {
          const row = mapRowFields(raw);
          return row.consumable_code && row.quantity !== undefined;
        });
      const detectedTemplateKey = purchaseOrderFile ? 'bon_de_commande'
        : consumablesFile ? 'consumables_stock' : activeTemplateKey;
      const importTemplate = IMPORT_TEMPLATES[detectedTemplateKey];
      if (detectedTemplateKey !== activeTemplateKey) setActiveTemplateKey(detectedTemplateKey);
      const errors = [];
      const mapped = rawRows.map((raw, idx) => {
        const canonical = mapRowFields(raw);
        const rowNum = idx + 1;

        // Auto-detect header values if present in rows
        if (canonical.om_number && !docOptions.om_number) {
          setDocOptions((prev) => ({ ...prev, om_number: canonical.om_number }));
        }
        if (canonical.exit_voucher_number && !docOptions.exit_voucher_number) {
          setDocOptions((prev) => ({ ...prev, exit_voucher_number: canonical.exit_voucher_number }));
        }
        if (canonical.order_number && !docOptions.order_number) {
          setDocOptions((prev) => ({ ...prev, order_number: canonical.order_number }));
        }

        // Validate required fields based on template
        const missingReq = importTemplate.fields
          .filter((f) => f.required && !canonical[f.key])
          .map((f) => (isAr ? f.ar : f.fr));

        if (missingReq.length > 0) {
          errors.push(
            isAr
              ? `السطر ${rowNum}: حقول إجبارية ناقصة (${missingReq.join(', ')})`
              : `Ligne ${rowNum} : champs obligatoires manquants (${missingReq.join(', ')})`
          );
        }

        return canonical;
      });

      // Take the header values from the file itself (first row) so the screen options
      // don't replace them with today's date / the first unit of the list
      const first = mapped[0] || {};
      const supplier = matchUnit(first.supplier_unit, references.units);
      const recipient = matchUnit(first.recipient_unit, references.units);
      const location = matchLocation(first.location_code, references.locations);
      setDocOptions((prev) => ({
        ...prev,
        om_number: first.om_number ? String(first.om_number) : '',
        om_date: first.om_date ? String(first.om_date) : '',
        plan_year: first.plan_year ? String(first.plan_year) : '',
        exit_voucher_number: first.exit_voucher_number ? String(first.exit_voucher_number) : '',
        exit_voucher_date: first.exit_voucher_date ? String(first.exit_voucher_date) : '',
        order_number: first.order_number ? String(first.order_number) : prev.order_number,
        order_date: first.order_date ? String(first.order_date) : '',
        supplier_name: first.supplier_name || detectedTemplateKey === 'bon_de_commande' && first.supplier_unit
          ? String(first.supplier_name || first.supplier_unit) : prev.supplier_name,
        invoice_number: first.invoice_number ? String(first.invoice_number) : '',
        vat_rate: first.vat_rate !== undefined && first.vat_rate !== '' ? first.vat_rate : prev.vat_rate,
        discount_rate: first.discount_rate !== undefined && first.discount_rate !== '' ? first.discount_rate : prev.discount_rate,
        supplier_unit_id: supplier?.id || prev.supplier_unit_id,
        recipient_unit_id: recipient?.id || prev.recipient_unit_id,
        location_id: location?.id || prev.location_id,
      }));

      setValidationErrors(errors);
      setParsedRows(mapped);
    } catch (err) {
      setParsingError(
        err.message ||
          (isAr
            ? 'حدث خطأ أثناء قراءة ملف Word أو Excel. تأكد من سلامة التنسيق.'
            : 'Erreur lors de la lecture du fichier Word ou Excel. Vérifiez le format.')
      );
      setParsedRows([]);
    }
  };

  // Submit parsed data to /api/import
  const handleExecuteImport = async () => {
    if (!parsedRows.length) return;
    setImporting(true);
    setParsingError('');
    setResult(null);

    try {
      const actionMap = {
        equipment_om: 'import_equipment_om',
        acquisition_om: 'import_om',
        bon_de_sortie: 'import_bon_de_sortie',
        bon_de_commande: 'import_bon_de_commande',
        c11: 'import_c11',
        c12: 'import_c12',
        consumables_stock: 'import_consumables_stock',
      };

      const payload = {
        action: actionMap[activeTemplateKey],
        items: parsedRows,
        ...docOptions,
        ...(['consumables_stock', 'bon_de_commande'].includes(activeTemplateKey) ? {
          confirmed_destination_key: `consumables:${docOptions.warehouse_id}`,
        } : {}),
      };

      let res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let data = await res.json();
      if (res.status === 409 && data.requires_destination_confirmation) {
        if (!(await confirmDestination(data, 'lines'))) return;
        res = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, confirmed_destination_key: data.destination_key }) });
        data = await res.json();
      }
      if (!res.ok) throw new Error(data.error || 'Erreur lors de l\'importation');

      setResult(data);
      // Trigger global event so badges/navbars update
      window.dispatchEvent(new Event('gemi:equipment-updated'));
      window.dispatchEvent(new Event('gemi:document-created'));
      loadReferences();
    } catch (err) {
      setParsingError(err.message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 pb-12" dir={direction}>
      {/* Page Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-md shrink-0">
            <Database className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-black text-slate-800">
                {isAr ? 'مركز الاستيراد ونماذج الوثائق الرسمية' : 'Centre d\'Importation & Modèles de Documents'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-teal-100 text-teal-800 border border-teal-200">
                Word & Excel
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAr
                ? 'استيراد جماعي للبيانات (العتاد + أمر التحرك، C11، وثيقة الخروج، سند الطلب، C12، المستهلكات) مع توفير النماذج الرسمية للتحميل.'
                : 'Importation de données (Équipement + O.M, C11, Bon de sortie, Bon de commande, C12, Consommables) avec modèles téléchargeables.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/settings"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold rounded-xl transition shadow-sm"
          >
            <Database className="h-3.5 w-3.5 text-emerald-700" />
            <span>{isAr ? 'قاعدة SQL Server' : 'Base SQL Server'}</span>
          </Link>
          <button
            type="button"
            onClick={loadReferences}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingRefs ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'تحديث' : 'Actualiser'}</span>
          </button>
        </div>
      </div>

      {/* Template Selector Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
        {Object.entries(IMPORT_TEMPLATES).map(([key, tmpl]) => {
          const isSelected = activeTemplateKey === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleTemplateChange(key)}
              className={`p-3 rounded-2xl border text-center transition-all flex flex-col items-center justify-center gap-1.5 ${
                isSelected
                  ? 'border-teal-600 bg-teal-50/80 text-teal-900 shadow-sm ring-2 ring-teal-600/20'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300'
              }`}
            >
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                  isSelected ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tmpl.badge}
              </span>
              <span className="text-xs font-black line-clamp-1">
                {isAr ? tmpl.title_ar.split('(')[0] : tmpl.title_fr.split('(')[0]}
              </span>
            </button>
          );
        })}
      </div>

      {['consumables_stock', 'bon_de_commande'].includes(activeTemplateKey) && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4">
          <label className="block text-xs font-black text-slate-800 mb-2">
            {isAr ? 'اختر المخزن المستلم قبل تأكيد الاستيراد' : 'Choisissez le magasin avant de confirmer l’importation'}
          </label>
          <select
            value={docOptions.warehouse_id}
            onChange={(e) => setDocOptions({ ...docOptions, warehouse_id: e.target.value })}
            className="w-full sm:w-80 text-xs font-bold p-2 border border-teal-300 rounded-xl bg-white"
          >
            {references.warehouses.map((warehouse) => (
              <option key={warehouse.id} value={warehouse.id}>
                {isAr ? (warehouse.name_ar || warehouse.name) : (warehouse.name_fr || warehouse.name)}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* SQL Server Database Deployment Banner */}
      <div className="rounded-2xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-teal-50 to-white p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-800">
                {isAr ? 'نشر قاعدة البيانات على خادم Microsoft SQL Server' : 'Déploiement Base de Données Microsoft SQL Server'}
              </h3>
              <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                T-SQL · 36 Tables · Scripts
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {isAr
                ? 'تحميل قاعدة البيانات الكاملة مع بياناتك الحالية أو مخطط فارغ، مع سكربت PowerShell تلقائي لنشرها على الخادم المركزي.'
                : 'Téléchargez la base de données prête à être déployée sur votre serveur (schéma natif, triggers de synchro, et données actuelles).'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/api/sqlserver/download?type=bundle"
            download="GEMI_SQLServer_Deployment_Pack.zip"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-sm transition"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isAr ? 'تحميل حزمة النشر (.zip)' : 'Pack Déploiement (.zip)'}</span>
          </a>
          <Link
            href="/settings"
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold shadow-sm transition"
          >
            <span>{isAr ? 'إدارة الربط والمزامنة' : 'Configurer la liaison'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Selected Template Card & Download Actions */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md text-xs font-mono font-black bg-teal-100 text-teal-800">
                {activeTemplate.badge}
              </span>
              <h2 className="text-lg font-black text-slate-800">
                {isAr ? activeTemplate.title_ar : activeTemplate.title_fr}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              {isAr ? activeTemplate.description_ar : activeTemplate.description_fr}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadExcel}
              className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm transition hover:shadow"
              title={isAr ? 'تحميل نموذج Excel الجاهز' : 'Télécharger le modèle Excel (.xlsx)'}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>{isAr ? 'تحميل نموذج Excel (.xlsx)' : 'Modèle Excel (.xlsx)'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadWord}
              className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-sm transition hover:shadow"
              title={isAr ? 'تحميل نموذج Word الجاهز' : 'Télécharger le modèle Word (.docx)'}
            >
              <FileText className="h-4 w-4" />
              <span>{isAr ? 'تحميل نموذج Word (.docx)' : 'Modèle Word (.docx)'}</span>
            </button>
          </div>
        </div>

        {/* Columns explanation table */}
        <div>
          <span className="text-xs font-black text-slate-700 block mb-2">
            {isAr ? 'الأعمدة المتوقعة في النموذج الرسمي:' : 'Colonnes attendues dans le modèle officiel :'}
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
            {activeTemplate.fields.map((f) => (
              <div
                key={f.key}
                className={`p-2.5 rounded-xl border text-xs ${
                  f.required
                    ? 'border-amber-200 bg-amber-50/50'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-black text-slate-800">{isAr ? f.ar : f.fr}</span>
                  {f.required && (
                    <span className="text-[10px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded">
                      {isAr ? 'إجباري' : 'Requis'}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-400 font-mono mt-1 truncate" title={isAr ? f.exampleAr : f.exampleFr}>
                  {isAr ? f.exampleAr : f.exampleFr}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Upload Zone */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
          <Upload className="h-4 w-4 text-teal-600" />
          <span>{isAr ? 'تحميل الملف واستيراد البيانات' : 'Sélection du fichier à importer'}</span>
        </h3>

        <div className="border-2 border-dashed border-slate-300 rounded-2xl p-8 text-center hover:border-teal-500 transition-colors bg-slate-50/70">
          <div className="flex justify-center gap-2 text-slate-400 mb-2">
            <FileSpreadsheet className="h-8 w-8 text-emerald-600" />
            <FileText className="h-8 w-8 text-blue-600" />
          </div>
          <p className="text-xs font-bold text-slate-700">
            {isAr
              ? 'اختر ملف Word (.docx) أو Excel (.xlsx, .xls, .csv) المُعبأ بالبيانات'
              : 'Glissez ou sélectionnez un fichier Word (.docx) ou Excel (.xlsx, .xls, .csv)'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {isAr ? 'تتم قراءة الجداول آلياً مع التوفيق بين مسميات الأعمدة بالعربية والفرنسية' : 'Lecture automatique avec correspondance multilingue des colonnes'}
          </p>
          {batchEnabled && (
            <p className="text-[11px] font-bold text-teal-700 mt-1">
              {isAr
                ? 'يمكن اختيار عدة ملفات دفعة واحدة: كل ملف ينشئ سند C11 خاص به.'
                : 'Vous pouvez sélectionner plusieurs fichiers à la fois : chaque fichier crée son propre C11.'}
            </p>
          )}

          <input
            type="file"
            multiple={batchEnabled}
            accept=".xlsx, .xls, .csv, .docx, .doc"
            onChange={handleFileUpload}
            id="import-center-file"
            className="hidden"
          />
          <label
            htmlFor="import-center-file"
            className="mt-3 inline-flex items-center gap-2 px-5 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-black rounded-xl cursor-pointer transition shadow-xs"
          >
            <Upload className="h-4 w-4" />
            <span>
              {batchFiles.length
                ? (isAr ? `${batchFiles.length} ملفات محددة` : `${batchFiles.length} fichiers sélectionnés`)
                : file ? file.name : (isAr ? 'اختيار ملف من الجهاز...' : 'Parcourir les fichiers...')}
            </span>
          </label>
        </div>

        {/* Parsing Error Alert */}
        {parsingError && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{parsingError}</span>
          </div>
        )}

        {/* Validation Errors Warning */}
        {validationErrors.length > 0 && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold space-y-1">
            <div className="flex items-center gap-2 text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{isAr ? 'تنبيهات في بعض الأسطر:' : 'Avertissements sur certaines lignes :'}</span>
            </div>
            <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-800 font-mono">
              {validationErrors.slice(0, 5).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
              {validationErrors.length > 5 && (
                <li>{isAr ? `... و ${validationErrors.length - 5} ملاحظات أخرى` : `... et ${validationErrors.length - 5} autres remarques`}</li>
              )}
            </ul>
          </div>
        )}

        {/* Batch import: list of files with per-file status */}
        {batchFiles.length > 0 && (() => {
          const ready = batchFiles.filter((f) => f.status === 'ready');
          const done = batchFiles.filter((f) => f.status === 'done');
          const failed = batchFiles.filter((f) => f.status === 'failed' || f.status === 'error');
          const totalRows = ready.reduce((n, f) => n + f.rows.length, 0);
          const imported = done.reduce((n, f) => n + (f.result?.importedCount ?? f.result?.imported ?? 0), 0);
          const badge = {
            ready: ['bg-slate-100 text-slate-700', isAr ? 'جاهز' : 'Prêt'],
            importing: ['bg-amber-100 text-amber-800', isAr ? 'جاري...' : 'En cours…'],
            done: ['bg-emerald-100 text-emerald-800', isAr ? 'تم' : 'Importé'],
            failed: ['bg-rose-100 text-rose-800', isAr ? 'فشل' : 'Échec'],
            error: ['bg-rose-100 text-rose-800', isAr ? 'خطأ قراءة' : 'Illisible'],
            empty: ['bg-slate-100 text-slate-500', isAr ? 'فارغ' : 'Vide'],
          };
          return (
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-50 border-b border-slate-200">
                <div className="text-xs font-black text-slate-800">
                  {isAr
                    ? `${batchFiles.length} ملفات — ${totalRows} سطر جاهز للاستيراد`
                    : `${batchFiles.length} fichiers — ${totalRows} ligne(s) prêtes`}
                  {(done.length > 0 || failed.length > 0) && (
                    <span className="ms-2 text-emerald-700">
                      {isAr
                        ? `· ${done.length} ملف مستورد (${imported} ${activeTemplateKey === 'consumables_stock' ? 'مادة جديدة' : 'جهاز'})`
                        : `· ${done.length} fichier(s) importé(s) (${imported} ${activeTemplateKey === 'consumables_stock' ? 'consommables créés' : 'équipements'})`}
                    </span>
                  )}
                  {failed.length > 0 && (
                    <span className="ms-2 text-rose-700">· {failed.length} {isAr ? 'فشل' : 'en échec'}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleExecuteBatch}
                  disabled={importing || ready.length === 0}
                  className="px-5 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md transition flex items-center gap-2"
                >
                  {importing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span>
                    {importing
                      ? (isAr ? 'جاري الاستيراد...' : 'Importation en cours…')
                      : (isAr ? `استيراد ${ready.length} ملفات دفعة واحدة` : `Importer les ${ready.length} fichiers en une fois`)}
                  </span>
                </button>
              </div>
              <p className="px-4 pt-3 text-[11px] text-slate-500">
                {isAr
                  ? 'في الاستيراد الجماعي تُستعمل قيم كل ملف (أمر التحرك، التاريخ، الجهات، الموقع) ولا تُطبق الخيارات المعروضة في الشاشة.'
                  : 'En import groupé, les valeurs de chaque fichier (O.M, date, unités, emplacement) sont utilisées ; les options de l’écran ne s’appliquent pas.'}
              </p>
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-white sticky top-0 border-b border-slate-200 text-slate-600 font-bold">
                    <tr>
                      <th className="p-2.5 text-start">{isAr ? 'الملف' : 'Fichier'}</th>
                      <th className="p-2.5 text-start">{isAr ? 'أمر التحرك' : 'O.M'}</th>
                      <th className="p-2.5 text-center">{isAr ? 'الأسطر' : 'Lignes'}</th>
                      <th className="p-2.5 text-center">{isAr ? 'الحالة' : 'Statut'}</th>
                      <th className="p-2.5 text-start">{isAr ? 'النتيجة' : 'Résultat'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchFiles.map((f) => {
                      const [cls, label] = badge[f.status] || badge.ready;
                      const skipped = f.result?.errors || [];
                      return (
                        <tr key={f.name} className="align-top">
                          <td className="p-2.5 font-mono text-[11px] text-slate-700 break-all">{f.name}</td>
                          <td className="p-2.5 font-mono text-[11px]">
                            {[f.rows[0]?.om_number, formatDate(f.rows[0]?.om_date)].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td className="p-2.5 text-center font-bold">{f.rows.length}</td>
                          <td className="p-2.5 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${cls}`}>{label}</span>
                          </td>
                          <td className="p-2.5 text-[11px]">
                            {f.result?.documentId && (
                              <Link href={`/documents?id=${f.result.documentId}`} className="font-bold text-emerald-700 hover:underline">
                                C11 {f.result.documentNumber} — {f.result.importedCount} {isAr ? 'جهاز' : 'équipement(s)'}
                              </Link>
                            )}
                            {f.result && activeTemplateKey === 'consumables_stock' && (
                              <span className="font-bold text-emerald-700">
                                {isAr ? `${f.result.imported} مادة جديدة، ${f.result.updated} رصيد محدث` : `${f.result.imported} créés, ${f.result.updated} stocks mis à jour`}
                              </span>
                            )}
                            {f.error && <span className="text-rose-700 font-bold">{f.error}</span>}
                            {[...f.errors, ...skipped].slice(0, 3).map((err, k) => (
                              <div key={k} className="text-amber-700">{err}</div>
                            ))}
                            {f.errors.length + skipped.length > 3 && (
                              <div className="text-amber-700">… +{f.errors.length + skipped.length - 3}</div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Global Context / Options (Only shown when file parsed or for specific templates) */}
      {parsedRows.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-600" />
            <span>{isAr ? 'خيارات وتأكيدات العملية' : 'Options et paramètres d\'affectation'}</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {['equipment_om', 'acquisition_om', 'c11'].includes(activeTemplateKey) && (
              <>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {isAr ? 'رقم أمر التحرك (O.M)' : 'N° Ordre de Mouvement (O.M)'}
                  </label>
                  <input
                    type="text"
                    value={docOptions.om_number}
                    onChange={(e) => setDocOptions({ ...docOptions, om_number: e.target.value })}
                    placeholder="OM-2026-042"
                    className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {isAr ? 'سنة المخطط' : 'Année du Plan'}
                  </label>
                  <input
                    type="text"
                    value={docOptions.plan_year}
                    onChange={(e) => setDocOptions({ ...docOptions, plan_year: e.target.value })}
                    className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </>
            )}

            {['equipment_om', 'bon_de_sortie', 'c11'].includes(activeTemplateKey) && (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'رقم وثيقة الخروج' : 'N° Bon de Sortie'}
                </label>
                <input
                  type="text"
                  value={docOptions.exit_voucher_number}
                  onChange={(e) => setDocOptions({ ...docOptions, exit_voucher_number: e.target.value })}
                  placeholder="BS-8891"
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl"
                />
              </div>
            )}

            {['bon_de_commande'].includes(activeTemplateKey) && (
              <>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {isAr ? 'رقم سند الطلب' : 'N° Bon de Commande'}
                  </label>
                  <input
                    type="text"
                    value={docOptions.order_number}
                    onChange={(e) => setDocOptions({ ...docOptions, order_number: e.target.value })}
                    placeholder="BC-2026-012"
                    className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {isAr ? 'اسم المورد' : 'Fournisseur'}
                  </label>
                  <input
                    type="text"
                    value={docOptions.supplier_name}
                    onChange={(e) => setDocOptions({ ...docOptions, supplier_name: e.target.value })}
                    placeholder="SARL Info Pro"
                    className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {isAr ? 'نسبة الرسم TVA (%)' : 'Taux TVA (%)'}
                  </label>
                  <input
                    type="number"
                    value={docOptions.vat_rate}
                    onChange={(e) => setDocOptions({ ...docOptions, vat_rate: e.target.value })}
                    className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </>
            )}

            {['equipment_om', 'acquisition_om', 'c11', 'c12'].includes(activeTemplateKey) && (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'المصلحة الحائزة / المستلمة' : 'Service Bénéficiaire'}
                </label>
                <select
                  value={docOptions.recipient_unit_id}
                  onChange={(e) => setDocOptions({ ...docOptions, recipient_unit_id: e.target.value })}
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl bg-white"
                >
                  {references.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {isAr ? (u.name_ar || u.name) : (u.name_fr || u.name)} ({u.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {['equipment_om', 'bon_de_sortie', 'c11'].includes(activeTemplateKey) && (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'موقع التخزين' : 'Emplacement Magasin'}
                </label>
                <select
                  value={docOptions.location_id}
                  onChange={(e) => setDocOptions({ ...docOptions, location_id: e.target.value })}
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-xl bg-white"
                >
                  {references.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {isAr ? (l.name_ar || l.name) : (l.name_fr || l.name)} ({l.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Parsed Rows Preview Table */}
      {parsedRows.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-emerald-600" />
              <h3 className="text-sm font-black text-slate-800">
                {isAr
                  ? `البيانات المقروءة بنجاح (${parsedRows.length} سطر)`
                  : `Données prêtes pour l'importation (${parsedRows.length} ligne(s))`}
              </h3>
            </div>

            <button
              type="button"
              onClick={handleExecuteImport}
              disabled={importing || parsedRows.length === 0}
              className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md transition flex items-center gap-2"
            >
              {importing ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>{isAr ? 'جاري الاستيراد والتسجيل...' : 'Importation en cours...'}</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>
                    {isAr
                      ? `تأكيد استيراد ${parsedRows.length} سطر إلى المنظومة`
                      : `Confirmer l'importation (${parsedRows.length} lignes)`}
                  </span>
                </>
              )}
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs text-slate-600 border-collapse">
              <thead className="bg-slate-100 sticky top-0 border-b border-slate-200 font-bold text-slate-700">
                <tr>
                  <th className="p-2.5 border-r border-slate-200">#</th>
                  {activeTemplate.fields.slice(0, 7).map((f) => (
                    <th key={f.key} className="p-2.5 border-r border-slate-200">
                      {isAr ? f.ar : f.fr}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {parsedRows.map((row, idx) => (
                  <tr key={idx} className="border-b border-slate-100 hover:bg-slate-50 font-medium">
                    <td className="p-2.5 border-r border-slate-200 font-mono text-[10px] text-slate-400">
                      {idx + 1}
                    </td>
                    {activeTemplate.fields.slice(0, 7).map((f) => {
                      const val = row[f.key];
                      return (
                        <td key={f.key} className="p-2.5 border-r border-slate-200">
                          {val ? (
                            <span className={f.key.includes('number') || f.key.includes('code') ? 'font-mono font-bold text-teal-800' : ''}>
                              {String(val)}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Success Result Card */}
      {result && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 shadow-sm space-y-3 text-emerald-900">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-black">
                {isAr ? 'تم استيراد وتسجيل البيانات بنجاح في المنظومة!' : 'Importation réussie avec succès !'}
              </h3>
              <p className="text-xs text-emerald-700 mt-0.5">{result.message}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-emerald-200/80">
            {result.documentId && (
              <Link
                href={`/documents?id=${result.documentId}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition"
              >
                <span>{isAr ? `معاينة السند المحاسبي (${result.documentNumber || ''})` : `Consulter le document (${result.documentNumber || ''})`}</span>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            )}

            {result.orderId && (
              <Link
                href="/acquisitions"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold rounded-xl transition"
              >
                <span>{isAr ? 'الذهاب إلى ملفات التحقيق' : 'Aller aux Acquisitions'}</span>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            )}

            <Link
              href="/inventory"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl transition"
            >
              <span>{isAr ? 'مراجعة الجرد والمخزن' : 'Consulter l\'inventaire'}</span>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
