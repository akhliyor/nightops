import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './lib/store';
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
import { Logo, OnlinePill, Toast } from './components/ui';
import { cls } from './lib/utils';
import type { Lang } from './shared/types';

type WorkerTab = 'today' | 'route' | 'cars' | 'learn' | 'me';
type ManagerTab = 'dispatch' | 'live' | 'buildings' | 'quality' | 'team';

const NEXT_LANG: Record<Lang, Lang> = { ko: 'uz', uz: 'en', en: 'ru', ru: 'ko' };
const LANG_SHORT: Record<Lang, string> = { ko: 'KO', uz: 'UZ', en: 'EN', ru: 'RU' };

function Shell() {
  const { ready, session, viewRole, setViewRole, lang, setLang, t, building, company, showToast, online } = useApp();
  const [wTab, setWTab] = useState<WorkerTab>('today');
  const [mTab, setMTab] = useState<ManagerTab>('dispatch');

  useEffect(() => {
    if (!session) return;
    if (viewRole === 'manager') setMTab('dispatch');
    else setWTab('today');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewRole, session?.id]);

  if (!ready) {
    return (
      <div className="min-h-full bg-garage flex flex-col items-center justify-center gap-3">
        <div className="w-16 h-16 rounded-3xl border border-line flex items-center justify-center animate-pulse"><Logo size={40} /></div>
        <div className="text-sm text-muted">{t('common.loading')}</div>
      </div>
    );
  }

  if (!session) {
    return <Onboarding />;
  }

  const workerTabs: Array<{ key: WorkerTab; icon: string; label: string; testid: string }> = [
    { key: 'today', icon: '🎯', label: t('nav.today'), testid: 'tab-today' },
    { key: 'route', icon: '🗺️', label: t('nav.route'), testid: 'tab-route' },
    { key: 'cars', icon: '🚗', label: t('nav.cars'), testid: 'tab-cars' },
    { key: 'learn', icon: '📘', label: t('nav.learn'), testid: 'tab-learn' },
    { key: 'me', icon: '👤', label: t('nav.me'), testid: 'tab-me' },
  ];
  const managerTabs: Array<{ key: ManagerTab; icon: string; label: string; testid: string }> = [
    { key: 'dispatch', icon: '📤', label: t('nav.dispatch'), testid: 'tab-dispatch' },
    { key: 'live', icon: '📊', label: t('nav.live'), testid: 'tab-live' },
    { key: 'buildings', icon: '🏢', label: t('nav.buildings'), testid: 'tab-buildings' },
    { key: 'quality', icon: '🛡️', label: t('nav.quality'), testid: 'tab-quality' },
    { key: 'team', icon: '👥', label: t('nav.team'), testid: 'tab-team' },
  ];

  const isWorker = viewRole === 'worker';

  return (
    <div className="min-h-full bg-garage flex flex-col" data-testid="app-shell" data-role={viewRole}>
      <header className="sticky top-0 z-40 glass border-b border-line safe-top">
        <div className="max-w-5xl mx-auto px-3.5 py-2 flex items-center gap-2.5">
          <Logo size={30} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-extrabold tracking-tight leading-none truncate flex items-center gap-1.5">
              NightOps
              {session.demo ? <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-violet/20 text-violet border border-violet/40">{t('header.demo')}</span> : null}
            </div>
            <div className="text-[10px] text-muted truncate leading-tight mt-0.5">
              {company?.name_ko || company?.name} · {building?.name_ko || building?.name}
            </div>
          </div>
          <OnlinePill />
          <button
            className="min-w-[42px] h-10 rounded-xl border border-line bg-surface2 text-xs font-black text-cyan active:scale-95"
            data-testid="header-lang"
            aria-label={t('onb.change_lang')}
            onClick={() => { const nl = NEXT_LANG[lang]; setLang(nl); showToast(nl.toUpperCase()); }}
          >{LANG_SHORT[lang]}</button>
          <button
            className="min-w-[42px] h-10 rounded-xl border border-line bg-surface2 text-base active:scale-95"
            data-testid="header-role-switch"
            aria-label={t('header.switch_role')}
            onClick={() => { const nr = isWorker ? 'manager' : 'worker'; setViewRole(nr); showToast(nr === 'manager' ? t('header.role_manager') : t('header.role_worker')); }}
          >{isWorker ? '📋' : '🎯'}</button>
        </div>
      </header>

      <main className="flex-1 pb-[92px]" data-testid="main-content">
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
      </main>

      <nav className="fixed left-0 right-0 bottom-0 z-50 glass border-t border-line safe-bottom" aria-label="tabs">
        <div className="max-w-2xl mx-auto px-2 pt-1.5 flex gap-1">
          {isWorker
            ? workerTabs.map((tb) => (
              <button
                key={tb.key}
                data-testid={tb.testid}
                onClick={() => setWTab(tb.key)}
                className={cls('tab-btn', wTab === tb.key ? 'bg-emerald/15 text-emerald' : 'text-muted')}
                aria-current={wTab === tb.key ? 'page' : undefined}
              >
                <span className="text-xl leading-none" aria-hidden>{tb.icon}</span>
                <span className="truncate max-w-full px-0.5">{tb.label}</span>
              </button>
            ))
            : managerTabs.map((tb) => (
              <button
                key={tb.key}
                data-testid={tb.testid}
                onClick={() => setMTab(tb.key)}
                className={cls('tab-btn', mTab === tb.key ? 'bg-cyan/15 text-cyan' : 'text-muted')}
                aria-current={mTab === tb.key ? 'page' : undefined}
              >
                <span className="text-xl leading-none" aria-hidden>{tb.icon}</span>
                <span className="truncate max-w-full px-0.5">{tb.label}</span>
              </button>
            ))}
        </div>
      </nav>

      <Toast />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
