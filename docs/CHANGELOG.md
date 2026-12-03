# Changelog

## Phase 0 — Setup (2026-12-03)

- Monorepo with npm workspaces, strict TypeScript, ESLint + Prettier, Vitest, size-limit.
- `packages/core`: public types, tsup build to ESM, CJS and IIFE `unstuck.min.js` (`window.Unstuck`).
- `e2e`: Playwright with desktop Chromium and Pixel 7 emulation; smoke test for the IIFE bundle.
- `server`: FastAPI skeleton with `/health`, pytest, ruff.
- CI: lint, typecheck, unit tests, build, size budget, Playwright, pytest, and a guard that fails if
  `data/`, `*.jsonl` or `.env` is tracked.
- Docs: CLAUDE.md, ETHICS, PRIVACY, DESIGN skeleton, README stub. MIT license.
