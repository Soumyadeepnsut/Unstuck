# Design

## 1. Goals and non-goals

**Goals.** Notice, in the moment, that a person is stuck in a web flow; name the state and the
reason in plain language; let the page offer small, reversible help. Zero runtime dependencies,
framework-free, private by construction, cheap enough to run on every tick on low-end phones.

**Non-goals.** Identifying or scoring people, inferring emotions as facts about a person, long-term
profiles, session replay. See `docs/ETHICS.md` and `docs/PRIVACY.md`.

## 2. Architecture

Entry points: `unstuck` (core: recorder, engine, effects, overlay), `unstuck/lab` (study-mode
uploader, kept out of the core bundle), `unstuck/features` (feature extractor), and the IIFE
builds `unstuck.min.js` (core) and `unstuck.features.min.js`.

```
DOM events ──► Recorder ──► compact events ──► Engine ─────────────► Reading
 (passive,      (recorder.ts)   (events.ts)     (engine.ts)            │
  capture)       · sampling       · 30 s ring    · signal detectors    ├─► side effects (effects.ts)
                 · dead-press     buffer          · decay + state       │    data-unstuck-state, --unstuck,
                   watch                            machine             │    data-unstuck-show/for/linger
                 · layout cache ─────── Ctx ──►  · personal pace       ├─► onChange / on('change')
                                                                        └─► debug overlay (overlay.ts)
```

- **Recorder** (DOM, `recorder.ts`): passive capture-phase listeners on `document`/`window`/
  `visualViewport`. Turns activity into compact events. Owns the dead-press watch and the layout
  cache of primary-control rects (measured on tick, resize and scroll, never in `pointermove`).
- **Engine** (DOM-free, `engine.ts`): incremental detectors fed by `push(event)`, and `tick(now,
  ctx)` which refreshes ongoing conditions, decays strengths and runs the state machine. Being
  DOM-free, it is unit-tested with synthetic event streams and will be reused by `ml/extract`.
- **API** (`unstuck.ts`): `createUnstuck(options)` wires recorder, engine, effects and overlay
  together and ticks every `tickMs` (default 250 ms).

## 3. Event schema

Events are plain objects `{ t, k, ... }` with `t` in ms (`performance.now()` clock).

| `k` | Meaning | Fields |
|---|---|---|
| `mv` | pointer move, sampled at most once per animation frame | `x`, `y`, `pt` |
| `dn` | press (pointerdown, or keyboard activation of a control) | `x`, `y`, `id`, `pt`, `f` (1 interactive, 2 disabled, 4 primary), `sec` |
| `dis` | press on a disabled / aria-disabled control | `id` (of the disabled control) |
| `dead` | press on an interactive element with no response within 1 s | `id` |
| `empty` | press on a non-interactive element whose cursor is not `pointer` | `id` |
| `opt` | an option chosen (radio, `role=radio/option/tab`, or its label) | `id`, `g` (group) |
| `sc` | scroll of the window (`id: 'w'`) or a container, sampled per frame | `x`, `y`, `id` |
| `key` | key category only: `char`, `backspace`, `delete`, `enter`, `tab`, `nav` | `c`, `id` (focused field) |
| `fo` | focus change | `id` |
| `inv` | field rejected (`v: 1`: `invalid` event or `aria-invalid="true"`) or cleared (`v: 0`) | `id`, `v` |
| `open` | section opened (`<details>` toggle or `aria-expanded="true"`) | `id` |
| `vis` | visibility change | `v` (1 visible) |
| `out` / `in` | fine pointer left / re-entered the window | — |
| `rs` | viewport resize | `w`, `h` |
| `zm` | visualViewport scale change (pinch zoom) | `v` (scale) |
| `pr` | primary-control layout changed (one event per visible primary; no `id` = none visible) | `id`, `x`, `y`, `w`, `h` |
| `rs` | also emitted once at start with the initial viewport | `w`, `h` |
| `step` / `prog` | app-reported step / progress | `n` |
| `mark` | app-reported lab label | `n`, `d` |

`pt` is `f` (mouse, pen) or `c` (touch). `id` is `data-unstuck-id` if present, else a 32-bit
FNV-1a hash (base 36) of tag + role + sibling index for up to 12 ancestors. Auto-repeat keydowns are
dropped. Nothing inside `[data-unstuck-ignore]` is recorded.

The ring buffer keeps the last 30 s (at most 8192 events; pruning is amortised O(1)).

### Dead-press detection

After a press on an interactive element (not a form field, label, option or summary, which have
native feedback), the recorder watches for 1000 ms. Any of these counts as a response:

- a DOM mutation inside the element or its nearest section (`[data-unstuck-section]`, `section`,
  `form`, `dialog`, `main`), or anywhere inside a live region (`aria-live`, `role=alert|status`);
- focus moving to an element outside the pressed one;
- `step()` or `progress()` being called;
- a scroll not preceded by user scroll intent (wheel, touchmove, navigation keys) within 300 ms;
- `hashchange`, `popstate` or `pagehide`.

Mutations made by Unstuck itself (`data-unstuck-*` attributes, `hidden` on `[data-unstuck-show]`,
anything in `[data-unstuck-ignore]`) are not responses. Apps should apply interventions through
`data-unstuck-*` attributes so that help is not mistaken for a response.

### Disabled detection

Walk up from the event target for `:disabled` or `[aria-disabled="true"]`; if none, check
`document.elementFromPoint(x, y)` and its ancestors, for browsers that retarget events away from
disabled controls. Browsers that dispatch no pointer events at all for disabled controls cannot be
covered by a passive recorder.

## 4. Signals and thresholds

Thresholds are in `packages/core/src/config.ts` and overridable via `thresholds`. "Brief" = taken
from the project brief; "chosen" = an initial design choice to be tuned with study data (Phase 3).

| State | Signal | Rule (default) | Source |
|---|---|---|---|
| blocked | `disabled_press` | ≥ 2 presses on disabled controls within 4 s | brief |
| blocked | `dead_press` | ≥ 2 dead presses on the same target within 4 s | brief |
| blocked | `field_rejected` | same field rejected ≥ 2 times within 60 s (repeats within 500 ms merged) | brief; merge window chosen |
| searching | `scroll_reversals` | ≥ 4 direction reversals within 6 s with ≥ 300 px travel (moves < 2 px ignored) | brief |
| searching | `revisits` | the same step or section revisited ≥ 3 times within 30 s (first visit not counted) | brief |
| searching | `sections_unused` | ≥ 3 distinct sections opened within 30 s with no press inside them | brief; 30 s window chosen |
| searching | `zoom` | ≥ 2 pinch-zoom (visualViewport scale) changes within 20 s | brief |
| hesitating | `dwell_near_primary` | fine pointer moved to within 60 px of a `[data-unstuck-primary]` control and stays ≥ 2.5 s without pressing or typing | brief; see note 1 |
| hesitating | `no_progress` | ≥ 8 s with a primary control in the viewport, some input in the last 15 s, and no `step()`/`progress()`, scroll or section opening | brief; see note 2 |
| hesitating | `option_toggling` | ≥ 3 switches between the same two options of a group within 15 s | brief |
| agitated | `rage_presses` | ≥ 3 presses within 1 s inside a 30 px radius | brief |
| agitated | `pointer_shake` | ≥ 6 horizontal direction flips within 1 s, each segment faster than the personal 75th percentile (fine pointers) | brief; see note 3 |
| agitated | `backspace_burst` | two bursts of ≥ 5 backspaces within 2 s, within 10 s | brief |
| idle | `tab_hidden` | document hidden | brief |
| idle | `pointer_left` | fine pointer outside the window ≥ 1.5 s with no other input | brief |
| idle | `no_input` | no input of any kind ≥ 15 s | brief |
| — | `empty_press` | press on a non-interactive element (recorded as a feature, not mapped to a state) | brief |

Notes:

1. **Dwell is movement-driven.** Dwell timing starts when the pointer *moves* into the zone. A
   press or a keystroke resets it, and it does not restart until the pointer moves again. Without
   this, a mouse left resting on a sticky "Continue" button after pressing it (or while the
   person types) would read as hesitating on the next step's primary button.
2. **"Input present"** is read as "some input in the last 15 s" (owner-approved interpretation).
   Scrolling (≥ 2 px) and opening a section restart the 8 s timer: reading is engagement, not
   hesitation (owner-approved after a calm bot reading the policies for > 8 s raised false alerts).
3. **Shake speed.** Before 20 s of session time, or before there are speed samples, the minimum
   segment speed is 0.6 px/ms (chosen). After that it is max(0.3 px/ms floor (chosen), personal
   75th percentile of pointer speed). Direction changes need |dx| ≥ 3 px.

## 5. State machine

- Each signal has a trigger time. Event signals trigger when their pattern completes; ongoing
  conditions (dwell, no progress, idle) re-trigger on every tick while they hold.
- Strength = 0.5^((now − trigger) / 1500 ms). Strengths below 0.01 are dropped.
- State score = max strength of its signals.
- **Idle overrides**: idle enters at ≥ 0.5 and holds while ≥ 0.3. While idle, other states are not
  reported. Any input clears `no_input`/`pointer_left` at once, and visibility clears
  `tab_hidden`, so idle ends on the first input. On leaving idle, the dwell and no-progress timers
  restart.
- **Hysteresis**: a non-idle state enters at score ≥ 0.5 and stays while ≥ 0.3.
- **Hold**: a state must have been held ≥ 600 ms before switching to a different, stronger
  non-idle state. Dropping below 0.3 can end a state at any time.
- **Reasons**: signals of the current state (or all non-idle signals when calm) with strength
  ≥ 0.1, strongest first, at most 3. `target` is the first reason's target.
- **Personal pace**: running samples (last 256) of pointer speed and inter-press interval, memory
  only, never persisted or sent. Quantiles are recomputed at most once a second, on demand.
- `on('change')` / `onChange` fire when the state or the leading reason changes.

## 6. Side effects and markup API

| Markup | Effect |
|---|---|
| `<html data-unstuck-state="blocked">` | current state (removed when calm) |
| `--unstuck` on `<html>` | current score, two decimals |
| `data-unstuck-show="blocked searching"` | element is shown (`hidden` removed) while the state is one of these |
| `data-unstuck-for="pay"` | …and only when a reason targets that id |
| `data-unstuck-linger="8000"` | …and stays visible this many ms after the state ends |
| `data-unstuck-primary` | marks a step's main control (dwell / no-progress) |
| `data-unstuck-id="pay"` | stable identity for an element |
| `data-unstuck-section` | scope for dead-press responses |
| `data-unstuck-ignore` | subtree is not observed |

## 7. Feature list (`extractFeatures`)

`extractFeatures(events, windowStart, windowEnd, pace?) → Float64Array` in
`packages/core/src/features.ts` (entry `unstuck/features`). Pure and deterministic; the e2e parity
test checks that Chromium and Node give bit-identical vectors for the same recorded stream.

History: each window is computed from the events in `[windowEnd − 30 s, windowEnd]`, the same
history the live 30 s ring buffer holds, so training (ml/extract) matches serving. Windows are
5 s long every 500 ms.

| # | Feature | Definition (within the window unless noted) |
|---|---|---|
| 1 | `speed_mean` | mean pointer-move segment speed, px/ms (fine pointers; segments < 250 ms) |
| 2 | `speed_p90` | 90th percentile of those speeds |
| 3 | `speed_rel` | `speed_mean` / personal median speed (last 256 samples in the history; 1 if unknown) |
| 4 | `straightness` | net displacement / path length of the window's moves (0 if none) |
| 5 | `flips_per_s` | horizontal direction changes (\|dx\| ≥ 3 px) per second |
| 6 | `dwell_primary_ms` | longest stay within 60 px of a primary control, started by movement |
| 7 | `press_rate` | presses per second |
| 8 | `rage_clusters` | presses completing ≥ 3 presses within 1 s inside 30 px |
| 9 | `dead_share` | dead presses / presses |
| 10 | `empty_presses` | presses on non-interactive elements |
| 11 | `disabled_presses` | presses on disabled controls |
| 12 | `scroll_reversals` | scroll direction reversals (moves ≥ 2 px) |
| 13 | `scroll_travel` | total scroll distance, px |
| 14 | `revisits` | step/section entries in the window that revisit one seen in the history |
| 15 | `sections_unused` | sections opened in the window with no press inside them |
| 16 | `zoom_events` | visualViewport scale changes |
| 17 | `field_rejections` | fields rejected |
| 18 | `backspace_share` | backspace keys / key events |
| 19 | `focus_changes` | focus changes |
| 20 | `option_toggles` | switches between options of the same group |
| 21 | `since_progress_ms` | at window end, time since `step`/`progress`/scroll/section-open (≤ 60 s) |
| 22 | `time_on_step_ms` | at window end, time since the step began (≤ 120 s) |
| 23 | `idle_fraction` | share of the window hidden or inside input gaps ≥ 2 s |
| 24 | `pointer_fine` | last pointer type seen was mouse/pen |
| 25 | `pointer_coarse` | last pointer type seen was touch |

Where the history has no `step`/`progress`, features 21–22 count from the oldest event available.

## 8. Model schemas and loading (`unstuck-gbdt-1`, `unstuck-logreg-1`)

Written by `ml/train/unstuck_train/export.py`, read by `unstuck/model` (`packages/core/src/model.ts`).

```jsonc
// gradient-boosted trees
{ "schema": "unstuck-gbdt-1", "version": "...", "features": [/* exactly docs §7, in order */],
  "classes": ["agitated", "blocked", ...], "base": [/* one per class */],
  "trees": [{ "class": 0, "f": [], "t": [], "l": [], "r": [], "v": [] }] }
// node i: leaf when f[i] < 0 (value v[i]); otherwise go to l[i] if x[f[i]] <= t[i], else r[i]
// logistic regression
{ "schema": "unstuck-logreg-1", "features": [...], "classes": [...],
  "mean": [...], "scale": [...], "weights": [[...]], "bias": [...] }
```

Each class's raw score is `base[k]` plus the leaf values of that class's trees (or
`w_k · ((x − mean) / scale) + b_k`). Probabilities are the softmax. The `features` array must match
the core's list exactly, or the model is refused.

**Packaging.** Model support and the debug overlay live in separate entries, so the core
script-tag bundle stays under 8 KB:

| Build | Contents |
|---|---|
| `unstuck` / `unstuck.min.js` | rules, recorder, effects |
| `unstuck/model` / `unstuck.model.min.js` | + feature extraction and model evaluator |
| `unstuck/debug` / `unstuck.debug.min.js` | + debug overlay (and model support) |

Importing an entry registers it with `createUnstuck`, so `{ model: json, debug: true }` works
unchanged. With the core-only build, either option logs one console warning and the detector runs
rules only.

**Blending.** Each tick, the model scores the last 5 s (with 30 s of history). Each state's score
is `max(rule, model)` by default (`blend: 'max' | 'rules' | 'model'`). `source` on the reading is
`rules`, `model` or `both` (both ≥ 0.5).

## 9. Budgets

| Budget | Target | Measured |
|---|---|---|
| Core IIFE size (gzip, no model, no overlay) | < 8 KB | 7.24 KB (size-limit, Phase 3) |
| Tick work, 4× CPU throttle, Chromium | mean < 1 ms after a 2 s warm-up; p95 ≤ control-loop p95 + 1 ms (same run) | reported per CI run (`[bot]` lines); previous runs: p50 0.4–0.5 ms, p95 1.0–2.0 ms, control p95 0.8–3.0 ms |
| Memory over a 10-minute session | no growth | +9 KB (CI, Phase 1) |

## 10. Privacy constraints

See `docs/PRIVACY.md`. Enforced in code by the recorder (only the listed fields are ever built)
and in tests (`packages/core/test/recorder.test.ts › privacy`).
