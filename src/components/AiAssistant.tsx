import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Camera, FileUp, Paperclip, Send, Sparkles, Trash2, X } from 'lucide-react';
import { useApp } from '../lib/store';
import { Sheet } from './ui';
import { aiChatApi, aiExtractApi, teamApi, mergeApi } from '../lib/api';
import type { ParsedJob } from '../shared/types';
import { WorkerPickChip } from './WorkerBadge';
import { cls } from '../lib/utils';

interface AiMsg { id: string; role: 'user' | 'assistant'; text: string; meta?: string; }

interface ExtractCar { floor: string; pillar: string; plate: string | null; model_text?: string | null; tags?: string[]; note_original?: string | null }
interface ExtractResult { source: string; cars: ExtractCar[]; preview?: string; message?: string }

let seq = 0;
const nid = () => `m${Date.now()}_${seq++}`;

/** Downscale big phone photos to a crisp <=1600px JPEG so iPhone camera uploads stay fast and under the 8 MB limit. */
async function prepareUpload(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1 && file.size <= 6 * 1024 * 1024) return file;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob((b) => res(b), 'image/jpeg', 0.86));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

/** Floating NightOps AI — available on every tab for both Worker and Manager. */
export function AiAssistant() {
  const { t, lang, session, viewRole, shift, mergeDispatch, refresh, showToast, online } = useApp();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AiMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [extract, setExtract] = useState<ExtractResult | null>(null);
  const [workers, setWorkers] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [assignee, setAssignee] = useState<string>('');
  const [adding, setAdding] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const isManager = viewRole === 'manager';

  // Persist the chat per operational session
  const storageKey = session ? `np.ai.${session.id}` : '';
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = sessionStorage.getItem(storageKey);
      setMessages(raw ? JSON.parse(raw) : []);
    } catch { setMessages([]); }
  }, [storageKey]);
  useEffect(() => {
    if (!storageKey) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-30))); } catch { /* ignore */ }
  }, [messages, storageKey]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [messages.length, busy, extract]);

  // Manager: fetch named workers for 1-tap assignment
  useEffect(() => {
    if (!open || !isManager || !session || session.token === 'local') return;
    (async () => {
      try {
        const data = await teamApi(session.token);
        const list = (data?.members || []).filter((m: any) => m.role === 'worker' || (data?.members || []).length === 1);
        setWorkers(list.map((m: any) => ({ id: m.id, name: m.name, role: m.role })));
      } catch { /* ignore */ }
    })();
  }, [open, isManager, session]);

  const quick = useMemo(() => (isManager
    ? [t('ai.q_summary'), t('ai.q_slow'), t('ai.q_lastweek'), t('ai.q_notice')]
    : [t('ai.q_next'), t('ai.q_remaining'), t('ai.q_lastweek'), t('ai.q_reroute')]), [isManager, t]);

  const send = async (text?: string) => {
    const msg = (text ?? input).trim();
    if (!msg || busy || !session) return;
    setInput('');
    setMessages((m) => [...m, { id: nid(), role: 'user', text: msg }]);
    setBusy(true);
    try {
      // If a photo/file was just read, carry its summary along so the AI can answer questions about it.
      const attached = extract?.cars?.length
        ? `[Biriktirilgan roʻyxat: ${extract.cars.map((c) => `${c.floor} ${c.pillar} ${c.plate || ''}`.trim()).join(', ')}]`
        : extract?.preview ? `[Biriktirilgan fayl: ${extract.preview.replace(/\s+/g, ' ').slice(0, 200)}]` : '';
      const payloadMessage = attached ? `${msg}\n${attached}` : msg;
      const res = await aiChatApi(session.token, { message: payloadMessage, lang, role: viewRole });
      let meta: string | undefined;
      if (res.action && res.action.type === 'reroute') {
        if (res.action.applied) {
          meta = t('ai.rerouted', { n: res.action.moved || 0 });
          showToast(meta);
          await refresh();
        } else {
          meta = t('ai.reroute_failed');
        }
      }
      if (res.fallback === false) meta = meta ? `${meta} · ${res.model}` : res.model;
      setMessages((m) => [...m, { id: nid(), role: 'assistant', text: res.reply || t('ai.error'), meta }]);
    } catch (e: any) {
      const errText = e?.message || t('ai.error');
      setMessages((m) => [...m, { id: nid(), role: 'assistant', text: `${t('ai.error')}${online ? '' : ' 📴'}` }]);
      void errText;
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async (file: File | null) => {
    if (!file || !session || attaching) return;
    setAttaching(true);
    setExtract(null);
    try {
      const prepared = await prepareUpload(file);
      const form = new FormData();
      form.append('file', prepared, prepared.name);
      form.append('lang', lang);
      const res = await aiExtractApi(session.token, form);
      setExtract({ source: res.source, cars: res.cars || [], preview: res.preview, message: res.message });
      if (!res.cars?.length && res.message) {
        setMessages((m) => [...m, { id: nid(), role: 'assistant', text: res.message! }]);
      }
    } catch (e: any) {
      showToast(e?.message || t('ai.extract_failed'));
    } finally {
      setAttaching(false);
      if (fileRef.current) fileRef.current.value = '';
      if (cameraRef.current) cameraRef.current.value = '';
    }
  };

  const addExtracted = async () => {
    const cars = extract?.cars || [];
    if (!cars.length || adding) return;
    setAdding(true);
    try {
      const lines = cars.map((c) => {
        const floor = /^B\d$/.test(c.floor) ? `${c.floor.replace('B', '')}층` : c.floor;
        const parts = [floor, c.pillar, c.plate || '', c.note_original || (c.tags || []).join(' ')].filter(Boolean);
        return parts.join(' ');
      }).join('\n');
      if (shift?.id) {
        const res = await mergeDispatch(shift.id, lines, assignee || null);
        if (res.added_count > 0) {
          showToast(t('ai.extract_added', { n: res.added_count }));
          setMessages((m) => [...m, { id: nid(), role: 'assistant', text: t('ai.extract_added', { n: res.added_count }) }]);
          setExtract(null);
        } else {
          showToast(t('merge.none'));
        }
      } else {
        // No active shift yet: build the route through the dispatch save path
        showToast(t('ai.extract_no_shift'));
      }
    } catch (e: any) {
      showToast(e?.message || t('ai.extract_failed'));
    } finally {
      setAdding(false);
    }
  };

  if (!session) return null;

  return (
    <>
      {/* floating button — bottom-right above the dock */}
      <button
        type="button"
        data-testid="ai-fab"
        aria-label={t('ai.fab')}
        onClick={() => setOpen(true)}
        className="fixed right-3 z-[60] inline-flex h-12 items-center gap-1.5 rounded-full border border-accent/45 bg-card/95 pl-3 pr-3.5 text-[12.5px] font-extrabold text-ink shadow-pill backdrop-blur-xl transition active:scale-95"
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }}
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-white shadow-[0_4px_14px_-4px_rgba(16,229,163,.8)]"><Sparkles size={14} /></span>
        <span>AI</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={<span className="inline-flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-white"><Bot size={15} /></span> {t('ai.title')}</span>} maxW="max-w-xl">
        <div className="flex flex-col" data-testid="ai-panel">
          <div className="t-caption -mt-2 mb-2 flex items-center justify-between gap-2 text-ink2">
            <span>{isManager ? t('ai.sub_manager') : t('ai.sub_worker')}</span>
            {messages.length > 0 && (
              <button type="button" className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-ink3 underline" data-testid="ai-clear" onClick={() => setMessages([])}>
                <Trash2 size={12} /> {t('ai.clear')}
              </button>
            )}
          </div>

          {/* messages */}
          <div ref={scrollRef} className="mb-2 max-h-[44vh] min-h-[180px] space-y-2 overflow-y-auto rounded-[14px] border border-hairline bg-inset p-3 scrollbar-none" data-testid="ai-messages">
            {messages.length === 0 ? (
              <div className="px-1 py-3 text-[13px] leading-relaxed text-ink2">
                <div className="mb-2 inline-flex items-center gap-1.5 font-extrabold text-accent"><Sparkles size={14} /> {t('ai.title')}</div>
                <p className="pretty">{isManager ? t('ai.welcome_manager') : t('ai.welcome_worker')}</p>
              </div>
            ) : messages.map((m) => (
              <div key={m.id} className={cls('max-w-[92%] whitespace-pre-wrap rounded-[15px] px-3 py-2 text-[13.5px] leading-relaxed', m.role === 'user' ? 'ml-auto rounded-br-sm bg-accent text-white font-semibold' : 'rounded-bl-sm bg-card text-ink border border-hairline')} data-testid={`ai-msg-${m.role}`}>
                {m.text}
                {m.meta ? <div className="mt-1 text-[10.5px] font-bold text-accent">{m.meta}</div> : null}
              </div>
            ))}
            {busy && (
              <div className="inline-flex items-center gap-2 rounded-[15px] rounded-bl-sm border border-hairline bg-card px-3 py-2 text-[12.5px] font-semibold text-ink2" data-testid="ai-thinking">
                <span className="inline-flex gap-1">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent" style={{ animationDelay: '0ms' }} />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent" style={{ animationDelay: '120ms' }} />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent" style={{ animationDelay: '240ms' }} />
                </span>
                {t('ai.thinking')}
              </div>
            )}
            {attaching && (
              <div className="inline-flex items-center gap-2 rounded-[15px] border border-hairline bg-card px-3 py-2 text-[12.5px] font-semibold text-ink2" data-testid="ai-attaching">
                <Paperclip size={13} className="animate-pulse" /> {t('ai.attaching')}
              </div>
            )}
          </div>

          {/* extracted cars card */}
          {extract && (
            <div className="mb-3 rounded-[14px] border border-accent/40 bg-accentSoft/70 p-4 animate-riseIn" data-testid="ai-extract-card">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13px] font-extrabold text-accent">📄 {extract.cars.length ? `${t('ai.extract_title')} · ${extract.cars.length}` : t('ai.title')}</div>
                <button type="button" className="tap grid h-7 w-7 place-items-center rounded-full bg-card text-ink2" onClick={() => setExtract(null)} aria-label="close"><X size={13} /></button>
              </div>
              {extract.cars.length === 0 ? (
                <p className="mt-1.5 text-[12px] text-ink2">{extract.message || t('ai.extract_empty')}</p>
              ) : (
                <>
                  <div className="mt-2 max-h-[130px] space-y-1 overflow-y-auto scrollbar-none">
                    {extract.cars.map((c, i) => (
                      <div key={i} className="flex items-center gap-2 rounded-[10px] bg-card px-2.5 py-1.5 text-[12px] font-bold">
                        <span className="num text-route">{c.floor} · {c.pillar}</span>
                        <span className="num">{c.plate || '—'}</span>
                        {c.model_text ? <span className="truncate text-ink2">{c.model_text}</span> : null}
                        <span className="ml-auto truncate text-[10.5px] text-ink3">{c.note_original || (c.tags || []).join(' ')}</span>
                      </div>
                    ))}
                  </div>
                  {isManager && (
                    <div className="mt-2">
                      <div className="t-micro mb-2 text-ink3">{t('team.assign')}</div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => setAssignee('')} className={cls('tap inline-flex min-h-[34px] items-center rounded-full border px-2.5 text-[11.5px] font-bold', !assignee ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')} data-testid="ai-extract-unassigned">
                          {t('team.assign_unassigned')}
                        </button>
                        {workers.map((w) => (
                          <WorkerPickChip key={w.id} name={w.name} seed={w.id} selected={assignee === w.id} onClick={() => setAssignee(w.id)} testid={`ai-extract-worker-${w.id}`} />
                        ))}
                      </div>
                    </div>
                  )}
                  {shift && (
                    <button type="button" className="btn-primary mt-2 w-full !min-h-[46px] whitespace-nowrap text-[14px]" data-testid="ai-extract-add" onClick={addExtracted} disabled={adding}>
                      <Sparkles size={15} className="shrink-0" /> {adding ? t('common.loading') : (isManager ? t('ai.extract_add') : t('ai.extract_add_worker'))}
                    </button>
                  )}
                  {!shift && <p className="t-caption mt-1.5 text-ink3">{t('ai.extract_no_shift')}</p>}
                </>
              )}
            </div>
          )}

          {/* quick prompts */}
          <div className="mb-3 flex gap-2 overflow-x-auto pb-0.5 scrollbar-none" data-testid="ai-quick">
            {quick.map((q) => (
              <button key={q} type="button" onClick={() => void send(q)} disabled={busy} className="tap shrink-0 rounded-full border border-hairline bg-card px-3 py-1.5 text-[11.5px] font-bold text-ink2 disabled:opacity-50">
                {q}
              </button>
            ))}
          </div>

          {/* composer — camera + file upload available to BOTH workers and managers */}
          <div className="flex items-end gap-2">
            <button
              type="button"
              className="tap grid h-11 w-11 shrink-0 place-items-center rounded-[14px] border border-hairline bg-card text-ink2"
              aria-label={t('ai.camera')}
              data-testid="ai-camera"
              onClick={() => cameraRef.current?.click()}
              disabled={attaching}
            >
              <Camera size={17} />
            </button>
            <button
              type="button"
              className="tap grid h-11 w-11 shrink-0 place-items-center rounded-[14px] border border-hairline bg-card text-ink2"
              aria-label={t('ai.attach')}
              data-testid="ai-attach"
              onClick={() => fileRef.current?.click()}
              disabled={attaching}
            >
              <FileUp size={17} />
            </button>
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              data-testid="ai-camera-input"
              onChange={(e) => void pickFile(e.target.files?.[0] ?? null)}
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/*,.png,.jpg,.jpeg,.xlsx,.csv,.pdf,.txt"
              className="hidden"
              data-testid="ai-attach-input"
              onChange={(e) => void pickFile(e.target.files?.[0] ?? null)}
            />
            <input
              className="field min-h-[44px] min-w-0 flex-1 text-[14px]"
              data-testid="ai-input"
              placeholder={t('ai.placeholder')}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
              disabled={busy}
            />
            <button
              type="button"
              className="btn-primary !min-h-[44px] !w-auto shrink-0 !px-3.5 text-[13.5px]"
              data-testid="ai-send"
              onClick={() => void send()}
              disabled={busy || !input.trim()}
            >
              <Send size={15} />
            </button>
          </div>
          <p className="t-caption mt-1.5 text-center text-ink3">{t('ai.footer')}</p>
        </div>
      </Sheet>
    </>
  );
}
