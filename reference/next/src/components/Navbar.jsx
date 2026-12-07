'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { installDataChangeTracking, onDataChanged } from '@/lib/data-events';
import {
  LayoutDashboard,
  Monitor,
  PackageOpen,
  FileText,
  Settings,
  LogOut,
  ShieldAlert,
  Building2,
  SlidersHorizontal,
  Languages,
  ChevronDown,
  Warehouse,
  ArrowRightLeft,
  Circle,
  FileCheck,
  Wrench,
  Users,
  PackagePlus,
  FileSpreadsheet,
  FileDown,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

function NavbarContent() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { language, toggleLanguage, t } = useLanguage();
  const isAr = language === 'ar';

  const [currentUser, setCurrentUser] = useState(null);
  const [orgProfile, setOrgProfile] = useState(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [inventoryCounts, setInventoryCounts] = useState({
    magasinEquipment: 0,
    magasinConsumables: 0,
    distributedEquipment: 0,
    distributedConsumables: 0,
  });

  const isLoginPage = pathname === '/login';

  // Load counts for dynamic badges
  const loadCounts = () => {
    fetch('/api/inventory')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setInventoryCounts({
            magasinEquipment: data.magasin?.totalEquipmentCount || 0,
            magasinConsumables: data.magasin?.totalConsumablesCount || 0,
            distributedEquipment: data.distributed?.totalEquipmentCount || 0,
            distributedConsumables: data.distributed?.totalConsumablesCount || 0,
          });
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (isLoginPage) return;
    installDataChangeTracking();
    loadCounts();
    // Refresh the counters after every operation (any successful write to the API)
    return onDataChanged(() => loadCounts());
  }, [isLoginPage, pathname]);

  useEffect(() => {
    if (isLoginPage) return;
    const controller = new AbortController();
    fetch('/api/auth/me', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user) {
          setCurrentUser(data.user);
          if (data.user.mustChangePassword && pathname !== '/login' && pathname !== '/administration') {
            router.push('/administration?changePassword=1');
          }
        }
      })
      .catch((error) => {
        if (error.name !== 'AbortError') console.error('User profile unavailable:', error);
      });
    return () => controller.abort();
  }, [pathname, router, isLoginPage]);

  useEffect(() => {
    if (isLoginPage) return;
    let active = true;
    const loadOrganization = () =>
      fetch('/api/organization-profile', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active) setOrgProfile(data?.organization || null);
        })
        .catch((error) => {
          if (active) console.error('Organization profile unavailable:', error);
        });

    loadOrganization();
    const handleOrganizationUpdate = (event) => {
      if (event.detail) setOrgProfile(event.detail);
      else loadOrganization();
    };
    window.addEventListener('gemi:organization-updated', handleOrganizationUpdate);
    return () => {
      active = false;
      window.removeEventListener('gemi:organization-updated', handleOrganizationUpdate);
    };
  }, [isLoginPage]);

  // Accordion open/collapse state with smart defaults based on current URL
  const currentCategoryParam = searchParams?.get('category');
  const currentTypeParam = searchParams?.get('type');

  const initialOpenGroups = useMemo(() => {
    const open = {
      magasin: true,
      distributed: false,
      documents: false,
      admin: false,
    };
    if (pathname === '/inventory') {
      if (currentCategoryParam === 'distributed') {
        open.distributed = true;
      } else {
        open.magasin = true;
      }
    } else if (pathname === '/documents') {
      open.documents = true;
    } else if (pathname === '/administration' || pathname === '/settings' || pathname === '/import') {
      open.admin = true;
    } else if (pathname === '/equipment' || pathname === '/consumables') {
      open.magasin = true;
    }
    return open;
  }, [pathname, currentCategoryParam]);

  const [openGroups, setOpenGroups] = useState(initialOpenGroups);

  // Keep active group open when navigating
  useEffect(() => {
    if (pathname === '/inventory') {
      setOpenGroups((prev) => ({
        ...prev,
        magasin: currentCategoryParam !== 'distributed',
        distributed: currentCategoryParam === 'distributed',
      }));
    } else if (pathname === '/documents') {
      setOpenGroups((prev) => ({ ...prev, documents: true }));
    } else if (pathname === '/administration' || pathname === '/settings' || pathname === '/import') {
      setOpenGroups((prev) => ({ ...prev, admin: true }));
    }
  }, [pathname, currentCategoryParam]);

  const toggleGroup = (groupId) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  if (isLoginPage) return null;

  const organizationLabel = (field) => {
    if (!orgProfile) return '';
    return isAr
      ? orgProfile[`${field}_ar`] || orgProfile[field] || orgProfile[`${field}_fr`] || ''
      : orgProfile[`${field}_fr`] || orgProfile[field] || orgProfile[`${field}_ar`] || '';
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const totalMagasin = (inventoryCounts.magasinEquipment || 0) + (inventoryCounts.magasinConsumables || 0);
  const totalDistributed = (inventoryCounts.distributedEquipment || 0) + (inventoryCounts.distributedConsumables || 0);

  // Check if a sub-link is active
  const isSubActive = (href, categoryParam, typeParam) => {
    if (href.startsWith('/inventory')) {
      if (pathname !== '/inventory') return false;
      const urlCat = currentCategoryParam || 'magasin';
      const urlType = currentTypeParam || 'all';
      if (categoryParam && urlCat !== categoryParam) return false;
      if (typeParam && urlType !== typeParam) return false;
      return true;
    }
    if (href.startsWith('/documents')) {
      if (pathname !== '/documents') return false;
      const urlType = currentTypeParam || '';
      if (typeParam === 'all' || typeParam === '') {
        return !urlType || urlType === 'all';
      }
      if (typeParam === 'journal_c13' || typeParam === 'C13') {
        return urlType === 'journal_c13' || urlType === 'C13';
      }
      return urlType === typeParam;
    }
    return pathname === href;
  };

  return (
    <>
      <aside className="app-sidebar no-print" aria-label={isAr ? 'التنقل الرئيسي' : 'Navigation principale'}>
        {/* Brand */}
        <Link href="/" className="app-brand">
          <span className="app-brand-mark">
            <Image src="/gemi-icon.png" alt="" width={48} height={48} priority />
          </span>
          <span className="min-w-0">
            <strong className="block text-lg tracking-[.12em] text-white">LOGECI</strong>
            <small className="app-brand-subtitle text-slate-300">{t('appName')}</small>
          </span>
        </Link>

        <div className="px-5 pb-2 pt-5 text-[12px] font-bold uppercase tracking-[.14em] text-slate-400">
          {isAr ? 'مساحة العمل' : 'Espace de travail'}
        </div>

        {/* Structured Navigation Tree */}
        <nav className="app-sidebar-nav space-y-1.5 px-3">
          {/* 1. TABLEAU DE BORD */}
          <Link
            href="/"
            className={`app-nav-link flex items-center justify-between !py-2.5 !min-h-0 ${
              pathname === '/' ? 'is-active' : ''
            }`}
          >
            <div className="flex items-center gap-2.5">
              <LayoutDashboard className="h-5 w-5 shrink-0 text-teal-400" />
              <span>{isAr ? 'لوحة القيادة' : 'Tableau de bord'}</span>
            </div>
          </Link>

          {/* 2. ACQUISITIONS (O.M → C11 → Bon de sortie / Bon de commande) */}
          <Link
            href="/acquisitions"
            className={`app-nav-link flex items-center justify-between !py-2.5 !min-h-0 ${
              pathname === '/acquisitions' ? 'is-active' : ''
            }`}
          >
            <div className="flex items-center gap-2.5">
              <PackagePlus className="h-5 w-5 shrink-0 text-emerald-400" />
              <span>{isAr ? 'تحقيق العتاد والمستهلكات' : 'Acquisitions'}</span>
            </div>
          </Link>

          {/* 3. CREATION DOCUMENTS (ACCORDION) */}
          <div className="rounded-2xl border border-white/5 bg-white/[0.02] overflow-hidden">
            <button
              type="button"
              onClick={() => toggleGroup('documents')}
              className={`w-full flex items-center justify-between px-3.5 py-3 text-[14px] font-bold transition-colors ${
                pathname === '/documents' ? 'text-teal-300 bg-white/10' : 'text-slate-200 hover:bg-white/5'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <FileText className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="font-black">{isAr ? 'إنشاء السندات والوثائق' : 'Création documents'}</span>
              </div>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                  openGroups.documents ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openGroups.documents && (
              <div className="ps-5 pe-2 pb-2 pt-1.5 space-y-1.5 border-t border-white/5">
                <Link
                  href="/documents?type=C12"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/documents', null, 'C12')
                      ? 'bg-emerald-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Circle className="h-2 w-2 fill-emerald-400 text-emerald-400 shrink-0" />
                  <span>{isAr ? 'سندات C12 توزيع / استرجاع' : 'Bons C12 Distribution / Réintégration'}</span>
                </Link>

                <Link
                  href="/documents?type=C11"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/documents', null, 'C11')
                      ? 'bg-blue-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Circle className="h-2 w-2 fill-blue-400 text-blue-400 shrink-0" />
                  <span>{isAr ? 'سندات الإدخال C11' : 'Bons d’Entrée C11'}</span>
                </Link>

                <Link
                  href="/documents?type=C7"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/documents', null, 'C7')
                      ? 'bg-amber-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Circle className="h-2 w-2 fill-amber-400 text-amber-400 shrink-0" />
                  <span>{isAr ? 'أوامر الإصلاح C7' : 'Ordres de Réparation C7'}</span>
                </Link>

                <Link
                  href="/documents?type=journal_c13"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/documents', null, 'journal_c13')
                      ? 'bg-teal-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Circle className="h-2 w-2 fill-teal-300 text-teal-300 shrink-0" />
                  <span>{isAr ? 'دفتر حركة المواد C13' : 'Journal des mouvements C13'}</span>
                </Link>

                <Link
                  href="/documents?type=all"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/documents', null, 'all')
                      ? 'bg-slate-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Circle className="h-2 w-2 fill-slate-400 text-slate-400 shrink-0" />
                  <span>{isAr ? 'كافة السندات والوثائق' : 'Tous les documents'}</span>
                </Link>
              </div>
            )}
          </div>

          {/* 4. MAINTENANCE (bon de dépôt → interne → C7 externe → enlèvement / réforme) */}
          <Link
            href="/maintenance"
            className={`app-nav-link flex items-center justify-between !py-2.5 !min-h-0 ${
              pathname === '/maintenance' ? 'is-active' : ''
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Wrench className="h-5 w-5 shrink-0 text-amber-400" />
              <span>{isAr ? 'الصيانة والتصليح' : 'Maintenance'}</span>
            </div>
          </Link>

          {/* 5. INVENTAIRE MAGASIN (ACCORDION) */}
          <div className="rounded-2xl border border-white/5 bg-white/[0.02] overflow-hidden">
            <button
              type="button"
              onClick={() => toggleGroup('magasin')}
              className={`w-full flex items-center justify-between px-3.5 py-3 text-[14px] font-bold transition-colors ${
                pathname === '/inventory' && currentCategoryParam !== 'distributed'
                  ? 'text-teal-300 bg-white/10'
                  : 'text-slate-200 hover:bg-white/5'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Warehouse className="h-4 w-4 text-teal-400 shrink-0" />
                <span className="font-black">{isAr ? 'جرد المخزن' : 'Inventaire Magasin'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-teal-500/20 px-2 py-0.5 text-[12px] font-mono font-black text-teal-300 border border-teal-500/30">
                  {totalMagasin}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                    openGroups.magasin ? 'rotate-180' : ''
                  }`}
                />
              </div>
            </button>

            {openGroups.magasin && (
              <div className="ps-5 pe-2 pb-2 pt-1.5 space-y-1.5 border-t border-white/5">
                <Link
                  href="/inventory?category=magasin&type=equipment"
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/inventory', 'magasin', 'equipment')
                      ? 'bg-teal-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Monitor className="h-4 w-4 text-teal-300 shrink-0" />
                    <span>{isAr ? 'عتاد المخزن' : 'Équipements en magasin'}</span>
                  </div>
                  <span className="text-[12px] font-mono font-bold opacity-90">{inventoryCounts.magasinEquipment}</span>
                </Link>

                <Link
                  href="/inventory?category=magasin&type=consumables"
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/inventory', 'magasin', 'consumables')
                      ? 'bg-teal-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <PackageOpen className="h-4 w-4 text-blue-300 shrink-0" />
                    <span>{isAr ? 'أصناف المستهلكات بالمخزن' : 'Références de consommables'}</span>
                  </div>
                  <span className="text-[12px] font-mono font-bold opacity-90">{inventoryCounts.magasinConsumables}</span>
                </Link>
              </div>
            )}
          </div>

          {/* 6. MATERIEL & CONSOMMABLES DISTRIBUES (ACCORDION) */}
          <div className="rounded-2xl border border-white/5 bg-white/[0.02] overflow-hidden">
            <button
              type="button"
              onClick={() => toggleGroup('distributed')}
              className={`w-full flex items-center justify-between px-3.5 py-3 text-[14px] font-bold transition-colors ${
                pathname === '/inventory' && currentCategoryParam === 'distributed'
                  ? 'text-amber-300 bg-white/10'
                  : 'text-slate-200 hover:bg-white/5'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ArrowRightLeft className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="font-black">{isAr ? 'المواد الموزعة' : 'Distribués'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[12px] font-mono font-black text-amber-300 border border-amber-500/30">
                  {totalDistributed}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                    openGroups.distributed ? 'rotate-180' : ''
                  }`}
                />
              </div>
            </button>

            {openGroups.distributed && (
              <div className="ps-5 pe-2 pb-2 pt-1.5 space-y-1.5 border-t border-white/5">
                <Link
                  href="/inventory?category=distributed&type=equipment"
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/inventory', 'distributed', 'equipment')
                      ? 'bg-amber-600 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Monitor className="h-4 w-4 text-amber-300 shrink-0" />
                    <span>{isAr ? 'عتاد موزع في الخدمة' : 'Équipements distribués'}</span>
                  </div>
                  <span className="text-[12px] font-mono font-bold opacity-90">{inventoryCounts.distributedEquipment}</span>
                </Link>

                <Link
                  href="/inventory?category=distributed&type=consumables"
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    isSubActive('/inventory', 'distributed', 'consumables')
                      ? 'bg-amber-600 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <PackageOpen className="h-4 w-4 text-purple-300 shrink-0" />
                    <span>{isAr ? 'مستهلكات موزعة' : 'Consommables distribués'}</span>
                  </div>
                  <span className="text-[12px] font-mono font-bold opacity-90">{inventoryCounts.distributedConsumables}</span>
                </Link>
              </div>
            )}
          </div>

          {/* 7. ETATS DE SORTIE (rapports PDF filtrés, colonnes au choix) */}
          <Link
            href="/reports"
            className={`app-nav-link flex items-center justify-between !py-2.5 !min-h-0 ${
              pathname === '/reports' ? 'is-active' : ''
            }`}
          >
            <div className="flex items-center gap-2.5">
              <FileDown className="h-5 w-5 shrink-0 text-rose-300" />
              <span>{isAr ? 'الكشوف والحالات (PDF)' : 'États de sortie'}</span>
            </div>
          </Link>

          {/* 8. ADMINISTRATION ET PARAMETRES (+ Importation & Modèles) (ACCORDION) */}
          <div className="rounded-2xl border border-white/5 bg-white/[0.02] overflow-hidden">
            <button
              type="button"
              onClick={() => toggleGroup('admin')}
              className={`w-full flex items-center justify-between px-3.5 py-3 text-[14px] font-bold transition-colors ${
                pathname === '/administration' || pathname === '/settings' || pathname === '/import'
                  ? 'text-teal-300 bg-white/10'
                  : 'text-slate-200 hover:bg-white/5'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="h-4 w-4 text-slate-300 shrink-0" />
                <span className="font-black">{isAr ? 'الإدارة والإعدادات' : 'Administration & Paramètres'}</span>
              </div>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                  openGroups.admin ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openGroups.admin && (
              <div className="ps-5 pe-2 pb-2 pt-1.5 space-y-1.5 border-t border-white/5">
                <Link
                  href="/administration"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    pathname === '/administration'
                      ? 'bg-teal-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Users className="h-4 w-4 text-slate-300 shrink-0" />
                  <span>{isAr ? 'المستخدمون، الأمان وسجل التدقيق' : 'Utilisateurs, Sécurité & Audit'}</span>
                </Link>

                <Link
                  href="/settings"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    pathname === '/settings'
                      ? 'bg-teal-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Settings className="h-4 w-4 text-slate-300 shrink-0" />
                  <span>{isAr ? 'الهياكل، المصالح والإعدادات' : 'Structures, Services & Paramètres'}</span>
                </Link>
                <Link
                  href="/import"
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-colors ${
                    pathname === '/import'
                      ? 'bg-teal-700 text-white font-black shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <FileSpreadsheet className="h-4 w-4 text-cyan-300 shrink-0" />
                  <span>{isAr ? 'الاستيراد ونماذج الوثائق' : 'Importation & Modèles'}</span>
                </Link>
              </div>
            )}
          </div>
        </nav>

        {/* Footer / User Profile & Language Switch */}
        <div className="mt-auto space-y-3 px-4 pb-5 pt-3">
          {orgProfile && (
            <div className="rounded-2xl border border-white/10 bg-white/[.05] p-3 text-xs text-slate-300">
              <Building2 className="mb-2 h-4 w-4 text-teal-300" aria-hidden="true" />
              <div className="line-clamp-2 font-semibold text-white">{organizationLabel('institution_name')}</div>
              <div className="mt-1 line-clamp-2 text-slate-400">{organizationLabel('managing_service')}</div>
            </div>
          )}

          {currentUser?.mustChangePassword && (
            <Link
              href="/administration?changePassword=1"
              className="flex items-center gap-2 rounded-xl bg-amber-400/15 p-2 text-xs font-bold text-amber-200"
            >
              <ShieldAlert className="h-4 w-4" />
              {t('passwordRequired')}
            </Link>
          )}

          <div className="app-user-row">
            <span className="app-avatar">{currentUser ? (currentUser.displayName?.[0] || currentUser.username?.[0] || 'U') : ''}</span>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-xs text-white">
                {currentUser ? (currentUser.displayName || currentUser.username) : '…'}
              </strong>
              <small className="text-[10px] text-slate-400">
                {currentUser ? (currentUser.role === 'ADMIN' ? t('adminRole') : t('userRole')) : ' '}
              </small>
            </span>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="app-icon-button"
              title={t('logout')}
              aria-label={t('logout')}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={toggleLanguage}
            className="app-language-button"
            aria-label={isAr ? 'Passer en français' : 'الانتقال إلى العربية'}
          >
            <Languages className="h-4 w-4" /> {t('switchLanguage')}
          </button>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="app-mobile-header no-print">
        <Link href="/" className="flex items-center gap-2 font-black tracking-wider text-white">
          <span className="app-brand-mark !h-9 !w-9">
            <Image src="/gemi-icon.png" alt="" width={36} height={36} />
          </span>{' '}
          LOGECI
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLanguage}
            className="app-icon-button"
            aria-label={isAr ? 'Passer en français' : 'الانتقال إلى العربية'}
          >
            <Languages className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="app-icon-button"
            aria-label={t('logout')}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
        <nav className="app-mobile-nav" aria-label={isAr ? 'التنقل الرئيسي' : 'Navigation principale'}>
          <Link
            href="/"
            className={`app-nav-link ${pathname === '/' ? 'is-active' : ''}`}
          >
            <LayoutDashboard className="h-4 w-4" />
            <span>{isAr ? 'الرئيسية' : 'Tableau de bord'}</span>
          </Link>
          <Link
            href="/documents"
            className={`app-nav-link ${pathname === '/documents' ? 'is-active' : ''}`}
          >
            <FileText className="h-4 w-4" />
            <span>{isAr ? 'السندات' : 'Documents'}</span>
          </Link>
          <Link
            href="/inventory?category=magasin"
            className={`app-nav-link ${pathname === '/inventory' && currentCategoryParam !== 'distributed' ? 'is-active' : ''}`}
          >
            <Warehouse className="h-4 w-4" />
            <span>{isAr ? 'المخزن' : 'Magasin'}</span>
          </Link>
          <Link
            href="/inventory?category=distributed"
            className={`app-nav-link ${pathname === '/inventory' && currentCategoryParam === 'distributed' ? 'is-active' : ''}`}
          >
            <ArrowRightLeft className="h-4 w-4" />
            <span>{isAr ? 'الموزع' : 'Distribués'}</span>
          </Link>
          <Link
            href="/reports"
            className={`app-nav-link ${pathname === '/reports' ? 'is-active' : ''}`}
          >
            <FileDown className="h-4 w-4" />
            <span>{isAr ? 'الكشوف' : 'États'}</span>
          </Link>
          <Link
            href="/administration"
            className={`app-nav-link ${pathname === '/administration' ? 'is-active' : ''}`}
          >
            <Users className="h-4 w-4" />
            <span>{isAr ? 'الإدارة' : 'Administration'}</span>
          </Link>
        </nav>
      </header>
    </>
  );
}

export default function Navbar() {
  return (
    <Suspense fallback={null}>
      <NavbarContent />
    </Suspense>
  );
}
