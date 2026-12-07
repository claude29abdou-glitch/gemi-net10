'use client'; // Error boundaries must be Client Components

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, LayoutDashboard } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

// After the server was rebuilt, an open page asks for script files that no longer exist
// (ChunkLoadError). Retrying cannot help: only a full reload fetches the new version.
const isStaleBuildError = (error) => {
  const text = `${error?.name || ''} ${error?.message || ''}`;
  return /ChunkLoadError|Loading (CSS )?chunk|Failed to fetch dynamically imported module/i.test(text);
};

const RELOAD_FLAG = 'gemi_stale_build_reload';

export default function AppError({ error, retry }) {
  const { language, direction } = useLanguage();
  const isAr = language === 'ar';
  const tr = (fr, ar) => (isAr ? ar : fr);
  const staleBuild = isStaleBuildError(error);

  useEffect(() => {
    console.error(error);
    if (!staleBuild) return;
    // Reload once automatically; if it happens again right after, let the user decide.
    try {
      const last = Number(window.sessionStorage.getItem(RELOAD_FLAG) || 0);
      if (Date.now() - last > 30000) {
        window.sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
        window.location.reload();
      }
    } catch {
      // Storage unavailable: the buttons below still work.
    }
  }, [error, staleBuild]);

  const reference = error && typeof error === 'object' && error.digest ? error.digest : '';

  return (
    <div dir={direction} className="mx-auto mt-10 max-w-xl rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-700">
        <AlertTriangle className="h-7 w-7" />
      </div>
      <h1 className="mt-4 text-xl font-black text-slate-900">
        {staleBuild
          ? tr('Une nouvelle version de LOGECI est installée', 'تم تثبيت نسخة جديدة من البرنامج')
          : tr('Cette page n’a pas pu s’afficher', 'تعذر عرض هذه الصفحة')}
      </h1>
      <p className="mt-2 text-sm font-semibold text-slate-600">
        {staleBuild
          ? tr('Rechargez la page pour utiliser la nouvelle version. Vos données enregistrées ne sont pas touchées.', 'أعد تحميل الصفحة لاستعمال النسخة الجديدة. بياناتك المحفوظة لم تتأثر.')
          : tr('Une erreur inattendue s’est produite. Vos données enregistrées ne sont pas touchées. Réessayez ; si le problème persiste, notez la référence ci-dessous et contactez l’administrateur.',
            'حدث خطأ غير متوقع. بياناتك المحفوظة لم تتأثر. أعد المحاولة، وإن تكرر المشكل سجّل المرجع أدناه واتصل بالمسؤول.')}
      </p>
      {reference && (
        <p className="mt-3 text-xs font-bold text-slate-500">
          {tr('Référence', 'المرجع')} : <span dir="ltr" className="font-mono">{reference}</span>
        </p>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => (staleBuild ? window.location.reload() : retry())}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-black text-white hover:bg-teal-800"
        >
          <RefreshCw className="h-4 w-4" />
          {staleBuild ? tr('Recharger la page', 'إعادة تحميل الصفحة') : tr('Réessayer', 'إعادة المحاولة')}
        </button>
        <Link href="/" className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
          <LayoutDashboard className="h-4 w-4" />
          {tr('Tableau de bord', 'لوحة القيادة')}
        </Link>
      </div>
    </div>
  );
}
