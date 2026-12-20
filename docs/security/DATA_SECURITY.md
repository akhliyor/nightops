# Data Security — NightOps

How NightOps stores, isolates and protects crew data across Cloudflare D1, private R2, Worker
secrets and AI providers, and the rules every change must keep. Facts come from
`worker/src/index.ts`, `worker/src/*.ts`, `worker/migrations/*`, `wrangler.toml` and
`public/_headers`.

## 1. Data map

| Store | Binding / name | What lives there | Isolation |
|---|---|---|---|
| D1 | `nightops-db` (`DB`) | companies, buildings, company portfolios, operations sessions, shifts, jobs, vehicles, messages, attendance/payroll, job photos register, AI conversations/messages, translations cache, accounts & login sessions, invite codes, email codes, Telegram login codes, rate-limit buckets | every operational row carries `company_id` + `building_slug` taken from the session |
| R2 | `nightops-photos` (`PHOTOS`) | before/after/scratch/issue/key photos | private bucket, no public URL; keys namespaced by company/building/shift/job |
| Workers AI / Gemini / Upstage | API bindings and keys | AI chat, dispatch extraction, translation | only the context of the current request is sent; no storage by us |
| Telegram | Bot API | shift commands, pushes without full plates | chat ids stored on the session row |
| Worker secrets | Cloudflare secrets | bot token, OAuth secrets, API keys (§4) | never in git, never returned by the API |

## 2. D1 rules — tenant-scoped, parameterised SQL

- Every statement uses `env.DB.prepare(sql).bind(...)`; request data is never concatenated into
  SQL. Dynamic parts are fixed allowlists:
  - `JOB_PATCH_FIELDS` guards which job columns a sync `job_event` patch may touch;
  - `IN (…)` lists are generated with `inPlaceholders(n)` and chunked (`chunkArr(..., 80)`) so the
    bound parameter count stays under D1's cap;
  - `PROVIDER_COL` maps provider names to a fixed set of column names for account resolution.
- **Tenant predicate on every operational query.** Reads and writes bind the session's
  `company_id` and `building_slug`, e.g. `WHERE id = ? AND company_id = ? AND building_slug = ?`.
  A job, shift, message, photo or vehicle from another company/building simply is not found.
- Per-worker visibility: a worker (`sess.role === 'worker'` and not demo) only receives jobs where
  `assigned_worker_id` is null or equals the worker's session; `applyJobEvent` refuses a worker's
  patch to a colleague's job; messages are filtered to team broadcasts, messages addressed to the
  worker, and their own (`recentMessages`).
- Cross-tenant references are validated before use: `POST /api/shifts/:id/merge` accepts
  `worker_session_id` only if that session belongs to the same company + building, otherwise the
  job stays in the shared pool; `handleJoin` rejects demo workspaces.
- Multi-row writes use `env.DB.batch([...])` (atomic in D1) — e.g. shift merge job inserts, account
  deletion.
- Never add `env.DB.exec()` with interpolated strings. The outer catch logs the error server-side
  and answers a generic `500 internal_error`; raw SQL text never reaches a client.
- Migrations are numbered files in `worker/migrations/` (`0001_init` … `0008_email_link_tg_open`),
  applied with `wrangler d1 migrations apply nightops-db --remote`.

## 3. Private photo storage (R2)

- Bucket `nightops-photos` is private (no `r2.dev` subdomain, no custom domain).
- Key format: `np/{company_id}/{building_slug}/{shift_id}/{job_id}/{photo_id}.{ext}` — all segments
  are server-generated ids or validated slugs, never a client path.
- Upload: `POST /api/photos` (session required, tenant-scoped to a job the caller can see).
  - ≤ 10 MB (`MAX_UPLOAD_BYTES`);
  - type allowlist `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif` — both the
    declared MIME and the **magic-byte sniff** (`sniffImageMime`) must be in the allowlist; the
    stored content-type is the sniffed one;
  - duplicates are idempotent by `client_uuid` within the company/building.
- Download: only `GET /api/photos/:id/file?token=<operations session token>` — the handler checks
  the token against `sessions`, then fetches the photo row by `(id, company_id, building_slug)`;
  anything else is `401`/`404`. Responses carry `Cache-Control: private, max-age=3600`,
  `nosniff` and no directory listing.
- Deleting an account deletes the R2 objects uploaded by its sessions, then the register rows.
- AI extraction uploads (`POST /api/ai/extract`, ≤10 MB) are parsed in memory, not stored in R2:
  extension allowlist (`png, jpg, jpeg, webp, heic, heif, xlsx, csv, pdf, txt`), MIME must match
  the extension (`EXTRACT_MIME_CHECK`), image magic bytes must prove an image, plus size limits.

## 4. Secrets management

All secrets are Cloudflare Worker secrets (`wrangler secret put NAME`); `.env` / `.dev.vars` are
git-ignored. `wrangler.toml [vars]` carries only public values (`APP_BASE_URL`,
`TELEGRAM_BOT_USERNAME`, `KAKAO_CLIENT_ID`, model names).

| Secret | Used for |
|---|---|
| `SESSION_SECRET` | `np_uid` cookie HMAC, email-code hashing, tg-open signing |
| `GOOGLE_CLIENT_SECRET` | Google OAuth code exchange |
| `KAKAO_CLIENT_SECRET` | Kakao OAuth code exchange |
| `TELEGRAM_BOT_TOKEN` | Bot API and Telegram deep-link sign-in |
| `TELEGRAM_WEBHOOK_SECRET` (optional) | requires Telegram's secret header on `/api/telegram/webhook` when set |
| `GEMINI_API_KEY` | Gemini chat/vision |
| `UPSTAGE_API_KEY` | Upstage Solar chat and document extraction |
| `BREVO_API_KEY`, `MAIL_FROM` | sign-in / link email codes (Brevo) |

## 5. PIPA data minimisation & repository hygiene

- **Licence plates never stored in full.** `plateLast4()` keeps only the last 4 digits at parse
  time and on every row mapper; `redactPlates()` masks plates in `raw_dispatch_text`,
  `raw_line` and stored message text; `stripPlatesForPush()` removes plates from Telegram pushes
  (only floor and pillar are sent). Tests in `tests/parser.test.ts` lock this behaviour.
- No real crew member's personal data in the repository (names in samples are invented; no phone,
  email or account identifiers of the maintainer).
- Photos are private and tenant-scoped; the public surfaces are only: health, catalog,
  `/api/calendar.ics` holidays (plus token-scoped team shifts when a valid token is supplied),
  `GET /api/tts` audio (public so `<audio>` works on iPhone), and the 1-tap demo data (public by
  design, generated fresh per tap).
- Third parties that may receive data during a request: Cloudflare (D1, R2, Workers AI), Google
  (OAuth, Gemini), Kakao (OAuth), Telegram (bot, login deep-links), Brevo (email codes), Upstage
  (chat/document extraction). No analytics or advertising scripts are loaded.
- Retention: operations sessions stay until the account is deleted (no auto-expiry);
  `email_codes` 10-minute TTL, rows older than 24 h past expiry are purged; Telegram login codes
  10 min; tg-open tokens 5 min; identity link codes 15 min; `rate_limits` rows pruned after 25 h;
  1-tap demo companies accumulate until cleaned manually (bounded by the 8/min/IP demo limit).

## 6. Rate limiting & abuse caps

`rateLimitD1(env, key, limit, windowMs)` in `worker/src/index.ts` combines a per-isolate memory
window with an **atomic conditional upsert** in the D1 `rate_limits` table (migration
`0006_rate_limits.sql`). Refusals are `429 { error, code: 'rate_limited' }` with `Retry-After: 60`
(or `300` for daily caps). On a D1 error it fails open (availability), while the memory window
still applies. Live thresholds:

| Route | Limit |
|---|---|
| `POST /api/onboard`, `POST /api/join` | 30 / min per IP |
| `POST /api/onboard { demo: true }` | 8 / min per IP |
| `/api/auth/google`, `/api/auth/kakao`, `/api/auth/telegram-init`, `/api/auth/link/start` | 30 / min per IP |
| `/api/auth/email/*`, `/api/auth/link/email/*` | 20 / min per IP (plus code rules in `AUTH.md`: 30 s gap, 6/h/email, 20/h/IP, 5 attempts/code) |
| `/api/auth/telegram-open`, `/api/auth/telegram-open-link` | 30 / min per IP |
| `GET /api/auth/telegram-poll` | 180 / min per IP |
| `GET/POST /api/tts` | 120 / min per IP |
| `POST /api/ai/chat` | 20 / min per session · 40 / min per IP · 300 requests / day per session |
| `POST /api/ai/extract` | 15 / min per session · 30 / min per IP · 100 / day per session |
| `POST /api/translate` | 30 / min per session · 120 / min per IP · 1,500 / day per session |
| `POST /api/sync` | 60 / min per session |
| `POST /api/messages` | 30 / min per session |
| `POST /api/attendance` | 30 / min per session |
| `POST /api/shift/close` | 20 / min per session |
| `POST /api/shifts/:id/merge` | 20 / min per session · 60 / min per IP |
| `POST /api/jobs/:id/reply` | 60 / min per session |
| `GET /api/reports/:kind.(xlsx\|hwpx\|html\|pdf)` | 30 / min per session |
| `POST /api/photos` | 30 / min per session · 60 / min per IP |

Input caps: chat message ≤800 chars, shift-merge dispatch text ≤20,000 chars, translate batch ≤40
texts × 800 chars, TTS ≤300 chars (`TTS_MAX_CHARS`), uploads ≤10 MB.

## 7. Legal & privacy boundaries

- NightOps is an MIT-licensed independent operations tool. It does not claim affiliation with any
  building, apartment complex or car-wash company; the catalog buildings are public landmarks.
- Crew attendance, payroll and HQ reports are generated server-side per company and only returned
  to a manager (or demo) session of that company.
- Photos belong to the company workspace; they are never public and never sent to third parties
  except the AI extraction endpoints when the crew member explicitly uploads a file there.
- Calendar `.ics` output exposes only Korean public holidays unless a valid team token is supplied,
  in which case only that team's upcoming shifts are added.
- Telegram bot pushes deliberately exclude full licence plates (PIPA minimisation).
