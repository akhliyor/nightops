import React, { useEffect } from 'react';
import type { Lang, TagKey } from '../shared/types';
import { TAG_DEFS } from '../shared/glossary';
import { cls } from '../lib/utils';
import { useApp } from '../lib/store';

export function Sheet({ open, onClose, title, children, maxW = 'max-w-lg' }: {
  open: boolean; onClose: () => void; title?: React.ReactNode; children: React.ReactNode; maxW?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={cls('relative w-full glass border border-line rounded-t-3xl sm:rounded-3xl p-5 max-h-[88vh] overflow-y-auto no-scrollbar animate-riseIn', maxW)}>
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="text-lg font-bold">{title}</div>
          <button className="btn-ghost !min-h-[40px] !px-3 text-sm" onClick={onClose} aria-label="close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function TagPill({ tag, lang, size = 'sm' }: { tag: TagKey; lang: Lang; size?: 'sm' | 'md' }) {
  const def = TAG_DEFS[tag];
  if (!def) return null;
  const colors: Record<string, string> = {
    red: 'bg-danger/15 text-danger border-danger/40',
    amber: 'bg-amber/15 text-amber border-amber/40',
    violet: 'bg-violet/15 text-violet border-violet/40',
    cyan: 'bg-cyan/15 text-cyan border-cyan/40',
    emerald: 'bg-emerald/15 text-emerald border-emerald/40',
    slate: 'bg-white/10 text-ink/80 border-white/15',
  };
  return (
    <span className={cls('chip border', colors[def.color] || colors.slate, size === 'md' && 'text-sm px-3.5 py-1.5')}>
      <span aria-hidden>{def.icon}</span>{def[lang]}
    </span>
  );
}

export function OnlinePill({ compact = false }: { compact?: boolean }) {
  const { online, queueCount, syncing, t } = useApp();
  const label = !online
    ? `${t('sync.pill_offline')}${queueCount > 0 ? ` · ${t('sync.pill_queued', { n: queueCount })}` : ''}`
    : syncing
      ? t('sync.syncing')
      : queueCount > 0
        ? `${t('sync.pill_online')} · ${t('sync.pill_queued', { n: queueCount })}`
        : t('sync.pill_online');
  return (
    <span
      data-testid="online-pill"
      className={cls(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold border whitespace-nowrap',
        !online ? 'bg-amber/15 text-amber border-amber/40' : queueCount > 0 ? 'bg-cyan/15 text-cyan border-cyan/40' : 'bg-emerald/15 text-emerald border-emerald/35',
      )}
    >
      <span className={cls('w-1.5 h-1.5 rounded-full', !online ? 'bg-amber' : queueCount > 0 ? 'bg-cyan animate-pulse' : 'bg-emerald')} />
      {compact ? (!online ? 'Offline' : queueCount > 0 ? `${queueCount}` : 'On') : label}
    </span>
  );
}

export function LangSwitch({ onChange }: { onChange?: () => void }) {
  const { lang, setLang } = useApp();
  const langs: Lang[] = ['ko', 'uz', 'en', 'ru'];
  const names: Record<Lang, string> = { ko: '한국어', uz: 'Oʻzbekcha', en: 'English', ru: 'Русский' };
  return (
    <div className="grid grid-cols-2 gap-2">
      {langs.map((l) => (
        <button
          key={l}
          data-testid={`lang-${l}`}
          onClick={() => { setLang(l); onChange?.(); }}
          className={cls(
            'btn justify-between border',
            lang === l ? 'bg-cyan/15 border-cyan/60 text-cyan' : 'bg-surface2 border-line text-ink',
          )}
        >
          <span>{names[l]}</span>
          <span className="text-[11px] font-bold opacity-70">{l.toUpperCase()}</span>
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, accent, sub }: { label: string; value: React.ReactNode; accent?: string; sub?: string }) {
  return (
    <div className="card-flat p-3">
      <div className="label">{label}</div>
      <div className={cls('text-2xl font-extrabold tabular mt-1', accent || 'text-ink')}>{value}</div>
      {sub ? <div className="text-[11px] text-muted mt-0.5">{sub}</div> : null}
    </div>
  );
}

export function Toast() {
  const { toast } = useApp();
  if (!toast) return null;
  return (
    <div className="fixed left-0 right-0 bottom-24 z-[100] flex justify-center px-4 pointer-events-none">
      <div className="glass border border-line rounded-2xl px-4 py-3 text-sm font-semibold shadow-card animate-riseIn max-w-sm text-center">
        {toast}
      </div>
    </div>
  );
}

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor="#22D3EE" /><stop offset="1" stopColor="#22C55E" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="16" fill="#0F1620" stroke="url(#lg)" strokeWidth="2.5" />
      <path d="M16 38 L24 26 L32 38 Z" fill="none" stroke="url(#lg)" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M28 44 L38 30 L48 44 Z" fill="none" stroke="url(#lg)" strokeWidth="2.5" strokeLinejoin="round" opacity="0.9" />
      <circle cx="46" cy="20" r="3.2" fill="#22C55E" />
    </svg>
  );
}

export function Section({ title, right, children, className }: { title?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cls('mb-5', className)}>
      {title ? (
        <div className="flex items-center justify-between mb-2.5 gap-2">
          <h2 className="text-sm font-extrabold tracking-wide text-muted uppercase">{title}</h2>
          {right}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Empty({ icon, title, sub, action }: { icon?: string; title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="card p-6 text-center">
      <div className="text-4xl mb-2" aria-hidden>{icon || '🌙'}</div>
      <div className="text-lg font-bold">{title}</div>
      {sub ? <p className="text-sm text-muted mt-1.5 leading-relaxed">{sub}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
