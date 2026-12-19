import React, { useEffect } from 'react';
import { Loader2, Moon, Sun, X } from 'lucide-react';
import type { Lang, TagKey } from '../shared/types';
import { TAG_DEFS } from '../shared/glossary';
import { cls } from '../lib/utils';
import { useApp } from '../lib/store';
import { useTheme } from '../lib/theme';

// Motion respects prefers-reduced-motion (global rule in styles.css).
export function Sheet({ open, onClose, title, children, maxW = 'max-w-lg', bare = false, panelClassName, ariaLabel }: {
  open: boolean; onClose: () => void; title?: React.ReactNode; children: React.ReactNode; maxW?: string;
  /** Render without the built-in title row (the consumer owns its header — e.g. the AI chat sheet). */
  bare?: boolean;
  panelClassName?: string;
  ariaLabel?: string;
}) {
  const { t } = useApp();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={ariaLabel ?? (typeof title === 'string' ? title : undefined)}>
      <button type="button" tabIndex={-1} aria-label={t('common.close')} className="absolute inset-0 w-full bg-black/50" onClick={onClose} />
      <div className={cls('sheetpanel glassbar relative w-full animate-riseIn border shadow-lift scrollbar-none', bare ? 'flex flex-col overflow-hidden' : 'max-h-[88vh] overflow-y-auto p-5', maxW, panelClassName)}>
        {!bare && (
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="t-headline min-w-0 truncate">{title}</div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t('common.close')}><X size={18} /></button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

const TAG_COLORS: Record<string, string> = {
  red: 'bg-badSoft text-bad',
  amber: 'chip-warn',
  violet: 'bg-accentSoft text-accent',
  cyan: 'bg-accentSoft text-accent',
  emerald: 'bg-goodSoft text-good',
  slate: 'bg-inset text-ink2',
};

/** Tag pill — Korean label is always shown; Uzbek label follows when lang=uz. */
export function TagPill({ tag, lang, size = 'sm' }: { tag: TagKey; lang: Lang; size?: 'sm' | 'md' }) {
  const def = TAG_DEFS[tag];
  if (!def) return null;
  return (
    <span
      data-testid={`tag-${tag}`}
      className={cls('chip', TAG_COLORS[def.color] || TAG_COLORS.slate, size === 'md' && 'px-3 py-1.5 text-[13px]')}
    >
      <span className="font-bold" lang="ko">{def.ko}</span>
      {lang === 'uz' && def.uz !== def.ko ? <span>· {def.uz}</span> : null}
    </span>
  );
}

/** Single shared loading spinner — the one looping rotation in the app. */
export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cls('animate-spin', className)} aria-hidden />;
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
        'chip whitespace-nowrap',
        !online ? 'chip-warn' : queueCount > 0 ? 'chip-blue' : 'chip-good',
      )}
    >
      <span className={cls('h-1.5 w-1.5 rounded-full', !online ? 'bg-warn' : queueCount > 0 ? 'bg-accent' : 'bg-good')} />
      {compact ? (!online ? t('common.offline') : queueCount > 0 ? `${t('common.online')} · ${queueCount}` : t('common.online')) : label}
    </span>
  );
}

/** Crossfade two icons with a soft blur (Play→Stop, Copy→Check, Moon→Sun). */
export function CrossfadeIcon({ on, from, to, className }: { on: boolean; from: React.ReactNode; to: React.ReactNode; className?: string }) {
  return (
    <span className={cls('relative inline-flex h-[1.1em] w-[1.1em] items-center justify-center', className)}>
      <span className={cls('absolute inset-0 grid place-items-center transition-[transform,opacity] duration-200 ease-out', on ? 'scale-90 opacity-0' : 'scale-100 opacity-100')}>{from}</span>
      <span className={cls('absolute inset-0 grid place-items-center transition-[transform,opacity] duration-200 ease-out', on ? 'scale-100 opacity-100' : 'scale-90 opacity-0')}>{to}</span>
    </span>
  );
}

/** 1-tap Day / Night toggle (default Soft Obsidian, wipe reveal from the toggle). */
export function ThemeToggle({ className, tone = 'auto' }: { className?: string; tone?: 'auto' | 'light' }) {
  const { theme, toggle } = useTheme();
  const { lang } = useApp();
  const label = lang === 'ko' ? (theme === 'dark' ? '주간 모드로 전환' : '야간 모드로 전환') : (theme === 'dark' ? 'Kunduzgi rejimga o‘tish' : 'Tungi rejimga o‘tish');
  const button = (
    <button
      type="button"
      data-testid="theme-toggle"
      aria-label={label}
      onClick={(e) => toggle({ x: e.clientX, y: e.clientY })}
      className={cls(
        'tap grid h-11 w-11 shrink-0 place-items-center rounded-full',
        tone === 'light' ? 'on-hero-pill' : 'nav-pill text-ink',
        className,
      )}
    >
      {theme === 'dark'
        ? <CrossfadeIcon on from={<Moon size={16} />} to={<Sun size={16} />} />
        : <CrossfadeIcon on from={<Sun size={16} />} to={<Moon size={16} />} />}
    </button>
  );
  return button;
}

/** KO | UZ pill switch */
export function LangPill({ tone = 'auto', onChange }: { tone?: 'auto' | 'light'; onChange?: () => void }) {
  const { lang, setLang } = useApp();
  return (
    <div
      role="group"
      aria-label="Til / 언어"
      data-testid="lang-pill"
      className={cls('flex shrink-0 items-center rounded-full p-0.5', tone === 'light' ? 'on-hero-pill' : 'nav-pill')}
    >
      {(['ko', 'uz'] as Lang[]).map((l) => (
        <button
          key={l}
          type="button"
          data-testid={`lang-${l}`}
          aria-pressed={lang === l}
          onClick={() => { setLang(l); onChange?.(); }}
          className={cls(
            'tap h-11 min-w-[44px] rounded-full px-2.5 text-[11.5px] font-bold transition-colors',
            lang === l && (tone === 'light' ? 'on-hero-lang-on' : 'bg-accent text-white'),
            lang !== l && 'opacity-70',
          )}
        >
          <span className="sm:hidden">{l.toUpperCase()}</span>
          <span className="hidden sm:inline">{l === 'ko' ? '한국어' : "O'zbekcha"}</span>
        </button>
      ))}
    </div>
  );
}

export function LangSwitch({ onChange }: { onChange?: () => void }) {
  const { lang, setLang } = useApp();
  return (
    <div className="grid grid-cols-2 gap-2">
      {(['ko', 'uz'] as Lang[]).map((l) => (
        <button
          key={l}
          data-testid={`lang-${l}`}
          data-allow-wrap="true"
          onClick={() => { setLang(l); onChange?.(); }}
          className={cls(
            'tap flex min-h-[48px] items-center justify-between rounded-btn border px-4 text-[15px] font-semibold',
            lang === l ? 'border-accent bg-accentSoft text-accent' : 'border-hairline bg-card text-ink',
          )}
        >
          <span>{l === 'ko' ? '한국어' : "O'zbekcha"}</span>
          <span className={cls('text-[11px] font-bold', lang === l ? '' : 'opacity-70')}>{l.toUpperCase()}</span>
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, accent, sub }: { label: string; value: React.ReactNode; accent?: string; sub?: string }) {
  return (
    <div className="card-inset p-3.5">
      <div className="t-micro text-ink3">{label}</div>
      <div className={cls('num mt-1 text-2xl font-bold tracking-tight', accent || 'text-ink')}>{value}</div>
      {sub ? <div className="t-caption mt-0.5 text-ink2">{sub}</div> : null}
    </div>
  );
}

export function Toast() {
  const { toast } = useApp();
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[100] flex justify-center px-4">
      <div data-testid="toast" className="glassbar max-w-sm animate-riseIn rounded-2xl border px-4 py-3 text-center text-sm font-semibold shadow-pill">
        {toast}
      </div>
    </div>
  );
}

export function Logo({ size = 34, tone = 'auto' }: { size?: number; tone?: 'auto' | 'dark' }) {
  void tone;
  return (
    <span
      className="inline-flex shrink-0 overflow-hidden rounded-[12px] shadow-[0_6px_18px_-8px_rgba(0,0,0,.6)] ring-1 ring-white/10"
      style={{ width: size, height: size }}
    >
      <img
        src="/icons/nightops-logo-256.png"
        alt="NightOps"
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        className="h-full w-full object-cover"
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; (e.currentTarget.nextElementSibling as HTMLElement | null)?.style.setProperty('display', 'block'); }}
      />
      <svg style={{ display: 'none' }} width={size} height={size} viewBox="0 0 64 64" aria-hidden>
        <rect width="64" height="64" fill="#0B1220" />
        <path d="M32 13 51 23.5 32 34 13 23.5Z" fill="#DCEBF7" fillOpacity="0.7" />
        <path d="M32 21.5 51 32 32 42.5 13 32Z" fill="#9FB8CC" fillOpacity="0.55" />
        <path d="M32 30 51 40.5 32 51 13 40.5Z" fill="#6E8FA8" fillOpacity="0.55" />
        <circle cx="32" cy="38" r="5.5" fill="#10E5A3" />
      </svg>
    </span>
  );
}

export function BrandMark({ size = 30, tone = 'auto', sub }: { size?: number; tone?: 'auto' | 'dark'; sub?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="shrink-0"><Logo size={size} tone={tone} /></span>
      <div className="min-w-0">
        <p className="truncate text-[17px] font-bold leading-[20px] tracking-[-0.02em]">NightOps</p>
        {sub ? <p className="hidden truncate text-[11px] leading-[14px] opacity-70 sm:block">{sub}</p> : null}
      </div>
    </div>
  );
}

export function Section({ title, right, children, className }: { title?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cls('mb-5', className)}>
      {title ? (
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="t-micro text-ink3">{title}</h2>
          {right}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Empty({ icon, title, sub, action }: { icon?: React.ReactNode; title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="card p-6 text-center">
      <div className="mb-2 flex justify-center text-accent" aria-hidden>{icon || <Moon size={24} />}</div>
      <div className="t-headline">{title}</div>
      {sub ? <p className="t-secondary pretty mx-auto mt-1.5 max-w-[340px] text-ink2">{sub}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, testidPrefix }: {
  value: T; onChange: (v: T) => void; options: Array<{ value: T; label: React.ReactNode }>; testidPrefix?: string;
}) {
  return (
    <div className="flex rounded-full border border-hairline bg-inset p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          data-testid={testidPrefix ? `${testidPrefix}-${o.value}` : undefined}
          onClick={() => onChange(o.value)}
          className={cls(
            'tap min-h-[44px] rounded-full px-3.5 text-[12px] font-bold transition-colors',
            value === o.value ? 'bg-card text-ink shadow-[0_1px_2px_rgba(0,0,0,.12)]' : 'text-ink3',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
