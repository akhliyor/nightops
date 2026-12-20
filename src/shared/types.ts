// NightOps v2 shared domain types (client + worker + tests) — KO / UZ only

export type Lang = 'ko' | 'uz';
export const LANGS: Lang[] = ['ko', 'uz'];
export const LANG_NAMES: Record<Lang, string> = {
  ko: '한국어',
  uz: "O'zbekcha",
};
export const LANG_SHORT: Record<Lang, string> = { ko: 'KO', uz: 'UZ' };

export type Role = 'manager' | 'worker';

export interface Zone {
  code: string; // A..F
  x: number; // 0..1 normalized top-left
  y: number;
  w: number;
  h: number;
  pillar_start: string; // A01
  pillar_end: string; // A24
  sort_order: number;
}

export interface FloorMap {
  code: string; // B1..B5
  level_order: number; // 1 = closest to ground
  zones: Zone[];
}

export interface BuildingMap {
  slug: string;
  name: string;
  name_ko?: string;
  address?: string;
  region?: string;
  underground_levels: string;
  total_spaces: number;
  area_residential?: number;
  area_commercial?: number;
  source: 'catalog' | 'custom';
  is_catalog: boolean;
  floors: FloorMap[];
  floor_alias?: Record<string, string>; // "5층" -> "B5"
  floor_order?: string[]; // default B5->B1
  wash_window?: string;
  access_notes?: string;
}

export interface CompanyPreset {
  key: string;
  name: string;
  name_ko: string;
  tagline?: string;
}

export type TagKey =
  | 'scratch_caution'
  | 'wax'
  | 'sticker'
  | 'all_glass'
  | 'glass_coating'
  | 'lower_body'
  | 'wheel'
  | 'interior'
  | 'trunk'
  | 'mats'
  | 'key_handover'
  | 'ev_caution'
  | 'extra_care'
  | 'cannot_locate';

export interface TagDef {
  key: TagKey;
  ko: string;
  uz: string;
  extra_sec: number;
  photos: number;
  color: 'red' | 'amber' | 'violet' | 'cyan' | 'emerald' | 'slate';
  icon: string;
}

export interface Job {
  id: string;
  shift_id: string;
  company_id?: string;
  building_id?: string;
  floor_code: string;
  pillar_code: string;
  plate: string | null;
  plate_key: string | null;
  model_text: string | null;
  tags: TagKey[];
  note_original: string | null;
  note_translated?: Record<string, string>;
  assigned_worker_id?: string | null;
  assigned_session_id?: string | null;
  assigned_name?: string | null;
  route_order: number;
  route_section?: string;
  walk_seconds_est?: number;
  status: 'queued' | 'in_progress' | 'done' | 'skipped' | 'issue' | 'cant_find';
  source: 'dispatch_parse' | 'manual' | 'demo';
  raw_line?: string | null;
  needs_review?: boolean;
  confidence?: number;
  started_at?: number | null;
  done_at?: number | null;
  duration_sec?: number | null;
  skip_reason?: string | null;
  issue_note?: string | null;
  manager_reply?: string | null;
  client_uuid?: string;
  photo_count?: number;
  created_at?: number;
  updated_at?: number;
}

export interface Shift {
  id: string;
  company_id: string;
  building_id: string;
  date: string; // YYYY-MM-DD
  starts_at: number;
  ends_at: number;
  status: 'draft' | 'dispatched' | 'active' | 'closed';
  raw_dispatch_text?: string | null;
  floor_order?: string[];
  created_at?: number;
}

export interface Vehicle {
  id: string;
  company_id?: string;
  building_id?: string;
  plate_key: string;
  plate_display: string;
  model: string;
  color: string;
  size_class?: string;
  notes: string;
  scratch_notes: string[];
  last_floor_code?: string | null;
  last_pillar_code?: string | null;
  last_washed_at?: number | null;
  seen_count: number;
  created_at?: number;
  updated_at?: number;
  client_uuid?: string;
}

export interface VehicleNote {
  id: string;
  vehicle_id: string;
  kind: 'note' | 'scratch' | 'parking' | 'preference';
  text: string;
  created_at: number;
}

export interface JobPhoto {
  id: string;
  job_id: string;
  shift_id?: string;
  kind: 'before' | 'after' | 'scratch' | 'issue' | 'key';
  r2_key?: string;
  taken_at: number;
  uploaded_at?: number;
  client_uuid: string;
  local_blob?: Blob;
  url?: string;
}

export interface Session {
  id: string;
  token: string;
  company_id: string;
  company_name: string;
  company_name_ko?: string;
  company_preset_key?: string | null;
  company_unverified?: boolean;
  building_id: string;
  building_slug: string;
  role: Role;
  name: string;
  lang: Lang;
  invite_code?: string;
  demo?: boolean;
  telegram_linked?: boolean;
  user_id?: string | null;
  created_at?: number;
}

export interface CompanyPublic {
  id: string;
  name: string;
  name_ko?: string | null;
  preset_key?: string | null;
  is_preset?: boolean;
  verified?: boolean;
  trust?: 'verified' | 'unverified' | 'own';
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  via: 'google' | 'kakao' | 'telegram';
  identities?: UserIdentity[];
}

export interface UserIdentity {
  provider: 'google' | 'kakao' | 'telegram' | string;
  provider_user_id?: string;
  email?: string | null;
  display_name?: string | null;
  created_at?: number;
}

export interface AttendanceRecord {
  id?: string;
  session_id: string;
  worker_name?: string | null;
  date: string;
  status: 'present' | 'sick' | 'absent';
  note?: string | null;
  updated_at?: number;
}

export interface PayrollSettings {
  monthly_rate: number;
  daily_rate: number;
}

export interface TeamDayStat {
  date: string;
  total: number;
  done: number;
  avg_sec: number | null;
  issues: number;
  workers: Record<string, { done: number; avg_sec: number | null; issues: number }>;
}

export interface TeamWorker30 {
  id: string;
  name: string;
  nights: number;
  cars: number;
  avg_sec: number | null;
  issues: number;
  issue_rate: number;
  weekly: Array<{ week_start: string; cars: number; avg_sec: number | null }>;
}

/** In-app 팀장님 ↔ worker message (also used for new-car drops) */
export interface ChatMessage {
  id: string;
  shift_id: string | null;
  job_id?: string | null;
  from_role: 'manager' | 'worker' | 'system';
  from_name: string;
  to_session_id?: string | null;
  original_text: string;
  original_lang?: string;
  translations?: Record<string, string>;
  kind: 'chat' | 'reply' | 'cant_find' | 'issue' | 'new_car' | 'drop' | string;
  created_at: number;
  read_by_worker?: boolean;
}

export interface WorkerStat {
  session_id: string;
  name: string;
  role: string;
  lang: string;
  done: number;
  skipped: number;
  issues: number;
  cant_find: number;
  in_progress: number;
  avg_sec: number | null;
  last_seen_at?: number | null;
  online?: boolean;
  current_job?: Job | null;
  telegram_linked?: boolean;
}

export interface LivePayload {
  shift: Shift | null;
  jobs: Job[];
  workers: WorkerStat[];
  alerts: Job[];
  messages?: ChatMessage[];
  fetched_at: number;
}

export interface ParsedJob {
  temp_id: string;
  floor: string;
  pillar: string;
  plate: string | null;
  plate_key: string | null;
  model_text: string | null;
  tags: TagKey[];
  note_original: string | null;
  confidence: number;
  needs_review?: boolean;
  raw_line: string;
}

export interface ParseResult {
  parser_version: string;
  floor_alias: Record<string, string>;
  floor_hint_order: string[];
  jobs: ParsedJob[];
  unresolved: string[];
}

export interface CatalogCompany {
  key: string;
  name_ko: string;
  name: string;
}

export type SyncOpEntity =
  | 'job_event'
  | 'job_delete'
  | 'job_upsert'
  | 'shift_save'
  | 'vehicle_save'
  | 'vehicle_note'
  | 'message'
  | 'photo_meta'
  | 'calibration'
  | 'building_create';

export interface SyncOp {
  client_uuid: string;
  entity: SyncOpEntity;
  op: 'insert' | 'update' | 'delete';
  payload: Record<string, unknown>;
  client_ts: number;
  tries?: number;
}
