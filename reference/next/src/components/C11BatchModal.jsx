'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CopyPlus, Plus, PlusCircle, Sparkles, Trash2, X } from 'lucide-react';
import MetadataFields from '@/components/MetadataFields';
import CategorySelectGroup from '@/components/CategorySelectGroup';
import { useLanguage } from '@/components/LanguageProvider';
import {
  composeEquipmentDesignation,
  EQUIPMENT_METADATA_TEMPLATES,
  getCategoryDisplayName,
  getWarehouseDisplayName,
  metadataFieldsForCategory,
  parseJsonObject,
  suggestNextInventoryNumber,
} from '@/lib/metadata-fields';
import {
  componentTemplatesForProfile,
  defaultCompositionProfile,
  EQUIPMENT_COMPONENT_TYPES,
  EQUIPMENT_COMPOSITION_PROFILES,
  getComponentTypeLabel,
  getDefaultCategoryForComponentType,
  getProfileLabel,
  parseEquipmentComponents,
} from '@/lib/equipment-components';

const fieldClass = 'w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-950 outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100';
const labelClass = 'mb-1.5 block text-sm font-black text-slate-900';

function normalized(value) {
  return String(value || '').trim().toLocaleLowerCase('fr');
}

function supplierUnit(units) {
  return units.find((unit) => normalized(unit.code) === 'dcnsi')
    || units.find((unit) => normalized(`${unit.code} ${unit.name}`).includes('dcnsi'))
    || units.find((unit) => /ممون|خارجية|externe|supplier/i.test(`${unit.code} ${unit.name}`))
    || units.find((unit) => Number(unit.is_accounting_entity) === 1)
    || units[0];
}

function beneficiaryUnit(units, organization) {
  const supplierId = supplierUnit(units)?.id;
  const institutionNames = [
    organization?.institution_name,
    organization?.institution_name_ar,
    organization?.unit_name,
    organization?.unit_name_ar,
  ].map(normalized).filter(Boolean);
  return units.find((unit) => unit.id !== supplierId && institutionNames.some((name) => (
    normalized(unit.name).includes(name) || name.includes(normalized(unit.name))
  )))
    || units.find((unit) => unit.id !== supplierId && normalized(unit.code) === 'esg-hq')
    || units.find((unit) => unit.id !== supplierId && !unit.parent_id)
    || units.find((unit) => unit.id !== supplierId)
    || units[0];
}

function initialShared(form, units, locations, organization, preserveExistingUnits) {
  const defaultSupplier = supplierUnit(units);
  const defaultBeneficiary = beneficiaryUnit(units, organization);
  return {
    document_number: form.document_number || '',
    movement_order_number: form.movement_order_number || '',
    movement_order_date: form.movement_order_date || '',
    equipment_plan_year: form.equipment_plan_year || String(new Date().getFullYear()),
    document_date: form.document_date || new Date().toISOString().slice(0, 10),
    exit_voucher_number: form.exit_voucher_number || '',
    exit_voucher_date: form.exit_voucher_date || '',
    is_out_of_plan: Boolean(form.is_out_of_plan),
    accounting_unit_id: preserveExistingUnits && form.accounting_unit_id
      ? form.accounting_unit_id : (defaultSupplier?.id || ''),
    custodian_unit_id: preserveExistingUnits && form.custodian_unit_id
      ? form.custodian_unit_id : (defaultBeneficiary?.id || ''),
    location_id: form.location_id || locations[0]?.id || '',
    notes: form.notes || '',
  };
}

function initialDraft(form, categories, lang = 'ar') {
  const category = categories.find((item) => item.id === form.category_id) || categories[0];
  const savedTemplates = parseEquipmentComponents(form.components || form.components_json);
  const compositionProfile = savedTemplates.length ? 'CUSTOM' : defaultCompositionProfile(category);
  return {
    category_id: category?.id || '',
    brand: form.brand || '',
    model: form.model || '',
    designation: form.designation || composeEquipmentDesignation(category, form.brand, form.model),
    metadata: parseJsonObject(form.metadata),
    notes: form.notes || '',
    composition_profile: compositionProfile,
    component_templates: (savedTemplates.length
      ? savedTemplates.map((component) => ({ ...component, serial_number: '' }))
      : componentTemplatesForProfile(compositionProfile, form.brand, form.model, lang, categories)
    ).map((component) => ({ ...component, id: crypto.randomUUID() })),
  };
}

export default function C11BatchModal({
  categories,
  units,
  locations,
  catalogItems,
  initialForm,
  clonedSource,
  organization,
  submitting,
  onClose,
  onSubmit,
}) {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const [shared, setShared] = useState(() => initialShared(
    initialForm, units, locations, organization, Boolean(clonedSource),
  ));
  const [draft, setDraft] = useState(() => initialDraft(initialForm, categories, language));
  const [quantity, setQuantity] = useState(1);
  const [groups, setGroups] = useState([]);
  const [copyTemplateDocument, setCopyTemplateDocument] = useState(true);
  const [manualDesignation, setManualDesignation] = useState(Boolean(initialForm.designation));
  const [error, setError] = useState('');

  useEffect(() => {
    if (!units.length) return;
    setShared((current) => ({
      ...current,
      accounting_unit_id: current.accounting_unit_id || supplierUnit(units)?.id || '',
      custodian_unit_id: current.custodian_unit_id || beneficiaryUnit(units, organization)?.id || '',
      location_id: current.location_id || locations[0]?.id || '',
    }));
    setDraft((current) => current.category_id ? current : initialDraft(initialForm, categories, language));
  }, [categories, initialForm, locations, organization, units, language]);

  const draftCategory = categories.find((item) => item.id === draft.category_id);
  const draftMetadataFields = metadataFieldsForCategory(draftCategory, EQUIPMENT_METADATA_TEMPLATES);
  const totalItems = groups.reduce((sum, group) => sum + group.units.length, 0);

  const inventoryYear = useMemo(() => {
    const value = shared.document_date?.slice(0, 4);
    return /^\d{4}$/.test(value || '') ? value : String(new Date().getFullYear());
  }, [shared.document_date]);

  const recomposeDesignation = (nextDraft = draft) => {
    const category = categories.find((item) => item.id === nextDraft.category_id);
    return composeEquipmentDesignation(category, nextDraft.brand, nextDraft.model);
  };

  const updateDraftIdentity = (changes) => {
    setDraft((current) => {
      const next = { ...current, ...changes };
      next.component_templates = current.component_templates.map((component) => (
        component.component_type === 'SYSTEM_UNIT' ? {
          ...component,
          ...(changes.brand !== undefined && (!component.brand || component.brand === current.brand)
            ? { brand: changes.brand } : {}),
          ...(changes.model !== undefined && (!component.model || component.model === current.model)
            ? { model: changes.model } : {}),
        } : component
      ));
      if (!manualDesignation) next.designation = recomposeDesignation(next);
      return next;
    });
  };

  const updateMovementOrderNumber = (value) => {
    setShared((current) => ({
      ...current,
      movement_order_number: value,
      exit_voucher_number: !current.exit_voucher_number
        || current.exit_voucher_number === current.movement_order_number
        ? value
        : current.exit_voucher_number,
    }));
  };

  const nextInventoryNumbers = (count) => {
    const used = [
      ...catalogItems.map((item) => item.inventory_number),
      ...groups.flatMap((group) => group.units.map((item) => item.inventory_number)),
    ];
    const numbers = [];
    let cursor = `INV-${inventoryYear}-0000`;
    for (let index = 0; index < count; index += 1) {
      cursor = suggestNextInventoryNumber(cursor, [...used, ...numbers]);
      numbers.push(cursor);
    }
    return numbers;
  };

  const addGroup = () => {
    const count = Math.min(200, Math.max(1, Math.floor(Number(quantity) || 1)));
    if (!draft.category_id) {
      setError('اختر صنف العتاد قبل إضافة المجموعة.');
      return;
    }
    const designation = draft.designation.trim() || recomposeDesignation(draft);
    if (!designation) {
      setError('أدخل العلامة أو النموذج أو تسمية العتاد.');
      return;
    }
    const numbers = nextInventoryNumbers(count);
    const componentTemplates = draft.component_templates.map((component) => ({
      ...component,
      id: component.id || crypto.randomUUID(),
      serialPaste: '',
    }));
    setGroups((current) => [...current, {
      id: crypto.randomUUID(),
      ...draft,
      designation,
      metadata: { ...draft.metadata },
      serialPaste: '',
      component_templates: componentTemplates,
      units: numbers.map((inventoryNumber) => ({
        id: crypto.randomUUID(),
        inventory_number: inventoryNumber,
        serial_number: '',
        components: componentTemplates.map((component) => ({
          id: crypto.randomUUID(),
          template_id: component.id,
          serial_number: '',
        })),
      })),
    }]);
    setError('');
  };

  const updateGroup = (groupId, changes) => {
    setGroups((current) => current.map((group) => group.id === groupId ? { ...group, ...changes } : group));
  };

  const updateUnit = (groupId, unitId, changes) => {
    setGroups((current) => current.map((group) => group.id === groupId ? {
      ...group,
      units: group.units.map((unit) => unit.id === unitId ? { ...unit, ...changes } : unit),
    } : group));
  };

  const updateGroupComponent = (groupId, componentId, changes) => {
    setGroups((current) => current.map((group) => group.id === groupId ? {
      ...group,
      component_templates: group.component_templates.map((component) => (
        component.id === componentId ? { ...component, ...changes } : component
      )),
    } : group));
  };

  const addGroupComponent = (groupId) => {
    const componentId = crypto.randomUUID();
    const defCat = getDefaultCategoryForComponentType('OTHER', categories);
    setGroups((current) => current.map((group) => group.id === groupId ? {
      ...group,
      component_templates: [...group.component_templates, {
        id: componentId,
        component_type: 'OTHER',
        category_id: defCat?.id || '',
        designation: isAr ? 'مكوّن آخر' : 'Autre composant',
        brand: '',
        model: '',
        notes: '',
        serialPaste: '',
      }],
      units: group.units.map((unit) => ({
        ...unit,
        components: [...(unit.components || []), {
          id: crypto.randomUUID(),
          template_id: componentId,
          serial_number: '',
        }],
      })),
    } : group));
  };

  const removeGroupComponent = (groupId, componentId) => {
    setGroups((current) => current.map((group) => group.id === groupId ? {
      ...group,
      component_templates: group.component_templates.filter((component) => component.id !== componentId),
      units: group.units.map((unit) => ({
        ...unit,
        components: (unit.components || []).filter((component) => component.template_id !== componentId),
      })),
    } : group));
  };

  const updateUnitComponent = (groupId, unitId, componentId, serialNumber) => {
    setGroups((current) => current.map((group) => group.id === groupId ? {
      ...group,
      units: group.units.map((unit) => unit.id === unitId ? {
        ...unit,
        components: (unit.components || []).map((component) => (
          component.template_id === componentId ? { ...component, serial_number: serialNumber } : component
        )),
      } : unit),
    } : group));
  };

  const applySerialPaste = (group) => {
    const serials = group.serialPaste.split(/[\n;\t]+/).map((value) => value.trim()).filter(Boolean);
    updateGroup(group.id, {
      units: group.units.map((unit, index) => ({ ...unit, serial_number: serials[index] || unit.serial_number })),
    });
  };

  const applyComponentSerialPaste = (group, componentTemplate) => {
    const serials = String(componentTemplate.serialPaste || '').split(/[\n;\t]+/)
      .map((value) => value.trim()).filter(Boolean);
    setGroups((current) => current.map((item) => item.id === group.id ? {
      ...item,
      units: item.units.map((unit, index) => ({
        ...unit,
        components: (unit.components || []).map((component) => component.template_id === componentTemplate.id
          ? { ...component, serial_number: serials[index] || component.serial_number }
          : component),
      })),
    } : item));
  };

  const selectTemplate = (equipmentId) => {
    const equipment = catalogItems.find((item) => item.id === equipmentId);
    if (!equipment) return;
    const savedComponents = parseEquipmentComponents(equipment.components_json);
    const compositionProfile = savedComponents.length ? 'CUSTOM' : defaultCompositionProfile(equipment);
    setDraft({
      category_id: equipment.category_id || categories[0]?.id || '',
      brand: equipment.brand || '',
      model: equipment.model || '',
      designation: equipment.designation || '',
      metadata: parseJsonObject(equipment.metadata_json),
      notes: equipment.notes || '',
      composition_profile: compositionProfile,
      component_templates: (savedComponents.length
        ? savedComponents.map((component) => ({ ...component, serial_number: '' }))
        : componentTemplatesForProfile(compositionProfile, equipment.brand, equipment.model)
      ).map((component) => ({ ...component, id: crypto.randomUUID() })),
    });
    setManualDesignation(true);
    if (copyTemplateDocument) {
      setShared((current) => ({
        ...current,
        movement_order_number: equipment.c11_movement_order_number || current.movement_order_number,
        movement_order_date: equipment.c11_movement_order_date || current.movement_order_date,
        equipment_plan_year: equipment.c11_equipment_plan_year || current.equipment_plan_year,
        document_date: equipment.c11_date?.slice(0, 10) || current.document_date,
        exit_voucher_number: equipment.c11_exit_voucher_number || current.exit_voucher_number,
        exit_voucher_date: equipment.c11_exit_voucher_date || current.exit_voucher_date,
        is_out_of_plan: Boolean(equipment.c11_is_out_of_plan),
      }));
    }
  };

  const submitBatch = (event) => {
    event.preventDefault();
    if (groups.length === 0) {
      setError(isAr ? 'أضف مجموعة عتاد واحدة على الأقل قبل الحفظ.' : 'Ajoutez au moins un groupe d’équipements avant d’enregistrer.');
      return;
    }
    const flattened = groups.flatMap((group) => group.units.map((unit) => ({
      inventory_number: unit.inventory_number.trim(),
      serial_number: unit.serial_number.trim(),
      category_id: group.category_id,
      brand: group.brand,
      model: group.model,
      designation: group.designation,
      metadata: group.metadata,
      notes: group.notes,
      components: group.component_templates.map((template) => ({
        component_type: template.component_type,
        category_id: template.category_id || getDefaultCategoryForComponentType(template.component_type, categories)?.id || null,
        designation: template.designation,
        brand: template.brand,
        model: template.model,
        notes: template.notes,
        serial_number: (unit.components || []).find((component) => component.template_id === template.id)?.serial_number?.trim() || '',
      })),
    })));
    if (flattened.some((item) => !item.inventory_number)) {
      setError(isAr ? 'رقم الجرد مطلوب لكل جهاز.' : 'Le numéro d’inventaire est requis pour chaque équipement.');
      return;
    }
    const normalizedInventories = flattened.map((item) => item.inventory_number.toUpperCase());
    if (new Set(normalizedInventories).size !== normalizedInventories.length) {
      setError(isAr ? 'يوجد رقم جرد مكرر داخل القائمة.' : 'Un numéro d’inventaire en double a été détecté dans la liste.');
      return;
    }
    const serials = flattened.flatMap((item) => [
      item.serial_number,
      ...item.components.map((component) => component.serial_number),
    ]).map((serial) => serial.toUpperCase()).filter(Boolean);
    if (new Set(serials).size !== serials.length) {
      setError(isAr ? 'يوجد رقم تسلسلي مكرر بين الأجهزة أو مكوّناتها داخل القائمة.' : 'Un numéro de série en double a été détecté dans la liste.');
      return;
    }
    setError('');
    onSubmit({ ...shared, items: flattened });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:p-4" dir={direction}>
      <form onSubmit={submitBatch} className="flex max-h-[96vh] w-[96vw] max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-100 shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-4 bg-slate-950 px-5 py-4 text-white sm:px-7">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-teal-500 text-slate-950"><PlusCircle className="h-6 w-6" /></span>
            <div>
              <h2 className="text-lg font-black sm:text-xl">{isAr ? 'إدخال جماعي للعتاد بسند C11 واحد' : 'Entrée groupée de matériel (Bordereau C11 unique)'}</h2>
              <p className="mt-1 text-sm font-semibold text-slate-300">{isAr ? 'أدخل بيانات السند مرة واحدة، ثم أضف أي عدد من أصناف العتاد والأجهزة.' : 'Saisissez les données du bordereau une seule fois, puis ajoutez les équipements et composants.'}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-300 hover:bg-slate-800 hover:text-white" aria-label={isAr ? 'إغلاق' : 'Fermer'}><X className="h-6 w-6" /></button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {clonedSource && (
            <div className="flex items-center gap-3 rounded-xl border-2 border-blue-300 bg-blue-50 p-3 text-sm font-bold text-blue-950">
              <CopyPlus className="h-5 w-5 shrink-0 text-blue-700" />
              {isAr ? `تم تحميل مواصفات ${clonedSource.inventory_number} كقالب للمجموعة الجديدة.` : `Spécifications de ${clonedSource.inventory_number} chargées comme modèle.`}
            </div>
          )}

          <section className="rounded-2xl border-2 border-slate-300 bg-white p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-3 border-b-2 border-slate-200 pb-3">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-sm font-black text-white">1</span>
              <div><h3 className="text-base font-black text-slate-950">{isAr ? 'بيانات السند المشتركة' : 'Données communes du bordereau'}</h3><p className="text-sm font-medium text-slate-600">{isAr ? 'تطبق هذه البيانات على جميع الأجهزة المضافة أدناه.' : 'Ces informations s’appliquent à tous les équipements ci-dessous.'}</p></div>
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <label><span className={labelClass}>{isAr ? 'رقم C11' : 'N° C11'}</span><input value={shared.document_number} onChange={(event) => setShared({ ...shared, document_number: event.target.value })} placeholder={isAr ? 'تلقائي عند تركه فارغًا' : 'Automatique si laissé vide'} className={`${fieldClass} font-mono`} /></label>
              <label><span className={labelClass}>{isAr ? 'تاريخ C11 / الاستلام' : 'Date C11 / Réception'}</span><input type="date" required value={shared.document_date} onChange={(event) => setShared({ ...shared, document_date: event.target.value })} className={fieldClass} /></label>
              <label><span className={labelClass}>{isAr ? 'سنة مخطط التجهيز' : 'Année du plan d’équipement'}</span><input value={shared.equipment_plan_year} onChange={(event) => setShared({ ...shared, equipment_plan_year: event.target.value })} className={`${fieldClass} font-mono`} /></label>
              <label className="flex items-center gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-sm font-black text-amber-950"><input type="checkbox" checked={shared.is_out_of_plan} onChange={(event) => setShared({ ...shared, is_out_of_plan: event.target.checked, movement_order_number: event.target.checked ? '' : shared.movement_order_number, movement_order_date: event.target.checked ? '' : shared.movement_order_date })} className="h-5 w-5 accent-amber-700" />{isAr ? 'خارج المخطط وبدون O.M' : 'Hors plan et sans O.M'}</label>
              {!shared.is_out_of_plan && <><label><span className={labelClass}>{isAr ? 'رقم أمر التحرك O.M' : 'N° Ordre de mouvement O.M'}</span><input value={shared.movement_order_number} onChange={(event) => updateMovementOrderNumber(event.target.value)} className={`${fieldClass} font-mono`} /></label><label><span className={labelClass}>{isAr ? 'تاريخ أمر التحرك' : 'Date de l’O.M'}</span><input type="date" value={shared.movement_order_date} onChange={(event) => setShared({ ...shared, movement_order_date: event.target.value })} className={fieldClass} /></label></>}
              <label><span className={labelClass}>{isAr ? 'رقم سند الخروج' : 'N° Bon de sortie'}</span><input value={shared.exit_voucher_number} onChange={(event) => setShared({ ...shared, exit_voucher_number: event.target.value })} className={`${fieldClass} font-mono`} /><small className="mt-1 block text-xs font-bold text-slate-600">{isAr ? 'يُنسخ من O.M تلقائيًا ويمكن تعديله يدويًا.' : 'Copié depuis l’O.M, modifiable manuellement.'}</small></label>
              <label><span className={labelClass}>{isAr ? 'تاريخ سند الخروج' : 'Date du bon de sortie'}</span><input type="date" value={shared.exit_voucher_date} onChange={(event) => setShared({ ...shared, exit_voucher_date: event.target.value })} className={fieldClass} /></label>
              <label><span className={labelClass}>{isAr ? 'الوحدة الممونة (جهة خارجية)' : 'Structure fournisseuse (externe)'}</span><select required value={shared.accounting_unit_id} onChange={(event) => setShared({ ...shared, accounting_unit_id: event.target.value })} className={fieldClass}>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.code ? `${unit.code} — ` : ''}{(!isAr && unit.name_fr) ? unit.name_fr : unit.name}</option>)}</select><small className="mt-1 block text-xs font-bold text-slate-600">{isAr ? 'تُختار DCNSI افتراضيًا ويمكن تغييرها.' : 'DCNSI sélectionnée par défaut.'}</small></label>
              <label><span className={labelClass}>{isAr ? 'الوحدة المستفيدة (مؤسستنا)' : 'Structure bénéficiaire'}</span><select required value={shared.custodian_unit_id} onChange={(event) => setShared({ ...shared, custodian_unit_id: event.target.value })} className={fieldClass}>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.code ? `${unit.code} — ` : ''}{(!isAr && unit.name_fr) ? unit.name_fr : unit.name}</option>)}</select><small className="mt-1 block text-xs font-bold text-slate-600">{isAr ? 'تُختار المؤسسة افتراضيًا ويمكن تغييرها.' : 'L’établissement est sélectionné par défaut.'}</small></label>
              <label className="md:col-span-2"><span className={labelClass}>{isAr ? 'المخزن المستلم' : 'Magasin récepteur'}</span><select required value={shared.location_id} onChange={(event) => setShared({ ...shared, location_id: event.target.value })} className={fieldClass}><option value="">{isAr ? 'اختر المخزن' : 'Sélectionner le magasin'}</option>{locations.map((location) => <option key={location.id} value={location.id}>{getWarehouseDisplayName(location, language)}</option>)}</select></label>
            </div>
          </section>

          <section className="rounded-2xl border-2 border-teal-700 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-4 flex items-center gap-3 border-b-2 border-teal-100 pb-3">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-teal-700 text-sm font-black text-white">2</span>
              <div><h3 className="text-base font-black text-slate-950">{isAr ? 'إضافة مجموعة عتاد' : 'Ajouter un groupe de matériel'}</h3><p className="text-sm font-medium text-slate-600">{isAr ? 'أدخل المواصفات المشتركة وحدد الكمية؛ ستُنشأ أسطر مستقلة لكل جهاز.' : 'Saisissez les spécifications et la quantité ; des lignes individuelles seront générées.'}</p></div>
            </div>

            <div className="mb-4 rounded-xl border-2 border-blue-200 bg-blue-50 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label className="text-sm font-black text-blue-950">{isAr ? 'استعمال عتاد مسجل كقالب مواصفات' : 'Utiliser un équipement existant comme modèle'}</label>
                <label className="flex items-center gap-2 text-sm font-bold text-blue-950"><input type="checkbox" checked={copyTemplateDocument} onChange={(event) => setCopyTemplateDocument(event.target.checked)} className="h-4 w-4 accent-blue-700" />{isAr ? 'نسخ بيانات السند أيضًا' : 'Copier aussi les données du bordereau'}</label>
              </div>
              <select defaultValue="" onChange={(event) => { selectTemplate(event.target.value); event.target.value = ''; }} className={fieldClass}><option value="">{isAr ? 'اختر قالبًا عند الحاجة…' : 'Choisir un modèle si besoin…'}</option>{catalogItems.map((item) => <option key={item.id} value={item.id}>{item.inventory_number} — {item.designation}</option>)}</select>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
              <label><span className={labelClass}>{isAr ? 'الصنف *' : 'Catégorie *'}</span><select required value={draft.category_id} onChange={(event) => { const category = categories.find((item) => item.id === event.target.value); const profile = defaultCompositionProfile(category); const next = { ...draft, category_id: event.target.value, metadata: {}, composition_profile: profile, component_templates: componentTemplatesForProfile(profile, draft.brand, draft.model, language, categories).map((component) => ({ ...component, id: crypto.randomUUID() })) }; if (!manualDesignation) next.designation = recomposeDesignation(next); setDraft(next); }} className={fieldClass}><CategorySelectGroup categories={categories} language={language} isConsumable={false} /></select></label>
              <label><span className={labelClass}>{isAr ? 'تركيبة العتاد' : 'Composition du lot'}</span><select value={draft.composition_profile} onChange={(event) => { const profile = event.target.value; setDraft({ ...draft, composition_profile: profile, component_templates: componentTemplatesForProfile(profile, draft.brand, draft.model, language, categories).map((component) => ({ ...component, id: crypto.randomUUID() })) }); }} className={fieldClass}>{EQUIPMENT_COMPOSITION_PROFILES.map((profile) => <option key={profile.value} value={profile.value}>{getProfileLabel(profile.value, language)}</option>)}</select></label>
              <label><span className={labelClass}>{isAr ? 'العلامة التجارية' : 'Marque'}</span><input value={draft.brand} onChange={(event) => updateDraftIdentity({ brand: event.target.value })} placeholder="HP / LG / Dell" className={fieldClass} /></label>
              <label><span className={labelClass}>{isAr ? 'النموذج / الطراز' : 'Modèle / Série'}</span><input value={draft.model} onChange={(event) => updateDraftIdentity({ model: event.target.value })} className={fieldClass} /></label>
              <label><span className={labelClass}>{isAr ? 'الكمية *' : 'Quantité *'}</span><input type="number" min="1" max="200" required value={quantity} onChange={(event) => setQuantity(event.target.value)} className={`${fieldClass} text-center text-lg`} /></label>
              <div className="flex items-end"><button type="button" onClick={addGroup} className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-black text-white shadow hover:bg-teal-800"><Plus className="h-5 w-5" />{isAr ? 'إضافة المجموعة' : 'Ajouter le groupe'}</button></div>
              <label className="md:col-span-2 xl:col-span-6"><span className={`${labelClass} flex items-center justify-between`}>{isAr ? 'تسمية العتاد *' : 'Désignation *'} <button type="button" onClick={() => { setDraft((current) => ({ ...current, designation: recomposeDesignation(current) })); setManualDesignation(false); }} className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-black text-teal-900"><Sparkles className="h-3.5 w-3.5" />{isAr ? 'تركيب تلقائي' : 'Composition auto'}</button></span><input required value={draft.designation} onChange={(event) => { setManualDesignation(true); setDraft({ ...draft, designation: event.target.value }); }} className={fieldClass} /></label>
            </div>
            <p className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs font-bold text-teal-950">
              {isAr ? 'الحاسوب المكتبي الكامل يُنشأ افتراضيًا بوحدة مركزية وشاشة ولوحة مفاتيح وفأرة وقرص تخزين، ولكل مكوّن صنفه الخاص المسجل. ويمكن تعديل هذه المكوّنات وأصنافها بعد إضافة المجموعة.' : 'Un PC de bureau complet comprend par défaut unité centrale, écran, clavier, souris et stockage avec leurs catégories respectives. Vous pouvez modifier ces composants et leurs catégories après l’ajout.'}
            </p>
            {draftMetadataFields.length > 0 && <div className="mt-4 rounded-xl border-2 border-cyan-200 bg-cyan-50 p-4 [&_label]:text-sm [&_input]:text-sm [&_select]:text-sm"><MetadataFields fields={draftMetadataFields} value={draft.metadata} onChange={(metadata) => setDraft({ ...draft, metadata })} language={language} /></div>}
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-sm font-black text-white">3</span><div><h3 className="text-base font-black text-slate-950">{isAr ? 'الأجهزة الجاهزة للحفظ' : 'Équipements prêts à enregistrer'}</h3><p className="text-sm font-medium text-slate-600">{isAr ? 'رقم الجرد آلي وقابل للتعديل، ولكل جهاز رقم تسلسلي مستقل.' : 'N° d’inventaire automatique et modifiable, S/N individuel par équipement.'}</p></div></div>
              <span className="rounded-full bg-slate-900 px-4 py-2 text-sm font-black text-white">{totalItems} {isAr ? 'جهاز' : 'équipement(s)'}</span>
            </div>

            {groups.length === 0 ? <div className="rounded-2xl border-2 border-dashed border-slate-400 bg-white p-10 text-center text-base font-bold text-slate-600">{isAr ? 'لم تُضف أي مجموعة بعد.' : 'Aucun groupe ajouté pour le moment.'}</div> : groups.map((group, groupIndex) => {
              const category = categories.find((item) => item.id === group.category_id);
              return <article key={group.id} className="overflow-hidden rounded-2xl border-2 border-slate-300 bg-white shadow-sm">
                <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 px-4 py-3 text-white">
                  <div><h4 className="text-base font-black">{isAr ? `المجموعة ${groupIndex + 1}: ${group.designation}` : `Groupe ${groupIndex + 1} : ${group.designation}`}</h4><p className="mt-0.5 text-sm font-semibold text-slate-300">{getCategoryDisplayName(category, language)} · {group.brand} {group.model} · {group.units.length} {isAr ? 'جهاز' : 'équipement(s)'}</p></div>
                  <button type="button" onClick={() => setGroups((current) => current.filter((item) => item.id !== group.id))} className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3 py-2 text-sm font-black text-white hover:bg-rose-700"><Trash2 className="h-4 w-4" />{isAr ? 'حذف المجموعة' : 'Supprimer le groupe'}</button>
                </header>
                <div className="border-b-2 border-slate-200 bg-slate-50 p-4">
                  <label className={labelClass}>{isAr ? 'لصق جماعي للأرقام التسلسلية الرئيسية (سطر لكل جهاز)' : 'Collage groupé des N° de série principaux (1 ligne par appareil)'}</label>
                  <div className="flex flex-col gap-2 sm:flex-row"><textarea value={group.serialPaste} onChange={(event) => updateGroup(group.id, { serialPaste: event.target.value })} rows="2" placeholder={'SN-001\nSN-002\nSN-003'} className={`${fieldClass} min-h-20 flex-1 font-mono`} /><button type="button" onClick={() => applySerialPaste(group)} className="rounded-xl bg-blue-700 px-5 py-2 text-sm font-black text-white hover:bg-blue-800">{isAr ? 'توزيع على الأسطر' : 'Distribuer sur les lignes'}</button></div>
                </div>
                <div className="border-b-2 border-teal-200 bg-teal-50/70 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div><h5 className="text-sm font-black text-slate-950">{isAr ? 'تركيبة كل جهاز في هذه المجموعة' : 'Composants de chaque appareil dans ce groupe'}</h5><p className="mt-1 text-xs font-bold text-slate-600">{isAr ? 'العلامة والنموذج والصنف مشتركان، أما الرقم التسلسلي فيُدخل لكل جهاز أدناه أو يُلصق جماعيًا.' : 'Marque, modèle et catégorie propre partagés ; les numéros de série sont saisis par appareil ou collés.'}</p></div>
                    <button type="button" onClick={() => addGroupComponent(group.id)} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-3 py-2 text-xs font-black text-white hover:bg-teal-800"><Plus className="h-4 w-4" />{isAr ? 'إضافة مكوّن' : 'Ajouter un composant'}</button>
                  </div>
                  {group.component_templates.length === 0 ? <div className="rounded-xl border-2 border-dashed border-teal-300 bg-white p-4 text-center text-xs font-bold text-slate-600">{isAr ? 'جهاز مستقل: لا توجد مكوّنات فرعية، ويمكن إضافة أي مكوّن عند الحاجة.' : 'Matériel unitaire : aucun sous-composant. Vous pouvez en ajouter si nécessaire.'}</div> : <div className="space-y-3">{group.component_templates.map((component) => <article key={component.id} className="rounded-xl border-2 border-teal-200 bg-white p-3">
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1.2fr_1.2fr_1fr_1fr_auto]">
                      <label><span className={labelClass}>{isAr ? 'نوع المكوّن' : 'Type de composant'}</span><select value={component.component_type} onChange={(event) => { const option = EQUIPMENT_COMPONENT_TYPES.find((item) => item.value === event.target.value); const autoCat = getDefaultCategoryForComponentType(event.target.value, categories); updateGroupComponent(group.id, component.id, { component_type: event.target.value, category_id: autoCat?.id || component.category_id, designation: component.designation === 'مكوّن آخر' || component.designation === 'Autre composant' ? getComponentTypeLabel(option?.value, language) : component.designation }); }} className={fieldClass}>{EQUIPMENT_COMPONENT_TYPES.map((item) => <option key={item.value} value={item.value}>{getComponentTypeLabel(item.value, language)}</option>)}</select></label>
                      <label><span className={labelClass}>{isAr ? 'الصنف الخاص' : 'Catégorie propre'}</span><select value={component.category_id || getDefaultCategoryForComponentType(component.component_type, categories)?.id || ''} onChange={(event) => updateGroupComponent(group.id, component.id, { category_id: event.target.value })} className={`${fieldClass} font-bold text-teal-900 bg-teal-50/40`}><option value="">{isAr ? 'اختر الصنف…' : 'Sélectionner la catégorie…'}</option><CategorySelectGroup categories={categories} language={language} isConsumable={false} /></select></label>
                      <label><span className={labelClass}>{isAr ? 'التسمية' : 'Désignation'}</span><input required value={component.designation} onChange={(event) => updateGroupComponent(group.id, component.id, { designation: event.target.value })} className={fieldClass} /></label>
                      <label><span className={labelClass}>{isAr ? 'العلامة' : 'Marque'}</span><input value={component.brand || ''} onChange={(event) => updateGroupComponent(group.id, component.id, { brand: event.target.value })} className={fieldClass} /></label>
                      <label><span className={labelClass}>{isAr ? 'النموذج' : 'Modèle'}</span><input value={component.model || ''} onChange={(event) => updateGroupComponent(group.id, component.id, { model: event.target.value })} className={fieldClass} /></label>
                      <button type="button" onClick={() => removeGroupComponent(group.id, component.id)} className="self-end rounded-xl border-2 border-rose-300 bg-rose-50 p-2.5 text-rose-800 hover:bg-rose-100 cursor-pointer" aria-label={isAr ? 'حذف المكوّن' : 'Supprimer le composant'}><Trash2 className="h-5 w-5" /></button>
                    </div>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row"><textarea value={component.serialPaste || ''} onChange={(event) => updateGroupComponent(group.id, component.id, { serialPaste: event.target.value })} rows="2" placeholder={isAr ? `ألصق أرقام ${component.designation} هنا، سطر لكل جهاز` : `Collez les numéros de série de ${component.designation} ici (1 ligne / équipement)`} className={`${fieldClass} min-h-16 flex-1 font-mono`} /><button type="button" onClick={() => applyComponentSerialPaste(group, component)} className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-black text-white hover:bg-slate-900">{isAr ? 'توزيع أرقام المكوّن' : 'Distribuer les S/N'}</button></div>
                  </article>)}</div>}
                </div>
                <div className="divide-y-2 divide-slate-100">
                  {group.units.map((unit, unitIndex) => <article key={unit.id} className="p-3">
                    <div className="grid items-end gap-3 sm:grid-cols-[3rem_minmax(12rem,1fr)_minmax(12rem,1fr)_auto]">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-slate-200 text-sm font-black text-slate-900">{unitIndex + 1}</span>
                      <label><span className={labelClass}>{isAr ? 'رقم الجرد (آلي وقابل للتعديل)' : 'N° Inventaire (auto/modifiable)'}</span><input required value={unit.inventory_number} onChange={(event) => updateUnit(group.id, unit.id, { inventory_number: event.target.value.toUpperCase() })} className={`${fieldClass} font-mono`} dir="ltr" /></label>
                      <label><span className={labelClass}>{isAr ? 'الرقم التسلسلي الرئيسي (اختياري)' : 'N° de série principal (optionnel)'}</span><input value={unit.serial_number} onChange={(event) => updateUnit(group.id, unit.id, { serial_number: event.target.value })} placeholder={isAr ? 'للجهاز المستقل أو All-in-One' : 'Pour unité centrale ou All-in-One'} className={`${fieldClass} font-mono`} dir="ltr" /></label>
                      <button type="button" onClick={() => updateGroup(group.id, { units: group.units.filter((item) => item.id !== unit.id) })} className="mb-0.5 rounded-xl border-2 border-rose-300 bg-rose-50 p-2.5 text-rose-800 hover:bg-rose-100" aria-label={isAr ? 'حذف الجهاز' : 'Supprimer l’équipement'}><Trash2 className="h-5 w-5" /></button>
                    </div>
                    {group.component_templates.length > 0 && <div className="mt-3 grid gap-3 rounded-xl border-2 border-slate-200 bg-slate-50 p-3 md:grid-cols-2 xl:grid-cols-3">{group.component_templates.map((component) => {
                      const unitComponent = (unit.components || []).find((item) => item.template_id === component.id);
                      return <label key={component.id}><span className={labelClass}>S/N — {component.designation}</span><input value={unitComponent?.serial_number || ''} onChange={(event) => updateUnitComponent(group.id, unit.id, component.id, event.target.value)} className={`${fieldClass} font-mono`} dir="ltr" /></label>;
                    })}</div>}
                  </article>)}
                </div>
              </article>;
            })}
          </section>

          {error && <div className="rounded-xl border-2 border-rose-400 bg-rose-50 p-4 text-sm font-black text-rose-900">{error}</div>}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t-2 border-slate-300 bg-white px-5 py-4 sm:px-7">
          <div className="text-sm font-black text-slate-900">{isAr ? <>سيتم إنشاء سند C11 واحد يضم <span className="text-teal-800">{totalItems} جهازًا</span> في {groups.length} مجموعة.</> : <>Un bordereau C11 unique sera généré avec <span className="text-teal-800">{totalItems} équipement(s)</span> dans {groups.length} groupe(s).</>}</div>
          <div className="flex gap-2"><button type="button" onClick={onClose} className="rounded-xl border-2 border-slate-300 bg-white px-5 py-2.5 text-sm font-black text-slate-800 hover:bg-slate-100">{isAr ? 'إلغاء' : 'Annuler'}</button><button type="submit" disabled={submitting || totalItems === 0} className="rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-black text-white shadow-lg hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">{submitting ? (isAr ? 'جاري حفظ الدفعة…' : 'Enregistrement…') : (isAr ? `حفظ السند و${totalItems} جهازًا` : `Enregistrer (${totalItems} équipement(s))`)}</button></div>
        </footer>
      </form>
    </div>
  );
}
