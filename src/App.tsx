import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, Building2, Car, ClipboardList, Home, Layers, Map as MapIcon, Radio, Settings, ShieldAlert, ShieldCheck, UserRound, Users } from 'lucide-react';
import { AppProvider, useApp } from './lib/store';
import { Landing } from './screens/Landing';
import { Auth } from './screens/Auth';
import { Onboarding } from './screens/Onboarding';
import { TodayTab } from './screens/worker/TodayTab';
import { RouteTab } from './screens/worker/RouteTab';
import { CarsTab } from './screens/worker/CarsTab';
import { LearnTab } from './screens/worker/LearnTab';
import { MeTab } from './screens/worker/MeTab';
import { DispatchTab } from './screens/manager/DispatchTab';
import { LiveTab } from './screens/manager/LiveTab';
import { BuildingsTab } from './screens/manager/BuildingsTab';
import { QualityTab } from './screens/manager/QualityTab';
import { TeamTab } from './screens/manager/TeamTab';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { BrandMark, LangPill, Logo, OnlinePill, Sheet, Spinner, ThemeToggle, Toast } from './components/ui';
import { AccountSettings } from './components/AccountSettings';
import { AiAssistant } from './components/AiAssistant';
import { cls, displayCompanyName } from './lib/utils';

type WorkerTab = 'today' | 'route' | 'cars' | 'learn' | 'me';
type ManagerTab = 'dispatch' | 'live' | 'buildings' | 'quality' | 'team';

function Shell() {
  const { ready, authChecked, session, authToken, viewRole, setViewRole, lang, t, building, company, showToast, online, startDemo, authUser } = useApp();
  const reduceMotion = useReducedMotion();
  const [screen, setScreen] = useState<'landing' | 'auth'>('landing');
  const [inviteMode, setInviteMode] = useState(false);
  const [wTab, setWTab] = useState<WorkerTab>('today');
  const [mTab, setMTab] = useState<ManagerTab>('dispatch');
  const [bootingRole, setBootingRole] = useState<'worker' | 'manager' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!session) return;
    if (viewRole === 'manager') setMTab(session.role === 'manager' ? 'live' : 'dispatch');
    else setWTab('today');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewRole, session?.id]);

  useEffect(() => {
    const onNew = () => setInviteMode(false);
    window.addEventListener('np:onboard-new', onNew);
    return () => window.removeEventListener('np:onboard-new', onNew);
  }, []);

  // Each tab/role starts at the top: the app frame keeps its own scroll container,
  // so a new screen must not inherit the previous one's offset.
  useEffect(() => {
    const el = document.querySelector('[data-testid="main-content"]');
    if (el) el.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [wTab, mTab, viewRole, session?.id]);

  if (!ready || !authChecked) {
    return (
      <div className="flex min-h-full flex-col items-center justify-center gap-3 bg-canvas">
        <Logo size={56} />
        <div className="flex items-center gap-2 t-secondary text-ink2"><Spinner size={14} /> {t('common.loading')}</div>
      </div>
    );
  }

  if (!session) {
    // An account is signed in but has no workspace yet → onboarding.
    if (authToken && authUser) return <Onboarding inviteMode={inviteMode} />;
    if (screen === 'auth') return <Auth onBack={() => setScreen('landing')} />;
    return (
      <>
        <Landing
          onStart={(mode) => { void mode; setScreen('auth'); }}
          onDemo={async (role) => {
            setBootingRole(role);
            try { await startDemo(role); } catch (e: any) { showToast(e?.message || t('auth.error')); } finally { setBootingRole(null); }
          }}
        />
        {bootingRole && (
          <div className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-black/50 backdrop-blur-sm">
            <div className="card flex items-center gap-3 px-5 py-4 shadow-lift">
              <Logo size={34} />
              <div>
                <div className="text-[14px] font-bold">{role4(bootingRole) === 'worker' ? t('onb.role_worker') : t('onb.role_manager')} demo</div>
                <div className="t-caption text-ink2">{t('common.loading')}</div>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  const isWorker = viewRole === 'worker';
  // Anti-impersonation (§5): a listed preset company chosen without HQ verification is a private, unverified team space.
  const companyUnverified = !!company && !!company.is_preset && !company.verified;

  const workerTabs: Array<{ key: WorkerTab; icon: React.ReactNode; label: string; testid: string }> = [
    { key: 'today', icon: <Home size={20} />, label: t('nav.today'), testid: 'tab-today' },
    { key: 'route', icon: <MapIcon size={20} />, label: t('nav.route'), testid: 'tab-route' },
    { key: 'cars', icon: <Car size={20} />, label: t('nav.cars'), testid: 'tab-cars' },
    { key: 'learn', icon: <BookOpen size={20} />, label: t('nav.learn'), testid: 'tab-learn' },
    { key: 'me', icon: <UserRound size={20} />, label: t('nav.me'), testid: 'tab-me' },
  ];
  const managerTabs: Array<{ key: ManagerTab; icon: React.ReactNode; label: string; testid: string }> = [
    { key: 'dispatch', icon: <ClipboardList size={20} />, label: t('nav.dispatch'), testid: 'tab-dispatch' },
    { key: 'live', icon: <Radio size={20} />, label: t('nav.live'), testid: 'tab-live' },
    { key: 'buildings', icon: <Building2 size={20} />, label: t('nav.buildings'), testid: 'tab-buildings' },
    { key: 'quality', icon: <ShieldCheck size={20} />, label: t('nav.quality'), testid: 'tab-quality' },
    { key: 'team', icon: <Users size={20} />, label: t('nav.team'), testid: 'tab-team' },
  ];

  return (
    <div className="appframe" data-testid="app-shell" data-role={viewRole} data-lang={lang}>
      <header className="glassbar z-40 shrink-0 border-b" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="mx-auto flex h-14 w-full max-w-[1120px] items-center gap-2 px-3 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Logo size={32} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 whitespace-nowrap text-[15px] font-bold leading-none tracking-[-0.02em]">NightOps</span>
                {session.demo ? <span className="chip shrink-0 bg-routeSoft text-route px-1.5 py-0 text-[9.5px]">{t('header.demo')}</span> : null}
              </div>
              <div className="t-caption mt-0.5 hidden min-w-0 items-center gap-1.5 text-ink2 sm:flex">
                <span className="truncate">{displayCompanyName(company, lang)} · {building?.name_ko || building?.name}</span>
                {companyUnverified ? (
                  <span data-testid="trust-badge" className="chip chip-grey shrink-0 px-1.5 py-0 text-[9px] leading-[13px]">
                    <ShieldAlert size={12} /> {t('trust.unverified')}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="hidden sm:block"><OnlinePill /></div>
          <LangPill />
          <ThemeToggle />
          {!isWorker && (
            <button
              type="button"
              data-testid="manager-settings-btn"
              aria-label={t('settings.title')}
              onClick={() => setSettingsOpen(true)}
              className="tap icon-btn"
            >
              <Settings size={16} />
            </button>
          )}
          {session.demo ? (
            <button
              type="button"
              data-testid="header-role-switch"
              aria-label={t('header.switch_role')}
              onClick={() => { const nr = isWorker ? 'manager' : 'worker'; setViewRole(nr); showToast(nr === 'manager' ? t('header.role_manager') : t('header.role_worker')); }}
              className="tap icon-btn"
            >
              {isWorker ? <ClipboardList size={16} /> : <Layers size={16} />}
            </button>
          ) : null}
        </div>
        <div className="mx-auto flex w-full max-w-[1120px] items-center gap-2 px-3 pb-2 sm:hidden">
          <OnlinePill compact />
          <span className="t-caption truncate text-ink3">{displayCompanyName(company, lang)}</span>
          {companyUnverified ? (
            <span data-testid="trust-badge" className="chip chip-grey shrink-0 px-1.5 py-0 text-[9px] leading-[13px]">
              <ShieldAlert size={12} /> {t('trust.unverified')}
            </span>
          ) : null}
        </div>
      </header>

      <main className="appscroll" data-testid="main-content">
        <motion.div
          key={isWorker ? `w-${wTab}` : `m-${mTab}`}
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 38, mass: 0.8 }}
        >
          {isWorker ? (
            <>
              {wTab === 'today' && <TodayTab onOpenRoute={() => setWTab('route')} />}
              {wTab === 'route' && <RouteTab />}
              {wTab === 'cars' && <CarsTab />}
              {wTab === 'learn' && <LearnTab />}
              {wTab === 'me' && <MeTab />}
            </>
          ) : (
            <>
              {mTab === 'dispatch' && <DispatchTab onDispatched={() => setMTab('live')} />}
              {mTab === 'live' && <LiveTab />}
              {mTab === 'buildings' && <BuildingsTab />}
              {mTab === 'quality' && <QualityTab />}
              {mTab === 'team' && <TeamTab />}
            </>
          )}
        </motion.div>
        {/* clears the floating dock (dock height ~70px + --dock-inset) with a little breathing room */}
        <div aria-hidden style={{ height: 'calc(var(--dock-inset) + 86px)' }} />
      </main>

      {/* floating frosted-glass pill dock — sits snug at the bottom edge like Instagram's iOS tab bar; --dock-inset caps runaway in-app-browser safe areas */}
      <nav
        className="pointer-events-none absolute inset-x-0 bottom-0 z-50 px-3"
        aria-label="tabs"
        style={{ paddingBottom: 'var(--dock-inset)' }}
      >
        <motion.div
          className="dock pointer-events-auto mx-auto flex w-full max-w-lg items-stretch gap-1"
          initial={reduceMotion ? false : { y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 340, damping: 28, mass: 0.9 }}
        >
          {(isWorker ? workerTabs : managerTabs).map((tb) => {
            const on = isWorker ? wTab === tb.key : mTab === tb.key;
            return (
              <button
                key={tb.key}
                data-testid={tb.testid}
                onClick={() => (isWorker ? setWTab(tb.key as WorkerTab) : setMTab(tb.key as ManagerTab))}
                className="tab-btn"
                aria-current={on ? 'page' : undefined}
              >
                {on && (
                  <motion.span
                    layoutId="np-dock-pill"
                    className="tab-pill tab-btn-on"
                    transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 }}
                    aria-hidden
                  />
                )}
                {tb.icon}
                <span className="relative max-w-full truncate px-0.5">{tb.label}</span>
              </button>
            );
          })}
        </motion.div>
      </nav>

      <AiAssistant />

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title={t('settings.title')} maxW="max-w-lg">
        <p className="t-caption -mt-2 mb-3 text-ink2">{t('settings.sub')}</p>
        <AccountSettings onClose={() => setSettingsOpen(false)} />
      </Sheet>

      <Toast />
    </div>
  );
}

const role4 = (r: string) => r;

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
