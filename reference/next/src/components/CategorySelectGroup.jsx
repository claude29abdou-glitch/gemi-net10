'use client';
import React from 'react';
import { groupCategoriesByFamily, getCategoryDisplayName } from '@/lib/metadata-fields';

/**
 * Renders categorized <optgroup> and <option> tags for equipment and consumable selects.
 * Groups categories by intuitive families (e.g. Workstations, Servers, Networks, Printers, etc.)
 */
export default function CategorySelectGroup({
  categories = [],
  language = 'ar',
  isConsumable = null,
  formatLabel = null,
  includeCode = false,
}) {
  const isAr = language === 'ar';
  const grouped = groupCategoriesByFamily(categories, language, isConsumable);

  if (!grouped || grouped.length === 0) {
    return categories.map((c) => {
      let label = '';
      if (formatLabel) {
        label = formatLabel(c);
      } else if (includeCode) {
        label = `${c.code} - ${getCategoryDisplayName(c, language)}`;
      } else {
        label = getCategoryDisplayName(c, language);
      }
      return (
        <option key={c.id || c.code} value={c.id || c.code}>
          {label}
        </option>
      );
    });
  }

  return (
    <>
      {grouped.map((group) => (
        <optgroup
          key={group.family_key}
          label={`${group.icon ? group.icon + '  ' : ''}${group.family_label}`}
          className="font-bold text-slate-900 bg-slate-100/90 dark:bg-slate-800 dark:text-slate-100 py-1"
        >
          {group.categories.map((c) => {
            let label = '';
            if (formatLabel) {
              label = formatLabel(c);
            } else if (includeCode) {
              const name = getCategoryDisplayName(c, language);
              label = c.code ? `${c.code} - ${name}` : name;
            } else {
              label = getCategoryDisplayName(c, language);
            }

            return (
              <option
                key={c.id || c.code}
                value={c.id || c.code}
                className="font-normal text-slate-800 bg-white dark:bg-slate-900 dark:text-slate-200 py-0.5"
              >
                {label}
              </option>
            );
          })}
        </optgroup>
      ))}
    </>
  );
}
