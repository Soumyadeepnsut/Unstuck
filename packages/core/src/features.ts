/**
 * Feature extractor shared by the browser (model input, Phase 3) and ml/extract (Node).
 * Pure function of the event stream: no DOM, no clock, no randomness, so it gives identical
 * output in both environments for the same events (see the parity test in e2e).
 *
 * `events` must be time-ordered and may include history before `windowStart` (used for personal
 * pace, revisits, time since progress and time on step). Live use passes the 30 s ring buffer;
 * ml/extract passes the same 30 s of history (HISTORY_MS) so training matches serving.
 */
import type { Ev } from './events'

export const FEATURES = [
  'speed_mean', // px/ms over pointer-move segments in the window (fine pointers)
  'speed_p90',
  'speed_rel', // speed_mean / personal median speed (1 when unknown)
  'straightness', // net displacement / path length of pointer moves (1 = straight, 0 = no moves)
  'flips_per_s', // horizontal direction changes (|dx| >= 3 px) per second
  'dwell_primary_ms', // longest time the fine pointer stayed within 60 px of a primary control
  'press_rate', // presses per second
  'rage_clusters', // presses that complete a >= 3-in-1-s-within-30-px cluster
  'dead_share', // dead presses / presses (0 when no presses)
  'empty_presses',
  'disabled_presses',
  'scroll_reversals',
  'scroll_travel', // px
  'revisits', // step / section entries that revisit something seen before
  'sections_unused', // sections opened in the window with no press inside them
  'zoom_events',
  'field_rejections',
  'backspace_share', // backspace keys / key events (0 when no keys)
  'focus_changes',
  'option_toggles', // switches between options of the same group
  'since_progress_ms', // at window end, capped at 60 s
  'time_on_step_ms', // at window end, capped at 120 s
  'idle_fraction', // share of the window hidden or inside input gaps >= 2 s
  'pointer_fine', // one-hot of the last pointer type seen up to window end
  'pointer_coarse',
] as const

export type FeatureName = (typeof FEATURES)[number]
export type PaceIn = { speedMedian: number }

const INPUT = new Set(['mv', 'dn', 'key', 'sc', 'zm'])

/** History given to the extractor before each window end (matches the live ring buffer). */
export const HISTORY_MS = 30_000

/** Personal pace from the stream up to `until`: median of the last 256 pointer speeds. */
export function paceFrom(events: Ev[], until: number): PaceIn {
  const sp: number[] = []
  let last: Ev | undefined
  for (const e of events) {
    if (e.t > until) break
    if (e.k !== 'mv' || e.pt === 'c') continue
    if (last) {
      const dt = e.t - last.t
      if (dt > 0 && dt < 250) {
        const v = Math.hypot(e.x! - last.x!, e.y! - last.y!) / dt
        if (v > 0.02) sp.push(v)
      }
    }
    last = e
  }
  const tail = sp.slice(-256).sort((a, b) => a - b)
  return { speedMedian: tail.length ? tail[Math.min(tail.length - 1, tail.length >> 1)]! : 0 }
}

export function extractFeatures(
  events: Ev[],
  windowStart: number,
  windowEnd: number,
  pace: PaceIn = paceFrom(events, windowEnd),
): Float64Array {
  const out = new Float64Array(FEATURES.length)
  const span = Math.max(1, windowEnd - windowStart)
  const secs = span / 1000

  // history up to window end
  let lastProg = -Infinity
  let stepAt = -Infinity
  let step: string | undefined
  let pt: 'f' | 'c' | undefined
  const seen = new Set<string>()
  let prim: { id: string; l: number; t: number; r: number; b: number }[] = []
  let primAt = -Infinity

  // window accumulators
  const speeds: number[] = []
  let path = 0
  let x0 = NaN
  let y0 = NaN
  let x1 = NaN
  let y1 = NaN
  let lastMv: Ev | undefined
  let sign = 0
  let flips = 0
  let px = NaN
  let py = NaN
  let dwellStart: number | null = null
  let dwellMax = 0
  const downs: Ev[] = []
  let presses = 0
  let rage = 0
  let dead = 0
  let empty = 0
  let disabled = 0
  let revs = 0
  let travel = 0
  const scroll = new Map<string, { y: number; d: number }>()
  let revisits = 0
  const opened = new Map<string, boolean>()
  let zooms = 0
  let rejects = 0
  let keys = 0
  let bs = 0
  let focus = 0
  let toggles = 0
  const lastOpt = new Map<string, string>()
  let hiddenSince: number | null = null
  let hiddenMs = 0
  let lastInput = windowStart
  let gapMs = 0

  const near = () => {
    if (pt !== 'f' || px !== px) return undefined
    return prim.find((r) => {
      const dx = Math.max(r.l - px, 0, px - r.r)
      const dy = Math.max(r.t - py, 0, py - r.b)
      return dx * dx + dy * dy <= 3600
    })
  }
  const closeDwell = (t: number) => {
    if (dwellStart != null) dwellMax = Math.max(dwellMax, t - Math.max(dwellStart, windowStart))
    dwellStart = null
  }

  for (const e of events) {
    const t = e.t
    if (t > windowEnd) break
    const inWin = t >= windowStart
    if (e.k === 'mv' || e.k === 'dn') pt = e.pt ?? pt
    if (e.k === 'step' || e.k === 'prog') lastProg = t
    // engagement also restarts the no-progress timer (as in the rules)
    if ((e.k === 'sc' || e.k === 'open') && inWin) lastProg = t
    if (e.k === 'pr') {
      if (t !== primAt) prim = []
      primAt = t
      if (e.id) prim.push({ id: e.id, l: e.x!, t: e.y!, r: e.x! + e.w!, b: e.y! + e.h! })
    }
    if (e.k === 'step' && e.n !== step) {
      step = e.n
      stepAt = t
    }
    if (e.k === 'step' || e.k === 'open') {
      const key = (e.k === 'step' ? 's:' + e.n : 'o:' + e.id) as string
      if (seen.has(key)) {
        if (inWin) revisits++
      } else seen.add(key)
    }
    if (e.k === 'vis') {
      if (!e.v) hiddenSince = t
      else if (hiddenSince != null) {
        hiddenMs +=
          t - Math.max(hiddenSince, windowStart) > 0 ? t - Math.max(hiddenSince, windowStart) : 0
        hiddenSince = null
      }
    }
    if (!inWin) {
      if (e.k === 'mv') {
        px = e.x!
        py = e.y!
      }
      if (INPUT.has(e.k)) lastInput = t
      continue
    }

    if (INPUT.has(e.k)) {
      const g = t - Math.max(lastInput, windowStart)
      if (g >= 2000) gapMs += g
      lastInput = t
    }

    switch (e.k) {
      case 'mv': {
        if (e.pt === 'c') break
        if (x0 !== x0) {
          x0 = e.x!
          y0 = e.y!
        }
        if (lastMv && lastMv.t >= windowStart) {
          const dt = t - lastMv.t
          const dx = e.x! - lastMv.x!
          const d = Math.hypot(dx, e.y! - lastMv.y!)
          path += d
          if (dt > 0 && dt < 250) speeds.push(d / dt)
          if (Math.abs(dx) >= 3) {
            const s = Math.sign(dx)
            if (sign && s !== sign) flips++
            sign = s
          }
        }
        lastMv = e
        x1 = e.x!
        y1 = e.y!
        px = e.x!
        py = e.y!
        const r = near()
        if (!r) closeDwell(t)
        else if (dwellStart == null) dwellStart = t
        break
      }
      case 'dn': {
        presses++
        closeDwell(t)
        if (e.x != null) {
          downs.push(e)
          while (downs.length && downs[0]!.t < t - 1000) downs.shift()
          const n = downs.filter((d) => Math.hypot(d.x! - e.x!, d.y! - e.y!) <= 30).length
          if (n >= 3) rage++
        }
        if (e.sec && opened.has(e.sec)) opened.set(e.sec, true)
        break
      }
      case 'key':
        keys++
        if (e.c === 'backspace') bs++
        closeDwell(t)
        break
      case 'dead':
        dead++
        break
      case 'empty':
        empty++
        break
      case 'dis':
        disabled++
        break
      case 'sc': {
        const k = e.id ?? 'w'
        const s = scroll.get(k)
        if (!s) scroll.set(k, { y: e.y!, d: 0 })
        else {
          const dy = e.y! - s.y
          if (Math.abs(dy) >= 2) {
            const d = Math.sign(dy)
            travel += Math.abs(dy)
            if (s.d && d !== s.d) revs++
            s.d = d
            s.y = e.y!
          }
        }
        break
      }
      case 'open':
        if (!opened.has(e.id!)) opened.set(e.id!, false)
        break
      case 'zm':
        zooms++
        break
      case 'inv':
        if (e.v) rejects++
        break
      case 'fo':
        focus++
        break
      case 'opt': {
        const prev = lastOpt.get(e.g ?? '')
        if (prev !== undefined && prev !== e.id) toggles++
        lastOpt.set(e.g ?? '', e.id ?? '')
        break
      }
    }
  }
  closeDwell(windowEnd)
  if (hiddenSince != null) hiddenMs += windowEnd - Math.max(hiddenSince, windowStart)
  const tailGap = windowEnd - Math.max(lastInput, windowStart)
  if (tailGap >= 2000) gapMs += tailGap

  speeds.sort((a, b) => a - b)
  const mean = speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0
  let i = 0
  out[i++] = mean
  out[i++] = speeds.length
    ? speeds[Math.min(speeds.length - 1, Math.floor(speeds.length * 0.9))]!
    : 0
  out[i++] = pace.speedMedian > 0 ? mean / pace.speedMedian : 1
  out[i++] = path > 0 ? Math.hypot(x1 - x0, y1 - y0) / path : 0
  out[i++] = flips / secs
  out[i++] = dwellMax
  out[i++] = presses / secs
  out[i++] = rage
  out[i++] = presses ? dead / presses : 0
  out[i++] = empty
  out[i++] = disabled
  out[i++] = revs
  out[i++] = travel
  out[i++] = revisits
  out[i++] = [...opened.values()].filter((used) => !used).length
  out[i++] = zooms
  out[i++] = rejects
  out[i++] = keys ? bs / keys : 0
  out[i++] = focus
  out[i++] = toggles
  // with no progress / step in the history, count from the oldest event available
  const first = Math.min(events[0]?.t ?? windowStart, windowStart)
  out[i++] = Math.min(60000, windowEnd - (lastProg === -Infinity ? first : lastProg))
  out[i++] = Math.min(120000, windowEnd - (stepAt === -Infinity ? first : stepAt))
  out[i++] = Math.min(1, (hiddenMs + gapMs) / span)
  out[i++] = pt === 'f' ? 1 : 0
  out[i] = pt === 'c' ? 1 : 0
  return out
}

/** Named view of a feature vector (for debugging and reports). */
export const named = (v: Float64Array) =>
  Object.fromEntries(FEATURES.map((n, i) => [n, v[i]!])) as Record<FeatureName, number>
