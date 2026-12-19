import React from 'react';
import { cls } from '../lib/utils';

/** 600/700-weight shades so white initials/selected text stay ≥ 4.5:1 on every swatch (WCAG AA). */
const COLORS = [
  { bg: '#0E7490', soft: 'rgba(14,116,144,0.16)' },
  { bg: '#7C3AED', soft: 'rgba(124,58,237,0.16)' },
  { bg: '#BE185D', soft: 'rgba(190,24,93,0.16)' },
  { bg: '#C2410C', soft: 'rgba(194,65,12,0.16)' },
  { bg: '#2563EB', soft: 'rgba(37,99,235,0.16)' },
  { bg: '#047857', soft: 'rgba(4,120,87,0.16)' },
  { bg: '#9333EA', soft: 'rgba(147,51,234,0.16)' },
  { bg: '#B45309', soft: 'rgba(180,83,9,0.16)' },
];

export function workerColor(seed: string | null | undefined, name?: string | null) {
  const s = String(seed || name || '?');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
}

export function workerInitial(name?: string | null): string {
  const clean = String(name || '').trim();
  if (!clean) return '?';
  const ch = Array.from(clean)[0] || '?';
  return ch.toUpperCase();
}

/** Colored initial badge for a named worker — used everywhere a manager assigns cars/cards. */
export function WorkerBadge({ name, seed, size = 'sm', showName = false, className }: {
  name?: string | null; seed?: string | null; size?: 'xs' | 'sm' | 'md'; showName?: boolean; className?: string;
}) {
  const c = workerColor(seed, name);
  const dim = size === 'xs' ? 'h-5 w-5 text-[9px]' : size === 'md' ? 'h-9 w-9 text-[14px]' : 'h-7 w-7 text-[11px]';
  return (
    <span className={cls('inline-flex min-w-0 items-center gap-1.5', className)}>
      <span
        className={cls('grid shrink-0 place-items-center rounded-full font-bold text-white shadow-[0_2px_6px_rgba(0,0,0,.18)]', dim)}
        style={{ background: c.bg }}
        aria-hidden
      >
        {workerInitial(name)}
      </span>
      {showName ? <span className="truncate text-[12.5px] font-bold">{name || '—'}</span> : null}
    </span>
  );
}

/** 1-tap worker assignment pill (name + colored initial badge + selected state). */
export function WorkerPickChip({ name, seed, selected, onClick, testid, sub }: {
  name: string; seed?: string | null; selected: boolean; onClick: () => void; testid?: string; sub?: string;
}) {
  const c = workerColor(seed, name);
  return (
    <button
      type="button"
      data-testid={testid}
      data-allow-wrap="true"
      onClick={onClick}
      className={cls(
        'tap inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-bold transition',
        selected ? 'border-transparent text-white shadow-pill' : 'border-hairline bg-card text-ink',
      )}
      style={selected ? { background: c.bg } : undefined}
    >
      <span
        className={cls('grid h-5 w-5 shrink-0 place-items-center rounded-full text-[9.5px] font-bold')}
        style={selected ? { background: 'rgba(255,255,255,.22)', color: '#fff' } : { background: c.soft, color: 'rgb(var(--c-ink))' }}
      >
        {workerInitial(name)}
      </span>
      <span className="max-w-[110px] truncate">{name}</span>
      {sub ? <span className={cls('text-[10px] font-semibold', selected ? 'text-white' : 'text-ink2')}>{sub}</span> : null}
    </button>
  );
}
