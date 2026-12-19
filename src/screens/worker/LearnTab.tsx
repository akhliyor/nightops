import React, { useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Copy, Gauge, Languages, ShieldAlert, Sparkles, Volume2 } from 'lucide-react';
import type { Lang } from '../../shared/types';
import { useApp } from '../../lib/store';
import { EXTERIOR_SOP, INTERIOR_SOP, STEAM_SOP, SAFETY_SOP, SPEED_LEVERS, PHRASES, type SopStep } from '../../shared/content';
import { cls, copyText } from '../../lib/utils';

type Seg = 'exterior' | 'interior' | 'steam' | 'faster' | 'phrases' | 'safety';

export function LearnTab() {
  const { t, lang, showToast } = useApp();
  const [seg, setSeg] = useState<Seg>('exterior');
  const [stepIdx, setStepIdx] = useState(0);

  const segs: Array<{ key: Seg; label: string }> = [
    { key: 'exterior', label: t('learn.exterior') },
    { key: 'interior', label: t('learn.interior') },
    { key: 'steam', label: t('learn.steam') },
    { key: 'faster', label: t('learn.faster') },
    { key: 'phrases', label: t('learn.phrases') },
    { key: 'safety', label: t('learn.safety') },
  ];

  const speak = (text: string, speechLang = 'ko-KR') => {
    try {
      if (!('speechSynthesis' in window)) { showToast('TTS unavailable'); return; }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = speechLang; u.rate = 0.92;
      window.speechSynthesis.speak(u);
    } catch { /* ignore */ }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-3">
      <div className="mb-3 flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-accentSoft text-accent"><BookOpen size={17} /></span>
        <h1 className="text-[22px] font-extrabold tracking-[-0.03em]">{t('learn.title')}</h1>
      </div>
      <div className="mb-4 flex gap-1.5 overflow-x-auto scrollbar-none pb-1">
        {segs.map((s) => (
          <button
            key={s.key}
            data-testid={`learn-seg-${s.key}`}
            onClick={() => { setSeg(s.key); setStepIdx(0); }}
            className={cls('tap shrink-0 rounded-full border px-3.5 py-2 text-[12px] font-bold', seg === s.key ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')}
          >{s.label}</button>
        ))}
      </div>

      {(seg === 'exterior' || seg === 'interior' || seg === 'steam' || seg === 'safety') && (
        <SopView
          steps={seg === 'exterior' ? EXTERIOR_SOP : seg === 'interior' ? INTERIOR_SOP : seg === 'steam' ? STEAM_SOP : SAFETY_SOP}
          stepIdx={stepIdx} setStepIdx={setStepIdx} lang={lang} t={t} speak={speak}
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
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="t-caption text-ink3">{t('learn.total_time', { n: Math.round(totalSec / 60) })}</span>
        <div className="flex gap-1">
          {steps.map((_, i) => (
            <button key={i} onClick={() => setStepIdx(i)} className={cls('h-1.5 w-6 rounded-full', i === stepIdx ? 'bg-accent' : 'bg-track')} aria-label={`step ${i + 1}`} />
          ))}
        </div>
      </div>
      <div className="card animate-riseIn p-5" data-testid="sop-card">
        <div className="mb-2 flex items-center gap-2.5">
          <span className="num grid h-9 w-9 place-items-center rounded-[12px] bg-accent text-[15px] font-black text-white">{step.n}</span>
          <div className="min-w-0">
            <div className="t-micro text-ink3">{t('learn.step', { n: step.n + 1 })}</div>
            <h2 className="truncate text-[19px] font-extrabold leading-tight">{step.title[lang]}</h2>
          </div>
          <span className="chip bg-accentSoft text-accent ml-auto shrink-0">{t('learn.target', { n: step.target_sec })}</span>
        </div>
        {lang === 'uz' && step.title.ko !== step.title.uz ? <div className="t-caption mb-2 text-ink3" lang="ko">{step.title.ko}</div> : null}
        <p className="t-body pretty text-ink/90">{step.body[lang]}</p>
        {step.warning && (
          <div className="mt-3 flex items-start gap-2 rounded-[14px] border border-bad/30 bg-badSoft p-3 text-[13px] font-semibold text-bad">
            <ShieldAlert size={15} className="mt-0.5 shrink-0" /> {t('learn.warning')}: {step.warning[lang]}
          </div>
        )}
        <div className="mt-3 rounded-[14px] border border-accent/25 bg-accentSoft p-3">
          <div className="t-micro text-accent">{t('learn.pass_criteria')}</div>
          <div className="mt-0.5 text-[13.5px] font-semibold">{step.pass[lang]}</div>
        </div>
        <div className="mt-4 flex gap-2">
          <button className="btn-quiet flex-1" disabled={stepIdx === 0} onClick={() => setStepIdx(Math.max(0, stepIdx - 1))}><ChevronLeft size={15} /> {t('learn.prev')}</button>
          <button className="btn-quiet !px-3" aria-label={t('learn.tts')} onClick={() => speak(step.title.ko, 'ko-KR')}><Volume2 size={16} /></button>
          <button className="btn-primary !w-auto flex-1 !min-h-[46px] !text-[14px]" disabled={stepIdx >= steps.length - 1} onClick={() => setStepIdx(Math.min(steps.length - 1, stepIdx + 1))}>{t('learn.next_step')} <ChevronRight size={15} /></button>
        </div>
      </div>
    </div>
  );
}

function SpeedView({ lang, t }: { lang: Lang; t: (k: any, v?: any) => string }) {
  return (
    <div className="space-y-2">
      {SPEED_LEVERS.map((l) => (
        <div key={l.n} className="card flex gap-3 p-4">
          <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-[12px] bg-warn/15 font-black text-warn">{l.n}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-extrabold">{l.title[lang]}</h3>
              {l.saved_min > 0 && <span className="chip bg-accentSoft text-accent"><Gauge size={11} /> {t('learn.min_saved', { n: l.saved_min })}</span>}
            </div>
            <p className="t-secondary pretty mt-1 text-ink2">{l.body[lang]}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function PhrasesView({ lang, t, speak, showToast }: { lang: Lang; t: (k: any, v?: any) => string; speak: (s: string, l?: string) => void; showToast: (s: string) => void }) {
  const [cat, setCat] = useState<'all' | 'manager' | 'customer' | 'safety' | 'courtesy'>('all');
  const rows = useMemo(() => (cat === 'all' ? PHRASES : PHRASES.filter((p) => p.category === cat)), [cat]);
  const catLabel = (c: string) => c === 'manager' ? t('team.manager') : c === 'customer' ? t('phrase.cat_customer') : c === 'safety' ? t('learn.safety') : t('phrase.cat_courtesy');
  return (
    <div>
      <div className="mb-3 flex gap-1.5 overflow-x-auto scrollbar-none">
        {(['all', 'manager', 'customer', 'safety', 'courtesy'] as const).map((c) => (
          <button key={c} onClick={() => setCat(c)} className={cls('tap shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] font-bold', cat === c ? 'border-route bg-routeSoft text-route' : 'border-hairline bg-card text-ink2')}>
            {c === 'all' ? t('common.all') : catLabel(c)}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        {rows.map((p) => (
          <div key={p.id} className="card p-4" data-testid="phrase-card">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[16px] font-extrabold" lang="ko">{p.ko}</div>
                <div className="t-caption mt-0.5 text-ink3">{p.roman}</div>
                <div className="mt-1.5 text-[14px] font-semibold text-route">{p.uz}</div>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button className="tap grid h-9 w-9 place-items-center rounded-[11px] bg-inset text-ink2" aria-label="speak" onClick={() => speak(p.ko, 'ko-KR')}><Volume2 size={15} /></button>
                <button className="tap grid h-9 w-9 place-items-center rounded-[11px] bg-inset text-ink2" aria-label="copy" onClick={async () => { await copyText(p.ko); showToast(t('learn.copied')); }}><Copy size={14} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
