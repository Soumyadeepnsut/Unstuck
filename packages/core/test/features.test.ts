import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Ev } from '../src/events'
import { FEATURES, extractFeatures, named, paceFrom } from '../src/features'

const { events } = JSON.parse(
  readFileSync(new URL('./fixtures/session.json', import.meta.url), 'utf8'),
) as { events: Ev[] }

const windows = (ev: Ev[], size = 5000, step = 500) => {
  const out: [number, number][] = []
  const t0 = ev[0]!.t
  const t1 = ev[ev.length - 1]!.t
  for (let s = t0; s + size <= t1; s += step) out.push([s, s + size])
  return out
}

describe('extractFeatures', () => {
  it('returns one finite value per named feature', () => {
    expect(FEATURES.length).toBeGreaterThanOrEqual(25)
    for (const [a, b] of windows(events)) {
      const v = extractFeatures(events, a, b)
      expect(v).toHaveLength(FEATURES.length)
      for (const x of v) expect(Number.isFinite(x)).toBe(true)
    }
  })

  it('is deterministic and ignores events after the window', () => {
    const [a, b] = windows(events)[3]!
    const v1 = extractFeatures(events, a, b)
    const v2 = extractFeatures(
      events.filter((e) => e.t <= b),
      a,
      b,
    )
    expect(Array.from(v2)).toEqual(Array.from(v1))
  })

  it('counts window signals on a synthetic stream', () => {
    const ev: Ev[] = [
      { t: 0, k: 'pr', id: 'pay', x: 100, y: 100, w: 100, h: 40 },
      { t: 0, k: 'step', n: 'payment' },
      { t: 1000, k: 'dis', id: 'pay' },
      { t: 1000, k: 'dn', x: 150, y: 120, pt: 'f', id: 'pay', f: 7 },
      { t: 1200, k: 'dn', x: 152, y: 121, pt: 'f', id: 'pay', f: 7 },
      { t: 1300, k: 'dn', x: 151, y: 122, pt: 'f', id: 'pay', f: 7 },
      { t: 1500, k: 'key', c: 'backspace' },
      { t: 1600, k: 'key', c: 'char' },
      { t: 2000, k: 'sc', id: 'w', y: 0 },
      { t: 2100, k: 'sc', id: 'w', y: 200 },
      { t: 2200, k: 'sc', id: 'w', y: 50 },
      { t: 2300, k: 'sc', id: 'w', y: 250 },
      { t: 2400, k: 'inv', id: 'pin', v: 1 },
      { t: 2500, k: 'opt', id: 'a', g: 'p' },
      { t: 2600, k: 'opt', id: 'b', g: 'p' },
      { t: 2700, k: 'opt', id: 'a', g: 'p' },
    ]
    const f = named(extractFeatures(ev, 0, 5000))
    expect(f).toMatchObject({
      disabled_presses: 1,
      rage_clusters: 1,
      press_rate: 3 / 5,
      backspace_share: 0.5,
      scroll_reversals: 2,
      scroll_travel: 200 + 150 + 200,
      field_rejections: 1,
      option_toggles: 2,
      pointer_fine: 1,
      pointer_coarse: 0,
    })
  })

  it('measures dwell near a primary control and personal pace', () => {
    const ev: Ev[] = [{ t: 0, k: 'pr', id: 'go', x: 100, y: 100, w: 100, h: 40 }]
    for (let t = 0; t <= 3000; t += 100)
      ev.push({ t, k: 'mv', x: 150 + (t % 200 ? 5 : 0), y: 170, pt: 'f' })
    const f = named(extractFeatures(ev, 0, 5000))
    expect(f.dwell_primary_ms).toBe(5000)
    expect(paceFrom(ev, 5000).speedMedian).toBeCloseTo(0.05, 3)
  })
})
