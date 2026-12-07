'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PackagePlus, Truck, FileText, ClipboardList, Plus, Trash2, X, Save, Printer,
  CheckCircle2, AlertCircle, RefreshCw, Pencil, PackageOpen, ShoppingCart, Monitor,
  Paperclip, Upload, Download, ExternalLink, FileSpreadsheet,
} from 'lucide-react';
import Link from 'next/link';
import { useLanguage } from '@/components/LanguageProvider';
import { usePermissions } from '@/lib/use-permissions';
import { useConfirm } from '@/components/ConfirmProvider';
import { getCategoryDisplayName, metadataFieldsForCategory, CONSUMABLE_METADATA_TEMPLATES, getUnitDisplayName } from '@/lib/metadata-fields';
import {
  EQUIPMENT_COMPONENT_TYPES, EQUIPMENT_COMPOSITION_PROFILES, componentTemplatesForProfile, defaultCompositionProfile,
  getDefaultCategoryForComponentType, isSerialLessComponentType, cleanComponentQuantity,
} from '@/lib/equipment-components';
import OfficialDocumentModal from '@/components/OfficialDocumentModal';
import { printSituation } from '@/lib/situation-print';
import CategorySelectGroup from '@/components/CategorySelectGroup';
import { readFileRows } from '@/lib/excel-client';
import { downloadTemplateExcel, downloadTemplateWord, mapRowFields, matchCategory, matchUnit } from '@/lib/import-templates';

import {
  key, ModalErrorContext, EquipmentOrders, ConsumableOrders, MovementOrderModal, GenerateC11Modal, ExitVoucherModal, PurchaseOrderModal, EditC11Modal, EditExitVoucherModal, AcquisitionAttachmentsModal,
} from './acquisition-parts.jsx';

export default function AcquisitionsPage() {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const tr = (fr, ar) => (isAr ? ar : fr);
  const { canManageEquipment, canManageConsumables } = usePermissions();
  const askConfirm = useConfirm();

  const [tab, setTab] = useState('equipment');
  const [orders, setOrders] = useState([]);
  const [availableEquipment, setAvailableEquipment] = useState([]);
  const [unlinkedConsumableReceipts, setUnlinkedConsumableReceipts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const [references, setReferences] = useState({ units: [], categories: [], locations: [], organization: null, consumables: [], consumableCategories: [] });
  const [modal, setModal] = useState(null); // 'om' | 'c11' | 'bs' | 'bc'
  const [activeOrder, setActiveOrder] = useState(null);
  const [saving, setSaving] = useState(false);
  const [printDoc, setPrintDoc] = useState(null);
  // A failed save while a modal is open is shown inside that modal: the page banner sits behind its overlay.
  const [modalError, setModalError] = useState('');
  // Opening or closing a modal starts with a clean error (state adjusted during render, no effect needed).
  const [errorModal, setErrorModal] = useState(modal);
  if (errorModal !== modal) {
    setErrorModal(modal);
    setModalError('');
  }

  const unitName = (unit) => (unit ? (isAr ? unit.name_ar || unit.name : unit.name_fr || unit.name) : '');

  const notify = (type, message) => {
    setFeedback({ type, message });
    if (type === 'success') setTimeout(() => setFeedback({ type: '', message: '' }), 5000);
  };

  const loadOrders = async (kind = tab) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/acquisitions?kind=${kind}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Erreur');
      setOrders(data.orders || []);
      if (kind === 'equipment') setAvailableEquipment(data.availableEquipment || []);
      if (kind === 'consumable') setUnlinkedConsumableReceipts(data.unlinkedConsumableReceipts || []);
    } catch (error) {
      notify('error', error.message);
    } finally {
      setLoading(false);
    }
  };

  const loadReferences = async () => {
    try {
      const [settingsRes, consumablesRes] = await Promise.all([fetch('/api/settings'), fetch('/api/consumables')]);
      const settings = await settingsRes.json();
      const consumables = await consumablesRes.json();
      setReferences({
        units: settings.units || [],
        categories: settings.categories || [],
        locations: settings.locations || [],
        organization: settings.organization || null,
        consumables: consumables.items || [],
        consumableCategories: consumables.categories || [],
      });
    } catch (error) {
      notify('error', error.message);
    }
  };

  useEffect(() => { loadReferences(); }, []);
  useEffect(() => { loadOrders(tab); }, [tab]);

  const post = async (payload, successFallback) => {
    setSaving(true);
    setModalError('');
    try {
      const response = await fetch('/api/acquisitions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Erreur');
      notify('success', data.message || successFallback);
      setModal(null);
      setActiveOrder(null);
      await loadOrders();
      if (payload.action !== 'save_equipment_order' && payload.action !== 'delete_order') {
        window.dispatchEvent(new Event('gemi:equipment-updated'));
        loadReferences();
      }
      return data;
    } catch (error) {
      if (modal) setModalError(error.message);
      else notify('error', error.message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const openPrint = async (documentId) => {
    try {
      const response = await fetch(`/api/documents?id=${encodeURIComponent(documentId)}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.documents?.[0]) throw new Error(data.error || tr('Document introuvable', 'السند غير موجود'));
      setPrintDoc(data.documents[0]);
    } catch (error) {
      notify('error', error.message);
    }
  };

  const printExitVoucher = (order) => {
    const org = references.organization || {};
    const rows = [
      ...(order.received_equipment || []).map((item) => ({
        designation: item.designation, inventory: item.inventory_number,
        serial: item.serial_number || '', quantity: 1,
      })),
      ...(order.received_consumables || []).map((item) => ({
        designation: `${item.code} — ${item.designation}`, inventory: '', serial: '', quantity: item.quantity,
      })),
    ];
    printSituation({
      isAr,
      orientation: 'portrait',
      institution: isAr ? (org.institution_name_ar || org.institution_name || '') : (org.institution_name_fr || org.institution_name || ''),
      service: isAr ? (org.managing_service_ar || org.managing_service || '') : (org.managing_service_fr || org.managing_service || ''),
      title: tr('Bon de sortie', 'وثيقة الخروج'),
      subtitle: `${tr('N°', 'رقم')} ${order.exit_voucher_number} · O.M ${order.reference_number} · C11 ${order.c11_number || ''}`,
      filters: [{ label: tr('Date', 'التاريخ'), value: order.exit_voucher_date || '' }],
      columns: [
        { key: 'designation', label: tr('Désignation', 'التسمية') },
        { key: 'inventory', label: tr('N° inventaire', 'رقم الجرد'), mono: true },
        { key: 'serial', label: 'S/N', mono: true },
        { key: 'quantity', label: tr('Quantité', 'الكمية'), align: 'center' },
      ],
      rows,
      signatures: [tr('Structure pourvoyeuse', 'الهيكل الممول'), tr('Structure destinataire', 'الهيكل المستلم')],
    });
  };

  const canWrite = tab === 'equipment' ? canManageEquipment : canManageConsumables;

  return (
    <div className="space-y-6" dir={direction}>
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white shadow-md">
            <PackagePlus className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-800">{tr('Acquisitions', 'تحقيق العتاد والمستهلكات')}</h1>
            <p className="text-sm text-slate-500">
              {tab === 'equipment'
                ? tr('Ordre de mouvement → C11 → Bon de sortie (entrée détaillée en magasin)', 'أمر التحرك ← سند C11 ← وثيقة الخروج (الإدخال المفصل إلى المخزن)')
                : tr('Bon de commande (quantité, prix unitaire, TVA, remise) → entrée en stock', 'سند الطلب (الكمية، السعر الأحادي، الرسم، التخفيض) ← الإدخال إلى المخزون')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => loadOrders()} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{tr('Actualiser', 'تحديث')}
          </button>
          <Link
            href={`/import?type=${tab === 'equipment' ? 'acquisition_om' : 'bon_de_commande'}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2.5 text-xs font-bold text-teal-800 hover:bg-teal-100 transition shadow-2xs"
            title={tr('Centre d’importation et modèles officiels Word & Excel', 'مركز الاستيراد ونماذج الوثائق الرسمية Word و Excel')}
          >
            <FileSpreadsheet className="h-4 w-4 text-teal-700" />
            <span>{tr('Modèles & Importation', 'النماذج والاستيراد')}</span>
          </Link>
          {canWrite && tab === 'equipment' && (
            <button type="button" onClick={() => { setActiveOrder(null); setModal('om'); }} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800">
              <Plus className="h-4 w-4" />{tr('Nouvel ordre de mouvement', 'أمر تحرك جديد')}
            </button>
          )}
          {canWrite && tab === 'consumable' && (
            <button type="button" onClick={() => setModal('bc')} className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-cyan-800">
              <ShoppingCart className="h-4 w-4" />{tr('Nouveau bon de commande', 'سند طلب جديد')}
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2">
        {[
          ['equipment', Monitor, tr('Équipements (non consommables)', 'العتاد غير المستهلك')],
          ['consumable', PackageOpen, tr('Consommables', 'المستهلكات')],
        ].map(([id, Icon, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-black transition ${tab === id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>

      {feedback.message && (
        <div className={`flex items-center gap-3 rounded-xl border p-4 text-sm font-bold ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {feedback.type === 'success' ? <CheckCircle2 className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {tab === 'equipment' ? (
        <EquipmentOrders
          orders={orders} loading={loading} tr={tr} canWrite={canManageEquipment} saving={saving}
          onEdit={(order) => { setActiveOrder(order); setModal('om'); }}
          onEditC11={(order) => { setActiveOrder(order); setModal('edit_c11'); }}
          onEditBS={(order) => { setActiveOrder(order); setModal('edit_bs'); }}
          onAttachments={(order) => { setActiveOrder(order); setModal('attachments'); }}
          onDelete={async (order) => {
            const ok = await askConfirm({
              title: tr(`Supprimer l'ordre de mouvement ${order.reference_number} ?`, `حذف أمر التحرك ${order.reference_number}؟`),
              message: order.c11_document_id
                ? tr('Le C11, le bon de sortie et les entrées en stock liés seront supprimés en cascade. Les quantités seront retirées du stock.', 'سيتم حذف C11 ووثيقة الخروج وإدخالات المخزون المرتبطة بالتتابع، مع طرح الكميات من المخزون.')
                : tr('L’ordre de mouvement sera supprimé définitivement.', 'سيتم حذف أمر التحرك نهائياً.'),
              confirmLabel: tr('Supprimer', 'حذف'),
            });
            if (ok) post({ action: 'delete_order', id: order.id });
          }}
          onGenerateC11={(order) => { setActiveOrder(order); setModal('c11'); }}
          onReceive={(order) => { setActiveOrder(order); setModal('bs'); }}
          onPrint={openPrint}
          onPrintBS={printExitVoucher}
          unitLabel={(order, side) => (isAr ? order[`${side}_unit_name_ar`] || order[`${side}_unit_name`] : order[`${side}_unit_name_fr`] || order[`${side}_unit_name`])}
        />
      ) : (
        <ConsumableOrders
          orders={orders} loading={loading} tr={tr} isAr={isAr} canWrite={canManageConsumables}
          onEdit={(order) => { setActiveOrder(order); setModal('bc'); }}
          onAttachments={(order) => { setActiveOrder(order); setModal('attachments'); }}
        />
      )}

      <ModalErrorContext.Provider value={modalError}>
      {modal === 'om' && (
        <MovementOrderModal
          order={activeOrder} units={references.units} unitName={unitName} tr={tr} saving={saving} availableEquipment={availableEquipment}
          onClose={() => setModal(null)}
          onSubmit={(payload) => post({ action: 'save_equipment_order', ...payload })}
        />
      )}
      {modal === 'c11' && activeOrder && (
        <GenerateC11Modal
          order={activeOrder} tr={tr} saving={saving}
          onClose={() => setModal(null)}
          onSubmit={async (documentDate) => {
            const result = await post({ action: 'generate_c11', order_id: activeOrder.id, document_date: documentDate });
            if (result?.documentId) openPrint(result.documentId);
          }}
        />
      )}
      {modal === 'edit_c11' && activeOrder && (
        <EditC11Modal
          order={activeOrder} tr={tr} saving={saving}
          onClose={() => setModal(null)}
          onSubmit={(payload) => post({ action: 'update_c11', ...payload })}
        />
      )}
      {modal === 'bs' && activeOrder && (
        <ExitVoucherModal
          order={activeOrder} references={references} tr={tr} isAr={isAr} saving={saving}
          onClose={() => setModal(null)}
          onSubmit={(payload) => post({ action: 'receive_equipment', order_id: activeOrder.id, ...payload })}
        />
      )}
      {modal === 'edit_bs' && activeOrder && (
        <EditExitVoucherModal
          order={activeOrder} tr={tr} saving={saving}
          onClose={() => setModal(null)}
          onSubmit={(payload) => post({ action: 'update_exit_voucher', ...payload })}
        />
      )}
      {modal === 'bc' && (
        <PurchaseOrderModal
          order={activeOrder}
          consumables={references.consumables}
          consumableCategories={references.consumableCategories}
          unlinkedReceipts={unlinkedConsumableReceipts}
          tr={tr}
          isAr={isAr}
          saving={saving}
          onClose={() => setModal(null)}
          onSubmit={(payload) => post({ action: 'save_consumable_order', ...payload })}
        />
      )}
      {modal === 'attachments' && activeOrder && (
        <AcquisitionAttachmentsModal
          order={activeOrder} tr={tr} isAr={isAr}
          onClose={() => setModal(null)}
          onRefresh={() => loadOrders()}
        />
      )}
      </ModalErrorContext.Provider>
      {printDoc && (
        <OfficialDocumentModal document={printDoc} organization={references.organization} onClose={() => setPrintDoc(null)} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------
