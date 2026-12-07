'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Wrench, Plus, X, Printer, RefreshCw, CheckCircle2, AlertCircle, Search, Truck,
  ShieldX, History, FileText, ClipboardCheck, Pencil, Trash2,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { usePermissions } from '@/lib/use-permissions';
import OfficialDocumentModal from '@/components/OfficialDocumentModal';
import { bonDepotHtml, bonEnlevementHtml, printHtml } from '@/lib/maintenance-vouchers';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { preferredInternalMaintenanceUnit } from '@/lib/maintenance-unit';
import { useConfirm } from '@/components/ConfirmProvider';

const fieldClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';
const labelClass = 'mb-1 block text-xs font-black text-slate-700';
const today = () => new Date().toISOString().slice(0, 10);

const STATUS_STYLE = {
  Internal: 'border-amber-300 bg-amber-50 text-amber-800',
  External: 'border-orange-300 bg-orange-50 text-orange-800',
  Repaired: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  Irreparable: 'border-rose-300 bg-rose-50 text-rose-800',
};

function statusLabel(status, tr) {
  return {
    Internal: tr('En panne : maintenance interne', 'معطل: صيانة داخلية'),
    External: tr('En panne : réparation externe', 'معطل: تصليح خارجي'),
    Repaired: tr('En fonction', 'في الخدمة'),
    Irreparable: tr('Irréparable', 'غير قابل للإصلاح'),
  }[status] || status;
}

function Modal({ title, subtitle, onClose, children, footer }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="flex max-h-[94vh] w-full max-w-[860px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="font-black text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs font-semibold text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Fermer"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-6">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t bg-slate-50 px-6 py-3">{footer}</div>}
      </div>
    </div>
  );
}

function Field({ label, children, className = '' }) {
  return <label className={`block ${className}`}><span className={labelClass}>{label}</span>{children}</label>;
}

export default function MaintenancePage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500 font-bold">…</div>}>
      <MaintenanceContent />
    </Suspense>
  );
}

function MaintenanceContent() {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const tr = (fr, ar) => (isAr ? ar : fr);
  const { canRepair } = usePermissions();
  const askConfirm = useConfirm();
  const searchParams = useSearchParams();

  const [tab, setTab] = useState('open');
  const [cases, setCases] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const [units, setUnits] = useState([]);
  const [organization, setOrganization] = useState(null);
  const [modal, setModal] = useState(null); // { type, caseRow }
  const [saving, setSaving] = useState(false);
  const [printDoc, setPrintDoc] = useState(null);
  const [openHistory, setOpenHistory] = useState({});

  const notify = (type, message) => {
    setFeedback({ type, message });
    if (type === 'success') setTimeout(() => setFeedback({ type: '', message: '' }), 6000);
  };

  const loadCases = async (status = tab) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/maintenance?view=cases&status=${status}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Erreur');
      setCases(data.cases || []);
      setCounts(data.counts || {});
    } catch (error) {
      notify('error', error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadCases(tab); }, [tab]);
  useEffect(() => {
    fetch('/api/settings').then((r) => r.json()).then((data) => {
      setUnits(data.units || []);
      setOrganization(data.organization || null);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    const equipmentId = searchParams.get('equipmentId');
    if (equipmentId && canRepair) setModal({ type: 'deposit', equipmentId });
  }, [searchParams, canRepair]);

  const openPrintDocument = async (documentId) => {
    try {
      const response = await fetch(`/api/documents?id=${encodeURIComponent(documentId)}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.documents?.[0]) throw new Error(data.error || tr('Document introuvable', 'السند غير موجود'));
      setPrintDoc(data.documents[0]);
    } catch (error) {
      notify('error', error.message);
    }
  };

  const post = async (payload) => {
    setSaving(true);
    try {
      const response = await fetch('/api/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Erreur');
      notify('success', data.message);
      setModal(null);
      window.dispatchEvent(new Event('gemi:equipment-updated'));
      // Refresh and print the document of this step.
      const refreshed = await fetch(`/api/maintenance?view=cases&status=all`, { cache: 'no-store' }).then((r) => r.json());
      const caseRow = (refreshed.cases || []).find((item) => item.id === (payload.case_id || data.id));
      await loadCases();
      if (caseRow && payload.action === 'deposit') printHtml(bonDepotHtml(caseRow));
      if (caseRow && ['repaired_internal', 'external_repaired'].includes(payload.action)) printHtml(bonEnlevementHtml(caseRow));
      if (data.documentId && ['send_external', 'declare_irreparable'].includes(payload.action)) openPrintDocument(data.documentId);
      return data;
    } catch (error) {
      notify('error', error.message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const openCount = (counts.Internal || 0) + (counts.External || 0);
  const closedCount = (counts.Repaired || 0) + (counts.Irreparable || 0);

  return (
    <div className="space-y-6" dir={direction}>
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-600 text-white shadow-md"><Wrench className="h-5 w-5" /></div>
          <div>
            <h1 className="text-2xl font-black text-slate-800">{tr('Maintenance', 'الصيانة والتصليح')}</h1>
            <p className="text-sm text-slate-500">
              {tr('Bon de dépôt → maintenance interne → réparation, irréparable, ou C7 vers une structure externe',
                'وصل الإيداع ← صيانة داخلية ← إصلاح أو غير قابل للإصلاح أو C7 للتصليح الخارجي')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => loadCases()} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{tr('Actualiser', 'تحديث')}
          </button>
          {canRepair && (
            <button type="button" onClick={() => setModal({ type: 'deposit' })} className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-amber-700">
              <Plus className="h-4 w-4" />{tr('Nouveau dépôt', 'إيداع جديد')}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          ['open', tr('En maintenance', 'قيد الصيانة'), openCount],
          ['closed', tr('Clôturés', 'المغلقة'), closedCount],
          ['all', tr('Tous', 'الكل'), openCount + closedCount],
        ].map(([id, label, count]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-black ${tab === id ? 'border-amber-600 bg-amber-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
            {label}<span className={`rounded-full px-2 text-xs ${tab === id ? 'bg-white/20' : 'bg-slate-100'}`}>{count}</span>
          </button>
        ))}
      </div>

      {feedback.message && (
        <div className={`flex items-center gap-3 rounded-xl border p-4 text-sm font-bold ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {feedback.type === 'success' ? <CheckCircle2 className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}<span>{feedback.message}</span>
        </div>
      )}

      {!loading && cases.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Wrench className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 font-bold text-slate-600">{tr('Aucun dossier de maintenance.', 'لا يوجد أي ملف صيانة.')}</p>
        </div>
      )}

      <div className="space-y-4">
        {cases.map((caseRow) => (
          <article key={caseRow.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-black text-slate-900">{caseRow.designation}</h3>
                  <span className="font-mono text-sm font-bold text-slate-500" dir="ltr">{caseRow.inventory_number}</span>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black ${STATUS_STYLE[caseRow.status]}`}>{statusLabel(caseRow.status, tr)}</span>
                </div>
                <p className="text-xs font-semibold text-slate-500">
                  {tr('Bon de dépôt N°', 'وصل الإيداع رقم')} <b dir="ltr">{caseRow.deposit_number}</b> {tr('du', 'بتاريخ')} <span dir="ltr">{formatDate(caseRow.deposited_at)}</span>
                  {caseRow.serial_number && <> · {tr('N° série', 'الرقم التسلسلي')} <span dir="ltr" className="font-mono">{caseRow.serial_number}</span></>}
                </p>
                <p className="text-xs font-semibold text-slate-600">
                  {tr('Dépositaire', 'المودع')} : {caseRow.depositor_name || '—'}{caseRow.holder_position && ` · ${caseRow.holder_position}`}
                </p>
                <p className="text-sm text-slate-800"><b>{tr('Panne', 'العطل')} :</b> {caseRow.fault_description}</p>
                {caseRow.external_service && <p className="text-xs text-slate-600"><b>{tr('Service externe', 'المصلحة الخارجية')} :</b> {caseRow.external_service} — {caseRow.external_reason}</p>}
                {caseRow.intervention_summary && <p className="text-xs text-emerald-800"><b>{tr('Intervention', 'التدخل')} :</b> {caseRow.intervention_summary}</p>}
                {caseRow.irreparable_report && <p className="text-xs text-rose-800"><b>{tr('Rapport d’irréparabilité', 'تقرير عدم الإصلاح')} :</b> {caseRow.irreparable_report}</p>}
              </div>
              <div className="flex flex-wrap gap-2 lg:max-w-[46%] lg:justify-end">
                {canRepair && <button type="button" onClick={() => setModal({ type: 'edit_case', caseRow })} className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100"><Pencil className="h-4 w-4" />{tr('Corriger les documents', 'تصحيح السندات')}</button>}
                {canRepair && <button type="button" disabled={saving} onClick={async () => {
                  const ok = await askConfirm({
                    title: tr(`Supprimer le bon de dépôt ${caseRow.deposit_number} ?`, `حذف وصل الإيداع ${caseRow.deposit_number}؟`),
                    message: tr('Le dossier de réparation, le C7, le bon d’enlèvement et le C12 de réintégration éventuellement liés seront supprimés en cascade. L’état antérieur du matériel sera restauré.', 'سيتم حذف ملف التصليح وC7 ووصل السحب وC12 الاسترجاع المرتبطة بالتتابع، مع استعادة الحالة السابقة للعتاد.'),
                    confirmLabel: tr('Supprimer en cascade', 'حذف بالتتابع'),
                  });
                  if (ok) post({ action: 'delete_case', case_id: caseRow.id });
                }} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"><Trash2 className="h-4 w-4" />{tr('Supprimer', 'حذف')}</button>}
                <button type="button" onClick={() => printHtml(bonDepotHtml(caseRow))} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"><Printer className="h-4 w-4" />{tr('Bon de dépôt', 'وصل الإيداع')}</button>
                {caseRow.c7_document_id && <button type="button" onClick={() => openPrintDocument(caseRow.c7_document_id)} className="inline-flex items-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-bold text-orange-800"><FileText className="h-4 w-4" />C7 <span dir="ltr">{caseRow.c7_number}</span></button>}
                {caseRow.pickup_number && <button type="button" onClick={() => printHtml(bonEnlevementHtml(caseRow))} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800"><Printer className="h-4 w-4" />{tr('Bon d’enlèvement', 'وصل السحب')} <span dir="ltr">{caseRow.pickup_number}</span></button>}
                {caseRow.reintegration_document_id && <button type="button" onClick={() => openPrintDocument(caseRow.reintegration_document_id)} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800"><FileText className="h-4 w-4" />C12 {tr('réintégration', 'استرجاع')}</button>}
                {canRepair && caseRow.status === 'Internal' && (
                  <>
                    <button type="button" onClick={() => setModal({ type: 'repaired_internal', caseRow })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-black text-white hover:bg-emerald-800"><ClipboardCheck className="h-4 w-4" />{tr('Réparé en interne', 'تم الإصلاح داخلياً')}</button>
                    <button type="button" onClick={() => setModal({ type: 'send_external', caseRow })} className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3 py-2 text-xs font-black text-white hover:bg-orange-700"><Truck className="h-4 w-4" />{tr('Envoyer en externe (C7)', 'إرسال للتصليح الخارجي (C7)')}</button>
                    <button type="button" onClick={() => setModal({ type: 'declare_irreparable', caseRow })} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-black text-white hover:bg-rose-800"><ShieldX className="h-4 w-4" />{tr('Irréparable', 'غير قابل للإصلاح')}</button>
                  </>
                )}
                {canRepair && caseRow.status === 'External' && (
                  <>
                    <button type="button" onClick={() => setModal({ type: 'external_repaired', caseRow })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-black text-white hover:bg-emerald-800"><ClipboardCheck className="h-4 w-4" />{tr('Retour réparé', 'عاد مصلحاً')}</button>
                    <button type="button" onClick={() => setModal({ type: 'declare_irreparable', caseRow })} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-black text-white hover:bg-rose-800"><ShieldX className="h-4 w-4" />{tr('Irréparable', 'غير قابل للإصلاح')}</button>
                  </>
                )}
              </div>
            </div>
            <button type="button" onClick={() => setOpenHistory((current) => ({ ...current, [caseRow.id]: !current[caseRow.id] }))} className="mt-3 inline-flex items-center gap-1.5 text-xs font-black text-slate-600 hover:text-slate-900">
              <History className="h-4 w-4" />{tr('Historique', 'السجل')} ({caseRow.events.length})
            </button>
            {openHistory[caseRow.id] && (
              <ol className="mt-2 space-y-1.5 border-s-2 border-slate-200 ps-4">
                {caseRow.events.map((event) => (
                  <li key={event.id} className="text-xs">
                    <span className="font-mono text-slate-500" dir="ltr">{formatDateTime(event.occurred_at)}</span>
                    {' · '}<b>{event.to_status ? statusLabel(event.to_status, tr) : event.event_type}</b>
                    {' · '}<span className="text-slate-700">{event.details}</span>
                    {event.actor_name && <span className="text-slate-400"> — {event.actor_name}</span>}
                  </li>
                ))}
              </ol>
            )}
          </article>
        ))}
      </div>

      {modal?.type === 'deposit' && (
        <DepositModal tr={tr} units={units} isAr={isAr} saving={saving} initialEquipmentId={modal.equipmentId}
          onClose={() => setModal(null)} onSubmit={(payload) => post({ action: 'deposit', ...payload })} />
      )}
      {modal?.type === 'edit_case' && (
        <EditCaseModal tr={tr} isAr={isAr} units={units} saving={saving} caseRow={modal.caseRow}
          onClose={() => setModal(null)} onSubmit={(values) => post({ action: 'edit_case', case_id: modal.caseRow.id, ...values })} />
      )}
      {modal?.type === 'repaired_internal' && (
        <StepModal tr={tr} saving={saving} caseRow={modal.caseRow}
          title={tr('Réparation interne réussie', 'إصلاح داخلي ناجح')}
          subtitle={tr('Un bon d’enlèvement sera imprimé ; l’équipement redevient « En fonction » et le C12 reste inchangé.', 'سيُطبع وصل السحب؛ يعود العتاد «في الخدمة» ويبقى C12 دون تغيير.')}
          fields={[
            ['internal_diagnosis', tr('Diagnostic', 'التشخيص'), 'textarea'],
            ['internal_work', tr('Nature de l’intervention *', 'طبيعة التدخل *'), 'textarea'],
            ['internal_technician', tr('Technicien', 'التقني'), 'text'],
            ['pickup_at', tr('Date du bon d’enlèvement', 'تاريخ وصل السحب'), 'date'],
          ]}
          submitLabel={tr('Valider et imprimer le bon d’enlèvement', 'تأكيد وطباعة وصل السحب')}
          onClose={() => setModal(null)} onSubmit={(values) => post({ action: 'repaired_internal', case_id: modal.caseRow.id, ...values })} />
      )}
      {modal?.type === 'send_external' && (
        <StepModal tr={tr} saving={saving} caseRow={modal.caseRow}
          title={tr('Échec de la réparation interne → réparation externe', 'تعذر الإصلاح داخلياً ← تصليح خارجي')}
          subtitle={tr('Un C7 sera établi pour remettre l’équipement au service compétent externe.', 'سيُحرر سند C7 لتسليم العتاد إلى المصلحة الخارجية المختصة.')}
          fields={[
            ['internal_diagnosis', tr('Diagnostic interne', 'التشخيص الداخلي'), 'textarea'],
            ['external_reason', tr('Motif d’envoi en externe *', 'سبب الإرسال للخارج *'), 'textarea'],
            ['external_service', tr('Service externe compétent *', 'المصلحة الخارجية المختصة *'), 'text'],
            ['external_sent_at', tr('Date d’envoi', 'تاريخ الإرسال'), 'date'],
            ['c7_number', tr('N° C7 (vide = automatique)', 'رقم C7 (فارغ = آلي)'), 'text'],
          ]}
          submitLabel={tr('Établir et imprimer le C7', 'تحرير وطباعة C7')}
          onClose={() => setModal(null)} onSubmit={(values) => post({ action: 'send_external', case_id: modal.caseRow.id, ...values })} />
      )}
      {modal?.type === 'external_repaired' && (
        <StepModal tr={tr} saving={saving} caseRow={modal.caseRow}
          title={tr('Retour de réparation externe', 'عودة العتاد من التصليح الخارجي')}
          subtitle={tr('Après validation, un bon d’enlèvement est imprimé et l’équipement est remis au détenteur (C12 inchangé).', 'بعد التأكيد يُطبع وصل السحب ويُعاد العتاد إلى حائزه (C12 دون تغيير).')}
          fields={[
            ['external_work', tr('Informations de réparation externe *', 'معلومات الإصلاح الخارجي *'), 'textarea'],
            ['external_cost', tr('Coût', 'التكلفة'), 'number'],
            ['external_return_at', tr('Date de retour', 'تاريخ العودة'), 'date'],
            ['validated', tr('Je valide la réparation (équipement testé et fonctionnel)', 'أؤكد الإصلاح (العتاد مجرب ويعمل)'), 'checkbox'],
          ]}
          submitLabel={tr('Valider et imprimer le bon d’enlèvement', 'تأكيد وطباعة وصل السحب')}
          onClose={() => setModal(null)} onSubmit={(values) => post({ action: 'external_repaired', case_id: modal.caseRow.id, ...values })} />
      )}
      {modal?.type === 'declare_irreparable' && (
        <StepModal tr={tr} saving={saving} caseRow={modal.caseRow}
          title={tr('Équipement irréparable', 'عتاد غير قابل للإصلاح')}
          subtitle={tr('Un C12 de réintégration est établi et exécuté : le détenteur est déchargé, l’équipement retourne au magasin (réforme).', 'يُحرر وينفذ سند C12 استرجاع: تُرفع العهدة عن الحائز ويعود العتاد إلى المخزن (إصلاح).')}
          fields={[
            ['irreparable_report', tr('Rapport d’irréparabilité / motif de réforme *', 'تقرير عدم الإصلاح / سبب الإصلاح *'), 'textarea'],
            ['external_return_at', tr('Date', 'التاريخ'), 'date'],
          ]}
          submitLabel={tr('Réformer et générer le C12 de réintégration', 'إصلاح وتحرير C12 استرجاع')}
          danger
          onClose={() => setModal(null)} onSubmit={(values) => post({ action: 'declare_irreparable', case_id: modal.caseRow.id, ...values })} />
      )}
      {printDoc && <OfficialDocumentModal document={printDoc} organization={organization} onClose={() => setPrintDoc(null)} />}
    </div>
  );
}

function EditCaseModal({ tr, isAr, units, saving, caseRow, onClose, onSubmit }) {
  const keys = [
    'deposit_number', 'deposited_at', 'depositor_name', 'holder_position', 'maintenance_unit_id',
    'fault_description', 'accessories', 'internal_diagnosis', 'internal_work', 'internal_technician',
    'external_reason', 'external_service', 'external_sent_at', 'external_return_at', 'external_work',
    'external_cost', 'irreparable_report', 'pickup_number', 'pickup_at', 'intervention_summary',
  ];
  const [values, setValues] = useState(() => ({
    ...Object.fromEntries(keys.map((key) => [key, caseRow[key] ?? ''])),
    designation: caseRow.designation || '',
    serial_number: caseRow.serial_number || '',
    c7_number: caseRow.c7_number || '',
  }));
  const field = (key, fr, ar, type = 'text') => (
    <Field key={key} label={tr(fr, ar)}>
      {type === 'textarea'
        ? <textarea rows={2} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} className={fieldClass} />
        : <input type={type} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} className={fieldClass} />}
    </Field>
  );
  return <Modal
    title={tr('Corriger les documents de maintenance', 'تصحيح وثائق الصيانة')}
    subtitle={`${caseRow.inventory_number} · ${statusLabel(caseRow.status, tr)}`}
    onClose={onClose}
    footer={<>
      <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
      <button type="button" disabled={saving} onClick={() => onSubmit(values)} className="rounded-xl bg-teal-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50">{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer les corrections', 'حفظ التصحيحات')}</button>
    </>}
  >
    <p className="text-xs font-bold text-slate-600">{tr('Corrigez les champs du bon de dépôt, du C7 et du bon d’enlèvement, puis réimprimez les documents.', 'صحح حقول وصل الإيداع وC7 ووصل السحب ثم أعد طباعة الوثائق.')}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {field('deposit_number', 'N° bon de dépôt *', 'رقم وصل الإيداع *')}
      {field('deposited_at', 'Date de dépôt *', 'تاريخ الإيداع *', 'date')}
      {field('designation', 'Désignation du matériel *', 'تسمية العتاد *')}
      {field('serial_number', 'N° de série sur les documents', 'الرقم التسلسلي على الوثائق')}
      {field('depositor_name', 'Dépositaire', 'المودع')}
      {field('holder_position', 'Position', 'المنصب / الموقع')}
      <Field label={tr('Service de maintenance interne', 'مصلحة الصيانة الداخلية')}>
        <select value={values.maintenance_unit_id} onChange={(event) => setValues({ ...values, maintenance_unit_id: event.target.value })} className={fieldClass}>
          <option value="">—</option>
          {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {isAr ? unit.name_ar || unit.name : unit.name_fr || unit.name}</option>)}
        </select>
      </Field>
      {field('fault_description', 'Résumé de la panne *', 'ملخص العطل *', 'textarea')}
      {field('accessories', 'Câbles et accessoires', 'الكوابل والملحقات', 'textarea')}
      {field('internal_diagnosis', 'Diagnostic interne', 'التشخيص الداخلي', 'textarea')}
      {field('internal_work', 'Travaux internes', 'الأعمال الداخلية', 'textarea')}
      {field('internal_technician', 'Technicien interne', 'فني الصيانة الداخلية')}
    </div>
    {caseRow.c7_document_id && <div className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
      <h3 className="sm:col-span-2 font-black text-orange-800">C7</h3>
      {field('c7_number', 'N° C7 *', 'رقم C7 *')}
      {field('external_sent_at', 'Date d’envoi externe *', 'تاريخ الإرسال الخارجي *', 'date')}
      {field('external_service', 'Service réparateur *', 'مصلحة التصليح *')}
      {field('external_reason', 'Motif d’envoi *', 'سبب الإرسال *', 'textarea')}
      {field('external_return_at', 'Date de retour externe', 'تاريخ العودة الخارجية', 'date')}
      {field('external_work', 'Travaux externes', 'الأعمال الخارجية', 'textarea')}
      {field('external_cost', 'Coût externe', 'تكلفة التصليح الخارجي', 'number')}
      {caseRow.status === 'Irreparable' && field('irreparable_report', 'Rapport d’irréparabilité', 'تقرير عدم قابلية الإصلاح', 'textarea')}
    </div>}
    {caseRow.pickup_number && <div className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
      <h3 className="sm:col-span-2 font-black text-emerald-800">{tr('Bon d’enlèvement', 'وصل السحب')}</h3>
      {field('pickup_number', 'N° bon d’enlèvement *', 'رقم وصل السحب *')}
      {field('pickup_at', 'Date d’enlèvement *', 'تاريخ السحب *', 'date')}
      {field('intervention_summary', 'Nature de l’intervention *', 'طبيعة التدخل *', 'textarea')}
    </div>}
  </Modal>;
}

function StepModal({ tr, saving, caseRow, title, subtitle, fields, submitLabel, danger = false, onClose, onSubmit }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(([name, , type]) => [
    name, type === 'date' ? today() : type === 'checkbox' ? false : '',
  ])));
  return (
    <Modal
      title={title}
      subtitle={`${caseRow.designation} · ${caseRow.inventory_number} · ${tr('Bon de dépôt N°', 'وصل الإيداع رقم')} ${caseRow.deposit_number}`}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button type="button" disabled={saving} onClick={() => onSubmit(values)} className={`rounded-xl px-5 py-2 text-sm font-black text-white disabled:opacity-50 ${danger ? 'bg-rose-700 hover:bg-rose-800' : 'bg-teal-700 hover:bg-teal-800'}`}>
            {saving ? tr('Enregistrement...', 'جاري الحفظ...') : submitLabel}
          </button>
        </>
      )}
    >
      <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-700">{subtitle}</p>
      {fields.map(([name, label, type]) => (
        type === 'checkbox' ? (
          <label key={name} className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <input type="checkbox" checked={values[name]} onChange={(e) => setValues({ ...values, [name]: e.target.checked })} className="h-4 w-4" />{label}
          </label>
        ) : (
          <Field key={name} label={label}>
            {type === 'textarea'
              ? <textarea rows={3} value={values[name]} onChange={(e) => setValues({ ...values, [name]: e.target.value })} className={fieldClass} />
              : <input type={type} value={values[name]} onChange={(e) => setValues({ ...values, [name]: e.target.value })} className={fieldClass} />}
          </Field>
        )
      ))}
    </Modal>
  );
}

function DepositModal({ tr, units, isAr, saving, initialEquipmentId, onClose, onSubmit }) {
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({
    fault_description: '', accessories: '', depositor_name: '', holder_position: '',
    maintenance_unit_id: '', deposited_at: today(),
  });

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/maintenance?view=candidates&search=${encodeURIComponent(search || initialEquipmentId || '')}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((data) => {
          const list = data.equipment || [];
          setCandidates(list);
          if (initialEquipmentId && !selected) {
            const match = list.find((item) => item.id === initialEquipmentId || item.inventory_number === initialEquipmentId);
            if (match) choose(match);
          }
        })
        .catch(() => {});
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search]);

  useEffect(() => {
    if (!form.maintenance_unit_id && units.length) {
      const maintenanceUnit = preferredInternalMaintenanceUnit(units);
      if (maintenanceUnit) setForm((current) => ({ ...current, maintenance_unit_id: maintenanceUnit.id }));
    }
  }, [units]);

  function choose(item) {
    setSelected(item);
    setForm((current) => ({ ...current, depositor_name: item.holder_label || '', holder_position: item.holder_position || '' }));
  }

  const unitName = (unit) => (isAr ? unit.name_ar || unit.name : unit.name_fr || unit.name);

  return (
    <Modal
      title={tr('Prise en charge — bon de dépôt', 'التكفل بالعتاد — وصل الإيداع')}
      subtitle={tr('L’équipement passe « En panne : maintenance interne » ; son affectation (C12) ne change pas.', 'يصبح العتاد «معطل: صيانة داخلية»؛ ولا تتغير عهدته (C12).')}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button type="button" disabled={saving || !selected} onClick={() => onSubmit({ equipment_id: selected.id, ...form })} className="rounded-xl bg-amber-600 px-5 py-2 text-sm font-black text-white disabled:opacity-50">
            {saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer et imprimer le bon de dépôt', 'حفظ وطباعة وصل الإيداع')}
          </button>
        </>
      )}
    >
      {!selected ? (
        <div>
          <Field label={tr('Équipement (N° inventaire, N° série, désignation, marque, modèle ou détenteur)', 'العتاد (رقم الجرد، الرقم التسلسلي، التسمية، العلامة، الطراز أو اسم الحائز)')}>
            <div className="relative">
              <Search className="absolute start-3 top-2.5 h-4 w-4 text-slate-400" />
              <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} className={`${fieldClass} ps-9`} />
            </div>
          </Field>
          <ul className="mt-2 max-h-72 divide-y overflow-y-auto rounded-xl border border-slate-200">
            {candidates.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => choose(item)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-sm hover:bg-amber-50">
                  <span><b>{item.designation}</b> <span className="font-mono text-xs text-slate-500" dir="ltr">{item.inventory_number}{item.serial_number ? ` · ${item.serial_number}` : ''}</span></span>
                  <span className="text-xs text-slate-500">{item.has_holder ? item.holder_label : tr('Sans détenteur (magasin)', 'بدون حائز (المخزن)')}</span>
                </button>
              </li>
            ))}
            {candidates.length === 0 && <li className="px-3 py-4 text-center text-sm text-slate-400">{tr('Aucun équipement éligible', 'لا يوجد عتاد مؤهل')}</li>}
          </ul>
        </div>
      ) : (
        <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <span><b>{selected.designation}</b> <span className="font-mono text-xs" dir="ltr">{selected.inventory_number}{selected.serial_number ? ` · ${selected.serial_number}` : ''}</span></span>
          <button type="button" onClick={() => setSelected(null)} className="text-xs font-black text-amber-800 underline">{tr('Changer', 'تغيير')}</button>
        </div>
      )}
      {selected && !selected.has_holder && (
        <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs font-semibold text-blue-900">
          {selected.last_return_number
            ? tr(
              `Aucun détenteur actuel : cet équipement est en magasin (réintégré par ${selected.last_return_number} le ${formatDate(selected.last_return_at)}). Saisissez le dépositaire.`,
              `لا يوجد حائز حالياً: العتاد في المخزن (استُرجع بالسند ${selected.last_return_number} بتاريخ ${formatDate(selected.last_return_at)}). أدخل اسم المودع.`,
            )
            : tr(
              'Aucun détenteur actuel : cet équipement est en magasin (jamais affecté par C12). Saisissez le dépositaire.',
              'لا يوجد حائز حالياً: العتاد في المخزن (لم يُسند بسند C12). أدخل اسم المودع.',
            )}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Dépositaire', 'المودع')}><input value={form.depositor_name} onChange={(e) => setForm({ ...form, depositor_name: e.target.value })} className={fieldClass} /></Field>
        <Field label={tr('Position', 'المنصب / الموقع')}><input value={form.holder_position} onChange={(e) => setForm({ ...form, holder_position: e.target.value })} className={fieldClass} /></Field>
        <Field label={tr('Unité interne comptable (maintenance)', 'الوحدة المحاسبية الداخلية (الصيانة)')}>
          <select value={form.maintenance_unit_id} onChange={(e) => setForm({ ...form, maintenance_unit_id: e.target.value })} className={fieldClass}>
            <option value="">—</option>
            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unitName(unit)}</option>)}
          </select>
        </Field>
        <Field label={tr('Date de dépôt', 'تاريخ الإيداع')}><input type="date" value={form.deposited_at} onChange={(e) => setForm({ ...form, deposited_at: e.target.value })} className={fieldClass} /></Field>
        <Field label={tr('Résumé de la panne *', 'ملخص العطل *')} className="sm:col-span-2"><textarea rows={3} value={form.fault_description} onChange={(e) => setForm({ ...form, fault_description: e.target.value })} className={fieldClass} /></Field>
        <Field label={tr('Câbles et accessoires', 'الكوابل والملحقات')} className="sm:col-span-2"><textarea rows={2} value={form.accessories} onChange={(e) => setForm({ ...form, accessories: e.target.value })} placeholder={tr('Chargeur, câble d’alimentation, sacoche…', 'شاحن، كابل الطاقة، حقيبة…')} className={fieldClass} /></Field>
      </div>
    </Modal>
  );
}
