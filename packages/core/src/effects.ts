import type { Reading } from './types'

const SHOW = '[data-unstuck-show]'
const seen = new WeakMap<Element, number>()

/**
 * Side effects of a reading: `data-unstuck-state` and `--unstuck` on <html>, and the `hidden`
 * attribute on `[data-unstuck-show="<state> ..."]` elements (optionally scoped with
 * `data-unstuck-for="<target>"` and kept visible for `data-unstuck-linger="<ms>"`).
 */
export function apply(r: Reading, root: Element, now: number) {
  const h = document.documentElement
  if (r.state) {
    if (h.getAttribute('data-unstuck-state') !== r.state)
      h.setAttribute('data-unstuck-state', r.state)
  } else h.removeAttribute('data-unstuck-state')
  const v = r.score.toFixed(2)
  if (h.style.getPropertyValue('--unstuck') !== v) h.style.setProperty('--unstuck', v)
  root.querySelectorAll<HTMLElement>(SHOW).forEach((el) => {
    const f = el.getAttribute('data-unstuck-for')
    const m =
      !!r.state &&
      el.getAttribute('data-unstuck-show')!.split(/\s+/).includes(r.state) &&
      (!f || r.target === f || r.reasons.some((x) => x.target === f))
    if (m) seen.set(el, now)
    const vis = m || now - (seen.get(el) ?? -1e12) < +(el.getAttribute('data-unstuck-linger') ?? 0)
    if (el.hidden === vis) el.hidden = !vis
  })
}

export function clear(root: Element) {
  const h = document.documentElement
  h.removeAttribute('data-unstuck-state')
  h.style.removeProperty('--unstuck')
  root.querySelectorAll<HTMLElement>(SHOW).forEach((el) => (el.hidden = true))
}
