<p align="center">
  <img src="public/icons/nightops-logo-256.png" alt="NightOps logo — stacked glass floors with an emerald beacon" width="120" />
</p>

<h1 align="center">NightOps</h1>

<p align="center">
  <strong>Underground car-wash operations for the night shift.</strong><br/>
  An offline-first PWA + Cloudflare Worker that turns a 2 AM KakaoTalk dispatch message into a floor-by-floor route, a live board, Korean HQ reports and payroll — in Korean and Uzbek.
</p>

<p align="center">
  <a href="https://nightops.useclasspilot.com"><img alt="Live app" src="https://img.shields.io/badge/live-nightops.useclasspilot.com-10E5A3?style=flat-square" /></a>
  <a href="https://t.me/nightops_uz_bot"><img alt="Telegram bot" src="https://img.shields.io/badge/Telegram-@nightops_uz_bot-26A5E4?style=flat-square&logo=telegram&logoColor=white" /></a>
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" />
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1%20%2B%20R2-F38020?style=flat-square&logo=cloudflare&logoColor=white" />
  <img alt="React 18 + TypeScript" src="https://img.shields.io/badge/React%2018-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" />
</p>

---

## The problem

Overnight car-wash crews in Busan work through **underground parking garages B1–B5** in large apartment complexes. The night manager sends the night's cars over KakaoTalk as free-form Korean text — floor hints, pillar codes (`B5 · A04`), plate suffixes and care notes such as `기스주의` ("scratch — be careful"). A new worker has to decode that message by hand, on a phone, in a dim garage with no GPS signal five floors down — while many crew members are Uzbek speakers still learning Korean.

NightOps closes that gap end to end:

- **Parse → route → HUD.** Paste the manager's message; the parser extracts floors, pillars, plate last-4 digits and care tags, then a route optimiser orders the night floor by floor, zone by zone. The worker sees one giant "next car" card (`B5 · A04`, `4483`) with a Car Memory card, care tags and a before/after camera.
- **One account, one workspace.** Each car-wash company joins with a building, generates a `XXX-XXX` invite code for its crew, and gets an isolated workspace: workers only see their own and shared jobs; managers only see their team.
- **Manager HQ — not just a route.** Live board, direct messages with automatic Uzbek translation, resident notices, KPI dashboard, attendance & payroll deductions, Korean holiday calendar with `.ics`/Google sync, and real **Excel, Hangul HWPX and PDF** reports for the building's HQ office.
- **Built for the basement.** Fully offline-capable PWA (IndexedDB snapshot + FIFO ops queue), PIPA data minimisation (plates truncated to the last 4 digits at parse time, private R2 photos), plus a Telegram bot with persistent keyboards for hands-free check-ins.

**Live demo:** [https://nightops.useclasspilot.com](https://nightops.useclasspilot.com) — tap *1-tap demo* on the landing page to open the Worker or Manager demo (Korean / Uzbek · Day / Night).  
**Telegram bot:** [@nightops_uz_bot](https://t.me/nightops_uz_bot)

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/landing-hero-dark-1440.png" alt="NightOps landing page — dark mode hero with live HUD preview" /></td>
    <td width="50%"><img src="docs/screenshots/landing-hero-light-1440.png" alt="NightOps landing page — day mode in Korean" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Landing · Night (UZ) — interactive HUD preview</sub></td>
    <td align="center"><sub>Landing · Day (KO)</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="25%"><img src="docs/screenshots/worker-today-390.png" alt="Worker Bugun tab showing next car B5 A04 4483" /></td>
    <td width="25%"><img src="docs/screenshots/worker-route-390.png" alt="Worker Marshut tab with 2D floor map and route HUD" /></td>
    <td width="25%"><img src="docs/screenshots/worker-learn-390.png" alt="Worker O'rganish tab with SOP stepper and TTS" /></td>
    <td width="25%"><img src="docs/screenshots/worker-ai-390.png" alt="NightOps AI chat sheet answering which car is next" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Worker · Bugun HUD</sub></td>
    <td align="center"><sub>Worker · floor map &amp; route</sub></td>
    <td align="center"><sub>O'rganish · SOP + TTS</sub></td>
    <td align="center"><sub>NightOps AI</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/manager-dispatch-1440.png" alt="Manager Topshiriq tab with parsed 8-car dispatch preview" /></td>
    <td width="50%"><img src="docs/screenshots/manager-live-1440.png" alt="Manager Jonli live board with worker cards and messages" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Topshiriq · paste &amp; parse a KakaoTalk dispatch</sub></td>
    <td align="center"><sub>Jonli · live board</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/manager-team-reports-1440.png" alt="Manager Jamoa HQ reports card with Excel, HWPX, PDF and print exports" /></td>
    <td width="50%"><img src="docs/screenshots/manager-buildings-1440.png" alt="Manager Binolar tab with 2D building map and portfolio" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Jamoa · HQ reports (Excel / HWPX / PDF / print) + KPI</sub></td>
    <td align="center"><sub>Binolar · 2D map &amp; building portfolio</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/manager-quality-1440.png" alt="Manager Sifat tab with Korean resident notice templates" /></td>
    <td width="33%"><img src="docs/screenshots/auth-signup-390.png" alt="Auth sign-up screen with Worker/Manager role picker and invite code" /></td>
    <td width="33%"><img src="docs/screenshots/manager-team-390.png" alt="Manager team payroll and attendance card on mobile" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Sifat · resident notices</sub></td>
    <td align="center"><sub>Sign up · role picker + invite code</sub></td>
    <td align="center"><sub>Jamoa · payroll &amp; attendance (mobile)</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/landing-mobile-390.png" width="210" alt="Mobile landing hero" />
  <img src="docs/screenshots/landing-features-dark-1440.png" width="620" alt="Landing features bento grid" />
</p>

---

## Key features

### Worker app (one-handed, in a dim garage)
- **Bugun HUD** — giant `floor · pillar` and plate, one-tap **Done → Next**, an undo bar, running timer with target time, car-size chips and a live workload estimate for the rest of the night.
- **Plate-confirm hard stop** — `기스주의` (scratch-caution) cars open a one-tap confirmation sheet with the plate suffix before they can be completed.
- **2D Night-Vision floor map** — B1–B5 floor chips, zones A–F, pillar grid, car pins, walking route, zoom/pan, and a 1-tap **pillar snap** sheet for when GPS fails underground.
- **Car Memory** — last-4 plate → model, colour, size, notes and scratch history; auto-fills under the HUD.
- **O'rganish (Learn)** — step-by-step exterior/interior/steam SOP with per-step target times, Korean/Uzbek read-aloud via `/api/tts`, 11 speed levers and copyable Korean phrases.
- **NightOps AI** — a ChatGPT-style assistant sheet grounded in tonight's shift data, Car Memory, messages and 30-day rotation history. Ask *"Keyingi mashina qaysi?"* or attach a car photo / dispatch screenshot to extract cars and save them to Car Memory or the shift. Persistent recent chats (D1) with delete.
- **Profilim** — stats, Day/Night, Korean/Uzbek, Telegram linking, 30-day Korean holiday calendar with `.ics` / Apple / Google Calendar sync, sync-now, role switch.

### Manager console
- **Topshiriq (Dispatch)** — paste a KakaoTalk/iMessage dispatch and see it parsed live into job cards (floor, pillar, plate last-4, tag chips, confidence), edit or delete jobs, choose route policy and assign a worker. Mid-shift **incremental merge** appends new cars without touching completed ones.
- **Jonli (Live)** — live worker cards, progress bars, alerts (issue / cannot-find) with suggested replies, direct messages + new-car drops with automatic Uzbek translation, and a copyable Korean shift summary.
- **Binolar (Buildings)** — 2D floor map per building, drag-to-calibrate zone layout and pillar ranges, building portfolio with 12 real Busan complexes and support for custom buildings/floors.
- **Sifat (Quality)** — photo proofs filtered by before/after/scratch/issue, scratch cases, and Korean **resident notice templates** filled automatically from the selected car.
- **Jamoa (Team)** — invite code + share/rotate, affiliate bonus slots, **HQ reports** for daily / weekly / monthly periods in **Excel (.xlsx), Hangul Word (.hwpx), PDF and print-ready HTML**, worker **KPI cards/table**, 30-day trend chart, **attendance & payroll** (present / sick / absent auto-deducts from monthly salary), Korean holiday calendar with `.ics` & Google Calendar links, settings and logout.
- **Landing page & auth** — bilingual landing with interactive HUD preview, marquee strip, feature bento, live Telegram bot preview, building portfolio, About / Privacy / Terms sheets and `@nightops_uz_bot` support card; Sign In / Sign Up tabs with Worker/Manager role picker + invite code, Google / KakaoTalk / Telegram one-tap login, and 1-tap demos.

### Telegram bot — [@nightops_uz_bot](https://t.me/nightops_uz_bot)
Persistent reply-keyboard menu and commands for the night shift: `/start`, `/today`, `/next`, `/route`, `/stats`, `/cars <plate>`, one-tap login (`login_<code>`) and session linking (`link_<token>`). Manager messages and new-car drops are pushed to the worker's chat **without plates** — only floor and pillar.

### Platform & privacy
- **Offline-first PWA** — service worker app shell + IndexedDB snapshot and FIFO ops queue with idempotent `client_uuid`; work continues in B5 and drains on reconnect.
- **PIPA by design** — plates truncated to the last 4 digits as the message is parsed; raw dispatch text masked before storage; photos stored privately in R2 and served only through session-authorised endpoints; every query is scoped by company + building + session.
- **One account per person** — Google, KakaoTalk and Telegram sign-ins link to a single account (verified-email auto-link + `np_uid` cookie); per-role conversation and job isolation.
- **Hardening** — strict security headers, OAuth redirect allowlist, upload magic-byte sniffing and AI/upload rate limits in D1.

---

## Architecture & tech stack

```mermaid
flowchart LR
  subgraph Client["PWA (React 18 + Vite + Tailwind + motion)"]
    UI["Landing · Auth · Worker · Manager · NightOps AI"]
    IDB[("IndexedDB snapshot + offline ops queue")]
  end

  subgraph Edge["Cloudflare Worker · nightops"]
    API["/api/* REST routes\n(parse, route, sync, AI, reports, auth)"]
    PARSE["Shared domain logic\nparser · route optimizer · merge · workload"]
  end

  subgraph Data["Cloudflare storage"]
    D1[("D1 · nightops-db\n7 migrations")]
    R2[("R2 · nightops-photos\nprivate proofs")]
  end

  AI["Gemini 3.5 Flash Lite\nUpstage Solar Pro 4\nWorkers AI fallback"]
  TG["Telegram Bot\n@nightops_uz_bot"]
  OREPORT["Report engines\nXLSX · HWPX · PDF (Noto Sans KR) · HTML"]

  UI <--> IDB
  UI -->|fetch /api| API
  API --> PARSE
  API --> D1
  API --> R2
  API --> AI
  API --> OREPORT
  API <--> TG
```

| Layer | Stack |
|---|---|
| **Frontend** | React 18, TypeScript 5.6, Vite 6, Tailwind CSS 3.4, `motion` (Framer Motion), `lucide-react`, `idb`; Inter Variable + Noto Sans KR bundled for offline; PWA manifest + service worker |
| **Backend** | Cloudflare Worker (`worker/src/index.ts`) serving SPA assets + `/api/*` |
| **Storage** | Cloudflare D1 (`nightops-db`, migrations `0001`–`0007`), private R2 (`nightops-photos`) |
| **AI** | Gemini 3.5 Flash Lite + Upstage Solar Pro 4 (text/vision routing) with Workers AI fallback and a deterministic, context-grounded local fallback; grounded worker/manager system prompts |
| **Reports** | Hand-rolled XLSX writer, Hangul HWPX ZIP/template engine, vector PDF with embedded Noto Sans KR subset, print-ready HTML |
| **Channels** | Telegram Bot API webhook, Google OAuth, KakaoTalk OAuth, Telegram one-tap login |
| **Quality** | Vitest (82 tests), TypeScript build + worker typecheck, Playwright QA suite (`scripts/`), Day/Night WCAG AA contrast audit, `unprompted` design audit |

### Repository layout

```text
src/
  App.tsx                  app shell, role tabs, scroll reset, sheets
  screens/                 Landing, Auth, Onboarding, worker/*, manager/*
  components/              AiAssistant, ParsePanel, Calibrator, Map3D (2D map), HolidayCalendar, LegalSheet, …
  shared/                  parser, route optimizer, glossary, catalog, content, holidays, workload, types
  i18n/messages.ts         complete KO + UZ string tables
  lib/                     store (state + offline sync), api, db (IndexedDB), tts, theme, queue
worker/
  src/index.ts             REST API, auth, reports, sync, tenant isolation
  src/ai.ts                Gemini / Upstage / Workers AI routing + grounded prompts
  src/extract.ts           vision + text extraction (dispatch photos, files)
  src/pdf.ts, xlsx.ts, hwpx.ts, zip.ts, reports.ts, calendar.ts, tts.ts, telegram-bot.ts
  migrations/              0001_init → 0007_ai_conversations
tests/                     Vitest unit tests (parser, route, merge, queue, auth, reports, AI, calendar)
scripts/                   Playwright QA: audit_modes, qa_overnight_full (matrix / flow / sheets), qa_portfolio_shots, …
docs/screenshots/          portfolio screenshots used in this README
DESIGN.md                  design system: tokens, type scale, radius, blur budget, motion
```

---

## Local development & testing

Requirements: **Node.js 20+** (22 recommended), npm, Python 3 with Playwright for the live QA scripts.

```bash
npm ci                 # install dependencies
npm run dev            # Vite dev server → http://localhost:5173 (proxies /api → :8787)
npm test               # Vitest: 82 tests / 11 files
npm run typecheck      # tsc -b --force
npm run build          # tsc -b && vite build → dist/
npx tsc --noEmit -p worker/tsconfig.json   # typecheck the Worker
```

### Live QA scripts

The scripts under `scripts/` drive headless Chromium (default `/workspace/tools/bin/chrome-headless-shell`, override with `CHROME_BIN`) against any deployment URL. They are the evidence behind the numbers below:

```bash
python3 scripts/audit_modes.py                    # 60-scan Day/Night contrast + overflow audit (1440 + 390)
python3 scripts/qa_overnight_full.py matrix --vp 390   # every screen × theme × language (also 820, 1440)
python3 scripts/qa_overnight_full.py flow   --vp 1440 --theme dark --lang uz
python3 scripts/qa_overnight_full.py sheets --vp 390   # every sheet/modal state
python3 scripts/qa_portfolio_shots.py             # regenerate docs/screenshots/ from a fresh demo
```

### Deploy (Cloudflare)

```bash
npx wrangler login                                   # or set CLOUDFLARE_API_TOKEN
npx wrangler d1 migrations apply nightops-db --remote
npm run deploy                                       # build + wrangler deploy (Worker, assets, custom domain)
```

### Worker secrets & variables

Set secrets with `npx wrangler secret put <NAME>`; never commit them (`.env` / `.dev.vars` are git-ignored).

| Name | Type | Purpose |
|---|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | secret | Google OAuth (redirect URI `https://nightops.useclasspilot.com/api/auth/google/callback`) |
| `KAKAO_CLIENT_ID` / `KAKAO_CLIENT_SECRET` | var / secret | KakaoTalk OAuth (redirect URI `https://nightops.useclasspilot.com/api/auth/kakao/callback`) |
| `SESSION_SECRET` | secret | HMAC key for login/session hashes |
| `TELEGRAM_BOT_TOKEN` | secret | `@nightops_uz_bot` webhook token |
| `GEMINI_API_KEY` / `UPSTAGE_API_KEY` | secret | NightOps AI + photo/file extraction (Workers AI binding is the fallback) |
| `AI_MODEL`, `GEMINI_MODEL`, `UPSTAGE_MODEL`, `APP_BASE_URL`, `TELEGRAM_BOT_USERNAME` | vars (`wrangler.toml`) | Model IDs and public URLs |

---

## Quality & verification

Latest overnight QA pass on the live build (v3.0.9):

| Check | Result |
|---|---|
| Unit tests (`npm test`) | **103 / 103** passing in 13 files (incl. `security_hardening.test.ts`) |
| TypeScript build + Worker typecheck | clean |
| WCAG AA contrast & overflow audit (`audit_modes.py`) | **60 scans, 0 contrast failures, 0 overflow, 0 console errors** across Day/Night × 1440/390 |
| Full-app matrix (390 / 820 / 1440 × Day/Night × UZ/KO) | **104 / 104** scans per viewport (312 total) — contrast, overflow, clipped text, touch targets (≥44 px), console errors |
| Interactive flow QA (every tab, button, modal, download) | **122–123 checks per run**, all passing on 390, 820, 1440, dark UZ and light KO |
| Sheet/modal audit (`sheets`) | **64 / 64** per viewport (192 total) |
| Report exports | daily/weekly/monthly × `.xlsx` / `.hwpx` / `.pdf` / print HTML all return valid files |
| `unprompted` design audit (`audit … --strict`) | **100 / 100 · Grade A**, 0 errors, 0 warnings |
| Secrets & PII scan | no keys/tokens/phone numbers/personal emails in tracked files; `.env`/`.dev.vars` ignored |

QA findings fixed in this pass included: tab switches inheriting the previous screen's scroll offset, tablet-width plate chips clipped in the landing bento map, hero buttons wrapping mid-label at 820 px, desktop nav links below the 24 px target minimum, low-contrast car-size chips in the Car Editor (day + night), 32 px calibrator resize handles, invisible calibrator zone labels in Day mode, resident-notice placeholders rendering as em dashes, and a worker AI reply that jumped to a later queued car instead of the HUD's current car.

---

## Contributing, security & license

- Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and the PR checklist (CI runs `npm ci`, `npm test`, worker typecheck and `npm run build`).
- Please report vulnerabilities privately — see [SECURITY.md](SECURITY.md). The engineering guides live in [`docs/security/`](docs/security/): [AUTH](docs/security/AUTH.md), [DATA_SECURITY](docs/security/DATA_SECURITY.md), [THREAT_MODEL](docs/security/THREAT_MODEL.md), [SECURITY_CHECKLIST](docs/security/SECURITY_CHECKLIST.md).
- Licensed under the [MIT License](LICENSE).
