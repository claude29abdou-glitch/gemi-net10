'use client';

import React, { useRef, useState } from 'react';
import { Printer, X, Download, ShieldCheck, FileText, CheckCircle2, RotateCcw, AlertTriangle, ZoomIn, ZoomOut, GripVertical } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import C12OfficialDocument from '@/components/C12OfficialDocument';
import C11OfficialDocument from '@/components/C11OfficialDocument';
import C7OfficialDocument from '@/components/C7OfficialDocument';
import { formatC12DisplayNumber, formatDocumentNumber } from '@/lib/c12-display';
import { formatDate } from '@/lib/date-format';
import { useDocumentFontScale } from '@/components/useDocumentFontScale';

function PreviewZoomControls({ zoom, setZoom, language }) {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 px-1 no-print" role="group" aria-label={language === 'ar' ? 'تكبير المعاينة' : 'Zoom de la prévisualisation'}>
      <button type="button" onClick={() => setZoom((value) => Math.max(50, value - 10))} disabled={zoom <= 50} className="rounded p-1.5 hover:bg-slate-700 disabled:opacity-40" aria-label={language === 'ar' ? 'تصغير' : 'Zoom arrière'}><ZoomOut className="h-4 w-4" /></button>
      <button type="button" onClick={() => setZoom(100)} className="min-w-12 text-xs font-bold hover:text-sky-300" aria-label={language === 'ar' ? 'الحجم الأصلي' : 'Taille réelle'}>{zoom}%</button>
      <button type="button" onClick={() => setZoom((value) => Math.min(200, value + 10))} disabled={zoom >= 200} className="rounded p-1.5 hover:bg-slate-700 disabled:opacity-40" aria-label={language === 'ar' ? 'تكبير' : 'Zoom avant'}><ZoomIn className="h-4 w-4" /></button>
    </div>
  );
}

function DocumentFontControls({ fontSize, setFontSize, language }) {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 px-1 no-print" role="group" aria-label={language === 'ar' ? 'حجم خط الوثيقة' : 'Taille du texte du document'}>
      <span className="px-1 text-[10px] font-bold text-slate-300">{language === 'ar' ? 'الخط' : 'Texte'}</span>
      <button type="button" onClick={() => setFontSize((value) => Math.max(75, value - 5))} disabled={fontSize <= 75} className="rounded p-1.5 text-xs font-bold hover:bg-slate-700 disabled:opacity-40" aria-label={language === 'ar' ? 'تصغير الخط' : 'Réduire le texte'}>A−</button>
      <button type="button" onClick={() => setFontSize(100)} className="min-w-10 text-xs font-bold hover:text-sky-300" aria-label={language === 'ar' ? 'حجم الخط الأصلي' : 'Taille du texte initiale'}>{fontSize}%</button>
      <button type="button" onClick={() => setFontSize((value) => Math.min(125, value + 5))} disabled={fontSize >= 125} className="rounded p-1.5 text-xs font-bold hover:bg-slate-700 disabled:opacity-40" aria-label={language === 'ar' ? 'تكبير الخط' : 'Agrandir le texte'}>A+</button>
    </div>
  );
}

export default function OfficialDocumentModal({ document: doc, organization: org, onClose, onCreateRestitution, canReorder = false, onReordered }) {
  const { language } = useLanguage();
  const [copyCount, setCopyCount] = useState(1);
  const [showStockBalance, setShowStockBalance] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [fontSize, setFontSize] = useState(100);
  const [boldItems, setBoldItems] = useState(false);
  const documentFontRef = useDocumentFontScale(fontSize);
  const [orderedItems, setOrderedItems] = useState(doc?.items || []);
  const [reorderError, setReorderError] = useState('');
  const [savingOrder, setSavingOrder] = useState(false);
  const draggedIndex = useRef(null);
  if (!doc) return null;

  const moveLine = async (from, to) => {
    if (savingOrder || from === null || from === to || to < 0 || to >= orderedItems.length) return;
    const previous = orderedItems;
    const next = [...previous];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setOrderedItems(next);
    setSavingOrder(true);
    setReorderError('');
    try {
      const response = await fetch('/api/documents', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: doc.id, action: 'reorder_lines', line_ids: next.map((item) => item.id) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Erreur lors de l’enregistrement');
      onReordered?.(next);
    } catch (error) {
      setOrderedItems(previous);
      setReorderError(error.message);
    } finally {
      setSavingOrder(false);
    }
  };

  const getDocTypeName = (type) => {
    switch (type) {
      case 'C11':
        return 'سند خروج (المصلحة الممونة) / إدخال إلى المخزن (C11)';
      case 'C12':
        return 'سند توزيع وإرجاع داخلي للعتاد والمستهلكات (C12)';
      case 'C7':
        return 'سند إيداع واسترجاع من التصليح والصيانة (C7)';
      default:
        return `وثيقة محاسبية (${type})`;
    }
  };

  const getAccountingNotice = (type) => {
    switch (type) {
      case 'C11':
        return 'حركة خارجية ودخول للمخزن: يؤثر هذا السند وجوباً في بطاقة محاسبة العتاد C1.';
      case 'C12':
        return 'حركة داخلية: يغير هذا السند الوحدة أو الفرد الحائز وبطاقة U1 وسجل C1.';
      case 'C7':
        return 'صيانة دورية: يبرر هذا السند غياب العتاد المؤقت للتصليح دون حذفه من سجلات الجرد.';
      default:
        return '';
    }
  };

  const printC12 = (requestedCopies) => {
    setCopyCount(requestedCopies);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.print());
    });
  };

  if (doc.type === 'C12') {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-start justify-center p-2 overflow-y-auto c12-modal-shell">
        <div className="bg-white rounded-2xl w-full max-w-[98vw] shadow-2xl border border-slate-300 my-2 overflow-hidden">
          <div className="bg-[#0f2744] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-emerald-400" />
              <span className="font-bold text-sm">معاينة النموذج الرسمي C12</span>
              <span className="rounded bg-white/10 px-2.5 py-0.5 text-sm font-black text-white" dir="ltr">
                {formatC12DisplayNumber(doc.number)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PreviewZoomControls zoom={zoom} setZoom={setZoom} language={language} />
              <DocumentFontControls fontSize={fontSize} setFontSize={setFontSize} language={language} />
              <button
                type="button"
                onClick={() => setBoldItems((value) => !value)}
                aria-pressed={boldItems}
                className={`rounded-lg border px-3 py-1.5 text-[10px] font-bold transition-colors ${boldItems ? 'border-amber-300 bg-amber-400 text-slate-950' : 'border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
                title={language === 'ar' ? 'جعل تسمية العتاد والمستهلكات وكمياتها وأرقامها التسلسلية بخط عريض' : 'Mettre en gras les désignations, quantités et numéros de série des équipements/consommables'}
              >
                {language === 'ar' ? 'التسمية والكمية عريض' : 'Articles + Qté en gras'}
              </button>
              <div
                className="flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 p-1"
                role="group"
                aria-label="اختيار طباعة الرصيد المتبقي في العمود 14"
              >
                <span className="px-2 text-[10px] font-bold text-slate-300">العمود 14</span>
                <button
                  type="button"
                  onClick={() => setShowStockBalance(true)}
                  aria-pressed={showStockBalance}
                  className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors ${showStockBalance ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:bg-slate-700'}`}
                >
                  طباعة الباقي / Imprimer
                </button>
                <button
                  type="button"
                  onClick={() => setShowStockBalance(false)}
                  aria-pressed={!showStockBalance}
                  className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors ${!showStockBalance ? 'bg-white text-slate-900' : 'text-slate-300 hover:bg-slate-700'}`}
                >
                  فارغ / Laisser vide
                </button>
              </div>
              {onCreateRestitution && doc.movement_kind !== 'restitution' && doc.snapshot?.movement_kind !== 'restitution' && !/restitution|reintegration|استرجاع/i.test(doc.title || '') && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onCreateRestitution(doc);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-black shadow-xs transition"
                  title="تحرير سند C12 استرجاع لهذا العتاد"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>C12 استرجاع لهذا العتاد</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => printC12(1)}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة النسخة الأولى</span>
              </button>
              <button
                type="button"
                onClick={() => printC12(3)}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة النسخ الثلاث</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800"
                aria-label="إغلاق المعاينة"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          {canReorder && orderedItems.length > 1 && doc.status !== 'Cancelled' && (
            <details className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm no-print">
              <summary className="cursor-pointer font-bold text-slate-700">{language === 'ar' ? 'ترتيب أسطر C12 بالسحب والإفلات' : 'Réorganiser les lignes du C12 par glisser-déposer'}</summary>
              <div className="mt-2 max-h-48 space-y-1 overflow-y-auto" dir="auto">
                {orderedItems.map((item, index) => (
                  <div key={item.id} draggable={!savingOrder} onDragStart={() => { draggedIndex.current = index; }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const from = draggedIndex.current; draggedIndex.current = null; moveLine(from, index); }} onDragEnd={() => { draggedIndex.current = null; }}
                    className="flex cursor-grab items-center gap-2 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:border-sky-400">
                    <GripVertical className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="w-6 shrink-0 font-mono">{index + 1}.</span>
                    <span className="flex-1" dir="auto">{item.nomenclature || item.designation || item.registration_number || '—'}</span>
                    <button type="button" disabled={savingOrder || index === 0} onClick={() => moveLine(index, index - 1)} className="rounded px-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label={language === 'ar' ? 'تحريك للأعلى' : 'Monter'}>↑</button>
                    <button type="button" disabled={savingOrder || index === orderedItems.length - 1} onClick={() => moveLine(index, index + 1)} className="rounded px-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label={language === 'ar' ? 'تحريك للأسفل' : 'Descendre'}>↓</button>
                  </div>
                ))}
              </div>
              {savingOrder && <p className="mt-1 text-xs text-slate-500">{language === 'ar' ? 'جار حفظ الترتيب…' : 'Enregistrement de l’ordre…'}</p>}
              {reorderError && <p className="mt-1 text-xs font-bold text-rose-700">{reorderError}</p>}
            </details>
          )}
          {doc.reintegration_info?.is_fully_reintegrated && (
            <div className="bg-amber-100 border-b border-amber-300 px-4 py-2.5 flex items-center justify-between text-amber-950 text-xs font-bold no-print gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                <span>
                  {language === 'ar'
                    ? `تنبيه: هذا السند غير ساري المفعول (منتهي / مُسترجع) — تم استرجاع كامل العتاد بموجب سند الاسترجاع (${doc.reintegration_info.reintegration_numbers?.join('، ') || 'C12R'}).`
                    : `Attention : Ce document n'est plus valable (caduc / réintégré) — Tout le matériel a été réintégré selon le bon (${doc.reintegration_info.reintegration_numbers?.join(', ') || 'C12R'}).`}
                </span>
              </div>
              <span className="px-2.5 py-1 rounded bg-amber-200 text-amber-900 text-[11px] font-black uppercase tracking-wide border border-amber-300 shrink-0">
                {language === 'ar' ? 'مُسترجع كلياً' : 'Totalement réintégré'}
              </span>
            </div>
          )}
          <div className="bg-slate-200 p-2 sm:p-4 overflow-x-auto">
            <div ref={documentFontRef} className="document-preview-zoom" style={{ '--preview-zoom': zoom / 100 }}>
            <C12OfficialDocument
              document={{ ...doc, items: orderedItems }}
              organization={org}
              copyCount={copyCount}
              showStockBalance={showStockBalance}
              boldItems={boldItems}
            />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (doc.type === 'C7') {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-start justify-center p-2 overflow-y-auto c11-modal-shell">
        <div className="bg-white rounded-2xl w-full max-w-[98vw] shadow-2xl border border-slate-300 my-2 overflow-hidden">
          <div className="bg-[#0f2744] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-2 font-bold text-sm">
              <FileText className="h-5 w-5 text-sky-400" />
              <span>معاينة النموذج الرسمي C7 (713-201) — ثلاث نسخ</span>
              <span className="font-mono text-xs bg-slate-800 px-2 py-0.5 rounded text-slate-300" dir="ltr">{formatDocumentNumber(doc.number)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PreviewZoomControls zoom={zoom} setZoom={setZoom} language={language} />
              <DocumentFontControls fontSize={fontSize} setFontSize={setFontSize} language={language} />
              <button
                type="button"
                onClick={() => setBoldItems((value) => !value)}
                aria-pressed={boldItems}
                className={`rounded-lg border px-3 py-1.5 text-[10px] font-bold transition-colors ${boldItems ? 'border-amber-300 bg-amber-400 text-slate-950' : 'border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
                title={language === 'ar' ? 'جعل تسمية العتاد وكمياته وأرقامه التسلسلية بخط عريض' : 'Mettre en gras les désignations, quantités et numéros de série du matériel'}
              >
                {language === 'ar' ? 'التسمية والكمية عريض' : 'Articles + Qté en gras'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة النسخ الثلاث</span>
              </button>
              <button type="button" onClick={onClose} className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800" aria-label="إغلاق المعاينة">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          {doc.reintegration_info?.is_fully_reintegrated && (
            <div className="bg-amber-100 border-b border-amber-300 px-4 py-2.5 flex items-center justify-between text-amber-950 text-xs font-bold no-print gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                <span>
                  {language === 'ar'
                    ? `تنبيه: هذا السند غير ساري المفعول (منتهي / مُسترجع) — تم استرجاع كامل العتاد بموجب سند الاسترجاع (${doc.reintegration_info.reintegration_numbers?.join('، ') || 'C12R'}).`
                    : `Attention : Ce document n'est plus valable (caduc / réintégré) — Tout le matériel a été réintégré selon le bon (${doc.reintegration_info.reintegration_numbers?.join(', ') || 'C12R'}).`}
                </span>
              </div>
              <span className="px-2.5 py-1 rounded bg-amber-200 text-amber-900 text-[11px] font-black uppercase tracking-wide border border-amber-300 shrink-0">
                {language === 'ar' ? 'مُسترجع كلياً' : 'Totalement réintégré'}
              </span>
            </div>
          )}
          <div className="bg-slate-200 p-2 sm:p-4 overflow-x-auto">
            <div ref={documentFontRef} className="document-preview-zoom" style={{ '--preview-zoom': zoom / 100 }}>
            <C7OfficialDocument document={doc} organization={org} boldItems={boldItems} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (doc.type === 'C11') {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-start justify-center p-2 overflow-y-auto c11-modal-shell">
        <div className="bg-white rounded-2xl w-full max-w-[98vw] shadow-2xl border border-slate-300 my-2 overflow-hidden">
          <div className="bg-[#0f2744] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-2 font-bold text-sm">
              <FileText className="h-5 w-5 text-amber-400" />
              <span>معاينة النموذج الرسمي C11 — ثلاث صفحات</span>
              <span className="font-mono text-xs bg-slate-800 px-2 py-0.5 rounded text-slate-300" dir="ltr">{formatDocumentNumber(doc.number)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PreviewZoomControls zoom={zoom} setZoom={setZoom} language={language} />
              <DocumentFontControls fontSize={fontSize} setFontSize={setFontSize} language={language} />
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة الصفحات الثلاث</span>
              </button>
              <button type="button" onClick={onClose} className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800" aria-label="إغلاق المعاينة">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="bg-slate-200 p-2 sm:p-4 overflow-x-auto">
            <div ref={documentFontRef} className="document-preview-zoom" style={{ '--preview-zoom': zoom / 100 }}>
            <C11OfficialDocument document={doc} organization={org} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl border border-slate-300 my-auto overflow-hidden">
        {/* Modal Toolbar (Hidden during print) */}
        <div className="bg-[#0f2744] text-white px-6 py-3 flex items-center justify-between no-print">
          <div className="flex items-center space-x-2 space-x-reverse">
            <FileText className="h-5 w-5 text-emerald-400" />
            <span className="font-bold text-sm">معاينة النموذج الرسمي للسند المحاسبي</span>
            <span className="font-mono text-xs bg-slate-800 px-2 py-0.5 rounded text-slate-300">{formatDocumentNumber(doc.number)}</span>
          </div>

          <div className="flex items-center space-x-2 space-x-reverse">
            <DocumentFontControls fontSize={fontSize} setFontSize={setFontSize} language={language} />
            <button
              onClick={() => window.print()}
              className="flex items-center space-x-1.5 space-x-reverse px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition-all shadow-sm"
            >
              <Printer className="h-4 w-4" />
              <span>طباعة السند</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Official Military Document Container */}
        <div ref={documentFontRef} className="p-8 sm:p-12 text-slate-900 bg-white" id="official-document-print">
          {/* Official Republic Header */}
          <div className="text-center space-y-1 pb-4 border-b-2 border-slate-900">
            <p className="font-bold text-sm tracking-wide">الجمهورية الجزائرية الديمقراطية الشعبية</p>
            <p className="font-bold text-xs">وزارة الدفاع الوطني</p>
            <p className="font-bold text-xs">أركان الجيش الوطني الشعبي</p>
            <p className="font-black text-sm text-slate-900">{org?.institution_name || 'المدرسة العليا الحربية'}</p>
            <p className="text-xs font-bold text-slate-700">{org?.managing_service || 'مصلحة منظومات الإعلام الآلي والاتصال'}</p>
          </div>

          {/* Document Reference Banner */}
          <div className="my-6 p-4 rounded-xl border-2 border-slate-800 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block">النموذج الرسمي المعتمد (التعليمة 75300)</span>
              <h2 className="text-lg font-black text-slate-900 mt-0.5">{getDocTypeName(doc.type)}</h2>
              <p className="text-xs text-slate-600 mt-1 font-medium">{doc.title || 'سند تسيير ومحاسبة العتاد'}</p>
            </div>

            <div className="text-center sm:text-left font-mono border-r-2 sm:border-r-0 sm:border-l-2 border-slate-300 pr-4 sm:pr-0 sm:pl-4">
              <div className="text-xs text-slate-500 font-bold">رقم السند المحاسبي:</div>
              <div className="text-xl font-black text-slate-900 tracking-wider">{formatDocumentNumber(doc.number)}</div>
              <div className="text-xs text-slate-600 mt-1">تاريخ الإصدار: {formatDate(doc.issued_at)}</div>
            </div>
          </div>

          {/* Source and Target Units */}
          <div className="grid grid-cols-2 gap-4 mb-6 text-xs">
            <div className="p-3 rounded-lg border border-slate-300 bg-white">
              <span className="font-bold text-slate-500 block mb-1">الجهة / الوحدة الصادرة (المسلّمة):</span>
              <span className="font-bold text-slate-900 text-sm">{doc.source_unit_name || org?.unit_name || 'القيادة العامة'}</span>
            </div>
            <div className="p-3 rounded-lg border border-slate-300 bg-white">
              <span className="font-bold text-slate-500 block mb-1">الجهة / الوحدة المستقبلة (الحائزة):</span>
              <span className="font-bold text-slate-900 text-sm">{doc.target_unit_name || 'مصلحة العتاد والتجهيز'}</span>
            </div>
          </div>

          {/* Items Table */}
          <div className="overflow-x-auto rounded-lg border border-slate-400 mb-6">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-100 text-slate-900 font-black border-b border-slate-400">
                <tr>
                  <th className="py-2.5 px-3 w-12 text-center">الرقم</th>
                  <th className="py-2.5 px-3">رقم الجرد (C1)</th>
                  <th className="py-2.5 px-3">تعيين العتاد ومواصفاته الفنية</th>
                  <th className="py-2.5 px-3">العلامة والنموذج</th>
                  <th className="py-2.5 px-3">الرقم التسلسلي</th>
                  <th className="py-2.5 px-3 text-center w-16">الكمية</th>
                  <th className="py-2.5 px-3">ملاحظات الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {doc.items && doc.items.length > 0 ? (
                  doc.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 text-center font-mono font-bold">{idx + 1}</td>
                      <td className="py-2 px-3 font-mono font-bold text-slate-900">{it.inventory_number || it.registration_number || '—'}</td>
                      <td className="py-2 px-3 font-semibold">{it.designation || it.nomenclature || '—'}</td>
                      <td className="py-2 px-3 font-mono">{it.brand || ''} {it.model || ''}</td>
                      <td className="py-2 px-3 font-mono">{it.serial_number || '—'}</td>
                      <td className="py-2 px-3 text-center font-bold">{it.quantity_requested || it.quantity_delivered || 1}</td>
                      <td className="py-2 px-3 text-slate-600">{it.technical_state || (doc.type === 'C7' ? 'قيد التصليح' : 'وظيفي')}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="py-2 px-3 text-center font-mono font-bold">1</td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900">—</td>
                    <td className="py-2 px-3 font-semibold">{doc.title}</td>
                    <td className="py-2 px-3 font-mono">—</td>
                    <td className="py-2 px-3 font-mono">—</td>
                    <td className="py-2 px-3 text-center font-bold">1</td>
                    <td className="py-2 px-3 text-slate-600">مطابق للمواصفات</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Accounting Instruction Footnote */}
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[10px] text-slate-600 mb-8 leading-relaxed">
            <b>ملاحظة نظامية:</b> {getAccountingNotice(doc.type)}
          </div>

          {/* Official Signatures & Stamps Triad */}
          <div className="grid grid-cols-3 gap-6 pt-4 border-t-2 border-slate-900 text-center text-xs">
            {/* Remitter */}
            <div className="space-y-12">
              <div>
                <p className="font-bold text-slate-700">تأشيرة المحاسب المسلّم</p>
                <p className="text-[10px] text-slate-500">Le Comptable Remettant</p>
              </div>
              <div className="h-16 flex items-center justify-center font-bold text-slate-400 border border-dashed border-slate-300 rounded-lg">
                {doc.remitting_accountant_id ? (
                  <span className="text-emerald-700 text-xs flex items-center space-x-1 space-x-reverse font-bold">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>مؤشر رسمياً: {formatDate(doc.remitting_validated_at || doc.issued_at)}</span>
                  </span>
                ) : (
                  <span>(خاتم وإمضاء المسلّم)</span>
                )}
              </div>
            </div>

            {/* Receiver */}
            <div className="space-y-12">
              <div>
                <p className="font-bold text-slate-700">تأشيرة المحاسب المستلم</p>
                <p className="text-[10px] text-slate-500">Le Comptable Receveur</p>
              </div>
              <div className="h-16 flex items-center justify-center font-bold text-slate-400 border border-dashed border-slate-300 rounded-lg">
                {doc.receiving_accountant_id ? (
                  <span className="text-emerald-700 text-xs flex items-center space-x-1 space-x-reverse font-bold">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>مؤشر رسمياً: {formatDate(doc.receiving_validated_at || doc.issued_at)}</span>
                  </span>
                ) : (
                  <span>(خاتم وإمضاء المستلم)</span>
                )}
              </div>
            </div>

            {/* Authorizing Authority / Commander */}
            <div className="space-y-12">
              <div>
                <p className="font-bold text-slate-700">اعتماد قائد المصلحة / الأمر بالصرف</p>
                <p className="text-[10px] text-slate-500">Le Chef de Service / Ordonnateur</p>
              </div>
              <div className="h-16 flex items-center justify-center font-bold text-slate-400 border border-dashed border-slate-300 rounded-lg">
                <span>(الخاتم الرسمي والإمضاء)</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
