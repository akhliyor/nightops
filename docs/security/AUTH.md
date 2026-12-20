# Authentication, Sessions & Roles — NightOps

This document describes authentication exactly as implemented in `worker/src/index.ts`
(`handleAuth`, `authUser`, `authSession`, `handleOnboard`, `handleJoin`) and
`worker/src/telegram-bot.ts`.

## 1. Two session layers

NightOps deliberately separates **who the person is** (login session) from **which crew workspace
they are working in** (operations session).

| Layer | Table | Token | Stored as | Lifetime | Presented by |
|---|---|---|---|---|---|
| Login session | `user_sessions` | 32 random bytes (base64url) from `openLoginSession()` | **SHA-256 hash only** (`token_hash`) | 30 days (`SESSION_DAYS`) | `Authorization: Bearer <token>` or `x-np-auth: <token>` |
| Operations ("shift") session | `sessions` | `tk…` (two 80-bit `uid()` values) | token column in D1 | stays until the account is deleted (no timer) | `x-np-token: <token>` header on API calls, `?token=` on photo/report links |

- `authUser(env, request)` hashes the login token with SHA-256 and joins `user_sessions` to
  `users`; expired rows are deleted on sight.
- `authSession(env, request, url)` looks up the operations session by token and returns the
  `sessions` row (`id`, `company_id`, `building_slug`, `role`, `name`, `lang`, `demo`, `user_id`).
  Every operational route runs only after this lookup and `touchSession` updates `last_seen_at`.
- Logout: `POST /api/auth/logout` deletes the `user_sessions` row for the presented bearer token
  (SHA-256 lookup) and clears the hint cookie. Deleting an account removes both layers (§7).
- One-account hint cookie: `np_uid = userId.expires.hmac` where `hmac = HMAC-SHA-256(SESSION_SECRET,
  "userId.expires")` truncated to 32 hex chars, `HttpOnly; SameSite=Lax; Secure` on HTTPS,
  30 days. `authUserFromCookie()` fails closed when `SESSION_SECRET` is missing or the signature is
  wrong. The cookie is only used to attach a new provider login to the same person and to prefill
  link flows — it is never accepted as a bearer token for data routes.

## 2. Sign-in methods

### 2.1 Google OAuth 2.0

- `GET /api/auth/google` → 302 to Google with `state = nonce.b64url(origin)`; the same state is set
  in the `HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=600` cookie `np_oauth_state`.
- `GET /api/auth/google/callback` verifies the state cookie, exchanges the code server-side with
  `GOOGLE_CLIENT_SECRET`, reads the verified email/profile, resolves the account through
  `upsertUserBy` and redirects to `<app>/?auth=ok&token=<login token>`.
- Return origins come only from `isAllowedAuthOrigin()` — `https://nightops.useclasspilot.com` plus
  localhost/127.0.0.1 for development — so the state cannot become an open redirect.

### 2.2 KakaoTalk OAuth 2.0

- `GET /api/auth/kakao` → Kakao authorize (dedicated NightOps Kakao app; client id is a public var,
  `KAKAO_CLIENT_SECRET` is a Worker secret); same state cookie pattern.
- `GET /api/auth/kakao/callback` checks state, exchanges the code server-side, reads the profile and
  resolves the account. Verified Kakao email can auto-link to an existing account (§4).

### 2.3 Telegram one-tap

- `POST/GET /api/auth/telegram-init` creates a one-time `login_…` code in `telegram_login_codes`
  (10-minute TTL) and returns `https://t.me/nightops_uz_bot?start=<code>` (plus `link: true` when a
  signed-in account is present).
- `GET /api/auth/telegram-poll?code=login_…` returns `pending` until the bot confirms the code, then
  returns the login token **once** (a second poll marks it `claimed`/`expired`).
- `POST /api/auth/telegram-open { token }` redeems the one-time handoff minted by the bot ("open in
  app") — payload `userId.exp.nonce` signed with HMAC-SHA-256 under `SESSION_SECRET`, **5-minute**
  TTL (`TG_OPEN_TTL_MS`), single-use (`tg_open_tokens` consumed once).
- `POST /api/auth/telegram-open-link` (signed in) mints such a handoff URL for the current account.

### 2.4 6-digit email code

- `POST /api/auth/email/start { email }` — sends a code with Brevo from `MAIL_FROM`; answers
  `503 mail_not_configured` when mail is not configured.
- `POST /api/auth/email/verify { email, code }` — creates a new account or resolves the existing one
  by verified email and opens a login session.

| Rule | Value |
|---|---|
| TTL | 10 minutes |
| Stored form | `SHA-256(SESSION_SECRET : "nightops-email" : email : code)` |
| Max attempts per code | 5 — reserved atomically (`UPDATE … WHERE attempts < 5`) |
| Single use | `consumed_at` conditional update |
| Resend gap | 30 seconds per email/purpose |
| Hourly cap | 6 codes per email · 20 per IP (`email_codes`) |
| Per-IP request cap | 20/min on `/api/auth/email/*` and `/api/auth/link/email/*` |

### 2.5 Linking an email to a signed-in account

`/api/auth/link/email/start` + `/verify` send and check a `link`-purpose code bound to the user's
id (`user_id` column); if the address already belongs to **another** account the route answers
`409 email_taken` — it never takes over. `POST /api/auth/link/start` creates Google/Kakao link
nonces (`identity_link_codes`, 15-minute window) or a Telegram `login_` code bound to
`link_user_id`. `GET /api/auth/identities` lists the linked providers.

## 3. Joining a crew workspace

- `POST /api/onboard` — creates a company, links/creates the building, generates a worker invite
  code and an **operations session** (`role` = `worker` or `manager`, `demo = 0`). When the body
  carries `auth_token` the session is attached to that login account (`user_id`). Capped at
  30/min/IP.
- `POST /api/join { code, name, lang }` — joins an existing workspace with a `XXX-XXX` invite code
  (`invite_codes`, revocable). Demo workspaces (`preset_key = 'demo'` or `co_demo_*` company ids)
  are refused with `404 invalid_code`; worker slots are limited to **5 + referral bonus (max +3)**.
  Capped at 30/min/IP.
- Invite codes are 3-letter prefix + 3 random characters from a 32-character alphabet
  (`CODE_ALPHABET`). Managers can rotate (`/api/invites/rotate`) or mint a manager invite
  (`/api/invites/manager`, manager/demo only).
- `POST /api/onboard { demo: true }` — the public 1-tap demo: creates an isolated demo company
  (`co_demo_…`, `preset_key = 'demo'`), a demo operations session with `demo = 1`, seeded sample
  jobs/history. Capped at **8/min/IP** (`demo:*`).

## 4. One person, one account

`upsertUserBy()` resolves a provider login in this order:

1. **Explicit link** (link token / link code from a signed-in account) → attach to that user.
2. **Returning identity** (`user_identities` unique `(provider, provider_user_id)`, then legacy
   `users.<provider>_id` column) → same user.
3. **Verified email** (Google verified email / verified Kakao email) → attach to the account that
   already owns that address instead of creating a duplicate.
4. Otherwise → new user row (`us_…`); accounts without a real email get a synthetic
   `provider_externalId@login.nightops.app` key that is never shown.

Conflicts: if a provider identity belongs to a different account, the link is refused (`/?linked=conflict`)
unless that owner is a **provider-only ghost** — no operations `sessions` row, only this one
identity, no other provider columns. Only then does `foldProviderOnlyAccount()` move the identity
and login sessions to the real account and delete the ghost row. Real accounts are never merged
automatically.

## 5. Brute-force protection

- Email/password guessing is not possible (there are no passwords). Code guessing is bounded by the
  atomic 5-attempt cap per code, the 10-minute TTL, and the D1 rate limits (`emailauth:*` 20/min
  per IP; `auth:*` 30/min per IP on OAuth starts and Telegram init; `tgauth:*` 30/min per IP on
  Telegram handoff endpoints; `authpoll:*` 180/min per IP on the poll endpoint).
- `rateLimitD1` writes to the shared `rate_limits` table with an atomic conditional upsert and a
  per-isolate memory fast path; refusals are `429 { error, code: 'rate_limited' }` with `Retry-After`.
- The Telegram webhook accepts an optional secret: when `TELEGRAM_WEBHOOK_SECRET` is set, requests
  must carry Telegram's `X-Telegram-Bot-Api-Secret-Token` header (constant-time compare) or get
  `403 bad_webhook_secret`.

## 6. Roles and demo-only role switching

- The role is a column on the operations `sessions` row: `manager` or `worker`. Every
  manager-only endpoint checks `sess.role !== 'manager' && !sess.demo` → `403 forbidden`
  (attendance, team settings, invites — rotate and manager invite, slot/share bonus, shift close,
  reports, creating/linking a custom building, Telegram command sync).
- Data visibility: `seesAllJobs(sess)` is true for managers (and demo) and false for workers;
  `visibleJobsFor()` hides colleagues' assigned jobs from a worker (`assigned_worker_id` null or
  equal to the worker's session). Managers' reads are scoped to `sess.company_id` +
  `sess.building_slug`.
- `sess.demo` is set **only** by `handleDemoOnboard` on a brand-new `co_demo_*` company. Demo
  workspaces cannot be joined (`handleJoin` rejects them) and `latestOpsSessionForUser()` never
  resumes a demo session for a real account. Because every query filters on the session's
  `company_id`/`building_slug`, a demo session can only ever touch its own seeded demo rows.
- **Role switching is demo-only** and exists on the client as a view toggle (`viewRole` in
  `src/lib/store.tsx`, applied only when `sess.demo` is true). The server-side `role` never changes
  through the UI; switching to the manager demo or worker demo calls `POST /api/onboard { demo: true }`
  which creates a separate demo session.

## 7. Account deletion — `DELETE /api/auth/account`

A signed-in account (login token) deletes itself by sending `{ confirm }`:

- If the account has a real email, `confirm` must equal that email (case-insensitive).
- Provider-only accounts without a real email confirm with one of `o'chirish`, `delete` or `삭제`
  (`isAccountDeleteConfirm`).

The handler then:

1. Finds the person's operations sessions (`sessions WHERE user_id = ?`), lists the R2 photo keys
   uploaded by those sessions (`job_photos.uploaded_by`) and deletes the objects from
   `nightops-photos` in batches of 100.
2. Runs one atomic `env.DB.batch([...])` that deletes: `job_photos`, `messages`,
   `ai_messages`, `ai_conversations` (via `user_key`), `user_identities`, `user_sessions`,
   `identity_link_codes`, `telegram_login_codes`, `tg_open_tokens`, `email_codes`, `sessions` and
   finally the `users` row; it unassigns jobs (`assigned_worker_id = NULL`), anonymises the
   attendance name to `—`, and clears any `telegram_chat_id` references.
3. Verifies the `users` row is gone (`500 delete_failed` if not) and clears the `np_uid` cookie.

## 8. Environment secrets used by auth

Configured with `wrangler secret put` (never in git): `SESSION_SECRET` (uid-cookie HMAC, email-code
hashing, tg-open signing), `GOOGLE_CLIENT_SECRET`, `KAKAO_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`,
optional `TELEGRAM_WEBHOOK_SECRET`, `BREVO_API_KEY`, `MAIL_FROM`. Public identifiers in
`wrangler.toml [vars]`: `APP_BASE_URL`, `TELEGRAM_BOT_USERNAME`, `KAKAO_CLIENT_ID`, AI model names.
