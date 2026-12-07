'use client';

import React, { useEffect, useState } from 'react';
import { Monitor, Server, Laptop, Database, Save, RefreshCw, Copy, Info, CheckCircle2, AlertTriangle } from 'lucide-react';
import { formatDateTime } from '@/lib/date-format';

const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100';

// How this PC uses GEMI on the intranet: alone, as the shared server (SQLite), as a client of
// the admin PC, or synchronised with SQL Server. Saved in connection.json, applied by the
// GEMI launcher at the next start.
export default function ConnectionSettingsPanel({ tr, notify }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const load = async () => {
    try {
      const res = await fetch('/api/settings/connection', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
      setForm(json.config);
    } catch (error) {
      setLoadError(error.message);
    }
  };

  useEffect(() => { load(); }, []);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings/connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      notify('success', tr(
        'Mode enregistré. Fermez GEMI puis relancez-le avec le raccourci GEMI pour l’appliquer.',
        'تم حفظ النمط. أغلق GEMI ثم أعد تشغيله من الاختصار لتطبيقه.'
      ));
      await load();
    } catch (error) {
      notify('error', error.message);
    } finally {
      setSaving(false);
    }
  };

  if (loadError) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">{loadError}</div>;
  if (!data || !form) return <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><RefreshCw className="h-4 w-4 animate-spin" />{tr('Chargement…', 'جاري التحميل…')}</div>;

  const modes = [
    {
      id: 'local', icon: Monitor,
      title: tr('Poste autonome', 'جهاز مستقل'),
      text: tr('GEMI n’est utilisé que sur ce PC.', 'يُستعمل GEMI على هذا الجهاز فقط.'),
    },
    {
      id: 'server', icon: Server,
      title: tr('PC administrateur — partager la base (SQLite)', 'جهاز المسؤول — مشاركة القاعدة (SQLite)'),
      text: tr('Ce PC garde la base de données. Les autres PC de l’intranet s’y connectent avec un navigateur.', 'يحتفظ هذا الجهاز بقاعدة البيانات، وتتصل به أجهزة الشبكة الداخلية عبر المتصفح.'),
    },
    {
      id: 'client', icon: Laptop,
      title: tr('Poste client — se connecter au PC administrateur', 'جهاز عميل — الاتصال بجهاز المسؤول'),
      text: tr('Ce PC ouvre directement le GEMI du PC administrateur (même base, temps réel).', 'يفتح هذا الجهاز GEMI الخاص بجهاز المسؤول مباشرة (نفس القاعدة وفي الوقت الحقيقي).'),
    },
    {
      id: 'sqlserver', icon: Database,
      title: tr('Synchronisé avec SQL Server', 'متزامن مع SQL Server'),
      text: tr('Ce PC administrateur partage GEMI sur le réseau et synchronise sa base avec SQL Server. Les postes utilisateurs ouvrent ce PC.', 'يشارك جهاز المسؤول التطبيق على الشبكة ويزامن قاعدته مع SQL Server. تتصل أجهزة المستخدمين بهذا الجهاز.'),
    },
  ];

  const port = form.port || 37653;
  const shareUrls = data.addresses.map((a) => `http://${a.address}:${port}`);
  const copy = (text) => { navigator.clipboard?.writeText(text).then(() => notify('success', tr('Adresse copiée', 'تم نسخ العنوان'))).catch(() => {}); };

  return (
    <form onSubmit={save} className="w-full space-y-6">
      <div className="border-b border-slate-200 pb-3">
        <h2 className="text-lg font-black text-slate-800">{tr('Connexion & réseau (intranet)', 'الاتصال والشبكة (الشبكة الداخلية)')}</h2>
        <p className="text-xs text-slate-500">
          {tr('Ce réglage concerne le PC qui exécute GEMI : ', 'يخص هذا الإعداد الجهاز الذي يشغّل GEMI : ')}
          <span className="font-mono font-bold text-slate-700" dir="ltr">{data.runtime.hostname}</span>
          {data.runtime.listening_on_network
            ? tr(' — actuellement partagé sur le réseau.', ' — مُشارك حالياً على الشبكة.')
            : tr(' — actuellement accessible depuis ce PC seulement.', ' — متاح حالياً من هذا الجهاز فقط.')}
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {modes.map((mode) => {
          const Icon = mode.icon;
          const active = form.mode === mode.id;
          return (
            <label key={mode.id} className={`flex cursor-pointer gap-3 rounded-2xl border-2 p-4 transition-colors ${active ? 'border-teal-600 bg-teal-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
              <input type="radio" name="mode" value={mode.id} checked={active} onChange={() => setForm({ ...form, mode: mode.id })} className="mt-1 h-4 w-4 accent-teal-700" />
              <span>
                <span className="flex items-center gap-2 text-sm font-black text-slate-800"><Icon className="h-4 w-4 text-teal-700" />{mode.title}</span>
                <span className="mt-1 block text-xs text-slate-600">{mode.text}</span>
              </span>
            </label>
          );
        })}
      </div>

      {(form.mode === 'server' || form.mode === 'sqlserver') && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <label className="block max-w-xs text-xs font-bold text-slate-700">
            {tr('Port réseau', 'منفذ الشبكة')}
            <input type="number" min="1024" max="65535" value={port} onChange={(e) => setForm({ ...form, port: e.target.value })} className={`${inputClass} mt-1 font-mono`} dir="ltr" />
          </label>
          <div className="text-xs text-slate-700">
            <p className="font-bold">{tr('Adresse à saisir sur les postes clients :', 'العنوان الذي يُدخل في الأجهزة العميلة :')}</p>
            {shareUrls.length === 0 && <p className="mt-1 text-amber-700">{tr('Aucune carte réseau détectée.', 'لم يُكتشف أي اتصال شبكة.')}</p>}
            {shareUrls.map((url) => (
              <div key={url} className="mt-2 flex items-center gap-2">
                <code dir="ltr" className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono font-bold text-slate-800">{url}</code>
                <button type="button" onClick={() => copy(url)} className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100" title={tr('Copier', 'نسخ')}><Copy className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
          <Hint>
            {tr(
              'Donnez à ce PC une adresse IP fixe sur l’intranet, laissez-le allumé avec GEMI lancé, et créez un compte utilisateur pour chaque personne du bureau de maintenance. Le pare-feu Windows est ouvert pour GEMI par l’installateur (réseaux privés et domaine uniquement).',
              'خصص لهذا الجهاز عنوان IP ثابتاً في الشبكة الداخلية، واتركه مشغلاً مع GEMI، وأنشئ حساباً لكل فرد من مكتب الصيانة. يفتح المثبّت جدار حماية Windows لـ GEMI (الشبكات الخاصة والنطاق فقط).'
            )}
          </Hint>
        </div>
      )}

      {form.mode === 'client' && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <label className="block text-xs font-bold text-slate-700">
              {tr('Adresse IP du PC administrateur', 'عنوان IP لجهاز المسؤول')}
              <input type="text" required value={form.server_address} onChange={(e) => setForm({ ...form, server_address: e.target.value })} placeholder="192.168.1.10" className={`${inputClass} mt-1 font-mono`} dir="ltr" />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              {tr('Port', 'المنفذ')}
              <input type="number" min="1024" max="65535" value={port} onChange={(e) => setForm({ ...form, port: e.target.value })} className={`${inputClass} mt-1 font-mono`} dir="ltr" />
            </label>
          </div>
          {form.server_address && (
            <a href={`http://${form.server_address}:${port}`} target="_blank" rel="noreferrer" className="inline-block text-xs font-bold text-teal-700 underline" dir="ltr">
              {tr('Tester : ', 'اختبار : ')}http://{form.server_address}:{port}
            </a>
          )}
          <Hint>
            {tr(
              'Au prochain lancement, le raccourci GEMI ouvrira le PC administrateur. Si celui-ci ne répond pas, aucune base locale ne sera créée ni ouverte.',
              'عند التشغيل القادم سيفتح الاختصار جهاز المسؤول. إذا لم يستجب، لن تُنشأ أو تُفتح أي قاعدة محلية.'
            )}
          </Hint>
        </div>
      )}

      {form.mode === 'sqlserver' && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-bold ${data.sqlserver.configured && data.sqlserver.enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
            {data.sqlserver.configured && data.sqlserver.enabled ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
            <span>
              {data.sqlserver.configured
                ? <>SQL Server : <span dir="ltr" className="font-mono">{data.sqlserver.server} / {data.sqlserver.database}</span>{!data.sqlserver.enabled && tr(' — synchronisation désactivée', ' — المزامنة معطلة')}</>
                : tr('Aucun serveur SQL Server n’est configuré.', 'لم يتم إعداد أي خادم SQL Server.')}
              {data.sqlserver.last_sync_at && (
                <span className="mt-1 block font-normal">{tr('Dernière synchro : ', 'آخر مزامنة : ')}{formatDateTime(data.sqlserver.last_sync_at)} — {data.sqlserver.last_message}</span>
              )}
            </span>
          </div>
          <a href="/settings?tab=sqlserver" className="inline-block text-xs font-bold text-teal-700 underline">
            {tr('Configurer l’adresse SQL Server (Paramètres › SQL Server & synchronisation)', 'إعداد عنوان SQL Server (الإعدادات › SQL Server والمزامنة)')}
          </a>
          <label className="block max-w-xs text-xs font-bold text-slate-700">
            {tr('Synchroniser toutes les (minutes)', 'المزامنة كل (دقائق)')}
            <input type="number" min="1" max="240" value={form.sync_interval_minutes} onChange={(e) => setForm({ ...form, sync_interval_minutes: e.target.value })} className={`${inputClass} mt-1 font-mono`} dir="ltr" />
          </label>
          <Hint>
            {tr(
              'La synchronisation SQL Server s’exécute sur ce PC administrateur. Les postes utilisateurs utilisent tous la même base via GEMI et voient les changements immédiatement.',
              'تتم مزامنة SQL Server على جهاز المسؤول. تستعمل أجهزة المستخدمين القاعدة نفسها عبر التطبيق وتظهر التغييرات فوراً.'
            )}
          </Hint>
        </div>
      )}

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-teal-800 disabled:opacity-50">
          {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {tr('Enregistrer', 'حفظ')}
        </button>
      </div>
    </form>
  );
}

function Hint({ children }) {
  return (
    <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-600">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
      <span>{children}</span>
    </p>
  );
}
