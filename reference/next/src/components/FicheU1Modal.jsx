'use client';

import React, { useState, useEffect } from 'react';
import { Printer, X, Shield, FileCheck, Building2, UserCheck, AlertCircle } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { getWarehouseDisplayName } from '@/lib/metadata-fields';
import { formatDate } from '@/lib/date-format';

export default function FicheU1Modal({ defaultUnitId, onClose }) {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const [units, setUnits] = useState([]);
  const [selectedUnitId, setSelectedUnitId] = useState(defaultUnitId || '');
  const [unitData, setUnitData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Initial load: get units list
  useEffect(() => {
    fetch('/api/equipment/fiche-u1')
      .then(res => res.json())
      .then(data => {
        if (data?.units) {
          setUnits(data.units);
          if (!selectedUnitId && data.units.length > 0) {
            setSelectedUnitId(data.units[0].id);
          }
        }
      })
      .catch(() => setError('تعذر جلب قائمة الوحدات'));
  }, []);

  // When selectedUnitId changes: fetch full equipment list for that unit
  useEffect(() => {
    if (!selectedUnitId) return;
    setLoading(true);
    fetch(`/api/equipment/fiche-u1?unitId=${selectedUnitId}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) throw new Error(data.error);
        setUnitData(data);
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, [selectedUnitId]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto" dir={direction}>
      <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl border border-slate-300 my-auto overflow-hidden">
        {/* Header toolbar */}
        <div className="bg-[#0f2744] text-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white shrink-0">
              <FileCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-black text-sm text-white">
                {isAr ? 'بطاقة الحيازة والعهدة (Fiche de Détenteur U1)' : 'Fiche de Détenteur U1 (Instruction 75300)'}
              </h3>
              <p className="text-xs text-slate-300">
                {isAr ? 'النموذج الرسمي المعتمد وفق التعليمة 75300' : 'Modèle officiel conforme à l’Instruction 75300'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Unit selector */}
            <select
              value={selectedUnitId}
              onChange={(e) => setSelectedUnitId(e.target.value)}
              className="bg-slate-800 text-white border border-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold outline-none"
            >
              {units.map(u => (
                <option key={u.id} value={u.id}>
                  {isAr ? u.name : (u.name_fr || u.name)} ({u.equipment_count} {isAr ? 'عتاد' : 'équip.'})
                </option>
              ))}
            </select>

            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all shadow-sm shrink-0"
            >
              <Printer className="h-4 w-4" />
              <span>{isAr ? 'طباعة بطاقة U1' : 'Imprimer U1'}</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              aria-label={isAr ? 'إغلاق' : 'Fermer'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Official Fiche U1 */}
        <div className="p-8 sm:p-12 text-slate-900 bg-white max-h-[78vh] overflow-y-auto" id="fiche-u1-sheet">
          {loading ? (
            <div className="p-12 text-center text-slate-500 font-bold">جاري إعداد بطاقة الحيازة...</div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">{error}</div>
          ) : unitData ? (
            <div>
              {/* Republic Header */}
              <div className="text-center space-y-1 pb-4 border-b-2 border-slate-900">
                <p className="font-bold text-sm tracking-wide">الجمهورية الجزائرية الديمقراطية الشعبية</p>
                <p className="font-bold text-xs">وزارة الدفاع الوطني</p>
                <p className="font-bold text-xs">أركان الجيش الوطني الشعبي</p>
                <p className="font-black text-sm text-slate-900">{unitData.org?.institution_name || 'المدرسة العليا الحربية'}</p>
                <p className="text-xs font-bold text-slate-700">{unitData.org?.managing_service || 'مصلحة منظومات الإعلام الآلي والاتصال'}</p>
              </div>

              {/* Title Banner */}
              <div className="my-6 p-4 rounded-xl border-2 border-slate-800 bg-slate-50 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                    التعليمة 75300 — نموذج U1
                  </span>
                  <h2 className="text-lg font-black text-slate-900">بطاقة حيازة وعهدة العتاد والتجهيزات الإعلامية</h2>
                  <p className="text-xs text-slate-600 font-medium">{"FICHE DE DÉTENTEUR D'ÉQUIPEMENTS ET MATÉRIELS INFORMATIQUES"}</p>
                </div>
                <div className="text-left font-mono">
                  <div className="text-xs font-bold text-slate-500">رمز الوحدة:</div>
                  <div className="text-lg font-black text-emerald-800">{unitData.unit?.code}</div>
                  <div className="text-[11px] text-slate-600">التاريخ: {formatDate(new Date())}</div>
                </div>
              </div>

              {/* Unit Info Box */}
              <div className="p-4 rounded-xl border border-slate-300 bg-slate-50 mb-6 text-xs flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-bold text-slate-500 block">المصلحة أو الوحدة الحائزة:</span>
                  <span className="font-black text-slate-900 text-sm">{unitData.unit?.name}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 block">المسؤول الحائز / الضابط المكلف:</span>
                  <span className="font-bold text-slate-900">المكلف بتسيير المصلحة</span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 block">مجموع التجهيزات الموضوعة تحت الحيازة:</span>
                  <span className="font-black text-emerald-700 text-sm">{unitData.totalCount} عتاد مسجل</span>
                </div>
              </div>

              {/* Equipment Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-400 mb-6">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100 text-slate-900 font-black border-b border-slate-400">
                    <tr>
                      <th className="py-2.5 px-3 w-10 text-center">الرقم</th>
                      <th className="py-2.5 px-3">رقم الجرد (C1)</th>
                      <th className="py-2.5 px-3">تعيين العتاد ومواصفاته</th>
                      <th className="py-2.5 px-3">الصنف</th>
                      <th className="py-2.5 px-3">العلامة والنموذج</th>
                      <th className="py-2.5 px-3">الرقم التسلسلي (S/N)</th>
                      <th className="py-2.5 px-3">مكان التواجد</th>
                      <th className="py-2.5 px-3 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {unitData.equipment && unitData.equipment.length > 0 ? (
                      unitData.equipment.map((eq, idx) => (
                        <tr key={eq.id}>
                          <td className="py-2 px-3 text-center font-mono font-bold">{idx + 1}</td>
                          <td className="py-2 px-3 font-mono font-bold text-slate-900">{eq.inventory_number}</td>
                          <td className="py-2 px-3 font-semibold">{eq.designation}</td>
                          <td className="py-2 px-3 text-slate-600">{isAr ? (eq.category_name_ar || eq.category_name) : (eq.category_name_fr || eq.category_name)}</td>
                          <td className="py-2 px-3 font-mono">{eq.brand || ''} {eq.model || ''}</td>
                          <td className="py-2 px-3 font-mono">{eq.serial_number || '—'}</td>
                          <td className="py-2 px-3 text-slate-600 font-semibold">{getWarehouseDisplayName(eq, language)}</td>
                          <td className="py-2 px-3 text-center">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              وظيفي
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-500 font-bold">
                          لا يوجد عتاد مسجل في حيازة هذه الوحدة حالياً
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Legal Custody Declaration */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-700 mb-8 leading-relaxed">
                <span className="font-bold text-slate-900 block mb-1">تعهد وإقرار بالمسؤولية:</span>
                أنا الممضي أسفله، أصرح باستلام وحيازة العتاد والتجهيزات الإعلامية المبينة في هذا الكشف كاملة وسليمة، وأتعهد بالمحافظة عليها وحسن استعمالها للأغراض المصلحية المخصصة لها دون سواها، وإشعار مصلحة منظومات الإعلام الآلي والاتصال فور حدوث أي طارئ أو عطل تقني أو طلب نقل.
              </div>

              {/* Signature Triad */}
              <div className="grid grid-cols-3 gap-6 pt-4 border-t-2 border-slate-900 text-center text-xs">
                <div className="space-y-12">
                  <div>
                    <p className="font-bold text-slate-800">توقيع الحائز المستلم (U1)</p>
                    <p className="text-[10px] text-slate-500">Le Détenteur Responsable</p>
                  </div>
                  <div className="h-14 flex items-center justify-center font-bold text-slate-400 border border-dashed border-slate-300 rounded-lg">
                    <span>(الرتبة، الاسم والتوقيع)</span>
                  </div>
                </div>

                <div className="space-y-12">
                  <div>
                    <p className="font-bold text-slate-800">أمين العتاد ومسير المخزن</p>
                    <p className="text-[10px] text-slate-500">Le Gestionnaire de Matériel</p>
                  </div>
                  <div className="h-14 flex items-center justify-center font-bold text-slate-400 border border-dashed border-slate-300 rounded-lg">
                    <span>(خاتم وتأشيرة المخزن)</span>
                  </div>
                </div>

                <div className="space-y-12">
                  <div>
                    <p className="font-bold text-slate-800">اعتماد رئيس المصلحة / الوحدة</p>
                    <p className="text-[10px] text-slate-500">Le Chef de Service</p>
                  </div>
                  <div className="h-14 flex items-center justify-center font-bold text-slate-400 border border-dashed border-slate-300 rounded-lg">
                    <span>(الخاتم الرسمي والإمضاء)</span>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
