import type { Thresholds } from './config'
import type { Ctx, Engine, Rect } from './engine'
import type { Ev, KeyCat } from './events'
import { idOf } from './identity'

const IGN = '[data-unstuck-ignore]'
const PRIMARY = '[data-unstuck-primary]'
const INTERACTIVE =
  'a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=option],[role=menuitem],[tabindex]:not([tabindex="-1"]),' +
  PRIMARY
/** Controls with their own native feedback: never watched for dead presses. */
const FIELD =
  'input,select,textarea,label,summary,option,[contenteditable],[role=checkbox],[role=switch],[role=radio],[role=option],[role=tab]'
const OPTION = 'input[type=radio],[role=radio],[role=option],[role=tab]'
const GROUP = '[role=radiogroup],[role=tablist],[role=listbox],fieldset'
const DISABLED = ':disabled,[aria-disabled=true]'
const SECTION = '[data-unstuck-section],section,form,dialog,[role=dialog],main'
const LIVE = '[aria-live],[role=alert],[role=status]'

/** Key category only; the key itself is never stored. */
const cat = (k: string): KeyCat | null =>
  k === 'Backspace'
    ? 'backspace'
    : k === 'Delete'
      ? 'delete'
      : k === 'Enter'
        ? 'enter'
        : k === 'Tab'
          ? 'tab'
          : k.length === 1 || k === 'Unidentified' || k === 'Process'
            ? 'char'
            : /^(Arrow|Page|Home|End|Escape)/.test(k)
              ? 'nav'
              : null

type Watch = {
  el: Element
  s: Element
  id: string
  done?: boolean
  tm?: ReturnType<typeof setTimeout>
}
type Opened = { id: string; c: Element; b: Element }

/**
 * Attaches passive listeners and turns DOM activity into compact events for the engine.
 * Captures only what docs/PRIVACY.md allows: no text, values, keys, clipboard or URLs.
 */
export function record(root: Element, eng: Engine, th: Thresholds) {
  const doc = document
  const win = window
  const now = () => performance.now()
  const off: (() => void)[] = []
  const on = (tg: EventTarget, type: string, fn: (e: never) => void) => {
    const h = fn as EventListener
    tg.addEventListener(type, h, { capture: true, passive: true })
    off.push(() => tg.removeEventListener(type, h, { capture: true }))
  }
  const push = (e: Ev) => eng.push(e)
  const elOf = (t: EventTarget | null): Element | null =>
    t instanceof Element ? t : t instanceof Node ? t.parentElement : null
  const ok = (el: Element | null): el is Element => !!el && root.contains(el) && !el.closest(IGN)
  const ptOf = (e: PointerEvent): 'f' | 'c' => (e.pointerType === 'touch' ? 'c' : 'f')

  // ---- layout cache (measured on tick, resize and scroll; never in pointermove) ----
  const ctx: Ctx = { prim: [], inView: false }
  let primSig = ''
  const measure = () => {
    const H = win.innerHeight
    const W = win.innerWidth
    const prim: Rect[] = []
    let inView = false
    root.querySelectorAll(PRIMARY).forEach((el) => {
      if (el.closest(IGN)) return
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) return
      prim.push({ id: idOf(el), l: r.left, t: r.top, r: r.right, b: r.bottom })
      if (r.bottom > 0 && r.top < H && r.right > 0 && r.left < W) inView = true
    })
    ctx.prim = prim
    ctx.inView = inView
    // primary-control layout changes go into the stream (for the feature extractor)
    const sig = prim
      .map((p) =>
        [p.id, p.l, p.t, p.r, p.b].map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(),
      )
      .join(';')
    if (sig !== primSig) {
      primSig = sig
      const t = now()
      if (!prim.length) push({ t, k: 'pr' })
      for (const p of prim)
        push({
          t,
          k: 'pr',
          id: p.id,
          x: Math.round(p.l),
          y: Math.round(p.t),
          w: Math.round(p.r - p.l),
          h: Math.round(p.b - p.t),
        })
    }
  }
  let mraf = 0
  /** measure in the next animation frame (at most once per frame) */
  const remeasure = () => {
    mraf ||= requestAnimationFrame(() => {
      mraf = 0
      measure()
    })
  }

  // ---- dead-press watch ----
  const watches: Watch[] = []
  let mo: MutationObserver | null = null
  const respond = (test?: (w: Watch) => boolean) => {
    for (const w of watches) if (!test || test(w)) w.done = true
  }
  const onMut = (rs: MutationRecord[]) => {
    for (const r of rs) {
      const el = elOf(r.target)
      const a = r.attributeName
      if (
        !el ||
        el.closest(IGN) ||
        a?.startsWith('data-unstuck') ||
        (a === 'hidden' && el.hasAttribute('data-unstuck-show'))
      )
        continue
      const live = !!el.closest(LIVE)
      respond((w) => live || w.s.contains(el) || w.el.contains(el))
    }
  }
  const watch = (el: Element, id: string) => {
    const w: Watch = { el, s: el.closest(SECTION) ?? root, id }
    watches.push(w)
    if (!mo) {
      mo = new MutationObserver(onMut)
      mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
    }
    w.tm = setTimeout(() => {
      if (mo) onMut(mo.takeRecords())
      if (!w.done) push({ t: now(), k: 'dead', id })
      watches.splice(watches.indexOf(w), 1)
      if (!watches.length && mo) {
        mo.disconnect()
        mo = null
      }
    }, th.deadWatchMs)
  }

  // ---- presses ----
  const opened: Opened[] = []
  const press = (el: Element, x?: number, y?: number, pt?: 'f' | 'c') => {
    const t = now()
    const id = idOf(el)
    const d =
      el.closest(DISABLED) ??
      (x != null ? (doc.elementFromPoint?.(x, y!)?.closest(DISABLED) ?? null) : null)
    const f = (el.closest(INTERACTIVE) ? 1 : 0) | (d ? 2 : 0) | (el.closest(PRIMARY) ? 4 : 0)
    const o = opened.find((s) => s.c.contains(el) && !s.b.contains(el))
    push({ t, k: 'dn', x, y, id, pt, f, sec: o?.id })
    if (d) return push({ t, k: 'dis', id: idOf(d) })
    const lab = el.closest('label')
    const opt = el.closest(OPTION) ?? lab?.control?.closest(OPTION)
    if (opt) {
      const g = opt.closest(GROUP) ?? opt.parentElement ?? opt
      return push({ t, k: 'opt', id: idOf(opt), g: idOf(g) })
    }
    if (el.closest(FIELD)) return
    if (f & 1 || getComputedStyle(el).cursor === 'pointer') watch(el, id)
    else push({ t, k: 'empty', id })
  }

  on(doc, 'pointerdown', (e: PointerEvent) => {
    const el = elOf(e.target)
    if (ok(el)) press(el, Math.round(e.clientX), Math.round(e.clientY), ptOf(e))
  })
  // keyboard activation (Enter/Space on a control) arrives as a click with detail 0
  on(doc, 'click', (e: MouseEvent) => {
    const el = elOf(e.target)
    if (e.isTrusted && e.detail === 0 && ok(el)) press(el)
  })

  // ---- pointer movement, sampled at most once per animation frame ----
  let pm: PointerEvent | null = null
  let raf = 0
  on(doc, 'pointermove', (e: PointerEvent) => {
    if (!ok(elOf(e.target))) return
    pm = e
    raf ||= requestAnimationFrame(() => {
      raf = 0
      if (pm)
        push({
          t: now(),
          k: 'mv',
          x: Math.round(pm.clientX),
          y: Math.round(pm.clientY),
          pt: ptOf(pm),
        })
      pm = null
    })
  })
  on(doc, 'pointerout', (e: PointerEvent) => {
    if (!e.relatedTarget && e.pointerType !== 'touch') push({ t: now(), k: 'out' })
  })
  on(doc, 'pointerover', (e: PointerEvent) => {
    if (!e.relatedTarget && e.pointerType !== 'touch') push({ t: now(), k: 'in' })
  })

  // ---- scrolling (window and containers), throttled per frame ----
  let intentAt = -1e9
  const intent = () => (intentAt = now())
  on(doc, 'wheel', intent)
  on(doc, 'touchmove', intent)
  const pending = new Map<EventTarget, number>()
  on(doc, 'scroll', (e: Event) => {
    const tg = e.target!
    const w = tg === doc
    if (!w && !ok(elOf(tg))) return
    if (now() - intentAt > 300) respond() // scroll caused by the app counts as a response
    if (pending.has(tg)) return
    pending.set(
      tg,
      requestAnimationFrame(() => {
        pending.delete(tg)
        const el = w ? doc.scrollingElement : (tg as Element)
        if (!el) return
        measure()
        push({
          t: now(),
          k: 'sc',
          x: Math.round(el.scrollLeft),
          y: Math.round(el.scrollTop),
          id: w ? 'w' : idOf(el),
        })
      }),
    )
  })

  // ---- keyboard: category only ----
  on(doc, 'keydown', (e: KeyboardEvent) => {
    if (e.repeat) return
    const el = elOf(e.target)
    if (el?.closest(IGN)) return
    const c = cat(e.key)
    if (!c) return
    if (c === 'nav' || e.key === ' ') intent()
    const ev: Ev = { t: now(), k: 'key', c }
    if (el && el !== doc.body && root.contains(el)) ev.id = idOf(el)
    push(ev)
  })

  // ---- focus, validity, sections ----
  on(doc, 'focusin', (e: FocusEvent) => {
    const el = elOf(e.target)
    if (!el) return
    respond((w) => !w.el.contains(el))
    if (ok(el)) push({ t: now(), k: 'fo', id: idOf(el) })
  })
  on(doc, 'invalid', (e: Event) => {
    const el = elOf(e.target)
    if (ok(el)) push({ t: now(), k: 'inv', id: idOf(el), v: 1 })
  })
  const open = (c: Element, b: Element) => {
    const id = idOf(c)
    opened.push({ id, c, b })
    if (opened.length > 8) opened.shift()
    push({ t: now(), k: 'open', id })
  }
  on(doc, 'toggle', (e: Event) => {
    const d = e.target
    if (d instanceof HTMLDetailsElement && d.open && ok(d)) open(d, d.querySelector('summary') ?? d)
  })
  const amo = new MutationObserver((rs) => {
    for (const r of rs) {
      const el = r.target as Element
      if (!ok(el)) continue
      const v = el.getAttribute(r.attributeName!)
      if (r.attributeName === 'aria-invalid') {
        if (v === 'true') push({ t: now(), k: 'inv', id: idOf(el), v: 1 })
        else if (r.oldValue === 'true') push({ t: now(), k: 'inv', id: idOf(el), v: 0 })
      } else if (v === 'true' && r.oldValue !== 'true') {
        const c = doc.getElementById(el.getAttribute('aria-controls') ?? '')
        open(c ?? el, el)
      }
    }
  })
  amo.observe(root, {
    subtree: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: ['aria-invalid', 'aria-expanded'],
  })

  // ---- page state ----
  on(doc, 'visibilitychange', () => push({ t: now(), k: 'vis', v: doc.hidden ? 0 : 1 }))
  for (const type of ['hashchange', 'popstate', 'pagehide']) on(win, type, () => respond())
  on(win, 'resize', () => {
    measure()
    push({ t: now(), k: 'rs', w: win.innerWidth, h: win.innerHeight })
  })
  const vv = win.visualViewport
  if (vv) {
    let s0 = vv.scale
    on(vv, 'resize', () => {
      if (Math.abs(vv.scale - s0) < 0.05) return
      s0 = vv.scale
      push({ t: now(), k: 'zm', v: Math.round(s0 * 100) / 100 })
    })
  }
  if (doc.hidden) push({ t: now(), k: 'vis', v: 0 })
  push({ t: now(), k: 'rs', w: win.innerWidth, h: win.innerHeight })
  measure()

  return {
    ctx,
    measure,
    remeasure,
    respond: () => respond(),
    stop() {
      off.forEach((f) => f())
      amo.disconnect()
      mo?.disconnect()
      mo = null
      for (const w of watches) clearTimeout(w.tm)
      watches.length = 0
      cancelAnimationFrame(raf)
      cancelAnimationFrame(mraf)
      pending.forEach((h) => cancelAnimationFrame(h))
      pending.clear()
    },
  }
}

export type Recorder = ReturnType<typeof record>
