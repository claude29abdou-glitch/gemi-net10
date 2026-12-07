'use client';

import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

export default function ServerAvailability() {
  const { language } = useLanguage();
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let failures = 0;
    let active = true;

    const check = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        // An HTTP response, including an error response, means GEMI is still reachable.
        await fetch('/api/organization-profile', { cache: 'no-store', signal: controller.signal });
        failures = 0;
        if (active) setOffline(false);
      } catch {
        failures += 1;
        if (active && failures >= 2) setOffline(true);
      } finally {
        clearTimeout(timeout);
      }
    };

    check();
    const interval = setInterval(check, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  if (!offline) return null;
  const ar = language === 'ar';
  const remote = !['localhost', '127.0.0.1', '::1'].includes(window.location.hostname.toLowerCase());

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-5" role="alertdialog" aria-modal="true" aria-labelledby="gemi-offline-title">
      <div className="w-full max-w-lg rounded-2xl bg-white p-8 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-rose-700">
          <WifiOff className="h-7 w-7" aria-hidden="true" />
        </div>
        <h2 id="gemi-offline-title" className="mt-4 text-xl font-black text-slate-900">
          {ar ? 'تطبيق GEMI غير متاح حاليًا' : 'GEMI est actuellement indisponible'}
        </h2>
        <p className="mt-3 text-sm font-semibold leading-7 text-slate-700">
          {remote
            ? (ar
              ? 'جهاز الأدمن لا يستجيب. شغّل جهاز الأدمن وافتح تطبيق GEMI عليه، ثم تحقق من اتصال الشبكة.'
              : 'Le PC administrateur ne répond pas. Allumez-le et démarrez GEMI dessus, puis vérifiez la connexion réseau.')
            : (ar
              ? 'التطبيق لا يستجيب على هذا الجهاز. شغّل GEMI من جديد.'
              : 'L’application ne répond plus sur ce PC. Relancez GEMI.')}
        </p>
        <p className="mt-4 text-xs font-medium text-slate-500">
          {ar ? 'سيُعاد التحقق من الاتصال تلقائيًا.' : 'La connexion sera vérifiée automatiquement.'}
        </p>
      </div>
    </div>
  );
}
