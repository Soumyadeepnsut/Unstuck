import { DEFAULTS, type Thresholds } from '../src/config'
import { createEngine, type Ctx } from '../src/engine'
import type { Ev } from '../src/events'
import type { Reading } from '../src/types'

/** Drives an engine with a synthetic clock: feed events, then step time in ticks. */
export function sim(over: Partial<Thresholds> = {}, ctx: Ctx = { prim: [], inView: false }) {
  const eng = createEngine({ ...DEFAULTS, ...over }, 0)
  let now = 0
  let last: Reading | null = null
  const seen: { t: number; state: Reading['state'] }[] = []
  const tick = () => {
    last = eng.tick(now, ctx).reading
    if (seen.at(-1)?.state !== last.state) seen.push({ t: now, state: last.state })
    return last
  }
  const api = {
    eng,
    ctx,
    get now() {
      return now
    },
    /** push an event at the current time (or at `t`) */
    ev(e: Omit<Ev, 't'> & { t?: number }) {
      eng.push({ t: now, ...e } as Ev)
      return api
    },
    /** advance time in 250 ms ticks (keeps input fresh only if `active`) */
    wait(ms: number, active = false) {
      const end = now + ms
      while (now < end) {
        now = Math.min(end, now + 250)
        if (active) eng.push({ t: now, k: 'key', c: 'tab' })
        tick()
      }
      return api
    },
    at(t: number) {
      now = t
      return api
    },
    tick,
    get reading() {
      return last ?? tick()
    },
    /** states entered so far, in order */
    get states() {
      return seen.map((s) => s.state)
    },
    firstTime(state: Reading['state']) {
      return seen.find((s) => s.state === state)?.t
    },
  }
  return api
}
