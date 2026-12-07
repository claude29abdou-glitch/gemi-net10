'use client';

import React from 'react';
import { useLanguage } from '@/components/LanguageProvider';

export default function AppFooter() {
  const { t } = useLanguage();
  return (
    <footer className="bg-white/80 backdrop-blur border-t border-teal-900/10 py-4 text-center text-xs text-slate-500 no-print">
      <div className="w-full px-4 sm:px-6 xl:px-8 flex flex-wrap items-center justify-center sm:justify-between gap-2">
        <span>{t('footer')}</span>
        <span className="font-semibold text-teal-800">{t('compliant')}</span>
      </div>
    </footer>
  );
}
