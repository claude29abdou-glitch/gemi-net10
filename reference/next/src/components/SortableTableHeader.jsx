'use client';

import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export default function SortableTableHeader({
  column,
  label,
  sortBy,
  sortDirection,
  onSort,
  className = '',
  align = 'start',
}) {
  const active = sortBy === column;
  const ariaSort = active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none';
  const Icon = !active ? ArrowUpDown : sortDirection === 'asc' ? ArrowUp : ArrowDown;

  return (
    <th className={className} aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex w-full items-center gap-1.5 rounded-md py-0.5 font-inherit hover:text-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${align === 'center' ? 'justify-center' : 'justify-start'}`}
        title={`ترتيب حسب ${label}`}
      >
        <span>{label}</span>
        <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
      </button>
    </th>
  );
}
