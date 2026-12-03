# Unstuck — working rules

Unstuck is an open-source (MIT), zero-dependency, framework-free browser library that detects when
a person is stuck in a web flow, says why in plain language, and lets the page help them in the
moment. Around the library: a demo checkout, a study site that collects labelled interaction data,
a FastAPI backend, an ML pipeline, and an aggregate dashboard.

## Non-negotiable rules

1. **Clean-room.** This is an independent implementation. Never search for, download, read, copy,
   port or imitate the code, model files, feature lists, thresholds or documentation of any existing
   commercial "mood recognition" or "frustration detection" library — in particular the
   libraries.dev Mood recognition kit and its `MoodRecognition.json`. Base the design only on the
   build brief, general engineering knowledge and published academic research. If a file from such a
   library appears in this repo, stop and tell the owner; do not open it.
2. **Privacy by construction.** The recorder may capture only: pointer positions and timings, press
   positions and timings, pointer type, scroll offsets and timings, key _categories_ (`char`,
   `backspace`, `delete`, `enter`, `tab`, `nav` — never the actual key or character), focus changes,
   form validity changes, element roles and states (interactive, disabled, aria-disabled,
   aria-invalid), visibility changes, viewport size and visualViewport scale, and step/progress
   events the app reports. Never capture text content, input values, key values, clipboard, URLs
   with query strings, or screenshots. Element identity = `data-unstuck-id` if present, else a short
   structural hash of tag + role + position in the DOM tree, never inner text.
3. **Intended use.** Readings exist only to adapt the interface while it is in use. Unstuck must not
   be used to identify or authenticate people, monitor or score people at work or in education,
   judge honesty or fraud risk, or decide prices, offers, eligibility or access (see
   `docs/ETHICS.md`). Demo interventions are small and reversible (highlight, hint, way out); never
   block the user, never move an element under the pointer, never show discounts.
4. **Data handling.** Lab (study) data is stored under a random participant id with consent, never
   with names, emails or IP addresses; the server must not log client IPs. Production (aggregate)
   mode sends only counter increments `(site, step, state, reason)` — no session id, no raw events.
   Raw study data is never committed: `data/`, `*.jsonl`, `.env` are gitignored and CI fails if any
   are tracked.
5. **Git.** Commits are authored by the owner's configured git identity. Do **not** add
   `Co-Authored-By` lines, "Generated with Claude Code" lines, or any AI attribution to commit
   messages, PR descriptions, code comments or docs. Small, meaningful conventional-commit messages.
   Never push without asking.
6. **Free tier first.** Static apps → GitHub Pages; FastAPI → Render free plan; Postgres → Neon free
   plan. No paid services.
7. **No invented facts.** No numbers, benchmarks or claims about other products in docs. Where a
   figure is needed and not measured yet, write `[TBD: measured in Phase N]`.
8. **Tests are part of done.** Every phase ends with passing tests and a short `docs/CHANGELOG.md`
   entry.

## Working in phases

Phases 0–5 as defined in the build brief. At the end of each phase: stop, report what was built,
how to run it, test results and open questions, then wait for "Continue to Phase N".

## Layout

```
packages/core/     the library: recorder, signals, rules, state machine, model evaluator, reader API, hints
packages/react/    optional useUnstuck() hook (Phase 4)
apps/demo/         checkout demo, variant A static / B adaptive, debug overlay (Phase 1)
apps/lab/          study site (Phase 2)
apps/dashboard/    aggregate counts dashboard (Phase 4)
server/            FastAPI app (Python 3.11)
ml/extract/        Node: raw JSONL -> feature rows using packages/core (Phase 2)
ml/train/          Python training + evaluation + export (Phase 3)
ml/reports/        committed eval outputs (never raw data)
e2e/               Playwright bots
docs/              DESIGN, ETHICS, PRIVACY, STUDY_PROTOCOL, PILOT_PLAN, MODEL_CARD, PRD, CHANGELOG
```

## How to run

Prerequisites: Node ≥ 20 (CI uses 22), npm ≥ 10, Python 3.11.

```sh
npm install
npm run lint          # eslint + prettier --check
npm run typecheck     # tsc --noEmit in every workspace
npm test              # vitest unit tests
npm run build         # builds packages/core -> dist/ (ESM, CJS, IIFE unstuck.min.js)
npm run size          # size-limit budget (core IIFE < 8 KB gzipped)
npx playwright install chromium   # once
npm run e2e           # Playwright: desktop chromium + mobile emulation (needs a prior build)
```

Server (on Windows use `py -3.11 -m venv .venv` and `.venv\Scripts\activate`):

```sh
cd server
python3.11 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
ruff check . && pytest
alembic upgrade head                            # DATABASE_URL, default sqlite:///./unstuck-dev.db
uvicorn app.main:app --reload --no-access-log   # access log off: never log client IPs
```

Server environment: `DATABASE_URL` (Neon Postgres in production), `ADMIN_TOKEN` (required for
`/admin/export`), `CORS_ORIGINS` (comma-separated allowlist), optional `MAX_BODY_BYTES`,
`RATE_PER_S`, `RATE_BURST`. Never commit `.env` files.

Study site and data pipeline:

```sh
npm run dev -w @unstuck/lab        # http://localhost:5174, talks to VITE_API_URL (default http://localhost:8000)
# lab round-trip e2e against local servers:
LAB_URL=http://localhost:5174 API_URL=http://localhost:8000 ADMIN_TOKEN=... npx playwright test lab.spec.ts -c e2e/playwright.config.ts
npm run check -w @unstuck/extract -- ../../data/export.jsonl
npm run extract -w @unstuck/extract -- ../../data/export.jsonl ../../data/features.csv
```

## Conventions

- TypeScript strict everywhere. `packages/core` has zero runtime dependencies.
- Prettier: no semicolons, single quotes, width 100. Markdown is not auto-formatted.
- Commit types: `feat`, `fix`, `test`, `docs`, `build`, `ci`, `chore`, `refactor`, `perf`, with a
  scope where useful, e.g. `feat(core): add dead-press detection`.
- Feature names, signals and thresholds are documented in `docs/DESIGN.md`; keep it in sync.
