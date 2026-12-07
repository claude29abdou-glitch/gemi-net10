'use client';

import React, { useEffect, useMemo, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Plus, Search, X, RefreshCw, CheckCircle2, AlertCircle,
  UserPlus, ShieldCheck, Activity, Database, KeyRound, Trash2, Edit,
  Save, Download, Upload, Users, AlertTriangle, Network
} from 'lucide-react';
import ConnectionSettingsPanel from '@/components/ConnectionSettingsPanel';

const RESET_PHRASE = 'REINITIALISER';
import { useLanguage } from '@/components/LanguageProvider';
import { usePermissions } from '@/lib/use-permissions';
import { formatDate, formatDateTime } from '@/lib/date-format';

const emptyUser = { id: null, username: '', display_name: '', role: 'STOREKEEPER', password: '', must_change_password: true, is_active: true };

function Modal({ title, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className={`bg-white rounded-2xl shadow-2xl ${wide ? 'w-[86vw] max-w-[1300px]' : 'w-[70vw] max-w-[900px]'} max-h-[92vh] overflow-y-auto`}>
        <div className="sticky top-0 bg-white z-10 px-6 py-4 border-b flex items-center justify-between">
          <h2 className="font-black text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Fermer"><X className="h-5 w-5" /></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, children, className = '' }) {
  return <label className={`block ${className}`}><span className="block text-xs font-bold text-slate-600 mb-1.5">{label}</span>{children}</label>;
}

const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100';

export default function AdministrationPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500 font-bold">جاري تحميل صفحة الإدارة والرقابة...</div>}>
      <AdministrationContent />
    </Suspense>
  );
}

function AdministrationContent() {
  const { role, isAdmin } = usePermissions();
  const { language } = useLanguage();
  const tr = (fr, ar) => language === 'ar' ? ar : fr;
  const router = useRouter();
  const searchParams = useSearchParams();
  const forcePasswordChange = searchParams.get('changePassword') === '1';

  // Active Tab: Default to 'users' (Sécurité et utilisateurs)
  const [activeTab, setActiveTab] = useState(
    forcePasswordChange ? 'users' : (searchParams.get('tab') || 'users')
  );

  const [settingsData, setSettingsData] = useState({ users: [], stats: null, organization: null });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState(null);

  // Modals
  const [modal, setModal] = useState(null);
  const [userForm, setUserForm] = useState(emptyUser);

  // Audit Logs State
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Password Change State (Personal / Forced)
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const notify = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const settingsRes = await fetch('/api/settings');

      if (settingsRes.status === 401) {
        router.push('/login');
        return;
      }

      const settingsPayload = await settingsRes.json();

      if (settingsRes.ok) {
        setSettingsData({
          users: settingsPayload.users || [],
          stats: settingsPayload.stats || null,
          organization: settingsPayload.organization || null,
        });
      }
    } catch (error) {
      notify('error', error.message || tr('Chargement impossible', 'تعذر تحميل البيانات'));
    } finally {
      setLoading(false);
    }
  };

  const loadAuditLogs = async (query = '') => {
    try {
      setLoadingAudit(true);
      const res = await fetch(`/api/audit-logs?search=${encodeURIComponent(query)}`);
      const payload = await res.json();
      if (payload?.logs) setAuditLogs(payload.logs);
    } catch {
      notify('error', tr('Échec du chargement du journal d’audit', 'تعذر تحميل سجل الرقابة والتتبع'));
    } finally {
      setLoadingAudit(false);
    }
  };

  // Does the logged-in account already have a password? (no: first login of "admin")
  const [hasPassword, setHasPassword] = useState(true);
  const loadAccount = () => fetch('/api/auth/me', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { if (data?.user) setHasPassword(data.user.hasPassword !== false); })
    .catch(() => {});

  useEffect(() => { 
    loadData(); 
    loadAccount();
  }, []);

  useEffect(() => {
    if (activeTab === 'audit') {
      loadAuditLogs(auditSearch);
    }
  }, [activeTab]);

  // User Actions (via /api/settings)
  const handleSaveUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_user', ...userForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      notify('success', data.message || tr('Utilisateur enregistré', 'تم حفظ بيانات المستخدم بنجاح'));
      setModal(null);
      loadData();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUser = async (id) => {
    if (!confirm(tr('Voulez-vous supprimer cet utilisateur ?', 'هل أنت متأكد من حذف هذا الحساب؟'))) return;
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_user', id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      notify('success', data.message);
      loadData();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      notify('error', tr('Les mots de passe ne correspondent pas', 'كلمات المرور غير متطابقة'));
      return;
    }
    if (passwordForm.newPassword.trim().length < 8) {
      notify('error', tr('Le mot de passe doit comporter au moins 8 caractères', 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل'));
      return;
    }

    setSaving(true);
    try {
      // Dedicated endpoint: it accepts sessions that still must change their password
      // (/api/settings refuses them and has no change_password action).
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
          confirmPassword: passwordForm.confirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || tr('Échec du changement de mot de passe', 'تعذر تغيير كلمة المرور'));
      notify('success', tr('Mot de passe mis à jour avec succès', 'تم تحديث كلمة المرور بنجاح'));
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setHasPassword(true);
      if (forcePasswordChange) {
        // The menu and permissions are read again with the unlocked session.
        router.push('/');
        router.refresh();
        return;
      }
      loadData();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  // Database Backup Action
  const handleCreateBackup = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_backup' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      notify('success', data.message || tr('Sauvegarde créée avec succès', 'تم إنشاء النسخة الاحتياطية بنجاح'));
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  // Factory reset (admin password + typed phrase + backup created server-side first)
  const emptyReset = { password: '', confirmation: '', acknowledged: false };
  const [resetForm, setResetForm] = useState(emptyReset);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const canSubmitReset = resetForm.acknowledged && resetForm.password && resetForm.confirmation.trim() === RESET_PHRASE;

  const handleResetDatabase = async (event) => {
    event.preventDefault();
    if (!canSubmitReset || resetting) return;
    setResetting(true);
    setResetError('');
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_database', password: resetForm.password, confirmation: resetForm.confirmation }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || tr('Échec de la réinitialisation', 'فشلت إعادة التهيئة'));
      setModal(null);
      setResetForm(emptyReset);
      notify('success', tr(`Base réinitialisée. Sauvegarde : ${data.backupPath}`, `تمت إعادة تهيئة القاعدة. النسخة الاحتياطية: ${data.backupPath}`));
      await loadData();
    } catch (err) {
      setResetError(err.message);
      setResetForm((form) => ({ ...form, password: '' }));
    } finally {
      setResetting(false);
    }
  };

  // Restore a .db backup (admin password; the server keeps a safety copy of the current base)
  const emptyRestore = { file: null, password: '', acknowledged: false };
  const [restoreForm, setRestoreForm] = useState(emptyRestore);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [restoreDone, setRestoreDone] = useState('');
  const canSubmitRestore = restoreForm.file && restoreForm.password && restoreForm.acknowledged;

  const handleRestoreDatabase = async (event) => {
    event.preventDefault();
    if (!canSubmitRestore || restoring) return;
    setRestoring(true);
    setRestoreError('');
    try {
      const formData = new FormData();
      formData.append('file', restoreForm.file);
      formData.append('password', restoreForm.password);
      const res = await fetch('/api/settings/backup/restore', { method: 'POST', body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || tr('Échec de la restauration', 'فشل الاسترجاع'));
      setRestoreForm(emptyRestore);
      setRestoreDone(data.message || tr('Sauvegarde restaurée.', 'تم استرجاع النسخة الاحتياطية.'));
    } catch (err) {
      setRestoreError(err.message);
      setRestoreForm((form) => ({ ...form, password: '' }));
    } finally {
      setRestoring(false);
    }
  };

  const q = search.trim().toLocaleLowerCase();
  const includes = (...values) => !q || values.some((value) => String(value || '').toLocaleLowerCase().includes(q));
  const filteredUsers = (settingsData.users || []).filter((u) => includes(u.username, u.display_name, u.role));

  // Main Tabs: Users & Security, Audit Log, Database Backups
  const tabs = [
    { id: 'users', icon: ShieldCheck, fr: 'Utilisateurs & Sécurité', ar: 'المستخدمون والأمان' },
    { id: 'audit', icon: Activity, fr: 'Journal d’audit', ar: 'سجل الرقابة والتتبع' },
    { id: 'backup', icon: Database, fr: 'Sauvegardes & Base', ar: 'النسخ الاحتياطي' },
    ...(isAdmin ? [{ id: 'connection', icon: Network, fr: 'Connexion & réseau', ar: 'الاتصال والشبكة' }] : []),
  ];

  const activeCount = useMemo(() => ({
    users: (settingsData.users || []).filter((x) => x.is_active).length,
    audit: auditLogs.length,
    backup: settingsData.stats?.totalEquipment || 0,
  }), [settingsData, auditLogs]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-teal-50 text-teal-700">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <div>
              <p className="text-xs font-black uppercase tracking-[0.18em] text-teal-700">Administration & Sécurité</p>
              <h1 className="text-2xl font-black text-slate-900 mt-0.5">{tr('Utilisateurs, Sécurité & Audit', 'المستخدمون، الأمان وسجل التدقيق')}</h1>
            </div>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            {tr(
              'Gestion des comptes utilisateurs, journal d’audit officiel et sauvegardes de la base de données',
              'إدارة حسابات ومستخدمي المنظومة، سجل التدقيق والتتبع، والنسخ الاحتياطي لقاعدة البيانات'
            )}
          </p>
        </div>
        <button type="button" onClick={loadData} className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-bold transition-colors">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{tr('Actualiser', 'تحديث')}
        </button>
      </section>

      {/* Mandatory Password Alert */}
      {forcePasswordChange && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-5 shadow-sm flex items-start space-x-4 space-x-reverse">
          <KeyRound className="h-7 w-7 text-amber-600 flex-shrink-0 mt-0.5 animate-bounce" />
          <div>
            <h3 className="text-base font-black text-amber-900">تنبيه أمان إلزامي: تعيين كلمة المرور</h3>
            <p className="text-sm text-amber-800 mt-1">
              تم تسجيل الدخول بحساب يتطلب تعيين كلمة مرور جديدة قوية للمتابعة واستخدام المنظومة.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div className={`rounded-xl border px-4 py-3 flex items-center gap-2 text-sm font-bold ${feedback.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          {feedback.type === 'success' ? <CheckCircle2 className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}{feedback.message}
        </div>
      )}

      {/* Quick Tabs Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`p-4 rounded-2xl border text-start transition ${
                isActive
                  ? 'bg-teal-700 border-teal-700 text-white shadow-md'
                  : 'bg-white border-slate-200 hover:border-teal-300 text-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon className={`h-5 w-5 ${isActive ? 'text-teal-200' : 'text-slate-500'}`} />
                <span className={`text-xs font-mono font-black px-2.5 py-0.5 rounded-full ${isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
                  {activeCount[tab.id] || 0}
                </span>
              </div>
              <div className="font-black text-sm mt-3">{tr(tab.fr, tab.ar)}</div>
            </button>
          );
        })}
      </div>

      {/* Main Panel Content */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden p-6">
        {/* ========================================================= */}
        {/* TAB 1: UTILISATEURS & SECURITE                             */}
        {/* ========================================================= */}
        {activeTab === 'users' && (
          <div className="space-y-8">
            {/* Current user password form */}
            <div className={`p-6 rounded-2xl border ${forcePasswordChange ? 'bg-amber-50/70 border-amber-300' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex items-center space-x-3 space-x-reverse mb-4">
                <div className="h-10 w-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {forcePasswordChange ? tr('Définition du mot de passe obligatoire', 'تعيين كلمة المرور الجديدة') : tr('Modifier votre mot de passe personnel', 'تغيير كلمة المرور الخاصة بحسابك')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {hasPassword ? tr(
                      'Saisissez votre mot de passe actuel puis choisissez un nouveau mot de passe fort (8 caractères minimum).',
                      'أدخل كلمة المرور الحالية، ثم عيّن كلمة مرور جديدة قوية (8 أحرف على الأقل).'
                    ) : tr(
                      'Première connexion : choisissez votre mot de passe (8 caractères minimum). Il remplacera le mot de passe vide.',
                      'الدخول الأول: اختر كلمة مرورك (8 أحرف على الأقل). ستحل محل كلمة المرور الفارغة.'
                    )}
                  </p>
                </div>
              </div>

              <form onSubmit={handlePasswordChange} className="space-y-4 max-w-md">
                {hasPassword && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr('Mot de passe actuel', 'كلمة المرور الحالية')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={passwordForm.currentPassword}
                    onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                    placeholder="••••••••"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-teal-600 text-sm font-medium"
                  />
                </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr('Nouveau mot de passe', 'كلمة المرور الجديدة')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    value={passwordForm.newPassword}
                    onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                    placeholder="••••••••"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-teal-600 text-sm font-medium"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">{tr('Au moins 8 caractères', 'يجب أن تتكون من 8 أحرف على الأقل')}</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr('Confirmer le mot de passe', 'تأكيد كلمة المرور الجديدة')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    value={passwordForm.confirmPassword}
                    onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                    placeholder="••••••••"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-teal-600 text-sm font-medium"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-sm font-bold shadow-sm transition-all flex items-center space-x-2 space-x-reverse"
                >
                  <Save className="h-4 w-4" />
                  <span>{saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer le mot de passe', 'حفظ كلمة المرور')}</span>
                </button>
              </form>
            </div>

            {/* All Users List */}
            {isAdmin && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
                  <div>
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <Users className="h-5 w-5 text-teal-600" />
                      <span>{tr('Gestion des comptes et rôles utilisateurs', 'إدارة حسابات المستخدمين وصلاحياتهم')}</span>
                    </h3>
                    <p className="text-xs text-slate-500">{tr('Administrateur, Comptable des matières, Gestionnaire de stock, Technicien', 'حسابات المسؤول، محاسب المادة، أمين المخزن، والتقني')}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setUserForm(emptyUser);
                      setModal('user');
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{tr('Nouvel utilisateur', 'مستخدم جديد')}</span>
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-start text-sm">
                    <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">{tr('Nom d’utilisateur', 'اسم المستخدم')}</th>
                        <th className="py-3 px-4">{tr('Nom complet / Grade', 'الاسم الكامل / الرتبة')}</th>
                        <th className="py-3 px-4">{tr('Rôle', 'الدور الوظيفي')}</th>
                        <th className="py-3 px-4 text-center">{tr('Mot de passe', 'حالة كلمة المرور')}</th>
                        <th className="py-3 px-4 text-center">{tr('Dernière connexion', 'آخر دخول')}</th>
                        <th className="py-3 px-4 text-center">{tr('Actions', 'إجراءات')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900" dir="ltr">{u.username}</td>
                          <td className="py-3 px-4 font-semibold text-slate-800">{u.display_name}</td>
                          <td className="py-3 px-4">
                            <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${
                              u.role === 'ADMIN' ? 'bg-purple-100 text-purple-800' :
                              u.role === 'MATERIAL_ACCOUNTANT' ? 'bg-blue-100 text-blue-800' :
                              u.role === 'STOREKEEPER' ? 'bg-emerald-100 text-emerald-800' :
                              'bg-slate-100 text-slate-700'
                            }`}>
                              {u.role === 'ADMIN' ? tr('Administrateur', 'مسؤول المنظومة') :
                               u.role === 'MATERIAL_ACCOUNTANT' ? tr('Comptable Matières', 'محاسب المادة') :
                               u.role === 'STOREKEEPER' ? tr('Magasinier', 'أمين المخزن') :
                               u.role === 'TECHNICIAN' ? tr('Technicien', 'تقني صيانة') : tr('Consultant', 'مستعرض')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            {u.must_change_password ? (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                                {tr('À changer', 'مطلوب تغييرها')}
                              </span>
                            ) : (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                                {tr('Configuré', 'مضبوطة')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center text-xs text-slate-500 font-mono">
                            {u.last_login_at ? formatDate(u.last_login_at) : '—'}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center space-x-2 space-x-reverse">
                              <button
                                onClick={() => {
                                  setUserForm({
                                    id: u.id,
                                    username: u.username,
                                    display_name: u.display_name,
                                    role: u.role,
                                    password: '',
                                    must_change_password: Boolean(u.must_change_password),
                                    is_active: Boolean(u.is_active)
                                  });
                                  setModal('user');
                                }}
                                className="p-1.5 text-slate-500 hover:text-teal-600 rounded-lg hover:bg-slate-100"
                                title={tr('Modifier', 'تعديل')}
                              >
                                <Edit className="h-4 w-4" />
                              </button>
                              {u.role !== 'ADMIN' && (
                                <button
                                  onClick={() => handleDeleteUser(u.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100"
                                  title={tr('Supprimer', 'حذف')}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: JOURNAL D'AUDIT (AUDIT TRAIL)                       */}
        {/* ========================================================= */}
        {activeTab === 'audit' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-black text-slate-800 flex items-center space-x-2 space-x-reverse">
                  <Activity className="h-5 w-5 text-indigo-600" />
                  <span>{tr('Journal d’audit et de traçabilité (Audit Trail)', 'سجل الرقابة والتتبع الأمني والإداري')}</span>
                </h2>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Registre inaltérable documentant les actions, mouvements et modifications du système',
                    'سجل غير قابل للتعديل يوثق جميع العمليات، الحركات المحاسبية، وتعديلات المنظومة'
                  )}
                </p>
              </div>

              <div className="flex items-center space-x-2 space-x-reverse">
                <div className="relative">
                  <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => {
                      setAuditSearch(e.target.value);
                      loadAuditLogs(e.target.value);
                    }}
                    placeholder={tr('Rechercher dans l’audit...', 'البحث في سجل الرقابة...')}
                    className="ps-8 pe-3 py-1.5 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadAuditLogs(auditSearch)}
                  className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors"
                  title={tr('Actualiser', 'تحديث السجل')}
                >
                  <RefreshCw className={`h-4 w-4 ${loadingAudit ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 w-40">{tr('Date & Heure', 'التاريخ والتوقيت')}</th>
                      <th className="py-3 px-4">{tr('Utilisateur', 'المستخدم')}</th>
                      <th className="py-3 px-4">{tr('Opération', 'الإجراء والعملية')}</th>
                      <th className="py-3 px-4">{tr('Entité', 'الكيان / المعرف')}</th>
                      <th className="py-3 px-4">{tr('Détails', 'التفاصيل والملاحظات')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingAudit ? (
                      <tr>
                        <td colSpan="5" className="py-8 text-center text-slate-400 font-bold">
                          {tr('Chargement du journal d’audit...', 'جاري تحميل سجل الرقابة...')}
                        </td>
                      </tr>
                    ) : auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="py-8 text-center text-slate-400 font-semibold">
                          {tr('Aucune opération enregistrée dans l’audit', 'لا توجد عمليات مسجلة في الرقابة حالياً')}
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap" dir="ltr">
                            {formatDateTime(log.created_at)}
                          </td>
                          <td className="py-2.5 px-4">
                            <span className="font-bold text-slate-800">{log.display_name || log.username || 'Système'}</span>
                            <span className="text-[10px] text-slate-400 block font-mono" dir="ltr">@{log.username || 'system'}</span>
                          </td>
                          <td className="py-2.5 px-4">
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {log.action}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 text-[11px]" dir="ltr">
                            {log.entity_type} {log.entity_id ? `(${log.entity_id.slice(-8)})` : ''}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700 leading-relaxed font-medium">
                            {log.details}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 3: SAUVEGARDES & BASE DE DONNEES                       */}
        {/* ========================================================= */}
        {activeTab === 'connection' && isAdmin && <ConnectionSettingsPanel tr={tr} notify={notify} />}

        {activeTab === 'backup' && (
          <div className="w-full space-y-6">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-lg font-black text-slate-800 flex items-center space-x-2 space-x-reverse">
                <Database className="h-5 w-5 text-teal-600" />
                <span>{tr('Sauvegardes et gestion de la base de données', 'النسخ الاحتياطي وإدارة قاعدة البيانات')}</span>
              </h2>
              <p className="text-xs text-slate-500">
                {tr(
                  'Base de données locale SQLite sécurisée fonctionnant en mode WAL autonome sans aucune dépendance réseau externe',
                  'قاعدة بيانات SQLite محلية وآمنة وتعمل بنمط WAL بدون أي اتصال خارجي'
                )}
              </p>
            </div>

            {settingsData.stats && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-center">
                  <div className="text-2xl font-black text-teal-700">{settingsData.stats.totalEquipment}</div>
                  <div className="text-xs font-bold text-slate-500 mt-1">{tr('Équipements enregistrés', 'تجهيز مسجل')}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-center">
                  <div className="text-2xl font-black text-blue-700">{settingsData.stats.totalDocuments}</div>
                  <div className="text-xs font-bold text-slate-500 mt-1">{tr('Documents comptables', 'سند محاسبي')}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-center">
                  <div className="text-2xl font-black text-indigo-700">{settingsData.stats.totalMovements}</div>
                  <div className="text-xs font-bold text-slate-500 mt-1">{tr('Mouvements matière', 'حركة مادية')}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-center">
                  <div className="text-2xl font-black text-amber-700">{settingsData.stats.totalJournalC13 || 'Actif'}</div>
                  <div className="text-xs font-bold text-slate-500 mt-1">{tr('Registre C13', 'قيد دفتر C13')}</div>
                </div>
              </div>
            )}

            <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
              <h3 className="text-sm font-bold text-slate-800">{tr('Création de sauvegarde instantanée (Instant Backup)', 'إنشاء نسخة احتياطية فورية')}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {tr(
                  'Une copie instantanée et cohérente de la base de données est générée et archivée dans le répertoire désigné :',
                  'يتم أخذ نسخة حية متكاملة ومتطابقة لحظياً من قاعدة البيانات وتخزينها في المجلد المحدد :'
                )}
                <span className="font-mono font-bold text-slate-800 block mt-1 bg-white p-2 rounded border border-slate-200" dir="ltr">
                  {settingsData.organization?.backup_directory || 'C:\\LogeciBackups'}
                </span>
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleCreateBackup}
                  disabled={saving}
                  className="flex items-center space-x-2 space-x-reverse px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-[0.98]"
                >
                  <Download className="h-4 w-4" />
                  <span>{saving ? tr('Création en cours...', 'جاري أخذ النسخة الاحتياطية...') : tr('Créer une sauvegarde maintenant', 'إنشاء نسخة احتياطية في المجلد')}</span>
                </button>

                <a
                  href="/api/settings/backup/download"
                  download
                  className="flex items-center space-x-2 space-x-reverse px-5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-[0.98]"
                >
                  <Database className="h-4 w-4 text-emerald-400" />
                  <span>{tr('Télécharger directement le fichier .db', 'تنزيل ملف قاعدة البيانات مباشرة (.db)')}</span>
                </a>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => { setRestoreForm(emptyRestore); setRestoreError(''); setRestoreDone(''); setModal('restore'); }}
                    className="flex items-center space-x-2 space-x-reverse px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-[0.98]"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{tr('Restaurer une sauvegarde (.db)…', 'استرجاع نسخة احتياطية (.db)…')}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-blue-200 bg-blue-50 p-5 text-sm text-blue-950">
              <h3 className="font-black">{tr('Sauvegarde automatique et procédure de restauration', 'النسخ التلقائي والاسترجاع')}</h3>
              <p className="mt-2 text-xs leading-relaxed">
                {tr(
                  `Tant que GEMI est lancé, une sauvegarde est créée automatiquement une fois par jour (fichiers logeci-auto-AAAA-MM-JJ.db) dans le dossier ci-dessus ; les ${settingsData.stats?.autoBackup?.keep || 30} plus récentes sont conservées. Pour restaurer un fichier, utilisez le bouton « Restaurer une sauvegarde » ci-dessus. Une copie de sécurité est créée avant le remplacement.`,
                  `ما دام GEMI مشغلاً تُنشأ نسخة احتياطية تلقائياً مرة كل يوم (ملفات logeci-auto-AAAA-MM-JJ.db) في المجلد أعلاه، ويُحتفظ بآخر ${settingsData.stats?.autoBackup?.keep || 30} نسخة. لاسترجاع ملف استعمل زر « استرجاع نسخة احتياطية » أعلاه. تُحفظ نسخة سلامة قبل الاستبدال.`
                )}
              </p>
              {settingsData.stats?.autoBackup && (
                <p className="mt-3 rounded-lg bg-white px-3 py-2 text-xs font-bold text-slate-800">
                  {settingsData.stats.autoBackup.last_at
                    ? tr(
                      `Dernière sauvegarde automatique : ${formatDateTime(settingsData.stats.autoBackup.last_at)} (${settingsData.stats.autoBackup.count} conservée(s))`,
                      `آخر نسخة تلقائية : ${formatDateTime(settingsData.stats.autoBackup.last_at)} (${settingsData.stats.autoBackup.count} محفوظة)`
                    )
                    : tr('Aucune sauvegarde automatique pour l’instant (la première est faite une minute après le démarrage).', 'لا توجد نسخة تلقائية بعد (تُنشأ الأولى بعد دقيقة من التشغيل).')}
                  {settingsData.stats.autoBackup.last_error && (
                    <span className="mt-1 block text-red-700">{tr('Dernière erreur : ', 'آخر خطأ : ')}{settingsData.stats.autoBackup.last_error}</span>
                  )}
                </p>
              )}
            </div>

            {isAdmin && (
              <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-5 text-red-950">
                <h3 className="flex items-center gap-2 font-black text-red-800">
                  <AlertTriangle className="h-5 w-5" />
                  {tr('Zone dangereuse — Réinitialiser la base de données', 'منطقة خطرة — إعادة تهيئة قاعدة البيانات')}
                </h3>
                <p className="mt-2 text-xs leading-relaxed">
                  {tr(
                    'Efface uniquement les équipements, les consommables et les documents réalisés (O.M, B.C, C7, C11, C12…) avec leurs mouvements et maintenances. Tout le reste est conservé : catégories, comptes utilisateurs, unités, magasins, emplacements, personnel et paramètres. Une sauvegarde complète est créée automatiquement avant l’effacement.',
                    'يحذف فقط التجهيزات والمستهلكات والوثائق المنجزة (O.M وB.C وC7 وC11 وC12…) مع حركاتها وصيانتها. يُحتفظ بكل ما عدا ذلك: الأصناف وحسابات المستخدمين والوحدات والمخازن وأماكن التخزين والأفراد والإعدادات. تُنشأ نسخة احتياطية كاملة تلقائياً قبل الحذف.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => { setResetForm(emptyReset); setResetError(''); setModal('reset'); }}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-xs font-bold text-white shadow-md hover:bg-red-800"
                >
                  <Trash2 className="h-4 w-4" />
                  {tr('Réinitialiser la base de données…', 'إعادة تهيئة قاعدة البيانات…')}
                </button>
              </div>
            )}
          </div>
        )}

        </section>

      {/* ========================================================= */}
      {/* MODALS                                                     */}
      {/* ========================================================= */}

      {/* MODAL: RESTORE A .db BACKUP */}
      {modal === 'restore' && (
        <Modal title={tr('Restaurer une sauvegarde', 'استرجاع نسخة احتياطية')} onClose={() => !restoring && setModal(null)}>
          {restoreDone ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm font-bold text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                <span className="break-all">{restoreDone}</span>
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => { window.location.href = '/'; }} className="rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800">
                  {tr('Recharger l’application', 'إعادة تحميل التطبيق')}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRestoreDatabase} className="space-y-4" autoComplete="off">
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                {tr(
                  'Toutes les données actuelles seront remplacées par celles du fichier choisi (comptes utilisateurs compris). Une copie de sécurité de la base actuelle est créée automatiquement dans le dossier des sauvegardes. Après la restauration, redémarrez LOGECI.',
                  'ستُستبدل جميع البيانات الحالية ببيانات الملف المختار (بما فيها حسابات المستخدمين). تُنشأ تلقائياً نسخة سلامة من القاعدة الحالية في مجلد النسخ الاحتياطية. بعد الاسترجاع أعد تشغيل LOGECI.'
                )}
              </div>
              <Field label={tr('Fichier de sauvegarde (.db)', 'ملف النسخة الاحتياطية (.db)')}>
                <input
                  type="file"
                  accept=".db"
                  required
                  onChange={(e) => setRestoreForm({ ...restoreForm, file: e.target.files?.[0] || null })}
                  className={inputClass}
                />
              </Field>
              <label className="flex items-start gap-2 text-sm font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={restoreForm.acknowledged}
                  onChange={(e) => setRestoreForm({ ...restoreForm, acknowledged: e.target.checked })}
                  className="mt-1 h-4 w-4 accent-amber-600"
                />
                {tr('Je comprends que les données actuelles seront remplacées.', 'أدرك أن البيانات الحالية ستُستبدل.')}
              </label>
              <Field label={tr('Votre mot de passe administrateur', 'كلمة مرور حسابك الإداري')}>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={restoreForm.password}
                  onChange={(e) => setRestoreForm({ ...restoreForm, password: e.target.value })}
                  className={inputClass}
                />
              </Field>
              {restoreError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />{restoreError}
                </div>
              )}
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" disabled={restoring} onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
                  {tr('Annuler', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={!canSubmitRestore || restoring}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {restoring ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  {restoring ? tr('Restauration…', 'جاري الاسترجاع…') : tr('Restaurer', 'استرجاع')}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {/* MODAL: FACTORY RESET CONFIRMATION */}
      {modal === 'reset' && (
        <Modal title={tr('Confirmer la réinitialisation complète', 'تأكيد إعادة التهيئة الكاملة')} onClose={() => !resetting && setModal(null)}>
          <form onSubmit={handleResetDatabase} className="space-y-4" autoComplete="off">
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
              <p className="font-black">{tr('Cette action est irréversible depuis l’application.', 'لا يمكن التراجع عن هذا الإجراء من داخل التطبيق.')}</p>
              <p className="mt-1 text-xs">
                {tr(
                  'Seule la sauvegarde créée automatiquement juste avant permettra de récupérer les données (commande npm run db:restore).',
                  'وحدها النسخة الاحتياطية المنشأة تلقائياً قبل الحذف تسمح باسترجاع البيانات (الأمر npm run db:restore).'
                )}
              </p>
            </div>
            <label className="flex items-start gap-2 text-sm font-bold text-slate-800">
              <input
                type="checkbox"
                checked={resetForm.acknowledged}
                onChange={(e) => setResetForm({ ...resetForm, acknowledged: e.target.checked })}
                className="mt-1 h-4 w-4 accent-red-700"
              />
              {tr('Je comprends que les équipements, consommables et documents seront effacés (catégories, comptes, structure et paramètres conservés).', 'أدرك أن التجهيزات والمستهلكات والوثائق ستُحذف (مع الاحتفاظ بالأصناف والحسابات والهيكل والإعدادات).')}
            </label>
            <Field label={tr('Votre mot de passe administrateur', 'كلمة مرور حسابك الإداري')}>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={resetForm.password}
                onChange={(e) => setResetForm({ ...resetForm, password: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label={tr(`Tapez ${RESET_PHRASE} pour confirmer`, `اكتب ${RESET_PHRASE} للتأكيد`)}>
              <input
                type="text"
                required
                dir="ltr"
                spellCheck={false}
                value={resetForm.confirmation}
                onChange={(e) => setResetForm({ ...resetForm, confirmation: e.target.value })}
                onPaste={(e) => e.preventDefault()}
                placeholder={RESET_PHRASE}
                className={`${inputClass} font-mono tracking-widest`}
              />
            </Field>
            {resetError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />{resetError}
              </div>
            )}
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" disabled={resetting} onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
                {tr('Annuler', 'إلغاء')}
              </button>
              <button
                type="submit"
                disabled={!canSubmitReset || resetting}
                className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {resetting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {resetting ? tr('Sauvegarde puis effacement…', 'جاري النسخ ثم الحذف…') : tr('Réinitialiser définitivement', 'إعادة التهيئة نهائياً')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: USER (ADD / EDIT) */}
      {modal === 'user' && (
        <Modal title={userForm.id ? tr('Modifier l’utilisateur', 'تعديل بيانات المستخدم') : tr('Ajouter un nouvel utilisateur', 'إضافة مستخدم جديد')} onClose={() => setModal(null)}>
          <form onSubmit={handleSaveUser} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom d’utilisateur (Username)', 'اسم المستخدم (Username)')}</label>
              <input
                type="text"
                required
                value={userForm.username}
                onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                placeholder="comptable1"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                dir="ltr"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Nom complet et Grade', 'الاسم الكامل / الرتبة')}</label>
              <input
                type="text"
                required
                value={userForm.display_name}
                onChange={(e) => setUserForm({ ...userForm, display_name: e.target.value })}
                placeholder="الرائد / مسؤول عتاد الإعلام الآلي"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">{tr('Rôle & Permissions', 'الدور والصلاحية')}</label>
              <select
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
              >
                <option value="ADMIN">{tr('Administrateur (Tous droits)', 'مسؤول المنظومة (كامل الصلاحيات)')}</option>
                <option value="MATERIAL_ACCOUNTANT">{tr('Comptable des matières (Validation)', 'محاسب المادة (إقرار واعتماد السندات)')}</option>
                <option value="STOREKEEPER">{tr('Gestionnaire de stock / Magasinier', 'أمين المخزن (تحويل وجرد وتوزيع العتاد)')}</option>
                <option value="TECHNICIAN">{tr('Technicien de maintenance', 'تقني صيانة (سندات التصليح C7)')}</option>
                <option value="VIEWER">{tr('Consultant en lecture seule', 'مستعرض للاطلاع فقط')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {userForm.id ? tr('Nouveau mot de passe (laisser vide pour ne pas changer)', 'كلمة مرور جديدة (اتركه فارغاً دون تغيير)') : tr('Mot de passe initial (optionnel)', 'كلمة المرور الأولية (اختياري)')}
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={userForm.password}
                onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                placeholder={userForm.id ? '••••••••' : tr('Laisser vide pour exiger la création à la connexion', 'اتركه فارغاً ليُطلب منه تعيينها عند الدخول')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div className="flex items-center space-x-2 space-x-reverse pt-2">
              <input
                type="checkbox"
                id="user-force-pwd"
                checked={userForm.must_change_password}
                onChange={(e) => setUserForm({ ...userForm, must_change_password: e.target.checked })}
                className="rounded text-teal-600 focus:ring-teal-500 h-4 w-4"
              />
              <label htmlFor="user-force-pwd" className="text-xs font-bold text-slate-700 cursor-pointer">
                {tr('Forcer le changement de mot de passe à la première connexion', 'إلزام المستخدم بتغيير كلمة المرور فور دخوله')}
              </label>
            </div>

            <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
              >
                {tr('Annuler', 'إلغاء')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold"
              >
                {saving ? tr('Enregistrement...', 'جاري الحفظ...') : tr('Enregistrer l’utilisateur', 'حفظ المستخدم')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      </div>
  );
}
