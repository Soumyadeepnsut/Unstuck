# Changelog

## Phase 0 — Setup (2026-12-03)

- Monorepo with npm workspaces, strict TypeScript, ESLint + Prettier, Vitest, size-limit.
- `packages/core`: public types, tsup build to ESM, CJS and IIFE `unstuck.min.js` (`window.Unstuck`).
- `e2e`: Playwright with desktop Chromium and Pixel 7 emulation; smoke test for the IIFE bundle.
- `server`: FastAPI skeleton with `/health`, pytest, ruff.
- CI: lint, typecheck, unit tests, build, size budget, Playwright, pytest, and a guard that fails if
  `data/`, `*.jsonl` or `.env` is tracked.
- Docs: CLAUDE.md, ETHICS, PRIVACY, DESIGN skeleton, README stub. MIT license.

## Phase 1 — Rule-based detector and demo (2026-12-03)

- `packages/core`: recorder (passive capture listeners, per-frame sampling, dead-press watch,
  disabled detection, layout cache), DOM-free engine (16 signals, exponential decay, hysteresis,
  600 ms hold, idle override, personal pace), side effects (`data-unstuck-state`, `--unstuck`,
  `data-unstuck-show` / `-for` / `-linger`), debug overlay with 20 s sparklines, `createUnstuck`
  API and `data-auto` script-tag start.
- Dwell is movement-driven (a resting pointer after a press or during typing does not count).
- `apps/demo`: "Basket" checkout (cart → address → payment) with four planted frictions and
  variant A (static) / B (adaptive) interventions in reserved space or anchored overlays.
- `e2e`: one bot per state on desktop and mobile emulation, two 3-minute calm bots, tick-budget
  check under 4× CPU throttling, 10-minute memory check.
- CI runs fast and slow Playwright suites; Pages workflow builds the demo (deploys once enabled).

## Phase 2 — Study site and backend (2026-12-04)

- Phase 1 follow-ups: tick reads layout in an animation frame and skips the hint scan while calm;
  scrolling and opening sections restart the no-progress timer; debug overlay "Copy log" button;
  budget test measures without Playwright trace snapshots and reports a fixed-workload control.
- `unstuck/lab`: separate entry (not in the core bundle) that streams compact events in 5 s
  batches, gzip where supported, `sendBeacon` on hide, localStorage queue with backoff.
- `server`: lab and aggregate endpoints, strict compact-event schema, gzip and size limits,
  per-process rate limits (never keyed by IP), admin JSONL export, server-side counterbalancing,
  SQLAlchemy models with Alembic migration, `render.yaml` for Render's free plan.
- `apps/lab`: consent, device check, six counterbalanced tasks with friction/clean versions,
  "I'm stuck" button, SEQ, skip/timeout, final screen with participant id and deletion.
- `unstuck/features`: shared feature extractor (25 features) with a browser/Node parity test;
  the recorder now records primary-control layout (`pr`) and the initial viewport.
- `ml/extract`: windowed, labelled feature rows (brief §6) and a data-quality report.
- CI: lab round-trip job (site → API → export → extract).
- Laptop study mode: SQLite at `data/unstuck.db` (WAL) by default, API also under `/api`, built lab
  served at `/` on the same port, `npm run study` (token in `server/.env`), `npm run backup`
  (SQLite online backup), `docs/STUDY_LOCAL.md`. Postgres and `render.yaml` still supported.

## Phase 3 — Learned model (in progress, 2026-12-04)

- `unstuck/model`: evaluator for `unstuck-gbdt-1` / `unstuck-logreg-1` with validation against the
  core feature list; rule/model blending (`blend`), `source` reporting.
- The debug overlay moved to `unstuck/debug` (`unstuck.debug.min.js`) so core stays under 8 KB; the
  demo imports it.
- `ml/extract`: `rules_state` (engine replay) and `obstacle_on` columns.
- `ml/train`: LOPO evaluation with inner-fold tuning, logistic regression and LightGBM, rules-only
  and rage-only baselines, per-state metrics, false alerts per calm minute, latency, pointer-type
  split, bootstrap CIs, plots, JSON export; tests check Python and JS parity (1e-6).
- `docs/MODEL_CARD.md` skeleton; results `[TBD]` until study data exists.
