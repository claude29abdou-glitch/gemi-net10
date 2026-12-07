// Every date shown in the application uses the "jj-mm-aaaa" form (e.g. 16-11-2026).
// Stored values stay ISO ("2026-11-16", "2026-11-16 08:30:00", "2026-11-16T08:30:00.000Z").

const pad = (value) => String(value).padStart(2, '0');

function toParts(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return {
      day: value.getDate(), month: value.getMonth() + 1, year: value.getFullYear(),
      hours: value.getHours(), minutes: value.getMinutes(), hasTime: true,
    };
  }
  const text = String(value).trim();
  // A timestamp carrying a time zone (ISO "Z" / "+01:00") is converted to local time,
  // so a late-evening UTC value lands on the right local day.
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/i.test(text)) return toParts(new Date(text));
  // Plain "YYYY-MM-DD" or "YYYY-MM-DD HH:MM[:SS]" (SQLite) is read as written.
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2}))?/);
  if (iso) {
    return {
      day: Number(iso[3]), month: Number(iso[2]), year: Number(iso[1]),
      hours: Number(iso[4] || 0), minutes: Number(iso[5] || 0), hasTime: iso[4] !== undefined,
    };
  }
  // Already "DD/MM/YYYY", "DD.MM.YYYY" or "DD-MM-YYYY".
  const dmy = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (dmy) return { day: Number(dmy[1]), month: Number(dmy[2]), year: Number(dmy[3]), hours: 0, minutes: 0, hasTime: false };
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : toParts(parsed);
}

// "16-11-2026". Unparseable values are returned unchanged; empty values give `fallback`.
export function formatDate(value, fallback = '') {
  if (value === null || value === undefined || value === '') return fallback;
  const parts = toParts(value);
  if (!parts) return String(value);
  return `${pad(parts.day)}-${pad(parts.month)}-${parts.year}`;
}

// "16-11-2026 08:30" (the time is omitted when the value has none).
export function formatDateTime(value, fallback = '') {
  if (value === null || value === undefined || value === '') return fallback;
  const parts = toParts(value);
  if (!parts) return String(value);
  const date = `${pad(parts.day)}-${pad(parts.month)}-${parts.year}`;
  return parts.hasTime ? `${date} ${pad(parts.hours)}:${pad(parts.minutes)}` : date;
}
