'use client';

import React, { useEffect, useState } from 'react';
import {
  Database, ArrowRight, ArrowLeft, ArrowLeftRight, PlugZap, Save, RefreshCw, CheckCircle, AlertCircle, History,
  Download, FileCode, Server, Terminal, FileText, FolderArchive, HardDrive, Check, HelpCircle, ChevronDown, ChevronUp,
} from 'lucide-react';
import { formatDateTime } from '@/lib/date-format';
import { useConfirm } from '@/components/ConfirmProvider';

const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100';

const emptyConfig = {
  enabled: false, server: '', port: 1433, instance_name: '', database_name: '', schema_name: 'dbo',
  username: '', password: '', encrypt: true, trust_server_certificate: true, direction: 'push',
};

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export default function SqlServerSyncPanel({ tr }) {
  const askConfirm = useConfirm();
  const [config, setConfig] = useState(emptyConfig);
  const [hasPassword, setHasPassword] = useState(false);
  const [status, setStatus] = useState(null);
  const [runs, setRuns] = useState([]);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [showGuide, setShowGuide] = useState(false);

  const directions = [
    { id: 'push', icon: ArrowRight, title: 'SQLite → SQL Server', text: tr('SQL Server devient une copie exacte de cette base (miroir).', 'يصبح SQL Server نسخة مطابقة لهذه القاعدة.') },
    { id: 'pull', icon: ArrowLeft, title: 'SQL Server → SQLite', text: tr('Cette base est remplacée par le contenu de SQL Server.', 'تُستبدل هذه القاعدة بمحتوى SQL Server.') },
    { id: 'both', icon: ArrowLeftRight, title: tr('Dans les deux sens', 'في الاتجاهين'), text: tr('Les modifications des deux côtés sont fusionnées ; en cas de conflit, la plus récente gagne.', 'تُدمج تعديلات الطرفين؛ وعند التعارض يُعتمد التعديل الأحدث.') },
  ];

  const load = async () => {
    const res = await fetch('/api/sync');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setMessage({ type: 'error', text: data.error }); return; }
    const { has_password: savedPassword, last_sync_at: lastAt, last_status: lastStatus, last_message: lastMessage, ...rest } = data.config;
    setConfig({ ...emptyConfig, ...rest, password: '' });
    setHasPassword(savedPassword);
    setStatus(lastAt ? { at: lastAt, status: lastStatus, message: lastMessage } : null);
    setRuns(data.runs || []);
  };

  useEffect(() => { load(); }, []);

  const call = async (action, payload = {}) => {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || tr('Erreur inconnue', 'خطأ غير معروف'));
    return data;
  };

  const run = (name, fn) => async (event) => {
    event?.preventDefault();
    setBusy(name);
    setMessage(null);
    try { await fn(); } catch (err) { setMessage({ type: 'error', text: err.message }); } finally { setBusy(''); }
  };

  const save = run('save', async () => {
    await call('save_config', { config });
    setMessage({ type: 'success', text: tr('Paramètres SQL Server enregistrés.', 'تم حفظ إعدادات SQL Server.') });
    await load();
  });

  const test = run('test', async () => {
    const { info } = await call('test_connection', { config });
    setMessage({ type: 'success', text: `${tr('Connexion réussie', 'تم الاتصال بنجاح')} — ${info.database} · ${info.version}` });
  });

  const sync = run('sync', async () => {
    const chosen = directions.find((d) => d.id === config.direction);
    const warning = config.direction === 'push'
      ? tr('Les données de SQL Server seront remplacées par celles de cette base.', 'ستُستبدل بيانات SQL Server ببيانات هذه القاعدة.')
      : tr('Cette base locale va être modifiée. Une sauvegarde est créée automatiquement avant.', 'ستُعدّل هذه القاعدة المحلية، وتُنشأ نسخة احتياطية تلقائياً قبل ذلك.');
    const ok = await askConfirm({
      tone: 'danger',
      title: tr('Lancer la synchronisation ?', 'بدء المزامنة؟'),
      message: `${chosen.title}\n${warning}`,
      confirmLabel: tr('Synchroniser', 'مزامنة'),
    });
    if (!ok) return;
    const data = await call('run_sync');
    setMessage({ type: 'success', text: `${tr('Synchronisation terminée', 'اكتملت المزامنة')} : ${data.message}` });
    await load();
  });

  const set = (patch) => setConfig((current) => ({ ...current, ...patch }));
  const formChanged = Boolean(config.password) || !hasPassword;

  return (
    <div className="w-full space-y-6">
      {/* Header */}
      <div className="border-b border-slate-200 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-black text-slate-800">
          <Database className="h-5 w-5 text-emerald-600" />
          {tr('Base Microsoft SQL Server et synchronisation', 'قاعدة بيانات Microsoft SQL Server والمزامنة')}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {tr(
            'GEMI fonctionne en toute autonomie sur sa base locale SQLite (même hors ligne). Vous pouvez générer la base SQL Server, la déployer sur votre serveur centralisé et synchroniser les données à la demande.',
            'يعمل LOGECI باستقلالية تامة على قاعدته المحلية SQLite (حتى دون اتصال بالشبكة). يمكنك إنشاء قاعدة بيانات SQL Server، ونشرها على خادمك المركزي ومزامنة البيانات عند الحاجة.'
          )}
        </p>
      </div>

      {message && (
        <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm font-bold ${message.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {message.type === 'success' ? <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* 1. SECTION DÉPLOIEMENT & TÉLÉCHARGEMENT */}
      <section className="rounded-2xl border-2 border-emerald-600/30 bg-gradient-to-br from-emerald-50/50 via-white to-slate-50 p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-700 text-xs font-black text-white">1</span>
              <h3 className="text-base font-black text-slate-800">
                {tr('Générer & Télécharger la base SQL Server pour le serveur', 'توليد وتحميل قاعدة بيانات SQL Server لنشرها على الخادم')}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {tr(
                'Téléchargez les scripts T-SQL natifs prêts à l’emploi pour créer la base, toutes les tables, les déclencheurs de synchronisation et y injecter vos données.',
                'قم بتحميل ملفات T-SQL الجاهزة لإنشاء القاعدة، جميع الجداول، مشغلات المزامنة وإدراج بياناتك فيها مباشرة.'
              )}
            </p>
          </div>
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
            Microsoft SQL Server 2016-2022+ / Azure SQL
          </span>
        </div>

        {/* Action cards */}
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Card 1: Pack ZIP complet */}
          <div className="flex flex-col justify-between rounded-xl border-2 border-emerald-300 bg-white p-4 shadow-sm transition-all hover:border-emerald-600 hover:shadow-md">
            <div>
              <div className="flex items-center justify-between">
                <FolderArchive className="h-6 w-6 text-emerald-600" />
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-800">
                  {tr('Recommandé', 'موصى به')}
                </span>
              </div>
              <h4 className="mt-3 text-sm font-black text-slate-800">
                {tr('Pack Complet de Déploiement (.zip)', 'حزمة النشر الكاملة (.zip)')}
              </h4>
              <p className="mt-1 text-xs text-slate-500">
                {tr(
                  'Contient les scripts SQL complets, le script PowerShell automatisé (deploy_to_sqlserver.ps1), le lanceur deploy.bat et le guide d’instructions.',
                  'يحتوي على سكربتات SQL الكاملة، سكربت PowerShell تلقائي، ملف bat ودليل التثبيت الشامل.'
                )}
              </p>
            </div>
            <a
              href="/api/sqlserver/download?type=bundle"
              download="GEMI_SQLServer_Deployment_Pack.zip"
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white shadow hover:bg-emerald-800"
            >
              <Download className="h-4 w-4" />
              <span>{tr('Télécharger le Pack ZIP', 'تحميل الحزمة الكاملة ZIP')}</span>
            </a>
          </div>

          {/* Card 2: Script SQL Complet avec Données */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-all hover:border-blue-500 hover:shadow-md">
            <div>
              <div className="flex items-center justify-between">
                <FileCode className="h-6 w-6 text-blue-600" />
                <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                  {tr('Données Actuelles', 'مع البيانات الحالية')}
                </span>
              </div>
              <h4 className="mt-3 text-sm font-black text-slate-800">
                {tr('Script SQL Complet avec Données (.sql)', 'سكربت SQL كامل مع البيانات الحالية (.sql)')}
              </h4>
              <p className="mt-1 text-xs text-slate-500">
                {tr(
                  'Installe la base [GEMI] et importe instantanément l’intégralité de votre inventaire, documents C11/C12/C13 et stocks actuels.',
                  'يثبت قاعدة البيانات [GEMI] وينقل فوراً كامل عتادك، مخزونك، وثائقك وحركاتك الحالية.'
                )}
              </p>
            </div>
            <a
              href="/api/sqlserver/download?type=full"
              download="GEMI_SQLServer_Full_Snapshot.sql"
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow hover:bg-blue-700"
            >
              <Download className="h-4 w-4" />
              <span>{tr('Télécharger le script .sql', 'تحميل ملف .sql مع البيانات')}</span>
            </a>
          </div>

          {/* Card 3: Schéma Vierge */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-all hover:border-slate-400 hover:shadow-md">
            <div>
              <div className="flex items-center justify-between">
                <FileText className="h-6 w-6 text-slate-600" />
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                  {tr('Schéma Vierge', 'مخطط فارغ')}
                </span>
              </div>
              <h4 className="mt-3 text-sm font-black text-slate-800">
                {tr('Schéma Vierge + Données Initiales (.sql)', 'مخطط فارغ مع البيانات الأولية (.sql)')}
              </h4>
              <p className="mt-1 text-xs text-slate-500">
                {tr(
                  'Structure complète neuve sans données de travail, avec uniquement les grades, catégories standards et l’administrateur par défaut.',
                  'هيكل جديد ونظيف دون بيانات تشغيلية، يحتوي فقط على الرتب العسكرية، الأصناف وحساب المسؤول الافتراضي.'
                )}
              </p>
            </div>
            <a
              href="/api/sqlserver/download?type=clean"
              download="GEMI_SQLServer_Clean_Schema.sql"
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-4 w-4" />
              <span>{tr('Télécharger Schéma Vierge', 'تحميل المخطط الفارغ')}</span>
            </a>
          </div>
        </div>

        {/* Step-by-Step Instructions Toggle */}
        <div className="mt-4 border-t border-emerald-100 pt-3">
          <button
            type="button"
            onClick={() => setShowGuide(!showGuide)}
            className="flex items-center gap-2 text-xs font-black text-emerald-800 hover:text-emerald-950"
          >
            <HelpCircle className="h-4 w-4 text-emerald-600" />
            <span>{tr('Comment déployer ce script sur votre serveur SQL Server ? (Guide pas à pas)', 'كيف تنشر هذا الملف على خادم SQL Server؟ (دليل خطوة بخطوة)')}</span>
            {showGuide ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showGuide && (
            <div className="mt-3 space-y-3 rounded-xl bg-white p-4 text-xs text-slate-700 shadow-inner">
              <div className="border-l-4 border-emerald-600 ps-3">
                <b className="text-slate-900">{tr('Méthode A : Avec SQL Server Management Studio (SSMS)', 'الطريقة أ: باستخدام برنامج SSMS')}</b>
                <p className="mt-0.5 text-slate-600">
                  {tr(
                    '1. Ouvrez SSMS sur le serveur et connectez-vous. 2. Ouvrez le fichier .sql téléchargé (Fichier -> Ouvrir). 3. Cliquez sur "Exécuter" (F5). La base [GEMI], toutes les tables, triggers et données sont créées en quelques secondes.',
                    '1. افتح برنامج SSMS على الخادم وسجل الدخول. 2. افتح ملف .sql المحمّل. 3. انقر على "تنفيذ" (F5). سيتم إنشاء قاعدة البيانات [GEMI] وجميع الجداول والبيانات في ثوانٍ.'
                  )}
                </p>
              </div>
              <div className="border-l-4 border-blue-600 ps-3">
                <b className="text-slate-900">{tr('Méthode B : Déploiement automatique en 1 clic (Script Windows)', 'الطريقة ب: النشر التلقائي بنقرة واحدة')}</b>
                <p className="mt-0.5 text-slate-600">
                  {tr(
                    'Extrayez le Pack ZIP sur le serveur et double-cliquez sur "deploy.bat" (ou exécutez .\\deploy_to_sqlserver.ps1 sous PowerShell). Le script se charge de tout de façon interactive.',
                    'قم بفك ضغط ملف ZIP على الخادم وانقر مرتين على "deploy.bat" (أو شغّل deploy_to_sqlserver.ps1 عبر PowerShell).'
                  )}
                </p>
              </div>
              <div className="border-l-4 border-slate-600 ps-3">
                <b className="text-slate-900">{tr('Méthode C : En ligne de commande (sqlcmd)', 'الطريقة ج: عبر سطر الأوامر (sqlcmd)')}</b>
                <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                  sqlcmd -S localhost -i GEMI_SQLServer_Full_Snapshot.sql -b
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 2. SECTION CONNEXION DE L'APPLICATION AU SERVEUR */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-xs font-black text-white">2</span>
          <div>
            <h3 className="text-base font-black text-slate-800">
              {tr('Connecter l’application au serveur SQL Server', 'ربط التطبيق بخادم SQL Server')}
            </h3>
            <p className="text-xs text-slate-500">
              {tr(
                'Renseignez l’adresse de votre serveur SQL Server pour synchroniser les données entre GEMI et le serveur central.',
                'أدخل بيانات خادم SQL Server لمزامنة البيانات بين التطبيق المحلي والخادم المركزي.'
              )}
            </p>
          </div>
        </div>

        <form onSubmit={save} className="space-y-6" autoComplete="off">
          <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <input type="checkbox" checked={config.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="h-4 w-4 accent-emerald-600" />
            <span className="text-sm font-bold text-slate-800">{tr('Activer la synchronisation avec SQL Server', 'تفعيل المزامنة مع SQL Server')}</span>
          </label>

          <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Field label={tr('Serveur', 'الخادم')} hint={tr('Nom ou adresse IP, ex. SRV-SQL01 ou 192.168.1.50', 'الاسم أو عنوان IP')}>
              <input required dir="ltr" value={config.server} onChange={(e) => set({ server: e.target.value })} className={inputClass} placeholder="SRV-SQL01" />
            </Field>
            <Field label={tr('Instance nommée (facultatif)', 'المثيل المسمّى (اختياري)')} hint={tr('ex. SQLEXPRESS — remplace le port', 'مثال SQLEXPRESS — يحل محل المنفذ')}>
              <input dir="ltr" value={config.instance_name} onChange={(e) => set({ instance_name: e.target.value })} className={inputClass} placeholder="SQLEXPRESS" />
            </Field>
            <Field label={tr('Port', 'المنفذ')}>
              <input type="number" dir="ltr" min="1" max="65535" disabled={Boolean(config.instance_name)} value={config.port} onChange={(e) => set({ port: e.target.value })} className={`${inputClass} disabled:bg-slate-100`} />
            </Field>
            <Field label={tr('Base de données', 'قاعدة البيانات')}>
              <input required dir="ltr" value={config.database_name} onChange={(e) => set({ database_name: e.target.value })} className={inputClass} placeholder="GEMI" />
            </Field>
            <Field label={tr('Schéma', 'المخطط')} hint={tr('dbo par défaut', 'افتراضياً dbo')}>
              <input dir="ltr" value={config.schema_name} onChange={(e) => set({ schema_name: e.target.value })} className={inputClass} placeholder="dbo" />
            </Field>
            <div />
            <Field label={tr('Identifiant SQL Server', 'اسم مستخدم SQL Server')}>
              <input required dir="ltr" autoComplete="off" value={config.username} onChange={(e) => set({ username: e.target.value })} className={inputClass} placeholder="sa" />
            </Field>
            <Field
              label={tr('Mot de passe SQL Server', 'كلمة مرور SQL Server')}
              hint={hasPassword ? tr('Enregistré (chiffré). Laissez vide pour le conserver.', 'محفوظة (مشفرة). اتركها فارغة للإبقاء عليها.') : tr('Stocké chiffré sur ce poste', 'تُخزن مشفرة على هذا الجهاز')}
            >
              <input type="password" dir="ltr" autoComplete="new-password" value={config.password} onChange={(e) => set({ password: e.target.value })} className={inputClass} placeholder={hasPassword ? '••••••••' : ''} />
            </Field>
            <div className="flex flex-col justify-center gap-2 text-xs font-bold text-slate-700">
              <label className="flex items-center gap-2"><input type="checkbox" checked={config.encrypt} onChange={(e) => set({ encrypt: e.target.checked })} className="accent-emerald-600" />{tr('Chiffrer la connexion (TLS)', 'تشفير الاتصال (TLS)')}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={config.trust_server_certificate} onChange={(e) => set({ trust_server_certificate: e.target.checked })} className="accent-emerald-600" />{tr('Accepter le certificat du serveur', 'قبول شهادة الخادم')}</label>
            </div>
          </section>

          <section>
            <h3 className="mb-3 text-sm font-black text-slate-800">{tr('Direction de la synchronisation', 'اتجاه المزامنة')}</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3" role="radiogroup">
              {directions.map((d) => {
                const Icon = d.icon;
                const active = config.direction === d.id;
                return (
                  <button
                    type="button"
                    key={d.id}
                    role="radio"
                    aria-checked={active}
                    onClick={() => set({ direction: d.id })}
                    className={`rounded-xl border-2 p-4 text-start transition-all ${active ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'}`}
                  >
                    <span className="flex items-center gap-2 text-sm font-black text-slate-800" dir="ltr"><Icon className={`h-4 w-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />{d.title}</span>
                    <span className="mt-1 block text-xs text-slate-600">{d.text}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-emerald-800 disabled:opacity-50">
              {busy === 'save' ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{tr('Enregistrer les paramètres', 'حفظ الإعدادات')}
            </button>
            <button type="button" onClick={test} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {busy === 'test' ? <RefreshCw className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}{tr('Tester la connexion', 'اختبار الاتصال')}
            </button>
          </div>
        </form>
      </section>

      {/* 3. SECTION SYNCHRONISER MAINTENANT */}
      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-700 text-xs font-black text-white">3</span>
              <h3 className="text-base font-black text-slate-800">{tr('Synchronisation des données', 'مزامنة البيانات')}</h3>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {status
                ? <>{tr('Dernière synchronisation', 'آخر مزامنة')} : <span dir="ltr">{formatDateTime(status.at)}</span> — <b className={status.status === 'success' ? 'text-emerald-700' : 'text-rose-700'}>{status.message}</b></>
                : tr('Aucune synchronisation effectuée pour le moment.', 'لم تتم أي مزامنة بعد.')}
            </p>
            {formChanged && config.enabled && !hasPassword && (
              <p className="mt-1 text-xs font-bold text-amber-700">{tr('Enregistrez d’abord les paramètres pour activer la synchronisation.', 'احفظ الإعدادات أولاً لتفعيل المزامنة.')}</p>
            )}
          </div>
          <button
            type="button"
            onClick={sync}
            disabled={Boolean(busy) || !hasPassword || !config.enabled}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f2744] px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-[#13345c] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className={`h-4 w-4 ${busy === 'sync' ? 'animate-spin' : ''}`} />
            {busy === 'sync' ? tr('Synchronisation…', 'جاري المزامنة…') : tr('Synchroniser maintenant', 'زامن الآن')}
          </button>
        </div>

        {runs.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-black text-slate-600"><History className="h-3.5 w-3.5" />{tr('Historique des synchronisations', 'سجل المزامنة')}</h4>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-start text-slate-500">
                  <th className="py-1 text-start">{tr('Date', 'التاريخ')}</th>
                  <th className="py-1 text-start">{tr('Direction', 'الاتجاه')}</th>
                  <th className="py-1 text-start">{tr('Résultat', 'النتيجة')}</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-t border-slate-200">
                    <td className="py-1.5" dir="ltr">{formatDateTime(r.started_at)}</td>
                    <td className="py-1.5" dir="ltr">{directions.find((d) => d.id === r.direction)?.title || r.direction}</td>
                    <td className={`py-1.5 font-bold ${r.status === 'success' ? 'text-emerald-700' : r.status === 'error' ? 'text-rose-700' : 'text-slate-600'}`}>
                      {r.status === 'success' && r.summary
                        ? `${r.summary.pushed} ↑ · ${r.summary.pulled} ↓ · ${r.summary.conflicts.length} ${tr('conflit(s)', 'تعارض')}${r.summary.deferred?.length ? ` · ${r.summary.deferred.length} ${tr('reporté(s)', 'مؤجل')}` : ''}`
                        : (r.error || r.status)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
