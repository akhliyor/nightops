# NightOps v2 — 지하 세차 운영 (Underground Car-Wash Operations)

**Live:** https://nightops.useclasspilot.com · **Repo:** https://github.com/abdulhamidovahliyor0222-svg/nightops

NightOps is an offline-first operations PWA for Korean apartment & commercial-building visit car-wash crews — rebuilt to **v2** with Iqra-grade Apple-craft restraint and a **Nocturnal Precision** palette (Midnight Slate `#090D14` / `#111824` + Electric Mint `#10E5A3` + Ice Cyan `#38BDF8` + Amber/Coral caution pills at night; Cool Alabaster `#F4F7FA` + Deep Navy `#0F172A` + Emerald/Cobalt by day). Interface is **한국어 · O'zbekcha only** — every key is typed complete in both languages.

## What ships in v2

| Area | What ships |
|---|---|
| **Brand** | Locked 3D Glass Floors + Emerald Beacon mark (`public/icons/nightops-logo.png` → navbar badge, favicon, PWA icons) + matching original `public/icons/icon.svg` (3 stacked isometric floor diamonds + emerald beacon). |
| **Landing (`/`)** | Scroll-aware frosted-glass header (logo badge, `KO | UZ`, Day/Night toggle, `Kirish`), deep-slate hero with a **touchable Next-Car HUD preview** + 1-tap Demo CTAs, marquee ticker, **interactive Bento** (floor-by-floor 3D preview, Car Memory `4483 = BMW 5`, incremental Kakao/iMessage merge, B5 offline queue, Telegram bot), **Telegram Bot preview** chat, multi-company / multi-building showcase, CTA + footer. Zero personal data. |
| **Auth** | Real accounts — **Google OAuth**, **KakaoTalk OAuth** (`/api/auth/kakao` + callback), **1-tap native Telegram sign-in** (`/api/auth/telegram-init` → `t.me/<bot>?start=login_<code>` → `/api/auth/telegram-poll` → `?tg_login=`), **1-Tap Demo** (Worker / Manager) and invite-code join. Google + Kakao redirect URIs registered for `nightops.useclasspilot.com`; Telegram needs a dedicated bot token (see below). |
| **Onboarding** | Company (유진세차 · 갓차 · 인스타워시 · 카앤피플 · 스팀닥터 or custom 1–3 person crew) → Building (해운대 두산위브더제니스 B1–B5 + 11 catalog buildings or custom N-floor) → Role (팀장님 Manager / 작업자 Worker) → Name. Sessions are linked to the signed-in account and resumed on next login. |
| **Floor-by-Floor 3D Map** | Prominent floor chips (`B5 | B4 | B3 | B2 | B1` with done/total counts) render **only the active floor** in crisp 3D: Zone A–F lanes, pillar ticks, zone letters, glowing walking route (Ice Cyan), high-contrast car pins, pulsing Electric-Mint worker dot, orbit + pinch/zoom, tap-pin inspection, SVG fallback. |
| **Worker tabs** | **Bugun / HUD** (giant `B5 · A04` + plate, Car Memory auto-fill, KO original note + accurate Uzbek translation, live manager message banner, `Bajarildi → Keyingi`, photo before/after, not found/skip/issue, undo), **Marshrut** (3D map + Hybrid Positioning: GPS + compass + Pillar Snap; distance/arrow card; re-sort from here), **Mashinalar** (Car Memory), **O'rganish** (SOPs, 11 speed levers, KO/UZ phrases with TTS), **Profilim** (stats, Day/Night, KO/UZ, Telegram link, sync, role switch, leave). |
| **Manager tabs** | **Topshiriq** (paste → auto-parse → route policy → save; **Incremental Merge** panel: paste a new Kakao/iMessage mid-shift, new cars are appended and only the remaining route is re-optimized — completed cars are never touched), **Jonli** (live board, worker cards, alerts with reply, **direct messaging / new-car drop** to a worker with automatic Uzbek translation and Telegram push), **Binolar** (portfolio + floor-by-floor map + 3D-style drag Calibrator), **Sifat** (photo proofs, scratch cases, resident notices KO + UZ), **Jamoa** (invite code, roster, settlement CSV/text). |
| **Incremental merge API** | `POST /api/shifts/:id/merge` — parses new text, de-dupes against active jobs, appends new cars (`source: dispatch_parse`), reroutes only queued/in-progress jobs after the untouched set, logs a `new_car` message and pushes to the assigned worker's Telegram. Shared logic in `src/shared/route.ts#mergeRemainingRoute` (unit-tested). |
| **Live messaging** | `GET/POST /api/messages` — `messages` table rows with `to_session_id`, `translations_json` (`{ko, uz}`), `read_by_worker`; worker HUD shows a dismissible banner with Korean original + Uzbek translation; manager thread polls `/api/live` every 8 s. Offline messages queue through the IndexedDB outbox. |
| **Telegram bot** | `POST /api/telegram/webhook` — `/start` (incl. `login_<code>` 1-tap auth and `link_<token>` session link), `/today`, `/done`, `/cars <plate>`, inline callbacks (`done:<jobId>`, `today`). Manager messages/new cars push automatically to linked worker chats. Configured via `TELEGRAM_BOT_TOKEN` + `TELEGRAM_BOT_USERNAME` (do **not** reuse `@iqra_uz_bot`'s webhook — create a dedicated `@nightops_uz_bot` token and call `setWebhook` to `https://nightops.useclasspilot.com/api/telegram/webhook`). |
| **Offline-first** | `public/sw.js` v2 app-shell/runtime cache + IndexedDB snapshot & FIFO `ops` queue (`client_uuid` idempotency) + pending photo blobs; everything works in B5 and drains once back online. |
| **Translations** | Glossary (canonical tag wording: `기스주의 → Tirnalish xavfi`, `Wax 세차 → Mum (Wax) yuvish`, `전체유리 → Barcha oynalar`, `하단 신경 → Pastki qismiga e'tibor`, `휠 집중 → Disklarga alohida e'tibor`, `스티커 → Stiker / Ruxsatnoma` …) → D1 cache → Workers AI (Llama 3.3) with code-preservation guard. Original Korean is always shown alongside Uzbek. |
| **Photos** | Camera capture (`before` / `after` / `scratch` / `issue`) queued in IndexedDB → R2 `nightops-photos`, session-scoped downloads. |

## Stack

- **Frontend:** React 18 + Vite 6 + TypeScript + Tailwind + `motion` + `lucide-react` + Three.js + `idb`; Inter Variable + Noto Sans KR bundled for offline; PWA manifest + service worker.
- **Backend:** Cloudflare Worker `nightops` (`worker/src/index.ts`) serving `/api/*` + built assets — **D1** `nightops-db` (migrations `0001_init.sql`, `0002_v2.sql`), **R2** `nightops-photos`, **Workers AI**, custom domain `nightops.useclasspilot.com`.
- **Shared domain code** used by client, worker and tests: `src/shared/{parser,route,glossary,catalog,content,types}.ts`.

## Development

```bash
npm install
npm run dev          # Vite dev server :5173 (proxies /api → :8787)
npm test             # Vitest: parser, route optimizer, merge routing, offline queue, KO/UZ completeness (29 tests)
npm run typecheck
npm run build        # tsc -b && vite build → dist/
npx tsc --noEmit -p worker/tsconfig.json
npm run deploy       # build + wrangler deploy (Worker + assets + custom domain)
npx wrangler d1 migrations apply nightops-db --remote
```

### Worker secrets / vars

| Name | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth (Web client shared with `classpilot-515604`; redirect URI `https://nightops.useclasspilot.com/api/auth/google/callback`) |
| `KAKAO_CLIENT_ID` (var) / `KAKAO_CLIENT_SECRET` | KakaoTalk OAuth (redirect URI `https://nightops.useclasspilot.com/api/auth/kakao/callback`) |
| `SESSION_SECRET` | HMAC key for login session hashes |
| `TELEGRAM_BOT_TOKEN` | Dedicated NightOps bot (not set yet — create `@nightops_uz_bot`, set secret, then register the webhook) |
| `APP_BASE_URL`, `TELEGRAM_BOT_USERNAME`, `KAKAO_CLIENT_ID` | vars in `wrangler.toml` |

### Live QA

```bash
python3 scripts/qa_v2_live.py          # full v2 flow, writes qa-results-v2.json
python3 scripts/audit_modes.py         # Day + Night audit of every screen × 1440/390
python3 scripts/qa_realshift.py        # Sunday 21:00 real-shift path (paste → parse → HUD → merge tail)
python3 scripts/test_tenant_isolation.py  # cross-tenant + per-worker isolation + PIPA + tail
test
python3 scripts/qa_trust_badge.py      # 미인증 company badge UI (both themes, 1440/390)
```

`audit_modes.py` drives headless Chromium (CHROME_BIN) against the live site in **both Day Mode and Night Mode** at **1440×900** and **390×844**, scanning every screen (Landing, Auth, Today HUD, 3D Route, Cars, Learn, Me, Pillar Snap sheet, Manager Dispatch/Live/Buildings/Quality/Team) for WCAG AA text contrast (4.5:1 normal / 3:1 large), horizontal overflow, and console/page errors. It writes `audit-results.json`.

`qa_realshift.py` runs the real-shift flow in both themes and both viewports: paste a multi-floor Zenith iMessage sample in Manager Dispatch → live parse preview (last-4 plates) → build route → Worker HUD (first car B5 A04 4483 기스주의, Done → Next 64–72px, plate-confirm hard stop) → mid-shift merge on the finished floor B5 → 복귀 · Qaytish tail flag. Writes `real-shift-results.json`.

`test_tenant_isolation.py` creates Tenant A and Tenant B (distinct companies and buildings) plus a 3-person team (Manager C, Worker A, Worker B) via the Team invite code, and asserts every API route refuses cross-tenant reads/writes (403/404 or scoped result), per-worker orders/messages stay separate (only broadcast + own), PIPA plate truncation, and the drip-feed tail. Writes `tenant-isolation-results.json`.

`qa_v2_live.py` covers desktop **1440×900** and mobile **390×844**: Landing (KO/UZ, Day/Night, hero HUD tap, Bento floor focus, anchor alignment), Auth (Google/Kakao/Telegram sheet/Demo), Demo Worker HUD + live message banner, Done → Next (+ 기스주의 plate-confirm), Floor-by-Floor 3D map + floor chips, Pillar Snap, route list, Car Memory search, Learn, offline queue → drain → D1 sync, Me tab theme, Demo Manager incremental merge, live message thread, cross-session manager→worker message via invite-code join. Asserts **zero page errors, zero console errors outside the offline window, zero horizontal overflow** and writes `qa-results-v2.json` + the screenshots in `downloads/`:

- `downloads/nightops-v2-landing-desktop.png`
- `downloads/nightops-v2-landing-390.png`
- `downloads/nightops-v2-landing-day-desktop.png` (Day Mode)
- `downloads/nightops-v2-landing-day-390.png` (Day Mode)
- `downloads/nightops-v2-hud-390.png`
- `downloads/nightops-v2-scratch-confirm.png`
- `downloads/nightops-v2-3d-floor.png`
- `downloads/nightops-v2-manager.png`

## API surface

| Method & path | Purpose |
|---|---|
| `GET /api/health` · `GET /api/catalog` · `GET /api/auth/config` | health, catalog, auth capabilities |
| `GET /api/auth/google` · `/api/auth/google/callback` | Google OAuth → `/?auth=ok&token=…` |
| `GET /api/auth/kakao` · `/api/auth/kakao/callback` | KakaoTalk OAuth → `/?auth=ok&token=…` |
| `POST /api/auth/telegram-init` · `GET /api/auth/telegram-poll` | 1-tap Telegram app sign-in |
| `GET /api/auth/me` · `POST /api/auth/logout` | account session + resumes latest workspace |
| `POST /api/onboard` · `POST /api/join` | tenant/session creation (demo seeds Zenith shift, Car Memory, inbox message); join by invite code |
| `GET /api/state` · `POST /api/sync` | full snapshot (incl. messages) + idempotent offline op drain |
| `POST /api/shifts/:id/merge` | **incremental shift merge** (append + reroute remaining only) |
| `GET /api/messages` · `POST /api/messages` | **live messaging** (translated, Telegram push) |
| `POST /api/telegram/webhook` · `POST /api/telegram/link` | bot commands / callbacks · session link deep link |
| `POST /api/translate` | glossary → cache → Workers AI (uz) |
| `GET /api/live` · `GET /api/team` | live board + messages, roster + settlement stats |
| `POST /api/photos` · `GET /api/photos/:id/file` | R2 upload / session-scoped download |
| `POST /api/buildings` · `POST /api/session/building` · `POST /api/invites/rotate` | custom building, switch active building, rotate invite |
| `POST /api/shift/close` · `POST /api/jobs/:id/reply` | close shift, reply on a job |

## Privacy

Public-ready product: no personal data is hardcoded in code, seed data, screenshots or placeholders.

- **PIPA posture (§14/§22):** plates are truncated to the **last 4 digits** at the parser (`plateLast4` / `normalizePlate`), re-sanitized in the Worker before every D1 write (`upsertJobFull`, vehicle saves, raw dispatch text), `raw_line` / `raw_dispatch_text` are redacted (`redactPlates`), and **Telegram push payloads never carry plate numbers** (`stripPlatesForPush`). Car Memory is keyed by last-4 only.
- **Tenant isolation:** every API route and D1 query is scoped to the authenticated session's `(company_id, building_slug)`; cross-tenant ids return 404 or are ignored. Custom buildings are private to their creating company. Tested by `scripts/test_tenant_isolation.py`.
- **Per-worker isolation inside a team:** `/api/state`, `/api/live`, `/api/team` and `/api/messages` show a worker only their own + unassigned (team-pool) jobs and only team-broadcast messages, direct messages addressed to them, and their own messages (`messages.from_session_id`, migration `0003_worker_isolation.sql`). A worker cannot mutate a colleague's assigned job.
- **Company trust badge (§5):** picking a listed preset company without HQ verification creates a private `미인증 · Tasdiqlanmagan` team space; the badge is shown in the workspace header (and the onboarding step explains it). Own custom companies carry no badge.
- Plates and vehicle notes are scoped per company + building; photos live in private R2 and are served only to a session of the owning company; demo tenants are isolated per session.

---

## NightOps v3 — AI, Reports, Linking & KPIs

**v3.0.0** (live at https://nightops.useclasspilot.com) adds:

| Upgrade | What ships |
|---|---|
| **Manager Settings & 1-tap Logout** | Gear button in the manager header opens a Settings sheet (account, Day/Night, KO/UZ, Linked Accounts, 1-tap Logout) — plus a 1-tap Logout button in `TeamTab`. No role switch needed. |
| **Merge placeholder fix** | Removed the literal `\n` typo in the Uzbek merge placeholder. |
| **Unified single-account linking** | `user_identities` (Google + KakaoTalk + Telegram on ONE `users` row), verified-email auto-link, `/api/auth/identities`, `/api/auth/link/start` (OAuth link state nonce / Telegram 1-tap link), Linked Accounts UI in MeTab + Manager Settings. |
| **Real HQ reports** | `GET /api/reports/{daily,weekly,monthly}.{xlsx,hwpx,html}` — pure-TS OOXML `.xlsx` (multi-sheet: summary, cars, floors, worker KPIs, attendance, salary deduction, weekly/monthly), real Hancom `.hwpx` package (mimetype + META-INF + header.xml + section0.xml, validated with rhwp), printable PDF report via `@media print` + autoprint. Daily / Weekly / Monthly selector in TeamTab. |
| **Manager benefits** | Named worker allocation with colored initial badges in Dispatch/Merge/Live; Worker KPI table (`cars/night`, `avg min/car`, issue rate) + 30-day weekly-rotation trend bars; attendance (`출근 / 병가 / 결근`) + monthly/daily salary settings + automatic sick-day deduction; Korean 2026–2027 holiday calendar highlighting **2026-12-25 성탄절 → 2026-12-24 Thursday night off**; 5 free worker slots + share/manager-invite **+3 bonus slots** (`referral_bonus_slots`, `/api/team/share-bonus`, `/api/invites/manager`). |
| **Worker benefits** | Live per-car timer vs size target + stored `duration_sec`; 1-tap vehicle size chips (`경차·소형 5–10m` / `세단 10–15m` / `SUV·대형 15–20m`) + popular model chips (`BMW 5`, `그랜저`, `GV80`, `카니발`, `테슬라 Model Y`); Tonight's Workload Estimate; multi-building quick switch on Today/Route/Dispatch. |
| **Floating NightOps AI** | Bottom-right AI button on every tab (Worker + Manager). `POST /api/ai/chat` uses Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) grounded 100% in tenant-isolated D1 context (shift, jobs, Car Memory, messages, 30-day rotation history). Worker: next-car/route/tag/30-day compare + structured `reroute` action applied to queued jobs. Manager: live summary, slow/stuck cars, 30-day trend, Korean HQ notice drafts. `POST /api/ai/extract` reads a photo (Workers AI vision) or CSV/TXT/XLSX/PDF file and offers 1-tap **Add & Assign to Shift**. |
| **2D KakaoMap-style indoor map** | `Map3D.tsx` now renders a razor-sharp 2D SVG architectural floor plan (floor tabs, A–F zones, numbered pillars, glowing route polyline + chevrons, numbered status pins, pulsing blue worker dot + compass heading cone, zoom/pan, tap-pin sheet + Zone Calibrator). No WebGL. |
| **Real Busan building catalog** | 12 real complexes seeded from public K-apt / 건축HUB facts: 해운대 두산위브더제니스 (B1–B5, 3,942면), 해운대 아이파크 (B1–B6, 3,351면), WBC 더 팰리스 (B1–B5, 934면), 용호동 W (B1–B6, 3,090면), 더샵 센텀스타 (B1–B5, 1,850면), 트럼프월드 센텀 (B1–B3, 937면), 마린시티 두산위브 포세이돈 (B1–B5, 600면), 아델리스 (B1–B3, 1,170면), 카멜리아 (B1–B3, 749면), 제이드 (B1–B6, 886면), LG 메트로시티 (B1–B3, 12,467면), 해운대 힐스테이트 두산위브 (B1–B7, 3,911면). |
| **Quick Korean instruction chips** | 1-tap chips (`기스주의`, `Wax 세차`, `전체유리`, `하단 신경`, `휠 집중`, `스티커`, `실내 포함`) in Dispatch merge, ParsePanel edit sheet and Live composer. |

**Verification:** `npm test` (41 tests incl. `tests/v3.test.ts`), `tsc -b`, worker typecheck, remote D1 migration `0004_v3.sql`, `scripts/test_tenant_isolation.py` (66/66), `scripts/qa_v3_live.py` (56/56, writes `qa-results-v3.json` and screenshots `downloads/nightops-v3-*.png`).

**Still open:** a dedicated `NightOps` Google OAuth app needs a separate Google Cloud project + consent screen named NightOps (the consent screen name is project-level; it currently shows the shared `classpilot-515604` app name). Google Cloud Console requires the user's interactive sign-in/2FA, so `GOOGLE_CLIENT_ID/SECRET` remain on the shared client until handed over.

### v3.0.1 polish — concentric radii + MapXplorer-inspired 2D map UX

- **Concentric corner-radius math** (`inner = outer − border − padding`): tokens in `src/styles.css` (`--radius-card: 22px`, `--radius-inset: 13px`, `--radius-btn: 16px`, `--radius-dock: 26px`, `--radius-dock-inner: 19px`) wired into `tailwind.config.js`. `.card-inset` 22 → 13px; dock 26px (1px border + 6px padding) → `.tab-btn` active pill **19px**; sheet panel 22px → nested `.card` 14px / `.card-inset` 12px; roomy-padding rule keeps nested controls ≥ outer/2 (buttons 16px, fields 14px) or pill (9999px) and `.btn-ghost` is now pill.
- **2D map Night Vision + clean HUD**: low-glare dark-garage lanes with bright cyan/mint route line; single compact zoom capsule (no floating-button soup); compact bottom **Route HUD pill** on the map (`map-route-hud`) showing Next Pillar + plate, walk estimate (`~Nm · N min`) and 1-tap **Done** / **Snap Pillar**; explicit **Offline Pack Ready** badge (`offline-pack-badge`, e.g. `오프라인 팩 준비됨 · B1–B5`) backed by a real `np.offlinePack.<slug>` localStorage pack + existing PWA/IndexedDB offline cache.

### v3.0.2 polish — Zeigarnik Effect (#10302)

- **Worker Today HUD**: subtle **“Next car: B5 · A19 (7000)”** preview right under `Done → Next` (`today-next-preview`) and a crisp **floor-progress pill** (`today-floor-progress`, e.g. `B5 · 1/3 완료 — 2대 남음` / `B5 · 1/3 bajarildi — 2 ta qoldi`) with mini progress bar + `data-floor/done/total/left`.
- **Manager Team / Setup**: clean 3-step setup progress bar (`team-setup-progress`): `Building ✓ · Shift ✓ · Invite 1st Worker →` (`setup-step-building/shift/invite`, `setup-count` 2/3, progress bar, tap the invite step to copy the invite code).

### v3.0.3 — iPhone fixes (#10385) + Web Performance (#10407) + 8pt spacing (#10424) + micro-interactions (#10469) + Security hardening (#10513) + Legal compliance (#10538) + Telegram bot upgrade (#10587)

**iPhone fixes (#10385, IMG_9556 / IMG_9557)**
- **Worker NightOps AI camera + file upload**: the composer now shows **both** Camera (`ai-camera`, `accept="image/*" capture="environment"`) and File (`ai-attach`, `image/*,.png,.jpg,.jpeg,.xlsx,.csv,.pdf,.txt`) buttons for **workers and managers**; `POST /api/ai/extract` is no longer manager-only, large phone photos are downscaled to ≤1600px JPEG before upload, and workers get a one-line **`Smenaga qoʻshish`** button (new-car message attributed to the real caller). Attached extractions are carried into the next AI chat question.
- **LearnTab voice reader on iPhone**: new public `GET|POST /api/tts?lang=uz|ko&text=…` returns real `audio/mpeg` — Uzbek from Microsoft Edge neural voice **`uz-UZ-SardorNeural`**, Korean from Google Translate TTS / **`ko-KR-SunHiNeural`** — cached in **R2** (`tts/<lang>/<hash>.mp3`) + Cloudflare edge cache (`cache-control: public, max-age=31536000, immutable`). `src/lib/tts.ts` (`useTts`) plays it through a single `<audio>` element whose `play()` is called synchronously inside the tap handler (iOS Safari unlocks it), chunking long text at word boundaries, with speaking state (`animate-pulse`, `aria-pressed`, stop toggle) and speechSynthesis fallback only when the audio request fails. SOP steps read in the current UI language; phrase cards read Korean.
- **Long Uzbek words & mobile layout (390×844)**: `Tayyorgarlik · joy` no longer truncates (`Maqsad 80 soniya` chip sits above the title); buttons are concise 1-line Uzbek **`Oldingi` / `Keyingi`** (`whitespace-nowrap`); `Jami 17 daq` progress dots flex-shrink; header brand, route memory line, building address and next-car hint no longer truncate; label shortenings (`Bajarildi →`, `Qoʻshish va tartiblash`, `Mashina yuborish`, `Nusxalash`, `Sozlamalar`, `PDF`, size chips `Kichik/Sedan/SUV`). Automated audit across every Worker + Manager tab at 390px UZ → **0 truncated, 0 multi-line buttons, 0 overflow**.

**Web Performance (#10407)**
- **N+1 D1 audit**: batched `IN (...)` + `env.DB.batch()` in `applyShiftSave` (owner lookup + job upserts), `handleShiftMerge` (inserts + route updates), `applyReroute`, `handleSync` (op_log prefetch + batched log writes), `pushTelegramToSessions` (recipient lookup), `handleTranslate` (translation-cache prefetch), demo vehicle seeding.
- **Indexes**: migration **`0005_perf_indexes.sql`** — `(company_id, building_slug)` scope indexes across `jobs/shifts/sessions/vehicles/messages/job_photos/ai_messages/company_buildings` plus `jobs(shift_id, status)`, `vehicles(company_id, plate_key)`, `user_identities(user_id)`.
- **Cache-Control**: `/api/tts` immutable 1y, `/api/catalog` `public, max-age=86400`, new `GET /api/buildings` `private, max-age=120`, `public/_headers` for static assets (`/assets/*` immutable 1y).
- **Lazy images**: `loading="lazy" decoding="async"` on proof photos; `decoding="async"` on logos.
- **Optimistic UI**: verified `Done`, `Start`, size/model chips update DOM immediately while `/api/sync` is held pending.

**8pt spacing & micro-interactions (#10424, #10469)**
- Card padding `p-4 sm:p-5`, tight inner `gap-2`, wider section gaps (`mb-5` / `space-y-5`) across Worker + Manager cards.
- **Pulse to confirm**: `.np-confirm` emerald-ring scale pulse on Done and size/model Save chips.
- **Crossfade icons w/ blur**: `CrossfadeIcon` used for Theme toggle (Moon↔Sun), Learn copy (Copy→Check), Team invite-code copy (📋→✓), Quality notice copy (📋→✓) and TTS Play↔Stop (Volume2↔VolumeX).

**Security hardening (#10513)**
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` on every Worker response (plus `public/_headers` for static assets).
- OAuth `from`/state origin **strictly allowlisted** to `https://nightops.useclasspilot.com` (+ localhost dev) — no open redirects; `appBase` falls back to the canonical origin.
- Strict upload validation: `/api/photos` ≤10 MB + magic-byte image sniff (JPG/PNG/WebP/HEIC) + kind allowlist; `/api/ai/extract` ≤10 MB + extension allowlist + MIME↔extension match + image magic bytes; `/api/ai/chat`, `/api/ai/extract`, `/api/auth/*`, `/api/onboard`, `/api/join`, `/api/photos`, `/api/tts` are rate-limited (local fast-path + D1-shared sliding window, migration **`0006_rate_limits.sql`**; 429 + `Retry-After`).
- Generic `internal error` 500s (no stack/SQL/env leaks); logs go to `console.error`.

**Legal & launch compliance (#10538)**
- Bilingual **Privacy Policy** (`개인정보처리방침 / Maxfiylik siyosati`) + **Terms of Service** (`이용약관 / Foydalanish shartlari`) sheet (`LegalSheet.tsx`) linked from the **Landing footer** (column + bottom bar) and the **Auth screen**. Covers PIPA last-4 plate truncation/redaction, private photo R2 + tenant isolation, no-employment-relationship notice, and the AI disclaimer (errors possible, verify plates/notices, not legal/safety advice).

**Telegram bot upgrade (#10587) — `@nightops_uz_bot`**
- Persistent **ReplyKeyboardMarkup** (`resize_keyboard: true, is_persistent: true`) attached on `/start`, `/menu`, `/help` and after every action: `🚗 Keyingi mashina` · `🗺 B1–B5 Marshrut` / `📊 Bugungi hisob` · `🔍 Mashina xotirasi` / `✅ Bajarildi` · `🌐 Ilovani ochish` (KO localized: `다음 차량 / 동선 / 오늘 현황 / 차량 기억 / 완료 / 앱 열기`).
- Text-button handlers run live D1 actions: `/next` (next car + inline **Done / Skip / Problem** buttons), `/route` (floor-by-floor B5→B1 summary), `/stats` (done/total, avg min/car, issues/skip/cant-find, ETA), `/cars [4483]` (lookup or recent 5 Car Memory), `/done`, `/app` (direct `https://nightops.useclasspilot.com` link — **no Mini App WebView**), `/help`, `/menu`. Inline callbacks `skip:` / `problem:` (also posts a manager-visible issue message) / `done:` / `today` / `route` / `stats`.
- `setMyCommands` registers `/start /menu /next /route /stats /cars /done /help` in UZ (default) and KO (`language_code: ko`); `POST /api/telegram/sync-commands` lets a manager re-sync on demand.

**v3.0.3 verification**
- `npm test` — **51/51** (adds `tests/v4.test.ts`: TTS chunking/MP3 sniff, Telegram keyboard/commands/intents/route/stats, concise UZ labels).
- `scripts/qa_v3_iphone.py` — **42/42** (live `/api/tts` uz+ko audio/mpeg, LearnTab title/buttons/TTS playback, worker AI camera+CSV upload, full UZ layout audit, optimistic UI with held sync, legal sheets KO+UZ, security headers, OAuth allowlist, upload validation) → `qa-results-v3-iphone.json` + `downloads/nightops-v3-learn-uz-fixed-390.png`, `downloads/nightops-v3-worker-ai-upload-390.png`.
- `scripts/qa_telegram_bot.py` — **21/21** → `qa-results-telegram.json`.
- `scripts/qa_v3_live.py` — **67/67**, `scripts/test_tenant_isolation.py` — **66/66**.
- Remote D1 migrations applied: `0005_perf_indexes.sql`, `0006_rate_limits.sql`.

**API additions:** `GET|POST /api/tts`, `GET /api/buildings`, `POST /api/telegram/sync-commands`.

### v3.0.4 — Unslop + 67-check QA audit, multimodal NightOps AI (Gemini (Gemini 3.5 Flash Lite — `gemini-2.5-flash` is retired for new keys) + Upstage Solar), AI chat history, 1-person=1-account linking

**Design audit (unslop · icon-design · logo-design · llm-ui-smells · unprompted 67 checks)**
- **`DESIGN.md`** added as the direction source (Nocturnal Precision, tokens, 4-weight type scale, concentric radii, 3-surface blur budget, one easing curve, 1.75 Lucide stroke, budget). Automated unprompted audit: **25/25 automated checks pass, 0 errors / 0 warnings, Craft Score 100/100**.
- **Removed slop:** gradient-clipped hero text, colored blur orbs (Landing, Today HUD, Auth), decorative marquee loop, pulsing dots on static labels, 4-point Sparkle icons, uppercase tracked eyebrows (`t-micro` is now sentence case), emoji-as-UI-icons everywhere (Lucide icons instead), `transition-all`, bouncy tab spring, `XXX-XXX` placeholder, "3D" claims (the map is a 2D floor plan), greeting/exclamation copy, backend-leaking footer/AI copy.
- **Accessibility:** global `:focus-visible` 2 px accent ring; `.field` 16 px on mobile (no iOS zoom); ≥44×44 px targets on all controls (icon buttons, chips, map zoom, table actions, setup steps); persistent labels / `aria-label` on every input; localized accessible names; `<main>` landmark on Landing; single `<h1>` per view; table `caption` + `scope="col"`; `prefers-reduced-motion` respected everywhere; form `sort`/`aria-pressed` states.
- **Icons & brand assets:** simplified 16 px / 32 px / 64 px favicon cut (`favicon-16-source.svg`, `favicon-source.svg`) — crisp plate + beacon at tab size; `icon-maskable-192/512.png` with 20 % safe zone for Android adaptive icons; manifest split into `any` + `maskable`; apple-touch-icon re-cut at 180 px; unused 1024 px asset removed; Logo fallback redrawn flat (no gradient SVG).
- **Copy (KO/UZ):** welcome/login/AI greetings rewritten plain, no exclamation marks, `3D` → 지도, AI footer user-facing, `settings.signout_sub` explains what it does.

**NightOps AI — photo + custom prompt → Car Memory / shift, conversation history (Worker & Manager)**
- `/api/ai/chat` now accepts `image_data` (data URL or base64, ≤ ~4.8 MB) + `image_mime` with any custom prompt; **Gemini (Gemini 3.5 Flash Lite — `gemini-2.5-flash` is retired for new keys)** is primary for image turns and general chat; **Upstage Solar Pro (`solar-pro-4` — `solar-pro` is retired)** is primary/preferred for Korean-heavy text (Hangul / KO UI / dispatch wording) with automatic cross-fallback (Gemini ↔ Solar ↔ Workers AI vision/text → deterministic rules) so it never falls back to a refusal.
- System prompt is explicitly multimodal: reads car photos (plate last-4, model, colour, size `small|sedan|suv`), pillar/floor signs, wall maps and dispatch screenshots; returns a structured `save_car` action. The client shows a **1-tap action card** — *차량 기억에 저장* (writes `vehicles` via the existing offline-safe `saveVehicle`) and *근무조에 추가* (repairs/appends the car into tonight's shift via `mergeDispatch`).
- Photo pick in `AiAssistant` now **attaches to the composer** with a preview + optional prompt (plus a "차량 목록으로 추출" shortcut for lists); XLSX/CSV/PDF/TXT still use `/api/ai/extract`; image extraction uses Gemini structured JSON when the key is set.
- **+ New Chat** and **Recent Chats** (per `user_key + company_id + building_slug + role`) persisted in D1 (`ai_conversations` + `ai_messages.conversation_id`, migration `0007_ai_conversations.sql`), with the 30-day rolling memory context kept; `GET /api/ai/conversations` and `GET /api/ai/conversations/:id`.
- `UPSTAGE_API_KEY` also powers a Korean-text dispatch fallback in `/api/ai/extract` when the deterministic parser finds nothing. `GEMINI_API_KEY` + `UPSTAGE_API_KEY` pushed as Worker secrets; models configurable via `GEMINI_MODEL=gemini-3.5-flash-lite` / `UPSTAGE_MODEL=solar-pro-4` vars.

**1-person = 1-account (Google · KakaoTalk · Telegram · Email)**
- Signed HttpOnly `np_uid` cookie (HMAC-SHA256 with `SESSION_SECRET`, fails closed) remembers the active account: signing in with another provider while it is valid **links that provider to the current `user_id`** instead of creating a second account (OAuth start mints a link nonce; callbacks and `/api/auth/telegram-init` also honour the cookie/bearer).
- Not signed in: match `(provider, provider_user_id)` first (incl. legacy `users.google_id/kakao_id/telegram_id` backfill) → verified email across `user_identities.email` / `users.email` (auto-link) → only then create a new `users` row. Conflict (provider already owned by another account) is refused, never stolen.
- Linked Accounts section lists **Google / KakaoTalk / Telegram / Email** (account email row); Telegram links in 1 tap.
- Prod D1 (`nightops-db`) checked for the user's accounts: no duplicates exist (1 Kakao account "알리", 14 Telegram QA test users, 0 Google rows, no `609448848`) — nothing merged.

**Verification (live, 2026-12-19):** `npm test` 65/65 (adds `tests/ai.test.ts`, `tests/account.test.ts`), `tsc -b`, worker typecheck, remote D1 migration `0007_ai_conversations.sql`, Worker secrets `GEMINI_API_KEY` + `UPSTAGE_API_KEY` set (`wrangler secret list`), `wrangler deploy` v3.0.4.
- `scripts/audit_modes.py` live Day+Night × 1440×900 + 390×844: **60 scans, 0 contrast failures, 0 overflow, 0 console errors** (`qa-results-v304-modes.json`).
- `scripts/qa_v304_live.py` live: overflow 320/768/1440/1920 all `scrollWidth == innerWidth`; **0 touch-target/input-font offenders** on Landing, Worker Today/Route/Cars/Learn/Me and the AI sheet; focus ring `solid 2px` visible; keyboard order recorded; **AI live:** Korean text → `upstage:solar-pro-4`, photo+prompt → `gemini:gemini-3.5-flash-lite` `save_car` (plate 7000 · BMW 5 · Black · sedan · B5·A04) → one-tap Save to Car Memory + Add to Shift → toast + Cars tab shows 7000; Recent Chats loads; New Chat clears; manager AI replies (`qa-v304-live.json`, 27 screenshots in `downloads/nightops-v304-audit/`).
- **Unprompted 67-check audit with evidence:** Craft Score **100/100 (A)** · 0 errors / 0 warnings · **Automated 22 PASS + 3 proven N/A (M-05, E-09, E-11)** · **Evidence 42/42 PASS** · **Verdict PASS** (`unprompted-evidence.json`). `DESIGN.md` validation PASS; **8 LLM UI smells: 8/8 cleared**. Note: model names were updated to the currently available `gemini-3.5-flash-lite` and `solar-pro-4` because `gemini-2.5-flash` / `solar-pro` now return 404/invalid-model for these keys.


### v3.0.5 — Landing marquee strip + spring motion (tactile press, sliding dock pill, spring reveals)
- **Landing feature strip → horizontal marquee ticker** (`MarqueeStrip` in `src/screens/Landing.tsx`, CSS in `src/styles.css`): the 9-item checklist (Qavatma-qavat marshrut, Tirnalishdan ehtiyot, Mum (Wax) yuvish, Barcha oynalar, Pastki qismga e'tibor, Diskalarga alohida e'tibor, Stiker / ruxsatnoma, Marshrutga qo'shish, Telegram bot) now scrolls in a single row on phone and desktop — a 4-copy `flex whitespace-nowrap` track animated by `@keyframes np-marquee` (44 s linear, −25 % = one copy per loop, seamless), edge fade via `mask-image: linear-gradient(to right, transparent, black 8%, black 92%, transparent)`, `hover:[animation-play-state:paused]`, offscreen pause via `IntersectionObserver`, and `@media (prefers-reduced-motion: reduce)` → `animation: none`, duplicates hidden, strip becomes cleanly horizontally scrollable. Wrapper is `overflow-hidden`; zero horizontal page overflow at 320/390/768/1440/1920.
- **Spring motion across NightOps** (`--ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1)` + Framer Motion springs): crisp `scale(0.97)` press and 1–2 px hover lift on `.tap` / `.btn-*` / `.icon-btn` / `.card-lift` (hover lift only under `hover: hover` + `prefers-reduced-motion: no-preference`); Landing hero CTAs, social quick sign-in, CTA section and `preview-done` use `SpringButton` (`whileTap 0.97`, `whileHover y:-2`); `Reveal` scroll entrances, hero columns and the Hero HUD next-car swap use spring physics instead of tweens; the floating pill dock drops in with a spring and its active pill now **slides between tabs** via `layoutId="np-dock-pill"` (`.tab-pill`, spring 520/34); tab panels enter with a subtle spring; AI FAB `.fab-press` press. All spring paths collapse to instant state under `prefers-reduced-motion: reduce`.
- **Verification (live, 2026-12-19):** `npm test` 65/65, `tsc -b`, `wrangler deploy` (version `2ff39696-c7d4-4ef0-a4da-2bb0b69bdd1d`). `scripts/qa_marquee_strip.py` live: overflow `sw == iw` at 320/390/768/1440/1920; marquee moves, pauses on hover (1440), pauses offscreen; reduced-motion → `animation: none`, `overflow-x: auto`, scrollable, 1 visible copy; dock pill slides from tab-today x=19 to tab-route x=90 (width 67 = tab width, radius 19 px, accentSoft bg) (`qa-marquee-results.json`, `downloads/nightops-marquee-390.png`, `downloads/nightops-marquee-1440.png`, `downloads/nightops-dock-spring-390.png`). `scripts/qa_v304_live.py` re-run: 0 bad targets, 0 errors, all overflow checks pass. Unprompted audit: Craft Score **100/100 (A)**, 0 errors / 0 warnings, Automated 22/25 PASS (3 N/A), evidence 42/42 updated (`unprompted-evidence.json`); `DESIGN.md` updated (§5 motion, §6 ambient loop exception) and validates PASS.

### v3.0.6 — Mobile footer alignment + HQ reports: period aggregation, real PDF, print/back, language match
- **Landing footer fixed on mobile** (`src/screens/Landing.tsx`): every footer link/button now uses a shared `footerItem` / `footerLink` class (`inline-flex min-h-[44px] items-center justify-start text-left px-0` inside a full-width row) instead of the centred `.tap-text` pill — `Imkoniyatlar`, `Telegram Bot`, `Binolar va jamoalar`, `Bepul boshlash`, `Kirish`, `Menejer demo`, `Maxfiylik siyosati`, `Foydalanish shartlari` all sit flush on their column edge with an even 44 px row pitch (no horizontal offset, no 8 px gaps). On `< md`, `NightOps` + `Boshlash` share two balanced columns (163 px each at 390 px) and `Ma'lumot` spans both columns (`col-span-2 md:col-span-1`) with full-width single-line notes and the two legal links side by side; the brand + link grid stacks until `lg` so tablet columns stay roomy (`lg:grid-cols-[1.1fr_1.4fr]`).
- **Weekly & Monthly reports aggregate the whole period** (`worker/src/index.ts` `buildReportBundle`): `period=week` reads every shift in the Mon–Sun range and `period=month` every shift in the calendar month (all jobs, issues, skipped/cant_find and attendance logs via new `attendanceForRange`), plus a period `summary`. Weekly reports include a **Daily breakdown table** (date · weekday · cars · done · issues · avg min/car · hours · present/sick/absent); monthly reports include **Daily breakdown** and **Weekly breakdown** tables (sums equal the period total). XLSX/HWPX/HTML/PDF all read the same bundle; `workers_period`, `floors_period`, `attendance_summary` feed the KPI/floor/attendance sections.
- **Demo dataset seeds realistic history** (`seedDemoHistory` on demo onboard): every operating day from the 1st of the previous month through yesterday (Sundays and holiday night-offs skipped) gets a closed shift with 26–41 deterministic cars (35–41 weekdays, lighter Fri/Sat), 8–17 min per car, ~94 % done + issues/skips, plus attendance rows (present/sick/absent) and demo payroll settings (3,000,000 / 120,000 won). Today's active shift stays the 5-car demo dispatch, so **Daily = 5 cars · Weekly ≈ 221 cars · Monthly ≈ 613 cars** (with 30-day history chart populated). IDs are company-scoped (`sh_demo_<co>_<ymd>`) so repeat demo onboarding never collides.
- **Real downloadable PDF** (`worker/src/pdf.ts` + `worker/src/reportFont.ts`, `GET /api/reports/{daily|weekly|monthly}.pdf`): zero-dependency A4 PDF writer with an embedded Noto Sans CJK KR subset (KS X 1001 + Latin + symbols, TrueType CIDFontType2 / Identity-H, Flate-compressed, ToUnicode CMap), header/badge, holiday note, summary cards, Daily/Weekly breakdown tables, worker KPI, floors, attendance/payroll and vehicle list with page breaks + repeated table headers. Served as `application/pdf` with `Content-Disposition: attachment; filename="nightops-report-{kind}-{period}.pdf"` so iPhone Safari / in-app webviews actually download a `.pdf` file.
- **TeamTab + report page actions & language**: TeamTab's reports card now has **Excel · 한글 HWPX · PDF 다운로드 · 인쇄** (2×2 on ≥ sm, stacked on mobile); the print/HTML report page toolbar has **← 뒤로/Orqaga · PDF 다운로드/yuklab olish · 인쇄/Chop etish**, and every report format (HTML, PDF, XLSX, HWPX) follows the app language (`&lang=uz|ko` from `reportUrl`), so UZ mode renders Uzbek Latin labels (titles, tables, holiday note, payroll note) and KO mode Korean.
- **Verification (live, 2026-12-20):** `npm test` 69/69 (adds `tests/reports_v306.test.ts`), `tsc -b`, worker typecheck, `wrangler deploy`. `scripts/qa_reports_v306.py` live: **48/48 PASS** — demo daily 5 / weekly 221 / monthly 613 distinct, breakdown sums match, real (non-demo) account weekly=6 & monthly=10 across multiple shifts with issues + attendance summed, PDF 200 `application/pdf` attachment `%PDF-` bytes with extractable Korean/Uzbek text for all 3 kinds × 2 languages, `← Back` returns to the app, Download PDF downloads `nightops-report-monthly-2026-12.pdf` on 390 & 1440 (`qa-reports-v306-results.json`, `downloads/nightops-report-monthly-uz.pdf`, `downloads/nightops-report-monthly-uz.png`, `downloads/nightops-report-monthly-uz-390.png`, `downloads/nightops-report-monthly-uz-1440.png`, `downloads/nightops-reports-team-390.png`, `downloads/nightops-reports-team-1440.png`).
- `scripts/qa_v304_live.py` live: 0 bad touch targets, 0 errors, all overflow `sw == iw`. `scripts/qa_footer_live.py` live: footer rows flush-left (flush_bad 0), 44 px targets, `sw == iw` at 390/1440 Day + Night, `downloads/nightops-footer-390.png` / `-390-day.png` / `-1440.png` / `-1440-day.png` (`qa-footer-results.json`). `scripts/audit_modes.py` live: 60 scans, 0 contrast failures, 0 overflow, 0 errors (`audit-results.json`). Unprompted audit: Craft Score **100/100 (A)**, 0 errors / 0 warnings, Automated 22/25 PASS (same 3 N/A), DESIGN.md validation PASS.

### v3.0.7 — NightOps AI ChatGPT/Claude redesign · Sign In / Sign Up split · calendar sync · UZ wrap fixes
- **NightOps AI chat sheet** (`src/components/AiAssistant.tsx`): single 52px header row (history · emerald mark + `NightOps AI` · new chat · close, all 44px tap targets); slide-over **Recent Chats** drawer grouped `Today / Previous 7 days / Older` with per-chat **Delete** (optimistic removal + `DELETE /api/ai/conversations/:id`, strictly scoped by `user_key + company_id + building_slug + role`, 404 for cross-user / cross-role access); calm centered empty state (short prompt + 3 non-clipped wrapped quick chips; welcome box and footer clutter removed); right-aligned `rounded-2xl` user bubbles, borderless assistant prose with a subtle 44px copy button and the 1-tap **Save to Car Memory / Add to Shift** card only when a car is extracted; unified `rounded-3xl` pill composer (16px auto-growing textarea up to 4 lines, Enter sends on desktop, Shift+Enter newline, IME-safe, camera + attach + circular ↑ send, photo thumbnail preview with × inside the pill). Conversation thread now stays visible across turns (the old id-change reset bug is fixed).
- **Manager `Jamoa` + Worker `Profilim` UZ wrapping**: payroll table renders stacked per-worker cards on mobile (name, net pay, salary, present/sick/absent, deduction — `whitespace-nowrap tabular-nums`) and a full `overflow-x-auto` desktop table (`min-w-[620px]`, nowrap cells) so numbers never wrap or clip; holiday card shows clean Uzbek `→ 2026-12-24 · Payshanba · Tungi dam` (no `(Pay)`) and `21:00–03:00` stays on one line; period arrows and CSV export bumped to 44px targets; KPI table nowrap + horizontal scroll on mobile.
- **Calendar sync for both Manager & Worker** (`src/components/HolidayCalendar.tsx`, `worker/src/calendar.ts`, `GET /api/calendar.ics?lang=uz|ko[&token=…]`): RFC 5545 `text/calendar` (Asia/Seoul VTIMEZONE, CRLF, 75-octet folding, TEXT escaping) with upcoming Korean holiday night-off VEVENTs (`2026-12-24` Christmas Eve, `2026-12-31` New Year, Seollal…) plus that team's upcoming shift VEVENTs when a session token is supplied; **Kalendar .ics yuklab olish** download + `webcal://nightops.useclasspilot.com/api/calendar.ics…` Apple Calendar subscription; 1-tap **Google Calendar** `action=TEMPLATE` links on today's shift, the Christmas highlight and every upcoming night-off. `Profilim` (worker) now shows the same holiday calendar card as Manager.
- **Auth & onboarding** (`src/screens/Auth.tsx`, `src/screens/Onboarding.tsx`, `src/lib/signup.ts`): segmented **`Kirish` | `Ro‘yxatdan o‘tish`**; Sign In is a clean returning-user view (Google / KakaoTalk / Telegram, 1-tap demo, invite-code join); Sign Up starts with **`Ishchi (Worker)`** (optional 6-char team invite code `XXX-XXX`) or **`Menejer (Manager)`**; the choice is persisted in `localStorage` + `np_signup_role` cookie and an HttpOnly OAuth cookie (`np_signup_oauth_role`, `role=` on Google/Kakao/Telegram) so a new user with no team lands directly in Worker join/company setup or Manager company setup; returning accounts keep **1-person = 1-account**.
- **Verification (live, 2026-12-20):** `npm test` 81/81 (adds `tests/calendar.test.ts`, `tests/ai_conversations.test.ts` incl. cross-user 404), `tsc -b`, worker tsc, `wrangler deploy` (version `08cefbaf-c1e5-4c26-a6c7-d2884201a06b`). `scripts/qa_v307_live.py` live **45/45 PASS** (`qa-v307-live.json`): `.ics` 200 `text/calendar` with 2026-12-24 / 2026-12-31 / Seollal + shift VEVENTs, cross-user DELETE 404 → owner 200, AI 390 empty / reply / drawer / delete / photo / 1440, payroll cards + desktop table, clean Uzbek holiday line, calendar links, auth tabs + role picker + OAuth role param, UZ wrap/clip audit clean, 0 console errors. `scripts/qa_v304_live.py` regression: Gemini photo `save_car` card → Save to Car Memory + Add to Shift, Upstage Solar Korean routing, 0 bad touch targets, 0 errors. `scripts/audit_modes.py`: 60 scans, 0 contrast failures, 0 overflow. New-user onboarding direct landing verified with a mocked `/api/auth/me` hand-back at 390×844 (`qa-v307-onboarding.json`, `downloads/nightops-onboarding-worker-join-390.png`, `nightops-onboarding-manager-390.png`): Worker+code lands on the prefilled invite join step; Manager lands on Company → Building → Name with the role preset (role step skipped); Worker without code lands on Worker Company → Name. Unprompted audit: **PASS** (25/25 automated · 22 PASS + 3 N/A, evidence 42/42 PASS, 0 fail).
