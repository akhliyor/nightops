# Security Checklist — NightOps

Mandatory checklist for **every pull request and every AI coding pass** before merge or deploy.
Tick each item or state why it does not apply. Companion documents:
[`AUTH.md`](AUTH.md) · [`DATA_SECURITY.md`](DATA_SECURITY.md) · [`THREAT_MODEL.md`](THREAT_MODEL.md).

## 1. Before writing code

- [ ] `git fetch origin && git checkout main && git pull --ff-only origin main`, then a feature
      branch. `main` is protected; ship through a PR.
- [ ] Read the plan and the real handlers/tables the change touches; never guess column names.
- [ ] No existing control is weakened without an explicit decision recorded in the PR body.

## 2. Tenant isolation & authorization

- [ ] Every new/changed operational query binds `company_id` and `building_slug` from the session
      (or an explicit ownership predicate), on reads **and** writes.
- [ ] Per-worker visibility is preserved: workers never see colleagues' assigned jobs or private
      messages (`visibleJobsFor`, `recentMessages`).
- [ ] Manager-only routes keep `if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403)`.
- [ ] Request bodies never set `role`, `demo`, `company_id` or `user_id` of an existing session.
- [ ] Demo workspaces stay sandbox-only: cannot be joined by invite, never resumed for real
      accounts, and never able to reference real company ids.
- [ ] New tables/R2 prefixes are covered by `DELETE /api/auth/account` and by any delete route.
- [ ] Auth routes preserve: OAuth state cookie match + allowlisted origin, link nonce single-use,
      conflict `409` instead of takeover, 5-attempt atomic code cap and hourly caps.

## 3. SQL & data

- [ ] All SQL uses `env.DB.prepare(...).bind(...)`. No request value is concatenated. Dynamic
      identifiers come only from a constant allowlist (`JOB_PATCH_FIELDS`, `PROVIDER_COL`).
- [ ] `IN (…)` lists use `inPlaceholders(n)` and `chunkArr(..., 80)`.
- [ ] New schema ships as a numbered migration in `worker/migrations/` with `IF NOT EXISTS`, and
      code tolerates the migration not being applied yet.
- [ ] New R2 keys are namespaced
      `np/{company_id}/{building_slug}/{shift_id}/{job_id}/{photo_id}.{ext}` (or equally scoped),
      never client-supplied paths.
- [ ] Uploads: extension + MIME match + magic-byte sniff + size cap (≤10 MB); stored content-type
      is the sniffed type; responses carry `nosniff`.
- [ ] 500 responses stay generic; details go to `console.error` only.

## 4. Abuse protection

- [ ] Any new/changed route that calls Gemini, Upstage or Workers AI, sends mail/Telegram pushes,
      writes many rows or generates reports has a `rateLimitD1(env, key, limit, windowMs)` gate
      (per session and/or per IP) and returns `rateLimitedResp()` on refusal.
- [ ] Session-keyed limits use `sess.id`; IP-keyed limits use `clientIp(request)`.
- [ ] Input caps exist (chat 800, merge text 20,000, translate 40×800, TTS 300, uploads 10 MB).
- [ ] Expensive/duplicate work is cached or deduplicated where possible (`translations_cache`,
      `client_uuid` idempotency).

## 5. PII minimisation & privacy

- [ ] Licence plates are truncated with `plateLast4()` on every stored/returned field.
- [ ] Raw dispatch text is stored through `redactPlates()`; Telegram pushes use
      `stripPlatesForPush()` — never a full plate.
- [ ] Photos stay in the private R2 bucket and are only served through the token-checked endpoint.
- [ ] Repo scan is clean: no real crew member or maintainer personal data (phone, personal email,
      student id, real plates) in code, docs, fixtures or comments. Run
      `tests/security_hardening.test.ts`.
- [ ] New AI prompts receive only the workspace data the session is already allowed to see.

## 6. Headers, CORS & browser checks

- [ ] `SECURITY_HEADERS` (Worker) and `public/_headers` keep `nosniff`, `X-Frame-Options: DENY`,
      `Referrer-Policy`, `Permissions-Policy`, HSTS and the strict CSP.
- [ ] If a new external origin is truly required, add only that origin to the CSP — never `*`.
- [ ] CORS stays the canonical origin with `Vary: Origin`; no wildcard.
- [ ] 390 px / 820 px / 1440 px, day + night, KO + UZ: no clipped footers/buttons or broken
      layouts; PWA install, service worker and offline queue still work.
- [ ] Screenshots of important steps for the user.

## 7. Tests & build (must pass before PR)

```sh
npm run test:all          # vitest (13 files) + frontend tsc + worker tsc
npm run build             # dist/ (served by the Worker via the ASSETS binding)
npm run test:isolation    # python3 scripts/test_tenant_isolation.py (when isolation changed)
```

- [ ] A test proves the fix — e.g. `tests/security_hardening.test.ts` for headers/CORS/auth
      helper behaviour, or a parser/route/AI test in `tests/`.
- [ ] If the service worker precache list changes, bump `CACHE` in `public/sw.js`.
- [ ] `VERSION` in `worker/src/index.ts` is updated when the behaviour changes (it is exposed by
      `/api/health`).

## 8. Release

- [ ] Open a PR (`gh pr create`) with summary, test results and deploy notes. Never push directly
      to `main`.
- [ ] Merge after checks pass; confirm `main` matches `origin/main`.
- [ ] Apply migrations and deploy only what changed:

```sh
npm run migrate           # wrangler d1 migrations apply nightops-db --remote
npm run build             # rebuild dist/ BEFORE deploying the Worker (it serves the assets)
npm run deploy            # build + wrangler deploy (Worker + static assets)
```

- [ ] Live verification: `curl -sI https://nightops.useclasspilot.com/` shows HSTS + CSP + DENY;
      `/api/health` returns the new version; sign-in (Google/Kakao/Telegram/email), demo tap, a
      rate-limited call (`429` + `Retry-After`) and a photo upload/read still work.
