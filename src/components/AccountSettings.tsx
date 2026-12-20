import React from 'react';
import { LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { useApp } from '../lib/store';
import { useTheme } from '../lib/theme';
import { LangSwitch } from './ui';
import { LinkedAccounts } from './LinkedAccounts';
import { DeleteAccountCard } from './DeleteAccountCard';

/** Manager Settings / Account panel — also reused inside MeTab. Logout is 1 tap, no role switch needed. */
export function AccountSettings({ onClose }: { onClose?: () => void }) {
  const { t, lang, session, authUser, company, building, leaveAll, showToast } = useApp();
  const { theme, toggle } = useTheme();
  if (!session) return null;

  const signOut = async () => {
    await leaveAll();
    onClose?.();
    showToast(t('me.leave'));
  };

  return (
    <div data-testid="manager-settings-panel">
      <div className="card mb-3 p-4">
        <div className="t-micro text-ink3">{t('settings.account')}</div>
        <div className="mt-2 flex items-center gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[16px] bg-accentSoft text-[18px] font-bold text-accent">
            {(session.name || 'N').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[16px] font-bold">{session.name}</div>
            <div className="t-caption truncate text-ink2">{company?.name_ko || company?.name} · {building?.name_ko || building?.name}</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <span className="chip bg-accentSoft text-accent">{session.role === 'manager' ? t('team.manager') : t('team.worker')}</span>
              {authUser ? <span className="chip chip-grey"><UserRound size={12} /> {authUser.via}{authUser.email ? ` · ${authUser.email}` : ''}</span> : <span className="chip chip-grey">{t('me.demo_session')}</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="card mb-3 p-4">
        <div className="t-micro text-ink3">{t('me.appearance')}</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" data-testid="settings-theme-dark" onClick={() => theme !== 'dark' && toggle()} className={`tap flex min-h-[50px] items-center justify-center gap-2 rounded-btn border px-2 text-[13.5px] font-bold ${theme === 'dark' ? 'border-accent bg-accentSoft text-accent' : 'border-hairline bg-card text-ink2'}`}>
            <Moon size={16} /> {t('me.night')}
          </button>
          <button type="button" data-testid="settings-theme-light" onClick={() => theme !== 'light' && toggle()} className={`tap flex min-h-[50px] items-center justify-center gap-2 rounded-btn border px-2 text-[13.5px] font-bold ${theme === 'light' ? 'border-route bg-routeSoft text-route' : 'border-hairline bg-card text-ink2'}`}>
            <Sun size={16} /> {t('me.day')}
          </button>
        </div>
      </div>

      <div className="card mb-3 p-4">
        <div className="t-micro mb-2 text-ink3">{t('me.language')}</div>
        <LangSwitch />
      </div>

      <LinkedAccounts />

      <DeleteAccountCard />

      <button
        type="button"
        className="btn-danger w-full !min-h-[54px] text-[15px]"
        data-testid="settings-logout"
        onClick={signOut}
      >
        <LogOut size={16} /> {t('settings.signout')}
      </button>
      <p className="t-caption mt-1.5 text-center text-ink3">{t('settings.signout_sub')}</p>
    </div>
  );
}
