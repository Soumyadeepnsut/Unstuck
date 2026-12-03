# Privacy

Unstuck is private by construction: the recorder cannot capture what it does not listen for.

## What the recorder captures

| Category | Captured | Never captured |
|---|---|---|
| Pointer | positions and timings, pointer type (mouse / pen / touch) | — |
| Presses | positions and timings, target element identity | text of the element |
| Scroll | offsets and timings (window and scrollable containers) | — |
| Keyboard | key _category_ only: `char`, `backspace`, `delete`, `enter`, `tab`, `nav` | the actual key, character or input value |
| Focus | focus changes between elements | — |
| Forms | validity changes (`invalid`, `aria-invalid`) | input values, autofill contents |
| Elements | role and state: interactive, disabled, aria-disabled, aria-invalid | inner text, labels, attributes other than these |
| Page | visibility changes, viewport size, visualViewport scale | URLs with query strings, titles, screenshots |
| Layout | position and size of controls marked `data-unstuck-primary` | any other layout or content |
| App events | step names and progress events the app reports via `step()` / `progress()` | — |

Also never captured: clipboard contents, cookies, storage, network activity.

**Element identity** is `data-unstuck-id` when present, otherwise a short structural hash of
tag + role + position in the DOM tree. It never uses inner text.

Subtrees marked `data-unstuck-ignore` are not observed at all.

## Modes and what leaves the browser

| Mode | Leaves the browser |
|---|---|
| `live` (default) | Nothing. Readings stay in memory and are used only to adapt the page. |
| `lab` (`unstuck/lab`) | Raw compact events (as above) for a consented study participant, under a random participant id, batched every 5 s. The server rejects any event field outside the compact schema. |
| `aggregate` | Counter increments `(site, step, state, reason)` only. No session id, no raw events, no timestamps finer than a day. |

Personal pace (running medians of pointer speed and press rate) is kept in memory for the session
only and is never persisted or sent.

## Study (lab) data

- Collected only after informed consent on the study site.
- Stored under a random participant id; never with names, emails or IP addresses.
- The server does not log client IP addresses (uvicorn access log disabled).
- Participants can delete their data at any time using their participant id.
- Retention period: `[TBD by project owner]`.
- Raw study data is never committed to this repository; CI fails if `data/` or `*.jsonl` is tracked.

## Hosting

Default (current) mode: the study runs on the owner's laptop with SQLite and a Cloudflare quick
tunnel; see `docs/STUDY_LOCAL.md`, including what the tunnel provider can see.

Alternative hosted mode (supported, currently unused):

The backend runs on Render (free plan) with Postgres on Neon (free plan). `[TBD: data region,
confirmed in Phase 2]`.
