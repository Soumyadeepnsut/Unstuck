import { createUnstuck, type Reading } from 'unstuck'
import 'unstuck/debug' // debug overlay (the demo has a Debug toggle)
import './style.css'

type Step = 'cart' | 'address' | 'payment' | 'done'
type LogEntry = { t: number; state: Reading['state']; reasons: string[]; target?: string }

declare global {
  interface Window {
    __unstuck: ReturnType<typeof createUnstuck>
    __log: LogEntry[]
  }
}

const params = new URLSearchParams(location.search)
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) =>
  Array.from(document.querySelectorAll(sel)) as T[]
const rupees = (n: number) => (n ? '₹' + n.toLocaleString('en-IN') : 'Free')

// ---- variant + debug (kept in the URL so a reload keeps them; no other storage) ----
const variant: 'A' | 'B' = params.get('variant') === 'A' ? 'A' : 'B'
const debug = params.get('debug') === '1'
const setParam = (k: string, v: string | null) => {
  const p = new URLSearchParams(location.search)
  if (v == null) p.delete(k)
  else p.set(k, v)
  p.delete('step')
  location.search = p.toString()
}
document.body.dataset.variant = variant
$('#v-a').setAttribute('aria-pressed', String(variant === 'A'))
$('#v-b').setAttribute('aria-pressed', String(variant === 'B'))
$('#v-a').addEventListener('click', () => variant !== 'A' && setParam('variant', 'A'))
$('#v-b').addEventListener('click', () => variant !== 'B' && setParam('variant', 'B'))
$<HTMLInputElement>('#debug').checked = debug
$('#debug').addEventListener('change', () => setParam('debug', debug ? null : '1'))
$('#restart').addEventListener('click', () => go('cart'))

// ---- detector ----
const u = createUnstuck({ debug, timing: params.get('timing') === '1' })
window.__unstuck = u
window.__log = []
u.on('change', (r) => {
  window.__log.push({
    t: performance.now(),
    state: r.state,
    reasons: r.reasons.map((x) => x.signal),
    target: r.target,
  })
  if (variant === 'B') highlight(r)
})
u.start()

// ---- order model ----
const order = { qty: 1, express: false, city: '' }
const render = () => {
  const sub = 1299 * order.qty
  const del = order.express ? 99 : 0
  const eta = new Date(Date.now() + (order.express ? 2 : 7) * 864e5).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  const bind: Record<string, string> = {
    subtotal: rupees(sub),
    delivery: rupees(del),
    total: rupees(sub + del),
    qty: String(order.qty),
    city: order.city || 'your address',
    eta,
  }
  $$('[data-bind]').forEach((el) => (el.textContent = bind[el.dataset.bind!] ?? ''))
  if (step === 'payment') primary.textContent = `Pay ${rupees(sub + del)}`
}

// ---- steps ----
const primary = $<HTMLButtonElement>('#primary')
let step: Step = 'cart'
const go = (next: Step) => {
  step = next
  $$('main > section').forEach((s) => (s.hidden = s.dataset.step !== next))
  $$('.steps li').forEach((li) => li.classList.toggle('on', li.dataset.for === next))
  document.querySelector('.bar')!.toggleAttribute('hidden', next === 'done')
  primary.dataset.unstuckId = next === 'payment' ? 'pay' : 'continue'
  primary.textContent = next === 'cart' ? 'Continue' : 'Continue to payment'
  primary.disabled = next === 'payment' && !$<HTMLInputElement>('#terms').checked
  clearHighlights()
  render()
  window.scrollTo(0, 0)
  u.step(next)
}

primary.addEventListener('click', () => {
  if (step === 'cart') go('address')
  else if (step === 'address' && validate()) go('payment')
  else if (step === 'payment') {
    $<HTMLInputElement>('#terms').checked = false
    go('done')
  }
})
$$('[data-back]').forEach((b) => b.addEventListener('click', () => go(b.dataset.back as Step)))
$('#again').addEventListener('click', () => {
  ;($('#addr') as HTMLFormElement).reset()
  order.qty = 1
  order.express = false
  order.city = ''
  $<HTMLSelectElement>('#qty').value = '1'
  go('cart')
})

// ---- planted friction 1: PIN field rejects valid input containing a space ----
const pin = $<HTMLInputElement>('#pin')
const pinError = $('#pin-error')
const validate = () => {
  let ok = true
  for (const id of ['name', 'phone', 'line1', 'city']) {
    const el = $<HTMLInputElement>('#' + id)
    const bad = !el.value.trim()
    el.toggleAttribute('aria-invalid', false)
    if (bad) el.setAttribute('aria-invalid', 'true')
    ok &&= !bad
  }
  if (!/^\d{6}$/.test(pin.value)) {
    pin.setAttribute('aria-invalid', 'true')
    pinError.hidden = false
    ok = false
  }
  return ok
}
pin.addEventListener('input', () => {
  if (pin.getAttribute('aria-invalid') === 'true') pin.setAttribute('aria-invalid', 'false')
  pinError.hidden = true
})

// ---- planted friction 2: "Use saved address" responds only after 3 s, silently ----
let loadingSaved = false
$('#saved').addEventListener('click', () => {
  if (loadingSaved) return
  loadingSaved = true
  setTimeout(() => {
    loadingSaved = false
    const fill: Record<string, string> = {
      name: 'A. Sharma',
      phone: '9800000000',
      line1: '12, MG Road',
      city: 'Bengaluru',
      pin: '560001',
    }
    for (const [id, v] of Object.entries(fill)) $<HTMLInputElement>('#' + id).value = v
    order.city = fill.city!
    pin.setAttribute('aria-invalid', 'false')
    pinError.hidden = true
    render()
    u.progress('saved-address')
  }, 3000)
})

// ---- planted friction 3: Pay disabled until the terms box below the fold is ticked ----
$('#terms').addEventListener('change', () => {
  primary.disabled = !$<HTMLInputElement>('#terms').checked
  if (!primary.disabled) clearHighlights()
})

// ---- real progress: a field gets a value, an option is chosen ----
$('#main').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement
  if (el.name === 'plan') order.express = el.value === 'exp'
  if (el.id === 'qty') order.qty = Number(el.value)
  if (el.id === 'city') order.city = el.value.trim()
  render()
  if (el.type === 'checkbox' ? el.checked : el.value.trim()) u.progress('field')
})

// ---- planted friction 4 lives in the footer: the return policy is in a collapsed <details> ----
$$('[data-open-policies]').forEach((a) =>
  a.addEventListener('click', () => {
    $<HTMLDetailsElement>('#policies').open = true
  }),
)

// ---- variant B interventions that go beyond show/hide ----
const clearHighlights = () =>
  $$('[data-unstuck-highlight]').forEach((el) => el.removeAttribute('data-unstuck-highlight'))
function highlight(r: Reading) {
  if (r.state !== 'blocked') return
  if (r.target === 'pay' && !$<HTMLInputElement>('#terms').checked)
    $('#terms-label').setAttribute('data-unstuck-highlight', '')
  if (r.target === 'pin') pin.setAttribute('data-unstuck-highlight', '')
}
pin.addEventListener('input', () => pin.removeAttribute('data-unstuck-highlight'))

// The "searching" chip is a fixed overlay: put it on the half of the screen away from the pointer.
let pointerY = 0
addEventListener('pointermove', (e) => (pointerY = e.clientY), { passive: true })
u.on('change', (r) => {
  if (r.state === 'searching') $('#chip').classList.toggle('chip-top', pointerY > innerHeight / 2)
})

// ---- start ----
const startStep = params.get('step') as Step | null
go(startStep && ['cart', 'address', 'payment', 'done'].includes(startStep) ? startStep : 'cart')
