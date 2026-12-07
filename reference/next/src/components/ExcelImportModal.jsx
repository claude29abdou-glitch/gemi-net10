'use client';

import React, { useState } from 'react';
import { FileSpreadsheet, FileText, Upload, Download, CheckCircle, AlertCircle, X, Layers, FileCheck } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { useConfirmImportDestination } from '@/components/ConfirmProvider';
import { readFileRows } from '@/lib/excel-client';
import { composeEquipmentDesignation } from '@/lib/metadata-fields';
import { downloadTemplateExcel, downloadTemplateWord, mapRowFields, matchCategory, matchLocation, matchUnit } from '@/lib/import-templates';

export default function ExcelImportModal({ categories = [], units = [], locations = [], onImportSuccess, onClose }) {
  const { language, direction } = useLanguage();
  const confirmDestination = useConfirmImportDestination();
  const isAr = language === 'ar';
  const [file, setFile] = useState(null);
  const [parsedRows, setParsedRows] = useState([]);
  const [importMode, setImportMode] = useState('with_documents');
  const [documentNumber, setDocumentNumber] = useState('');
  const [omNumber, setOmNumber] = useState('');
  const [omDate, setOmDate] = useState(new Date().toISOString().slice(0, 10));
  const [planYear, setPlanYear] = useState(String(new Date().getFullYear()));
  const [exitVoucherNumber, setExitVoucherNumber] = useState('');
  const [exitVoucherDate, setExitVoucherDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedUnit, setSelectedUnit] = useState(units.find((u) => u.code === 'C.I')?.id || units[0]?.id || '');
  const [selectedLocation, setSelectedLocation] = useState(locations.find((l) => l.warehouse_id === 'wh-main-01')?.id || locations[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const downloadExcelModel = async () => {
    try {
      await downloadTemplateExcel('equipment_om', language);
    } catch {
      setError(isAr ? 'تعذر إنشاء نموذج Excel' : 'Impossible de générer le modèle Excel');
    }
  };

  const downloadWordModel = async () => {
    try {
      await downloadTemplateWord('equipment_om', language);
    } catch {
      setError(isAr ? 'تعذر إنشاء نموذج Word' : 'Impossible de générer le modèle Word');
    }
  };

  // Handle file selection and parsing (Excel or Word)
  const handleFileChange = async (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    setError('');
    setParsedRows([]);

    try {
      const rawJson = await readFileRows(selected);

      if (!rawJson.length) {
        setError(isAr ? 'الملف المختار فارغ أو لا يحتوي على صفوف بيانات' : 'Le fichier sélectionné est vide ou ne contient aucune ligne');
        return;
      }

      // Check if file contains OM or Exit Voucher numbers in any row
      let detectedOM = '';
      let detectedOMDate = '';
      let detectedPlanYear = '';
      let detectedBS = '';
      let detectedBSDate = '';
      let detectedC11 = '';

      // Map columns using canonical alias mapper
      const mapped = rawJson.map((row) => {
        const canonical = mapRowFields(row);

        const inv = canonical.inventory_number || '';
        const des = canonical.designation || '';
        const brand = canonical.brand || '';
        const model = canonical.model || '';
        const sn = canonical.serial_number || '';
        const catCode = canonical.category_code || '';
        const price = canonical.unit_price || '';
        const notes = canonical.notes || '';
        if (!detectedC11 && canonical.document_number) detectedC11 = canonical.document_number;

        if (!detectedOM && canonical.om_number) detectedOM = canonical.om_number;
        if (!detectedOMDate && canonical.om_date) detectedOMDate = canonical.om_date;
        if (!detectedPlanYear && canonical.plan_year) detectedPlanYear = canonical.plan_year;
        if (!detectedBS && canonical.exit_voucher_number) detectedBS = canonical.exit_voucher_number;
        if (!detectedBSDate && canonical.exit_voucher_date) detectedBSDate = canonical.exit_voucher_date;

        // Match category
        const cat = matchCategory(catCode, categories) || categories[0];
        const effectiveDes = (des || '').trim() || composeEquipmentDesignation(cat, brand, model);

        // Location match
        const loc = matchLocation(canonical.location_code, locations);

        return {
          inventory_number: String(inv || '').trim(),
          designation: effectiveDes,
          brand: String(brand || '').trim(),
          model: String(model || '').trim(),
          serial_number: String(sn || '').trim(),
          category_id: cat?.id || '',
          category_code: cat?.code || '',
          category_name: cat ? (isAr ? (cat.name_ar || cat.name) : (cat.name_fr || cat.name)) : '—',
          location_id: loc?.id || '',
          unit_price: price,
          notes: notes,
          technical_state: canonical.technical_state || '',
          om_number: canonical.om_number || '',
        };
      }).filter((r) => r.inventory_number || r.designation);

      if (!mapped.length) {
        setError(isAr ? 'لم يتم العثور على أجهزة صالحة في الملف (تأكد من وجود عمود رقم الجرد أو التسمية)' : 'Aucun équipement valide trouvé (vérifiez la présence des colonnes N° Inventaire ou Désignation)');
        return;
      }

      if (detectedOM && !omNumber) setOmNumber(detectedOM);
      if (detectedOMDate) setOmDate(detectedOMDate);
      if (detectedPlanYear) setPlanYear(detectedPlanYear);
      if (detectedBS && !exitVoucherNumber) setExitVoucherNumber(detectedBS);
      if (detectedBSDate) setExitVoucherDate(detectedBSDate);
      setImportMode(detectedOM || detectedC11 || detectedBS ? 'with_documents' : 'equipment_only');

      setParsedRows(mapped);
    } catch (err) {
      setError(err.message || (isAr ? 'تعذر قراءة الملف: تأكد من التنسيق' : 'Erreur lors de la lecture du fichier : vérifiez le format'));
      setParsedRows([]);
    }
  };

  // Submit to API
  const handleImport = async () => {
    if (!parsedRows.length) {
      setError(isAr ? 'لا توجد بيانات للاستيراد' : 'Aucune donnée à importer');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const payload = {
          mode: importMode,
          items: parsedRows,
          document_number: documentNumber,
          custodian_unit_id: selectedUnit,
          location_id: selectedLocation,
          om_number: omNumber,
          om_date: omDate,
          plan_year: planYear,
          exit_voucher_number: exitVoucherNumber,
          exit_voucher_date: exitVoucherDate,
        };
      let res = await fetch('/api/equipment/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let data = await res.json();
      if (res.status === 409 && data.requires_destination_confirmation) {
        if (!(await confirmDestination(data, 'equipment'))) return;
        res = await fetch('/api/equipment/import', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, confirmed_destination_key: data.destination_key }) });
        data = await res.json();
      }
      if (!res.ok) throw new Error(data.error);

      onImportSuccess(data.message);
      onClose();
    } catch (err) {
      setError(err.message || (isAr ? 'حدث خطأ أثناء استيراد البيانات' : 'Erreur lors de l\'importation'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" dir={direction}>
      <div className="bg-white rounded-2xl w-[85vw] max-w-[1150px] p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-2 rounded-xl bg-teal-50 text-teal-700">
              <FileSpreadsheet className="h-5 w-5" />
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-800">
                {isAr ? 'استيراد العتاد والتجهيزات' : 'Importation de matériel'}
              </h3>
              <p className="text-xs text-slate-500">
                {isAr ? 'استيراد من Word أو Excel مع اختيار إنشاء الوثائق أو تأجيلها' : 'Importer depuis Word ou Excel, avec ou sans création de documents'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 rounded-lg">
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2 shrink-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="overflow-y-auto space-y-4 flex-1 pr-1">
          <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
            <label className="block text-xs font-bold text-slate-700 mb-2">{isAr ? 'طريقة الاستيراد' : "Mode d'importation"}</label>
            <select value={importMode} onChange={(e) => setImportMode(e.target.value)} className="w-full rounded-lg border border-teal-300 bg-white p-2 text-xs font-bold">
              <option value="equipment_only">{isAr ? 'العتاد فقط — دون O.M أو C11 (يمكن إضافتهما لاحقاً)' : 'Matériel seul — sans O.M ni C11 (ajout ultérieur possible)'}</option>
              <option value="with_documents">{isAr ? 'العتاد مع O.M و C11' : 'Matériel avec O.M et C11'}</option>
            </select>
          </div>
          {/* Action buttons to download templates */}
          <div className="p-4 bg-teal-50/70 border border-teal-200/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-teal-900 leading-relaxed">
              <span className="font-bold block text-sm">
                {isAr ? 'تحميل النماذج الرسمية الجاهزة للاستيراد (Word & Excel)' : 'Télécharger les modèles officiels d\'importation (Word & Excel)'}
              </span>
              <span>
                {isAr ? 'قم بتحميل نموذج Word (.docx) أو Excel (.xlsx) جاهز مع أعمدة أمر التحرك (O.M) ووثيقة الخروج.' : 'Téléchargez le modèle Word (.docx) ou Excel (.xlsx) avec colonnes O.M et Bon de sortie pour préparer vos données.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={downloadExcelModel}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
                title={isAr ? 'تحميل نموذج Excel (.xlsx)' : 'Télécharger modèle Excel (.xlsx)'}
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>{isAr ? 'نموذج Excel' : 'Modèle Excel'}</span>
              </button>
              <button
                type="button"
                onClick={downloadWordModel}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
                title={isAr ? 'تحميل نموذج Word (.docx)' : 'Télécharger modèle Word (.docx)'}
              >
                <FileText className="h-4 w-4" />
                <span>{isAr ? 'نموذج Word' : 'Modèle Word'}</span>
              </button>
            </div>
          </div>

          {/* O.M and Document Metadata Inputs */}
          {importMode === 'with_documents' && <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <span className="text-xs font-black text-slate-700 block">
              {isAr ? 'بيانات أمر التحرك ووثيقة الخروج وسند C11 (اختيارية أو مستخرجة من الملف)' : 'Références O.M, Bon de sortie et سند C11 (optionnelles ou extraites du fichier)'}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'رقم أمر التحرك (O.M)' : 'N° Ordre de Mouvement (O.M)'}
                </label>
                <input
                  type="text"
                  value={omNumber}
                  onChange={(e) => setOmNumber(e.target.value)}
                  placeholder="OM-2026-042"
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'تاريخ أمر التحرك' : 'Date O.M'}
                </label>
                <input
                  type="date"
                  value={omDate}
                  onChange={(e) => setOmDate(e.target.value)}
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'سنة المخطط' : 'Année du Plan'}
                </label>
                <input
                  type="text"
                  value={planYear}
                  onChange={(e) => setPlanYear(e.target.value)}
                  placeholder="2026"
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'رقم وثيقة الخروج' : 'N° Bon de Sortie'}
                </label>
                <input
                  type="text"
                  value={exitVoucherNumber}
                  onChange={(e) => setExitVoucherNumber(e.target.value)}
                  placeholder="BS-8891"
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {isAr ? 'تاريخ وثيقة الخروج' : 'Date Bon de Sortie'}
                </label>
                <input
                  type="date"
                  value={exitVoucherDate}
                  onChange={(e) => setExitVoucherDate(e.target.value)}
                  className="w-full text-xs font-bold p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>
          </div>}

          {/* Upload box */}
          <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 text-center hover:border-teal-500 transition-colors bg-slate-50">
            <Upload className="h-7 w-7 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-bold text-slate-700">
              {isAr ? 'اختر ملف Word (.docx) أو Excel (.xlsx, .xls)' : 'Sélectionnez un fichier Word (.docx) ou Excel (.xlsx, .xls)'}
            </p>
            <input
              type="file"
              accept=".xlsx, .xls, .csv, .docx, .doc"
              onChange={handleFileChange}
              className="hidden"
              id="file-upload-input"
            />
            <label
              htmlFor="file-upload-input"
              className="mt-2 inline-block px-4 py-1.5 bg-slate-800 text-white text-xs font-bold rounded-lg cursor-pointer hover:bg-slate-700 transition"
            >
              {file ? (file.name) : (isAr ? 'تصفح الملفات...' : 'Parcourir les fichiers...')}
            </label>
          </div>

          {/* Default Assignment Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isAr ? 'المصلحة المستلمة في السند (العتاد دون سند يتبع مصلحة المخزن)' : 'Destinataire du document (sans document : service du magasin)'}
              </label>
              <select
                value={selectedUnit}
                onChange={(e) => setSelectedUnit(e.target.value)}
                disabled={importMode === 'equipment_only'}
                className="w-full text-xs p-2 border border-slate-300 rounded-lg bg-white font-bold"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {isAr ? (u.name_ar || u.name) : (u.name_fr || u.name)} ({u.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isAr ? 'مكان التخزين الافتراضي' : 'Emplacement de stockage par défaut'}
              </label>
              <select
                value={selectedLocation}
                onChange={(e) => setSelectedLocation(e.target.value)}
                className="w-full text-xs p-2 border border-slate-300 rounded-lg bg-white font-bold"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {isAr ? (l.name_ar || l.name) : (l.name_fr || l.name)} ({l.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Parsed Rows Preview */}
          {parsedRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-black text-slate-700">
                <span className="flex items-center gap-1.5">
                  <CheckCircle className="h-4 w-4 text-emerald-600" />
                  {isAr ? `الأجهزة الجاهزة للاستيراد (${parsedRows.length})` : `Équipements prêts à être importés (${parsedRows.length})`}
                </span>
                <span className="text-slate-400 font-normal">
                  {isAr ? 'معاينة أولية للبيانات' : 'Aperçu des colonnes'}
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs text-slate-600 border-collapse">
                  <thead className="bg-slate-100 sticky top-0 border-b border-slate-200 font-bold text-slate-700">
                    <tr>
                      <th className="p-2 border-r border-slate-200">#</th>
                      <th className="p-2 border-r border-slate-200">{isAr ? 'رقم الجرد' : 'N° Inv.'}</th>
                      <th className="p-2 border-r border-slate-200">{isAr ? 'التسمية' : 'Désignation'}</th>
                      <th className="p-2 border-r border-slate-200">{isAr ? 'العلامة / الموديل' : 'Marque / Modèle'}</th>
                      <th className="p-2 border-r border-slate-200">{isAr ? 'الرقم التسلسلي' : 'N° Série'}</th>
                      <th className="p-2 border-r border-slate-200">{isAr ? 'الصنف' : 'Catégorie'}</th>
                      {importMode === 'with_documents' && <th className="p-2">{isAr ? 'أمر التحرك' : 'O.M'}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {parsedRows.map((row, idx) => (
                      <tr key={idx} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="p-2 border-r border-slate-200 font-mono text-[10px] text-slate-400">{idx + 1}</td>
                        <td className="p-2 border-r border-slate-200 font-mono font-bold text-teal-700">{row.inventory_number || '—'}</td>
                        <td className="p-2 border-r border-slate-200 font-bold text-slate-800">{row.designation}</td>
                        <td className="p-2 border-r border-slate-200">{[row.brand, row.model].filter(Boolean).join(' - ') || '—'}</td>
                        <td className="p-2 border-r border-slate-200 font-mono">{row.serial_number || '—'}</td>
                        <td className="p-2 border-r border-slate-200">{row.category_name}</td>
                        {importMode === 'with_documents' && <td className="p-2 text-slate-500 font-mono">{row.om_number || omNumber || '—'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-200 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 transition"
          >
            {isAr ? 'إلغاء' : 'Annuler'}
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={loading || parsedRows.length === 0}
            className="px-5 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm transition flex items-center gap-1.5"
          >
            <CheckCircle className="h-4 w-4" />
            <span>
              {loading
                ? (isAr ? 'جاري الاستيراد...' : 'Importation en cours...')
                : (isAr ? `تأكيد استيراد ${parsedRows.length} جهاز${importMode === 'with_documents' ? ' وإنشاء C11' : ' دون وثائق'}` : `Confirmer l'importation de ${parsedRows.length} équipement(s)${importMode === 'with_documents' ? ' avec C11' : ' sans documents'}`)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
