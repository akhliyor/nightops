import React, { useMemo, useState } from 'react';
import type { Lang } from '../../shared/types';
import { useApp } from '../../lib/store';
import { EXTERIOR_SOP, INTERIOR_SOP, STEAM_SOP, SAFETY_SOP, SPEED_LEVERS, PHRASES, type SopStep } from '../../shared/content';
import { cls, copyText } from '../../lib/utils';

type Seg = 'exterior' | 'interior' | 'steam' | 'faster' | 'phrases' | 'safety';

export function LearnTab() {
  const { t, lang, showToast } = useApp();
  const [seg, setSeg] = useState<Seg>('exterior');
  const [stepIdx, setStepIdx] = useState(0);

  const segs: Array<{ key: Seg; label: string; icon: string }> = [
    { key: 'exterior', label: t('learn.exterior'), icon: '🚿' },
    { key: 'interior', label: t('learn.interior'), icon: '🧼' },
    { key: 'steam', label: t('learn.steam'), icon: '♨️' },
    { key: 'faster', label: t('learn.faster'), icon: '⚡' },
    { key: 'phrases', label: t('learn.phrases'), icon: '🗣️' },
    { key: 'safety', label: t('learn.safety'), icon: '🦺' },
  ];

  const speak = (text: string, speechLang = 'ko-KR') => {
    try {
      if (!('speechSynthesis' in window)) { showToast('TTS unavailable'); return; }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = speechLang;
      u.rate = 0.92;
      window.speechSynthesis.speak(u);
    } catch { /* ignore */ }
  };

  const chooseSeg = (k: Seg) => { setSeg(k); setStepIdx(0); };

  return (
    <div className="px-4 pt-2 pb-6 max-w-3xl mx-auto">
      <h1 className="text-xl font-extrabold tracking-tight mb-3">{t('learn.title')}</h1>
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 mb-4">
        {segs.map((s) => (
          <button
            key={s.key}
            data-testid={`learn-seg-${s.key}`}
            onClick={() => chooseSeg(s.key)}
            className={cls('shrink-0 rounded-2xl px-3.5 py-2.5 text-xs font-extrabold border transition flex items-center gap-1.5', seg === s.key ? 'bg-cyan/15 border-cyan/60 text-cyan' : 'bg-surface2 border-line text-muted')}
          >
            <span aria-hidden>{s.icon}</span>{s.label}
          </button>
        ))}
      </div>

      {(seg === 'exterior' || seg === 'interior' || seg === 'steam' || seg === 'safety') && (
        <SopView
          steps={seg === 'exterior' ? EXTERIOR_SOP : seg === 'interior' ? INTERIOR_SOP : seg === 'steam' ? STEAM_SOP : SAFETY_SOP}
          stepIdx={stepIdx}
          setStepIdx={setStepIdx}
          lang={lang}
          t={t}
          speak={speak}
        />
      )}
      {seg === 'faster' && <SpeedView lang={lang} t={t} />}
      {seg === 'phrases' && <PhrasesView lang={lang} t={t} speak={speak} showToast={showToast} />}
    </div>
  );
}

function SopView({ steps, stepIdx, setStepIdx, lang, t, speak }: {
  steps: SopStep[]; stepIdx: number; setStepIdx: (n: number) => void; lang: Lang;
  t: (k: any, v?: any) => string; speak: (text: string, l?: string) => void;
}) {
  const step = steps[Math.min(stepIdx, steps.length - 1)];
  const totalSec = steps.reduce((a, s) => a + s.target_sec, 0);
  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-1">
        <span className="text-[11px] text-muted">{t('learn.total_time', { n: Math.round(totalSec / 60) })}</span>
        <div className="flex gap-1">
          {steps.map((_, i) => (
            <button key={i} onClick={() => setStepIdx(i)} className={cls('w-6 h-1.5 rounded-full', i === stepIdx ? 'bg-cyan' : 'bg-white/10')} aria-label={`step ${i + 1}`} />
          ))}
        </div>
      </div>
      <div className="card p-5 animate-riseIn" data-testid="sop-card">
        <div className="flex items-center gap-2 mb-2">
          <span className="w-9 h-9 rounded-2xl bg-cyan text-obsidian flex items-center justify-center font-black">{step.n}</span>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted">{t('learn.step', { n: step.n + 1 })}</div>
            <h2 className="text-xl font-extrabold leading-tight">{step.title[lang]}</h2>
          </div>
          <span className="ml-auto chip bg-emerald/15 text-emerald border border-emerald/40">{t('learn.target', { n: step.target_sec })}</span>
        </div>
        <p className="text-[15px] leading-relaxed text-ink/90 mt-3">{step.body[lang]}</p>
        {step.warning && (
          <div className="mt-3 rounded-2xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger font-semibold">⚠ {t('learn.warning')}: {step.warning[lang]}</div>
        )}
        <div className="mt-3 rounded-2xl border border-emerald/30 bg-emerald/5 p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald">{t('learn.pass_criteria')}</div>
          <div className="text-sm font-semibold mt-0.5">{step.pass[lang]}</div>
        </div>
        <div className="flex gap-2 mt-4">
          <button className="btn-ghost flex-1" disabled={stepIdx === 0} onClick={() => setStepIdx(Math.max(0, stepIdx - 1))}>← {t('learn.prev')}</button>
          <button className="btn-ghost !px-3" onClick={() => speak(step.title[lang], lang === 'ko' ? 'ko-KR' : lang === 'ru' ? 'ru-RU' : lang === 'uz' ? 'en-US' : 'en-US')}>🔊</button>
          <button className="btn-primary flex-1" disabled={stepIdx >= steps.length - 1} onClick={() => setStepIdx(Math.min(steps.length - 1, stepIdx + 1))}>{t('learn.next_step')} →</button>
        </div>
      </div>
    </div>
  );
}

function SpeedView({ lang, t }: { lang: Lang; t: (k: any, v?: any) => string }) {
  return (
    <div className="space-y-2">
      {SPEED_LEVERS.map((l) => (
        <div key={l.n} className="card-flat p-4 flex gap-3">
          <span className="w-9 h-9 rounded-2xl bg-amber/15 text-amber border border-amber/40 flex items-center justify-center font-black shrink-0">{l.n}</span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-extrabold">{l.title[lang]}</h3>
              {l.saved_min > 0 && <span className="chip bg-emerald/15 text-emerald border border-emerald/40">{t('learn.min_saved', { n: l.saved_min })}</span>}
            </div>
            <p className="text-sm text-muted mt-1 leading-relaxed">{l.body[lang]}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function PhrasesView({ lang, t, speak, showToast }: {
  lang: Lang; t: (k: any, v?: any) => string; speak: (text: string, l?: string) => void; showToast: (s: string) => void;
}) {
  const tr = (p: typeof PHRASES[number]) => (lang === 'ko' ? p.ko : lang === 'uz' ? p.uz : lang === 'ru' ? p.ru : p.en);
  const catColor: Record<string, string> = {
    manager: 'bg-cyan/15 text-cyan border-cyan/40',
    customer: 'bg-emerald/15 text-emerald border-emerald/40',
    safety: 'bg-danger/15 text-danger border-danger/40',
    courtesy: 'bg-violet/15 text-violet border-violet/40',
  };
  return (
    <div className="space-y-2.5">
      {PHRASES.map((p, i) => (
        <div key={p.id} className="card p-4" data-testid="phrase-card">
          <div className="flex items-center justify-between mb-1.5">
            <span className={cls('chip border uppercase text-[10px]', catColor[p.category] || catColor.customer)}>{p.category}</span>
            <span className="text-[10px] text-muted tabular">{i + 1} / {PHRASES.length}</span>
          </div>
          <div className="text-lg font-extrabold leading-snug">{p.ko}</div>
          <div className="text-xs text-muted mt-0.5 italic">{p.roman}</div>
          {lang !== 'ko' && <div className="text-sm text-cyan font-semibold mt-2">{tr(p)}</div>}
          <div className="flex gap-2 mt-3">
            <button className="btn-cyan !min-h-[44px] text-xs flex-1" onClick={() => speak(p.ko, 'ko-KR')}>🔊 {t('learn.tts')}</button>
            <button className="btn-soft !min-h-[44px] text-xs flex-1" onClick={async () => { await copyText(p.ko); showToast(t('learn.copied')); }}>📋 {t('learn.copy_ko')}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
