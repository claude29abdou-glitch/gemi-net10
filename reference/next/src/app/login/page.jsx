'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Lock, User, ArrowLeft, AlertCircle, KeyRound } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

export default function LoginPage() {
  const { language, setLanguage, t } = useLanguage();
  const router = useRouter();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [organization, setOrganization] = useState(null);
  const [requiresInitialSetup, setRequiresInitialSetup] = useState(false);

  useEffect(() => {
    fetch('/api/organization-profile')
      .then((response) => response.json())
      .then((data) => {
        setOrganization(data?.organization || null);
        setRequiresInitialSetup(Boolean(data?.requires_initial_setup));
      })
      .catch(() => {});
  }, []);

  const organizationLabel = (field) => {
    if (!organization) return '';
    return language === 'ar'
      ? (organization[`${field}_ar`] || organization[field] || organization[`${field}_fr`] || '')
      : (organization[`${field}_fr`] || organization[field] || organization[`${field}_ar`] || '');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || t('login.failed'));
      }

      if (data.mustChangePassword) {
        router.push('/administration?changePassword=1');
      } else {
        router.push('/');
      }
      router.refresh();
    } catch (err) {
      setError(err.message || t('login.connectionError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0b2e33] via-[#123b42] to-[#1d5660] flex items-center justify-center p-4 relative">
      <button
        type="button"
        onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
        className="absolute top-4 end-4 rounded-xl border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-black text-white hover:bg-white/20"
      >
        {t('switchLanguage')}
      </button>
      <div className="w-[88vw] max-w-[1280px] grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-[1fr_auto] bg-white rounded-[2rem] shadow-2xl overflow-hidden border border-white/20">
        {/* Brand Showcase Header */}
        <div className="lg:col-start-1 lg:row-start-1 bg-gradient-to-b from-[#0b2e33] via-[#123b42] to-[#174a51] p-8 text-white text-center relative overflow-hidden flex flex-col items-center justify-center">
          <div className="absolute top-0 right-0 -mr-10 -mt-10 w-48 h-48 bg-amber-300/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="absolute bottom-0 left-0 -ml-10 -mb-10 w-48 h-48 bg-teal-300/10 rounded-full blur-3xl pointer-events-none"></div>
          
          {/* Official LOGECI Graphic */}
          <div className="relative mb-3 max-w-[340px] w-full">
            <Image
              src="/logeci-brand.png" 
              alt="LOGECI - Logiciel de Gestion des Équipements et Consommables Informatiques" 
              width={1024}
              height={572}
              sizes="(max-width: 1024px) 80vw, 340px"
              priority
              className="w-full h-auto object-contain rounded-2xl shadow-2xl border border-white/10 mx-auto transition-transform duration-300 hover:scale-[1.02]"
            />
          </div>

          {/* Slogan */}
          <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-amber-300/10 border border-amber-200/25 text-amber-100 text-xs font-bold tracking-wide mt-2 mb-2 max-w-[90%]">
            <span>✨ {t('login.productSlogan')}</span>
          </div>

          {/* Institutional subtext */}
          <p className="text-slate-300 text-xs font-semibold mt-1">
            {organizationLabel('institution_name') || t('login.institutionSubtitle')}
          </p>
          {organization && (
            <p className="text-slate-400 text-[11px] mt-0.5">
              {[organizationLabel('unit_name'), organizationLabel('managing_service')].filter(Boolean).join(' — ')}
            </p>
          )}
        </div>

        {/* First time admin notice */}
        {requiresInitialSetup && <div className="lg:col-start-1 lg:row-start-2 bg-amber-50 border-y border-amber-200/80 px-8 py-5 flex items-start space-x-3 space-x-reverse text-amber-900 text-xs">
          <KeyRound className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-bold block">{t('login.initialNoticeTitle')}</span>
            <span>{t('login.initialNotice', { username: 'admin' })}</span>
          </div>
        </div>}

        {/* Login Form */}
        <form id="login-form" onSubmit={handleSubmit} className="lg:col-start-2 lg:row-span-2 p-8 lg:p-12 space-y-5 flex flex-col justify-center">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 text-sm flex items-center space-x-2 space-x-reverse">
              <AlertCircle className="h-5 w-5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              {t('login.username')}
            </label>
            <div className="relative">
              <User className="absolute right-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full pr-11 pl-4 py-2.5 rounded-xl border border-slate-300 focus:border-teal-700 focus:ring-2 focus:ring-teal-600/20 text-sm outline-none transition-all font-medium text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              {t('login.password')}
            </label>
            <div className="relative">
              <Lock className="absolute right-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={requiresInitialSetup ? t('login.setupCodePlaceholder') : t('login.password')}
                className="w-full pr-11 pl-4 py-2.5 rounded-xl border border-slate-300 focus:border-teal-700 focus:ring-2 focus:ring-teal-600/20 text-sm outline-none transition-all font-medium text-slate-800"
              />
            </div>
            {requiresInitialSetup && <p className="text-[11px] text-slate-500 mt-1">{t('login.setupCodeHelp')}</p>}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm shadow-md shadow-teal-900/20 flex items-center justify-center space-x-2 space-x-reverse transition-all active:scale-[0.99] disabled:opacity-50"
          >
            {loading ? (
              <span>{t('login.signingIn')}</span>
            ) : (
              <>
                <span>{t('login.signIn')}</span>
                <ArrowLeft className="h-4 w-4" />
              </>
            )}
          </button>

        </form>
      </div>
    </div>
  );
}
