'use client';

import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, QrCode, Tag, X } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

const LAYOUTS = {
  'grid-3x8': { label_ar: 'A4 قياسي (3×8)', label_fr: 'A4 Standard (3×8)', perPage: 24 },
  'grid-2x5': { label_ar: 'A4 عريض (2×5)', label_fr: 'A4 Large (2×5)', perPage: 10 },
  thermal: { label_ar: 'حراري (50×30)', label_fr: 'Thermique (50×30)', perPage: 1 },
};

function chunks(items, size) {
  const pages = [];
  for (let index = 0; index < items.length; index += size) pages.push(items.slice(index, index + size));
  return pages;
}

function qrPayload(equipment) {
  return JSON.stringify({
    v: 1,
    type: 'LOGECI-EQUIPMENT',
    inventory: equipment.inventory_number || '',
    name: equipment.designation || '',
    serial: equipment.serial_number || '',
    brand: equipment.brand || '',
    model: equipment.model || '',
  });
}

export default function BatchLabelsModal({ items = [], organization = {}, onClose }) {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const [layout, setLayout] = useState('grid-3x8');
  const [qrImages, setQrImages] = useState({});
  const pages = useMemo(() => chunks(items, LAYOUTS[layout].perPage), [items, layout]);

  useEffect(() => {
    let cancelled = false;
    Promise.all(items.map(async (equipment) => {
      const dataUrl = await QRCode.toDataURL(qrPayload(equipment), {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 320,
        color: { dark: '#000000', light: '#ffffff' },
      });
      return [equipment.id, dataUrl];
    })).then((entries) => {
      if (!cancelled) setQrImages(Object.fromEntries(entries));
    }).catch(() => {
      if (!cancelled) setQrImages({});
    });
    return () => { cancelled = true; };
  }, [items]);

  if (!items.length) return null;

  const institutionName = isAr
    ? (organization.institution_name_ar || organization.institution_name || 'المدرسة العليا الحربية')
    : (organization.institution_name_fr || organization.institution_name || 'École Supérieure de Guerre');

  return (
    <div className="asset-label-modal fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-2 backdrop-blur-sm sm:p-4" dir={direction}>
      <style media="print">{`@page { size: ${layout === 'thermal' ? '50mm 30mm' : 'A4 portrait'}; margin: ${layout === 'thermal' ? '0' : '6mm'}; }`}</style>
      <div className="my-auto w-full max-w-6xl overflow-hidden rounded-2xl border border-slate-700 bg-white shadow-2xl">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-slate-950 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-500 text-slate-950"><Tag className="h-5 w-5" /></span>
            <div>
              <h3 className="text-base font-black">
                {isAr ? 'بطاقات تعريف العتاد مع QR حقيقي' : 'Étiquettes d’inventaire avec code QR'}
              </h3>
              <p className="mt-0.5 text-sm font-semibold text-slate-300">
                {isAr
                  ? `${items.length} بطاقة · الاسم ورقم الجرد والمعلومات الأساسية`
                  : `${items.length} étiquette(s) · N° Inventaire, désignation et détails`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl bg-slate-800 p-1 text-sm">
              {Object.entries(LAYOUTS).map(([value, option]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLayout(value)}
                  className={`rounded-lg px-3 py-1.5 font-black transition ${layout === value ? 'bg-teal-500 text-slate-950' : 'text-slate-200 hover:bg-slate-700'}`}
                >
                  {isAr ? option.label_ar : option.label_fr}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-black text-white hover:bg-teal-500"
            >
              <Printer className="h-4 w-4" />
              {isAr ? 'طباعة البطاقات' : 'Imprimer les étiquettes'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-300 hover:bg-slate-800 hover:text-white"
              aria-label={isAr ? 'إغلاق' : 'Fermer'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="batch-labels-preview max-h-[78vh] overflow-y-auto bg-slate-200 p-5">
          <div id="batch-labels-sheet" className={`batch-labels-sheet batch-labels-sheet--${layout}`}>
            {pages.map((pageItems, pageIndex) => (
              <section key={pageIndex} className={`asset-label-page asset-label-page--${layout}`} aria-label={isAr ? `صفحة بطاقات ${pageIndex + 1}` : `Page d'étiquettes ${pageIndex + 1}`}>
                {pageItems.map((equipment) => (
                  <article key={equipment.id} className="asset-label-card">
                    <div className="asset-label-heading">
                      <strong>{institutionName}</strong>
                      <span>{isAr ? 'بطاقة جرد C1' : 'Fiche d’inventaire C1'}</span>
                    </div>
                    <div className="asset-label-body">
                      <div className="asset-label-content">
                        <div className="asset-label-inventory" dir="ltr">{equipment.inventory_number}</div>
                        <div className="asset-label-name" title={equipment.designation}>{equipment.designation || (isAr ? 'عتاد دون تسمية' : 'Sans désignation')}</div>
                        <dl className="asset-label-details">
                          <div><dt>{isAr ? 'الصنف' : 'Catégorie'}</dt><dd>{isAr ? (equipment.category_name_ar || equipment.category_name || '—') : (equipment.category_name_fr || equipment.category_name || '—')}</dd></div>
                          <div><dt>{isAr ? 'العلامة / الطراز' : 'Marque / Modèle'}</dt><dd>{[equipment.brand, equipment.model].filter(Boolean).join(' ') || '—'}</dd></div>
                          <div><dt>S/N</dt><dd dir="ltr">{equipment.serial_number || '—'}</dd></div>
                          <div className="asset-label-unit"><dt>{isAr ? 'الوحدة' : 'Unité'}</dt><dd>{equipment.custodian_unit_name || '—'}</dd></div>
                        </dl>
                      </div>
                      <div className="asset-label-qr">
                        {qrImages[equipment.id]
                          ? <img src={qrImages[equipment.id]} alt={`QR ${equipment.inventory_number}`} />
                          : <span><QrCode className="h-full w-full" /></span>}
                        <small>{isAr ? 'امسح للتعريف' : 'Scanner pour vérifier'}</small>
                      </div>
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
