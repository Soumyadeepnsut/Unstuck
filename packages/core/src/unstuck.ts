import { DEFAULTS, type Thresholds } from './config'
import { effects } from './effects'
import { createEngine } from './engine'
import { overlay } from './overlay'
import { record, type Recorder } from './recorder'
import type { MarkData, Options, Reading, Unstuck } from './types'

const now = () => performance.now()

export function createUnstuck(opts: Options = {}): Unstuck {
  const th: Thresholds = { ...DEFAULTS, ...opts.thresholds }
  const tickMs = opts.tickMs ?? 250
  const root = opts.root ?? document.body
  const fns = new Set<(r: Reading) => void>()
  if (opts.onChange) fns.add(opts.onChange)
  const eng = createEngine(th, now())
  const fx = effects(root)
  const tap = opts.tap
  if (tap) {
    const push = eng.push
    eng.push = (e) => {
      push(e)
      tap(e)
    }
  }
  let rec: Recorder | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let ov: ReturnType<typeof overlay> | undefined
  let cur: Reading = { state: null, score: 0, reasons: [], since: 0, source: 'rules' }

  const tick = () => {
    if (!rec) return
    const t0 = now()
    // layout is read in the next animation frame (where the browser lays out anyway),
    // never synchronously here, so a tick never forces layout
    rec.remeasure()
    const { reading, scores } = eng.tick(t0, rec.ctx)
    fx.apply(reading, t0)
    const changed =
      reading.state !== cur.state || reading.reasons[0]?.signal !== cur.reasons[0]?.signal
    cur = reading
    if (opts.debug || opts.timing) performance.measure?.('unstuck:tick', { start: t0 })
    ov?.update(reading, scores, t0, changed)
    if (changed) fns.forEach((f) => f(reading))
  }

  const app = (k: 'step' | 'prog' | 'mark', n?: string, d?: MarkData) => {
    eng.push({ t: now(), k, n, d })
    if (k !== 'mark') rec?.respond()
  }

  return {
    start() {
      if (rec) return
      rec = record(root, eng, th)
      timer = setInterval(tick, tickMs)
      if (opts.debug) ov = overlay(tickMs, now())
      tick()
    },
    stop() {
      if (!rec) return
      clearInterval(timer)
      rec.stop()
      rec = undefined
      ov?.remove()
      ov = undefined
      fx.clear()
    },
    step: (name) => app('step', name),
    progress: (label) => app('prog', label),
    mark: (name, data) => app('mark', name, data),
    reading: () => cur,
    on(_event, fn) {
      fns.add(fn)
      return () => fns.delete(fn)
    },
  }
}
