# Unstuck

Detects when a person is stuck in a web flow, says why in plain language, and lets the page help
them in the moment. Zero dependencies, framework-free, MIT.

> Status: early development (Phase 1 — rule-based detector and demo). Not published yet.

## Quick look

```html
<script src="unstuck.min.js" data-auto data-debug></script>

<button data-unstuck-id="pay" data-unstuck-primary disabled>Pay</button>
<p data-unstuck-show="blocked" data-unstuck-for="pay" hidden>
  Tick “I agree to the terms” below to enable Pay.
</p>
```

```ts
import { createUnstuck } from 'unstuck'

const u = createUnstuck({ debug: true })
u.on('change', (r) => console.log(r.state, r.reasons)) // e.g. "blocked", [{ signal: 'disabled_press', count: 2, target: 'pay' }]
u.start()
u.step('payment') // tell it about real steps and progress
u.progress()
```

States: `blocked`, `searching`, `hesitating`, `agitated`, `idle`. Signals, thresholds and the state
machine are described in [docs/DESIGN.md](docs/DESIGN.md).

## Demo

`apps/demo` is a small checkout ("Basket", prices in ₹) with planted friction and two variants:
A (static) and B (adaptive help). Run it with `npm run dev -w @unstuck/demo` and open
`http://localhost:5173/?debug=1`.

## Principles

- **Private by construction** — no text, input values or key values are ever recorded. See
  [docs/PRIVACY.md](docs/PRIVACY.md).
- **For adapting the interface only** — never for identifying, scoring or pricing people. See
  [docs/ETHICS.md](docs/ETHICS.md).

## Development

See [CLAUDE.md](CLAUDE.md#how-to-run) for how to install, test and run everything.

## License

[MIT](LICENSE) © Soumyadeep
