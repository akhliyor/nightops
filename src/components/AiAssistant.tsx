import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Bot, Camera, Check, Copy, FileText, History, PanelLeft, Paperclip, Plus, SquarePen, Trash2, X } from 'lucide-react';
import { useApp } from '../lib/store';
import { Sheet, Spinner } from './ui';
import { aiChatApi, aiConversationApi, aiConversationDeleteApi, aiConversationsApi, aiExtractApi, teamApi, type AiChatAction, type AiConversationRow } from '../lib/api';
import { WorkerPickChip } from './WorkerBadge';
import { cls, fmtClock, fmtDateLocale } from '../lib/utils';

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

/** Floating NightOps AI — ChatGPT/Claude-style chat sheet: 1-row header, slide-over history drawer, pill composer. */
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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const copyTimer = useRef<number | null>(null);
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

  // Only offline-local sessions rehydrate from sessionStorage. Server D1 history is the source of truth,
  // and server sessions set `messages` explicitly (send / openConversation / newChat) — never wipe on id change.
  useEffect(() => {
    if (!storageKey || session?.token !== 'local') return;
    try {
      const raw = sessionStorage.getItem(`${storageKey}.${conversationId || 'new'}`);
      setMessages(raw ? JSON.parse(raw) : []);
    } catch { setMessages([]); }
  }, [storageKey, conversationId, session?.token]);

  // Switching account or role starts a clean chat surface (conversation history is per role on the server).
  const lastStorageKey = useRef(storageKey);
  useEffect(() => {
    if (lastStorageKey.current === storageKey) return;
    lastStorageKey.current = storageKey;
    setConversationId(null);
    setMessages([]);
    setExtract(null);
    setPendingImage(null);
    setConversations([]);
    setHistoryOpen(false);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey) return;
    try { sessionStorage.setItem(`${storageKey}.${conversationId || 'new'}`, JSON.stringify(messages.slice(-30))); } catch { /* ignore */ }
  }, [messages, storageKey, conversationId]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [messages.length, busy, extract, pendingImage]);

  // Auto-grow the composer textarea up to 4 lines (112px).
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [input, open]);

  useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); }, []);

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
    ? [t('ai.q_summary'), t('ai.q_slow'), t('ai.q_notice')]
    : [t('ai.q_next'), t('ai.q_remaining'), t('ai.q_reroute')]), [isManager, t]);

  const newChat = () => {
    try { if (storageKey) sessionStorage.removeItem(`${storageKey}.new`); } catch { /* ignore */ }
    setConversationId(null);
    setMessages([]);
    setExtract(null);
    setPendingImage(null);
    setInput('');
    setHistoryOpen(false);
  };

  const closePanel = () => { setHistoryOpen(false); setOpen(false); };
  const handleSheetClose = () => { if (historyOpen) { setHistoryOpen(false); return; } setOpen(false); };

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

  /** Optimistic delete: remove the row immediately, restore it only if the server rejects. */
  const deleteConversation = async (c: AiConversationRow) => {
    if (!session) return;
    const prev = conversations;
    setConversations((list) => list.filter((x) => x.id !== c.id));
    if (conversationId === c.id) {
      setConversationId(null);
      setMessages([]);
      setExtract(null);
      setPendingImage(null);
    }
    if (session.token === 'local') return;
    try {
      await aiConversationDeleteApi(session.token, c.id, viewRole);
    } catch (e: any) {
      if (e?.status === 404) return; // already gone on the server — keep the optimistic removal
      setConversations(prev);
      showToast(e?.message || t('ai.error'));
    }
  };

  const copyMessage = async (m: AiMsg) => {
    try {
      await navigator.clipboard.writeText(m.text);
      setCopiedId(m.id);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 1600);
    } catch { /* clipboard unavailable — no-op */ }
  };

  const send = async (text?: string) => {
    const msg = (text ?? input).trim();
    const img = pendingImage;
    if ((!msg && !img) || busy || !session) return;
    const finalMsg = msg || (img ? t('ai.photo_prompt_default') : '');
    const userMsgId = nid();
    const sentAt = Date.now();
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
      const outcomes = Array.isArray(res.actions) ? res.actions : [];
      const appliedOk = outcomes.filter((a) => a.ok);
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
      if (appliedOk.length > 0) {
        if (!meta) meta = t('ai.applied');
        if (res.changed) await refresh();
      }
      setMessages((m) => [...m, {
        id: nid(), role: 'assistant', text: res.reply || t('ai.error'), meta,
        action: res.action && res.action.type === 'save_car' ? res.action : undefined,
        actionState: res.action && res.action.type === 'save_car' ? {} : undefined,
      }]);
      setExtract(null);
    } catch (e: any) {
      // v3.0.14 — the server may have finished the turn and saved the reply even though the phone's
      // connection dropped (basement signal / app suspended). Recover that reply from the conversation.
      let recovered: string | null = null;
      if (session.token !== 'local' && online) {
        for (let attempt = 0; attempt < 4 && !recovered; attempt++) {
          await new Promise((r) => window.setTimeout(r, 1200 + attempt * 900));
          try {
            let cid = conversationId;
            if (!cid) {
              const list = await aiConversationsApi(session.token, viewRole);
              const latest = (list?.conversations || []).find((c) => (c.updated_at || 0) >= sentAt - 5000);
              cid = latest?.id || null;
            }
            if (!cid) continue;
            const conv = await aiConversationApi(session.token, cid);
            const msgs = conv?.messages || [];
            const last = msgs[msgs.length - 1];
            if (last && last.role === 'assistant' && last.created_at >= sentAt - 800) {
              recovered = last.content;
              setConversationId(cid);
              void loadConversations();
            }
          } catch { /* try again */ }
        }
      }
      if (recovered) {
        setMessages((m) => [...m, { id: nid(), role: 'assistant', text: recovered!, meta: t('ai.recovered') }]);
        showToast(t('ai.recovered'));
        await refresh();
      } else {
        // Put the text back so one tap resends it (never lose what he typed).
        setInput((prev) => (prev.trim() ? prev : finalMsg));
        setMessages((m) => [...m, { id: nid(), role: 'assistant', text: `${t('ai.network_error')}${online ? '' : ` · ${t('common.offline')}`}` }]);
      }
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

  // History drawer grouping: Today / Previous 7 days / Older (conversations arrive sorted by updated_at DESC).
  const chatGroups = useMemo(() => {
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStart = startToday - 7 * 86400_000;
    const groups: Array<{ key: 'today' | 'week' | 'older'; label: string; items: AiConversationRow[] }> = [
      { key: 'today', label: t('ai.group_today'), items: [] },
      { key: 'week', label: t('ai.group_week'), items: [] },
      { key: 'older', label: t('ai.group_older'), items: [] },
    ];
    for (const c of conversations) {
      const ts = c.updated_at || c.created_at || 0;
      if (ts >= startToday) groups[0].items.push(c);
      else if (ts >= weekStart) groups[1].items.push(c);
      else groups[2].items.push(c);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [conversations, t]);

  const chatTime = (c: AiConversationRow) => {
    const ts = c.updated_at || c.created_at || 0;
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    return sameDay ? fmtClock(ts) : fmtDateLocale(ts, lang);
  };

  if (!session) return null;
  const canSend = !busy && (input.trim().length > 0 || !!pendingImage);

  return (
    <>
      {/* floating button — bottom-right, tucked just above the dock (dock top = --dock-inset + 70px, +4px gap) */}
      <button
        type="button"
        data-testid="ai-fab"
        aria-label={t('ai.fab')}
        onClick={() => setOpen(true)}
        className="fab-press fixed right-3 z-[60] inline-flex h-12 items-center gap-1.5 rounded-full border border-accent/45 bg-card/95 pl-3 pr-3.5 text-[12.5px] font-bold text-ink shadow-pill"
        style={{ bottom: 'calc(var(--dock-inset) + 74px)' }}
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-white"><Bot size={14} /></span>
        <span>AI</span>
      </button>

      <Sheet
        open={open}
        onClose={handleSheetClose}
        bare
        ariaLabel={t('ai.title')}
        maxW="max-w-xl"
        panelClassName="h-[92dvh] sm:h-[min(720px,88vh)] !border-hairline !bg-canvas"
      >
        <div className="relative flex h-full min-h-0 flex-col overflow-hidden" data-testid="ai-panel">
          {/* 1-row header — history · title · new chat · close */}
          <header className="grid h-[52px] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-1 border-b border-hairline px-1.5">
            <div className="flex items-center justify-start">
              <button
                type="button"
                data-testid="ai-history-toggle"
                aria-label={t('ai.recent_chats')}
                aria-expanded={historyOpen}
                aria-controls="ai-history-drawer"
                onClick={() => { setHistoryOpen((v) => { const next = !v; if (next) void loadConversations(); return next; }); }}
                className="tap grid h-11 w-11 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink"
              >
                <PanelLeft size={20} />
              </button>
            </div>
            <div className="flex min-w-0 items-center justify-center gap-1.5">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-white" aria-hidden><Bot size={11} /></span>
              <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">{t('ai.title')}</span>
            </div>
            <div className="flex items-center justify-end">
              <button
                type="button"
                data-testid="ai-new-chat"
                aria-label={t('ai.new_chat')}
                title={t('ai.new_chat')}
                onClick={newChat}
                className="tap grid h-11 w-11 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink"
              >
                <SquarePen size={19} />
              </button>
              <button
                type="button"
                data-testid="ai-close"
                aria-label={t('common.close')}
                onClick={closePanel}
                className="tap grid h-11 w-11 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink"
              >
                <X size={20} />
              </button>
            </div>
          </header>

          {/* slide-over recent chats drawer */}
          {historyOpen && (
            <>
              <button type="button" tabIndex={-1} aria-label={t('common.close')} className="absolute inset-0 z-20 bg-black/40" onClick={() => setHistoryOpen(false)} />
              <aside
                id="ai-history-drawer"
                aria-label={t('ai.recent_chats')}
                data-testid="ai-history-list"
                className="ai-drawer absolute inset-y-0 left-0 z-30 flex w-[86%] max-w-[320px] flex-col border-r border-hairline bg-card shadow-lift"
              >
                <div className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-hairline pl-4 pr-1.5">
                  <span className="truncate text-[15px] font-semibold text-ink">{t('ai.recent_chats')}</span>
                  <button type="button" aria-label={t('common.close')} onClick={() => setHistoryOpen(false)} className="tap grid h-11 w-11 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink">
                    <X size={18} />
                  </button>
                </div>
                {loadingChats && conversations.length === 0 ? (
                  <div className="flex items-center gap-2 px-4 py-6 text-[13px] text-ink2"><Spinner size={14} /> {t('ai.loading_chats')}</div>
                ) : conversations.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center" data-testid="ai-history-empty">
                    <span className="grid h-10 w-10 place-items-center rounded-full bg-inset text-ink3"><History size={18} /></span>
                    <p className="t-secondary text-ink2">{t('ai.no_chats')}</p>
                  </div>
                ) : (
                  <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 scrollbar-none">
                    {chatGroups.map((g) => (
                      <div key={g.key} className="mb-2">
                        <div className="t-caption px-2 pb-1 pt-2 font-semibold text-ink3">{g.label}</div>
                        <div className="space-y-0.5">
                          {g.items.map((c) => (
                            <div key={c.id} className={cls('flex items-center gap-0.5 rounded-[14px]', c.id === conversationId ? 'bg-accentSoft' : '')}>
                              <button
                                type="button"
                                data-testid={`ai-history-item-${c.id}`}
                                onClick={() => void openConversation(c.id)}
                                className="tap flex min-h-[52px] min-w-0 flex-1 items-center gap-2 rounded-[14px] px-2.5 py-1.5 text-left hover:bg-inset"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className={cls('block truncate text-[14px] leading-[20px] font-medium', c.id === conversationId ? 'text-accent' : 'text-ink')}>{c.title}</span>
                                  <span className="num t-caption mt-0.5 block text-ink3">{chatTime(c)}</span>
                                </span>
                                {loadingConv === c.id ? <Spinner size={12} /> : null}
                              </button>
                              <button
                                type="button"
                                data-testid={`ai-delete-${c.id}`}
                                aria-label={`${t('common.delete')} · ${c.title}`}
                                title={t('common.delete')}
                                onClick={(e) => { e.stopPropagation(); void deleteConversation(c); }}
                                className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink3 hover:text-bad"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            </>
          )}

          {/* messages — clean Claude/ChatGPT canvas */}
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto scrollbar-none" data-testid="ai-messages">
            {messages.length === 0 ? (
              <div className="flex min-h-full flex-col items-center justify-center px-5 py-8 text-center" data-testid="ai-empty">
                <span className="mb-4 grid h-12 w-12 place-items-center rounded-full bg-accent text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)]"><Bot size={22} /></span>
                <p className="balance max-w-[300px] text-[19px] font-semibold leading-[26px] tracking-[-0.015em] text-ink">{t('ai.empty_prompt')}</p>
                <div className="mt-6 flex w-full max-w-[420px] flex-wrap items-stretch justify-center gap-2" data-testid="ai-quick">
                  {quick.map((q) => (
                    <button key={q} type="button" onClick={() => void send(q)} disabled={busy} className="tap min-h-[44px] max-w-full rounded-full border border-hairline bg-card px-3.5 py-2 text-[13px] font-medium leading-[18px] text-ink2 hover:text-ink disabled:opacity-50">
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto flex w-full max-w-[680px] flex-col gap-4 px-4 py-4">
                {messages.map((m) => (
                  <div key={m.id} data-testid={`ai-msg-${m.role}`} className={cls('flex flex-col', m.role === 'user' ? 'items-end' : 'items-start')}>
                    {m.role === 'user' ? (
                      <div className="max-w-[85%] rounded-2xl bg-accent px-3.5 py-2.5 text-[15px] leading-[22px] font-medium text-white">
                        {m.image ? <img src={m.image} alt={t('ai.photo_attached')} width={160} height={120} className="mb-2 h-auto w-[160px] max-w-full rounded-xl object-cover" /> : null}
                        <span className="whitespace-pre-wrap">{m.text}</span>
                      </div>
                    ) : (
                      <div className="w-full">
                        <div className="pretty whitespace-pre-wrap text-[15px] leading-[24px] text-ink">{m.text}</div>
                        <div className="mt-1 flex min-h-[44px] items-center gap-1">
                          <button
                            type="button"
                            data-testid={`ai-copy-${m.id}`}
                            onClick={() => void copyMessage(m)}
                            aria-label={copiedId === m.id ? t('common.copied') : t('common.copy')}
                            title={copiedId === m.id ? t('common.copied') : t('common.copy')}
                            className="tap grid h-11 w-11 place-items-center rounded-full text-ink3 hover:text-ink"
                          >
                            {copiedId === m.id ? <Check size={15} className="text-accent" /> : <Copy size={15} />}
                          </button>
                          {m.meta ? <span className="t-caption font-semibold text-accent">{m.meta}</span> : null}
                        </div>
                      </div>
                    )}
                    {/* Structured car card → 1-tap Save to Car Memory / Add to Shift (only when a car/dispatch was extracted) */}
                    {m.role === 'assistant' && m.action?.type === 'save_car' && (
                      <div className="mt-1 w-full max-w-[440px] rounded-2xl border border-hairline bg-card p-3.5" data-testid="ai-car-action">
                        <div className="text-[12px] font-semibold text-accent">{t('ai.action_card')}</div>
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
                  <div className="flex items-center gap-2 py-1 text-[14px] text-ink2" data-testid="ai-thinking">
                    <Spinner size={14} /> {t('ai.thinking')}
                  </div>
                )}
                {attaching && (
                  <div className="flex items-center gap-2 py-1 text-[14px] text-ink2" data-testid="ai-attaching">
                    <Paperclip size={14} /> {t('ai.attaching')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* extracted list card (files / “extract from photo”) */}
          {extract && (
            <div className="mx-3 mb-2 max-h-[38vh] shrink-0 overflow-y-auto rounded-2xl border border-accent/40 bg-accentSoft/70 p-3.5 animate-riseIn scrollbar-none" data-testid="ai-extract-card">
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
                        <span className="num shrink-0 whitespace-nowrap text-route">{c.floor} · {c.pillar}</span>
                        <span className="num shrink-0">{c.plate || '—'}</span>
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

          {/* unified pill composer — textarea + photo preview + camera/attach/send inside one rounded pill */}
          <div className="shrink-0 px-3 pt-1" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
            <div className="rounded-3xl border border-hairline bg-card px-1.5 pb-1.5 pt-1 focus-within:border-accent" data-testid="ai-composer">
              {pendingImage && (
                <div className="flex items-center gap-1.5 px-1.5 pt-1.5" data-testid="ai-photo-preview">
                  <img src={pendingImage.dataUrl} alt={t('ai.photo_attached')} width={44} height={44} className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                  <span className="t-caption min-w-0 flex-1 truncate text-ink2">{t('ai.photo_attached')}</span>
                  <button
                    type="button"
                    data-testid="ai-extract-from-photo"
                    onClick={() => void extractPendingToCars()}
                    className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink"
                    aria-label={t('ai.extract_from_photo')}
                    title={t('ai.extract_from_photo')}
                  >
                    <FileText size={17} />
                  </button>
                  <button
                    type="button"
                    data-testid="ai-photo-remove"
                    onClick={() => setPendingImage(null)}
                    className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink"
                    aria-label={t('ai.remove_photo')}
                  >
                    <X size={17} />
                  </button>
                </div>
              )}
              <textarea
                ref={taRef}
                data-testid="ai-input"
                aria-label={t('ai.placeholder')}
                placeholder={pendingImage ? t('ai.photo_prompt_default') : t('ai.placeholder')}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey) return;
                  if (e.nativeEvent.isComposing) return; // Korean IME composition
                  const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
                  if (coarse) return; // mobile keyboard: Enter inserts a newline; the ↑ button sends
                  e.preventDefault();
                  void send();
                }}
                disabled={busy}
                className="block max-h-[112px] min-h-[44px] w-full resize-none bg-transparent px-3 pb-1 pt-2.5 text-[16px] leading-[22px] text-ink placeholder:text-ink3 focus:outline-none"
              />
              <div className="flex items-center gap-0.5 px-0.5">
                <button
                  type="button"
                  className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink"
                  aria-label={t('ai.camera')}
                  title={t('ai.camera')}
                  data-testid="ai-camera"
                  onClick={() => cameraRef.current?.click()}
                  disabled={attaching}
                >
                  <Camera size={19} />
                </button>
                <button
                  type="button"
                  className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink2 hover:bg-inset hover:text-ink"
                  aria-label={t('ai.attach')}
                  title={t('ai.attach')}
                  data-testid="ai-attach"
                  onClick={() => fileRef.current?.click()}
                  disabled={attaching}
                >
                  <Paperclip size={19} />
                </button>
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" data-testid="ai-camera-input" onChange={(e) => void pickAnyFile(e.target.files?.[0] ?? null)} />
                <input ref={fileRef} type="file" accept="image/*,.png,.jpg,.jpeg,.xlsx,.csv,.pdf,.txt" className="hidden" data-testid="ai-attach-input" onChange={(e) => void pickAnyFile(e.target.files?.[0] ?? null)} />
                <span className="flex-1" />
                <button
                  type="button"
                  data-testid="ai-send"
                  aria-label={t('ai.send')}
                  title={t('ai.send')}
                  onClick={() => void send()}
                  disabled={!canSend}
                  className={cls('tap grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors', canSend ? 'bg-accent text-white' : 'bg-inset text-ink3')}
                >
                  <ArrowUp size={19} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </Sheet>
    </>
  );
}
