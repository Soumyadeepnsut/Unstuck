import { describe, expect, it } from 'vitest'
import { sim } from './helpers'

const block = (s: ReturnType<typeof sim>) =>
  s.ev({ k: 'dis', id: 'pay' }).ev({ k: 'dis', id: 'pay' })
const rage = (s: ReturnType<typeof sim>) => {
  for (let i = 0; i < 3; i++) s.ev({ k: 'dn', x: 10, y: 10, id: 'x' })
  return s
}

describe('state machine', () => {
  it('decays with a 1.5 s half-life and exits below 0.3 (hysteresis)', () => {
    const s = sim()
    block(s).tick()
    expect(s.reading.score).toBeCloseTo(1, 5)
    s.wait(1500, true)
    expect(s.reading.state).toBe('blocked')
    expect(s.reading.score).toBeCloseTo(0.5, 2)
    s.wait(1000, true) // 2.5 s -> 0.31
    expect(s.reading.state).toBe('blocked')
    s.wait(250, true) // 2.75 s -> 0.28
    expect(s.reading.state).toBeNull()
  })

  it('needs a score of 0.5 to enter', () => {
    const s = sim()
    // two disabled presses 1.8 s ago: strength 0.5^(1.8/1.5) = 0.44
    s.ev({ k: 'dis', id: 'p', t: -2000 }).ev({ k: 'dis', id: 'p', t: -1800 }).tick()
    expect(s.reading.state).toBeNull()
    expect(s.reading.score).toBeCloseTo(0.435, 2)
  })

  it('holds a state for 600 ms before switching to a stronger one', () => {
    const s = sim()
    block(s).tick()
    expect(s.reading.state).toBe('blocked')
    s.at(250)
    rage(s).tick()
    expect(s.reading.state).toBe('blocked') // held only 250 ms
    s.wait(500, true) // 750 ms in blocked; agitated is fresher and stronger
    expect(s.reading.state).toBe('agitated')
  })

  it('stays in the current state while a competing state is weaker', () => {
    const s = sim()
    block(s).tick()
    // an agitated trigger that happened 900 ms ago is weaker than the fresh blocked one
    for (let i = 0; i < 3; i++) s.ev({ k: 'dn', x: 10, y: 10, t: -900 })
    s.wait(750, true)
    expect(s.reading.state).toBe('blocked')
  })

  it('reports at most 3 reasons, strongest first, for the current state', () => {
    const s = sim()
    s.ev({ k: 'dead', id: 'a' }).ev({ k: 'dead', id: 'a' })
    s.at(300).ev({ k: 'inv', id: 'pin', v: 1 }).at(900).ev({ k: 'inv', id: 'pin', v: 1 })
    s.at(1000)
    block(s).tick()
    const r = s.reading
    expect(r.state).toBe('blocked')
    expect(r.reasons.map((x) => x.signal)).toEqual([
      'disabled_press',
      'field_rejected',
      'dead_press',
    ])
    expect(r.source).toBe('rules')
  })

  it('reports time in the current state', () => {
    const s = sim()
    block(s).tick()
    s.wait(1000, true)
    expect(s.reading.since).toBe(1000)
  })

  it('keeps buffers bounded over a 10-minute synthetic session', () => {
    const s = sim()
    let x = 0
    for (let t = 0; t < 600000; t += 16) {
      x = (x + 7) % 800
      s.at(t).ev({ k: 'mv', x, y: 300, pt: 'f' })
      if (t % 2000 === 0) s.ev({ k: 'dn', x, y: 300 })
      if (t % 500 === 0) s.ev({ k: 'sc', id: 'w', y: (t / 10) % 3000 })
      if (t % 300 === 0) s.ev({ k: 'key', c: 'char' })
      if (t % 250 === 0) s.tick()
    }
    const [ring, ...rest] = s.eng.sizes()
    expect(ring).toBeLessThanOrEqual(8192 + 1024) // live events + not-yet-compacted slots
    expect(ring).toBeGreaterThan(1500) // ~30 s of 60 Hz moves
    for (const n of rest) expect(n).toBeLessThan(200)
  })
})
