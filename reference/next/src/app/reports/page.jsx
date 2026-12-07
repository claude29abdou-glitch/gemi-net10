'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  FileDown,
  Printer,
  FileSpreadsheet,
  Filter,
  Columns3,
  ArrowUp,
  ArrowDown,
  X,
  RefreshCw,
  RotateCcw,
  Loader2,
  SlidersHorizontal,
  CalendarRange,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { downloadExcel } from '@/lib/excel-client';
import { printSituation } from '@/lib/situation-print';
import { formatDate } from '@/lib/date-format';
import { onDataChanged } from '@/lib/data-events';
import {
  REPORT_TYPES,
  REPORT_COLUMNS,
  EMPTY_REPORT_FILTERS,
  defaultColumnKeys,
  buildReportRows,
  filterReportRows,
  sortReportRows,
  reportFilterOptions,
  reportTotals,
} from '@/lib/output-reports';

const STORAGE_KEY = 'gemi.reports.columns.v1';
const PREVIEW_PAGE_SIZE = 50;

function readSavedColumns() {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveColumns(map) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Private window / blocked storage: the choice simply is not remembered.
  }
}

export default function ReportsPage() {
  return (
    <React.Suspense fallback={<div className="p-12 text-center font-bold text-slate-500">…</div>}>
      <ReportsContent />
    </React.Suspense>
  );
}

function ReportsContent() {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const tr = (fr, ar) => (isAr ? ar : fr);
  const searchParams = useSearchParams();
  const initialType = REPORT_TYPES.some((t) => t.id === searchParams.get('type')) ? searchParams.get('type') : 'dEq';

  const [typeId, setTypeId] = useState(initialType);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(EMPTY_REPORT_FILTERS);
  const [columnsByType, setColumnsByType] = useState({});
  const [sort, setSort] = useState({ key: '', direction: 'asc' });
  const [orientation, setOrientation] = useState('landscape');
  const [customTitle, setCustomTitle] = useState('');
  const [withTotals, setWithTotals] = useState(true);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [previewPosition, setPreviewPosition] = useState({ key: '', page: 1 });
  // « Personnalisée » chosen: show the two date fields even before a date is typed.
  const [customPeriodOpen, setCustomPeriodOpen] = useState(false);

  const type = REPORT_TYPES.find((t) => t.id === typeId);

  const loadData = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/inventory', { cache: 'no-store' });
      if (res.ok) setData(await res.json());
    } catch (error) {
      console.error('Reports: inventory unavailable', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    return onDataChanged(() => loadData({ silent: true }));
  }, []);

  // Column choices remembered on this computer (read after mount: no storage during SSR).
  useEffect(() => {
    const saved = readSavedColumns();
    if (Object.keys(saved).length) setColumnsByType(saved); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);

  // A new report type starts with clean filters, its own sort and default title.
  const selectType = (id) => {
    if (id === typeId) return;
    setTypeId(id);
    setFilters(EMPTY_REPORT_FILTERS);
    setSort({ key: '', direction: 'asc' });
    setCustomTitle('');
    setCustomPeriodOpen(false);
    setMessage(null);
  };

  const catalog = REPORT_COLUMNS[typeId];
  const selectedKeys = useMemo(() => {
    const saved = (columnsByType[typeId] || []).filter((key) => catalog.some((c) => c.key === key));
    return saved.length ? saved : defaultColumnKeys(typeId);
  }, [columnsByType, typeId, catalog]);
  const selectedColumns = selectedKeys.map((key) => catalog.find((c) => c.key === key));

  const updateColumns = (keys) => {
    const next = { ...columnsByType, [typeId]: keys };
    setColumnsByType(next);
    saveColumns(next);
  };
  const toggleColumn = (key) => updateColumns(
    selectedKeys.includes(key) ? selectedKeys.filter((k) => k !== key) : [...selectedKeys, key],
  );
  const moveColumn = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= selectedKeys.length) return;
    const keys = [...selectedKeys];
    [keys[index], keys[target]] = [keys[target], keys[index]];
    updateColumns(keys);
  };

  const allRows = useMemo(() => buildReportRows(typeId, data, language), [typeId, data, language]);
  // Rows available per report type (before filters), shown on the type buttons.
  const typeCounts = useMemo(() => {
    const mEq = data?.magasin?.equipment?.length || 0;
    const dEq = data?.distributed?.equipment?.length || 0;
    const iEq = data?.maintenance?.internal?.length || 0;
    const xEq = data?.maintenance?.external?.length || 0;
    const aEq = data?.acquisitions?.equipment?.length || 0;
    const aCons = data?.acquisitions?.consumables?.length || 0;
    return {
      dEq, iEq, xEq, mEq, allEq: mEq + dEq + iEq + xEq,
      dCons: data?.distributed?.consumables?.length || 0,
      mCons: data?.magasin?.consumables?.length || 0,
      aEq, aCons,
      rEq: data?.reforms?.equipment?.length || 0,
    };
  }, [data]);
  const options = useMemo(() => reportFilterOptions(typeId, allRows, language, data?.technicalStates), [typeId, allRows, language, data]);
  const rows = useMemo(
    () => sortReportRows(filterReportRows(allRows, filters, selectedKeys), sort.key, sort.direction, language),
    [allRows, filters, selectedKeys, sort, language],
  );
  const previewKey = JSON.stringify([typeId, filters, sort, rows.length]);
  const previewPageCount = Math.max(1, Math.ceil(rows.length / PREVIEW_PAGE_SIZE));
  const previewPage = previewPosition.key === previewKey ? Math.min(previewPosition.page, previewPageCount) : 1;
  const previewStart = (previewPage - 1) * PREVIEW_PAGE_SIZE;
  const previewRows = rows.slice(previewStart, previewStart + PREVIEW_PAGE_SIZE);
  const totals = useMemo(() => reportTotals(typeId, rows, language), [typeId, rows, language]);
  const availableYears = useMemo(() => [...new Set(allRows
    .map((row) => String(row._date || '').slice(0, 4))
    .filter((year) => /^\d{4}$/.test(year)))]
    .sort((a, b) => b.localeCompare(a)), [allRows]);
  // Period: one choice among « Toutes les dates » (no date limit), a year, the last 5 years, or a custom range.
  const currentYear = new Date().getFullYear();
  const setPeriod = (from, to) => {
    setCustomPeriodOpen(false);
    setFilters((current) => ({ ...current, from, to }));
  };
  const wholeYear = filters.from?.match(/^(\d{4})-01-01$/)?.[1];
  const periodMode = customPeriodOpen ? 'custom'
    : !filters.from && !filters.to ? 'all'
      : wholeYear && filters.to === `${wholeYear}-12-31` ? `year:${wholeYear}`
        : filters.from === `${currentYear - 4}-01-01` && filters.to === `${currentYear}-12-31` ? 'last5'
          : 'custom';
  // Years present in this état (most recent first), plus a year chosen earlier that is older.
  const yearChoices = [...new Set([...availableYears.slice(0, 5), ...(periodMode.startsWith('year:') ? [wholeYear] : [])])]
    .sort((a, b) => b.localeCompare(a));
  const has = (filter) => type.filters.includes(filter);

  const title = customTitle.trim() || (isAr ? type.title.ar : type.title.fr);

  // Active filters, shown as removable chips and printed in the header of the état.
  const activeFilters = () => {
    const list = [];
    const add = (key, label, value, clear) => list.push({ key, label, value, clear });
    if (filters.situation) {
      add('situation', tr('Situation', 'الوضعية'), ({ stock: tr('En magasin', 'بالمخزن'), distributed: tr('Distribués', 'موزع'), internal: tr('Maintenance interne', 'صيانة داخلية'), external: tr('Réparation externe', 'تصليح خارجي') })[filters.situation] || filters.situation,
        () => setFilters((f) => ({ ...f, situation: '' })));
    }
    if (filters.from || filters.to) {
      const value = periodMode.startsWith('year:') ? wholeYear
        : `${filters.from ? formatDate(filters.from) : '…'} → ${filters.to ? formatDate(filters.to) : '…'}`;
      add('period', `${tr('Période', 'الفترة')} (${isAr ? type.periodLabel?.ar : type.periodLabel?.fr})`, value, () => setPeriod('', ''));
    }
    if (filters.person.trim()) add('person', tr('Personne', 'الشخص'), filters.person.trim(), () => setFilters((f) => ({ ...f, person: '' })));
    if (filters.service) add('service', tr('Service', 'المصلحة'), filters.service, () => setFilters((f) => ({ ...f, service: '' })));
    if (filters.place) add('place', tr('Magasin', 'المخزن'), filters.place, () => setFilters((f) => ({ ...f, place: '' })));
    if (filters.category) add('category', tr('Catégorie', 'الصنف'), filters.category, () => setFilters((f) => ({ ...f, category: '' })));
    if (filters.state) {
      add('state', typeId === 'mCons' ? tr('Niveau de stock', 'مستوى المخزون') : tr('État technique', 'الحالة التقنية'),
        options.states.find((s) => s.value === filters.state)?.label || filters.state,
        () => setFilters((f) => ({ ...f, state: '' })));
    }
    if (filters.search.trim()) add('search', tr('Recherche', 'بحث'), filters.search.trim(), () => setFilters((f) => ({ ...f, search: '' })));
    return list;
  };
  const filterSummary = () => activeFilters().map(({ label, value }) => ({ label, value }));
  const clearAllFilters = () => {
    setCustomPeriodOpen(false);
    setFilters(EMPTY_REPORT_FILTERS);
  };

  const reportPayload = () => ({
    isAr,
    orientation,
    title,
    printedOn: formatDate(new Date()),
    filters: filterSummary(),
    columns: selectedColumns.map((col) => ({ key: col.key, label: isAr ? col.ar : col.fr, align: col.align, mono: col.mono })),
    rows: rows.map((row) => Object.fromEntries(selectedKeys.map((key) => [key, row[key] ?? '']))),
    totals: withTotals ? totals : [],
  });
  const fileBase = `etat-${typeId}-${new Date().toISOString().slice(0, 10)}`;

  const handlePdf = async () => {
    if (!selectedKeys.length) return;
    setBusy('pdf');
    setMessage(null);
    try {
      const res = await fetch('/api/reports/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...reportPayload(), fileName: fileBase }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        if (json.code === 'NO_PDF_BROWSER') {
          printSituation(reportPayload());
        }
        setMessage({ tone: 'error', text: json.error || tr('Échec de la génération du PDF.', 'تعذر توليد ملف PDF.') });
        return;
      }
      const blobUrl = URL.createObjectURL(await res.blob());
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = `${fileBase}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      setMessage({ tone: 'ok', text: tr(`PDF téléchargé (${rows.length} ligne(s)).`, `تم تنزيل ملف PDF (${rows.length} سطر).`) });
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'error', text: tr('Serveur injoignable.', 'تعذر الاتصال بالخادم.') });
    } finally {
      setBusy('');
    }
  };

  const handlePrint = () => {
    if (!selectedKeys.length) return;
    printSituation(reportPayload());
  };

  const handleExcel = async () => {
    if (!selectedKeys.length) return;
    setBusy('xlsx');
    try {
      const headers = selectedColumns.map((col) => (isAr ? col.ar : col.fr));
      await downloadExcel(
        rows.map((row) => Object.fromEntries(selectedColumns.map((col, i) => [headers[i], row[col.key] ?? '']))),
        isAr ? type.ar : type.fr,
        `${fileBase}.xlsx`,
        headers,
        { officialReportTitle: title, orientation },
      );
    } finally {
      setBusy('');
    }
  };

  const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold';
  const labelClass = 'mb-1 block text-xs font-bold text-slate-700';

  return (
    <div className="space-y-5 pb-12">
      {/* HEADER */}
      <div className="rounded-3xl border border-slate-800 bg-[#0b1624] p-6 text-white shadow-xl">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <span className="mb-2 inline-block rounded-full border border-teal-500/30 bg-teal-500/20 px-3 py-1 text-xs font-black uppercase tracking-wider text-teal-300">
              PDF · Excel
            </span>
            <h1 className="text-2xl font-black sm:text-3xl" style={{ color: '#ffffff' }}>
              {tr('États de sortie', 'الكشوف والحالات')}
            </h1>
            <p className="mt-1 text-xs font-medium text-slate-200 sm:text-sm">
              {tr(
                'Choisissez l’état, filtrez les lignes, puis réglez la mise en page avant d’imprimer ou d’exporter.',
                'اختر الكشف، صفِّ الأسطر، ثم اضبط إعدادات الكشف قبل الطباعة أو التصدير.',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadData()}
            disabled={loading}
            className="flex items-center gap-1.5 self-start rounded-xl bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {tr('Actualiser', 'تحديث البيانات')}
          </button>
        </div>

        {/* REPORT TYPE */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4">
          {REPORT_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectType(t.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-black transition-colors ${
                t.id === typeId ? 'bg-teal-600 text-white shadow-md' : 'bg-white/5 text-slate-200 hover:bg-white/15'
              }`}
            >
              {isAr ? t.ar : t.fr}
              {!loading && <span className="ms-1.5 rounded-full bg-black/20 px-1.5 py-0.5 font-mono text-[10px]">{typeCounts[t.id]}</span>}
            </button>
          ))}
        </div>
      </div>

      {/* Filters, actions and preview on the left; page settings in a sticky column on the right,
          so a long column list never leaves an empty gap under the filters. */}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
        {/* FILTERS — which rows go into the état */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs" aria-labelledby="report-filters-title">
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <Filter className="h-4 w-4 text-teal-700" />
            <div>
              <h2 id="report-filters-title" className="text-sm font-black text-slate-800">{tr('Filtres', 'التصفية')}</h2>
              <p className="text-xs font-semibold text-slate-500">{tr('Quelles lignes figurent dans l’état', 'الأسطر التي تظهر في الكشف')}</p>
            </div>
          </div>

          <div className="space-y-4 p-4">
            {has('period') && (
              <fieldset>
                <legend className={labelClass}>
                  <CalendarRange className="me-1 inline h-3.5 w-3.5 text-teal-700" />
                  {tr('Période', 'الفترة')} · <span className="font-semibold text-slate-500">{isAr ? type.periodLabel.ar : type.periodLabel.fr}</span>
                </legend>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr('Période', 'الفترة')}>
                  {[
                    { id: 'all', label: tr('Toutes les dates', 'كل التواريخ'), pick: () => setPeriod('', '') },
                    ...yearChoices.map((year) => ({ id: `year:${year}`, label: year, pick: () => setPeriod(`${year}-01-01`, `${year}-12-31`) })),
                    { id: 'last5', label: tr('5 dernières années', 'آخر 5 سنوات'), pick: () => setPeriod(`${currentYear - 4}-01-01`, `${currentYear}-12-31`) },
                    { id: 'custom', label: tr('Personnalisée…', 'فترة مخصصة…'), pick: () => setCustomPeriodOpen(true) },
                  ].map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      role="radio"
                      aria-checked={periodMode === choice.id}
                      onClick={choice.pick}
                      className={`rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                        periodMode === choice.id
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-teal-500 hover:text-teal-800'
                      }`}
                    >
                      {choice.label}
                    </button>
                  ))}
                </div>
                {periodMode === 'custom' && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                      {tr('Du', 'من')}
                      <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} className={`${inputClass} w-auto`} />
                    </label>
                    <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                      {tr('Au', 'إلى')}
                      <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} className={`${inputClass} w-auto`} />
                    </label>
                  </div>
                )}
              </fieldset>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="sm:col-span-2 lg:col-span-3">
                <span className={labelClass}>{tr('Recherche libre', 'بحث حر')}</span>
                <input
                  value={filters.search}
                  onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                  placeholder={tr('N° inventaire, désignation, S/N…', 'رقم الجرد، التسمية، الرقم التسلسلي…')}
                  className={inputClass}
                />
              </label>

              {has('situation') && (
                <label>
                  <span className={labelClass}>{tr('Situation', 'الوضعية')}</span>
                  <select value={filters.situation} onChange={(e) => setFilters({ ...filters, situation: e.target.value })} className={inputClass}>
                    <option value="">{tr('Toutes les situations', 'كل الوضعيات')}</option>
                    <option value="stock">{tr('En magasin', 'بالمخزن')}</option>
                    <option value="distributed">{tr('Distribués', 'موزع')}</option>
                    <option value="internal">{tr('Maintenance interne', 'صيانة داخلية')}</option>
                    <option value="external">{tr('Réparation externe', 'تصليح خارجي')}</option>
                  </select>
                </label>
              )}

              {has('person') && (
                <label>
                  <span className={labelClass}>{tr('Nom de la personne', 'اسم الشخص')}</span>
                  <input
                    list="report-persons"
                    value={filters.person}
                    onChange={(e) => setFilters({ ...filters, person: e.target.value })}
                    placeholder={tr('Nom, prénom…', 'الاسم واللقب…')}
                    className={inputClass}
                  />
                  <datalist id="report-persons">
                    {options.persons.map((name) => <option key={name} value={name} />)}
                  </datalist>
                </label>
              )}

              {has('service') && (
                <label>
                  <span className={labelClass}>{tr('Service / structure', 'المصلحة / الهيكل')}</span>
                  <select value={filters.service} onChange={(e) => setFilters({ ...filters, service: e.target.value })} className={inputClass}>
                    <option value="">{tr('Tous', 'الكل')}</option>
                    {options.services.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
              )}

              {has('place') && (
                <label>
                  <span className={labelClass}>{tr('Magasin', 'المخزن')}</span>
                  <select value={filters.place} onChange={(e) => setFilters({ ...filters, place: e.target.value })} className={inputClass}>
                    <option value="">{tr('Tous', 'الكل')}</option>
                    {options.places.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
              )}

              {has('category') && (
                <label>
                  <span className={labelClass}>{tr('Catégorie', 'الصنف')}</span>
                  <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} className={inputClass}>
                    <option value="">{tr('Toutes', 'الكل')}</option>
                    {options.categories.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
              )}

              {has('state') && (
                <label>
                  <span className={labelClass}>{typeId === 'mCons' ? tr('Niveau de stock', 'مستوى المخزون') : tr('État technique', 'الحالة التقنية')}</span>
                  <select value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })} className={inputClass}>
                    <option value="">{tr('Tous', 'الكل')}</option>
                    {options.states.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </label>
              )}
            </div>
          </div>

          {/* Active filters: what the état is limited to, one click to remove each */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-b-2xl border-t border-slate-100 bg-slate-50 px-4 py-2.5">
            {activeFilters().length === 0 ? (
              <span className="text-xs font-semibold text-slate-500">{tr('Aucun filtre : toutes les lignes sont incluses.', 'بدون تصفية: كل الأسطر مدرجة.')}</span>
            ) : (
              <>
                <span className="text-xs font-bold text-slate-600">{tr('Filtres actifs', 'التصفية المفعلة')} :</span>
                {activeFilters().map((chip) => (
                  <span key={chip.key} className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-white py-0.5 pe-1 ps-2.5 text-xs font-bold text-teal-900">
                    <span className="font-semibold text-slate-500">{chip.label} :</span> {chip.value}
                    <button type="button" onClick={chip.clear} className="rounded-full p-0.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600" aria-label={`${tr('Retirer le filtre', 'إزالة التصفية')} ${chip.label}`}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
                <button type="button" onClick={clearAllFilters} className="ms-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-600 hover:text-rose-600">
                  <RotateCcw className="h-3.5 w-3.5" />{tr('Tout effacer', 'مسح الكل')}
                </button>
              </>
            )}
          </div>
        </section>

        {/* ACTIONS */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/50 p-3">
          <span className="text-xs font-black text-slate-700">
            {loading ? tr('Chargement…', 'جاري التحميل…') : tr(`${rows.length} ligne(s) sur ${allRows.length}`, `${rows.length} سطر من أصل ${allRows.length}`)}
          </span>
          {message && (
            <span className={`text-xs font-bold ${message.tone === 'ok' ? 'text-emerald-700' : 'text-rose-600'}`}>{message.text}</span>
          )}
          <div className="ms-auto flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handlePdf}
              disabled={loading || busy !== '' || !selectedKeys.length}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-teal-800 disabled:opacity-50"
            >
              {busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              {tr('Télécharger le PDF', 'تنزيل PDF')}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={loading || !selectedKeys.length}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-black text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />{tr('Imprimer', 'طباعة')}
            </button>
            <button
              type="button"
              onClick={handleExcel}
              disabled={loading || busy !== '' || !selectedKeys.length}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-black text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />Excel
            </button>
          </div>
        </div>

        {/* PREVIEW */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-baseline gap-2 border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-black text-slate-800">{tr('Aperçu', 'معاينة')} — {title}</h2>
            {rows.length > PREVIEW_PAGE_SIZE && (
              <span className="text-[11px] font-bold text-slate-500">
                {tr(`Lignes ${previewStart + 1}–${previewStart + previewRows.length} sur ${rows.length} ; l’export contient toutes les lignes.`, `الأسطر ${previewStart + 1}–${previewStart + previewRows.length} من ${rows.length}؛ التصدير يشمل كل الأسطر.`)}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-2 py-2 text-center font-black">N°</th>
                  {selectedColumns.map((col) => (
                    <th
                      key={col.key}
                      className={`cursor-pointer whitespace-nowrap px-2 py-2 font-black hover:text-teal-700 ${col.align === 'end' ? 'text-end' : col.align === 'center' ? 'text-center' : 'text-start'}`}
                      onClick={() => setSort((prev) => ({ key: col.key, direction: prev.key === col.key && prev.direction === 'asc' ? 'desc' : 'asc' }))}
                    >
                      {isAr ? col.ar : col.fr}
                      {sort.key === col.key && (sort.direction === 'asc' ? ' ▲' : ' ▼')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, index) => (
                  <tr key={previewStart + index} className="border-t border-slate-100 hover:bg-slate-50/60">
                    <td className="px-2 py-1.5 text-center font-mono text-slate-400">{previewStart + index + 1}</td>
                    {selectedColumns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-2 py-1.5 text-slate-800 ${col.mono ? 'font-mono' : ''} ${col.align === 'end' ? 'text-end' : col.align === 'center' ? 'text-center' : 'text-start'}`}
                        dir={col.mono ? 'ltr' : undefined}
                      >
                        {row[col.key]}
                      </td>
                    ))}
                  </tr>
                ))}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={selectedColumns.length + 1} className="px-4 py-8 text-center font-bold text-slate-500">
                      {allRows.length > 0 ? tr('Aucun élément ne correspond aux filtres.', 'لا توجد عناصر مطابقة للتصفية.') : (
                        <div className="space-y-3">
                          <p>
                            {typeId.startsWith('d')
                              ? tr('Aucune sortie enregistrée : cet état se remplit après l’exécution d’un bon C12 (équipements) ou d’une sortie de consommables.',
                                'لا توجد أي عملية خروج مسجلة: يمتلئ هذا الكشف بعد تنفيذ سند C12 (للعتاد) أو إخراج مستهلكات.')
                              : tr('Aucun élément enregistré pour ce type d’état.', 'لا توجد عناصر مسجلة لهذا النوع من الكشوف.')}
                          </p>
                          <div className="flex flex-wrap justify-center gap-2">
                            {REPORT_TYPES.filter((t) => t.id !== typeId && typeCounts[t.id] > 0).map((t) => (
                              <button key={t.id} type="button" onClick={() => selectType(t.id)}
                                className="rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-black text-teal-800 hover:bg-teal-50">
                                {isAr ? t.ar : t.fr} ({typeCounts[t.id]})
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {previewPageCount > 1 && (
            <div className="flex items-center justify-center gap-3 border-t border-slate-100 px-4 py-3 text-xs font-bold text-slate-700">
              <button type="button" disabled={previewPage === 1} onClick={() => setPreviewPosition({ key: previewKey, page: previewPage - 1 })} className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40">{tr('Précédent', 'السابق')}</button>
              <span>{tr(`Page ${previewPage} / ${previewPageCount}`, `الصفحة ${previewPage} / ${previewPageCount}`)}</span>
              <button type="button" disabled={previewPage === previewPageCount} onClick={() => setPreviewPosition({ key: previewKey, page: previewPage + 1 })} className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40">{tr('Suivant', 'التالي')}</button>
            </div>
          )}
          {withTotals && rows.length > 0 && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 px-4 py-3 text-xs font-black text-slate-700">
              {totals.map((t) => <span key={t.label}>{t.label} : {t.value}</span>)}
            </div>
          )}
        </section>
        </div>

        <aside className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
        {/* LAYOUT — how the état is printed / exported (does not change which rows are included) */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs" aria-labelledby="report-layout-title">
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <SlidersHorizontal className="h-4 w-4 text-teal-700" />
            <div>
              <h2 id="report-layout-title" className="text-sm font-black text-slate-800">{tr('Mise en page de l’état', 'إعدادات الكشف')}</h2>
              <p className="text-xs font-semibold text-slate-500">{tr('Titre, présentation et colonnes du document', 'عنوان الوثيقة وشكلها وأعمدتها')}</p>
            </div>
          </div>

          <div className="space-y-3 p-4">
            <label className="block">
              <span className={labelClass}>{tr('Titre de l’état', 'عنوان الكشف')}</span>
              <input
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={isAr ? type.title.ar : type.title.fr}
                className={inputClass}
              />
            </label>

            <div>
              <span className={labelClass}>{tr('Orientation', 'اتجاه الصفحة')}</span>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-300 p-1" role="radiogroup" aria-label={tr('Orientation', 'اتجاه الصفحة')}>
                {[['landscape', tr('A4 paysage', 'A4 أفقي')], ['portrait', tr('A4 portrait', 'A4 عمودي')]].map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={orientation === value} onClick={() => setOrientation(value)}
                    className={`rounded-lg px-2 py-1.5 text-xs font-bold ${orientation === value ? 'bg-teal-700 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block">
              <span className={labelClass}>{tr('Trier par', 'الترتيب حسب')}</span>
              <div className="flex gap-1.5">
                <select value={sort.key} onChange={(e) => setSort({ ...sort, key: e.target.value })} className={inputClass}>
                  <option value="">{tr('Ordre par défaut', 'الترتيب الافتراضي')}</option>
                  {selectedColumns.map((col) => <option key={col.key} value={col.key}>{isAr ? col.ar : col.fr}</option>)}
                </select>
                <button
                  type="button"
                  disabled={!sort.key}
                  onClick={() => setSort({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}
                  title={sort.direction === 'asc' ? tr('Croissant', 'تصاعدي') : tr('Décroissant', 'تنازلي')}
                  aria-label={sort.direction === 'asc' ? tr('Croissant', 'تصاعدي') : tr('Décroissant', 'تنازلي')}
                  className="rounded-xl border border-slate-300 px-2 text-slate-600 disabled:opacity-40"
                >
                  {sort.direction === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                </button>
              </div>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
              <input type="checkbox" checked={withTotals} onChange={(e) => setWithTotals(e.target.checked)} />
              {tr('Afficher les totaux en bas de l’état', 'إظهار المجاميع أسفل الكشف')}
            </label>
          </div>

          <div className="border-t border-slate-100 p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-black text-slate-800">
              <Columns3 className="h-4 w-4 text-teal-700" />
              {tr('Colonnes', 'الأعمدة')} <span className="font-semibold text-slate-500">({selectedColumns.length})</span>
              <button
                type="button"
                onClick={() => updateColumns(defaultColumnKeys(typeId))}
                className="ms-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-600 hover:text-teal-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />{tr('Par défaut', 'الافتراضي')}
              </button>
            </div>

            <ol className="space-y-1">
              {selectedColumns.map((col, index) => (
                <li key={col.key} className="flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-xs font-bold text-teal-900">
                  <span className="w-5 text-center font-mono text-xs text-teal-700">{index + 1}</span>
                  <span className="flex-1 truncate">{isAr ? col.ar : col.fr}</span>
                  <button type="button" onClick={() => moveColumn(index, -1)} disabled={index === 0} className="rounded p-0.5 hover:bg-teal-100 disabled:opacity-30" aria-label={tr('Monter', 'إلى الأعلى')}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => moveColumn(index, 1)} disabled={index === selectedColumns.length - 1} className="rounded p-0.5 hover:bg-teal-100 disabled:opacity-30" aria-label={tr('Descendre', 'إلى الأسفل')}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => toggleColumn(col.key)} className="rounded p-0.5 text-rose-600 hover:bg-rose-50" aria-label={tr('Retirer', 'حذف')}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
              {!selectedColumns.length && (
                <li className="rounded-lg border border-dashed border-rose-300 px-2 py-2 text-center text-xs font-bold text-rose-600">
                  {tr('Choisissez au moins une colonne.', 'اختر عموداً واحداً على الأقل.')}
                </li>
              )}
            </ol>

            {catalog.some((col) => !selectedKeys.includes(col.key)) && (
              <>
                <div className="mb-1.5 mt-3 text-xs font-bold text-slate-600">{tr('Ajouter une colonne', 'إضافة عمود')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {catalog.filter((col) => !selectedKeys.includes(col.key)).map((col) => (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => toggleColumn(col.key)}
                      className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:border-teal-500 hover:text-teal-700"
                    >
                      + {isAr ? col.ar : col.fr}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
        </aside>
      </div>
    </div>
  );
}
