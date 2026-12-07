'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useLanguage } from '@/components/LanguageProvider';
import { formatDocumentNumber } from '@/lib/c12-display';
import { onDataChanged } from '@/lib/data-events';
import { 
  Monitor, 
  CheckCircle2, 
  Warehouse, 
  Wrench, 
  AlertTriangle, 
  FileClock, 
  ArrowLeft, 
  PlusCircle, 
  ArrowRightLeft, 
  FileSpreadsheet, 
  Building2, 
  History, 
  FileCheck2,
  TrendingUp,
  Cpu,
  Layers,
  ShieldCheck,
  ArrowUpRight
} from 'lucide-react';
import { formatDate } from '@/lib/date-format';

export default function DashboardPage() {
  const { language, t } = useLanguage();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestRef = useRef(null);

  // silent: refresh figures in place (after an operation) without the loading state
  const fetchDashboardData = async ({ silent = false } = {}) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      if (!silent) setLoading(true);
      setError('');
      const res = await fetch('/api/dashboard', { signal: controller.signal, cache: 'no-store' });
      if (controller.signal.aborted) return;
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const json = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) throw new Error(json?.error || 'Failed to load dashboard');
      setData(json);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      console.error('Failed to load dashboard:', err);
      setError('load-failed');
    } finally {
      if (requestRef.current === controller && !controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
    const unsubscribe = onDataChanged(() => fetchDashboardData({ silent: true }));
    return () => {
      unsubscribe();
      requestRef.current?.abort();
    };
  }, []);

  const summary = data?.summary || {
    totalEquipment: 0,
    inService: 0,
    inStock: 0,
    inRepair: 0,
    outOfService: 0,
    documentsToApprove: 0,
  };

  const org = data?.organization || {
    institution_name: 'المدرسة العليا الحربية',
    institution_name_fr: 'École supérieure de guerre',
    institution_name_ar: 'المدرسة العليا الحربية',
    unit_name: 'المديرية العامة',
    unit_name_fr: 'Direction générale',
    unit_name_ar: 'المديرية العامة',
    managing_service: 'مصلحة منظومات الإعلام الآلي',
    managing_service_fr: 'Service des systèmes d’information',
    managing_service_ar: 'مصلحة منظومات الإعلام الآلي',
  };

  const organizationLabel = (field) => language === 'ar'
    ? (org[`${field}_ar`] || org[field] || org[`${field}_fr`] || '')
    : (org[`${field}_fr`] || org[field] || org[`${field}_ar`] || '');

  const functionalCount = (data?.technicalBreakdown || [])
    .filter((item) => ['Functional', 'FunctionalWithReservation', 'Repaired'].includes(item.technical_state))
    .reduce((count, item) => count + item.count, 0);
  const totalCount = summary.totalEquipment || 1;
  const readinessRate = summary.totalEquipment > 0 ? Math.round((functionalCount / totalCount) * 100) : 0;

  return (
    <div className="dashboard-page space-y-6" aria-busy={loading}>
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-semibold text-rose-800">
          <span>{language === 'ar' ? 'تعذر تحميل لوحة التحكم. تحقق من الاتصال وأعد المحاولة.' : 'Impossible de charger le tableau de bord. Réessayez.'}</span>
          <button type="button" onClick={fetchDashboardData} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-bold text-white hover:bg-rose-800">
            {language === 'ar' ? 'إعادة المحاولة' : 'Réessayer'}
          </button>
        </div>
      )}
      <section className="dashboard-hero" aria-labelledby="dashboard-heading">
        <div className="dashboard-hero-copy">
          <div className="dashboard-hero-eyebrow">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('dashboard.compliance')}</span>
          </div>
          <h1 id="dashboard-heading">{organizationLabel('institution_name')}</h1>
          <p className="dashboard-hero-subtitle">
            {organizationLabel('unit_name')} <span aria-hidden="true">·</span> {organizationLabel('managing_service')}
          </p>
          <div className="dashboard-hero-actions">
            <Link href="/equipment?action=new_c11" className="dashboard-primary-action">
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>{t('dashboard.newEquipment')}</span>
            </Link>
            <Link href="/equipment?action=transfer_c12" className="dashboard-secondary-action">
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t('dashboard.internalDistribution')}</span>
            </Link>
            <Link href="/import" className="dashboard-secondary-action">
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>{language === 'ar' ? 'الاستيراد ونماذج الوثائق' : 'Importation & Modèles'}</span>
            </Link>
            <Link href="/documents" className="dashboard-secondary-action">
              <FileClock className="h-4 w-4" aria-hidden="true" />
              <span>{t('dashboard.accountingDocuments')}</span>
            </Link>
          </div>
        </div>
        <div className="dashboard-hero-media">
          <Image
            src="/logeci-brand.png"
            alt={language === 'ar' ? 'شعار برمجية LOGECI لتسيير التجهيزات والمستهلكات الإعلامية' : 'Logo LOGECI, gestion des équipements et consommables informatiques'}
            width={1024}
            height={572}
            sizes="(max-width: 900px) 100vw, 480px"
            priority
            className="dashboard-hero-logo"
          />
          <div className="dashboard-readiness">
            <span className="dashboard-readiness-icon"><TrendingUp className="h-4 w-4" aria-hidden="true" /></span>
            <span>{t('dashboard.readiness')}</span>
            <strong dir="ltr">{data ? `${readinessRate}%` : '—'}</strong>
          </div>
        </div>
      </section>

      {/* Main KPI Stat Cards - Clickable */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-4">
        {/* 1. Total Equipment */}
        <Link
          href="/equipment"
          className="dashboard-stat group block bg-white p-5 border border-slate-200 hover:border-teal-500 hover:shadow-lg hover:-translate-y-1 transition-all duration-200 cursor-pointer rounded-2xl"
          title={language === 'ar' ? 'عرض السجل الكامل للتجهيزات المسجلة في C1' : 'Consulter le registre complet du matériel (C1)'}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 group-hover:text-teal-700 transition-colors flex items-center gap-1">
              {t('dashboard.totalEquipment')}
              <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-teal-600" />
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-110 group-hover:bg-emerald-100 transition-all">
              <Monitor className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-slate-900 mt-2 font-mono group-hover:text-teal-800 transition-colors">
            {loading && !data ? <span className="dashboard-number-skeleton" aria-label={language === 'ar' ? 'جار التحميل' : 'Chargement'} /> : data ? summary.totalEquipment : '—'}
          </div>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">{t('dashboard.c1Registered')}</span>
        </Link>

        {/* 2. In Service */}
        <Link
          href="/inventory?category=distributed&type=equipment"
          className="dashboard-stat group block bg-white p-5 border border-slate-200 hover:border-blue-500 hover:shadow-lg hover:-translate-y-1 transition-all duration-200 cursor-pointer rounded-2xl"
          title={language === 'ar' ? 'عرض التجهيزات الموزعة والموضوعة في الخدمة' : 'Consulter le matériel distribué en service (U1)'}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 group-hover:text-blue-700 transition-colors flex items-center gap-1">
              {t('dashboard.inService')}
              <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-blue-600" />
            </span>
            <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-110 group-hover:bg-blue-100 transition-all">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-blue-700 mt-2 font-mono group-hover:text-blue-800 transition-colors">
            {loading && !data ? <span className="dashboard-number-skeleton" aria-label={language === 'ar' ? 'جار التحميل' : 'Chargement'} /> : data ? summary.inService : '—'}
          </div>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">{t('dashboard.distributedU1')}</span>
        </Link>

        {/* 3. In Stock */}
        <Link
          href="/inventory?category=magasin&type=equipment"
          className="dashboard-stat group block bg-white p-5 border border-slate-200 hover:border-emerald-500 hover:shadow-lg hover:-translate-y-1 transition-all duration-200 cursor-pointer rounded-2xl"
          title={language === 'ar' ? 'عرض التجهيزات الجاهزة في المخزن والمتاحة للتوزيع' : 'Consulter les équipements en stock magasin'}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 group-hover:text-emerald-700 transition-colors flex items-center gap-1">
              {t('dashboard.inStock')}
              <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-600" />
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-110 group-hover:bg-emerald-100 transition-all">
              <Warehouse className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-emerald-700 mt-2 font-mono group-hover:text-emerald-800 transition-colors">
            {loading && !data ? <span className="dashboard-number-skeleton" aria-label={language === 'ar' ? 'جار التحميل' : 'Chargement'} /> : data ? summary.inStock : '—'}
          </div>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">{t('dashboard.readyForDelivery')}</span>
        </Link>

        {/* 4. In Repair */}
        <Link
          href="/maintenance"
          className="dashboard-stat group block bg-white p-5 border border-slate-200 hover:border-amber-500 hover:shadow-lg hover:-translate-y-1 transition-all duration-200 cursor-pointer rounded-2xl"
          title={language === 'ar' ? 'عرض ملفات الصيانة الداخلية والخارجية الجارية' : 'Consulter les dossiers de maintenance interne et externe en cours'}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 group-hover:text-amber-700 transition-colors flex items-center gap-1">
              {t('dashboard.inRepair')}
              <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-amber-600" />
            </span>
            <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-110 group-hover:bg-amber-100 transition-all">
              <Wrench className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-amber-700 mt-2 font-mono group-hover:text-amber-800 transition-colors">
            {loading && !data ? <span className="dashboard-number-skeleton" aria-label={language === 'ar' ? 'جار التحميل' : 'Chargement'} /> : data ? summary.inRepair : '—'}
          </div>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">{t('dashboard.activeC7')}</span>
        </Link>

        {/* 5. Out of Service */}
        <Link
          href="/equipment?reformCandidates=1"
          className="dashboard-stat group block bg-white p-5 border border-slate-200 hover:border-rose-500 hover:shadow-lg hover:-translate-y-1 transition-all duration-200 cursor-pointer rounded-2xl"
          title={language === 'ar' ? 'عرض التجهيزات غير الصالحة أو المقترحة للصرف' : 'Consulter le matériel hors service ou non réparable'}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 group-hover:text-rose-700 transition-colors flex items-center gap-1">
              {t('dashboard.outOfService')}
              <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-rose-600" />
            </span>
            <div className="h-8 w-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center group-hover:scale-110 group-hover:bg-rose-100 transition-all">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-rose-700 mt-2 font-mono group-hover:text-rose-800 transition-colors">
            {loading && !data ? <span className="dashboard-number-skeleton" aria-label={language === 'ar' ? 'جار التحميل' : 'Chargement'} /> : data ? summary.outOfService : '—'}
          </div>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">{t('dashboard.unserviceable')}</span>
        </Link>

        {/* 6. Documents to approve */}
        <Link
          href="/documents?status=Executed"
          className="dashboard-stat group block bg-white p-5 border border-slate-200 hover:border-purple-500 hover:shadow-lg hover:-translate-y-1 transition-all duration-200 cursor-pointer rounded-2xl"
          title={language === 'ar' ? 'عرض السندات الجاهزة للإرسال والمصادقة' : 'Consulter les documents prêts à transmettre'}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 group-hover:text-purple-700 transition-colors flex items-center gap-1">
              {t('dashboard.awaitingVisa')}
              <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-purple-600" />
            </span>
            <div className="h-8 w-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center group-hover:scale-110 group-hover:bg-purple-100 transition-all">
              <FileCheck2 className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-purple-700 mt-2 font-mono group-hover:text-purple-800 transition-colors">
            {loading && !data ? <span className="dashboard-number-skeleton" aria-label={language === 'ar' ? 'جار التحميل' : 'Chargement'} /> : data ? summary.documentsToApprove : '—'}
          </div>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">{t('dashboard.awaitingAccountant')}</span>
        </Link>
      </div>

      {/* Grid: Categories & State breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Categories breakdown */}
        <div className="dashboard-panel bg-white p-5 sm:p-6 border border-slate-200 lg:col-span-2">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
            <div className="flex items-center space-x-2 space-x-reverse">
              <Cpu className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-black text-slate-800">{t('dashboard.categoryBreakdown')}</h2>
            </div>
            <Link href="/equipment" className="text-xs font-bold text-emerald-600 hover:underline flex items-center space-x-1 space-x-reverse">
              <span>{t('dashboard.viewInventory')}</span>
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="space-y-3.5">
            {data?.categoryBreakdown?.length > 0 ? (
              data.categoryBreakdown.map((cat, idx) => {
                const total = summary.totalEquipment || 1;
                const percent = Math.round((cat.count / total) * 100);
                const catDisplayName = language === 'ar'
                  ? (cat.category_name_ar || cat.category_name)
                  : (cat.category_name_fr || cat.category_name);
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center justify-between gap-3 text-xs font-bold">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-slate-800">{catDisplayName}</span>
                        <Link
                          href={`/documents?action=new_c12&scope=equipment&categoryId=${encodeURIComponent(cat.category_id)}&categoryLabel=${encodeURIComponent(catDisplayName)}`}
                          className="no-print inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-50 px-2 py-1 text-[10px] font-black text-teal-800 ring-1 ring-inset ring-teal-200 hover:bg-teal-100"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          {t('dashboard.createC12')}
                        </Link>
                      </div>
                      <span className="text-slate-500 font-mono">{t('dashboard.itemCount', { count: cat.count, percent })}</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-600 transition-all duration-500"
                        style={{ width: `${percent}%` }}
                      ></div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="text-center py-8 text-xs text-slate-400 font-medium">
                {!data ? (loading ? (language === 'ar' ? 'جار تحميل الأصناف…' : 'Chargement des catégories…') : (language === 'ar' ? 'البيانات غير متاحة' : 'Données indisponibles')) : t('dashboard.noCategories')}
              </div>
            )}
          </div>
        </div>

        {/* Operational accounting principles card */}
        <div className="dashboard-panel bg-white p-5 sm:p-6 border border-slate-200 flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 space-x-reverse mb-4 pb-2 border-b border-slate-100">
              <Layers className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-black text-slate-800">{t('dashboard.accountingRules')}</h2>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                <span className="font-bold text-emerald-900 block mb-1">{t('dashboard.c11RuleTitle')}</span>
                <span className="text-emerald-800">
                  {t('dashboard.c11Rule')}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80">
                <span className="font-bold text-blue-900 block mb-1">{t('dashboard.c12RuleTitle')}</span>
                <span className="text-blue-800">
                  {t('dashboard.c12Rule')}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
                <span className="font-bold text-amber-900 block mb-1">{t('dashboard.c7RuleTitle')}</span>
                <span className="text-amber-800">
                  {t('dashboard.c7Rule')}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 mt-4">
            <Link
              href="/documents"
              className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 space-x-reverse transition-colors"
            >
              <span>{t('dashboard.manageDocuments')}</span>
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Grid: Recent Movements & Pending Documents */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Movements */}
        <div className="dashboard-panel bg-white p-5 sm:p-6 border border-slate-200">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
            <div className="flex items-center space-x-2 space-x-reverse">
              <History className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-black text-slate-800">{t('dashboard.recentMovements')}</h2>
            </div>
            <Link href="/documents" className="text-xs font-bold text-emerald-600 hover:underline">
              {t('dashboard.manageDocuments')}
            </Link>
          </div>

          <div className="dashboard-feed divide-y divide-slate-100">
            {data?.recentMovements?.length > 0 ? (
              data.recentMovements.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="flex items-center space-x-2 space-x-reverse">
                      <span className="font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                        {m.document_type} · {formatDocumentNumber(m.document_number)}
                      </span>
                      <span className="font-bold text-slate-800">{m.inventory_number}</span>
                    </div>
                    <p className="text-slate-500 mt-1">{m.designation}</p>
                  </div>
                  <div className="text-left font-mono text-[11px] text-slate-400">
                    {formatDate(m.occurred_at)}
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center py-6 text-xs text-slate-400 font-medium">
                {!data ? (loading ? (language === 'ar' ? 'جار تحميل الحركات…' : 'Chargement des mouvements…') : (language === 'ar' ? 'البيانات غير متاحة' : 'Données indisponibles')) : t('dashboard.noMovements')}
              </div>
            )}
          </div>
        </div>

        {/* Pending Documents */}
        <div className="dashboard-panel bg-white p-5 sm:p-6 border border-slate-200">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
            <div className="flex items-center space-x-2 space-x-reverse">
              <FileClock className="h-5 w-5 text-purple-600" />
              <h2 className="text-base font-black text-slate-800">{t('dashboard.pendingDocuments')}</h2>
            </div>
            <Link href="/documents" className="text-xs font-bold text-purple-600 hover:underline">
              {t('dashboard.manageDocuments')}
            </Link>
          </div>

          <div className="dashboard-feed divide-y divide-slate-100">
            {data?.pendingDocuments?.length > 0 ? (
              data.pendingDocuments.map((doc) => (
                <div key={doc.id} className="py-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="flex items-center space-x-2 space-x-reverse">
                      <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                        {doc.type} · {formatDocumentNumber(doc.number)}
                      </span>
                      <span className="font-semibold text-slate-800">{doc.title}</span>
                    </div>
                    <p className="text-slate-500 mt-1">{t('dashboard.state')} {t(`status.${doc.status}`)}</p>
                  </div>
                  <Link
                    href={`/documents?docId=${doc.id}`}
                    className="px-3 py-1 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-lg font-bold"
                  >
                    {t('dashboard.preview')}
                  </Link>
                </div>
              ))
            ) : (
              <div className="text-center py-6 text-xs text-slate-400 font-medium">
                {!data ? (loading ? (language === 'ar' ? 'جار تحميل السندات…' : 'Chargement des documents…') : (language === 'ar' ? 'البيانات غير متاحة' : 'Données indisponibles')) : t('dashboard.allCompleted')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
