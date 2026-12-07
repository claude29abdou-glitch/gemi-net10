'use client';

import { useLanguage } from '@/components/LanguageProvider';
import {
  technicalStateLabel, logisticStateLabel, technicalStateTone, logisticStateTone,
} from '@/lib/equipment-states';

// Same colour for the same meaning everywhere: green = OK, blue = in progress,
// orange = action required, red = blocking, grey = closed.
const TONE_CLASSES = {
  good: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  info: 'bg-blue-50 text-blue-800 border-blue-300',
  warn: 'bg-amber-50 text-amber-900 border-amber-300',
  danger: 'bg-rose-50 text-rose-800 border-rose-300',
  neutral: 'bg-slate-100 text-slate-700 border-slate-300',
};

export default function StateBadge({ state, kind = 'technical', className = '' }) {
  const { language } = useLanguage();
  if (!state) return <span className="text-xs font-bold text-slate-500">—</span>;
  const label = kind === 'logistic' ? logisticStateLabel(state, language) : technicalStateLabel(state, language);
  const tone = kind === 'logistic' ? logisticStateTone(state) : technicalStateTone(state);
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${TONE_CLASSES[tone] || TONE_CLASSES.neutral} ${className}`}>
      {label}
    </span>
  );
}

// <option> list for a state <select>, labels from the single source.
export function StateOptions({ states, kind = 'technical' }) {
  const { language } = useLanguage();
  const label = kind === 'logistic' ? logisticStateLabel : technicalStateLabel;
  return states.map((state) => <option key={state} value={state}>{label(state, language)}</option>);
}
