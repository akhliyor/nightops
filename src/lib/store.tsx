import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuthUser, BuildingMap, ChatMessage, Job, JobPhoto, Lang, LivePayload, ParsedJob, Role, Session, Shift, SyncOp, TagKey, Vehicle,
} from '../shared/types';
import { translate as i18nTranslate, type MessageKey } from '../i18n/messages';
import { glossaryTranslate } from '../shared/glossary';
import { optimizeRoute } from '../shared/route';
import { redactPlates, plateLast4, normalizePlate } from '../shared/parser';
import { zonesByFloor } from '../shared/catalog';
import { getDB, kvGet, kvSet, kvDel, getOps, getPendingPhotos, putPendingPhoto, deletePendingPhoto, type PendingPhotoRecord } from './db';
import { createOp, enqueueOp, drainOps } from './queue';
import {
  onboardApi, joinApi, stateApi, syncApi, translateApi, photoUploadApi, buildingCreateApi, switchBuildingApi,
  rotateInviteApi, closeShiftApi, replyApi, mergeApi, sendMessageApi, authMeApi, authLogoutApi, telegramOpenApi, type OnboardPayload,
} from './api';
import { uid, uuid, fmtDateISO } from './utils';
import { saveSignupPrefs, clearSignupPrefs, readSignupPrefs } from './signup';

export interface WorkerPos {
  floor_code: string;
  pillar_code: string;
  ts: number;
  source: 'snap' | 'gps';
  gps?: { lat: number; lng: number; accuracy?: number };
}

export interface CompanyInfo { id: string; name: string; name_ko?: string | null; preset_key?: string | null; is_preset?: boolean; verified?: boolean; trust?: 'verified' | 'unverified' | 'own' }

interface AppContextValue {
  ready: boolean;
  lang: Lang;
  setLang: (l: Lang) => void;
  session: Session | null;
  authToken: string | null;
  authUser: AuthUser | null;
  authChecked: boolean;
  company: CompanyInfo | null;
  building: BuildingMap | null;
  buildings: BuildingMap[];
  shift: Shift | null;
  jobs: Job[];
  vehicles: Vehicle[];
  photos: JobPhoto[];
  messages: ChatMessage[];
  pendingPhotos: PendingPhotoRecord[];
  workerPos: WorkerPos | null;
  viewRole: Role;
  setViewRole: (r: Role) => void;
  online: boolean;
  queueCount: number;
  syncing: boolean;
  lastSync: number | null;
  toast: string | null;
  showToast: (msg: string) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  loginWithToken: (token: string) => Promise<'state' | 'onboarding' | 'error'>;
  refreshAuthUser: () => Promise<void>;
  logoutAuth: () => Promise<void>;
  onboard: (p: OnboardPayload) => Promise<void>;
  join: (code: string, name: string) => Promise<'ok' | 'invalid'>;
  startDemo: (role: Role, name?: string) => Promise<void>;
  refresh: (silent?: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
  saveDispatch: (rawText: string, parsed: ParsedJob[], policy: 'default' | 'my_floor' | 'text', shiftMessage?: string, assignee?: { id: string; name: string } | null) => Promise<string>;
  mergeDispatch: (shiftId: string, text: string, workerSessionId?: string | null) => Promise<{ added_count: number; unresolved: string[]; tail_count?: number; total?: number }>;
  sendMessage: (text: string, opts?: { to_session_id?: string | null; job_id?: string | null; kind?: string }) => Promise<ChatMessage | null>;
  jobEvent: (jobId: string, patch: Partial<Job>, opts?: { message?: { kind: string; original_text: string; original_lang?: string } }) => Promise<void>;
  /** v3.0.14 — full car editing (floor, bay, plate, tags, note, status) and delete, offline-safe via sync queue. */
  updateJob: (jobId: string, patch: Partial<Job> & { tags?: TagKey[] }) => Promise<void>;
  deleteJob: (jobId: string) => Promise<void>;
  undoDone: (jobId: string) => Promise<void>;
  saveVehicle: (v: Partial<Vehicle> & { plate_display: string; plate_key?: string }) => Promise<Vehicle>;
  addVehicleNote: (vehicleId: string, text: string, kind?: 'note' | 'scratch') => Promise<void>;
  addPhoto: (jobId: string, kind: 'before' | 'after' | 'scratch' | 'issue' | 'key', blob: Blob) => Promise<void>;
  managerReply: (jobId: string, text: string) => Promise<void>;
  setWorkerPos: (pos: WorkerPos | null) => Promise<void>;
  resortFromHere: () => Promise<void>;
  closeShift: () => Promise<void>;
  switchBuilding: (id: string) => Promise<void>;
  addBuilding: (name: string, levels: number) => Promise<void>;
  saveCalibration: (floorCode: string, zones: BuildingMap['floors'][number]['zones']) => Promise<void>;
  rotateInvite: () => Promise<string | null>;
  translateText: (text: string, target: Lang) => Promise<string | null>;
  leaveAll: () => Promise<void>;
}

const Ctx = createContext<AppContextValue | null>(null);

const K_CURRENT = 'np.currentSession';
const K_LANG = 'np.lang';
const K_AUTH = 'np.authToken';
const K_USER = 'np.authUser';
const snapKey = (id: string) => `np.snap.${id}`;
const trKey = (lang: string) => `np.tr.${lang}`;

interface Snapshot {
  session: Session;
  company: CompanyInfo | null;
  building: BuildingMap | null;
  buildings: BuildingMap[];
  shift: Shift | null;
  jobs: Job[];
  vehicles: Vehicle[];
  photos: JobPhoto[];
  messages?: ChatMessage[];
  workerPos: WorkerPos | null;
  viewRole: Role;
  lastSync: number | null;
}

function applyRoute(jobs: Job[], building: BuildingMap, policy: 'default' | 'my_floor', workerPos: WorkerPos | null): Job[] {
  const floorOrder = building.floor_order ?? [...building.floors.map((f) => f.code)].reverse();
  const res = optimizeRoute({
    jobs: jobs.map((j) => ({ ...j, id: j.id })),
    floorOrder, zonesByFloor: zonesByFloor(building), serpentine: true,
    workerStart: workerPos ? { floor_code: workerPos.floor_code, pillar_code: workerPos.pillar_code } : null,
    startFromMyFloor: policy === 'my_floor',
  });
  const byId = new Map(res.ordered.map((o) => [o.job.id, o]));
  return jobs.map((j) => {
    const r = byId.get(j.id);
    return r ? { ...j, route_order: r.route_order, route_section: r.route_section, walk_seconds_est: r.walk_seconds_est } : j;
  }).sort((a, b) => a.route_order - b.route_order);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [lang, setLangState] = useState<Lang>('uz');
  const [session, setSession] = useState<Session | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [company, setCompany] = useState<CompanyInfo | null>(null);
  const [building, setBuilding] = useState<BuildingMap | null>(null);
  const [buildings, setBuildings] = useState<BuildingMap[]>([]);
  const [shift, setShift] = useState<Shift | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [photos, setPhotos] = useState<JobPhoto[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhotoRecord[]>([]);
  const [workerPos, setWorkerPosState] = useState<WorkerPos | null>(null);
  const [viewRole, setViewRoleState] = useState<Role>('worker');
  const [online, setOnline] = useState<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [queueCount, setQueueCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const syncingRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  // Bumped on every logout. Any in-flight /api/state or /api/sync response captured
  // before the bump is ignored, so a slow response can never log the demo back in.
  const sessionGenRef = useRef(0);
  // Bumped on every local optimistic mutation (Done / Start / size save / message …). A /api/state
  // snapshot fetched BEFORE such a mutation must not clobber the newer optimistic UI when it lands.
  const optimisticSeqRef = useRef(0);
  const authTokenRef = useRef<string | null>(null);
  authTokenRef.current = authToken;
  const stateRef = useRef({ shift, jobs, vehicles, photos, messages, building, workerPos, viewRole, lang, company, buildings });
  stateRef.current = { shift, jobs, vehicles, photos, messages, building, workerPos, viewRole, lang, company, buildings };
  const trCache = useRef<Record<string, Record<string, string>>>({});
  const trMem = useRef<Record<string, string>>({});

  const t = useCallback((key: MessageKey, vars?: Record<string, string | number>) => i18nTranslate(lang, key, vars), [lang]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const bumpQueue = useCallback(async () => {
    try {
      const db = await getDB();
      const ops = await db.count('ops');
      setQueueCount(ops + (await getPendingPhotos(db)).length);
      setPendingPhotos(await getPendingPhotos(db));
    } catch { /* ignore */ }
  }, []);

  const persistSnap = useCallback(async (over?: Partial<Snapshot>) => {
    const s = sessionRef.current;
    if (!s) return;
    const gen = sessionGenRef.current;
    const cur = stateRef.current;
    const snap: Snapshot = {
      session: over?.session ?? s,
      company: over?.company ?? cur.company,
      building: over?.building ?? cur.building,
      buildings: over?.buildings ?? cur.buildings,
      shift: over?.shift ?? cur.shift,
      jobs: over?.jobs ?? cur.jobs,
      vehicles: over?.vehicles ?? cur.vehicles,
      photos: over?.photos ?? cur.photos,
      messages: over?.messages ?? cur.messages,
      workerPos: over?.workerPos ?? cur.workerPos,
      viewRole: over?.viewRole ?? cur.viewRole,
      lastSync: over?.lastSync ?? lastSync,
    };
    try { await kvSet(snapKey(s.id), snap); } catch { /* ignore */ }
    // If logout happened while the write was in flight, remove the snapshot again.
    if (gen !== sessionGenRef.current) { try { await kvDel(snapKey(s.id)); } catch { /* ignore */ } }
  }, [lastSync]);

  const applyServerState = useCallback((data: any, opts: { keepRole?: boolean; gen?: number; minSeq?: number } = {}) => {
    if (!data?.session) return;
    // Stale response from before a logout → drop it instead of re-hydrating the dead session.
    if (opts.gen !== undefined && opts.gen !== sessionGenRef.current) return;
    // Stale response from before a newer local optimistic mutation → keep the optimistic state.
    if (opts.minSeq !== undefined && opts.minSeq !== optimisticSeqRef.current) return;
    const genAtApply = sessionGenRef.current;
    const s: Session = data.session;
    sessionRef.current = s;
    setSession(s);
    setCompany(data.company ?? null);
    setBuilding(data.building ?? null);
    setBuildings(data.buildings ?? (data.building ? [data.building] : []));
    setShift(data.shift ?? null);
    setJobs(data.jobs ?? []);
    setVehicles(data.vehicles ?? []);
    setPhotos(data.photos ?? []);
    setMessages(data.messages ?? []);
    setLastSync(Date.now());
    // Real accounts are locked to their own role — only Demo sessions may preview the other role.
    const nextViewRole: Role = s.demo ? ((!opts.keepRole || !stateRef.current.viewRole) ? s.role : stateRef.current.viewRole) : s.role;
    setViewRoleState(nextViewRole);
    const nextLang = (s.lang as Lang) || stateRef.current.lang;
    setLangState(nextLang);
    try {
      localStorage.setItem(K_LANG, nextLang);
      localStorage.setItem(K_CURRENT, s.id);
    } catch { /* ignore */ }
    const cur = stateRef.current;
    const snap: Snapshot = {
      session: s, company: data.company ?? null, building: data.building ?? null,
      buildings: data.buildings ?? (data.building ? [data.building] : []),
      shift: data.shift ?? null, jobs: data.jobs ?? [], vehicles: data.vehicles ?? [],
      photos: data.photos ?? [], messages: data.messages ?? [],
      workerPos: cur.workerPos, viewRole: nextViewRole, lastSync: Date.now(),
    };
    kvSet(snapKey(s.id), snap).then(() => {
      if (genAtApply !== sessionGenRef.current) kvDel(snapKey(s.id)).catch(() => {});
    }).catch(() => {});
  }, []);

  const refresh = useCallback(async (silent = false) => {
    const s = sessionRef.current;
    if (!s || s.token === 'local') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const gen = sessionGenRef.current;
    try {
      const db = await getDB();
      const opsPending = await db.count('ops');
      if (silent && opsPending > 0) return;
      if (gen !== sessionGenRef.current || sessionRef.current?.id !== s.id) return;
      const seqAtFetch = optimisticSeqRef.current;
      const data = await stateApi(s.token);
      if (gen !== sessionGenRef.current || sessionRef.current?.id !== s.id) return; // logged out mid-flight
      applyServerState(data, { keepRole: silent, gen, minSeq: seqAtFetch });
      await bumpQueue();
    } catch { /* offline: keep snapshot */ }
  }, [applyServerState, bumpQueue]);

  const uploadPhotoRecord = useCallback(async (p: PendingPhotoRecord): Promise<boolean> => {
    const s = sessionRef.current;
    if (!s || s.token === 'local') return false;
    try {
      const form = new FormData();
      const ext = p.blob.type.includes('png') ? 'png' : 'jpg';
      form.append('file', p.blob, `${p.client_uuid}.${ext}`);
      form.append('job_id', p.job_id);
      form.append('shift_id', p.shift_id ?? stateRef.current.shift?.id ?? '');
      form.append('kind', p.kind);
      form.append('taken_at', String(p.taken_at));
      form.append('client_uuid', p.client_uuid);
      const res = await photoUploadApi(s.token, form);
      if (res?.photo) {
        setPhotos((prev) => [...prev.filter((x) => x.id !== res.photo.id), res.photo]);
        setJobs((prev) => prev.map((j) => (j.id === p.job_id ? { ...j, photo_count: (j.photo_count || 0) + 1 } : j)));
      }
      const db = await getDB();
      await deletePendingPhoto(p.client_uuid, db);
      return true;
    } catch { return false; }
  }, []);

  const syncAgainRef = useRef(false);
  const syncNow = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || s.token === 'local') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (syncingRef.current) { syncAgainRef.current = true; return; }
    const gen = sessionGenRef.current;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const db = await getDB();
      let hadWork = false;
      let rounds = 0;
      do {
        syncAgainRef.current = false;
        rounds++;
        const ops = await getOps(db);
        if (ops.length > 0) {
          hadWork = true;
          await drainOps(db, async (batch) => { await syncApi(s.token, batch); });
        }
        const pending = await getPendingPhotos(db);
        for (const p of pending) { hadWork = true; await uploadPhotoRecord(p); }
        await bumpQueue();
      } while ((syncAgainRef.current || (await db.count('ops')) > 0 && rounds === 1) && rounds < 6 && typeof navigator !== 'undefined' && navigator.onLine);
      const remainingOps = await db.count('ops');
      if (gen !== sessionGenRef.current) return; // logged out while syncing
      if (hadWork && remainingOps === 0 && !syncAgainRef.current) {
        setLastSync(Date.now());
        try {
          const seqAtFetch = optimisticSeqRef.current;
          const data = await stateApi(s.token);
          const opsNow = await db.count('ops');
          if (gen === sessionGenRef.current && opsNow === 0 && !syncAgainRef.current) {
            applyServerState(data, { keepRole: true, gen, minSeq: seqAtFetch });
          }
        } catch { /* ignore */ }
      }
      if (gen === sessionGenRef.current) setLastSync((prev) => prev ?? Date.now());
    } catch { /* stay queued */ } finally {
      syncingRef.current = false;
      setSyncing(false);
      if (gen === sessionGenRef.current) await bumpQueue();
      if (syncAgainRef.current && typeof navigator !== 'undefined' && navigator.onLine && gen === sessionGenRef.current) {
        syncAgainRef.current = false;
        void syncNow();
      }
    }
  }, [applyServerState, bumpQueue, uploadPhotoRecord]);

  const queueOp = useCallback(async (op: SyncOp) => {
    const db = await getDB();
    await enqueueOp(db, op);
    await bumpQueue();
    if (typeof navigator !== 'undefined' && navigator.onLine) void syncNow();
  }, [bumpQueue, syncNow]);

  // ── boot ────────────────────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const savedLang = (localStorage.getItem(K_LANG) as Lang) || 'uz';
        if (savedLang === 'ko' || savedLang === 'uz') setLangState(savedLang);
        const savedToken = localStorage.getItem(K_AUTH);
        if (savedToken) {
          authTokenRef.current = savedToken;
          setAuthToken(savedToken);
          try {
            const savedUser = localStorage.getItem(K_USER);
            if (savedUser) setAuthUser(JSON.parse(savedUser));
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
      try {
        const curId = localStorage.getItem(K_CURRENT);
        if (curId) {
          const snap = await kvGet<Snapshot>(snapKey(curId));
          if (snap?.session) {
            sessionRef.current = snap.session;
            setSession(snap.session);
            setCompany(snap.company ?? null);
            setBuilding(snap.building ?? null);
            setBuildings(snap.buildings ?? []);
            setShift(snap.shift ?? null);
            setJobs(snap.jobs ?? []);
            setVehicles(snap.vehicles ?? []);
            setPhotos(snap.photos ?? []);
            setMessages(snap.messages ?? []);
            setWorkerPosState(snap.workerPos ?? null);
            setViewRoleState(snap.session.demo ? (snap.viewRole ?? snap.session.role) : snap.session.role);
            setLastSync(snap.lastSync ?? null);
            if (snap.session.lang) setLangState(snap.session.lang as Lang);
          }
        }
      } catch { /* ignore */ }
      // Verify a stored auth token and resume its ops session when one exists.
      const token = authTokenRef.current;
      if (token) {
        try {
          const me = await authMeApi(token);
          if (me?.user) {
            setAuthUser(me.user);
            try { localStorage.setItem(K_USER, JSON.stringify(me.user)); } catch { /* ignore */ }
            if (me.state?.session) { applyServerState(me.state); clearSignupPrefs(); }
          } else {
            localStorage.removeItem(K_AUTH);
            localStorage.removeItem(K_USER);
            authTokenRef.current = null;
            setAuthToken(null);
          }
        } catch { /* offline: keep cached */ }
      }
      // URL hand-backs: ?auth=ok&token=... (Google/Kakao) and ?tg_login=<code>
      try {
        const q = new URL(window.location.href).searchParams;
        const urlToken = q.get('token');
        if (q.get('auth') === 'ok' && urlToken) {
          authTokenRef.current = urlToken;
          setAuthToken(urlToken);
          try { localStorage.setItem(K_AUTH, urlToken); } catch { /* ignore */ }
          // Sign-up role picked before OAuth (worker / manager) — kept only for brand-new users.
          const signupRole = q.get('signup_role');
          if (signupRole === 'worker' || signupRole === 'manager') {
            saveSignupPrefs({ role: signupRole, code: readSignupPrefs()?.code || '' });
          }
          try {
            const me = await authMeApi(urlToken);
            if (me?.user) { setAuthUser(me.user); localStorage.setItem(K_USER, JSON.stringify(me.user)); }
            if (me?.state?.session) { applyServerState(me.state); clearSignupPrefs(); }
          } catch { /* ignore */ }
          window.history.replaceState({}, '', '/');
        } else if (q.get('linked')) {
          // OAuth account-link hand-back: refresh the signed-in account's identities.
          const linkedProvider = q.get('linked');
          if (authTokenRef.current) {
            try {
              const me = await authMeApi(authTokenRef.current);
              if (me?.user) { setAuthUser(me.user); localStorage.setItem(K_USER, JSON.stringify(me.user)); }
            } catch { /* ignore */ }
          }
          window.history.replaceState({}, '', '/');
          const linkLang: Lang = (localStorage.getItem(K_LANG) === 'ko' ? 'ko' : 'uz');
          if (linkedProvider === 'conflict') setToast(i18nTranslate(linkLang, 'me.link_conflict'));
          else if (linkedProvider && linkedProvider !== 'ok') setToast(i18nTranslate(linkLang, 'me.link_success'));
        } else if (q.get('tg_open')) {
          // v3.0.13: Telegram in-app browser handoff — exchange the one-time token for a real session.
          const tgOpenToken = q.get('tg_open')!;
          try {
            const res = await telegramOpenApi(tgOpenToken);
            if (res?.ok && res.token) {
              authTokenRef.current = res.token;
              setAuthToken(res.token);
              try { localStorage.setItem(K_AUTH, res.token); } catch { /* ignore */ }
              if (res.user) { setAuthUser(res.user); try { localStorage.setItem(K_USER, JSON.stringify(res.user)); } catch { /* ignore */ } }
              if (res.state?.session) { applyServerState(res.state); clearSignupPrefs(); }
            }
          } catch { /* expired or used link — fall through to the normal landing/auth screen */ }
          window.history.replaceState({}, '', '/');
        } else if (q.get('tg_login')) {
          const code = q.get('tg_login')!;
          try {
            const res = await fetch(`/api/auth/telegram-poll?code=${encodeURIComponent(code)}`);
            const data: any = await res.json();
            if (data?.status === 'done' && data.token) {
              authTokenRef.current = data.token;
              setAuthToken(data.token);
              localStorage.setItem(K_AUTH, data.token);
              if (data.signup_role === 'worker' || data.signup_role === 'manager') {
                saveSignupPrefs({ role: data.signup_role, code: readSignupPrefs()?.code || '' });
              }
              if (data.user) { setAuthUser(data.user); localStorage.setItem(K_USER, JSON.stringify(data.user)); }
              if (data.state?.session) { applyServerState(data.state); clearSignupPrefs(); }
            }
          } catch { /* ignore */ }
          window.history.replaceState({}, '', '/');
        }
      } catch { /* ignore */ }
      await bumpQueue();
      setAuthChecked(true);
      setReady(true);
    })();
  }, [applyServerState, bumpQueue]);

  useEffect(() => {
    const on = () => { setOnline(true); void syncNow(); void refresh(true); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [syncNow, refresh]);

  useEffect(() => {
    if (!ready || !session) return;
    const kick = () => { void syncNow(); void refresh(true); };
    if (navigator.onLine) kick();
    const poll = window.setInterval(() => {
      if (navigator.onLine && document.visibilityState === 'visible') void refresh(true);
    }, 12000);
    const onVis = () => { if (document.visibilityState === 'visible' && navigator.onLine) void refresh(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(poll); document.removeEventListener('visibilitychange', onVis); };
  }, [ready, session?.id, syncNow, refresh]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(K_LANG, l); } catch { /* ignore */ }
    if (sessionRef.current) {
      const s = { ...sessionRef.current, lang: l };
      sessionRef.current = s;
      setSession(s);
      persistSnap({ session: s });
    }
  }, [persistSnap]);

  const setViewRole = useCallback((r: Role) => {
    // Only Demo sessions may switch the previewed role; a real Worker/Manager stays on their own role.
    if (!sessionRef.current?.demo) return;
    setViewRoleState(r);
    persistSnap({ viewRole: r });
  }, [persistSnap]);

  /* ── auth (accounts) ── */
  const loginWithToken = useCallback(async (token: string): Promise<'state' | 'onboarding' | 'error'> => {
    try {
      localStorage.setItem(K_AUTH, token);
      authTokenRef.current = token;
      setAuthToken(token);
      const me = await authMeApi(token);
      if (!me?.user) return 'error';
      setAuthUser(me.user);
      localStorage.setItem(K_USER, JSON.stringify(me.user));
      if (me.state?.session) {
        applyServerState(me.state);
        clearSignupPrefs();
        return 'state';
      }
      return 'onboarding';
    } catch {
      return 'error';
    }
  }, [applyServerState]);

  /** Synchronous local teardown: invalidates in-flight responses, wipes tokens and resets React state
   *  so the first tap on Logout / Boshidan boshlash lands on Landing immediately. */
  const clearLocalSession = useCallback((cur: Session | null) => {
    sessionGenRef.current += 1;
    sessionRef.current = null;
    authTokenRef.current = null;
    try {
      localStorage.removeItem(K_CURRENT);
      localStorage.removeItem(K_AUTH);
      localStorage.removeItem(K_USER);
    } catch { /* ignore */ }
    setSession(null);
    setAuthToken(null);
    setAuthUser(null);
    setCompany(null); setBuilding(null); setBuildings([]); setShift(null); setJobs([]); setVehicles([]);
    setPhotos([]); setMessages([]); setWorkerPosState(null); setLastSync(null);
    syncingRef.current = false; syncAgainRef.current = false; setSyncing(false);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast(null);
    if (cur?.demo) { setQueueCount(0); setPendingPhotos([]); }
  }, []);

  /** Asynchronous cleanup of IndexedDB: every session snapshot, plus demo ops/photos so nothing
   *  from a demo shift can leak into the next login. */
  const purgeLocalPersistence = useCallback(async (cur: Session | null) => {
    try {
      const db = await getDB();
      if (cur) await db.delete('kv', snapKey(cur.id));
      const keys = await db.getAllKeys('kv');
      for (const k of keys) {
        if (String(k).startsWith('np.snap.')) await db.delete('kv', k);
      }
      if (cur?.demo) {
        await db.clear('ops');
        await db.clear('photos');
      }
    } catch { /* ignore */ }
  }, []);

  const logoutAuth = useCallback(async () => {
    const tok = authTokenRef.current;
    const cur = sessionRef.current;
    clearLocalSession(cur); // sync: UI leaves the app on the first tap
    await purgeLocalPersistence(cur); // IDB snapshots + demo queue wiped
    if (tok) { try { await authLogoutApi(tok); } catch { /* ignore */ } }
  }, [clearLocalSession, purgeLocalPersistence]);

  /** Re-read the signed-in account (incl. linked identities) after an OAuth/Telegram link. */
  const refreshAuthUser = useCallback(async () => {
    const tok = authTokenRef.current;
    if (!tok) return;
    try {
      const me = await authMeApi(tok);
      if (me?.user) {
        setAuthUser(me.user);
        try { localStorage.setItem(K_USER, JSON.stringify(me.user)); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
  }, []);

  const onboard = useCallback(async (p: OnboardPayload) => {
    const data = await onboardApi({ ...p, auth_token: authTokenRef.current || undefined });
    applyServerState(data);
    setWorkerPosState(null);
    setViewRoleState(data.session.role);
    clearSignupPrefs();
  }, [applyServerState]);

  const join = useCallback(async (code: string, name: string): Promise<'ok' | 'invalid'> => {
    try {
      const data = await joinApi(code.trim().toUpperCase(), name, stateRef.current.lang);
      applyServerState(data);
      clearSignupPrefs();
      return 'ok';
    } catch (e: any) {
      if (e?.status === 404) return 'invalid';
      throw e;
    }
  }, [applyServerState]);

  const startDemo = useCallback(async (role: Role, name?: string) => {
    const data = await onboardApi({
      role, name: name?.trim() || (role === 'manager' ? '팀장님' : '작업자'), lang: stateRef.current.lang, demo: true,
      company: {}, building: {},
    });
    applyServerState(data);
    setViewRoleState(role);
  }, [applyServerState]);

  const saveDispatch = useCallback(async (rawText: string, parsed: ParsedJob[], policy: 'default' | 'my_floor' | 'text', shiftMessage?: string, assignee?: { id: string; name: string } | null): Promise<string> => {
    const b = stateRef.current.building;
    const s = sessionRef.current;
    if (!b || !s) throw new Error('no session');
    const safeRawText = redactPlates(rawText);
    const now = Date.now();
    const d = new Date();
    const startsAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 21, 0, 0).getTime();
    const endsAt = startsAt + 6 * 3600 * 1000;
    const shiftId = uid('sh');
    let newJobs: Job[] = parsed.map((p, idx) => ({
      id: uid('jb'), shift_id: shiftId, company_id: s.company_id, building_id: b.slug,
      floor_code: p.floor, pillar_code: p.pillar, plate: p.plate, plate_key: p.plate_key,
      model_text: p.model_text, tags: p.tags as TagKey[], note_original: p.note_original,
      route_order: idx + 1, status: 'queued', source: 'dispatch_parse', raw_line: p.raw_line,
      needs_review: p.needs_review, confidence: p.confidence,
      assigned_worker_id: assignee?.id ?? null, assigned_name: assignee?.name ?? null, client_uuid: uid('cu'), created_at: now, updated_at: now,
    }));
    if (policy !== 'text') newJobs = applyRoute(newJobs, b, policy, stateRef.current.workerPos);
    const newShift: Shift = {
      id: shiftId, company_id: s.company_id, building_id: b.slug, date: fmtDateISO(d),
      starts_at: startsAt, ends_at: endsAt, status: 'dispatched', raw_dispatch_text: safeRawText,
      floor_order: b.floor_order, created_at: now,
    };
    setShift(newShift);
    setJobs(newJobs);
    persistSnap({ shift: newShift, jobs: newJobs });
    await queueOp(createOp('shift_save', 'insert', { shift: newShift, jobs: newJobs, shift_message: shiftMessage ?? '' }));
    return shiftId;
  }, [persistSnap, queueOp]);

  const mergeDispatch = useCallback(async (shiftId: string, text: string, workerSessionId?: string | null): Promise<{ added_count: number; unresolved: string[]; tail_count?: number; total?: number }> => {
    const s = sessionRef.current;
    if (!s) throw new Error('no session');
    const gen = sessionGenRef.current;
    const res = await mergeApi(s.token, shiftId, { text, worker_session_id: workerSessionId ?? null });
    if (gen !== sessionGenRef.current) return { added_count: 0, unresolved: [], tail_count: 0, total: 0 };
    const total = Array.isArray(res?.jobs) ? res.jobs.length : undefined;
    if (Array.isArray(res?.jobs)) {
      optimisticSeqRef.current++;
      const sorted = [...(res.jobs as Job[])].sort((a, b) => a.route_order - b.route_order);
      setJobs(sorted);
      persistSnap({ jobs: sorted });
    }
    // pull fresh state so messages + vehicles are in step
    try { const data = await stateApi(s.token); applyServerState(data, { keepRole: true, gen }); } catch { /* local merge already applied */ }
    return { added_count: Number(res?.added_count ?? 0), unresolved: res?.unresolved ?? [], tail_count: Number(res?.tail_count ?? 0), total };
  }, [applyServerState, persistSnap]);

  const sendMessage = useCallback(async (text: string, opts?: { to_session_id?: string | null; job_id?: string | null; kind?: string }): Promise<ChatMessage | null> => {
    const s = sessionRef.current;
    if (!s || !text.trim()) return null;
    const sh = stateRef.current.shift;
    try {
      if (navigator.onLine && s.token !== 'local') {
        const res = await sendMessageApi(s.token, {
          text: text.trim(), shift_id: sh?.id, to_session_id: opts?.to_session_id ?? null,
          job_id: opts?.job_id ?? null, kind: opts?.kind ?? 'chat',
        });
        if (res?.message) {
          const msg = res.message as ChatMessage;
          const next = [...stateRef.current.messages.filter((m) => m.id !== msg.id), msg].sort((a, b) => a.created_at - b.created_at);
          setMessages(next);
          persistSnap({ messages: next });
          return msg;
        }
      }
    } catch { /* fall through to queue */ }
    // offline: queue it; it lands on the server on the next sync
    const local: ChatMessage = {
      id: uid('ms_local'), shift_id: sh?.id ?? null, job_id: opts?.job_id ?? null, from_role: s.role, from_name: s.name,
      to_session_id: opts?.to_session_id ?? null, original_text: text.trim(), original_lang: 'ko', translations: {},
      kind: opts?.kind ?? 'chat', created_at: Date.now(), read_by_worker: false,
    };
    const next = [...stateRef.current.messages, local];
    setMessages(next);
    persistSnap({ messages: next });
    await queueOp(createOp('message', 'insert', {
      shift_id: sh?.id ?? null, job_id: opts?.job_id ?? null, original_text: text.trim(), kind: opts?.kind ?? 'chat', to_session_id: opts?.to_session_id ?? null,
    }));
    return local;
  }, [persistSnap, queueOp]);

  const jobEvent = useCallback(async (jobId: string, patch: Partial<Job>, opts?: { message?: { kind: string; original_text: string; original_lang?: string } }) => {
    const now = Date.now();
    optimisticSeqRef.current++;
    const finalPatch: Partial<Job> = { ...patch, updated_at: now };
    const curJobs = stateRef.current.jobs;
    const job = curJobs.find((j) => j.id === jobId);
    if (job) {
      if (finalPatch.status === 'done') {
        finalPatch.done_at = finalPatch.done_at ?? now;
        const started = finalPatch.started_at ?? job.started_at ?? now - 600000;
        finalPatch.started_at = started;
        finalPatch.duration_sec = Math.max(1, Math.round((finalPatch.done_at - started) / 1000));
      }
      if (finalPatch.started_at && !finalPatch.status && job.status === 'queued') finalPatch.status = 'in_progress';
      const nextStatus = finalPatch.status || job.status;
      const actor = sessionRef.current;
      if (!job.assigned_worker_id && actor && nextStatus !== 'queued') {
        finalPatch.assigned_worker_id = actor.id;
        finalPatch.assigned_name = actor.name;
      }
    }
    const nextJobs = curJobs.map((j) => (j.id === jobId ? { ...j, ...finalPatch } : j));
    setJobs(nextJobs);
    let nextVehicles = stateRef.current.vehicles;
    if (job && finalPatch.status === 'done') {
      const key = job.plate_key || (job.plate ?? '').replace(/[^0-9]/g, '');
      if (key) {
        const existing = nextVehicles.find((v) => v.plate_key === key);
        if (existing) {
          nextVehicles = nextVehicles.map((v) => v.id === existing.id ? {
            ...v, last_floor_code: job.floor_code, last_pillar_code: job.pillar_code,
            last_washed_at: now, seen_count: (v.seen_count || 0) + 1, updated_at: now,
          } : v);
        } else {
          nextVehicles = [...nextVehicles, {
            id: uid('vh'), company_id: sessionRef.current?.company_id, building_id: job.building_id,
            plate_key: key, plate_display: job.plate || key, model: job.model_text || '', color: '',
            notes: '', scratch_notes: [], last_floor_code: job.floor_code, last_pillar_code: job.pillar_code,
            last_washed_at: now, seen_count: 1, updated_at: now,
          }];
        }
        setVehicles(nextVehicles);
      }
    }
    persistSnap({ jobs: nextJobs, vehicles: nextVehicles });
    await queueOp(createOp('job_event', 'update', { job_id: jobId, patch: finalPatch, message: opts?.message, client_ts: now }));
  }, [persistSnap, queueOp]);

  const undoDone = useCallback(async (jobId: string) => {
    await jobEvent(jobId, { status: 'queued', done_at: null, duration_sec: null });
  }, [jobEvent]);

  const updateJob = useCallback(async (jobId: string, patch: Partial<Job> & { tags?: TagKey[] }) => {
    const now = Date.now();
    const cur = stateRef.current.jobs;
    const job = cur.find((j) => j.id === jobId);
    if (!job) return;
    optimisticSeqRef.current++;
    const clean: Partial<Job> & { tags?: TagKey[] } = { ...patch };
    delete (clean as any).updated_at;
    if ('plate' in clean) {
      const raw = clean.plate == null ? '' : String(clean.plate).trim();
      const pl = raw ? normalizePlate(raw).display : null;
      clean.plate = pl;
      clean.plate_key = pl;
    }
    if (clean.status) {
      if (clean.status === 'done' && !clean.done_at) {
        clean.done_at = now;
        const started = clean.started_at ?? job.started_at ?? now - 600_000;
        clean.started_at = started;
        clean.duration_sec = Math.max(1, Math.round((clean.done_at - started) / 1000));
      }
      if (clean.status === 'queued') { clean.done_at = null; clean.duration_sec = null; }
    }
    const nextJobs = cur.map((j) => (j.id === jobId ? { ...j, ...clean, updated_at: now } : j));
    setJobs(nextJobs);
    let nextVehicles = stateRef.current.vehicles;
    if (clean.status === 'done') {
      const key = clean.plate_key ?? job.plate_key ?? job.plate;
      if (key) {
        const existing = nextVehicles.find((v) => v.plate_key === key);
        if (existing) {
          nextVehicles = nextVehicles.map((v) => v.id === existing.id ? {
            ...v, last_floor_code: clean.floor_code ?? job.floor_code, last_pillar_code: clean.pillar_code ?? job.pillar_code,
            last_washed_at: now, seen_count: (v.seen_count || 0) + 1, updated_at: now,
          } : v);
        } else {
          nextVehicles = [...nextVehicles, {
            id: uid('vh'), company_id: sessionRef.current?.company_id, building_id: job.building_id,
            plate_key: key, plate_display: clean.plate ?? job.plate ?? key, model: clean.model_text ?? job.model_text ?? '', color: '',
            notes: '', scratch_notes: [], last_floor_code: clean.floor_code ?? job.floor_code, last_pillar_code: clean.pillar_code ?? job.pillar_code,
            last_washed_at: now, seen_count: 1, updated_at: now,
          }];
        }
        setVehicles(nextVehicles);
      }
    }
    persistSnap({ jobs: nextJobs, vehicles: nextVehicles });
    const wire: Record<string, unknown> = { ...clean };
    await queueOp(createOp('job_event', 'update', { job_id: jobId, patch: wire, client_ts: now }));
  }, [persistSnap, queueOp]);

  const deleteJob = useCallback(async (jobId: string) => {
    const cur = stateRef.current.jobs;
    if (!cur.some((j) => j.id === jobId)) return;
    optimisticSeqRef.current++;
    const nextJobs = cur.filter((j) => j.id !== jobId);
    setJobs(nextJobs);
    persistSnap({ jobs: nextJobs });
    await queueOp(createOp('job_delete', 'delete', { job_id: jobId }));
  }, [persistSnap, queueOp]);

  const saveVehicle = useCallback(async (input: Partial<Vehicle> & { plate_display: string; plate_key?: string }): Promise<Vehicle> => {
    const now = Date.now();
    optimisticSeqRef.current++;
    const key = plateLast4(input.plate_key || input.plate_display);
    const existing = stateRef.current.vehicles.find((v) => (input.id && v.id === input.id) || (!input.id && v.plate_key === key));
    const v: Vehicle = {
      id: existing?.id ?? input.id ?? uid('vh'),
      company_id: sessionRef.current?.company_id, building_id: stateRef.current.building?.slug,
      plate_key: key, plate_display: plateLast4(input.plate_display.trim() || key),
      model: input.model ?? existing?.model ?? '', color: input.color ?? existing?.color ?? '',
      size_class: input.size_class ?? existing?.size_class,
      notes: input.notes ?? existing?.notes ?? '', scratch_notes: input.scratch_notes ?? existing?.scratch_notes ?? [],
      last_floor_code: input.last_floor_code ?? existing?.last_floor_code ?? null,
      last_pillar_code: input.last_pillar_code ?? existing?.last_pillar_code ?? null,
      last_washed_at: input.last_washed_at ?? existing?.last_washed_at ?? null,
      seen_count: input.seen_count ?? existing?.seen_count ?? 0,
      created_at: existing?.created_at ?? now, updated_at: now, client_uuid: uuid(),
    };
    const next = existing ? stateRef.current.vehicles.map((x) => (x.id === existing.id ? v : x)) : [...stateRef.current.vehicles, v];
    setVehicles(next);
    persistSnap({ vehicles: next });
    await queueOp(createOp('vehicle_save', existing ? 'update' : 'insert', { vehicle: v }));
    return v;
  }, [persistSnap, queueOp]);

  const addVehicleNote = useCallback(async (vehicleId: string, text: string, kind: 'note' | 'scratch' = 'note') => {
    const now = Date.now();
    const cur = stateRef.current.vehicles;
    const v = cur.find((x) => x.id === vehicleId);
    if (!v) return;
    const next = cur.map((x) => x.id === vehicleId ? {
      ...x,
      notes: kind === 'note' ? (x.notes ? `${x.notes} · ${text}` : text) : x.notes,
      scratch_notes: kind === 'scratch' ? [...(x.scratch_notes || []), `${new Date(now).toLocaleDateString()} ${text}`] : x.scratch_notes,
      updated_at: now,
    } : x);
    setVehicles(next);
    persistSnap({ vehicles: next });
    await queueOp(createOp('vehicle_note', 'insert', { vehicle_id: vehicleId, kind, text, created_at: now }));
  }, [persistSnap, queueOp]);

  const addPhoto = useCallback(async (jobId: string, kind: 'before' | 'after' | 'scratch' | 'issue' | 'key', blob: Blob) => {
    const rec: PendingPhotoRecord = { client_uuid: uuid(), job_id: jobId, shift_id: stateRef.current.shift?.id, kind, taken_at: Date.now(), blob };
    const db = await getDB();
    await putPendingPhoto(rec, db);
    await bumpQueue();
    if (navigator.onLine) await uploadPhotoRecord(rec);
    await bumpQueue();
  }, [bumpQueue, uploadPhotoRecord]);

  const managerReply = useCallback(async (jobId: string, text: string) => {
    const s = sessionRef.current;
    if (!s) return;
    optimisticSeqRef.current++;
    const nextJobs = stateRef.current.jobs.map((j) => (j.id === jobId ? { ...j, manager_reply: text, updated_at: Date.now() } : j));
    setJobs(nextJobs);
    persistSnap({ jobs: nextJobs });
    try {
      if (navigator.onLine && s.token !== 'local') await replyApi(s.token, jobId, text);
    } catch { /* queued below */ }
    await queueOp(createOp('job_event', 'update', {
      job_id: jobId, patch: { manager_reply: text, updated_at: Date.now() },
      message: { kind: 'reply', original_text: text, original_lang: 'ko' }, client_ts: Date.now(),
    }));
  }, [persistSnap, queueOp]);

  const setWorkerPos = useCallback(async (pos: WorkerPos | null) => {
    setWorkerPosState(pos);
    persistSnap({ workerPos: pos });
  }, [persistSnap]);

  const resortFromHere = useCallback(async () => {
    const b = stateRef.current.building;
    const s = sessionRef.current;
    const pos = stateRef.current.workerPos;
    if (!b || !s) return;
    const shifted = stateRef.current.jobs.map((j) => ({ ...j }));
    const queued = shifted.filter((j) => j.status === 'queued' || j.status === 'in_progress');
    const rest = shifted.filter((j) => !(j.status === 'queued' || j.status === 'in_progress'));
    const routed = applyRoute(queued, b, pos ? 'my_floor' : 'default', pos);
    const maxOrder = rest.reduce((m, j) => Math.max(m, j.route_order), 0);
    const rerouted = routed.map((j, i) => ({ ...j, route_order: maxOrder + i + 1 }));
    const all = [...rest, ...rerouted].sort((a, b2) => a.route_order - b2.route_order).map((j, i) => ({ ...j, route_order: i + 1 }));
    setJobs(all);
    persistSnap({ jobs: all });
    if (all.length) await queueOp(createOp('shift_save', 'update', { shift: stateRef.current.shift, jobs: all, route_only: true }));
  }, [persistSnap, queueOp]);

  const closeShift = useCallback(async () => {
    const sh = stateRef.current.shift;
    const s = sessionRef.current;
    if (!sh || !s) return;
    const closed: Shift = { ...sh, status: 'closed' };
    setShift(closed);
    persistSnap({ shift: closed });
    try {
      if (navigator.onLine && s.token !== 'local') await closeShiftApi(s.token, sh.id);
      else await queueOp(createOp('shift_save', 'update', { shift: closed, jobs: [] }));
    } catch {
      await queueOp(createOp('shift_save', 'update', { shift: closed, jobs: [] }));
    }
  }, [persistSnap, queueOp]);

  const switchBuilding = useCallback(async (id: string) => {
    const s = sessionRef.current;
    if (!s) return;
    const gen = sessionGenRef.current;
    try {
      const data = await switchBuildingApi(s.token, id);
      if (gen !== sessionGenRef.current) return;
      if (data?.session) applyServerState(data, { keepRole: true, gen });
      else await refresh();
      showToast(i18nTranslate(stateRef.current.lang, 'bld.active'));
    } catch { showToast(i18nTranslate(stateRef.current.lang, 'bld.save_error')); }
  }, [applyServerState, refresh, showToast]);

  const addBuilding = useCallback(async (name: string, levels: number) => {
    const s = sessionRef.current;
    if (!s) return;
    const gen = sessionGenRef.current;
    const res = await buildingCreateApi(s.token, { name, levels });
    if (gen !== sessionGenRef.current) return;
    if (res?.state) applyServerState(res.state, { keepRole: true, gen });
    else await refresh();
    showToast(i18nTranslate(stateRef.current.lang, 'bld.created'));
  }, [applyServerState, refresh, showToast]);

  const saveCalibration = useCallback(async (floorCode: string, zones: BuildingMap['floors'][number]['zones']) => {
    const b = stateRef.current.building;
    if (!b) return;
    const nextBuilding: BuildingMap = { ...b, floors: b.floors.map((f) => (f.code === floorCode ? { ...f, zones } : f)) };
    setBuilding(nextBuilding);
    persistSnap({ building: nextBuilding });
    await queueOp(createOp('calibration', 'update', { building_slug: b.slug, floor_code: floorCode, zones }));
    showToast(i18nTranslate(stateRef.current.lang, 'bld.saved_calibration'));
  }, [persistSnap, queueOp, showToast]);

  const rotateInvite = useCallback(async (): Promise<string | null> => {
    const s = sessionRef.current;
    if (!s) return null;
    const gen = sessionGenRef.current;
    try {
      const res = await rotateInviteApi(s.token);
      if (gen !== sessionGenRef.current) return null;
      if (res?.code) {
        const ns = { ...s, invite_code: res.code };
        sessionRef.current = ns;
        setSession(ns);
        persistSnap({ session: ns });
        return res.code as string;
      }
    } catch { /* ignore */ }
    return null;
  }, [persistSnap]);

  const translateText = useCallback(async (text: string, target: Lang): Promise<string | null> => {
    if (!text) return '';
    if (target === 'ko') return text;
    const g = glossaryTranslate(text, target);
    if (g.covered) return g.text;
    const memKey = `${target}:${text}`;
    if (trMem.current[memKey]) return trMem.current[memKey];
    if (!trCache.current[target]) {
      try {
        const saved = await kvGet<Record<string, string>>(trKey(target));
        trCache.current[target] = saved ?? {};
      } catch { trCache.current[target] = {}; }
    }
    if (trCache.current[target][text]) {
      trMem.current[memKey] = trCache.current[target][text];
      return trCache.current[target][text];
    }
    const s = sessionRef.current;
    if (!s || s.token === 'local' || typeof navigator === 'undefined' || !navigator.onLine) return null;
    try {
      const res = await translateApi(s.token, [text], target);
      const tr = res.translations?.[0];
      if (tr?.text) {
        trCache.current[target][text] = tr.text;
        trMem.current[memKey] = tr.text;
        kvSet(trKey(target), trCache.current[target]).catch(() => {});
        return tr.text;
      }
    } catch { /* ignore */ }
    return null;
  }, []);

  const leaveAll = useCallback(async () => {
    // One clean exit: local tokens + React state first, then IDB purge and auth logout.
    await logoutAuth();
  }, [logoutAuth]);

  const value = useMemo<AppContextValue>(() => ({
    ready, lang, setLang, session, authToken, authUser, authChecked, company, building, buildings, shift, jobs, vehicles, photos,
    messages, pendingPhotos, workerPos, viewRole, setViewRole, online, queueCount, syncing, lastSync, toast, showToast, t,
    loginWithToken, refreshAuthUser, logoutAuth, onboard, join, startDemo, refresh, syncNow, saveDispatch, mergeDispatch, sendMessage, jobEvent,
    undoDone, updateJob, deleteJob, saveVehicle, addVehicleNote, addPhoto, managerReply, setWorkerPos, resortFromHere, closeShift, switchBuilding,
    addBuilding, saveCalibration, rotateInvite, translateText, leaveAll,
  }), [ready, lang, setLang, session, authToken, authUser, authChecked, company, building, buildings, shift, jobs, vehicles,
    photos, messages, pendingPhotos, workerPos, viewRole, setViewRole, online, queueCount, syncing, lastSync, toast,
    showToast, t, loginWithToken, refreshAuthUser, logoutAuth, onboard, join, startDemo, refresh, syncNow, saveDispatch, mergeDispatch,
    sendMessage, jobEvent, undoDone, updateJob, deleteJob, saveVehicle, addVehicleNote, addPhoto, managerReply, setWorkerPos, resortFromHere,
    closeShift, switchBuilding, addBuilding, saveCalibration, rotateInvite, translateText, leaveAll]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}

export function useT() {
  return useApp().t;
}

export type { LivePayload };
