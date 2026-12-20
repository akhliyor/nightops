# Threat Model — NightOps

Covers the live NightOps deployment: the Cloudflare Worker serving the PWA and `/api/*` on
`https://nightops.useclasspilot.com`, D1 `nightops-db`, R2 `nightops-photos`, AI providers and the
Telegram bot `@nightops_uz_bot`. Every mitigation cites code in `worker/src/` or `public/_headers`.

## 1. Assets

| Asset | Why it matters |
|---|---|
| Company workspaces (shifts, jobs, vehicles, messages, attendance, payroll, reports) | operational and personal data of crews |
| Worker accounts & sessions (`users`, `user_identities`, `user_sessions`, `sessions`) | access to a workspace |
| Work photos (`nightops-photos`, `job_photos`) | vehicle photos, scratch notes, keys; private |
| Invite codes (`invite_codes`) | gate to joining a crew workspace |
| AI budgets | Gemini, Upstage and Workers AI quotas/money |
| Platform integrity | D1 size/availability, Worker CPU/memory, domain reputation |
| Repository & secrets | source, migrations, Worker secrets |

## 2. Trust boundaries

1. **Browser / Telegram in-app browser ↔ Worker.** Untrusted headers, JSON, multipart files, query
   strings. Operations sessions via `x-np-token` (or `?token=` on photo/report URLs); login via
   `Authorization: Bearer` / `x-np-auth`; hint cookie `np_uid`.
2. **Worker ↔ D1 / R2 / AI / external providers.** All SQL bound parameters; provider output is
   parsed/normalised before use.
3. **Telegram ↔ webhook.** Optional secret header (`TELEGRAM_WEBHOOK_SECRET`) verified in constant
   time when configured.
4. **OAuth return origins.** Only `https://nightops.useclasspilot.com` (+ localhost dev) via
   `isAllowedAuthOrigin`.

## 3. Threat actors and mitigations

### T1. Cross-tenant access (IDOR)

*Goal:* a worker or another company reads/modifies jobs, messages, photos, attendance or reports
of a different crew / colleague.

- Every operational handler binds `company_id` and `building_slug` from the operations session
  `sess`; foreign ids are simply not found.
- Workers only receive their own + unassigned jobs (`visibleJobsFor`, `seesAllJobs`); a worker's
  `job_event` patch to a colleague's job is ignored; messages are visibility-filtered
  (`recentMessages`).
- `worker_session_id` supplied to shift merge is validated against the same company + building.
- Photos are fetched only via `GET /api/photos/:id/file?token=…` where the session's company and
  building must match the photo row.
- Demo workspaces (`co_demo_*`) cannot be joined (`handleJoin`), never resumed for real accounts
  (`latestOpsSessionForUser`), and are isolated by their own `company_id`.
- `POST /api/buildings` and `POST /api/invites/rotate` are manager-only (a worker can no longer add
  buildings to the portfolio or invalidate the crew invite code).

### T2. Role escalation / privilege abuse

- `sess.role` comes only from the server-side `sessions` row created by `/api/onboard` or
  `/api/join`; request bodies cannot set it on an existing session.
- Manager-only routes check `sess.role !== 'manager' && !sess.demo` → `403`.
- `sess.demo` is set only by `handleDemoOnboard` for a brand-new demo company; a real account can
  never acquire a demo session and a demo session cannot touch real rows.
- The demo role toggle is a client view switch (`viewRole`) that is applied only when
  `sess.demo` is true.

### T3. Quota / resource abuse (cost, D1/R2 growth)

| Attack | Mitigation |
|---|---|
| AI chat loop | 20/min per session + 40/min per IP + 300/day per session (atomic D1 counter) |
| Repeated photo/file extraction | 15/min per session + 30/min per IP + 100/day per session; 10 MB cap; magic-byte MIME check |
| Translate batch hammering Workers AI | 30/min + 1,500/day per session, 120/min per IP; ≤40 texts × 800 chars |
| Demo-tap flooding (each seeds a workspace) | `demo:` 8/min per IP, on top of the 30/min onboard cap |
| Onboard / join spam | 30/min per IP; invite slot cap 5 + bonus (max +3); join requires a valid non-revoked code |
| Email-code mail pumping | 20/min per IP, 30 s resend gap, 6/h per email, 20/h per IP, 5 attempts/code, single use |
| Auth start/poll floods | OAuth/Telegram init 30/min per IP, Telegram handoff 30/min, poll 180/min |
| Sync / message / upload / report loops | sync 60/min, messages 30/min, attendance 30/min, shift close 20/min, merge 20/min, reply 60/min, reports 30/min, photos 30/min per session + 60/min per IP |
| TTS synthesis flood | 120/min per IP |
| Guess invite codes | 15 bits of randomness + 30/min/IP on join + worker slot cap + rotate/revoke |

`rateLimitD1` uses an atomic conditional upsert in `rate_limits` (no SELECT-then-UPDATE race) plus
a memory fast path; refusal is `429` with `Retry-After`.

### T4. Authentication attacks

- **OAuth CSRF / open redirect:** random state stored in `HttpOnly` `np_oauth_state` cookie and
  compared at callback; return origins allowlisted (`isAllowedAuthOrigin`); link nonces are random
  and single-use (`identity_link_codes`).
- **Code brute force:** 6-digit code, 5 atomic attempts per code, 10-minute TTL, per-IP 20/min
  gate, hourly caps per email/IP.
- **Account takeover by linking:** another account's provider identity or email is refused (409 /
  `conflict`); only a provider-only ghost (no ops sessions, single identity) may be folded.
- **Session token theft:** login tokens are 256-bit random, stored only as SHA-256 hashes; the
  `np_uid` cookie is HMAC-signed and fails closed without `SESSION_SECRET`; operations tokens are
  160-bit server-generated ids.
- **Webhook spoofing:** optional `TELEGRAM_WEBHOOK_SECRET` header check on
  `/api/telegram/webhook`.
- **Logout/Cookie misuse:** logout deletes the `user_sessions` row (by hash) and clears `np_uid`.

### T5. XSS / injection

- React renders all untrusted text as text nodes (no `dangerouslySetInnerHTML`/`innerHTML` in the
  app). Users' notes/tags/names are never inserted as HTML.
- Uploads are re-typed by magic bytes and the stored content type is the sniffed image MIME;
  responses carry `nosniff`, so an uploaded file can never become script on this origin.
- All responses carry a strict CSP (`default-src 'self'; script-src 'self' 'unsafe-inline';
  style-src 'self' 'unsafe-inline'; img-src/media-src 'self' data: blob:; connect-src 'self';
  frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`), HSTS, DENY
  framing, strict referrer and a narrow permissions policy (camera + geolocation self only).
- CORS is limited to the canonical origin (`https://nightops.useclasspilot.com`) with
  `Vary: Origin` — no `*` wildcard.

### T6. Data leak via links

- Photo URLs carry the operations session token in the query string (`?token=`), because `<img>`
  cannot send headers. `Referrer-Policy: strict-origin-when-cross-origin` prevents it leaking in a
  `Referer` to other origins; the token is scoped to one company/building. (See residual risks.)
- Calendar ICS with a token adds only that team's upcoming shifts; without a token only public
  holidays.
- Public demo data is generated per demo tap and contains only invented sample values.

### T7. Secret leakage / error hygiene

- Secrets live only as Cloudflare Worker secrets; `.env`/`.dev.vars` are git-ignored.
- Errors: the outer catch logs to `console.error` and returns `500 { error: 'internal error' }` —
  no stack traces, SQL or env values.
- No personal data in the repository; sample names/dispatches are invented.

### T8. Supply chain & AI prompt injection

- Dependencies limited to React, three, idb, lucide-react, motion, fontsource fonts and dev
  tooling, pinned by `package-lock.json`; CI runs vitest + tsc.
- No third-party scripts or analytics in the PWA; fonts are bundled (`@fontsource`).
- AI answers are parsed for a small structured `action` (`parseAction` in `worker/src/ai.ts`) and
  only an allowlisted reroute action can be returned; the model cannot execute server-side tools.
  Context includes only the current workspace the session may already see (`visibleJobsFor`).

## 4. Residual risks (known and accepted)

1. **No expiry on operations sessions and tokens in query strings.** The `sessions.token` row has
   no timer and appears in photo URLs; anyone holding a shared link or device copy can read that
   workspace's photos until the account is deleted. Rotating a worker's session/removing them from
   the crew and expiring ops sessions would tighten this.
2. **Invite codes have ~15 bits of randomness** per code (3 random symbols of a 32-char alphabet)
   and stay valid until rotated; confidentiality rests on the join rate limit (30/min/IP). Rotate
   invite codes when a crew changes.
3. **Raw IP addresses in `rate_limits` bucket keys** for IP-scoped buckets; rows are pruned after
   ~25 h. IP hashing (as done in Iqra's new rate limiter) would be a further privacy improvement.
4. **Telegram webhook secret is optional.** Until `TELEGRAM_WEBHOOK_SECRET` is set as a Worker
   secret and Telegram's `setWebhook` is called with a matching `secret_token`, anyone can POST
   updates to the webhook URL; effects are bounded to bot replies for known chat ids.
5. **Rate limiting fails open on a D1 hiccup** (memory window still applies); provider-side
   quotas/billing alerts remain the second line of defence.
6. **Demo workspaces accumulate** (each 1-tap demo is a new `co_demo_*` company with seeded
   history); creation is capped at 8/min/IP but periodic cleanup is manual.
7. **Shared NAT addresses** share IP bucket thresholds (auth 30/min, AI IP 40/min) while
   per-session limits still protect; a large crew behind one Wi-Fi may hit IP caps earlier.
8. **`SESSION_SECRET` is required for cookie/email-code security.** If it is missing the
   `np_uid` cookie fails closed and email codes fall back to a constant key — production must keep
   the secret configured.
