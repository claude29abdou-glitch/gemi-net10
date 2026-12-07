'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { 
  FileText, 
  Plus, 
  CheckCircle, 
  AlertCircle, 
  Send, 
  Stamp, 
  ShieldCheck, 
  XCircle, 
  Printer, 
  RefreshCw,
  FileCheck2,
  Clock,
  ArrowRight,
  Eye,
  Search,
  Copy,
  Cpu,
  Trash2,
  Monitor,
  Package,
  Layers,
  Minus,
  Edit3,
  MinusCircle,
  ArrowLeftRight,
  Check,
  X,
  RotateCcw,
  ArrowUpRight,
  AlertTriangle,
  FileSpreadsheet
} from 'lucide-react';
import OfficialDocumentModal from '@/components/OfficialDocumentModal';
import { useLanguage } from '@/components/LanguageProvider';
import UnitPicker from '@/components/UnitPicker';
import SortableTableHeader from '@/components/SortableTableHeader';
import { formatC12DisplayNumber } from '@/lib/c12-display';
import { parseEquipmentComponents, getLotStatusInfo } from '@/lib/equipment-components';

// Display helpers of the Documents page (moved out of page.jsx).

export const EQUIPMENT_SEARCH_ALIASES = {
  laptop: ['حاسوب محمول', 'portable', 'notebook', 'pc-port', 'pcl'],
  portable: ['حاسوب محمول', 'laptop', 'notebook', 'pc-port', 'pcl'],
  ordinateur: ['حاسوب', 'computer', 'pc'],
  computer: ['حاسوب', 'ordinateur', 'pc'],
  printer: ['طابعة', 'imprimante'],
  imprimante: ['طابعة', 'printer'],
  screen: ['شاشة', 'monitor', 'écran'],
  monitor: ['شاشة', 'screen', 'écran'],
  server: ['خادم', 'serveur'],
  switch: ['موزع شبكات', 'network'],
};

export function comparableC12(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/_ANNULE_.*$/, '')
    .replace(/^C\s*12\s*[RC]?[\s-]*/, '')
    .replace(/\s+/g, '')
    .replace(/^0+(\d)/, '$1');
}

export function getDocTypeBadge(doc, language) {
  if (doc.type === 'C12') {
    const isRestitution = doc.movement_kind === 'restitution' || 
      doc.snapshot?.movement_kind === 'restitution' || 
      /restitution|reintegration|استرجاع/i.test(doc.title || '');
    const isReassignment = doc.movement_kind === 'reassignment' || 
      doc.snapshot?.movement_kind === 'reassignment';

    if (isRestitution) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black bg-amber-100 text-amber-900 border border-amber-300">
          <RotateCcw className="h-3 w-3 text-amber-700" />
          <span>{language === 'ar' ? 'C12 استرجاع' : 'C12 Réintégration'}</span>
        </span>
      );
    }
    if (isReassignment) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black bg-purple-100 text-purple-900 border border-purple-300">
          <span>{language === 'ar' ? 'C12 تحويل' : 'C12 Réassignation'}</span>
        </span>
      );
    }

    const isReintegrated = Boolean(doc.reintegration_info?.is_fully_reintegrated);
    const isPartialReintegrated = Boolean(doc.reintegration_info?.is_partially_reintegrated);
    const restNumbers = doc.reintegration_info?.reintegration_numbers || [];
    const restTooltip = language === 'ar'
      ? (restNumbers.length > 0 ? `تم استرجاع كامل العتاد بموجب ${restNumbers.join('، ')}` : 'تم استرجاع كامل عتاد هذا السند')
      : (restNumbers.length > 0 ? `Matériel totalement réintégré via ${restNumbers.join(', ')}` : 'Matériel totalement réintégré');

    return (
      <div className="flex flex-col gap-1 items-start">
        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black border ${
          isReintegrated
            ? 'bg-slate-100 text-slate-700 border-slate-300'
            : 'bg-teal-100 text-teal-900 border border-teal-300'
        }`}>
          <ArrowUpRight className="h-3 w-3 text-teal-700" />
          <span>{language === 'ar' ? 'C12 توزيع' : 'C12 Distribution'}</span>
        </span>
        {/^C12C(?=[\s-])/i.test(String(doc.cancelled_original_number || doc.number || '')) && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-100 text-sky-900 border border-sky-300">
            {language === 'ar' ? 'مستهلكات' : 'Consommables'}
          </span>
        )}
        {isReintegrated && (
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-slate-200 text-slate-800 border border-slate-300 shadow-2xs"
            title={restTooltip}
          >
            <CheckCircle className="h-3 w-3 text-emerald-700 shrink-0" />
            <span>{language === 'ar' ? 'مُسترجع كلياً' : 'Réintégré'}</span>
          </span>
        )}
        {!isReintegrated && isPartialReintegrated && (
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300"
            title={language === 'ar' ? `تم استرجاع ${doc.reintegration_info.reintegrated_equipment_count} من أصل ${doc.reintegration_info.total_equipment_count} عتاد` : `Réintégré ${doc.reintegration_info.reintegrated_equipment_count}/${doc.reintegration_info.total_equipment_count} équipement(s)`}
          >
            <span>{language === 'ar' ? `مُسترجع (${doc.reintegration_info.reintegrated_equipment_count}/${doc.reintegration_info.total_equipment_count})` : `Réintégré (${doc.reintegration_info.reintegrated_equipment_count}/${doc.reintegration_info.total_equipment_count})`}</span>
          </span>
        )}
      </div>
    );
  }

  if (doc.type === 'C11') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black bg-emerald-100 text-emerald-900 border border-emerald-300">
        <span>{language === 'ar' ? 'سند إدخال C11' : 'C11 Entrée'}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black bg-blue-100 text-blue-900 border border-blue-300">
      <span>{language === 'ar' ? 'أمر إصلاح C7' : 'C7 Réparation'}</span>
    </span>
  );
}

export function getBeneficiaryDisplay(doc, language) {
  const snapshot = doc.snapshot || {};
  const bp = snapshot.beneficiary_personnel || snapshot.personnel || {};
  
  const rank = language === 'ar'
    ? (bp.rank_label_ar || snapshot.receiver_rank_ar || doc.personnel_rank_label_ar || '')
    : (bp.rank_label_fr || bp.rank_label_ar || doc.personnel_rank_label_fr || doc.personnel_rank_label_ar || '');

  let name = '';
  if (language === 'ar') {
    name = bp.full_name_ar || snapshot.receiver_name_ar || doc.personnel_full_name_ar ||
           [doc.personnel_last_name, doc.personnel_first_name].filter(Boolean).join(' ');
  } else {
    name = [bp.last_name, bp.first_name].filter(Boolean).join(' ') ||
           [doc.personnel_last_name, doc.personnel_first_name].filter(Boolean).join(' ') ||
           bp.full_name_ar || snapshot.receiver_name_ar || doc.personnel_full_name_ar || '';
  }

  if (!name && !rank) {
    if (doc.type === 'C7') {
      const srcUnit = language === 'ar'
        ? (doc.source_unit_name_ar || doc.source_unit_name)
        : (doc.source_unit_name_fr || doc.source_unit_name || doc.source_unit_name_ar);
      if (srcUnit) {
        return (
          <div className="text-xs">
            <span className="inline-block text-[10px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mb-0.5">
              {language === 'ar' ? 'المصلحة الحائزة' : 'Service demandeur'}
            </span>
            <div className="font-bold text-slate-800 line-clamp-1" title={srcUnit}>{srcUnit}</div>
          </div>
        );
      }
    }
    return <span className="text-slate-400 text-xs">—</span>;
  }

  return (
    <div className="text-xs">
      {rank && (
        <span className="inline-block text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mb-0.5">
          {rank}
        </span>
      )}
      <div className="font-bold text-slate-800 line-clamp-1" title={name}>{name}</div>
    </div>
  );
}
