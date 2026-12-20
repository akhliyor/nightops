# Security Policy — NightOps

NightOps handles operational data for underground car-wash crews — shift dispatches, worker names,
vehicle notes and work photos. It is a Cloudflare Worker (static PWA + REST API on
`https://nightops.useclasspilot.com`), D1 `nightops-db`, private R2 `nightops-photos`, Workers AI /
Gemini / Upstage, and the Telegram bot **[@nightops_uz_bot](https://t.me/nightops_uz_bot)**. We take
reports about this repository, the live app and the bot seriously.

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.**

Report privately by messaging the NightOps Telegram bot **[@nightops_uz_bot](https://t.me/nightops_uz_bot)**
with the subject line `SECURITY`, or use GitHub's private vulnerability reporting
(**Security → Report a vulnerability**) on this repository
(<https://github.com/akhliyor/nightops/security/advisories/new>).

Please include:

- the affected URL, endpoint or commit;
- clear reproduction steps (a curl command or screenshots help);
- potential impact (what data or action could be reached);
- whether the issue was found on the live app, the Telegram bot or local code.

We aim to acknowledge reports within **48 hours** and to follow up with a fix or mitigation
timeline. Please give us reasonable time to fix the issue before public disclosure, and only test
against accounts/workspaces you own. Never run denial-of-service, volumetric or spam tests against
the live service.

## Scope

In scope:

- `https://nightops.useclasspilot.com` (PWA static assets, REST API, OAuth callbacks, photo serving)
- `@nightops_uz_bot` (Telegram bot webhook and Telegram sign-in flows)
- tenant isolation between companies, buildings and workers
- source code and migrations in this repository

Out of scope:

- denial-of-service, volumetric load or rate-limit stress testing against production
- spam or social engineering of crew members
- findings that only affect demo workspace data (the 1-tap demo is public by design)
- issues in third-party services (Google, Kakao, Telegram, Cloudflare, Brevo, Upstage/Gemini) not
  caused by our integration

## Security documentation

The engineering reference lives in [`docs/security/`](docs/security/):

| Document | What it answers |
|---|---|
| [`docs/security/AUTH.md`](docs/security/AUTH.md) | Google, KakaoTalk, Telegram and 6-digit email sign-in, the two session layers, invite codes, roles/demo mode, account deletion |
| [`docs/security/DATA_SECURITY.md`](docs/security/DATA_SECURITY.md) | D1 tenant-scoped SQL rules, private R2 photo isolation, secrets, PIPA data minimisation, rate limits |
| [`docs/security/THREAT_MODEL.md`](docs/security/THREAT_MODEL.md) | Assets, threat actors and the exact code mitigation for each threat |
| [`docs/security/SECURITY_CHECKLIST.md`](docs/security/SECURITY_CHECKLIST.md) | Mandatory pre-ship checklist for every PR and AI coding pass |

## Security design (what we already do)

- **PIPA data minimisation** — licence plates are truncated to the last 4 digits at parse time
  (`plateLast4`); raw dispatch text is redacted before storage (`redactPlates`); Telegram pushes
  never include full plates (`stripPlatesForPush`).
- **Tenant & per-worker isolation** — every operational query binds the session's `company_id` and
  `building_slug`; workers only see their own jobs plus the unassigned pool, managers see their own
  workspace (`visibleJobsFor`).
- **Private photos** — work photos live in a private R2 bucket (`nightops-photos`) and are served
  only through a session-authorised endpoint (`/api/photos/:id/file`), with magic-byte sniffing on
  upload.
- **Authentication** — passwordless Google OAuth, KakaoTalk OAuth, Telegram one-tap sign-in and
  6-digit email codes; login session tokens are stored only as SHA-256 hashes (`user_sessions`),
  and the one-account hint cookie is HMAC-signed (`np_uid`, `HttpOnly`, `SameSite=Lax`).
- **Rate limiting & abuse caps** — D1-shared, atomic fixed-window counters (`rate_limits` table)
  on auth, email codes, AI chat/extract/translate, uploads, reports, sync and shift merges, with a
  per-isolate memory fast path. Email codes are single-use with a 5-attempt cap.
- **Hardened responses** — `nosniff`, `X-Frame-Options: DENY`, referrer policy, permissions
  policy, HSTS and a strict `Content-Security-Policy` on every response; CORS limited to the
  canonical origin (no wildcard); OAuth redirect allowlist.
- **No secrets in the repository** — API keys, OAuth secrets and the Telegram bot token live as
  Cloudflare Worker secrets (`wrangler secret put`); `.env` / `.dev.vars` are git-ignored.

## Recognition

There is no paid bug-bounty program. Responsible disclosures are credited here once a fix is
deployed, unless you prefer to stay anonymous.

Thanks for helping keep NightOps crews safe.
