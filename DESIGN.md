# DESIGN.md — NightOps

## 1. Aesthetic Point of View
- **Reference World**: Underground parking garage at 02:00 — parked-car instrument cluster, painted pillar codes (`B5 · A04`), floor-plan signage, Korean car-wash crew night shift. "Nocturnal Precision": Midnight Slate + Electric Mint.
- **Surface Polarity**: Dual — Night/Garage default (dark), Day/Office alternative (`data-theme` on `<html>`), one attribute switches every token.
- **Density**: High-Density Operational — big plate/pillar numerals readable one-handed in a dim garage; compact chrome, generous tap targets (≥ 44 px).
- **Direction source**: this file + `src/styles.css` tokens (`--c-*`, `--radius-*`, `--ease-standard`).

## 2. Color Tokens (90% Neutral / 10% Accent)
Night (default) / Day
- `--bg-canvas`: `#090D14` (9 13 20) / `#F4F7FA` (244 247 250) — page background
- `--bg-surface` (`--c-card`): `#111824` / `#FFFFFF` — cards, sheets, dock fallback
- `--bg-subtle` (`--c-inset`): `#182130` / `#E9EFF5` — inset wells, inputs, inactive chips
- `--fg-primary` (`--c-ink`): `#F1F5F9` / `#0F172A` — 17.8:1 on dark canvas, 16.6:1 on light canvas
- `--fg-secondary` (`--c-ink2`): `#94A3B8` / `#475569` — 6.9:1 on dark surface, 7.6:1 on light surface
- `--fg-muted` (`--c-ink3`): `#8A9AB0` / `#5D6B7E` — 6.2:1 / 5.4:1 (captions only, never essential lone text)
- `--border-hairline` (`--c-hairline`): `rgba(255,255,255,0.08)` / `#D9E2EC` — 1 px structural dividers
- `--accent`: `#10E5A3` / `#047857` — the single signal hue (primary action, next car, active tab)
- `--accent-fg`: `#04251B` / `#FFFFFF` — 9.9:1 / 5.5:1 on accent
- `--route`: `#38BDF8` / `#036399` — route line, floor/pillar location ink (8.3:1 / 6.5:1)
- Status only: `--c-good` `#34D399` / `#047857`, `--c-warn` `#F59E0B` / `#92400E`, `--c-bad` `#FB7185` / `#BE123C`.
- No hue gradients on surfaces, no gradient text, no colored glows/shadows, no decorative blur orbs.

## 3. Typography & Optical Rules
- **Display / Body / UI Font**: Inter Variable + Noto Sans KR (bundled via `@fontsource`, `font-display` swap) — one sans family for the whole interface.
- **Monospace**: none in chrome; numerals use `tabular-nums` (`.num`) instead of a mono family.
- **Rendered sizes**: 10 type steps via `.t-display 32/38`, `.t-title 22/28`, `.t-headline 17.5/24`, `.t-body 15/22`, `.t-secondary 13/19`, `.t-caption 11/15`, `.t-micro 11/15` (sentence-case label, no uppercase tracking) plus data sizes 19–66 px for plate/pillar numerals.
- **Weights**: exactly 4 — 400 normal, 500 medium, 600 semibold, 700 bold (no 800/900).
- **Tracking**: negative only on display/numerals (`-0.02em…-0.05em`); captions/labels stay ≥ 0.

## 4. Spatial Grid & Geometry
- **Max Container**: app shell `max-w-[1120px]`, content columns `max-w-2xl/3xl/4xl`, landing `max-w-6xl` (1152 px) with `px-5 sm:px-6` gutter.
- **Primary Layout Motif**: single-column operational HUD cards + hairline-divided lists; landing = asymmetric 2-column hero (copy left, live HUD preview right) + bento feature grid.
- **Corner Radius Scale** (concentric `outer = inner + padding`): card 22 px, inset 13 px, button 16 px, chip 12 px, field 14 px, dock 26 px → tab pill 19 px, sheet 22 px → nested card 14 px / inset 12 px.
- **Blur Budget**: at most 3 translucent surfaces per view — sticky glass header (`.glassbar`), floating pill dock (`.dock`), modal sheet panel (`.glassbar`). Fallback: solid `--c-card` / `--c-canvas` at ≥ 0.94 alpha (used in Map2D HUD chips and when backdrop-filter is unsupported).
- **Elevation**: 2 levels — flat `.card` (hairline) and overlay/dock (`--shadow-pill` / `--shadow-lift`, neutral only).

## 5. Motion & Affordances
- **Curve & Timing**: `--ease-standard: cubic-bezier(0.2, 0, 0, 1)` for state and entrance (150 ms press, 180–200 ms state, 280 ms enter `.animate-riseIn`, 360 ms theme wipe). `--ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1)` (220–260 ms) for tactile press / hover lift; Framer Motion springs (`type: 'spring'`, stiffness 240–520, damping 26–38) for the hero + scroll-reveal entrances, the Hero HUD next-car swap, the sliding dock pill (`layoutId`), the dock entrance and the tab-panel entrance.
- **Interactive States**: crisp press `scale(0.97)` on `.tap` / `.btn-*` controls (dock tabs 0.94, AI FAB 0.95), a subtle 1–2 px hover lift (`.card-lift`, button lift) only under `@media (hover: hover) and (prefers-reduced-motion: no-preference)`, one-shot `.np-confirm` pulse on Done/Save, `2px solid var(--accent)` `:focus-visible` ring with 2 px offset on every control; `prefers-reduced-motion: reduce` collapses all animation/transition to 0.001 ms and swaps Framer springs for instant states (no `layoutId` travel).
- **Ambient motion**: a single `Spinner` (`animate-spin`) for in-flight requests, the Map2D worker dot (real GPS position) and the landing feature marquee strip (`.np-marquee`, 44 s linear, one copy of the 9-item list per loop, masked edge fade 8 %/92 %). The marquee pauses on hover (`hover:[animation-play-state:paused]`), pauses offscreen via `IntersectionObserver`, and under `prefers-reduced-motion: reduce` stops completely and becomes a cleanly horizontally scrollable strip (duplicate copies hidden). No other infinite loops; no pulse dots on labels; no bounce/spring easing on content cards.
- **Icons**: one library — Lucide React — normalized `stroke-width: 1.75` (CSS `svg.lucide`), size scale 12 / 14 / 16 / 18 / 20 / 26 px; brand glyphs (Google, KakaoTalk, Telegram) are official-color marks only. No emoji as UI icons, no 4-point sparkle icons.

## 6. Anti-Patterns Specific to This Brand
- Never show a full licence plate or a subscriber name — plates are last-4 only (PIPA); never add a fake plate or person to demo content.
- Never turn the garage palette into neon: no glow orbs, gradient text, purple/indigo accents, or tinted icon tiles repeated on every row.
- Never trade the 44 px thumb target or 16 px mobile input size for density — the crew works one-handed in gloves at 2 AM.
- Never animate static information (pulse dots on labels) — the only ambient loop allowed is the landing feature marquee, which must pause on hover/offscreen and stop under reduced motion — and never state a capability the app lacks ("3D" was removed in v3 — the map is a 2D SVG floor plan).

## Ownable element (D-12)
The **floor-by-floor pillar map + giant `B5 · A04` / plate HUD** with the glowing route line and the live worker dot — a signature only an underground car-wash crew would have; plus the 3-stacked-floor emerald-beacon brand mark.

## Performance & asset budget (M-06 / M-10)
- Entry JS ≤ 320 KB gzip (built: 213 KB gzip), CSS ≤ 100 KB gzip including the self-hosted font-face ranges (built: 92 KB gzip); fonts self-hosted (Inter Variable + Noto Sans KR 400/500/700 — the 800 face was removed).
- Images: only the app icon set (`nightops-logo-256.png` 66 KB, favicons 0.5–2 KB, maskable icons) plus lazy-loaded proof photos (`loading="lazy"`, width/height reserved).
- Fonts: bundled, no external font requests; no blocking font chain.
