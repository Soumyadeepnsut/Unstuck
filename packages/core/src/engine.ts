import type { Thresholds } from './config'
import { createRing, type Ev } from './events'
import type { Reading, Reason, SignalName, State } from './types'

/** Cached client rect of a primary control. */
export type Rect = { id: string; l: number; t: number; r: number; b: number }
/** Layout context measured by the recorder on each tick (never inside pointermove). */
export type Ctx = { prim: Rect[]; inView: boolean }
export type Scores = Record<State, number>
export type Pace = { speedMedian: number; speedP75: number; pressIntervalMedian: number }

type Sig = Exclude<SignalName, 'model'>
type Trig = { at: number; count?: number; windowMs?: number; target?: string }
type TP = { t: number; id?: string; x?: number; y?: number; g?: string; v?: number; u?: boolean }

export const SIGNAL_STATE: Record<Exclude<SignalName, 'model'>, State> = {
  disabled_press: 'blocked',
  dead_press: 'blocked',
  field_rejected: 'blocked',
  scroll_reversals: 'searching',
  revisits: 'searching',
  sections_unused: 'searching',
  zoom: 'searching',
  dwell_near_primary: 'hesitating',
  no_progress: 'hesitating',
  option_toggling: 'hesitating',
  rage_presses: 'agitated',
  pointer_shake: 'agitated',
  backspace_burst: 'agitated',
  tab_hidden: 'idle',
  pointer_left: 'idle',
  no_input: 'idle',
  // recorded and used as a feature, not mapped to a state by the rules
  empty_press: 'idle',
}

const ACTIVE: State[] = ['blocked', 'searching', 'hesitating', 'agitated']
const STATE_LIST: State[] = [...ACTIVE, 'idle']

/** Drop entries older than t0 from the front of a time-ordered array. */
const since = <T extends { t: number }>(a: T[], t0: number): T[] => {
  let i = 0
  while (i < a.length && a[i]!.t < t0) i++
  if (i) a.splice(0, i)
  return a
}

/** Running sample of the last 256 values, for personal-pace quantiles (memory only). */
const sampler = () => {
  const s = new Float64Array(256)
  let i = 0
  let n = 0
  return {
    add(v: number) {
      s[i++ & 255] = v
      if (n < 256) n++
    },
    q(p: number) {
      if (!n) return 0
      const a = Array.from(s.subarray(0, n)).sort((x, y) => x - y)
      return a[Math.min(n - 1, (n * p) | 0)]!
    },
  }
}

/**
 * DOM-free detector + state machine. Feed it events with `push`, call `tick` on a timer.
 * All timing is in milliseconds on the same clock as the events.
 */
export function createEngine(th: Thresholds, start = 0) {
  const ring = createRing()
  const trig: Partial<Record<Sig, Trig>> = {}
  const fire = (s: Sig, at: number, count?: number, windowMs?: number, target?: string) => {
    trig[s] = { at, count, windowMs, target }
  }

  const dis: TP[] = []
  const dead: TP[] = []
  const rej: TP[] = []
  const downs: TP[] = []
  const flips: TP[] = []
  const bs: TP[] = []
  const bursts: TP[] = []
  const revs: TP[] = []
  const travel: TP[] = []
  const zooms: TP[] = []
  const opens: TP[] = []
  const opts: TP[] = []
  const visits = new Map<string, TP[]>()
  const seen = new Set<string>()
  const scroll = new Map<string, { y: number; d: number }>()
  const speeds = sampler()
  const gaps = sampler()

  let ctx: Ctx = { prim: [], inView: false }
  let pt: 'f' | 'c' = 'f'
  let px = NaN
  let py = NaN
  let last: TP | null = null
  let sign = 0
  let lastDown = -1
  let lastInput = start
  let lastProg = start
  let resumeAt = start
  let inViewSince: number | null = null
  let dwellStart: number | null = null
  let dwellId: string | undefined
  let hidden = false
  let outAt: number | null = null
  let step: string | undefined
  let p75 = 0
  let p75At = -1e9
  let state: State | null = null
  let enteredAt = start

  const input = (t: number) => {
    lastInput = t
    delete trig.no_input
    delete trig.pointer_left
  }

  const near = (): Rect | undefined => {
    if (pt !== 'f' || px !== px) return
    const R = th.dwellRadius
    return ctx.prim.find((r) => {
      const dx = Math.max(r.l - px, 0, px - r.r)
      const dy = Math.max(r.t - py, 0, py - r.b)
      return dx * dx + dy * dy <= R * R
    })
  }
  const dwell = (t: number) => {
    const r = near()
    if (!r) dwellStart = null
    else if (dwellStart == null || dwellId !== r.id) {
      dwellStart = t
      dwellId = r.id
    }
  }

  const visit = (key: string, t: number) => {
    if (!seen.has(key)) {
      if (seen.size > 256) seen.clear()
      seen.add(key)
      return
    }
    const a = since(visits.get(key) ?? [], t - th.revisitWindowMs)
    a.push({ t })
    visits.set(key, a)
    if (a.length >= th.revisits) fire('revisits', t, a.length, th.revisitWindowMs, key.slice(2))
  }

  // personal 75th percentile of pointer speed, recomputed at most once a second and only on demand
  const shakeMin = (t: number) => {
    if (t - start < th.paceWarmupMs) return th.shakeMinSpeed
    if (t - p75At > 1000) {
      p75At = t
    }
    return p75 ? Math.max(th.shakeFloorSpeed, p75) : th.shakeMinSpeed
  }

  function push(e: Ev) {
    ring.push(e)
    const t = e.t
    switch (e.k) {
      case 'mv': {
        input(t)
        if (e.pt) pt = e.pt
        const x = e.x!
        const y = e.y!
        if (last && pt === 'f') {
          const dt = t - last.t
          const dx = x - last.x!
          if (dt > 0 && dt < 250) {
            const sp = Math.hypot(dx, y - last.y!) / dt
            if (sp > 0.02) speeds.add(sp)
            if (Math.abs(dx) >= 3) {
              const s = Math.sign(dx)
              if (sign && s !== sign) {
                flips.push({ t, v: sp })
                since(flips, t - th.shakeWindowMs)
                const min = shakeMin(t)
                const n = flips.filter((f) => f.v! >= min).length
                if (n >= th.shakeFlips) fire('pointer_shake', t, n, th.shakeWindowMs)
              }
              sign = s
            }
          }
        }
        last = { t, x, y }
        px = x
        py = y
        dwell(t)
        break
      }
      case 'dn': {
        input(t)
        if (e.pt) pt = e.pt
        if (e.x != null) {
          px = e.x
          py = e.y!
          downs.push({ t, x: e.x, y: e.y })
          since(downs, t - th.rageWindowMs)
          const n = downs.filter(
            (d) => Math.hypot(d.x! - e.x!, d.y! - e.y!) <= th.rageRadius,
          ).length
          if (n >= th.ragePresses) fire('rage_presses', t, n, th.rageWindowMs, e.id)
        }
        if (lastDown >= 0) gaps.add(t - lastDown)
        lastDown = t
        if (e.sec) for (const o of opens) if (o.id === e.sec) o.u = true
        // dwell restarts only when the pointer moves again
        dwellStart = null
        break
      }
      case 'dis': {
        dis.push({ t, id: e.id })
        since(dis, t - th.disabledWindowMs)
        if (dis.length >= th.disabledPresses)
          fire('disabled_press', t, dis.length, th.disabledWindowMs, e.id)
        break
      }
      case 'dead': {
        dead.push({ t, id: e.id })
        since(dead, t - th.deadWindowMs)
        const n = dead.filter((d) => d.id === e.id).length
        if (n >= th.deadPresses) fire('dead_press', t, n, th.deadWindowMs, e.id)
        break
      }
      case 'empty':
        fire('empty_press', t, 1, undefined, e.id)
        break
      case 'inv': {
        if (!e.v) break
        since(rej, t - th.fieldWindowMs)
        const same = rej.filter((r) => r.id === e.id)
        if (same.length && t - same[same.length - 1]!.t < 500) break
        rej.push({ t, id: e.id })
        if (same.length + 1 >= th.fieldRejections)
          fire('field_rejected', t, same.length + 1, th.fieldWindowMs, e.id)
        break
      }
      case 'key': {
        input(t)
        dwellStart = null // typing: attention is elsewhere
        if (e.c !== 'backspace') break
        bs.push({ t })
        since(bs, t - th.backspaceWindowMs)
        if (bs.length >= th.backspaces) {
          bs.length = 0
          bursts.push({ t })
          since(bursts, t - th.burstWindowMs)
          if (bursts.length >= th.backspaceBursts)
            fire('backspace_burst', t, bursts.length, th.burstWindowMs, e.id)
        }
        break
      }
      case 'sc': {
        input(t)
        const k = e.id ?? 'w'
        const s = scroll.get(k)
        if (!s) {
          if (scroll.size > 64) scroll.clear()
          scroll.set(k, { y: e.y!, d: 0 })
          break
        }
        const dy = e.y! - s.y
        if (Math.abs(dy) < 2) break
        lastProg = t // reading/scrolling is engagement: restarts the no-progress timer
        const d = Math.sign(dy)
        travel.push({ t, v: Math.abs(dy) })
        if (s.d && d !== s.d) revs.push({ t })
        s.d = d
        s.y = e.y!
        since(revs, t - th.scrollWindowMs)
        since(travel, t - th.scrollWindowMs)
        const sum = travel.reduce((a, b) => a + b.v!, 0)
        if (revs.length >= th.scrollReversals && sum >= th.scrollMinTravel)
          fire('scroll_reversals', t, revs.length, th.scrollWindowMs, k === 'w' ? undefined : k)
        break
      }
      case 'zm': {
        input(t)
        zooms.push({ t })
        since(zooms, t - th.zoomWindowMs)
        if (zooms.length >= th.zooms) fire('zoom', t, zooms.length, th.zoomWindowMs)
        break
      }
      case 'vis':
        hidden = !e.v
        if (!hidden) delete trig.tab_hidden
        break
      case 'out':
        outAt = t
        break
      case 'in':
        outAt = null
        delete trig.pointer_left
        break
      case 'step':
        lastProg = t
        if (e.n !== step) {
          step = e.n
          visit('s:' + e.n, t)
        }
        break
      case 'prog':
        lastProg = t
        break
      case 'open': {
        lastProg = t // opening a section is engagement: restarts the no-progress timer
        visit('o:' + e.id, t)
        opens.push({ t, id: e.id, u: false })
        since(opens, t - th.sectionsWindowMs)
        const ids = new Set(opens.filter((o) => !o.u).map((o) => o.id))
        if (ids.size >= th.sectionsUnused) fire('sections_unused', t, ids.size, th.sectionsWindowMs)
        break
      }
      case 'opt': {
        opts.push({ t, id: e.id, g: e.g })
        since(opts, t - th.optionWindowMs)
        const seq = opts.filter((o) => o.g === e.g)
        const ids = new Set<string | undefined>()
        let switches = 0
        for (let i = seq.length - 1; i >= 0; i--) {
          ids.add(seq[i]!.id)
          if (ids.size > 2) break
          if (i < seq.length - 1 && seq[i]!.id !== seq[i + 1]!.id) switches++
        }
        if (switches >= th.optionToggles)
          fire('option_toggling', t, switches, th.optionWindowMs, e.g)
        break
      }
    }
  }

  /**
   * `model`: class probabilities by state name (from unstuck/model), blended per state with the
   * rule scores: 'max' (default) takes the larger, 'rules' ignores the model, 'model' uses it alone.
   */
  function tick(
    now: number,
    c: Ctx,
    model?: Partial<Record<State, number>>,
    blend: 'max' | 'rules' | 'model' = 'max',
  ): { reading: Reading; scores: Scores } {
    ring.prune(now)
    ctx = c
    p75 = speeds.q(0.75)
    // content may have moved away from a still pointer; dwell only starts on movement
    if (dwellStart != null && near()?.id !== dwellId) dwellStart = null
    if (c.inView) inViewSince ??= now
    else inViewSince = null

    // ongoing conditions refresh their trigger time while they hold
    if (hidden) fire('tab_hidden', now)
    if (outAt != null && pt === 'f' && now - Math.max(outAt, lastInput) >= th.leaveMs)
      fire('pointer_left', now, undefined, th.leaveMs)
    if (now - lastInput >= th.noInputMs) fire('no_input', now, undefined, th.noInputMs)
    if (dwellStart != null && now - dwellStart >= th.dwellMs)
      fire('dwell_near_primary', now, undefined, th.dwellMs, dwellId)
    if (
      inViewSince != null &&
      now - lastInput < th.inputRecentMs &&
      now - Math.max(lastProg, inViewSince, resumeAt) >= th.noProgressMs
    )
      fire('no_progress', now, undefined, th.noProgressMs, c.prim[0]?.id)

    // strengths: exponential decay from the last trigger
    const str: Partial<Record<Sig, number>> = {}
    const sc: Scores = { blocked: 0, searching: 0, hesitating: 0, agitated: 0, idle: 0 }
    for (const k in trig) {
      const s = k as Sig
      const v = 0.5 ** ((now - trig[s]!.at) / th.halfLifeMs)
      if (v < 0.01) {
        delete trig[s]
        continue
      }
      if (s === 'empty_press') continue
      str[s] = v
      const st = SIGNAL_STATE[s]
      if (v > sc[st]) sc[st] = v
    }

    const rule = { ...sc }
    if (model && blend !== 'rules')
      for (const st of STATE_LIST) {
        const p = model[st] ?? 0
        sc[st] = blend === 'model' ? p : Math.max(sc[st], p)
      }

    // state machine: idle overrides, hysteresis on enter/exit, minimum hold before switching
    let next = state
    if (state === 'idle' ? sc.idle >= th.exit : sc.idle >= th.enter) next = 'idle'
    else {
      if (state === 'idle') {
        next = null
        resumeAt = now
        dwellStart = null
      }
      let lead: State = 'blocked'
      for (const s of ACTIVE) if (sc[s] > sc[lead]) lead = s
      if (!next) {
        if (sc[lead] >= th.enter) next = lead
      } else if (sc[next] < th.exit) next = sc[lead] >= th.enter ? lead : null
      else if (
        lead !== next &&
        sc[lead] >= th.enter &&
        sc[lead] > sc[next] &&
        now - enteredAt >= th.holdMs
      )
        next = lead
    }
    if (next !== state) {
      state = next
      enteredAt = now
    }

    const reasons: Reason[] = (Object.keys(str) as Sig[])
      .filter(
        (s) => str[s]! >= 0.1 && (state ? SIGNAL_STATE[s] === state : SIGNAL_STATE[s] !== 'idle'),
      )
      .sort((a, b) => str[b]! - str[a]!)
      .slice(0, 3)
      .map((s) => {
        const g = trig[s]!
        const o: Reason = { signal: s }
        if (g.count != null) o.count = g.count
        if (g.windowMs != null) o.windowMs = g.windowMs
        if (g.target != null) o.target = g.target
        return o
      })

    const reading: Reading = {
      state,
      score: state ? sc[state] : Math.max(...ACTIVE.map((s) => sc[s])),
      reasons,
      since: now - enteredAt,
      source: 'rules',
    }
    if (reasons[0]?.target) reading.target = reasons[0].target
    if (model && state && blend !== 'rules') {
      const r = rule[state]
      const p = model[state] ?? 0
      reading.source =
        blend === 'model' || (p > r && r < th.enter) ? 'model' : p >= th.enter ? 'both' : 'rules'
      if (!reasons.length && reading.source === 'model')
        reading.reasons = [{ signal: 'model', count: Math.round(p * 100) }]
    }
    return { reading, scores: sc }
  }

  return {
    push,
    tick,
    events: ring.all,
    pace: (): Pace => ({
      speedMedian: speeds.q(0.5),
      speedP75: speeds.q(0.75),
      pressIntervalMedian: gaps.q(0.5),
    }),
  }
}

export type Engine = ReturnType<typeof createEngine>
