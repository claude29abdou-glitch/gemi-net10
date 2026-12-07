'use client';

import React, { useState, useEffect } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { EQUIPMENT_COMPONENT_TYPES, getComponentTypeLabel, getDefaultCategoryForComponentType } from '@/lib/equipment-components';
import { getCategoryDisplayName } from '@/lib/metadata-fields';
import CategorySelectGroup from '@/components/CategorySelectGroup';
import { useLanguage } from '@/components/LanguageProvider';

const inputClass = 'w-full rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-950 outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-100';

function newComponent(isFr, categories = []) {
  const defCat = getDefaultCategoryForComponentType('OTHER', categories);
  return {
    id: crypto.randomUUID(),
    component_type: 'OTHER',
    category_id: defCat?.id || '',
    designation: isFr ? 'Autre Composant' : 'مكوّن آخر',
    brand: '',
    model: '',
    serial_number: '',
    notes: '',
  };
}

export default function EquipmentComponentsEditor({ value = [], onChange, compact = false, categories: initialCategories = [] }) {
  const { language } = useLanguage();
  const isFr = language === 'fr';

  const [categories, setCategories] = useState(initialCategories);

  useEffect(() => {
    if (initialCategories && initialCategories.length > 0) {
      setCategories(initialCategories);
    } else {
      fetch('/api/settings')
        .then((res) => res.json())
        .then((data) => {
          if (data?.categories) setCategories(data.categories);
        })
        .catch(() => {});
    }
  }, [initialCategories]);

  const update = (id, changes) => {
    onChange(value.map((component) => component.id === id ? { ...component, ...changes } : component));
  };

  const remove = (id) => onChange(value.filter((component) => component.id !== id));

  return (
    <section className="rounded-2xl border-2 border-teal-200 bg-teal-50/60 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-black text-slate-950">
            {isFr ? 'Composants du lot (avec N° de Série & Catégorie propre)' : 'مكوّنات الحزمة (مع الرقم التسلسلي والصنف الخاص)'}
          </h4>
          <p className="mt-1 text-xs font-semibold text-slate-600">
            {isFr
              ? 'Chaque élément (écran, unité centrale, périphérique) possède sa propre catégorie et son suivi individuel.'
              : 'كل عنصر (شاشة، وحدة مركزية، ملحق) يملك صنفه الخاص ورقمه التسلسلي للتتبع الفردي.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange([...value, newComponent(isFr, categories)])}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-3 py-2 text-xs font-black text-white hover:bg-teal-800"
        >
          <Plus className="h-4 w-4" />
          {isFr ? 'Ajouter un composant' : 'إضافة مكوّن'}
        </button>
      </div>

      {value.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-teal-300 bg-white p-4 text-center text-xs font-bold text-slate-600">
          {isFr
            ? 'Aucun composant séparé. Le numéro de série principal de l’équipement suffit.'
            : 'لا توجد مكوّنات مستقلة. يمكن الاكتفاء بالرقم التسلسلي الرئيسي للجهاز.'}
        </div>
      ) : (
        <div className="space-y-3">
          {value.map((component, index) => {
            const currentCatId = component.category_id || getDefaultCategoryForComponentType(component.component_type, categories)?.id || '';

            return (
              <article key={component.id || index} className="rounded-xl border-2 border-slate-300 bg-white p-3 shadow-sm">
                <div className={`grid gap-3 ${compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-6'}`}>
                  <label className="text-xs font-black text-slate-800">
                    {isFr ? 'Type de composant' : 'نوع المكوّن'}
                    <select
                      value={component.component_type || 'OTHER'}
                      onChange={(event) => {
                        const type = event.target.value;
                        const label = getComponentTypeLabel(type, language);
                        const autoCat = getDefaultCategoryForComponentType(type, categories);
                        update(component.id, {
                          component_type: type,
                          category_id: autoCat?.id || component.category_id,
                          designation: !component.designation || component.designation === 'مكوّن آخر' || component.designation === 'Autre Composant'
                            ? label : component.designation,
                        });
                      }}
                      className={`${inputClass} mt-1`}
                    >
                      {EQUIPMENT_COMPONENT_TYPES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {isFr ? item.label_fr : item.label_ar}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs font-black text-slate-800">
                    {isFr ? 'Catégorie propre' : 'الصنف الخاص'}
                    <select
                      value={currentCatId}
                      onChange={(event) => update(component.id, { category_id: event.target.value })}
                      className={`${inputClass} mt-1 font-bold text-teal-900 bg-teal-50/40`}
                    >
                      <option value="">{isFr ? 'Sélectionner la catégorie…' : 'اختر الصنف…'}</option>
                      <CategorySelectGroup categories={categories} language={language} isConsumable={false} />
                    </select>
                  </label>

                  <label className="text-xs font-black text-slate-800">
                    {isFr ? 'Désignation' : 'التسمية'}
                    <input
                      required
                      value={component.designation || ''}
                      onChange={(event) => update(component.id, { designation: event.target.value })}
                      className={`${inputClass} mt-1`}
                    />
                  </label>

                  <label className="text-xs font-black text-slate-800">
                    {isFr ? 'Marque' : 'العلامة'}
                    <input
                      value={component.brand || ''}
                      onChange={(event) => update(component.id, { brand: event.target.value })}
                      className={`${inputClass} mt-1`}
                    />
                  </label>

                  <label className="text-xs font-black text-slate-800">
                    {isFr ? 'Modèle' : 'النموذج'}
                    <input
                      value={component.model || ''}
                      onChange={(event) => update(component.id, { model: event.target.value })}
                      className={`${inputClass} mt-1`}
                    />
                  </label>

                  <div className="flex items-end gap-2">
                    <label className="min-w-0 flex-1 text-xs font-black text-slate-800">
                      {isFr ? 'N° Série' : 'الرقم التسلسلي'}
                      <input
                        value={component.serial_number || ''}
                        onChange={(event) => update(component.id, { serial_number: event.target.value })}
                        className={`${inputClass} mt-1 font-mono`}
                        dir="ltr"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => remove(component.id)}
                      className="mb-0.5 rounded-xl border-2 border-rose-300 bg-rose-50 p-2.5 text-rose-800 hover:bg-rose-100 cursor-pointer"
                      aria-label={isFr ? 'Supprimer le composant' : 'حذف المكوّن'}
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
