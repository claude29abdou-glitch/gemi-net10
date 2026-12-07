'use client';

import React, { useState } from 'react';
import { Package, FileSpreadsheet, FileText, Upload, Download, CheckCircle, AlertCircle, X } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { useConfirmImportDestination } from '@/components/ConfirmProvider';
import { downloadExcel, downloadWord, readFileRows } from '@/lib/excel-client';
import { getWarehouseDisplayName } from '@/lib/metadata-fields';

const firstFilledValue = (...values) => values.find((value) => value !== null
  && value !== undefined && String(value).trim() !== '');

export default function ConsumablesImportModal({ categories = [], warehouses = [], onImportSuccess, onClose }) {
  const { language, direction } = useLanguage();
  const confirmDestination = useConfirmImportDestination();
  const isAr = language === 'ar';
  const [file, setFile] = useState(null);
  const [parsedRows, setParsedRows] = useState([]);
  const [selectedWarehouse, setSelectedWarehouse] = useState(warehouses.find((w) => w.id === 'wh-cons-02')?.id || warehouses[0]?.id || 'wh-cons-02');
  const [purchaseOrderNumber, setPurchaseOrderNumber] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [stockImportMode, setStockImportMode] = useState('add');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const templateRows = [
    {
      'رمز المادة': 'TON-HP-85A',
      'التسمية': 'خرطوشة حبر أسود HP LaserJet CE285A',
      'رمز الصنف': 'TONER',
      'وحدة القياس': 'Unité',
      'الكمية الأولية': 15,
      'الحد الأدنى للتنبيه': 3,
      'ملاحظات': 'متوافق مع طابعات HP P1102 / M1212',
    },
    {
      'رمز المادة': 'PAP-A4-80G',
      'التسمية': 'حزمة ورق طباعة A4 80g أبيض (500 ورقة)',
      'رمز الصنف': 'PAPER',
      'وحدة القياس': 'Rame',
      'الكمية الأولية': 50,
      'الحد الأدنى للتنبيه': 10,
      'ملاحظات': 'ماركة Double A',
    },
    {
      'رمز المادة': 'CAB-RJ45-3M',
      'التسمية': 'كابل شبكة إيثرنت RJ45 Cat6 بطول 3 أمتار',
      'رمز الصنف': 'CABLES',
      'وحدة القياس': 'Unité',
      'الكمية الأولية': 30,
      'الحد الأدنى للتنبيه': 5,
      'ملاحظات': 'كوابل توصيل مكاتب',
    },
  ];

  const downloadTemplateExcel = async () => {
    try {
      await downloadExcel(templateRows, 'نموذج_استيراد_المستهلكات', 'LOGECI_Modele_Import_Consommables.xlsx');
    } catch {
      setError(isAr ? 'تعذر إنشاء نموذج Excel' : 'Impossible de générer le modèle Excel');
    }
  };

  const downloadTemplateWord = async () => {
    try {
      const headers = Object.keys(templateRows[0]);
      await downloadWord(
        headers,
        templateRows,
        isAr ? 'نموذج استيراد المواد المستهلكة (LOGECI)' : 'Modèle d\'importation des consommables (LOGECI)',
        'LOGECI_Modele_Import_Consommables.docx'
      );
    } catch {
      setError(isAr ? 'تعذر إنشاء نموذج Word' : 'Impossible de générer le modèle Word');
    }
  };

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

      // Map columns (handling Arabic and French aliases)
      const mapped = rawJson.map((row) => {
        const code = row['رمز المادة'] || row['Code'] || row['Code Article'] || row['Ref'] || '';
        const des = row['التسمية'] || row['Designation'] || row['Désignation'] || row['Nom'] || row['Article'] || '';
        const catCode = row['رمز الصنف'] || row['الصنف'] || row['Category'] || row['Catégorie'] || row['Categorie'] || '';
        const uom = row['وحدة القياس'] || row['Unité'] || row['Unite'] || row['Unité de mesure'] || 'Unité';
        const quantityValue = firstFilledValue(row['الكمية الأولية'], row['الكمية'], row['Quantité'], row['Quantite'], row['Stock']);
        const min = firstFilledValue(row['الحد الأدنى للتنبيه'], row['الحد الأدنى'], row['Stock minimum'], row['Seuil alerte']) ?? 0;
        const notes = row['ملاحظات'] || row['Notes'] || row['Observations'] || '';

        const cat = categories.find((c) =>
          c.id === catCode ||
          c.code?.toLowerCase() === String(catCode).toLowerCase() ||
          c.name_ar === catCode ||
          c.name_fr?.toLowerCase() === String(catCode).toLowerCase()
        ) || categories[0];

        return {
          code: String(code || '').trim(),
          designation: String(des || '').trim(),
          category_id: cat?.id || '',
          category_code: cat?.code || '',
          category_name: cat ? (isAr ? (cat.name_ar || cat.code) : (cat.name_fr || cat.code)) : '—',
          unit_of_measure: String(uom || 'Unité').trim(),
          stock_quantity: Math.max(0, Number(quantityValue) || 0),
          quantity_known: quantityValue !== undefined,
          minimum_stock: Math.max(0, Number(min) || 0),
          notes: String(notes || '').trim(),
        };
      }).filter((r) => r.designation);

      if (!mapped.length) {
        setError(isAr ? 'لم يتم العثور على مواد مستهلكة صالحة (تأكد من وجود عمود التسمية)' : 'Aucun consommable valide trouvé (vérifiez la présence de la colonne Désignation)');
        return;
      }

      setParsedRows(mapped);
    } catch (err) {
      setError(err.message || (isAr ? 'تعذر قراءة الملف: تأكد من التنسيق' : 'Erreur lors de la lecture du fichier : vérifiez le format'));
      setParsedRows([]);
    }
  };

  const handleImport = async () => {
    if (!parsedRows.length) {
      setError(isAr ? 'لا توجد بيانات للاستيراد' : 'Aucune donnée à importer');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const payload = {
          items: parsedRows,
          warehouse_id: selectedWarehouse,
          confirmed_destination_key: `consumables:${selectedWarehouse}`,
          purchase_order_number: purchaseOrderNumber,
          supplier_name: supplierName,
          stock_import_mode: stockImportMode,
        };
      let res = await fetch('/api/consumables/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let data = await res.json();
      if (res.status === 409 && data.requires_destination_confirmation) {
        if (!(await confirmDestination(data, 'consumables'))) return;
        res = await fetch('/api/consumables/import', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, confirmed_destination_key: data.destination_key }) });
        data = await res.json();
      }
      if (!res.ok) throw new Error(data.error);

      onImportSuccess(data.message);
      onClose();
    } catch (err) {
      setError(err.message || (isAr ? 'حدث خطأ أثناء استيراد المستهلكات' : 'Erreur lors de l\'importation des consommables'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" dir={direction}>
      <div className="bg-white rounded-2xl w-[75vw] max-w-[1100px] p-6 shadow-2xl border border-slate-200 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-2 rounded-xl bg-amber-50 text-amber-700">
              <Package className="h-5 w-5" />
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-800">
                {isAr ? 'استيراد جماعي للمواد المستهلكة من ملف Word أو Excel' : 'Importation groupée de consommables (Word ou Excel)'}
              </h3>
              <p className="text-xs text-slate-500">
                {isAr ? 'إدراج دفعة مواد ومستلزمات إعلام آلي وتغذية أرصدة المخازن آلياً' : 'Enregistrement groupé d\'articles consommables et mise à jour automatique des stocks'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 rounded-lg">
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Action buttons to download templates */}
        <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-900 leading-relaxed">
            <span className="font-bold block text-sm">
              {isAr ? 'تحميل النماذج الرسمية الجاهزة للاستيراد' : 'Télécharger les modèles officiels d\'importation'}
            </span>
            <span>
              {isAr ? 'قم بتحميل نموذج Word أو Excel فارغ يحتوي على الأعمدة المطلوبة لإعداد قائمة المستهلكات.' : 'Téléchargez le modèle Word (.docx) ou Excel (.xlsx) pour préparer facilement vos consommables.'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={downloadTemplateExcel}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
              title={isAr ? 'تحميل نموذج Excel (.xlsx)' : 'Télécharger modèle Excel (.xlsx)'}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>{isAr ? 'نموذج Excel' : 'Modèle Excel'}</span>
            </button>
            <button
              type="button"
              onClick={downloadTemplateWord}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
              title={isAr ? 'تحميل نموذج Word (.docx)' : 'Télécharger modèle Word (.docx)'}
            >
              <FileText className="h-4 w-4" />
              <span>{isAr ? 'نموذج Word' : 'Modèle Word'}</span>
            </button>
          </div>
        </div>

        {/* Upload box */}
        <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center hover:border-amber-500 transition-colors bg-slate-50">
          <Upload className="h-8 w-8 text-slate-400 mx-auto mb-2" />
          <p className="text-xs font-bold text-slate-700">
            {isAr ? 'اختر ملف Word (.docx) أو Excel (.xlsx, .xls, .csv)' : 'Sélectionnez un fichier Word (.docx) ou Excel (.xlsx, .xls, .csv)'}
          </p>
          <input
            type="file"
            accept=".xlsx, .xls, .csv, .docx"
            onChange={handleFileChange}
            className="mt-2 text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-amber-50 file:text-amber-700 hover:file:bg-amber-100 cursor-pointer"
          />
          {file && (
            <p className="mt-2 text-xs font-bold text-amber-700">
              {isAr ? `الملف المحدد: ${file.name}` : `Fichier sélectionné : ${file.name}`}
            </p>
          )}
        </div>

        {/* Configuration options */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {isAr ? 'المخزن المستلم' : 'Magasin de stockage'}
            </label>
            <select
              value={selectedWarehouse}
              onChange={(e) => setSelectedWarehouse(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {getWarehouseDisplayName(w, language)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {isAr ? 'رقم سند / طلب الشراء (اختياري)' : 'N° Bon / Commande (optionnel)'}
            </label>
            <input
              type="text"
              value={purchaseOrderNumber}
              onChange={(e) => setPurchaseOrderNumber(e.target.value)}
              placeholder="BC-2026-001"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {isAr ? 'المورد / جهة التموين (اختياري)' : 'Fournisseur / Source (optionnel)'}
            </label>
            <input
              type="text"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder={isAr ? 'التموين الداخلي أو اسم المورد' : 'Fournisseur externe ou interne'}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
        </div>

        <label className="block text-xs font-bold text-slate-700">
          {isAr ? 'طريقة معالجة الكميات' : 'Traitement des quantités'}
          <select value={stockImportMode} onChange={(e) => setStockImportMode(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
            <option value="add">{isAr ? 'إضافة الكميات إلى الرصيد الحالي' : 'Ajouter au stock actuel'}</option>
            <option value="snapshot">{isAr ? 'مطابقة الرصيد مع الجرد الحالي (بعد استيراد وصل الطلب)' : 'Aligner le stock sur l’inventaire actuel (après le bon de commande)'}</option>
          </select>
        </label>

        {/* Preview Table */}
        {parsedRows.length > 0 && (
          <div className="space-y-2">
            <span className="text-xs font-bold text-slate-700 block">
              {isAr ? `معاينة المواد المستخرجة (${parsedRows.length} مادة):` : `Aperçu des consommables extraits (${parsedRows.length} article(s)) :`}
            </span>
            <p className="text-[11px] text-slate-500">
              {isAr ? 'الكمية الفارغة تبقى غير معروفة ولا تُغيّر رصيد مادة موجودة عند المطابقة. الصفر الصريح يعني رصيدًا صفريًا.' : 'Une quantité vide reste inconnue et ne modifie pas le stock existant lors de l’alignement. Un zéro explicite signifie un stock nul.'}
            </p>
            <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
              <table className={`w-full ${isAr ? 'text-right' : 'text-left'} text-[11px]`}>
                <thead className="bg-slate-100 text-slate-800 font-bold sticky top-0">
                  <tr>
                    <th className="py-2 px-3">{isAr ? 'الرمز' : 'Code'}</th>
                    <th className="py-2 px-3">{isAr ? 'التسمية' : 'Désignation'}</th>
                    <th className="py-2 px-3">{isAr ? 'الصنف' : 'Catégorie'}</th>
                    <th className="py-2 px-3">{isAr ? 'الوحدة' : 'Unité'}</th>
                    <th className="py-2 px-3">{isAr ? 'الكمية' : 'Quantité'}</th>
                    <th className="py-2 px-3">{isAr ? 'حد التنبيه' : 'Seuil'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsedRows.map((r, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="py-1.5 px-3 font-mono font-bold text-amber-800">{r.code || '— (تلقائي)'}</td>
                      <td className="py-1.5 px-3 font-medium text-slate-800">{r.designation}</td>
                      <td className="py-1.5 px-3 text-slate-600">{r.category_name}</td>
                      <td className="py-1.5 px-3">{r.unit_of_measure}</td>
                      <td className="py-1.5 px-3 font-mono font-bold text-emerald-700">{r.quantity_known ? r.stock_quantity : '—'}</td>
                      <td className="py-1.5 px-3 font-mono text-slate-500">{r.minimum_stock}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Buttons */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
          >
            {isAr ? 'إلغاء' : 'Annuler'}
          </button>
          <button
            type="button"
            disabled={loading || parsedRows.length === 0}
            onClick={handleImport}
            className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-md shadow-amber-600/20 disabled:opacity-50 transition"
          >
            {loading ? (isAr ? 'جاري الاستيراد والتخزين...' : 'Importation en cours...') : (isAr ? `تأكيد استيراد ${parsedRows.length} مادة` : `Confirmer l'import de ${parsedRows.length} article(s)`)}
          </button>
        </div>
      </div>
    </div>
  );
}
