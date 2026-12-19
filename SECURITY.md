# Security Policy

NightOps handles operational data for car-wash crews — shift dispatches, worker names, vehicle notes and work photos. We take reports about this repository, the live app (`https://nightops.useclasspilot.com`) and its Telegram bot (`@nightops_uz_bot`) seriously.

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.**

Report privately by messaging the NightOps Telegram bot **[@nightops_uz_bot](https://t.me/nightops_uz_bot)** with the subject line `SECURITY`, or use GitHub's private vulnerability reporting (**Security → Report a vulnerability**) on this repository.

Please include:

- affected URL, endpoint or commit,
- clear reproduction steps (a curl command or screenshots help),
- potential impact (what data or action could be reached),
- whether the issue was found on the live app, the Telegram bot, or local code.

We aim to acknowledge reports within **48 hours** and to follow up with a fix or mitigation timeline. Please give us reasonable time to fix the issue before any public disclosure, and only test against accounts/workspaces you own.

## Scope

In scope:

- `https://nightops.useclasspilot.com` (web app, REST API, OAuth callbacks)
- `@nightops_uz_bot` (Telegram bot webhook)
- Source code in this repository

Out of scope: denial-of-service / volumetric attacks, spam, social engineering of crew members, and findings that only affect demo data displayed publicly.

## Security design (what we already do)

- **PIPA data minimisation** — licence plates are truncated to the last 4 digits at parse time; raw dispatch text is masked before storage; Telegram pushes never include plates, only floor and pillar.
- **Tenant & per-worker isolation** — every API route is scoped to the caller's company, building and session. Workers only see their own jobs plus the shared pool; managers only see their own workspace.
- **Private photos** — work photos live in a private Cloudflare R2 bucket and are served only through a session-authorised endpoint (no public objects or links).
- **Authentication** — passwordless Google OAuth, KakaoTalk OAuth and Telegram one-tap login, plus a 6-character invite-code join flow. Sessions are signed and stored as HMAC hashes (`SESSION_SECRET`).
- **Rate limiting & upload sniffing** — auth, invite-code and AI endpoints are rate-limited in D1; uploads are size-limited and magic-byte sniffed.
- **Hardened responses** — strict security headers (`X-Frame-Options: DENY`, `nosniff`, referrer policy, permissions policy) and an OAuth redirect allowlist.
- **No secrets in the repository** — API keys, OAuth secrets and the Telegram bot token live as Cloudflare Worker secrets and are never committed; `.env` / `.dev.vars` are git-ignored.

Thanks for helping keep NightOps crews safe.
