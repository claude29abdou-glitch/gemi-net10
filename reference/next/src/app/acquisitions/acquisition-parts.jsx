'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PackagePlus, Truck, FileText, ClipboardList, Plus, Trash2, X, Save, Printer,
  CheckCircle2, AlertCircle, RefreshCw, Pencil, PackageOpen, ShoppingCart, Monitor,
  Paperclip, Upload, Download, ExternalLink, FileSpreadsheet,
} from 'lucide-react';
import Link from 'next/link';
import { useLanguage } from '@/components/LanguageProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import { usePermissions } from '@/lib/use-permissions';
import { getCategoryDisplayName, metadataFieldsForCategory, CONSUMABLE_METADATA_TEMPLATES, getUnitDisplayName } from '@/lib/metadata-fields';
import {
  EQUIPMENT_COMPONENT_TYPES, EQUIPMENT_COMPOSITION_PROFILES, componentTemplatesForProfile, defaultCompositionProfile,
  getDefaultCategoryForComponentType, isSerialLessComponentType, cleanComponentQuantity, itemCarriesOwnSerial,
  parseEquipmentComponents,
} from '@/lib/equipment-components';
import OfficialDocumentModal from '@/components/OfficialDocumentModal';
import CategorySelectGroup from '@/components/CategorySelectGroup';
import { readFileRows } from '@/lib/excel-client';
import { downloadTemplateExcel, downloadTemplateWord, mapRowFields, matchCategory, matchUnit } from '@/lib/import-templates';
import { formatDate, formatDateTime } from '@/lib/date-format';

// Helpers and props-only components of the Acquisitions page (moved out of page.jsx).

export const fieldClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';
export const labelClass = 'mb-1 block text-xs font-black text-slate-700';
export const today = () => new Date().toISOString().slice(0, 10);
export const money = (value) => Number(value || 0).toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const key = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()));
// « C11 07/2026 » → « 07/2026 » where the label C11 is already shown.
export const shortC11 = (value) => String(value || '').replace(/^C11\s+/i, '');

// Server error of the last save, provided by the page so that every modal shows it next to its buttons.
export const ModalErrorContext = React.createContext('');

export function Modal({ title, subtitle, onClose, children, footer, wide = false, error }) {
  const serverError = React.useContext(ModalErrorContext);
  // Problems found in the form mean the last click never reached the server: an older server error is stale then.
  const localMessages = (Array.isArray(error) ? error : [error]).filter(Boolean);
  const messages = localMessages.length ? localMessages : [serverError].filter(Boolean);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className={`flex max-h-[94vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? 'max-w-[1300px]' : 'max-w-[900px]'}`}>
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="font-black text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs font-semibold text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Fermer"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
        {messages.length > 0 && (
          <div role="alert" className="flex max-h-36 shrink-0 items-start gap-2 overflow-y-auto border-t border-rose-300 bg-rose-50 px-6 py-3 text-sm font-bold text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {messages.length === 1
              ? <span>{messages[0]}</span>
              : <ul className="list-disc space-y-0.5 ps-4">{messages.map((message) => <li key={message}>{message}</li>)}</ul>}
          </div>
        )}
        {footer &&<div className="flex justify-end gap-2 border-t bg-slate-50 px-6 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function StatusChip({ status, tr }) {
  const map = {
    Ordered: ['bg-slate-100 text-slate-700 border-slate-300', tr('O.M reçu', 'أمر التحرك مستلم')],
    C11Issued: ['bg-blue-50 text-blue-800 border-blue-300', tr('C11 établi', 'تم تحرير C11')],
    PartiallyReceived: ['bg-amber-50 text-amber-800 border-amber-300', tr('Réception partielle', 'استلام جزئي')],
    Received: ['bg-emerald-50 text-emerald-800 border-emerald-300', tr('Réceptionné', 'تم الاستلام')],
  };
  const [className, label] = map[status] || map.Ordered;
  return <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-black ${className}`}>{label}</span>;
}

export function Steps({ order, tr }) {
  const steps = [
    [tr('Ordre de mouvement', 'أمر التحرك'), true],
    [tr('C11', 'سند C11'), Boolean(order.c11_document_id)],
    [tr('Bon de sortie', 'وثيقة الخروج'), ['Received', 'PartiallyReceived'].includes(order.status)],
  ];
  return (
    <div className="flex items-center gap-1.5">
      {steps.map(([label, done], index) => (
        <React.Fragment key={label}>
          {index > 0 && <span className={`h-0.5 w-4 ${done ? 'bg-teal-500' : 'bg-slate-200'}`} />}
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${done ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
            {index + 1}. {label}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

export function EquipmentOrders({ orders, loading, tr, canWrite, saving, onEdit, onEditC11, onEditBS, onAttachments, onDelete, onGenerateC11, onReceive, onPrint, onPrintBS, unitLabel }) {
  if (!loading && orders.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
        <ClipboardList className="mx-auto h-10 w-10 text-slate-300" />
        <p className="mt-3 font-bold text-slate-600">{tr('Aucun ordre de mouvement enregistré.', 'لا يوجد أي أمر تحرك مسجل.')}</p>
        <p className="text-sm text-slate-400">{tr('Commencez par saisir l’O.M reçu de l’unité pourvoyeuse.', 'ابدأ بإدخال أمر التحرك المستلم من المصلحة الممونة.')}</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {orders.map((order) => {
        const totalExpected = order.lines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
        const totalReceived = order.lines.reduce((sum, line) => sum + Number(line.quantity_received || 0), 0);
        const attCount = order.attachments?.length || 0;
        return (
          <article key={order.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-black text-slate-900">{tr('O.M N°', 'أمر التحرك رقم')} <span dir="ltr" className="font-mono">{order.reference_number}</span></h3>
                  <StatusChip status={order.status} tr={tr} />
                </div>
                <p className="text-xs font-semibold text-slate-500">
                  {order.reference_date && <>{tr('du', 'بتاريخ')} <span dir="ltr">{formatDate(order.reference_date)}</span> · </>}
                  {order.plan_year && <>{tr('Plan d’équipement', 'مخطط التجهيز')} {order.plan_year}{order.is_out_of_plan ? ` (${tr('hors plan', 'خارج المخطط')})` : ''} · </>}
                  {unitLabel(order, 'supplier')} {tr('→', '←')} {unitLabel(order, 'receiving')}
                </p>
                <Steps order={order} tr={tr} />
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                {/* Attachments / Scanned files button */}
                <button
                  type="button"
                  onClick={() => onAttachments(order)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                  title={tr('Gérer et importer les documents scannés pour toutes les étapes', 'إدارة واستيراد الوثائق الممسوحة لجميع المراحل')}
                >
                  <Paperclip className="h-4 w-4 text-teal-600" />
                  <span>{tr('Scans & Pièces', 'الوثائق الممسوحة')}</span>
                  <span className={`ms-1 rounded-full px-1.5 py-0.5 text-[10px] font-black ${attCount > 0 ? 'bg-teal-100 text-teal-800' : 'bg-slate-100 text-slate-500'}`}>
                    {attCount}
                  </span>
                </button>

                {/* Print C11 */}
                {order.c11_document_id && (
                  <button type="button" onClick={() => onPrint(order.c11_document_id)} className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-black text-blue-800 hover:bg-blue-100 transition">
                    <Printer className="h-4 w-4" />C11 <span dir="ltr">{shortC11(order.c11_number)}</span>
                  </button>
                )}

                {/* Modify C11 */}
                {canWrite && order.c11_document_id && (
                  <button
                    type="button"
                    onClick={() => onEditC11(order)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100 transition"
                    title={tr('Modifier la date ou les données du C11', 'تعديل تاريخ أو بيانات سند C11')}
                  >
                    <Pencil className="h-3.5 w-3.5 text-blue-600" />
                    <span>{tr('Modifier C11', 'تعديل C11')}</span>
                  </button>
                )}

                {/* Modify O.M (Available at any stage) */}
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => onEdit(order)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                    title={tr('Modifier l’ordre de mouvement et synchroniser les références', 'تعديل أمر التحرك ومزامنة البيانات')}
                  >
                    <Pencil className="h-4 w-4 text-slate-500" />
                    <span>{tr('Modifier O.M', 'تعديل O.M')}</span>
                  </button>
                )}

                {/* Modify Bon de sortie */}
                {canWrite && order.exit_voucher_number && (
                  <button
                    type="button"
                    onClick={() => onEditBS(order)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition"
                    title={tr('Modifier le numéro, la date et les articles du bon de sortie', 'تعديل رقم وتاريخ ومواد وثيقة الخروج')}
                  >
                    <Pencil className="h-3.5 w-3.5 text-emerald-600" />
                    <span>{tr('Modifier B.S', 'تعديل B.S')}</span>
                  </button>
                )}

                {order.exit_voucher_number && (order.received_equipment?.length || order.received_consumables?.length) > 0 && (
                  <button type="button" onClick={() => onPrintBS(order)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50">
                    <Printer className="h-4 w-4" />{tr('Imprimer B.S', 'طباعة وثيقة الخروج')}
                  </button>
                )}

                {/* Receive Equipment (Detailed entry) */}
                {canWrite && ['C11Issued', 'PartiallyReceived'].includes(order.status) && (
                  <button type="button" onClick={() => onReceive(order)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-black text-white hover:bg-emerald-800 transition">
                    <Truck className="h-4 w-4" />{tr('Saisir le bon de sortie', 'إدخال وثيقة الخروج')}
                  </button>
                )}

                {canWrite && (
                  <button type="button" disabled={saving} onClick={() => onDelete(order)} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 transition" title={tr('Supprimer l’O.M et les pièces liées en cascade', 'حذف أمر التحرك والوثائق المرتبطة بالتتابع')}><Trash2 className="h-4 w-4" />{tr('Supprimer O.M', 'حذف O.M')}</button>
                )}

                {/* Initial O.M Actions */}
                {canWrite && order.status === 'Ordered' && (
                  <>
                    <button type="button" onClick={() => onGenerateC11(order)} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-black text-white hover:bg-blue-800 transition"><FileText className="h-4 w-4" />{tr('Établir le C11', 'تحرير سند C11')}</button>
                  </>
                )}
              </div>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-xs text-slate-500">
                    <th className="px-2 py-1.5 text-start">N°</th>
                    <th className="px-2 py-1.5 text-start">{tr('Désignation', 'التسمية')}</th>
                    <th className="px-2 py-1.5 text-center">{tr('Qté O.M', 'العدد المرتقب')}</th>
                    <th className="px-2 py-1.5 text-center">{tr('Qté reçue', 'العدد المستلم')}</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((line, index) => (
                    <tr key={line.id} className="border-b border-slate-100">
                      <td className="px-2 py-1.5 font-mono text-xs">{String(index + 1).padStart(2, '0')}</td>
                      <td className="px-2 py-1.5 font-semibold">{line.designation}{Number(line.quantity) === 0 && <span className="ms-2 text-[10px] font-black text-amber-700">{tr('(hors O.M)', '(خارج الأمر)')}</span>}</td>
                      <td className="px-2 py-1.5 text-center font-mono">{line.quantity}</td>
                      <td className={`px-2 py-1.5 text-center font-mono font-black ${Number(line.quantity_received) >= Number(line.quantity) && Number(line.quantity_received) > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>{line.quantity_received}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="text-xs font-black text-slate-700">
                    <td colSpan={2} className="px-2 py-1.5">
                      {order.exit_voucher_number && <>{tr('Bon de sortie N°', 'وثيقة الخروج رقم')} <span dir="ltr" className="font-mono">{order.exit_voucher_number}</span> {tr('du', 'بتاريخ')} <span dir="ltr">{formatDate(order.exit_voucher_date)}</span></>}
                    </td>
                    <td className="px-2 py-1.5 text-center font-mono">{totalExpected}</td>
                    <td className="px-2 py-1.5 text-center font-mono">{totalReceived}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function ConsumableOrders({ orders, loading, tr, isAr, canWrite, onEdit, onAttachments }) {
  if (!loading && orders.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
        <ShoppingCart className="mx-auto h-10 w-10 text-slate-300" />
        <p className="mt-3 font-bold text-slate-600">{tr('Aucun bon de commande enregistré.', 'لا يوجد أي سند طلب مسجل.')}</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {orders.map((order) => {
        const gross = order.lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unit_price), 0);
        const ht = gross * (1 - Number(order.discount_rate || 0) / 100);
        const ttc = ht * (1 + Number(order.vat_rate || 0) / 100);
        const attCount = order.attachments?.length || 0;
        return (
          <article key={order.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-black text-slate-900">{tr('Bon de commande N°', 'سند الطلب رقم')} <span dir="ltr" className="font-mono">{order.reference_number}</span></h3>
                <StatusChip status="Received" tr={tr} />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onAttachments(order)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                  title={tr('Gérer et importer les documents scannés (bon de commande, facture...)', 'إدارة واستيراد الوثائق الممسوحة (سند الطلب، الفاتورة...)')}
                >
                  <Paperclip className="h-4 w-4 text-cyan-600" />
                  <span>{tr('Scans & Factures', 'الوثائق والفواتير')}</span>
                  <span className={`ms-1 rounded-full px-1.5 py-0.5 text-[10px] font-black ${attCount > 0 ? 'bg-cyan-100 text-cyan-800' : 'bg-slate-100 text-slate-500'}`}>
                    {attCount}
                  </span>
                </button>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => onEdit(order)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50/80 px-3 py-1.5 text-xs font-bold text-cyan-800 hover:bg-cyan-100 transition"
                    title={tr('Modifier les informations du bon de commande', 'تعديل بيانات سند الطلب')}
                  >
                    <Pencil className="h-3.5 w-3.5 text-cyan-600" />
                    <span>{tr('Modifier', 'تعديل')}</span>
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 text-xs font-semibold text-slate-500">
              <span dir="ltr">{formatDate(order.reference_date)}</span>
              {order.supplier_name && <> · {tr('Fournisseur', 'المورد')}: {order.supplier_name}</>}
              {order.invoice_number && <> · {tr('Facture', 'الفاتورة')}: <span dir="ltr">{order.invoice_number}</span></>}
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-xs text-slate-500">
                    <th className="px-2 py-1.5 text-start">N°</th>
                    <th className="px-2 py-1.5 text-start">{tr('Article & Catégorie', 'المادة والصنف')}</th>
                    <th className="px-2 py-1.5 text-start">{tr('Marque & Spécifications', 'العلامة والمواصفات')}</th>
                    <th className="px-2 py-1.5 text-center">{tr('Qté', 'الكمية')}</th>
                    <th className="px-2 py-1.5 text-end">{tr('P.U', 'السعر الأحادي')}</th>
                    <th className="px-2 py-1.5 text-end">{tr('P. total', 'السعر الإجمالي')}</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((line, index) => {
                    let metadata = {};
                    try {
                      metadata = typeof line.effective_metadata_json === 'string'
                        ? JSON.parse(line.effective_metadata_json)
                        : (line.effective_metadata_json || line.metadata || {});
                    } catch { metadata = {}; }
                    const brand = line.brand || line.effective_brand || metadata.manufacturer || '';
                    const catName = isAr ? line.category_name_ar || line.category_name_fr : line.category_name_fr || line.category_name_ar;

                    // Technical specs summary excluding manufacturer
                    const specs = Object.entries(metadata)
                      .filter(([k, v]) => k !== 'manufacturer' && v !== undefined && v !== null && String(v).trim() !== '')
                      .map(([, v]) => String(v))
                      .join(' · ');

                    return (
                      <tr key={line.id} className="border-b border-slate-100 hover:bg-slate-50/50">
                        <td className="px-2 py-2 font-mono text-xs text-slate-400">{String(index + 1).padStart(2, '0')}</td>
                        <td className="px-2 py-2">
                          <div className="flex flex-col items-start">
                            {catName && (
                              <span className="inline-flex items-center rounded-md border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800 mb-0.5">
                                {catName}
                              </span>
                            )}
                            <span className="font-semibold text-slate-900">
                              {line.consumable_designation || line.designation}
                            </span>
                            {line.consumable_code && (
                              <span className="font-mono text-[10px] text-slate-400" dir="ltr">{line.consumable_code}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-xs">
                          {brand && (
                            <span className="me-1.5 inline-flex items-center rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-black text-slate-800">
                              {brand}
                            </span>
                          )}
                          {specs ? (
                            <span className="text-slate-600">{specs}</span>
                          ) : (!brand && <span className="text-slate-400">—</span>)}
                        </td>
                        <td className="px-2 py-2 text-center font-mono">
                          <span className="font-bold text-slate-900">{line.quantity}</span>
                          {line.unit_of_measure && (
                            <span className="ms-1 text-[11px] text-slate-500 font-normal">
                              {isAr ? getUnitDisplayName(line.unit_of_measure, 'ar') : getUnitDisplayName(line.unit_of_measure, 'fr')}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-end font-mono" dir="ltr">{money(line.unit_price)}</td>
                        <td className="px-2 py-2 text-end font-mono font-bold text-slate-900" dir="ltr">{money(Number(line.quantity) * Number(line.unit_price))}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="text-xs font-bold text-slate-700">
                  <tr><td colSpan={5} className="px-2 pt-2 text-end">{tr('Total brut', 'المجموع الخام')}</td><td className="px-2 pt-2 text-end font-mono" dir="ltr">{money(gross)}</td></tr>
                  <tr><td colSpan={5} className="px-2 text-end">{tr('Remise', 'التخفيض')} ({order.discount_rate}%) · {tr('Total HT', 'المجموع خارج الرسم')}</td><td className="px-2 text-end font-mono" dir="ltr">{money(ht)}</td></tr>
                  <tr className="text-sm font-black text-slate-900"><td colSpan={5} className="px-2 text-end">{tr('TVA', 'الرسم على القيمة المضافة')} ({order.vat_rate}%) · {tr('Total TTC', 'المجموع بكل الرسوم')}</td><td className="px-2 text-end font-mono" dir="ltr">{money(ttc)}</td></tr>
                </tfoot>
              </table>
            </div>
          </article>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 1: Ordre de mouvement
// ---------------------------------------------------------------------------
export function MovementOrderModal({ order, units, unitName, tr, saving, onClose, onSubmit, availableEquipment = [] }) {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [form, setForm] = useState(() => ({
    id: order?.id || '',
    reference_number: order?.reference_number || '',
    reference_date: order?.reference_date || today(),
    plan_year: order?.plan_year || String(new Date().getFullYear()),
    is_out_of_plan: Boolean(order?.is_out_of_plan),
    supplier_unit_id: order?.supplier_unit_id || '',
    receiving_unit_id: order?.receiving_unit_id || '',
    notes: order?.notes || '',
    lines: order?.lines?.length
      ? order.lines.map((line) => ({ id: line.id, key: key(), designation: line.designation, quantity: Math.max(Number(line.quantity), Number(line.quantity_received)) }))
      : [],
  }));
  const [existingMode, setExistingMode] = useState(!order || Boolean(order.linked_equipment?.length));
  const [selectedEquipmentIds, setSelectedEquipmentIds] = useState(() => (order?.linked_equipment || []).map((item) => item.id));
  const [equipmentSearch, setEquipmentSearch] = useState('');
  const movementUnits = units.filter((unit) => Boolean(unit.is_active) && !unit.parent_id);
  const selectableEquipment = [...(order?.linked_equipment || []), ...availableEquipment]
    .filter((item, index, all) => all.findIndex((candidate) => candidate.id === item.id) === index);
  const visibleEquipment = selectableEquipment.filter((item) => {
    const search = equipmentSearch.trim().toLowerCase();
    return !search || [item.inventory_number, item.designation, item.brand, item.model, item.serial_number]
      .some((value) => String(value || '').toLowerCase().includes(search));
  }).slice(0, 150);
  const [importError, setImportError] = useState('');
  const set = (changes) => setForm((current) => ({ ...current, ...changes }));
  const setLine = (lineKey, changes) => set({ lines: form.lines.map((line) => (line.key === lineKey ? { ...line, ...changes } : line)) });

  const handleImportOMFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    try {
      const rawRows = await readFileRows(file);
      if (!rawRows?.length) throw new Error(tr('Fichier vide ou sans données', 'الملف فارغ أو لا يحتوي على بيانات'));
      const first = mapRowFields(rawRows[0]);
      const supUnit = matchUnit(first.supplier_unit, movementUnits);
      const recUnit = matchUnit(first.recipient_unit, movementUnits);

      const parsedLines = rawRows.map((r) => {
        const c = mapRowFields(r);
        return {
          key: key(),
          designation: String(c.designation || c.article || '').trim(),
          quantity: Math.max(1, Math.floor(Number(c.quantity) || 1)),
        };
      }).filter((l) => l.designation);

      set({
        reference_number: first.om_number || form.reference_number,
        reference_date: first.om_date || form.reference_date,
        plan_year: first.plan_year || form.plan_year,
        is_out_of_plan: Boolean(first.is_out_of_plan),
        supplier_unit_id: supUnit?.id || form.supplier_unit_id,
        receiving_unit_id: recUnit?.id || form.receiving_unit_id,
        notes: first.notes || form.notes,
        lines: parsedLines.length > 0 ? parsedLines : form.lines,
      });
    } catch (err) {
      setImportError(err.message || tr('Erreur de lecture du fichier', 'خطأ في قراءة الملف'));
    }
  };

  return (
    <Modal
      wide
      title={order ? tr('Modifier l’ordre de mouvement', 'تعديل أمر التحرك') : tr('Nouvel ordre de mouvement (O.M)', 'أمر تحرك جديد (O.M)')}
      subtitle={tr('Étape 1 : saisie quantitative de l’O.M reçu de l’unité pourvoyeuse', 'المرحلة 1: الإدخال العددي لأمر التحرك المستلم من المصلحة الممونة')}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button type="button" disabled={saving} onClick={() => onSubmit({ ...form,
            existing_equipment_mode: existingMode,
            existing_equipment_ids: existingMode ? selectedEquipmentIds : (order?.linked_equipment?.length ? undefined : []),
            lines: existingMode ? [] : form.lines.map(({ id, designation, quantity }) => ({ id, designation, quantity })) })} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50">
            <Save className="h-4 w-4" />{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer l’O.M', 'حفظ أمر التحرك')}
          </button>
        </>
      )}
    >
      {/* Quick Download & Import Bar */}
      <div className="mb-4 p-3 bg-teal-50 border border-teal-200/80 rounded-xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-teal-700" />
          <span className="text-xs font-bold text-teal-900">
            {tr('Remplir automatiquement depuis un fichier Excel ou Word', 'الملء التلقائي من ملف Word أو Excel')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => downloadTemplateExcel('acquisition_om', isAr ? 'ar' : 'fr')}
            className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition shadow-2xs"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{tr('Modèle Excel', 'نموذج Excel')}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadTemplateWord('acquisition_om', isAr ? 'ar' : 'fr')}
            className="flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-lg transition shadow-2xs"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{tr('Modèle Word', 'نموذج Word')}</span>
          </button>
          <label className="flex items-center gap-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-bold rounded-lg cursor-pointer transition shadow-2xs">
            <Upload className="h-3.5 w-3.5" />
            <span>{tr('Choisir fichier...', 'اختيار ملف...')}</span>
            <input type="file" accept=".xlsx, .xls, .docx, .doc" className="hidden" onChange={handleImportOMFile} />
          </label>
        </div>
      </div>

      {importError && (
        <div className="mb-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
          {importError}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-4">
        <label><span className={labelClass}>{tr('N° O.M', 'رقم أمر التحرك')} *</span><input dir="ltr" value={form.reference_number} onChange={(e) => set({ reference_number: e.target.value })} placeholder="134/2026" className={`${fieldClass} font-mono`} /></label>
        <label><span className={labelClass}>{tr('Date O.M', 'تاريخ أمر التحرك')}</span><input type="date" value={form.reference_date} onChange={(e) => set({ reference_date: e.target.value })} className={fieldClass} /></label>
        <label><span className={labelClass}>{tr('Plan d’équipement', 'مخطط التجهيز')}</span><input dir="ltr" value={form.plan_year} onChange={(e) => set({ plan_year: e.target.value })} placeholder="2025" className={`${fieldClass} font-mono`} /></label>
        <label className="flex items-end gap-2 pb-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={form.is_out_of_plan} onChange={(e) => set({ is_out_of_plan: e.target.checked })} className="h-4 w-4" />{tr('Hors plan', 'خارج المخطط')}</label>
        <label className="sm:col-span-2"><span className={labelClass}>{tr('Unité pourvoyeuse', 'المصلحة الممونة')} *</span>
          <select value={form.supplier_unit_id} onChange={(e) => set({ supplier_unit_id: e.target.value })} className={fieldClass}>
            <option value="">—</option>
            {movementUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unitName(unit)}</option>)}
          </select>
        </label>
        <label className="sm:col-span-2"><span className={labelClass}>{tr('Unité destinataire', 'المصلحة المستلمة')} *</span>
          <select value={form.receiving_unit_id} onChange={(e) => set({ receiving_unit_id: e.target.value })} className={fieldClass}>
            <option value="">—</option>
            {movementUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unitName(unit)}</option>)}
          </select>
        </label>
        <p className="sm:col-span-4 text-xs text-slate-600">
          {tr('Seules ESG et les structures externes principales figurent ici. ', 'تظهر هنا ESG والهياكل الخارجية الرئيسية فقط. ')}
          <Link href="/settings?tab=structures" className="font-bold text-teal-700 underline">
            {tr('Ajouter une structure externe', 'إضافة هيكل خارجي')}
          </Link>
        </p>
        <label className="sm:col-span-4"><span className={labelClass}>{tr('Observations', 'ملاحظات')}</span><input value={form.notes} onChange={(e) => set({ notes: e.target.value })} className={fieldClass} /></label>
      </div>

      <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs font-bold">
        <button type="button" onClick={() => setExistingMode(true)} className={`rounded-lg px-3 py-2 ${existingMode ? 'bg-teal-700 text-white' : 'bg-white text-slate-700'}`}>{tr('Matériel déjà enregistré', 'عتاد مسجل مسبقًا')}</button>
        <button type="button" onClick={() => setExistingMode(false)} className={`rounded-lg px-3 py-2 ${!existingMode ? 'bg-teal-700 text-white' : 'bg-white text-slate-700'}`}>{tr('Nouvelle acquisition quantitative', 'اقتناء جديد بالقائمة العددية')}</button>
      </div>
      {existingMode ? <div className="mt-4 space-y-3">
        <p className="text-xs font-bold text-slate-600">{tr('Sélection vide au départ. Choisissez seulement les équipements de cet O.M ; les autres restent disponibles pour d’autres O.M.', 'القائمة فارغة في البداية. أضف فقط عتاد أمر التحرك هذا، ويبقى الباقي متاحًا لأوامر أخرى.')}</p>
        <input type="search" value={equipmentSearch} onChange={(event) => setEquipmentSearch(event.target.value)} placeholder={tr('Rechercher par inventaire, désignation ou série', 'ابحث برقم الجرد أو التسمية أو التسلسل')} className={fieldClass} />
        <button type="button" onClick={() => setSelectedEquipmentIds((current) => [...new Set([...current, ...visibleEquipment.map((item) => item.id)])])}
          className="rounded-lg border border-teal-300 px-3 py-1.5 text-xs font-bold text-teal-800">{tr('Ajouter les résultats affichés', 'إضافة النتائج الظاهرة')}</button>
        <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
          {visibleEquipment.map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-xs hover:bg-teal-50">
            <input type="checkbox" checked={selectedEquipmentIds.includes(item.id)} onChange={(event) => setSelectedEquipmentIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
            <span className="font-mono font-bold">{item.inventory_number}</span><span>{item.designation}</span>
          </label>)}
        </div>
        <div className="text-xs font-black text-teal-800">{tr('Sélection', 'المحدد')}: {selectedEquipmentIds.length}</div>
      </div> : <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-black text-slate-800">{tr('Matériel attendu (quantitatif)', 'العتاد المرتقب استلامه (عددي)')}</h3>
          <button type="button" onClick={() => set({ lines: [...form.lines, { key: key(), designation: '', quantity: 1 }] })} className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 px-3 py-1.5 text-xs font-black text-teal-800 hover:bg-teal-50"><Plus className="h-4 w-4" />{tr('Ajouter une ligne', 'إضافة سطر')}</button>
        </div>
        <table className="w-full text-sm">
          <thead><tr className="border-b text-xs text-slate-500"><th className="w-12 py-1.5 text-start">N°</th><th className="py-1.5 text-start">{tr('Désignation', 'التسمية')}</th><th className="w-32 py-1.5 text-center">{tr('Quantité', 'العدد')}</th><th className="w-10" /></tr></thead>
          <tbody>
            {form.lines.map((line, index) => (
              <tr key={line.key}>
                <td className="py-1 font-mono text-xs">{String(index + 1).padStart(2, '0')}</td>
                <td className="py-1 pe-2"><input value={line.designation} onChange={(e) => setLine(line.key, { designation: e.target.value })} placeholder="Laptop HP Firefly" className={fieldClass} /></td>
                <td className="py-1"><input type="number" min="1" value={line.quantity} onChange={(e) => setLine(line.key, { quantity: e.target.value })} className={`${fieldClass} text-center font-mono`} /></td>
                <td className="py-1 ps-2">{form.lines.length > 1 && <button type="button" onClick={() => set({ lines: form.lines.filter((item) => item.key !== line.key) })} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Step 2: C11 from the O.M
// ---------------------------------------------------------------------------
export function GenerateC11Modal({ order, tr, saving, onClose, onSubmit }) {
  const [documentDate, setDocumentDate] = useState(today());
  return (
    <Modal
      title={tr('Établir le C11', 'تحرير سند C11')}
      subtitle={tr(`Étape 2 : C11 établi à partir de l’O.M N° ${order.reference_number}`, `المرحلة 2: سند C11 انطلاقاً من أمر التحرك رقم ${order.reference_number}`)}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button type="button" disabled={saving || !documentDate} onClick={() => onSubmit(documentDate)} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50">
            <FileText className="h-4 w-4" />{saving ? tr('Création...', 'جاري الإنشاء...') : tr('Générer et imprimer le C11', 'إنشاء وطباعة سند C11')}
          </button>
        </>
      )}
    >
      <div className="space-y-4">
        <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-semibold text-blue-900">
          {tr('Un nouveau numéro C11 sera attribué automatiquement (ex. 01/2026). Les unités et les lignes reprennent celles de l’O.M.',
            'سيتم منح رقم C11 جديد آلياً (مثلاً 01/2026). الجهة الممونة والمستلمة وجدول العتاد مطابقة لأمر التحرك.')}
        </p>
        <label className="block max-w-xs"><span className={labelClass}>{tr('Date du C11 (saisie manuelle)', 'تاريخ سند C11 (يدوياً)')} *</span><input type="date" value={documentDate} onChange={(e) => setDocumentDate(e.target.value)} className={fieldClass} /></label>
        <table className="w-full text-sm">
          <thead><tr className="border-b text-xs text-slate-500"><th className="py-1.5 text-start">N°</th><th className="py-1.5 text-start">{tr('Désignation', 'التسمية')}</th><th className="py-1.5 text-center">{tr('Qté', 'العدد')}</th></tr></thead>
          <tbody>{order.lines.map((line, index) => (
            <tr key={line.id} className="border-b border-slate-100"><td className="py-1.5 font-mono text-xs">{String(index + 1).padStart(2, '0')}</td><td className="py-1.5 font-semibold">{line.designation}</td><td className="py-1.5 text-center font-mono">{line.quantity}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Step 3: Bon de sortie (detailed lines)
// ---------------------------------------------------------------------------
export function makeEquipmentRows(count, existing = []) {
  const rows = existing.slice(0, count);
  while (rows.length < count) rows.push({ key: key(), serial_number: '', inventory_number: '', componentSerials: {} });
  return rows;
}

// The O.M rarely details the material: guess a category (and composition) from the designation.
export function guessCategoryId(designation, categories) {
  const text = String(designation || '').toLowerCase();
  const byCode = (code) => categories.find((c) => String(c.code).toUpperCase() === code)?.id;
  if (/portable|laptop|notebook|محمول/.test(text)) return byCode('PC-PORT');
  if (/station|workstation|desktop|pc\b|poste|ordinateur|unité centrale|unite centrale|مكتبي|حاسوب|محطة/.test(text)) return byCode('PC-DESK');
  if (/écran|ecran|moniteur|monitor|شاش/.test(text)) return byCode('DISPLAYS');
  if (/imprimante|printer|scanner|طابع/.test(text)) return byCode('PRINTERS');
  if (/onduleur|ups/.test(text)) return byCode('UPS');
  if (/switch|routeur|router|شبك/.test(text)) return byCode('NETWORK');
  return undefined;
}

export function guessProfile(designation, category) {
  const text = String(designation || '').toLowerCase();
  if (/station|workstation|محطة/.test(text)) return 'WORKSTATION';
  if (/all[- ]?in[- ]?one|aio/.test(text)) return 'ALL_IN_ONE';
  return defaultCompositionProfile(category);
}

export function componentsForProfile(profile, line, categories, isAr) {
  return componentTemplatesForProfile(profile, line.brand, line.model, isAr ? 'ar' : 'fr', categories)
    .map((component) => ({ ...component, key: key() }));
}

export function newEquipmentLine({ lineId = '', designation = '', quantity = 1, categories, isAr }) {
  const categoryId = guessCategoryId(designation, categories) || categories[0]?.id || '';
  const category = categories.find((c) => c.id === categoryId);
  const profile = guessProfile(designation, category);
  const line = {
    key: key(), line_id: lineId, kind: 'equipment', designation, category_id: categoryId, brand: '', model: '',
    quantity, consumable_id: '', serialPaste: '', pasteTarget: 'main', rows: makeEquipmentRows(quantity),
    profile, compositionTouched: false,
  };
  line.components = componentsForProfile(profile, line, categories, isAr);
  return line;
}

// Column a pasted list of serial numbers goes to: the item itself when it carries its own
// serial number (single item, laptop, all-in-one), otherwise a component that carries one
// (a desktop set has none of its own: its system unit does).
export function effectivePasteTarget(line) {
  const components = line.components || [];
  const ownSerial = itemCarriesOwnSerial(components);
  const tracked = components.filter((component) => component.tracks_serial);
  if (line.pasteTarget === 'main' && ownSerial) return 'main';
  if (tracked.some((component) => component.key === line.pasteTarget)) return line.pasteTarget;
  if (ownSerial) return 'main';
  return tracked[0]?.key || null;
}

export function ExitVoucherModal({ order, references, tr, isAr, saving, onClose, onSubmit }) {
  const { categories, locations, consumables } = references;
  const [header, setHeader] = useState({
    exit_voucher_number: order.exit_voucher_number || order.reference_number || '',
    exit_voucher_date: today(),
    location_id: '',
  });
  const [lines, setLines] = useState(() => order.lines
    .map((line) => ({ line, remaining: Math.max(0, Number(line.quantity) - Number(line.quantity_received)) }))
    .filter(({ remaining }) => remaining > 0)
    .map(({ line, remaining }) => newEquipmentLine({ lineId: line.id, designation: line.designation, quantity: remaining, categories, isAr })));
  const [error, setError] = useState('');
  // Every problem found by the last "Enregistrer", and the lines concerned (highlighted until edited).
  const [problems, setProblems] = useState([]);
  const [invalidLines, setInvalidLines] = useState(() => new Set());
  const [bsImportMsg, setBsImportMsg] = useState('');
  const [selectedExistingIds, setSelectedExistingIds] = useState([]);
  const [existingSearch, setExistingSearch] = useState('');
  const linkedEquipment = order.linked_equipment || [];
  const remainingExisting = linkedEquipment.filter((item) => !item.received_at);

  if (linkedEquipment.length) {
    const visibleExisting = remainingExisting.filter((item) => {
      const term = existingSearch.trim().toLowerCase();
      return !term || [item.inventory_number, item.designation, item.serial_number]
        .some((value) => String(value || '').toLowerCase().includes(term));
    });
    // Why "Enregistrer" is disabled, shown next to it instead of a silent grey button.
    const blockedReason = !remainingExisting.length
      ? tr('Tous les équipements de cet O.M sont déjà réceptionnés.', 'تم استلام كل عتاد أمر التحرك هذا.')
      : selectedExistingIds.length !== remainingExisting.length
        ? tr(`Sélectionnez les ${remainingExisting.length} équipements restants de cet O.M pour enregistrer (un bon de sortie couvre tout l’O.M).`,
          `حدد كل العتاد المتبقي لأمر التحرك هذا (${remainingExisting.length}) للحفظ (وثيقة الخروج تشمل كامل أمر التحرك).`)
        : '';
    return <Modal wide title={tr('Bon de sortie pour matériel déjà enregistré', 'وثيقة الخروج لعتاد مسجل مسبقًا')}
      subtitle={tr(`O.M ${order.reference_number} · C11 ${shortC11(order.c11_number)}`, `أمر التحرك ${order.reference_number} · سند C11 ${shortC11(order.c11_number)}`)}
      onClose={onClose} footer={<>
        <span className={`me-auto self-center text-xs font-black ${blockedReason ? 'text-amber-800' : 'text-teal-800'}`}>
          {tr('Sélection', 'المحدد')}: {selectedExistingIds.length} / {remainingExisting.length}
          {blockedReason && <span className="mt-0.5 block font-bold">{blockedReason}</span>}
        </span>
        <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
        <button type="button" title={blockedReason || undefined} disabled={saving || Boolean(blockedReason)} onClick={() => onSubmit({ ...header,
          equipment: [], consumables: [], existing_equipment_ids: selectedExistingIds })}
          className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50">{tr('Enregistrer le bon de sortie', 'حفظ وثيقة الخروج')}</button>
      </>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label><span className={labelClass}>{tr('N° bon de sortie', 'رقم وثيقة الخروج')}</span><input value={header.exit_voucher_number} onChange={(event) => setHeader({ ...header, exit_voucher_number: event.target.value })} className={fieldClass} /></label>
        <label><span className={labelClass}>{tr('Date', 'التاريخ')}</span><input type="date" value={header.exit_voucher_date} onChange={(event) => setHeader({ ...header, exit_voucher_date: event.target.value })} className={fieldClass} /></label>
        <label><span className={labelClass}>{tr('Magasin', 'المخزن')}</span><select value={header.location_id || 'loc-main'} onChange={(event) => setHeader({ ...header, location_id: event.target.value })} className={fieldClass}>
          {locations.map((location) => <option key={location.id} value={location.id}>{isAr ? location.name_ar || location.name : location.name_fr || location.name}</option>)}
        </select></label>
      </div>
      <p className="mt-4 text-xs font-bold text-slate-600">{tr('La liste démarre vide. Sélectionnez les équipements de cet O.M. Pour plusieurs bons de sortie, créez un O.M par groupe.', 'تبدأ القائمة فارغة. حدد عتاد أمر التحرك هذا. لوثائق خروج متعددة، أنشئ أمر تحرك لكل مجموعة.')}</p>
      <input type="search" value={existingSearch} onChange={(event) => setExistingSearch(event.target.value)} placeholder={tr('Rechercher un équipement', 'البحث عن عتاد')} className={`${fieldClass} mt-2`} />
      <button type="button" onClick={() => setSelectedExistingIds(remainingExisting.map((item) => item.id))}
        className="mt-2 rounded-lg border border-teal-300 px-3 py-1.5 text-xs font-bold text-teal-800">{tr('Sélectionner tout le groupe de cet O.M', 'تحديد كامل مجموعة أمر التحرك')}</button>
      <div className="mt-3 max-h-80 overflow-auto rounded-xl border border-slate-200">
        {visibleExisting.map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-xs hover:bg-teal-50">
          <input type="checkbox" checked={selectedExistingIds.includes(item.id)} onChange={(event) => setSelectedExistingIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
          <span className="font-mono font-bold">{item.inventory_number}</span><span>{item.designation}</span>
        </label>)}
      </div>
    </Modal>;
  }

  const handleImportBSFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBsImportMsg('');
    setError('');
    try {
      const rawRows = await readFileRows(file);
      if (!rawRows?.length) throw new Error(tr('Fichier vide ou sans données', 'الملف فارغ أو لا يحتوي على بيانات'));
      const first = mapRowFields(rawRows[0]);
      if (first.exit_voucher_number) {
        setHeader((prev) => ({
          ...prev,
          exit_voucher_number: first.exit_voucher_number || prev.exit_voucher_number,
          exit_voucher_date: first.exit_voucher_date || prev.exit_voucher_date,
        }));
      }

      // Collect serials from file
      const serials = rawRows.map((r) => mapRowFields(r).serial_number).filter(Boolean);
      if (serials.length > 0) {
        setLines((current) => {
          let serialIdx = 0;
          return current.map((line) => {
            if (line.kind !== 'equipment') return line;
            const target = effectivePasteTarget(line);
            const needed = line.rows.length;
            const lineSerials = serials.slice(serialIdx, serialIdx + needed);
            serialIdx += needed;
            if (lineSerials.length === 0) return line;

            const rows = line.rows.map((row, index) => {
              if (lineSerials[index] === undefined) return row;
              return target === 'main'
                ? { ...row, serial_number: lineSerials[index] }
                : { ...row, componentSerials: { ...(row.componentSerials || {}), [target]: lineSerials[index] } };
            });
            return { ...line, rows };
          });
        });
        setBsImportMsg(tr(`${serials.length} numéro(s) de série importé(s) avec succès !`, `تم استيراد ${serials.length} رقم تسلسلي بنجاح!`));
      }
    } catch (err) {
      setError(err.message || tr('Erreur lors de la lecture du fichier', 'خطأ أثناء قراءة الملف'));
    }
  };

  const updateLine = (lineKey, changes) => {
    setInvalidLines((current) => {
      if (!current.has(lineKey)) return current;
      const next = new Set(current);
      next.delete(lineKey);
      return next;
    });
    setLineValues(lineKey, changes);
  };

  const setLineValues = (lineKey, changes) => setLines((current) => current.map((line) => {
    if (line.key !== lineKey) return line;
    const next = { ...line, ...changes };
    if (changes.quantity !== undefined) {
      next.rows = makeEquipmentRows(Math.max(0, Math.min(500, Math.floor(Number(changes.quantity) || 0))), line.rows);
    }
    // While the composition was not edited by hand, follow the chosen category.
    if (changes.category_id !== undefined && !line.compositionTouched) {
      next.profile = guessProfile(next.designation, categories.find((c) => c.id === changes.category_id));
      next.components = componentsForProfile(next.profile, next, categories, isAr);
    }
    return next;
  }));

  const setProfile = (line, profile) => updateLine(line.key, {
    profile,
    compositionTouched: true,
    components: profile === 'CUSTOM' ? line.components : componentsForProfile(profile, line, categories, isAr),
  });

  const updateComponent = (line, componentKey, changes) => updateLine(line.key, {
    compositionTouched: true,
    profile: line.profile === 'SINGLE' ? 'CUSTOM' : line.profile,
    components: line.components.map((component) => {
      if (component.key !== componentKey) return component;
      const next = { ...component, ...changes };
      if (changes.component_type) {
        next.tracks_serial = !isSerialLessComponentType(changes.component_type);
        next.category_id = getDefaultCategoryForComponentType(changes.component_type, categories)?.id || component.category_id;
        const typeInfo = EQUIPMENT_COMPONENT_TYPES.find((t) => t.value === changes.component_type);
        const previousLabel = EQUIPMENT_COMPONENT_TYPES.find((t) => t.value === component.component_type);
        if (!component.designation || component.designation === previousLabel?.label_fr || component.designation === previousLabel?.label_ar) {
          next.designation = changes.component_type === 'OTHER' ? '' : (isAr ? typeInfo?.label_ar : typeInfo?.label_fr) || '';
        }
      }
      return next;
    }),
  });

  const addComponent = (line) => updateLine(line.key, {
    compositionTouched: true,
    profile: line.profile === 'SINGLE' ? 'CUSTOM' : line.profile,
    components: [...line.components, {
      key: key(), component_type: 'OTHER', designation: '', brand: '', model: '', tracks_serial: true, quantity: 1,
      category_id: getDefaultCategoryForComponentType('OTHER', categories)?.id || null,
    }],
  });

  const removeComponent = (line, componentKey) => updateLine(line.key, {
    compositionTouched: true,
    components: line.components.filter((component) => component.key !== componentKey),
    rows: line.rows.map((row) => {
      const componentSerials = { ...(row.componentSerials || {}) };
      delete componentSerials[componentKey];
      return { ...row, componentSerials };
    }),
  });

  const setRowSerial = (line, rowKey, target, value) => updateLine(line.key, {
    rows: line.rows.map((row) => {
      if (row.key !== rowKey) return row;
      if (target === 'main') return { ...row, serial_number: value };
      return { ...row, componentSerials: { ...(row.componentSerials || {}), [target]: value } };
    }),
  });

  const applySerialPaste = (line) => {
    const serials = line.serialPaste.split(/[\n;\t,]+/).map((value) => value.trim()).filter(Boolean);
    if (serials.length === 0) return;
    const target = effectivePasteTarget(line);
    if (!target) return;
    const count = Math.max(serials.length, line.rows.length);
    const rows = makeEquipmentRows(count, line.rows).map((row, index) => {
      if (serials[index] === undefined) return row;
      return target === 'main'
        ? { ...row, serial_number: serials[index] }
        : { ...row, componentSerials: { ...(row.componentSerials || {}), [target]: serials[index] } };
    });
    setLines((current) => current.map((item) => (item.key === line.key ? { ...item, rows, quantity: count, serialPaste: '' } : item)));
  };

  const addExtraLine = (kind) => setLines((current) => [...current, kind === 'equipment'
    ? newEquipmentLine({ categories, isAr })
    : {
      key: key(), line_id: '', kind, designation: '', category_id: categories[0]?.id || '', brand: '', model: '',
      quantity: 1, consumable_id: '', serialPaste: '', pasteTarget: 'main', rows: makeEquipmentRows(1),
      profile: 'SINGLE', components: [], compositionTouched: false,
    }]);

  const submit = () => {
    const equipment = [];
    const consumableLines = [];
    const found = [];
    const badLines = new Set();
    const serialOwners = [];
    const flag = (line, message) => { found.push(message); badLines.add(line.key); };
    lines.forEach((line, index) => {
      const quantity = Math.floor(Number(line.quantity) || 0);
      if (quantity <= 0) return;
      const name = line.designation?.trim()
        ? tr(`Ligne ${index + 1} « ${line.designation.trim()} »`, `السطر ${index + 1} «${line.designation.trim()}»`)
        : tr(`Ligne ${index + 1}`, `السطر ${index + 1}`);
      if (line.kind === 'equipment') {
        if (!line.category_id) flag(line, tr(`${name} : choisissez la catégorie.`, `${name}: اختر صنف العتاد.`));
        if ((line.components || []).some((component) => !String(component.designation || '').trim())) {
          flag(line, tr(`${name} : donnez une désignation à chaque composant.`, `${name}: أدخل تسمية كل مكوّن.`));
        }
        const ownSerial = itemCarriesOwnSerial(line.components);
        line.rows.slice(0, quantity).forEach((row) => {
          if (ownSerial) serialOwners.push({ value: row.serial_number, lineKey: line.key });
          (line.components || []).forEach((component) => {
            if (component.tracks_serial) serialOwners.push({ value: row.componentSerials?.[component.key], lineKey: line.key });
          });
        });
        line.rows.slice(0, quantity).forEach((row) => equipment.push({
          line_id: line.line_id || null,
          category_id: line.category_id,
          designation: line.designation,
          brand: line.brand,
          model: line.model,
          // A desktop set has no serial number of its own (its system unit carries it);
          // a laptop / all-in-one keeps the device's own serial number.
          serial_number: ownSerial ? row.serial_number : '',
          inventory_number: row.inventory_number,
          components: (line.components || []).map((component) => ({
            component_type: component.component_type,
            designation: component.designation.trim(),
            brand: component.brand || '',
            model: component.model || '',
            category_id: component.category_id || null,
            serial_number: component.tracks_serial ? String(row.componentSerials?.[component.key] || '').trim() : '',
            quantity: component.tracks_serial ? 1 : cleanComponentQuantity(component.quantity),
          })),
        }));
      } else {
        const article = consumables.find((item) => item.id === line.consumable_id);
        if (!article && !line.designation.trim()) flag(line, tr(`${name} : indiquez l’article consommable.`, `${name}: حدد المادة المستهلكة.`));
        consumableLines.push({
          line_id: line.line_id || null,
          consumable_id: line.consumable_id || null,
          designation: article ? article.designation : line.designation,
          quantity,
        });
      }
    });
    // Duplicate serial numbers: list each one once and highlight every line where it was typed.
    const bySerial = new Map();
    serialOwners.forEach(({ value, lineKey }) => {
      const serial = String(value || '').trim().toUpperCase();
      if (!serial) return;
      bySerial.set(serial, [...(bySerial.get(serial) || []), lineKey]);
    });
    bySerial.forEach((lineKeys, serial) => {
      if (lineKeys.length < 2) return;
      found.push(tr(`Le numéro de série ${serial} est saisi ${lineKeys.length} fois.`, `الرقم التسلسلي ${serial} مُدخل ${lineKeys.length} مرات.`));
      lineKeys.forEach((lineKey) => badLines.add(lineKey));
    });
    if (found.length === 0 && equipment.length === 0 && consumableLines.length === 0) found.push(tr('Aucune ligne à enregistrer.', 'لا يوجد أي سطر للحفظ.'));
    setError('');
    setProblems(found);
    setInvalidLines(badLines);
    if (found.length > 0) {
      const firstBad = lines.find((line) => badLines.has(line.key));
      if (firstBad) {
        requestAnimationFrame(() => document.getElementById(`bs-line-${firstBad.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      }
      return;
    }
    onSubmit({ ...header, equipment, consumables: consumableLines });
  };

  const equipmentCount = lines.filter((line) => line.kind === 'equipment').reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const componentCount = lines.filter((line) => line.kind === 'equipment')
    .reduce((sum, line) => sum + (Number(line.quantity) || 0) * (line.components?.length || 0), 0);
  const consumableCount = lines.filter((line) => line.kind === 'consumable').reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);

  return (
    <Modal
      wide
      title={tr('Bon de sortie — entrée détaillée en magasin', 'وثيقة الخروج — الإدخال المفصل إلى المخزن')}
      subtitle={tr(`Étape 3 · O.M ${order.reference_number} · C11 ${shortC11(order.c11_number)}`, `المرحلة 3 · أمر التحرك ${order.reference_number} · سند C11 ${shortC11(order.c11_number)}`)}
      onClose={onClose}
      error={[error, ...problems]}
      footer={(
        <>
          <span className="me-auto self-center text-xs font-bold text-slate-600">
            {equipmentCount} {tr('équipement(s)', 'جهاز')}
            {componentCount > 0 && <> ({componentCount} {tr('composant(s)', 'مكوّن')})</>} · {consumableCount} {tr('unité(s) accessoires / consommables', 'وحدة ملحقات / مستهلكات')}
          </span>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button type="button" disabled={saving} onClick={submit} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50">
            <Truck className="h-4 w-4" />{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer et entrer en magasin', 'حفظ وإدخال إلى المخزن')}
          </button>
        </>
      )}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <label><span className={labelClass}>{tr('N° bon de sortie', 'رقم وثيقة الخروج')}</span><input dir="ltr" value={header.exit_voucher_number} onChange={(e) => setHeader({ ...header, exit_voucher_number: e.target.value })} className={`${fieldClass} font-mono`} /><small className="mt-1 block text-[11px] font-semibold text-slate-500">{tr('Repris de l’O.M, modifiable.', 'يُنسخ من أمر التحرك ويمكن تعديله.')}</small></label>
        <label><span className={labelClass}>{tr('Date de réception', 'تاريخ الاستلام')}</span><input type="date" value={header.exit_voucher_date} onChange={(e) => setHeader({ ...header, exit_voucher_date: e.target.value })} className={fieldClass} /></label>
        <label><span className={labelClass}>{tr('Emplacement de stockage', 'موقع التخزين')}</span>
          <select value={header.location_id} onChange={(e) => setHeader({ ...header, location_id: e.target.value })} className={fieldClass}>
            <option value="">{tr('Par défaut', 'افتراضي')}</option>
            {locations.map((location) => <option key={location.id} value={location.id}>{location.code} — {isAr ? location.name_ar || location.name : location.name_fr || location.name}</option>)}
          </select>
        </label>
      </div>

      {/* Quick Download & Import Bar */}
      <div className="mt-4 p-3 bg-teal-50 border border-teal-200/80 rounded-xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-teal-700" />
          <span className="text-xs font-bold text-teal-900">
            {tr('Importer les numéros de série depuis un fichier Excel ou Word', 'استيراد الأرقام التسلسلية من ملف Word أو Excel')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => downloadTemplateExcel('bon_de_sortie', isAr ? 'ar' : 'fr')}
            className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition shadow-2xs"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{tr('Modèle Excel', 'نموذج Excel')}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadTemplateWord('bon_de_sortie', isAr ? 'ar' : 'fr')}
            className="flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-lg transition shadow-2xs"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{tr('Modèle Word', 'نموذج Word')}</span>
          </button>
          <label className="flex items-center gap-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-bold rounded-lg cursor-pointer transition shadow-2xs">
            <Upload className="h-3.5 w-3.5" />
            <span>{tr('Choisir fichier...', 'اختيار ملف...')}</span>
            <input type="file" accept=".xlsx, .xls, .docx, .doc" className="hidden" onChange={handleImportBSFile} />
          </label>
        </div>
      </div>
      {bsImportMsg && (
        <div className="mt-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{bsImportMsg}</span>
        </div>
      )}


      <div className="mt-5 space-y-4">
        {lines.map((line, index) => (
          <section key={line.key} id={`bs-line-${line.key}`} className={`rounded-2xl border-2 p-4 ${invalidLines.has(line.key) ? 'border-rose-400 bg-rose-50/60 ring-2 ring-rose-200' : line.kind === 'equipment' ? 'border-teal-200 bg-teal-50/40' : 'border-cyan-200 bg-cyan-50/40'}`}>
            <div className="flex flex-wrap items-end gap-3">
              <span className="pb-2 font-mono text-sm font-black text-slate-500">{String(index + 1).padStart(2, '0')}</span>
              <label className="w-56"><span className={labelClass}>{tr('Type', 'النوع')}</span>
                <select value={line.kind} onChange={(e) => updateLine(line.key, { kind: e.target.value })} className={fieldClass}>
                  <option value="equipment">{tr('Équipement (N° série)', 'عتاد (رقم تسلسلي)')}</option>
                  <option value="consumable">{tr('Accessoire / consommable', 'ملحق / مستهلك')}</option>
                </select>
              </label>
              {line.kind === 'equipment' ? (
                <>
                  <label className="min-w-[200px] flex-1"><span className={labelClass}>{tr('Désignation', 'التسمية')}</span><input value={line.designation} onChange={(e) => updateLine(line.key, { designation: e.target.value })} className={fieldClass} /></label>
                  <label className="w-56"><span className={labelClass}>{tr('Catégorie', 'الصنف')}</span>
                    <select value={line.category_id} onChange={(e) => updateLine(line.key, { category_id: e.target.value })} className={fieldClass}>
                      <CategorySelectGroup categories={categories} language={isAr ? 'ar' : 'fr'} isConsumable={false} />
                    </select>
                  </label>
                  <label className="w-32"><span className={labelClass}>{tr('Marque', 'العلامة')}</span><input value={line.brand} onChange={(e) => updateLine(line.key, { brand: e.target.value })} className={fieldClass} /></label>
                  <label className="w-32"><span className={labelClass}>{tr('Modèle', 'النموذج')}</span><input value={line.model} onChange={(e) => updateLine(line.key, { model: e.target.value })} className={fieldClass} /></label>
                </>
              ) : (
                <>
                  <label className="min-w-[220px] flex-1"><span className={labelClass}>{tr('Article en stock', 'المادة في المخزون')}</span>
                    <select value={line.consumable_id} onChange={(e) => updateLine(line.key, { consumable_id: e.target.value })} className={fieldClass}>
                      <option value="">{tr('— Nouvel article (désignation ci-contre) —', '— مادة جديدة (حسب التسمية) —')}</option>
                      {consumables.map((item) => <option key={item.id} value={item.id}>{item.code} — {item.designation}</option>)}
                    </select>
                  </label>
                  {!line.consumable_id && <label className="min-w-[200px] flex-1"><span className={labelClass}>{tr('Désignation', 'التسمية')}</span><input value={line.designation} onChange={(e) => updateLine(line.key, { designation: e.target.value })} placeholder="Sacoche HP" className={fieldClass} /></label>}
                </>
              )}
              <label className="w-24"><span className={labelClass}>{tr('Qté', 'العدد')}</span><input type="number" min="0" value={line.quantity} onChange={(e) => updateLine(line.key, { quantity: e.target.value })} className={`${fieldClass} text-center font-mono`} /></label>
              {!line.line_id && <button type="button" onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} className="mb-1 rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>}
            </div>

            {line.kind === 'equipment' && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="w-72"><span className={labelClass}>{tr('Composition de chaque unité', 'تركيب كل وحدة')}</span>
                    <select value={line.profile} onChange={(e) => setProfile(line, e.target.value)} className={fieldClass}>
                      {EQUIPMENT_COMPOSITION_PROFILES.map((profile) => <option key={profile.value} value={profile.value}>{isAr ? profile.label_ar : profile.label_fr}</option>)}
                    </select>
                  </label>
                  <p className="flex-1 pb-2 text-[11px] font-semibold text-slate-500">
                    {tr(
                      'L’O.M est souvent peu détaillé : complétez librement la liste (écran, unité centrale, clavier, câbles, carte graphique, sacoche…). Chaque composant reçoit son propre N° de série.',
                      'غالباً ما يكون أمر التحرك غير مفصل: أكمل القائمة بحرية (شاشة، وحدة مركزية، لوحة مفاتيح، كوابل، بطاقة رسومية، حقيبة…). لكل مكوّن رقمه التسلسلي.'
                    )}
                  </p>
                  <button type="button" onClick={() => addComponent(line)} className="mb-1 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-black text-white hover:bg-teal-800">
                    <Plus className="h-4 w-4" />{tr('Ajouter un composant / accessoire', 'إضافة مكوّن / ملحق')}
                  </button>
                </div>

                {line.components.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {line.components.map((component, cIdx) => (
                      <div key={component.key} className="grid grid-cols-[28px_230px_1fr_120px_120px_170px_36px] items-end gap-2">
                        <span className="pb-2 text-center font-mono text-xs font-black text-slate-400">{cIdx + 1}</span>
                        <label><span className={labelClass}>{tr('Type', 'النوع')}</span>
                          <select value={component.component_type} onChange={(e) => updateComponent(line, component.key, { component_type: e.target.value })} className={fieldClass}>
                            {EQUIPMENT_COMPONENT_TYPES.map((type) => <option key={type.value} value={type.value}>{isAr ? type.label_ar : type.label_fr}</option>)}
                          </select>
                        </label>
                        <label><span className={labelClass}>{tr('Désignation', 'التسمية')} *</span>
                          <input value={component.designation} onChange={(e) => updateComponent(line, component.key, { designation: e.target.value })} placeholder={tr('ex. Carte graphique RTX A4000', 'مثال: بطاقة رسومية')} className={fieldClass} />
                        </label>
                        <label><span className={labelClass}>{tr('Marque', 'العلامة')}</span><input value={component.brand || ''} onChange={(e) => updateComponent(line, component.key, { brand: e.target.value })} className={fieldClass} /></label>
                        <label><span className={labelClass}>{tr('Modèle', 'النموذج')}</span><input value={component.model || ''} onChange={(e) => updateComponent(line, component.key, { model: e.target.value })} className={fieldClass} /></label>
                        <div className="flex items-end gap-2">
                          <label className="mb-2.5 flex items-center gap-1.5 whitespace-nowrap text-xs font-black text-slate-700" title={tr('Décochez pour un accessoire simple compté en quantité (câbles…)', 'ألغِ التحديد للملحقات البسيطة التي تُعد بالكمية (كوابل…)')}>
                            <input type="checkbox" checked={component.tracks_serial} onChange={(e) => updateComponent(line, component.key, { tracks_serial: e.target.checked })} className="h-4 w-4 accent-teal-700" />
                            {tr('N° série', 'رقم تسلسلي')}
                          </label>
                          {!component.tracks_serial && (
                            <label className="w-16"><span className={labelClass}>{tr('Qté', 'العدد')}</span>
                              <input type="number" min="1" max="999" value={component.quantity ?? 1} onChange={(e) => updateComponent(line, component.key, { quantity: e.target.value })} className={`${fieldClass} px-2 text-center font-mono`} />
                            </label>
                          )}
                        </div>
                        <button type="button" onClick={() => removeComponent(line, component.key)} className="mb-1 rounded-lg p-2 text-rose-600 hover:bg-rose-50" aria-label={tr('Retirer le composant', 'حذف المكوّن')}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </div>
                )}

                {Number(line.quantity) > 0 && (() => {
                  const ownSerial = itemCarriesOwnSerial(line.components);
                  const tracked = line.components.filter((component) => component.tracks_serial);
                  const counted = line.components.filter((component) => !component.tracks_serial);
                  const pasteTarget = effectivePasteTarget(line);
                  return (
                  <div className="mt-4 grid gap-3 lg:grid-cols-[240px_1fr]">
                    <div>
                      {pasteTarget ? (
                        <>
                          <span className={labelClass}>{tr('Coller une liste de N° de série (un par ligne)', 'لصق قائمة أرقام تسلسلية (رقم في كل سطر)')}</span>
                          <select value={pasteTarget} onChange={(e) => updateLine(line.key, { pasteTarget: e.target.value })} className={`${fieldClass} mb-1 text-xs`}>
                            {ownSerial && <option value="main">{tr('→ N° de série de l’appareil', '→ الرقم التسلسلي للجهاز')}</option>}
                            {tracked.map((component) => <option key={component.key} value={component.key}>→ {component.designation || tr('(sans nom)', '(بدون اسم)')}</option>)}
                          </select>
                          <textarea rows={4} dir="ltr" value={line.serialPaste} onChange={(e) => updateLine(line.key, { serialPaste: e.target.value })} className={`${fieldClass} font-mono text-xs`} />
                          <button type="button" onClick={() => applySerialPaste(line)} className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-black text-teal-800 hover:bg-teal-50">{tr('Répartir sur les lignes', 'توزيع على الأسطر')}</button>
                        </>
                      ) : (
                        <p className="rounded-lg bg-slate-50 p-2 text-xs font-semibold text-slate-500">{tr('Aucun composant avec N° de série.', 'لا يوجد مكوّن برقم تسلسلي.')}</p>
                      )}
                      {counted.length > 0 && (
                        <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px] font-semibold text-slate-600">
                          {tr('Par unité, sans N° de série :', 'لكل وحدة، دون رقم تسلسلي:')} {counted.map((component) => `${component.designation || '…'} × ${cleanComponentQuantity(component.quantity)}`).join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-slate-100">
                          <tr>
                            <th className="px-2 py-1.5 text-start">N°</th>
                            {ownSerial && <th className="min-w-[150px] px-2 py-1.5 text-start">{line.components.length > 0 ? tr('S/N — Appareil', 'S/N — الجهاز') : tr('N° de série', 'الرقم التسلسلي')}</th>}
                            {tracked.map((component) => (
                              <th key={component.key} className="min-w-[150px] px-2 py-1.5 text-start">S/N — {component.designation || '…'}</th>
                            ))}
                            <th className="min-w-[130px] px-2 py-1.5 text-start">{tr('N° inventaire (vide = auto)', 'رقم الجرد (فارغ = آلي)')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {line.rows.slice(0, Number(line.quantity)).map((row, rowIndex) => (
                            <tr key={row.key} className="border-t border-slate-100">
                              <td className="px-2 py-1 font-mono">{rowIndex + 1}</td>
                              {ownSerial && <td className="px-2 py-1"><input dir="ltr" value={row.serial_number} onChange={(e) => setRowSerial(line, row.key, 'main', e.target.value)} className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono" /></td>}
                              {tracked.map((component) => (
                                <td key={component.key} className="px-2 py-1"><input dir="ltr" value={row.componentSerials?.[component.key] || ''} onChange={(e) => setRowSerial(line, row.key, component.key, e.target.value)} className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono" /></td>
                              ))}
                              <td className="px-2 py-1"><input dir="ltr" value={row.inventory_number} onChange={(e) => updateLine(line.key, { rows: line.rows.map((item) => (item.key === row.key ? { ...item, inventory_number: e.target.value } : item)) })} placeholder="INV-…" className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono" /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="lg:col-span-2 text-[11px] text-slate-600">{tr('Pour un clavier, une souris, un chargeur ou une batterie, vous pouvez saisir la référence de modèle dans S/N ; elle peut se répéter entre articles.', 'بالنسبة للوحة المفاتيح أو الفأرة أو الشاحن أو البطارية، يمكن إدخال رقم الطراز في خانة S/N وتكراره بين المواد.')}</p>
                  </div>
                  );
                })()}
              </div>
            )}
          </section>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => addExtraLine('equipment')} className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-black text-teal-800 hover:bg-teal-50"><Plus className="h-4 w-4" />{tr('Équipement hors O.M', 'عتاد خارج أمر التحرك')}</button>
          <button type="button" onClick={() => addExtraLine('consumable')} className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-300 bg-white px-3 py-1.5 text-xs font-black text-cyan-800 hover:bg-cyan-50"><Plus className="h-4 w-4" />{tr('Accessoire / consommable', 'ملحق / مستهلك')}</button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Consumables: bon de commande (Saisie par Catégorie, Marque et Détails techniques)
// ---------------------------------------------------------------------------
export function PurchaseOrderModal({ order, consumables = [], consumableCategories = [], unlinkedReceipts = [], tr, isAr, saving, onClose, onSubmit }) {
  const [existingStockMode, setExistingStockMode] = useState(false);
  const [selectedReceipts, setSelectedReceipts] = useState([]);
  const [receiptSearch, setReceiptSearch] = useState('');
  const [form, setForm] = useState(() => ({
    id: order?.id || '',
    reference_number: order?.reference_number || '',
    reference_date: order?.reference_date || today(),
    supplier_name: order?.supplier_name || '',
    invoice_number: order?.invoice_number || '',
    vat_rate: order?.vat_rate !== undefined ? order.vat_rate : 19,
    discount_rate: order?.discount_rate !== undefined ? order.discount_rate : 0,
    notes: order?.notes || '',
  }));

  const [lines, setLines] = useState(() => {
    if (order?.lines?.length) {
      return order.lines.map((line) => {
        let meta = {};
        try {
          meta = typeof line.effective_metadata_json === 'string'
            ? JSON.parse(line.effective_metadata_json)
            : (line.effective_metadata_json || line.metadata || {});
        } catch { meta = {}; }

        const brand = line.brand || line.effective_brand || meta.manufacturer || '';
        return {
          key: key(),
          id: line.id || null,
          source_receipt_id: line.source_receipt_id || null,
          category_id: line.effective_category_id || line.category_id || consumableCategories[0]?.id || '',
          consumable_id: line.consumable_id || '',
          brand,
          designation: line.consumable_designation || line.designation || '',
          unit_of_measure: line.unit_of_measure || 'Unité',
          quantity: line.quantity || 1,
          unit_price: line.unit_price || 0,
          metadata: meta,
        };
      });
    }
    const defaultCatId = consumableCategories[0]?.id || '';
    return [{
      key: key(),
      id: null,
      category_id: defaultCatId,
      consumable_id: '',
      brand: '',
      designation: '',
      unit_of_measure: 'Unité',
      quantity: 1,
      unit_price: 0,
      metadata: {},
    }];
  });

  const [error, setError] = useState('');
  const [bcImportMsg, setBcImportMsg] = useState('');

  const handleImportBCFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBcImportMsg('');
    setError('');
    try {
      const rawRows = await readFileRows(file);
      if (!rawRows?.length) throw new Error(tr('Fichier vide ou sans données', 'الملف فارغ أو لا يحتوي على بيانات'));
      const first = mapRowFields(rawRows[0]);

      const parsedLines = rawRows.map((r) => {
        const c = mapRowFields(r);
        const cat = matchCategory(c.category_code, consumableCategories) || consumableCategories[0];
        const art = consumables.find((item) => (c.consumable_code && item.code.toLowerCase() === c.consumable_code.toLowerCase()) || item.designation.toLowerCase() === String(c.designation || '').toLowerCase());
        return {
          key: key(),
          id: null,
          category_id: cat?.id || consumableCategories[0]?.id || '',
          consumable_id: art?.id || '',
          brand: c.brand || '',
          designation: String(c.designation || c.article || '').trim(),
          unit_of_measure: c.unit_of_measure || 'Unité',
          quantity: Math.max(1, Number(c.quantity) || 1),
          unit_price: Math.max(0, Number(c.unit_price) || 0),
          metadata: { manufacturer: c.brand || undefined },
        };
      }).filter((l) => l.designation);

      setForm((prev) => ({
        ...prev,
        reference_number: first.order_number || prev.reference_number,
        reference_date: first.order_date || prev.reference_date,
        supplier_name: first.supplier_name || prev.supplier_name,
        invoice_number: first.invoice_number || prev.invoice_number,
        vat_rate: first.vat_rate !== undefined ? Number(first.vat_rate) : prev.vat_rate,
        discount_rate: first.discount_rate !== undefined ? Number(first.discount_rate) : prev.discount_rate,
      }));

      if (parsedLines.length > 0) {
        setLines(parsedLines);
        setBcImportMsg(tr(`${parsedLines.length} article(s) importé(s) avec succès !`, `تم استيراد ${parsedLines.length} مادة بنجاح!`));
      }
    } catch (err) {
      setError(err.message || tr('Erreur lors de la lecture du fichier', 'خطأ أثناء قراءة الملف'));
    }
  };

  const setLine = (lineKey, changes) => setLines((current) => current.map((line) => (line.key === lineKey ? { ...line, ...changes } : line)));

  const handleCategoryChange = (lineKey, catId) => {
    setLines((current) => current.map((line) => {
      if (line.key !== lineKey) return line;
      return {
        ...line,
        category_id: catId,
        consumable_id: '',
        metadata: {},
      };
    }));
  };

  const handleArticleSelect = (lineKey, articleId) => {
    if (!articleId) {
      setLine(lineKey, { consumable_id: '' });
      return;
    }
    const article = consumables.find((a) => a.id === articleId);
    if (!article) return;
    let meta = {};
    try { meta = JSON.parse(article.metadata_json || '{}'); } catch {}
    const brand = meta.manufacturer || '';
    setLine(lineKey, {
      consumable_id: article.id,
      category_id: article.category_id || undefined,
      designation: article.designation,
      unit_of_measure: article.unit_of_measure || 'Unité',
      brand: brand || undefined,
      metadata: meta,
    });
  };

  const handleBrandChange = (lineKey, brandVal) => {
    setLines((current) => current.map((line) => {
      if (line.key !== lineKey) return line;
      const nextMeta = { ...line.metadata };
      const cat = consumableCategories.find((c) => c.id === line.category_id);
      const fields = metadataFieldsForCategory(cat, CONSUMABLE_METADATA_TEMPLATES);
      if (fields.some((f) => f.key === 'manufacturer')) {
        nextMeta.manufacturer = brandVal;
      }
      return {
        ...line,
        brand: brandVal,
        metadata: nextMeta,
      };
    }));
  };

  const handleMetadataChange = (lineKey, fieldKey, val) => {
    setLines((current) => current.map((line) => {
      if (line.key !== lineKey) return line;
      const nextMeta = { ...line.metadata, [fieldKey]: val };
      let nextBrand = line.brand;
      if (fieldKey === 'manufacturer') {
        nextBrand = val;
      }
      return {
        ...line,
        brand: nextBrand,
        metadata: nextMeta,
      };
    }));
  };

  const totals = useMemo(() => {
    const gross = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unit_price) || 0), 0);
    const ht = gross * (1 - (Number(form.discount_rate) || 0) / 100);
    const ttc = ht * (1 + (Number(form.vat_rate) || 0) / 100);
    return { gross, ht, vat: ttc - ht, ttc };
  }, [lines, form.vat_rate, form.discount_rate]);

  const submit = () => {
    if (existingStockMode && !order) {
      if (!selectedReceipts.length) {
        setError(tr('Sélectionnez au moins une ligne de stock existant.', 'اختر رصيد مستهلك واحدا على الأقل.'));
        return;
      }
      setError('');
      onSubmit({ ...form, existing_stock_mode: true, existing_receipts: selectedReceipts });
      return;
    }
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l.designation.trim() && !l.brand.trim()) {
        setError(tr(`Veuillez renseigner la marque ou la désignation pour l'article N° ${i + 1}.`, `يرجى تحديد العلامة أو التسمية للمادة رقم ${i + 1}.`));
        return;
      }
      if (!l.category_id) {
        setError(tr(`Veuillez choisir une catégorie pour l'article N° ${i + 1}.`, `يرجى اختيار صنف للمادة رقم ${i + 1}.`));
        return;
      }
    }
    setError('');
    onSubmit({
      ...form,
      lines: lines.map((line) => {
        let finalDesignation = line.designation.trim();
        if (!finalDesignation) {
          const cat = consumableCategories.find((c) => c.id === line.category_id);
          const catLabel = cat ? (isAr ? cat.name_ar : cat.name_fr) : 'Consommable';
          finalDesignation = [catLabel, line.brand].filter(Boolean).join(' ');
        }
        return {
          id: line.id || null,
          source_receipt_id: line.source_receipt_id || null,
          consumable_id: line.consumable_id || null,
          category_id: line.category_id || null,
          brand: line.brand || line.metadata?.manufacturer || '',
          designation: finalDesignation,
          unit_of_measure: line.unit_of_measure || 'Unité',
          quantity: Number(line.quantity) || 1,
          unit_price: Number(line.unit_price) || 0,
          metadata: line.metadata || {},
        };
      }),
    });
  };

  return (
    <Modal
      wide
      title={order ? tr('Modifier le bon de commande', 'تعديل سند الطلب') : tr('Acquisition de consommables — bon de commande', 'اقتناء المستهلكات — سند الطلب')}
      subtitle={order
        ? tr(`Mise à jour du bon de commande N° ${order.reference_number}`, `تحديث بيانات سند الطلب رقم ${order.reference_number}`)
        : tr('Saisie structurée par catégorie, marque et caractéristiques techniques.', 'إدخال منهجي حسب الصنف، العلامة والخصائص والمواصفات التقنية.')}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button type="button" disabled={saving} onClick={submit} className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50">
            <Save className="h-4 w-4" />{saving ? tr('Enregistrement...', 'جاري الحفظ...') : (order ? tr('Enregistrer les modifications', 'حفظ التعديلات') : existingStockMode ? tr('Lier sans modifier le stock', 'ربط السند دون زيادة المخزون') : tr('Enregistrer et entrer en stock', 'حفظ وإدخال إلى المخزون'))}
          </button>
        </>
      )}
    >
      {!order && unlinkedReceipts.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-950">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={existingStockMode} onChange={(event) => {
              setExistingStockMode(event.target.checked); setSelectedReceipts([]); setError('');
            }} />
            {tr('Rattacher ce bon aux consommables déjà importés, sans nouvelle entrée en stock',
              'ربط سند الطلب بمستهلكات مستوردة سابقا دون إضافة كمية جديدة للمخزون')}
          </label>
        </div>
      )}
      {/* Quick Download & Import Bar */}
      {!existingStockMode && <div className="mb-4 p-3 bg-cyan-50 border border-cyan-200/80 rounded-xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-cyan-700" />
          <span className="text-xs font-bold text-cyan-900">
            {tr('Importer les articles du bon de commande depuis un fichier Excel ou Word', 'استيراد مواد سند الطلب من ملف Word أو Excel')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => downloadTemplateExcel('bon_de_commande', isAr ? 'ar' : 'fr')}
            className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition shadow-2xs"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{tr('Modèle Excel', 'نموذج Excel')}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadTemplateWord('bon_de_commande', isAr ? 'ar' : 'fr')}
            className="flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-lg transition shadow-2xs"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{tr('Modèle Word', 'نموذج Word')}</span>
          </button>
          <label className="flex items-center gap-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-bold rounded-lg cursor-pointer transition shadow-2xs">
            <Upload className="h-3.5 w-3.5" />
            <span>{tr('Choisir fichier...', 'اختيار ملف...')}</span>
            <input type="file" accept=".xlsx, .xls, .docx, .doc" className="hidden" onChange={handleImportBCFile} />
          </label>
        </div>
      </div>}
      {bcImportMsg && (
        <div className="mb-3 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{bcImportMsg}</span>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-6">
        <label className="sm:col-span-2"><span className={labelClass}>{tr('N° bon de commande', 'رقم سند الطلب')} *</span><input dir="ltr" value={form.reference_number} onChange={(e) => setForm({ ...form, reference_number: e.target.value })} placeholder="12/2026" className={`${fieldClass} font-mono`} /></label>
        <label className="sm:col-span-2"><span className={labelClass}>{tr('Date', 'التاريخ')}</span><input type="date" value={form.reference_date} onChange={(e) => setForm({ ...form, reference_date: e.target.value })} className={fieldClass} /></label>
        <label><span className={labelClass}>{tr('TVA %', 'الرسم %')}</span><input type="number" min="0" max="100" step="0.01" value={form.vat_rate} onChange={(e) => setForm({ ...form, vat_rate: e.target.value })} className={`${fieldClass} text-center font-mono`} /></label>
        <label><span className={labelClass}>{tr('Remise %', 'التخفيض %')}</span><input type="number" min="0" max="100" step="0.01" value={form.discount_rate} onChange={(e) => setForm({ ...form, discount_rate: e.target.value })} className={`${fieldClass} text-center font-mono`} /></label>
        <label className="sm:col-span-3"><span className={labelClass}>{tr('Fournisseur', 'المورد')}</span><input value={form.supplier_name} onChange={(e) => setForm({ ...form, supplier_name: e.target.value })} placeholder={tr('ex. EURL High Tech Solutions', 'مثال: شركة التجهيزات المكتبية')} className={fieldClass} /></label>
        <label className="sm:col-span-3"><span className={labelClass}>{tr('N° facture', 'رقم الفاتورة')}</span><input dir="ltr" value={form.invoice_number} onChange={(e) => setForm({ ...form, invoice_number: e.target.value })} placeholder="FAC-2026-089" className={`${fieldClass} font-mono`} /></label>
        <label className="sm:col-span-6"><span className={labelClass}>{tr('Observations / Notes', 'ملاحظات')}</span><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={fieldClass} /></label>
      </div>

      {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800">{error}</div>}

      {existingStockMode && !order && (
        <div className="mt-6 space-y-3">
          <p className="text-xs font-bold text-amber-900">{tr(
            `${selectedReceipts.length} ligne(s) sélectionnée(s). Les quantités restent inchangées.`,
            `تم اختيار ${selectedReceipts.length} رصيد. لن تتغير الكميات المسجلة.`)}</p>
          <input value={receiptSearch} onChange={(event) => setReceiptSearch(event.target.value)}
            placeholder={tr('Rechercher un code ou une désignation', 'ابحث بالرمز أو التسمية')}
            className={fieldClass} />
          <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white">
            {unlinkedReceipts.filter((receipt) => `${receipt.code} ${receipt.designation}`.toLowerCase()
              .includes(receiptSearch.trim().toLowerCase())).map((receipt) => {
              const selected = selectedReceipts.find((row) => row.id === receipt.id);
              return <div key={receipt.id} className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-3 py-2 text-xs">
                <label className="flex min-w-0 flex-1 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={!!selected} onChange={(event) => setSelectedReceipts((current) =>
                    event.target.checked ? [...current, { id: receipt.id, unit_price: 0 }]
                      : current.filter((row) => row.id !== receipt.id))} />
                  <span className="font-mono font-bold text-cyan-800">{receipt.code}</span>
                  <span className="truncate">{receipt.designation}</span>
                  <span className="shrink-0 font-mono">× {receipt.quantity}</span>
                </label>
                {selected && <label className="flex items-center gap-2">
                  <span>{tr('P.U HT', 'السعر الأحادي')}</span>
                  <input type="number" min="0" step="0.01" value={selected.unit_price}
                    onChange={(event) => setSelectedReceipts((current) => current.map((row) =>
                      row.id === receipt.id ? { ...row, unit_price: event.target.value } : row))}
                    className="w-28 rounded-lg border border-slate-300 px-2 py-1 font-mono" />
                </label>}
              </div>;
            })}
          </div>
        </div>
      )}

      {!existingStockMode && <div className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="font-black text-slate-800 text-base">{tr('Articles commandés (détails par catégorie)', 'المواد المطلوبة (مفصلة حسب الصنف)')}</h3>
            <p className="text-xs text-slate-500">{tr('Choisissez la catégorie pour renseigner la marque et les caractéristiques techniques associées.', 'حدد الصنف لتعبئة العلامة والخصائص التقنية المرافقة له.')}</p>
          </div>
          {!order && (
            <button
              type="button"
              onClick={() => setLines([...lines, {
                key: key(),
                id: null,
                category_id: consumableCategories[0]?.id || '',
                consumable_id: '',
                brand: '',
                designation: '',
                unit_of_measure: 'Unité',
                quantity: 1,
                unit_price: 0,
                metadata: {},
              }])}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-300 bg-cyan-50 px-3 py-1.5 text-xs font-black text-cyan-800 hover:bg-cyan-100 transition shadow-2xs"
            >
              <Plus className="h-4 w-4" />{tr('Ajouter un élément', 'إضافة عنصر')}
            </button>
          )}
        </div>

        <div className="space-y-4">
          {lines.map((line, index) => {
            const currentCategory = consumableCategories.find((c) => c.id === line.category_id);
            const currentFields = metadataFieldsForCategory(currentCategory, CONSUMABLE_METADATA_TEMPLATES);
            const categoryArticles = consumables.filter((a) => !line.category_id || a.category_id === line.category_id);
            const categoryLabel = currentCategory ? (isAr ? currentCategory.name_ar || currentCategory.name_fr : currentCategory.name_fr || currentCategory.name_ar) : '';

            return (
              <section
                key={line.key}
                className="rounded-2xl border-2 border-cyan-200 bg-cyan-50/20 p-4 space-y-3.5 transition shadow-2xs"
              >
                {/* Header row: Number + Category + Existing Article selector */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-100 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-700 font-mono text-xs font-black text-white">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="text-xs font-black text-slate-800">
                      {tr('Élément N°', 'العنصر رقم')} {index + 1} {categoryLabel && <span className="text-cyan-700">({categoryLabel})</span>}
                    </span>
                  </div>
                  {!order && lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((curr) => curr.filter((item) => item.key !== line.key))}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50 transition"
                      title={tr('Supprimer cette ligne', 'حذف هذا السطر')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{tr('Supprimer', 'حذف')}</span>
                    </button>
                  )}
                </div>

                {/* Row 1: Catégorie & Sélection d'article */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span className={labelClass}>
                      {tr('1. Catégorie de consommables', '1. صنف المستهلكات')} *
                    </span>
                    <select
                      value={line.category_id}
                      onChange={(e) => handleCategoryChange(line.key, e.target.value)}
                      className={`${fieldClass} font-bold`}
                      disabled={!!order}
                    >
                      <option value="">{tr('— Choisir une catégorie —', '— اختر صنف المادة —')}</option>
                      <CategorySelectGroup categories={consumableCategories} language={isAr ? 'ar' : 'fr'} isConsumable={true} includeCode={true} />
                    </select>
                  </div>

                  <div>
                    <span className={labelClass}>
                      {tr('2. Article du catalogue / Nouvelle référence', '2. مادة من المخزون أو مادة جديدة')}
                    </span>
                    <select
                      value={line.consumable_id}
                      onChange={(e) => handleArticleSelect(line.key, e.target.value)}
                      className={fieldClass}
                      disabled={!!order}
                    >
                      <option value="">{tr('— Nouvel article dans cette catégorie —', '— مادة جديدة في هذا الصنف —')}</option>
                      {categoryArticles.map((art) => (
                        <option key={art.id} value={art.id}>
                          {art.code} — {art.designation}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Row 2: Marque, Désignation, Unité */}
                <div className="grid gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <span className={labelClass}>{tr('Marque / Fabricant', 'العلامة / المصنّع')} *</span>
                    <input
                      value={line.brand}
                      onChange={(e) => handleBrandChange(line.key, e.target.value)}
                      placeholder={tr('ex. HP, Canon, Kingston, Legrand...', 'مثال: HP، Canon، Kingston...')}
                      className={fieldClass}
                    />
                  </div>

                  <div className="sm:col-span-6">
                    <span className={labelClass}>{tr('Désignation complète de l’élément', 'تسمية العنصر الكاملة')} *</span>
                    <input
                      value={line.designation}
                      onChange={(e) => setLine(line.key, { designation: e.target.value })}
                      placeholder={tr('ex. Cartouche Toner HP LaserJet 05A Noir', 'مثال: خرطوشة حبر HP LaserJet 05A أسود...')}
                      className={fieldClass}
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <span className={labelClass}>{tr('Unité de mesure', 'وحدة القياس')}</span>
                    <select
                      value={line.unit_of_measure}
                      onChange={(e) => setLine(line.key, { unit_of_measure: e.target.value })}
                      className={fieldClass}
                    >
                      {['Unité', 'Pièce', 'Rame', 'Boîte', 'Pack', 'Kit', 'Rouleau', 'Mètre', 'Flacon', 'Tube'].map((u) => (
                        <option key={u} value={u}>
                          {isAr ? getUnitDisplayName(u, 'ar') : getUnitDisplayName(u, 'fr')}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Row 3: Détails techniques selon la catégorie */}
                {currentCategory && currentFields.length > 0 && (
                  <div className="rounded-xl border border-cyan-200/80 bg-white/90 p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-cyan-950 flex items-center gap-1.5">
                        <span className="inline-block h-2 w-2 rounded-full bg-cyan-600"></span>
                        {tr(
                          `Détails et spécifications techniques (${categoryLabel})`,
                          `الخصائص والمواصفات التقنية الخاصة بـ (${categoryLabel})`
                        )}
                      </span>
                      <span className="text-[10px] font-bold text-cyan-700 bg-cyan-50 border border-cyan-200 px-2 py-0.5 rounded-full">
                        {currentFields.length} {tr('champs selon la catégorie', 'مواصفات حسب الصنف')}
                      </span>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                      {currentFields.map((f) => (
                        <label key={f.key} className="block">
                          <span className="mb-1 block text-[11px] font-bold text-slate-700 truncate" title={isAr ? f.label_ar : (f.label_fr || f.label_ar)}>
                            {isAr ? f.label_ar : (f.label_fr || f.label_ar)}
                            {f.unit ? <span className="ms-1 font-normal text-slate-400">({f.unit})</span> : null}
                          </span>
                          <input
                            type={f.type === 'number' ? 'number' : (f.type === 'date' ? 'date' : 'text')}
                            value={line.metadata?.[f.key] ?? ''}
                            onChange={(e) => handleMetadataChange(line.key, f.key, e.target.value)}
                            placeholder={isAr ? 'اختياري' : 'Facultatif'}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-cyan-600 focus:ring-1 focus:ring-cyan-100"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Row 4: Quantité, Prix unitaire, Total ligne */}
                <div className="grid gap-3 sm:grid-cols-12 items-end pt-1">
                  <div className="sm:col-span-4">
                    <span className={labelClass}>{tr('Quantité', 'الكمية')} *</span>
                    {order ? (
                      <span className="block pt-2 font-mono font-bold text-slate-800">{line.quantity}</span>
                    ) : (
                      <input
                        type="number"
                        min="1"
                        value={line.quantity}
                        onChange={(e) => setLine(line.key, { quantity: e.target.value })}
                        className={`${fieldClass} text-center font-mono`}
                      />
                    )}
                  </div>

                  <div className="sm:col-span-4">
                    <span className={labelClass}>{tr('Prix unitaire HT (DZD)', 'السعر الأحادي خارج الرسم')} *</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unit_price}
                      onChange={(e) => setLine(line.key, { unit_price: e.target.value })}
                      className={`${fieldClass} text-center font-mono`}
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <span className={labelClass}>{tr('Sous-total HT', 'المجموع الفرعي')}</span>
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-end font-mono text-sm font-black text-cyan-900" dir="ltr">
                      {money((Number(line.quantity) || 0) * (Number(line.unit_price) || 0))} DZD
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        <dl className="ms-auto mt-5 grid max-w-sm grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
          <dt className="font-semibold text-slate-600">{tr('Total brut', 'المجموع الخام')}</dt><dd className="text-end font-mono" dir="ltr">{money(totals.gross)} DZD</dd>
          <dt className="font-semibold text-slate-600">{tr('Remise', 'التخفيض')} ({form.discount_rate}%)</dt><dd className="text-end font-mono text-rose-600" dir="ltr">- {money(totals.gross - totals.ht)} DZD</dd>
          <dt className="font-semibold text-slate-600">{tr('Total HT net', 'المجموع الصافي خارج الرسم')}</dt><dd className="text-end font-mono font-bold" dir="ltr">{money(totals.ht)} DZD</dd>
          <dt className="font-semibold text-slate-600">{tr('TVA', 'الرسم على القيمة المضافة')} ({form.vat_rate}%)</dt><dd className="text-end font-mono" dir="ltr">{money(totals.vat)} DZD</dd>
          <dt className="border-t border-slate-300 pt-1 font-black text-slate-900">{tr('Total TTC', 'المجموع بكل الرسوم')}</dt><dd className="border-t border-slate-300 pt-1 text-end font-mono font-black text-cyan-900 text-base" dir="ltr">{money(totals.ttc)} DZD</dd>
        </dl>
      </div>}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Step 2 (Modification): سند C11
// ---------------------------------------------------------------------------
export function EditC11Modal({ order, tr, saving, onClose, onSubmit }) {
  const [documentNumber, setDocumentNumber] = useState(order.c11_number || '');
  const [documentDate, setDocumentDate] = useState(order.c11_date || today());
  const [notes, setNotes] = useState(order.notes || '');
  const [lines, setLines] = useState(() => order.lines.map((line) => ({
    id: line.id, key: key(), designation: line.designation,
    quantity: Math.max(Number(line.quantity), Number(line.quantity_received)),
    quantity_received: Number(line.quantity_received),
  })));

  return (
    <Modal
      title={tr('Modifier le سند C11', 'تعديل سند C11')}
      subtitle={tr(`Étape 2 · O.M N° ${order.reference_number}`, `المرحلة 2 · أمر التحرك رقم ${order.reference_number}`)}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button
            type="button"
            disabled={saving || !documentDate}
            onClick={() => onSubmit({ order_id: order.id, document_number: documentNumber, document_date: documentDate, notes,
              lines: lines.map(({ id, designation, quantity }) => ({ id, designation, quantity })) })}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50"
          >
            <Save className="h-4 w-4" />{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer les modifications', 'حفظ التعديلات')}
          </button>
        </>
      )}
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            <span className={labelClass}>{tr('N° سند C11', 'رقم سند C11')} *</span>
            <input dir="ltr" value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} placeholder="01/2026" className={`${fieldClass} font-mono`} />
          </label>
          <label>
            <span className={labelClass}>{tr('Date du C11', 'تاريخ سند C11')} *</span>
            <input type="date" value={documentDate} onChange={(e) => setDocumentDate(e.target.value)} className={fieldClass} />
          </label>
          <label className="sm:col-span-2">
            <span className={labelClass}>{tr('Observations / Notes', 'ملاحظات')}</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={fieldClass} />
          </label>
        </div>
        <div className="rounded-xl border border-blue-200 p-3">
          <div className="mb-2 flex items-center justify-between">
            <b className="text-sm">{tr('Articles attendus du C11', 'المواد المنتظرة في سند C11')}</b>
            <button type="button" onClick={() => setLines((current) => [...current, { key: key(), id: '', designation: '', quantity: 1, quantity_received: 0 }])} className="rounded-lg border px-2 py-1 text-xs font-bold">+ {tr('Article', 'مادة')}</button>
          </div>
          {lines.map((line) => <div key={line.key} className="mb-2 flex items-center gap-2">
            <input value={line.designation} onChange={(event) => setLines((current) => current.map((item) => item.key === line.key ? { ...item, designation: event.target.value } : item))} className={`${fieldClass} flex-1`} />
            <input type="number" min={line.quantity_received} value={line.quantity} onChange={(event) => setLines((current) => current.map((item) => item.key === line.key ? { ...item, quantity: event.target.value } : item))} className={`${fieldClass} w-24`} />
            <button type="button" disabled={line.quantity_received > 0} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} className="rounded-lg p-2 text-rose-700 disabled:opacity-30" title={tr('Retirer la ligne non reçue', 'حذف السطر غير المستلم')}><Trash2 className="h-4 w-4" /></button>
          </div>)}
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs font-semibold text-blue-900">
          {tr('La mise à jour du C11 actualise immédiatement les documents comptables et l’impression officielle.', 'تحديث بيانات سند C11 ينعكس فوراً على السجلات المحاسبية والطباعة الرسمية للسند.')}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Step 3 (Modification): Bon de sortie
// ---------------------------------------------------------------------------
export function EditExitVoucherModal({ order, tr, saving, onClose, onSubmit }) {
  const [voucherNumber, setVoucherNumber] = useState(order.exit_voucher_number || '');
  const [voucherDate, setVoucherDate] = useState(order.exit_voucher_date || today());
  const [notes, setNotes] = useState(order.notes || '');
  const [equipmentLines, setEquipmentLines] = useState(() => (order.received_equipment || []).map((item) => ({
    ...item,
    components: parseEquipmentComponents(item.components_json).map((component) => ({
      ...component,
      key: component.id || key(),
    })),
  })));
  const [consumableLines, setConsumableLines] = useState(() => (order.received_consumables || []).map((item) => ({ ...item })));
  const [removedEquipmentIds, setRemovedEquipmentIds] = useState([]);

  const updateEquipment = (equipmentId, changes) => setEquipmentLines((current) => current.map((line) => (
    line.id === equipmentId ? { ...line, ...changes } : line
  )));
  const updateComponent = (equipmentId, componentKey, changes) => setEquipmentLines((current) => current.map((line) => (
    line.id !== equipmentId ? line : {
      ...line,
      components: line.components.map((component) => component.key === componentKey ? { ...component, ...changes } : component),
    }
  )));
  const addComponent = (equipmentId) => setEquipmentLines((current) => current.map((line) => (
    line.id !== equipmentId ? line : {
      ...line,
      components: [...line.components, {
        id: '', key: key(), component_type: 'OTHER', designation: '', brand: '', model: '',
        serial_number: '', inventory_number: '', quantity: 1, notes: '', status: 'InLot', is_active: 1,
      }],
    }
  )));
  const removeComponent = (equipmentId, componentKey) => setEquipmentLines((current) => current.map((line) => (
    line.id !== equipmentId ? line : { ...line, components: line.components.filter((component) => component.key !== componentKey) }
  )));

  return (
    <Modal
      wide
      title={tr('Modifier le bon de sortie', 'تعديل وثيقة الخروج')}
      subtitle={tr(`Étape 3 · O.M N° ${order.reference_number} · C11 ${shortC11(order.c11_number) || '—'}`, `المرحلة 3 · أمر التحرك رقم ${order.reference_number} · سند C11 ${shortC11(order.c11_number) || '—'}`)}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">{tr('Annuler', 'إلغاء')}</button>
          <button
            type="button"
            disabled={saving || !voucherNumber}
            onClick={() => onSubmit({ order_id: order.id, exit_voucher_number: voucherNumber, exit_voucher_date: voucherDate, notes,
              equipment: equipmentLines, consumables: consumableLines, remove_equipment_ids: removedEquipmentIds })}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-black text-white disabled:opacity-50"
          >
            <Save className="h-4 w-4" />{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer les modifications', 'حفظ التعديلات')}
          </button>
        </>
      )}
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            <span className={labelClass}>{tr('N° bon de sortie', 'رقم وثيقة الخروج')} *</span>
            <input dir="ltr" value={voucherNumber} onChange={(e) => setVoucherNumber(e.target.value)} placeholder="BS-01/2026" className={`${fieldClass} font-mono`} />
          </label>
          <label>
            <span className={labelClass}>{tr('Date de réception / sortie', 'تاريخ وثيقة الخروج')} *</span>
            <input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} className={fieldClass} />
          </label>
          <label className="sm:col-span-2">
            <span className={labelClass}>{tr('Observations / Notes', 'ملاحظات')}</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={fieldClass} />
          </label>
        </div>
        {equipmentLines.length > 0 && <div className="rounded-xl border border-emerald-200 p-3">
          <b className="mb-2 block text-sm">{tr('Articles réceptionnés', 'العتاد المستلم')}</b>
          <p className="mb-3 text-xs text-slate-600">{tr('Pour ajouter un article, augmentez la quantité dans l’O.M puis saisissez le complément du bon de sortie.', 'لإضافة عتاد، زد الكمية في أمر التحرك ثم أدخل بقية وثيقة الخروج.')}</p>
          <div className="space-y-3">
            {equipmentLines.map((item) => {
              const canEdit = item.logistic_state === 'InStock';
              return <section key={item.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="grid gap-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_auto]">
                  {[
                    ['designation', tr('Désignation', 'التسمية')],
                    ['inventory_number', tr('N° inventaire', 'رقم الجرد')],
                    ['serial_number', 'S/N'],
                    ['brand', tr('Marque', 'العلامة')],
                    ['model', tr('Modèle', 'النموذج')],
                  ].map(([field, label]) => <label key={field}><span className={labelClass}>{label}</span>
                    <input disabled={!canEdit} value={item[field] || ''} onChange={(event) => updateEquipment(item.id, { [field]: event.target.value })} className={`${fieldClass} text-xs disabled:bg-slate-100 disabled:text-slate-500`} />
                  </label>)}
                  <button type="button" disabled={!canEdit} onClick={() => {
                    setEquipmentLines((current) => current.filter((line) => line.id !== item.id));
                    setRemovedEquipmentIds((current) => [...current, item.id]);
                  }} className="self-end rounded-lg p-2 text-rose-700 disabled:opacity-30" title={tr('Retirer cet article du bon', 'حذف العتاد من الوثيقة')}><Trash2 className="h-4 w-4" /></button>
                </div>

                <div className="mt-3 rounded-xl border border-teal-200 bg-white p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <b className="text-xs text-teal-900">{tr(`Composants et accessoires (${item.components.length})`, `المكوّنات والملحقات (${item.components.length})`)}</b>
                    {canEdit && <button type="button" onClick={() => addComponent(item.id)} className="ms-auto inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-[11px] font-black text-white hover:bg-teal-800">
                      <Plus className="h-3.5 w-3.5" />{tr('Ajouter', 'إضافة')}
                    </button>}
                  </div>
                  {item.components.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-500">
                      {tr('Aucun composant enregistré pour cet équipement.', 'لا توجد مكوّنات مسجلة لهذا العتاد.')}
                    </p>
                  ) : <div className="space-y-2">
                    {item.components.map((component, componentIndex) => {
                      const componentEditable = canEdit && Number(component.is_active ?? 1) !== 0
                        && !['Detached', 'ConvertedToAsset'].includes(component.status) && !component.c12_document_id;
                      return <div key={component.key} className={`grid items-end gap-2 rounded-lg border p-2 xl:grid-cols-[28px_180px_1.3fr_110px_110px_145px_130px_75px_34px] ${componentEditable ? 'border-slate-200' : 'border-amber-200 bg-amber-50/60'}`}>
                        <span className="pb-2 text-center font-mono text-[11px] font-black text-slate-400">{componentIndex + 1}</span>
                        <label><span className={labelClass}>{tr('Type', 'النوع')}</span>
                          <select disabled={!componentEditable} value={component.component_type || 'OTHER'} onChange={(event) => updateComponent(item.id, component.key, { component_type: event.target.value })} className={`${fieldClass} text-xs disabled:bg-slate-100`}>
                            {EQUIPMENT_COMPONENT_TYPES.map((type) => <option key={type.value} value={type.value}>{tr(type.label_fr, type.label_ar)}</option>)}
                          </select>
                        </label>
                        <label><span className={labelClass}>{tr('Désignation', 'التسمية')} *</span><input disabled={!componentEditable} value={component.designation || ''} onChange={(event) => updateComponent(item.id, component.key, { designation: event.target.value })} className={`${fieldClass} text-xs disabled:bg-slate-100`} /></label>
                        <label><span className={labelClass}>{tr('Marque', 'العلامة')}</span><input disabled={!componentEditable} value={component.brand || ''} onChange={(event) => updateComponent(item.id, component.key, { brand: event.target.value })} className={`${fieldClass} text-xs disabled:bg-slate-100`} /></label>
                        <label><span className={labelClass}>{tr('Modèle', 'النموذج')}</span><input disabled={!componentEditable} value={component.model || ''} onChange={(event) => updateComponent(item.id, component.key, { model: event.target.value })} className={`${fieldClass} text-xs disabled:bg-slate-100`} /></label>
                        <label><span className={labelClass}>S/N</span><input dir="ltr" disabled={!componentEditable} value={component.serial_number || ''} onChange={(event) => updateComponent(item.id, component.key, { serial_number: event.target.value })} className={`${fieldClass} font-mono text-xs disabled:bg-slate-100`} /></label>
                        <label><span className={labelClass}>{tr('N° composant', 'رقم المكوّن')}</span><input dir="ltr" disabled={!componentEditable} value={component.inventory_number || ''} onChange={(event) => updateComponent(item.id, component.key, { inventory_number: event.target.value })} className={`${fieldClass} font-mono text-xs disabled:bg-slate-100`} /></label>
                        <label><span className={labelClass}>{tr('Qté', 'العدد')}</span><input type="number" min="1" max="999" disabled={!componentEditable || Boolean(component.serial_number)} value={component.quantity || 1} onChange={(event) => updateComponent(item.id, component.key, { quantity: event.target.value })} className={`${fieldClass} px-2 text-center text-xs disabled:bg-slate-100`} /></label>
                        <button type="button" disabled={!componentEditable} onClick={() => removeComponent(item.id, component.key)} className="mb-1 rounded-lg p-2 text-rose-700 disabled:opacity-30" title={tr('Retirer le composant', 'حذف المكوّن')}><Trash2 className="h-4 w-4" /></button>
                        {!componentEditable && <span className="col-span-full text-[10px] font-bold text-amber-800">{tr('Composant protégé : déjà détaché, converti ou utilisé dans un C12.', 'مكوّن محمي: تم فصله أو تحويله أو استعماله في سند C12.')}</span>}
                      </div>;
                    })}
                  </div>}
                </div>
              </section>;
            })}
          </div>
        </div>}
        {consumableLines.length > 0 && <div className="rounded-xl border border-emerald-200 p-3">
          <b className="mb-2 block text-sm">{tr('Accessoires et consommables reçus', 'الملحقات والمستهلكات المستلمة')}</b>
          {consumableLines.map((item) => <div key={item.id} className="mb-2 flex items-center gap-3 text-sm">
            <span className="flex-1">{item.code} — {item.designation}</span>
            <label className="w-32"><span className={labelClass}>{tr('Quantité reçue', 'الكمية المستلمة')}</span>
              <input type="number" min="0" step="1" value={item.quantity} onChange={(event) => setConsumableLines((current) => current.map((line) => line.id === item.id ? { ...line, quantity: event.target.value } : line))} className={fieldClass} />
            </label>
          </div>)}
        </div>}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs font-semibold text-emerald-900">
          {tr('La mise à jour de la référence du bon de sortie sera automatiquement synchronisée avec le سند C11 et l’historique des mouvements.', 'تحديث رقم وثيقة الخروج يتزامن تلقائياً مع سند C11 وحركات المخزون ذات الصلة.')}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Pièces jointes & Documents scannés
// ---------------------------------------------------------------------------
export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export const STEP_LABELS = {
  om: { fr: 'Ordre de mouvement', ar: 'أمر التحرك', color: 'bg-teal-100 text-teal-800 border-teal-200' },
  c11: { fr: 'سند C11', ar: 'سند C11', color: 'bg-blue-100 text-blue-800 border-blue-200' },
  bs: { fr: 'Bon de sortie', ar: 'وثيقة الخروج', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  bc: { fr: 'Bon de commande', ar: 'سند الطلب', color: 'bg-cyan-100 text-cyan-800 border-cyan-200' },
  invoice: { fr: 'Facture', ar: 'الفاتورة', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  delivery: { fr: 'Bon de livraison', ar: 'وصل التسليم', color: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  pv: { fr: 'P.V de réception', ar: 'محضر استلام', color: 'bg-violet-100 text-violet-800 border-violet-200' },
  other: { fr: 'Autre document', ar: 'وثيقة أخرى', color: 'bg-slate-100 text-slate-800 border-slate-200' },
};

export function AcquisitionAttachmentsModal({ order, tr, isAr, onClose, onRefresh }) {
  const askConfirm = useConfirm();
  const [attachments, setAttachments] = useState(order.attachments || []);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const fileInputRef = useRef(null);

  const defaultStep = order.kind === 'consumable' ? 'bc' : (order.status === 'Received' ? 'bs' : (order.c11_document_id ? 'c11' : 'om'));
  const [step, setStep] = useState(defaultStep);
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);

  const loadAttachments = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/acquisitions/attachments?order_id=${encodeURIComponent(order.id)}`);
      const data = await res.json();
      if (data.attachments) {
        setAttachments(data.attachments);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError(tr('Veuillez sélectionner un fichier à importer.', 'يرجى اختيار ملف لتحميله.'));
      return;
    }
    setError('');
    setSuccess('');
    setUploading(true);

    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('order_id', order.id);
      fd.append('step', step);
      fd.append('notes', notes);

      const res = await fetch('/api/acquisitions/attachments', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || tr('Erreur lors du téléversement', 'حدث خطأ أثناء تحميل الملف'));
      }

      setSuccess(tr('Document importé avec succès !', 'تم إرفاق الوثيقة الممسوحة بنجاح!'));
      setSelectedFile(null);
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadAttachments();
      if (onRefresh) onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (att) => {
    const ok = await askConfirm({
      title: tr(`Supprimer la pièce jointe « ${att.file_name} » ?`, `حذف الملف المرفق «${att.file_name}»؟`),
      confirmLabel: tr('Supprimer', 'حذف'),
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/acquisitions/attachments?id=${encodeURIComponent(att.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erreur');
      }
      await loadAttachments();
      if (onRefresh) onRefresh();
    } catch (err) {
      alert(err.message);
    }
  };

  const stepOptions = order.kind === 'consumable' ? [
    { value: 'bc', label: tr('Bon de commande', 'سند الطلب') },
    { value: 'invoice', label: tr('Facture', 'الفاتورة') },
    { value: 'delivery', label: tr('Bon de livraison', 'وصل التسليم') },
    { value: 'pv', label: tr('P.V de réception', 'محضر الاستلام') },
    { value: 'other', label: tr('Autre pièce justificative', 'وثيقة أخرى') },
  ] : [
    { value: 'om', label: tr('1. Ordre de mouvement (O.M)', '1. أمر التحرك (O.M)') },
    { value: 'c11', label: tr('2. سند C11', '2. سند C11') },
    { value: 'bs', label: tr('3. Bon de sortie', '3. وثيقة الخروج') },
    { value: 'pv', label: tr('P.V de réception / conformité', 'محضر استلام / مطابقة') },
    { value: 'other', label: tr('Autre pièce justificative', 'وثيقة أخرى') },
  ];

  return (
    <Modal
      wide
      title={tr('Pièces jointes & Documents scannés', 'المرفقات والوثائق الممسوحة')}
      subtitle={tr(
        `Traçabilité des étapes · ${order.kind === 'consumable' ? 'Bon de commande' : 'O.M'} N° ${order.reference_number}`,
        `تتبع مراحل التحقيق · ${order.kind === 'consumable' ? 'سند الطلب' : 'أمر التحرك'} رقم ${order.reference_number}`
      )}
      onClose={onClose}
      footer={(
        <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
          {tr('Fermer', 'إغلاق')}
        </button>
      )}
    >
      <div className="space-y-6">
        {/* Upload Box */}
        <form onSubmit={handleUpload} className="rounded-2xl border-2 border-dashed border-teal-300 bg-teal-50/40 p-4">
          <h4 className="flex items-center gap-2 font-black text-sm text-teal-900 mb-3">
            <Upload className="h-4 w-4 text-teal-700" />
            {tr('Importer une nouvelle pièce jointe scannée', 'تحميل وثيقة ممسوحة جديدة')}
          </h4>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <span className={labelClass}>{tr('Étape / Type de document', 'المرحلة / نوع الوثيقة')} *</span>
              <select value={step} onChange={(e) => setStep(e.target.value)} className={fieldClass}>
                {stepOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <span className={labelClass}>{tr('Fichier (PDF, image, Word, Excel)', 'الملف (PDF، صورة، Word، Excel)')} *</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,image/*,.doc,.docx,.xls,.xlsx"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className={`${fieldClass} py-1 text-xs`}
              />
            </div>
            <div>
              <span className={labelClass}>{tr('Observations / Réf manuscrite', 'ملاحظات أو مراجع')}</span>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={tr('ex. Tamponné et signé le...', 'مثال: مؤشر ومختوم بتاريخ...')}
                className={fieldClass}
              />
            </div>
          </div>

          {error && <p className="mt-2 text-xs font-bold text-rose-600">{error}</p>}
          {success && <p className="mt-2 text-xs font-bold text-emerald-600">{success}</p>}

          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-black text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading ? tr('Téléversement en cours...', 'جاري التحميل...') : tr('Ajouter la pièce jointe', 'إضافة الوثيقة')}
            </button>
          </div>
        </form>

        {/* Attachments List */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-black text-slate-800 text-sm">
              {tr('Documents attachés à cette acquisition', 'الوثائق المرفقة بهذا الملف')} ({attachments.length})
            </h4>
            {loading && <span className="text-xs text-slate-400">{tr('Actualisation...', 'جاري التحديث...')}</span>}
          </div>

          {attachments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 font-semibold">
              <Paperclip className="mx-auto h-8 w-8 text-slate-300 mb-2" />
              {tr('Aucun document scanné n’a encore été attaché.', 'لم يتم إرفاق أي وثيقة ممسوحة بعد.')}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-slate-50 text-slate-600 font-bold">
                    <th className="px-3 py-2 text-start">N°</th>
                    <th className="px-3 py-2 text-start">{tr('Étape', 'المرحلة')}</th>
                    <th className="px-3 py-2 text-start">{tr('Nom du fichier', 'اسم الملف')}</th>
                    <th className="px-3 py-2 text-center">{tr('Taille', 'الحجم')}</th>
                    <th className="px-3 py-2 text-start">{tr('Date d’ajout', 'تاريخ الإضافة')}</th>
                    <th className="px-3 py-2 text-start">{tr('Notes', 'ملاحظات')}</th>
                    <th className="px-3 py-2 text-end">{tr('Actions', 'الإجراءات')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attachments.map((att, idx) => {
                    const badge = STEP_LABELS[att.step] || STEP_LABELS.other;
                    return (
                      <tr key={att.id} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-black ${badge.color}`}>
                            {isAr ? badge.ar : badge.fr}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-bold text-slate-800 max-w-[200px] truncate" title={att.file_name}>
                          {att.file_name}
                        </td>
                        <td className="px-3 py-2 text-center font-mono text-slate-500" dir="ltr">
                          {formatFileSize(att.file_size)}
                        </td>
                        <td className="px-3 py-2 text-slate-500" dir="ltr">
                          {att.created_at ? formatDateTime(att.created_at) : '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-600 max-w-[150px] truncate" title={att.notes || ''}>
                          {att.notes || '—'}
                        </td>
                        <td className="px-3 py-2 text-end">
                          <div className="flex items-center justify-end gap-1">
                            <a
                              href={att.file_path}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg border border-slate-200 p-1.5 text-blue-600 hover:bg-blue-50"
                              title={tr('Ouvrir / Visualiser', 'فتح / معاينة')}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                            <a
                              href={att.file_path}
                              download={att.file_name}
                              className="rounded-lg border border-slate-200 p-1.5 text-teal-600 hover:bg-teal-50"
                              title={tr('Télécharger', 'تحميل')}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDelete(att)}
                              className="rounded-lg border border-slate-200 p-1.5 text-rose-600 hover:bg-rose-50"
                              title={tr('Supprimer', 'حذف')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
