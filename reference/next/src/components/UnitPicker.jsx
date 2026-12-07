'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Search, X } from 'lucide-react';
import { createPortal } from 'react-dom';

function unitName(unit, language) {
  if (!unit) return '';
  if (language === 'ar') return unit.name_ar || unit.name || unit.name_fr || unit.code || '';
  return unit.name_fr || unit.name || unit.name_ar || unit.code || '';
}

function orderedHierarchy(units, language) {
  const byParent = new Map();
  const knownIds = new Set(units.map((unit) => unit.id));
  for (const unit of units) {
    const parentId = knownIds.has(unit.parent_id) ? unit.parent_id : null;
    if (!byParent.has(parentId)) byParent.set(parentId, []);
    byParent.get(parentId).push(unit);
  }
  for (const children of byParent.values()) {
    children.sort((a, b) => unitName(a, language).localeCompare(unitName(b, language), language));
  }

  const result = [];
  const visited = new Set();
  const visit = (unit, depth, ancestors) => {
    if (visited.has(unit.id)) return;
    visited.add(unit.id);
    const name = unitName(unit, language);
    result.push({ unit, depth, path: [...ancestors, name].filter(Boolean).join(' › ') });
    for (const child of byParent.get(unit.id) || []) visit(child, depth + 1, [...ancestors, name]);
  };
  for (const root of byParent.get(null) || []) visit(root, 0, []);
  for (const unit of units) if (!visited.has(unit.id)) visit(unit, 0, []);
  return result;
}

export default function UnitPicker({
  units = [],
  value = '',
  onChange,
  language = 'ar',
  placeholder = '— اختيار الوحدة أو المصلحة —',
  searchPlaceholder = 'ابحث بالاسم أو الرمز أو الوحدة الأم...',
  emptyLabel = 'بدون تحديد',
  allowEmpty = true,
  required = false,
  disabled = false,
  filterUnit,
  excludeIds = [],
  metaFormatter,
  className = '',
  buttonClassName = '',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [panelPosition, setPanelPosition] = useState(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const inputRef = useRef(null);
  const excluded = useMemo(() => new Set(excludeIds), [excludeIds]);

  const hierarchy = useMemo(() => orderedHierarchy(units.filter((unit) => unit.is_active !== 0), language), [units, language]);
  const selectable = useMemo(
    () => hierarchy.filter(({ unit }) => !excluded.has(unit.id) && (!filterUnit || filterUnit(unit))),
    [hierarchy, excluded, filterUnit],
  );
  const selected = units.find((unit) => unit.id === value);

  const updatePosition = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const openAbove = window.innerHeight - rect.bottom < 300 && rect.top > 300;
    setPanelPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 360) - 8)),
      width: Math.min(Math.max(rect.width, 360), window.innerWidth - 16),
      top: openAbove ? null : rect.bottom + 6,
      bottom: openAbove ? window.innerHeight - rect.top + 6 : null,
    });
  };

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const handlePointer = (event) => {
      if (!buttonRef.current?.contains(event.target) && !panelRef.current?.contains(event.target)) setOpen(false);
    };
    const handleLayout = () => updatePosition();
    document.addEventListener('mousedown', handlePointer);
    window.addEventListener('resize', handleLayout);
    window.addEventListener('scroll', handleLayout, true);
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('resize', handleLayout);
      window.removeEventListener('scroll', handleLayout, true);
    };
  }, [open]);

  const normalizedQuery = query.trim().toLocaleLowerCase(language);
  const visibleOptions = selectable.filter(({ unit, path }) => {
    if (!normalizedQuery) return true;
    const haystack = [unit.code, unitName(unit, language), unit.name, unit.name_ar, unit.name_fr, path]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase(language);
    return normalizedQuery.split(/\s+/).every((term) => haystack.includes(term));
  });

  const choose = (nextValue) => {
    onChange?.(nextValue);
    setQuery('');
    setOpen(false);
  };

  const panel = open && panelPosition && (
    <div
      ref={panelRef}
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="fixed z-[10000] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      style={{
        left: panelPosition.left,
        width: panelPosition.width,
        top: panelPosition.top ?? undefined,
        bottom: panelPosition.bottom ?? undefined,
      }}
    >
      <div className="border-b border-slate-100 bg-slate-50 p-2.5">
        <div className="relative">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pe-9 ps-9 text-xs font-semibold outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="max-h-72 overflow-y-auto p-1.5">
        {allowEmpty && (
          <button type="button" onClick={() => choose('')} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-xs ${!value ? 'bg-teal-50 text-teal-800' : 'text-slate-500 hover:bg-slate-50'}`}>
            <span className="flex-1">{emptyLabel}</span>
            {!value && <Check className="h-4 w-4" />}
          </button>
        )}
        {visibleOptions.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-slate-400">لا توجد وحدة مطابقة للبحث</p>
        ) : visibleOptions.map(({ unit, depth, path }) => (
          <button
            key={unit.id}
            type="button"
            onClick={() => choose(unit.id)}
            className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start transition ${value === unit.id ? 'bg-teal-50 text-teal-900' : 'hover:bg-slate-50 text-slate-700'}`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <Building2 className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1" style={{ paddingInlineStart: `${Math.min(depth, 5) * 9}px` }}>
              <span className="flex items-center gap-2">
                <span className="truncate text-xs font-black">{unitName(unit, language)}</span>
                {unit.code && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500" dir="ltr">{unit.code}</span>}
              </span>
              <span className="block truncate text-[9px] text-slate-400">{path}</span>
              {metaFormatter?.(unit) && <span className="block text-[9px] font-semibold text-teal-700">{metaFormatter(unit)}</span>}
            </span>
            {value === unit.id && <Check className="h-4 w-4 shrink-0 text-teal-700" />}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className={`relative ${className}`} dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <select
        required={required}
        value={value}
        onChange={() => {}}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute h-px w-px opacity-0"
      >
        <option value="" />
        {selectable.map(({ unit }) => <option key={unit.id} value={unit.id}>{unitName(unit, language)}</option>)}
      </select>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-start text-xs font-semibold text-slate-700 outline-none transition hover:border-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15 disabled:cursor-not-allowed disabled:bg-slate-100 ${buttonClassName}`}
      >
        <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-slate-400'}`}>
          {selected ? unitName(selected, language) : placeholder}
        </span>
        {selected?.code && <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500 sm:inline" dir="ltr">{selected.code}</span>}
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {typeof document !== 'undefined' && panel ? createPortal(panel, document.body) : null}
    </div>
  );
}
