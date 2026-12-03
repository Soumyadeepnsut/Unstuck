# Design

> Skeleton — filled in from Phase 1 onwards.

## 1. Goals and non-goals

## 2. Architecture

- Recorder (DOM listeners → compact events, ring buffer)
- Engine (signals → rule scores → state machine)
- Model evaluator (optional, blended with rules)
- Reader API and side effects (`data-unstuck-state`, `--unstuck`, `data-unstuck-show`)
- Debug overlay

## 3. Event schema

## 4. Signals and thresholds

| State | Signal | Default threshold | Notes |
|---|---|---|---|

## 5. State machine

Decay, hysteresis, minimum hold time, idle handling, personal pace.

## 6. Feature list (`extractFeatures`)

## 7. Model schemas (`unstuck-gbdt-1`, `unstuck-logreg-1`)

## 8. Budgets

| Budget | Target | Measured |
|---|---|---|
| Core IIFE size (gzip, no model) | < 8 KB | `[TBD: measured in Phase 1]` |
| Tick work, 4× CPU throttle | < 1 ms | `[TBD: measured in Phase 1]` |
| Memory over a 10-minute session | no growth | `[TBD: measured in Phase 1]` |

## 9. Privacy constraints

See `docs/PRIVACY.md`.
