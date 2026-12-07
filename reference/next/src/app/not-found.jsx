'use client';

import Link from 'next/link';
import { SearchX, LayoutDashboard } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

export default function NotFound() {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const tr = (fr, ar) => (isAr ? ar : fr);

  return (
    <div dir={direction} className="mx-auto mt-10 max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
        <SearchX className="h-7 w-7" />
      </div>
      <h1 className="mt-4 text-xl font-black text-slate-900">{tr('Page introuvable', 'الصفحة غير موجودة')}</h1>
      <p className="mt-2 text-sm font-semibold text-slate-600">
        {tr('Le lien est peut-être erroné ou la page a été déplacée.', 'قد يكون الرابط خاطئاً أو أن الصفحة نُقلت.')}
      </p>
      <Link href="/" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-black text-white hover:bg-teal-800">
        <LayoutDashboard className="h-4 w-4" />
        {tr('Retour au tableau de bord', 'العودة إلى لوحة القيادة')}
      </Link>
    </div>
  );
}
