import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, Copy, Gauge, ShieldAlert, Volume2, VolumeX } from 'lucide-react';
import type { Lang } from '../../shared/types';
import { useApp } from '../../lib/store';
import { EXTERIOR_SOP, INTERIOR_SOP, STEAM_SOP, SAFETY_SOP, SPEED_LEVERS, PHRASES, type SopStep } from '../../shared/content';
import { cls, copyText } from '../../lib/utils';
import { useTts, type TtsLang } from '../../lib/tts';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { CrossfadeIcon } from '../../components/ui';

type Seg = 'exterior' | 'interior' | 'steam' | 'faster' | 'phrases' | 'safety';

export function LearnTab() {
  const { t, lang, showToast, online } = useApp();
  const [seg, setSeg] = useState<Seg>('exterior');
  const [stepIdx, setStepIdx] = useState(0);
  const tts = useTts();

  const segs: Array<{ key: Seg; label: string }> = [
    { key: 'exterior', label: t('learn.exterior') },
    { key: 'interior', label: t('learn.interior') },
    { key: 'steam', label: t('learn.steam') },
    { key: 'faster', label: t('learn.faster') },
    { key: 'phrases', label: t('learn.phrases') },
    { key: 'safety', label: t('learn.safety') },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-3">
      <div className="mb-3 flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-accentSoft text-accent"><BookOpen size={16} /></span>
        <h1 className="text-[22px] font-bold tracking-[-0.03em]">{t('learn.title')}</h1>
        {!online ? <span className="chip chip-grey ml-auto whitespace-nowrap">{t('common.offline')}</span> : null}
      </div>
      <div className="mb-4 flex gap-1.5 overflow-x-auto scrollbar-none pb-1">
        {segs.map((s) => (
          <button
            key={s.key}
            data-testid={`learn-seg-${s.key}`}
            onClick={() => { tts.stop(); setSeg(s.key); setStepIdx(0); }}
            aria-pressed={seg === s.key}
            className={cls('tap min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 py-2 text-[12px] font-bold', seg === s.key ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')}
          >{s.label}</button>
        ))}
      </div>

      {(seg === 'exterior' || seg === 'interior' || seg === 'steam' || seg === 'safety') && (
        <SopView
          steps={seg === 'exterior' ? EXTERIOR_SOP : seg === 'interior' ? INTERIOR_SOP : seg === 'steam' ? STEAM_SOP : SAFETY_SOP}
          stepIdx={stepIdx} setStepIdx={setStepIdx} lang={lang} t={t}
          speak={tts.speak} speakingId={tts.speakingId}
        />
      )}
      {seg === 'faster' && <SpeedView lang={lang} t={t} />}
      {seg === 'phrases' && <PhrasesView lang={lang} t={t} speak={tts.speak} speakingId={tts.speakingId} showToast={showToast} />}
    </div>
  );
}

function SopView({ steps, stepIdx, setStepIdx, lang, t, speak, speakingId }: {
  steps: SopStep[]; stepIdx: number; setStepIdx: (n: number) => void; lang: Lang;
  t: (k: any, v?: any) => string;
  speak: (id: string, text: string, lang?: TtsLang) => void;
  speakingId: string | null;
}) {
  const step = steps[Math.min(stepIdx, steps.length - 1)];
  const totalSec = steps.reduce((a, s) => a + s.target_sec, 0);
  const ttsId = `sop-${step.n}-${lang}`;
  const speaking = speakingId === ttsId;
  // Read the step in the language the worker is reading: Uzbek text in UZ mode, Korean in KO mode.
  const speechText = lang === 'ko'
    ? `${step.title.ko}. ${step.body.ko}`
    : `${step.title.uz}. ${step.body.uz}`;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <span className="t-caption shrink-0 whitespace-nowrap text-ink3">{t('learn.total_time', { n: Math.round(totalSec / 60) })}</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1">
          {steps.map((_, i) => (
            <button
              key={i}
              onClick={() => setStepIdx(i)}
              className="flex h-11 w-11 shrink-0 items-center justify-center px-1.5"
              aria-label={t('learn.step', { n: i + 1 })}
              aria-current={i === stepIdx ? 'step' : undefined}
            >
              <span className={cls('block h-1.5 w-full rounded-full', i === stepIdx ? 'bg-accent' : 'bg-track')} />
            </button>
          ))}
        </div>
      </div>
      <div className="card animate-riseIn p-4 sm:p-5" data-testid="sop-card">
        <div className="mb-2 flex items-start gap-2.5">
          <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-[12px] bg-accent text-[15px] font-bold text-white">{step.n}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <div className="t-micro text-ink3">{t('learn.step', { n: step.n + 1 })}</div>
              <span className="chip shrink-0 whitespace-nowrap bg-accentSoft text-accent">{t('learn.target', { n: step.target_sec })}</span>
            </div>
            <h2 className="mt-1 text-[19px] font-bold leading-tight [overflow-wrap:anywhere]" data-testid="sop-title">{step.title[lang]}</h2>
          </div>
        </div>
        {lang === 'uz' && step.title.ko !== step.title.uz ? <div className="t-caption mb-2 text-ink3" lang="ko">{step.title.ko}</div> : null}
        <p className="t-body pretty text-ink/90">{step.body[lang]}</p>
        {step.warning && (
          <div className="mt-3 flex items-start gap-2 rounded-[14px] border border-bad/30 bg-badSoft p-3 text-[13px] font-semibold text-bad">
            <ShieldAlert size={14} className="mt-0.5 shrink-0" /> {t('learn.warning')}: {step.warning[lang]}
          </div>
        )}
        <div className="mt-4 rounded-[14px] border border-accent/25 bg-accentSoft p-3">
          <div className="t-micro text-accent">{t('learn.pass_criteria')}</div>
          <div className="mt-1 text-[13.5px] font-semibold">{step.pass[lang]}</div>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button
            className="btn-quiet min-w-0 flex-1 whitespace-nowrap !min-h-[46px] !px-3"
            data-testid="sop-prev"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx(Math.max(0, stepIdx - 1))}
          ><ChevronLeft size={14} className="shrink-0" /> {t('learn.prev')}</button>
          <button
            className={cls('btn-quiet shrink-0 !min-h-[46px] !min-w-[44px] !px-3', speaking && 'border-accent bg-accentSoft text-accent')}
            data-testid="sop-tts"
            data-speaking={speaking ? 'true' : 'false'}
            aria-label={speaking ? t('learn.tts_stop') : t('learn.tts')}
            aria-pressed={speaking}
            onClick={() => speak(ttsId, speechText, lang)}
          >
            <CrossfadeIcon on={speaking} from={<Volume2 size={16} />} to={<VolumeX size={16} />} />
          </button>
          <button
            className="btn-primary min-w-0 flex-1 whitespace-nowrap !w-auto !min-h-[46px] !px-3 !text-[14px]"
            data-testid="sop-next"
            disabled={stepIdx >= steps.length - 1}
            onClick={() => setStepIdx(Math.min(steps.length - 1, stepIdx + 1))}
          >{t('learn.next_step')} <ChevronRight size={14} className="shrink-0" /></button>
        </div>
      </div>
    </div>
  );
}

function SpeedView({ lang, t }: { lang: Lang; t: (k: any, v?: any) => string }) {
  return (
    <div className="space-y-5">
      {SPEED_LEVERS.map((l) => (
        <div key={l.n} className="card flex gap-3 p-4 sm:p-5">
          <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-[12px] bg-warn/15 font-bold text-warn">{l.n}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold [overflow-wrap:anywhere]">{l.title[lang]}</h3>
              {l.saved_min > 0 && <span className="chip whitespace-nowrap bg-accentSoft text-accent"><Gauge size={12} /> {t('learn.min_saved', { n: l.saved_min })}</span>}
            </div>
            <p className="t-secondary pretty mt-2 text-ink2">{l.body[lang]}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function PhrasesView({ lang, t, speak, speakingId, showToast }: {
  lang: Lang; t: (k: any, v?: any) => string;
  speak: (id: string, text: string, lang?: TtsLang) => void;
  speakingId: string | null;
  showToast: (s: string) => void;
}) {
  const [cat, setCat] = useState<'all' | 'manager' | 'customer' | 'safety' | 'courtesy'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  const rows = useMemo(() => (cat === 'all' ? PHRASES : PHRASES.filter((p) => p.category === cat)), [cat]);
  const catLabel = (c: string) => c === 'manager' ? t('team.manager') : c === 'customer' ? t('phrase.cat_customer') : c === 'safety' ? t('learn.safety') : t('phrase.cat_courtesy');
  const onCopy = async (id: string, text: string) => {
    await copyText(text);
    setCopiedId(id);
    showToast(t('learn.copied'));
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedId(null), 1600);
  };
  return (
    <div>
      <div className="mb-3 flex gap-1.5 overflow-x-auto scrollbar-none">
        {(['all', 'manager', 'customer', 'safety', 'courtesy'] as const).map((c) => (
          <button key={c} onClick={() => setCat(c)} aria-pressed={cat === c} className={cls('tap min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11.5px] font-bold', cat === c ? 'border-route bg-routeSoft text-route' : 'border-hairline bg-card text-ink2')}>
            {c === 'all' ? t('common.all') : catLabel(c)}
          </button>
        ))}
      </div>
      <div className="space-y-5">
        {rows.map((p) => {
          const speaking = speakingId === p.id;
          const copied = copiedId === p.id;
          return (
            <div key={p.id} className="card p-4 sm:p-5" data-testid="phrase-card">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-bold [overflow-wrap:anywhere]" lang="ko">{p.ko}</div>
                  <div className="t-caption mt-0.5 text-ink3">{p.roman}</div>
                  <div className="mt-2 text-[14px] font-semibold text-route">{p.uz}</div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    className={cls('tap grid h-11 w-11 place-items-center rounded-[11px] bg-inset text-ink2', speaking && 'bg-accentSoft text-accent')}
                    data-testid={`phrase-tts-${p.id}`}
                    data-speaking={speaking ? 'true' : 'false'}
                    aria-label={speaking ? t('learn.tts_stop') : t('learn.tts')}
                    aria-pressed={speaking}
                    onClick={() => speak(p.id, p.ko, 'ko')}
                  >
                    <CrossfadeIcon on={speaking} from={<Volume2 size={14} />} to={<VolumeX size={14} />} />
                  </button>
                  <button
                    className={cls('tap grid h-11 w-11 place-items-center rounded-[11px] bg-inset text-ink2', copied && 'text-accent')}
                    data-testid={`phrase-copy-${p.id}`}
                    aria-label={copied ? t('common.copied') : t('common.copy')}
                    onClick={() => void onCopy(p.id, p.ko)}
                  >
                    <CrossfadeIcon on={copied} from={<Copy size={14} />} to={<Check size={14} />} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
