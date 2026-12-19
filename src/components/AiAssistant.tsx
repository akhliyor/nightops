import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Camera, Check, Clock3, FileText, FileUp, History, MessageSquarePlus, Paperclip, Plus, Send, Trash2, X } from 'lucide-react';
import { useApp } from '../lib/store';
import { Sheet, Spinner } from './ui';
import { aiChatApi, aiConversationApi, aiConversationsApi, aiExtractApi, teamApi, type AiChatAction, type AiConversationRow } from '../lib/api';
import { WorkerPickChip } from './WorkerBadge';
import { cls, fmtClock } from '../lib/utils';

// Motion respects prefers-reduced-motion (global rule in styles.css).
interface AiMsg {
  id: string; role: 'user' | 'assistant'; text: string; meta?: string;
  image?: string;                       // data URL thumbnail for the user's photo
  action?: AiChatAction;
  actionState?: { savedMemory?: boolean; addedShift?: boolean; busy?: 'memory' | 'shift' | null };
}

interface ExtractCar { floor: string; pillar: string; plate: string | null; model_text?: string | null; tags?: string[]; note_original?: string | null }
interface ExtractResult { source: string; cars: ExtractCar[]; preview?: string; message?: string }
interface PendingImage { dataUrl: string; mime: string; name: string }

let seq = 0;
const nid = () => `m${Date.now()}_${seq++}`;

/** Downscale big phone photos to a crisp <=1600px JPEG so iPhone camera uploads stay fast and under the limit. */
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

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('read_failed'));
    r.readAsDataURL(file);
  });
}

function dataUrlToFile(dataUrl: string, name: string): File {
  const [head, b64] = dataUrl.split(',');
  const mime = (head.match(/data:([^;]+);/) || [])[1] || 'image/jpeg';
  const bin = atob(b64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name || 'photo.jpg', { type: mime });
}

/** Floating NightOps AI — photo + prompt, Car Memory / shift actions, chat history (Worker & Manager). */
export function AiAssistant() {
  const { t, lang, session, viewRole, shift, mergeDispatch, saveVehicle, refresh, showToast, online } = useApp();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AiMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [pendingImage, setPendingImage] = useState<PendingImage | null>(null);
  const [extract, setExtract] = useState<ExtractResult | null>(null);
  const [workers, setWorkers] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [assignee, setAssignee] = useState<string>('');
  const [adding, setAdding] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<AiConversationRow[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingConv, setLoadingConv] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const isManager = viewRole === 'manager';

  // Local cache key (demo / offline fallback); server D1 history is the source of truth for signed-in sessions.
  const storageKey = session ? `np.ai.v2.${session.id}.${viewRole}` : '';

  const loadConversations = useCallback(async () => {
    if (!session || session.token === 'local') return;
    setLoadingChats(true);
    try {
      const res = await aiConversationsApi(session.token, viewRole);
      setConversations(Array.isArray(res?.conversations) ? res.conversations : []);
    } catch { /* offline: keep whatever is shown */ } finally { setLoadingChats(false); }
  }, [session, viewRole]);

  useEffect(() => {
    if (!storageKey) return;
    // Server D1 history is the source of truth; only offline-local sessions rehydrate from sessionStorage.
    if (session?.token !== 'local') { setMessages([]); return; }
    try {
      const raw = sessionStorage.getItem(`${storageKey}.${conversationId || 'new'}`);
      setMessages(raw ? JSON.parse(raw) : []);
    } catch { setMessages([]); }
  }, [storageKey, conversationId, session?.token]);

  useEffect(() => {
    if (!storageKey) return;
    try { sessionStorage.setItem(`${storageKey}.${conversationId || 'new'}`, JSON.stringify(messages.slice(-30))); } catch { /* ignore */ }
  }, [messages, storageKey, conversationId]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [messages.length, busy, extract, pendingImage]);

  // Refresh history + workers whenever the panel opens or the role changes.
  useEffect(() => {
    if (!open) return;
    void loadConversations();
    if (!isManager || !session || session.token === 'local') return;
    (async () => {
      try {
        const data = await teamApi(session.token);
        const list = (data?.members || []).filter((m: any) => m.role === 'worker' || (data?.members || []).length === 1);
        setWorkers(list.map((m: any) => ({ id: m.id, name: m.name, role: m.role })));
      } catch { /* ignore */ }
    })();
  }, [open, isManager, session, viewRole, loadConversations]);

  const quick = useMemo(() => (isManager
    ? [t('ai.q_summary'), t('ai.q_slow'), t('ai.q_lastweek'), t('ai.q_notice')]
    : [t('ai.q_next'), t('ai.q_remaining'), t('ai.q_lastweek'), t('ai.q_reroute')]), [isManager, t]);

  const newChat = () => {
    try { if (storageKey) sessionStorage.removeItem(`${storageKey}.new`); } catch { /* ignore */ }
    setConversationId(null);
    setMessages([]);
    setExtract(null);
    setPendingImage(null);
    setInput('');
    setHistoryOpen(false);
  };

  const openConversation = async (id: string) => {
    if (!session || session.token === 'local') return;
    setLoadingConv(id);
    try {
      const res = await aiConversationApi(session.token, id);
      setConversationId(id);
      setMessages((res.messages || []).map((m) => ({ id: m.id, role: m.role, text: m.content })));
      setExtract(null);
      setPendingImage(null);
      setHistoryOpen(false);
    } catch (e: any) {
      showToast(e?.message || t('ai.error'));
    } finally { setLoadingConv(null); }
  };

  const send = async (text?: string) => {
    const msg = (text ?? input).trim();
    const img = pendingImage;
    if ((!msg && !img) || busy || !session) return;
    const finalMsg = msg || (img ? t('ai.photo_prompt_default') : '');
    const userMsgId = nid();
    setInput('');
    setPendingImage(null);
    setMessages((m) => [...m, { id: userMsgId, role: 'user', text: finalMsg, image: img?.dataUrl }]);
    setBusy(true);
    try {
      // If a file list was just extracted, carry its summary along so the AI can answer questions about it.
      const attached = extract?.cars?.length
        ? `[Biriktirilgan roʻyxat: ${extract.cars.map((c) => `${c.floor} ${c.pillar} ${c.plate || ''}`.trim()).join(', ')}]`
        : extract?.preview ? `[Biriktirilgan fayl: ${extract.preview.replace(/\s+/g, ' ').slice(0, 200)}]` : '';
      const payloadMessage = attached ? `${finalMsg}\n${attached}` : finalMsg;
      const res = await aiChatApi(session.token, {
        message: payloadMessage, lang, role: viewRole,
        conversation_id: conversationId || undefined,
        image_data: img?.dataUrl, image_mime: img?.mime,
      });
      if (res.conversation_id) {
        setConversationId(res.conversation_id);
        void loadConversations();
      }
      let meta: string | undefined;
      if (res.action && res.action.type === 'reroute') {
        if (res.action.applied) {
          meta = t('ai.rerouted', { n: res.action.moved || 0 });
          showToast(meta);
          await refresh();
        } else {
          meta = t('ai.reroute_failed');
        }
      } else if (res.action && res.action.type === 'save_car') {
        meta = t('ai.action_card');
      }
      if (res.fallback === false && res.model && !res.action) meta = meta ? `${meta} · ${res.model}` : res.model;
      setMessages((m) => [...m, {
        id: nid(), role: 'assistant', text: res.reply || t('ai.error'), meta,
        action: res.action && res.action.type === 'save_car' ? res.action : undefined,
        actionState: res.action && res.action.type === 'save_car' ? {} : undefined,
      }]);
      setExtract(null);
    } catch (e: any) {
      setMessages((m) => [...m, { id: nid(), role: 'assistant', text: `${t('ai.error')}${online ? '' : ` · ${t('common.offline')}`}` }]);
    } finally {
      setBusy(false);
    }
  };

  const patchMsg = (id: string, patch: Partial<AiMsg> & { actionState?: AiMsg['actionState'] }) => {
    setMessages((list) => list.map((m) => (m.id === id ? { ...m, ...patch, actionState: { ...m.actionState, ...patch.actionState } } : m)));
  };

  const saveToMemory = async (m: AiMsg) => {
    if (!m.action || m.action.type !== 'save_car' || !m.action.vehicle?.plate) return;
    const v = m.action.vehicle;
    patchMsg(m.id, { actionState: { busy: 'memory' } });
    try {
      await saveVehicle({
        plate_display: v.plate, plate_key: v.plate,
        model: v.model || '', color: v.color || '',
        size_class: v.size_class || 'sedan', notes: v.notes || '',
      });
      patchMsg(m.id, { actionState: { savedMemory: true, busy: null } });
      showToast(t('ai.save_memory_done'));
    } catch (e: any) {
      patchMsg(m.id, { actionState: { busy: null } });
      showToast(e?.message || t('ai.error'));
    }
  };

  const addToShift = async (m: AiMsg) => {
    if (!m.action || m.action.type !== 'save_car') return;
    const c = m.action.car;
    if (!c.floor || !c.pillar) return;
    if (!shift?.id) { showToast(t('ai.extract_no_shift')); return; }
    patchMsg(m.id, { actionState: { busy: 'shift' } });
    try {
      const floorNum = c.floor.replace(/[^0-9]/g, '');
      const line = [
        `${floorNum}층`, c.pillar, c.plate || '',
        c.note_original || '', m.action.vehicle?.model ? `= ${m.action.vehicle.model}` : (c.model_text ? `= ${c.model_text}` : ''),
      ].filter(Boolean).join(' ');
      const res = await mergeDispatch(shift.id, line, null);
      if (res.added_count > 0) {
        patchMsg(m.id, { actionState: { addedShift: true, busy: null } });
        showToast(t('ai.add_shift_done'));
      } else {
        patchMsg(m.id, { actionState: { busy: null } });
        showToast(t('merge.none'));
      }
    } catch (e: any) {
      patchMsg(m.id, { actionState: { busy: null } });
      showToast(e?.message || t('ai.error'));
    }
  };

  /** Non-image files (XLSX / CSV / PDF / TXT) go to the list extractor. */
  const extractFile = async (file: File | null) => {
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

  /** Any image (car photo, plate, pillar, dispatch note, wall map) → attach to the chat composer with an optional prompt. */
  const pickAnyFile = async (file: File | null) => {
    if (!file || !session) return;
    if (file.type.startsWith('image/')) {
      setAttaching(true);
      try {
        const prepared = await prepareUpload(file);
        const dataUrl = await fileToDataUrl(prepared);
        setPendingImage({ dataUrl, mime: prepared.type || 'image/jpeg', name: prepared.name || 'photo.jpg' });
      } catch {
        showToast(t('ai.extract_failed'));
      } finally {
        setAttaching(false);
        if (fileRef.current) fileRef.current.value = '';
        if (cameraRef.current) cameraRef.current.value = '';
      }
      return;
    }
    await extractFile(file);
  };

  const extractPendingToCars = async () => {
    if (!pendingImage) return;
    const f = dataUrlToFile(pendingImage.dataUrl, pendingImage.name);
    await extractFile(f);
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
        showToast(t('ai.extract_no_shift'));
      }
    } catch (e: any) {
      showToast(e?.message || t('ai.extract_failed'));
    } finally { setAdding(false); }
  };

  const sizeLabel = (s: string) => (s === 'small' ? (lang === 'ko' ? '경차·소형' : 'Kichik') : s === 'suv' ? (lang === 'ko' ? 'SUV·대형' : 'SUV') : (lang === 'ko' ? '세단' : 'Sedan'));

  if (!session) return null;

  return (
    <>
      {/* floating button — bottom-right above the dock */}
      <button
        type="button"
        data-testid="ai-fab"
        aria-label={t('ai.fab')}
        onClick={() => setOpen(true)}
        className="fixed right-3 z-[60] inline-flex h-12 items-center gap-1.5 rounded-full border border-accent/45 bg-card/95 pl-3 pr-3.5 text-[12.5px] font-bold text-ink shadow-pill transition active:scale-95"
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }}
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-white"><Bot size={14} /></span>
        <span>AI</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={<span className="inline-flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-white"><Bot size={14} /></span> {t('ai.title')}</span>} maxW="max-w-xl">
        <div className="flex flex-col" data-testid="ai-panel">
          {/* chat toolbar — + New chat / Recent chats */}
          <div className="-mt-2 mb-2 flex items-center gap-2">
            <button
              type="button"
              data-testid="ai-new-chat"
              onClick={newChat}
              className="tap inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-accent/40 bg-accentSoft px-3 text-[12px] font-bold text-accent"
            >
              <Plus size={12} /> {t('ai.new_chat')}
            </button>
            <button
              type="button"
              data-testid="ai-history-toggle"
              onClick={() => { setHistoryOpen((v) => !v); if (!historyOpen) void loadConversations(); }}
              aria-expanded={historyOpen}
              className="tap inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-hairline bg-card px-3 text-[12px] font-bold text-ink2"
            >
              <History size={12} /> {t('ai.recent_chats')}
            </button>
            <span className="t-caption ml-auto truncate text-ink3">{isManager ? t('ai.sub_manager') : t('ai.sub_worker')}</span>
          </div>

          {/* recent chats list */}
          {historyOpen && (
            <div className="mb-2 max-h-[210px] overflow-y-auto rounded-[14px] border border-hairline bg-card p-1.5 scrollbar-none" data-testid="ai-history-list">
              {loadingChats && conversations.length === 0 ? (
                <div className="flex items-center gap-2 px-2 py-3 text-[12px] text-ink2"><Spinner size={12} /> {t('ai.loading_chats')}</div>
              ) : conversations.length === 0 ? (
                <p className="px-2 py-3 text-[12px] text-ink3">{t('ai.no_chats')}</p>
              ) : conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`ai-history-item-${c.id}`}
                  onClick={() => void openConversation(c.id)}
                  className={cls('flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left', c.id === conversationId ? 'bg-accentSoft text-accent' : 'text-ink hover:bg-inset')}
                >
                  <Clock3 size={12} className="shrink-0 text-ink3" />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{c.title}</span>
                  <span className="num t-caption shrink-0 text-ink3">{fmtClock(c.updated_at)}</span>
                  {loadingConv === c.id ? <Spinner size={12} /> : null}
                </button>
              ))}
            </div>
          )}

          {/* messages */}
          <div ref={scrollRef} className="mb-2 max-h-[42vh] min-h-[170px] space-y-2 overflow-y-auto rounded-[14px] border border-hairline bg-inset p-3 scrollbar-none" data-testid="ai-messages">
            {messages.length === 0 ? (
              <div className="px-1 py-3 text-[13px] leading-relaxed text-ink2">
                <div className="mb-2 inline-flex items-center gap-1.5 font-bold text-accent"><Bot size={14} /> {t('ai.title')}</div>
                <p className="pretty">{isManager ? t('ai.welcome_manager') : t('ai.welcome_worker')}</p>
              </div>
            ) : messages.map((m) => (
              <div key={m.id} data-testid={`ai-msg-${m.role}`}>
                <div className={cls('max-w-[92%] whitespace-pre-wrap rounded-[15px] px-3 py-2 text-[13.5px] leading-relaxed', m.role === 'user' ? 'ml-auto rounded-br-sm bg-accent font-semibold text-white' : 'rounded-bl-sm border border-hairline bg-card text-ink')}>
                  {m.image ? <img src={m.image} alt={t('ai.photo_attached')} width={160} height={120} className="mb-1.5 h-auto w-[160px] rounded-[10px] object-cover" /> : null}
                  {m.text}
                  {m.meta ? <div className="mt-1 text-[10.5px] font-bold text-accent">{m.meta}</div> : null}
                </div>
                {/* Structured car card → 1-tap Save to Car Memory / Add to Shift */}
                {m.role === 'assistant' && m.action?.type === 'save_car' && (
                  <div className="mt-1.5 max-w-[92%] rounded-[14px] border border-accent/35 bg-card p-3" data-testid="ai-car-action">
                    <div className="text-[11px] font-semibold text-accent">{t('ai.action_card')}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="num text-[22px] font-bold" data-testid="ai-car-plate">{m.action.vehicle?.plate || m.action.car.plate || '—'}</span>
                      {(m.action.vehicle?.model || m.action.car.model_text) ? <span className="chip chip-grey">{m.action.vehicle?.model || m.action.car.model_text}</span> : null}
                      {m.action.vehicle?.color ? <span className="chip chip-grey">{m.action.vehicle.color}</span> : null}
                      {m.action.vehicle?.size_class ? <span className="chip chip-grey">{sizeLabel(m.action.vehicle.size_class)}</span> : null}
                      {m.action.car.floor || m.action.car.pillar ? (
                        <span className="num chip bg-routeSoft text-route" data-testid="ai-car-location">{[m.action.car.floor, m.action.car.pillar].filter(Boolean).join(' · ')}</span>
                      ) : null}
                    </div>
                    {(m.action.vehicle?.notes || m.action.car.note_original) ? (
                      <p className="t-caption mt-1 text-ink2">{m.action.vehicle?.notes || m.action.car.note_original}</p>
                    ) : null}
                    <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        data-testid="ai-action-save-memory"
                        disabled={!m.action.vehicle?.plate || !!m.actionState?.savedMemory || !!m.actionState?.busy}
                        onClick={() => void saveToMemory(m)}
                        className="btn-primary !min-h-[44px] flex-1 !px-3 !text-[12.5px] disabled:opacity-60"
                      >
                        {m.actionState?.busy === 'memory' ? <Spinner size={14} /> : m.actionState?.savedMemory ? <Check size={14} /> : null}
                        {m.actionState?.savedMemory ? t('ai.save_memory_done') : t('ai.save_memory')}
                      </button>
                      <button
                        type="button"
                        data-testid="ai-action-add-shift"
                        disabled={!m.action.car.floor || !m.action.car.pillar || !!m.actionState?.addedShift || !!m.actionState?.busy}
                        onClick={() => void addToShift(m)}
                        className="btn-quiet !min-h-[44px] flex-1 !px-3 !text-[12.5px] disabled:opacity-60"
                      >
                        {m.actionState?.busy === 'shift' ? <Spinner size={14} /> : m.actionState?.addedShift ? <Check size={14} /> : null}
                        {m.actionState?.addedShift ? t('ai.add_shift_done') : t('ai.add_shift')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="inline-flex items-center gap-2 rounded-[15px] rounded-bl-sm border border-hairline bg-card px-3 py-2 text-[12.5px] font-semibold text-ink2" data-testid="ai-thinking">
                <Spinner size={14} /> {t('ai.thinking')}
              </div>
            )}
            {attaching && (
              <div className="inline-flex items-center gap-2 rounded-[15px] border border-hairline bg-card px-3 py-2 text-[12.5px] font-semibold text-ink2" data-testid="ai-attaching">
                <Paperclip size={12} /> {t('ai.attaching')}
              </div>
            )}
          </div>

          {/* extracted list card (files / “extract from photo”) */}
          {extract && (
            <div className="mb-3 rounded-[14px] border border-accent/40 bg-accentSoft/70 p-4 animate-riseIn" data-testid="ai-extract-card">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[13px] font-bold text-accent"><FileText size={14} /> {extract.cars.length ? `${t('ai.extract_title')} · ${extract.cars.length}` : t('ai.title')}</div>
                <button type="button" className="tap grid h-11 w-11 place-items-center rounded-full bg-card text-ink2" onClick={() => setExtract(null)} aria-label={t('common.close')}><X size={14} /></button>
              </div>
              {extract.cars.length === 0 ? (
                <p className="mt-1.5 text-[12px] text-ink2">{extract.message || t('ai.extract_empty')}</p>
              ) : (
                <>
                  <div className="mt-2 max-h-[130px] space-y-1 overflow-y-auto scrollbar-none">
                    {extract.cars.map((c, i) => (
                      <div key={i} className="flex items-center gap-2 rounded-[10px] bg-card px-2.5 py-1.5 text-[12px] font-semibold">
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
                        <button type="button" onClick={() => setAssignee('')} className={cls('tap inline-flex min-h-[44px] items-center rounded-full border px-2.5 text-[11.5px] font-bold', !assignee ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')} data-testid="ai-extract-unassigned">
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
                      <Plus size={14} className="shrink-0" /> {adding ? t('common.loading') : (isManager ? t('ai.extract_add') : t('ai.extract_add_worker'))}
                    </button>
                  )}
                  {!shift && <p className="t-caption mt-1.5 text-ink3">{t('ai.extract_no_shift')}</p>}
                </>
              )}
            </div>
          )}

          {/* pending photo attachment — talk about it with any custom prompt */}
          {pendingImage && (
            <div className="mb-2 flex items-center gap-2.5 rounded-[14px] border border-accent/35 bg-accentSoft/70 p-2.5 animate-riseIn" data-testid="ai-photo-preview">
              <img src={pendingImage.dataUrl} alt={t('ai.photo_attached')} width={48} height={48} className="h-12 w-12 shrink-0 rounded-[10px] object-cover" />
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-bold text-ink">{t('ai.photo_attached')}</div>
                <div className="t-caption text-ink2">{t('ai.photo_hint')}</div>
              </div>
              <button
                type="button"
                data-testid="ai-extract-from-photo"
                onClick={() => void extractPendingToCars()}
                className="tap grid h-11 w-11 shrink-0 place-items-center rounded-[11px] border border-hairline bg-card text-ink2"
                aria-label={t('ai.extract_from_photo')}
                title={t('ai.extract_from_photo')}
              >
                <FileText size={16} />
              </button>
              <button
                type="button"
                data-testid="ai-photo-remove"
                onClick={() => setPendingImage(null)}
                className="tap grid h-11 w-11 shrink-0 place-items-center rounded-[11px] border border-hairline bg-card text-ink2"
                aria-label={t('ai.remove_photo')}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {/* quick prompts (new chat only) */}
          {messages.length === 0 && (
            <div className="mb-3 flex gap-2 overflow-x-auto pb-0.5 scrollbar-none" data-testid="ai-quick">
              {quick.map((q) => (
                <button key={q} type="button" onClick={() => void send(q)} disabled={busy} className="tap min-h-[44px] shrink-0 rounded-full border border-hairline bg-card px-3 py-1.5 text-[11.5px] font-bold text-ink2 disabled:opacity-50">
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* composer — camera + file upload for BOTH workers and managers; images attach to the prompt */}
          <div className="flex items-end gap-2">
            <button
              type="button"
              className="tap grid h-11 w-11 shrink-0 place-items-center rounded-[14px] border border-hairline bg-card text-ink2"
              aria-label={t('ai.camera')}
              data-testid="ai-camera"
              onClick={() => cameraRef.current?.click()}
              disabled={attaching}
            >
              <Camera size={16} />
            </button>
            <button
              type="button"
              className="tap grid h-11 w-11 shrink-0 place-items-center rounded-[14px] border border-hairline bg-card text-ink2"
              aria-label={t('ai.attach')}
              data-testid="ai-attach"
              onClick={() => fileRef.current?.click()}
              disabled={attaching}
            >
              <FileUp size={16} />
            </button>
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              data-testid="ai-camera-input"
              onChange={(e) => void pickAnyFile(e.target.files?.[0] ?? null)}
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/*,.png,.jpg,.jpeg,.xlsx,.csv,.pdf,.txt"
              className="hidden"
              data-testid="ai-attach-input"
              onChange={(e) => void pickAnyFile(e.target.files?.[0] ?? null)}
            />
            <input
              className="field min-h-[44px] min-w-0 flex-1"
              data-testid="ai-input"
              aria-label={t('ai.placeholder')}
              placeholder={pendingImage ? t('ai.photo_prompt_default') : t('ai.placeholder')}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
              disabled={busy}
            />
            <button
              type="button"
              className="btn-primary !min-h-[44px] !w-auto shrink-0 !min-w-[44px] !px-3.5 text-[13.5px]"
              data-testid="ai-send"
              aria-label={t('ai.send')}
              onClick={() => void send()}
              disabled={busy || (!input.trim() && !pendingImage)}
            >
              <Send size={14} />
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <p className="t-caption text-ink3">{t('ai.footer')}</p>
            {messages.length > 0 && (
              <button type="button" className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[11px] font-bold text-ink3 underline" data-testid="ai-clear" onClick={newChat}>
                <Trash2 size={12} /> {t('ai.new_chat')}
              </button>
            )}
          </div>
        </div>
      </Sheet>
    </>
  );
}
