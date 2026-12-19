# NightOps — Underground Car-Wash Operations PWA

**Live:** https://nightops.useclasspilot.com

NightOps is a full-stack, offline-first, 4-language (**KO / UZ / EN / RU**) multi-tenant operations app for Korean apartment & commercial-building visit car-wash crews. Managers paste raw Korean iMessage/Kakao dispatch texts; workers get a pillar-exact route on an interactive **Three.js 3D B1–B5 garage map**, a dark-garage HUD, a persistent **Car Memory** bank, and step-by-step SOPs — everything working in basement dead zones via IndexedDB + service worker.

The flagship seeded building is **해운대 두산위브더제니스 (B1–B5)** (154,007 m² residential + 22,543 m² commercial, 4,469 spaces, zones A–F), with 11 more Korean complex presets and custom-building onboarding.

## Feature map

| Area | What ships |
|---|---|
| Onboarding | Language picker (한국어 / Oʻzbekcha / English / Русский) → role (팀장님 Manager / 작업자 Worker) → company (presets 유진세차 · 갓차 · 인스타워시 · 카앤피플 · 스팀닥터 or custom crew) → building (Zenith + 11 presets or custom N-floor building) → name → **1-tap Demo Mode**. Worker invite-code join (`XXX-XXX`). |
| Worker 5 tabs | **Today / HUD** (giant `B5 · A04` + plate, Car Memory auto-fill, warning pills, original Korean + translation, `Done → Next Car`, `Not Found`, `Skip`, `Issue`, pace & ETA, undo), **Route** (3D map + list, Pillar Snap, GPS/compass, distance + arrow, re-sort from here), **Cars** (searchable Car Memory, add/edit/notes/scratch history), **Learn** (10-step exterior, 6-step interior, steam, 5-step safety, 11 speed levers, 15 Korean phrase cards with Web Speech TTS), **Me** (stats, language switch, role switch, sync queue). |
| Manager 5 tabs | **Dispatch** (paste → auto-parse → editable car cards → route policy → save), **Live** (polling every 10 s, worker pace/ETA, Not-Found/Issue alerts with Car-Memory-prefilled 1-tap reply, shift summary copy, close shift), **Buildings** (portfolio switcher, add building, 3D map + drag/resize **Calibrator** saved to D1), **Quality** (photo proof viewer, scratch/issue records, 5 Korean resident notice templates auto-filled from a car), **Team** (roster, invite code + rotate, pace table, CSV settlement export & Korean settlement text). |
| 3D map | Three.js stacked B1–B5 slabs, Zone A–F blocks with pillar ticks, car pins colored by status, glowing route line, pulsing next-car ring and worker dot, tap-floor to explode/focus, orbit + pinch/zoom, floor chips, and a Canvas-2D isometric fallback for devices without WebGL. |
| Hybrid location | `navigator.geolocation` (live GPS when above ground) + `DeviceOrientationEvent` compass heading + **Pillar Snap** (floor → zone → pillar) with live distance and directional arrow to the next car. |
| Routing | Zero-backtrack optimizer: floor sequence (B5→B1 default or my floor), serpentine zone/pillar order, nearest-neighbor from the worker's snapped pillar, 2-opt local pass, floor-transition walking estimates. |
| Offline-first | `public/sw.js` app-shell/runtime cache + IndexedDB (`kv` snapshot, FIFO `ops` queue with `client_uuid` idempotency and client timestamps, pending photo blobs). Every worker action succeeds offline and auto-syncs on reconnect; header pill shows `Online / Offline · Queued (N)`. |
| 4-language | Every UI string is typed against the Korean base dictionary (`src/i18n/messages.ts`) — TypeScript fails the build if any of the 4 locales misses a key. SOPs, phrasing, speed manual and notices are localized in `src/shared/content.ts`. Notes/instructions use a 3-layer translation: **glossary canonicalization** (`src/shared/glossary.ts`) → **D1 cache** (`translations_cache`) → **Workers AI Llama 3.3** with a regex guard that preserves pillar/plate/floor codes. Original Korean is always shown beside the translation. |
| Photos | Worker camera capture (`before` / `after` / `scratch` / `issue`) queued as blobs in IndexedDB, uploaded to **R2** (`nightops-photos`) with per-session access via `/api/photos/:id/file?token=…`. |
| Multi-tenancy | Every tenant gets its own `company_id`; buildings are shared catalog rows or custom; sessions carry `company_id + building_slug + role`. Invite codes are per company+building. |

## Stack

- **Frontend:** React 18 + Vite 6 + TypeScript + Tailwind CSS + Three.js + `idb` + Inter/Noto Sans KR (bundled for offline). PWA manifest + service worker.
- **Backend:** one Cloudflare Worker (`worker/src/index.ts`) serving `/api/*` and the built SPA via Workers Static Assets — **D1** (`nightops-db`), **R2** (`nightops-photos`), **Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`), custom domain `nightops.useclasspilot.com`.
- **Shared domain code** used by client, worker and tests: `src/shared/{parser,route,glossary,catalog,content,types}.ts`.

## Repository layout

```
src/
  shared/        parser.ts · route.ts · glossary.ts · catalog.ts · content.ts · types.ts
  i18n/          messages.ts (KO base + UZ/EN/RU typed complete)
  lib/           db.ts (IndexedDB) · queue.ts · api.ts · store.tsx · hooks.ts · utils.ts
  components/    Map3D.tsx · Calibrator.tsx · ParsePanel.tsx · CarEditor.tsx · ui.tsx
  screens/       Onboarding.tsx · worker/{Today,Route,Cars,Learn,Me}Tab.tsx
                 manager/{Dispatch,Live,Buildings,Quality,Team}Tab.tsx
public/          sw.js · manifest.webmanifest · icons/
worker/          src/index.ts · migrations/0001_init.sql
tests/           parser.test.ts · route.test.ts · queue.test.ts (Vitest)
scripts/         qa_live.py (Playwright live QA) · qa-results.json
wrangler.toml    Worker + D1 + R2 + AI + assets + custom domain
```

## Development

```bash
npm install
npm run dev          # Vite dev server on :5173 (proxies /api → :8787)
wrangler dev         # Worker + D1/R2/AI emulation on :8787
npm run test         # Vitest unit tests (parser, route optimizer, offline queue)
npm run typecheck
npm run build        # tsc -b && vite build → dist/
```

### Database

```bash
wrangler d1 migrations apply nightops-db --remote
```

Tables: `companies`, `buildings`, `company_buildings`, `invite_codes`, `sessions`, `shifts`, `jobs`, `vehicles`, `vehicle_notes`, `job_photos`, `messages`, `translations_cache`, `op_log` (see `worker/migrations/0001_init.sql`).

### Deploy

```bash
npm run deploy       # vite build && wrangler deploy (Worker + assets + custom domain)
```

### Live QA

```bash
python3 scripts/qa_live.py
```

Runs headless Chromium (Playwright) against https://nightops.useclasspilot.com across mobile **390×844** and desktop **1440×900**:
onboarding, 4-language rendering, invite-code join, iMessage paste parsing, HUD, offline toggle → queue → offline reload → online drain, Car Memory persistence (D1), Three.js 3D map + floor focus, Pillar Snap, manager Dispatch/Live/Calibrator/Quality/Team, Not-Found alert → manager reply → translated worker banner, 1-tap Demo Mode + role switch.
It asserts **zero page errors, zero console errors outside the intentional offline window, and zero horizontal overflow**, and writes the screenshots:

- `downloads/nightops-live-worker-390.png`
- `downloads/nightops-live-3d-map.png`
- `downloads/nightops-live-manager.png`
- `downloads/nightops-live-manager-alert.png`

## API surface (Worker)

| Method & path | Purpose |
|---|---|
| `GET /api/health` · `GET /api/catalog` | health + preset catalog |
| `POST /api/onboard` · `POST /api/join` | tenant/session creation (demo:true seeds Zenith shift + Car Memory) |
| `GET /api/state` | session, company, portfolio buildings, active building, latest shift + jobs, vehicles, photo metas |
| `POST /api/sync` | idempotent batch drain of queued ops (`job_event`, `shift_save`, `vehicle_save`, `vehicle_note`, `message`, `photo_meta`, `calibration`) with `op_log` dedupe |
| `POST /api/translate` | glossary → D1 cache → Workers AI (with code-preservation guard) |
| `GET /api/live` · `GET /api/team` | live shift board + worker pace; roster + settlement stats |
| `POST /api/photos` · `GET /api/photos/:id/file` | R2 upload/download scoped by session token |
| `POST /api/buildings` · `POST /api/session/building` · `POST /api/invites/rotate` | custom building, building switch, invite rotation |
| `POST /api/shift/close` · `POST /api/jobs/:id/reply` | close shift, manager reply |

## Privacy

This is a public-ready B2B product: no personal data is hardcoded anywhere in code, seed data or placeholders. Plates and vehicle notes are scoped per company + building; photos live in private R2 and are only served to an authenticated session of the owning company; demo tenants are isolated per session.
