'use client';

import React from 'react';

export default function MetadataFields({ fields = [], value = {}, onChange, language = 'ar', compact = false }) {
  if (!fields.length) return null;
  const metadata = value && typeof value === 'object' ? value : {};

  return (
    <div className={`rounded-2xl border border-cyan-200 bg-cyan-50/60 ${compact ? 'p-3' : 'p-4'} space-y-3`}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h4 className="text-xs font-black text-cyan-950">
            {language === 'ar' ? 'الخصائص التقنية الخاصة بالصنف' : 'Caractéristiques propres à la catégorie'}
          </h4>
          <p className="mt-0.5 text-[10px] text-cyan-800">
            {language === 'ar' ? 'كل الحقول التالية اختيارية' : 'Tous les champs suivants sont facultatifs'}
          </p>
        </div>
        <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-cyan-800 border border-cyan-200">
          Metadata
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((item) => (
          <label key={item.key} className="block">
            <span className="mb-1 block text-[11px] font-bold text-slate-700">
              {language === 'ar' ? item.label_ar : (item.label_fr || item.label_ar)}
              {item.unit ? <span className="ms-1 font-normal text-slate-400">({item.unit})</span> : null}
            </span>
            <input
              type={item.type || 'text'}
              step={item.type === 'number' ? 'any' : undefined}
              min={item.type === 'number' ? '0' : undefined}
              value={metadata[item.key] ?? ''}
              onChange={(event) => onChange({ ...metadata, [item.key]: event.target.value })}
              className="w-full rounded-xl border border-cyan-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
              placeholder={language === 'ar' ? 'اختياري' : 'Facultatif'}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
