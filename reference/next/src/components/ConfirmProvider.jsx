'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

// In-app replacement for window.confirm: follows the app language and RTL, and can list
// what the action will change. Usage (inside an async handler):
//   const confirm = useConfirm();
//   if (!(await confirm({ title, message, details: ['…'], tone: 'danger', confirmLabel }))) return;

const ConfirmContext = createContext(null);

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  // Outside the provider (should not happen): fall back to the browser dialog.
  return confirm || (async ({ title, message }) => window.confirm([title, message].filter(Boolean).join('\n\n')));
}

// The import APIs answer 409 « requires_destination_confirmation » with the number of rows and
// the destination stores: the person in charge confirms before anything is written.
// kind: 'lines' | 'equipment' | 'consumables'.
export function useConfirmImportDestination() {
  const confirm = useConfirm();
  const { language } = useLanguage();
  return (data, kind = 'lines') => {
    const isAr = language === 'ar';
    const what = {
      lines: isAr ? 'سطر' : 'ligne(s)',
      equipment: isAr ? 'قطعة عتاد' : 'équipement(s)',
      consumables: isAr ? 'مادة مستهلكة' : 'article(s) consommable(s)',
    }[kind];
    return confirm({
      tone: 'info',
      title: isAr ? 'تأكيد المسؤول قبل الاستيراد' : 'Confirmation du responsable avant import',
      message: isAr
        ? `سيتم استيراد ${data.affected_count} ${what} إلى:`
        : `${data.affected_count} ${what} vont être importé(s) vers :`,
      details: data.destination_names || [],
      confirmLabel: isAr ? 'استيراد' : 'Importer',
    });
  };
}

export default function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const confirm = useCallback((options) => new Promise((resolve) => {
    setRequest({ ...options, resolve, returnFocus: document.activeElement });
  }), []);

  const close = (result) => {
    if (!request) return;
    request.resolve(result);
    if (request.returnFocus && typeof request.returnFocus.focus === 'function') request.returnFocus.focus();
    setRequest(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && <ConfirmDialog request={request} onClose={close} />}
    </ConfirmContext.Provider>
  );
}

function ConfirmDialog({ request, onClose }) {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const tr = (fr, ar) => (isAr ? ar : fr);
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);
  const danger = request.tone !== 'info';

  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    // Risky actions start on « Annuler » so a stray Enter does not confirm them.
    (danger ? cancelRef : confirmRef).current?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [danger]);

  const Icon = danger ? AlertTriangle : HelpCircle;
  const details = (request.details || []).filter(Boolean);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm no-print" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(false); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message" dir={direction}
        className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start gap-3 px-6 pt-6">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${danger ? 'bg-rose-50 text-rose-700' : 'bg-teal-50 text-teal-700'}`}>
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 id="confirm-title" className="text-base font-black text-slate-900">{request.title || tr('Confirmer l’action', 'تأكيد العملية')}</h2>
            {request.message && <p id="confirm-message" className="mt-1 whitespace-pre-line text-sm font-semibold text-slate-700">{request.message}</p>}
            {details.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 rounded-xl border border-slate-200 bg-slate-50 py-2 pe-3 ps-7 text-sm font-semibold text-slate-700">
                {details.map((detail) => <li key={detail}>{detail}</li>)}
              </ul>
            )}
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2 border-t bg-slate-50 px-6 py-3">
          <button ref={cancelRef} type="button" onClick={() => onClose(false)}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100">
            {request.cancelLabel || tr('Annuler', 'إلغاء')}
          </button>
          <button ref={confirmRef} type="button" onClick={() => onClose(true)}
            className={`rounded-xl px-5 py-2 text-sm font-black text-white ${danger ? 'bg-rose-700 hover:bg-rose-800' : 'bg-teal-700 hover:bg-teal-800'}`}>
            {request.confirmLabel || tr('Confirmer', 'تأكيد')}
          </button>
        </div>
      </div>
    </div>
  );
}
