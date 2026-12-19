# Contributing to NightOps

Thanks for taking the time to improve NightOps! This project is a small, focused operations app for underground car-wash crews, so contributions that keep the codebase clean, fast and worker-friendly are especially welcome.

## Getting started

```bash
git clone https://github.com/abdulhamidovahliyor0222-svg/nightops.git
cd nightops
npm ci
npm run dev        # Vite dev server on http://localhost:5173
```

Node.js **20+** (22 recommended) is required. You need a Cloudflare account with Workers, D1 and R2 only if you want to run the backend locally or deploy.

### Useful commands

| Command | What it does |
|---|---|
| `npm run dev` | Frontend dev server (proxies `/api` → `:8787`) |
| `npm test` | Vitest suite (parser, routing, merge, queue, auth, reports, AI, calendar) |
| `npm run typecheck` | TypeScript project build check |
| `npm run build` | Production build (`tsc -b && vite build`) |
| `npx tsc --noEmit -p worker/tsconfig.json` | Typecheck the Cloudflare Worker |
| `python3 scripts/audit_modes.py` | Day/Night contrast + overflow audit against the live site |
| `python3 scripts/qa_overnight_full.py matrix --vp 390` | Full multi-viewport QA matrix |
| `python3 scripts/qa_overnight_full.py flow --vp 390` | Deep interaction QA |
| `python3 scripts/qa_overnight_full.py sheets --vp 390` | Sheet/modal contrast + layout audit |
| `npm run deploy` | Build + deploy the Worker, assets and custom domain |

## Pull request checklist

1. **Create a branch** — `main` is protected; please open a PR from a feature branch (`feat/...`, `fix/...`, `docs/...`).
2. **Keep it small and focused** — one behaviour change per PR is easiest to review.
3. **Run the checks** — `npm test`, `npm run build` and the worker typecheck must pass; CI runs them on every PR.
4. **Tests for logic changes** — parser, routing, merge, queue, calendar, report or AI-prompt changes should come with a unit test in `tests/`.
5. **Both languages** — the UI ships in Korean and Uzbek. Any new user-facing string belongs in `src/i18n/messages.ts` for both languages (the test suite checks key parity).
6. **Respect the design system** — read `DESIGN.md` first. NightOps uses a defined token palette (Night/Day via `data-theme`), 44px tap targets, WCAG AA contrast and a small blur/radius budget. Avoid raw hex colors in components.
7. **No personal data** — sample content, placeholders and tests must not contain real names, emails, phone numbers, student IDs or licence plates. Plates in fixtures are fictional last-4-digit values.

## Commit style

Short, imperative summaries are appreciated, e.g.:

```
fix(worker): keep the confirm sheet above the dock on iPhone
feat(manager): add weekly report aggregation
```

## Reporting issues

- Bugs and feature ideas: open a GitHub issue using the template in `.github/ISSUE_TEMPLATE/`.
- Security problems: follow [SECURITY.md](SECURITY.md) — please do not file public issues for vulnerabilities.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
