import { describe, expect, it } from 'vitest'
import { sim } from './helpers'

const signals = (s: ReturnType<typeof sim>) => s.reading.reasons.map((r) => r.signal)

describe('blocked', () => {
  it('fires on 2 disabled presses within 4 s', () => {
    const s = sim()
    s.ev({ k: 'dis', id: 'pay' }).at(800).ev({ k: 'dis', id: 'pay' }).tick()
    expect(s.reading.state).toBe('blocked')
    expect(s.reading.reasons[0]).toMatchObject({
      signal: 'disabled_press',
      count: 2,
      target: 'pay',
    })
    expect(s.reading.target).toBe('pay')
  })

  it('ignores disabled presses more than 4 s apart', () => {
    const s = sim()
    s.ev({ k: 'dis', id: 'pay' }).at(4500).ev({ k: 'dis', id: 'pay' }).tick()
    expect(s.reading.state).toBeNull()
  })

  it('fires on 2 dead presses on the same target within 4 s', () => {
    const s = sim()
    s.ev({ k: 'dead', id: 'saved' }).at(600).ev({ k: 'dead', id: 'saved' }).tick()
    expect(s.reading.state).toBe('blocked')
    expect(signals(s)).toContain('dead_press')
  })

  it('does not combine dead presses on different targets', () => {
    const s = sim()
    s.ev({ k: 'dead', id: 'a' }).at(600).ev({ k: 'dead', id: 'b' }).tick()
    expect(s.reading.state).toBeNull()
  })

  it('fires when the same field is rejected twice within 60 s, deduping bursts', () => {
    const s = sim()
    s.ev({ k: 'inv', id: 'pin', v: 1 }).at(100).ev({ k: 'inv', id: 'pin', v: 1 }).tick()
    expect(s.reading.state).toBeNull() // second within 500 ms is the same rejection
    s.at(30000).ev({ k: 'key', c: 'char' }).ev({ k: 'inv', id: 'pin', v: 1 }).tick()
    expect(s.reading.state).toBe('blocked')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'field_rejected', target: 'pin' })
  })

  it('does not count a cleared field (v: 0) as a rejection', () => {
    const s = sim()
    s.ev({ k: 'inv', id: 'pin', v: 1 }).at(5000).ev({ k: 'inv', id: 'pin', v: 0 }).tick()
    expect(s.reading.state).toBeNull()
  })
})

describe('searching', () => {
  const thrash = (s: ReturnType<typeof sim>, step: number, n: number) => {
    let y = 1000
    for (let i = 0; i < n; i++) {
      y += i % 2 ? -step : step
      s.at(s.now + 200).ev({ k: 'sc', id: 'w', y })
    }
  }

  it('fires on 4 scroll reversals with >= 300 px travel within 6 s', () => {
    const s = sim()
    s.ev({ k: 'sc', id: 'w', y: 1000 })
    thrash(s, 150, 6)
    s.tick()
    expect(s.reading.state).toBe('searching')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'scroll_reversals' })
  })

  it('needs enough travel', () => {
    const s = sim()
    s.ev({ k: 'sc', id: 'w', y: 1000 })
    thrash(s, 20, 6)
    s.tick()
    expect(s.reading.state).toBeNull()
  })

  it('fires when a step is revisited 3 times within 30 s', () => {
    const s = sim()
    for (const n of ['cart', 'address', 'cart', 'address', 'cart', 'address', 'cart'])
      s.at(s.now + 2000).ev({ k: 'step', n })
    s.tick()
    expect(s.reading.state).toBe('searching')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'revisits', count: 3 })
  })

  it('fires when 3 sections are opened without a press inside them', () => {
    const s = sim()
    for (const id of ['faq', 'returns', 'delivery']) s.at(s.now + 1000).ev({ k: 'open', id })
    s.tick()
    expect(s.reading.state).toBe('searching')
    expect(signals(s)).toContain('sections_unused')
  })

  it('does not fire when a press happens inside an opened section', () => {
    const s = sim()
    s.ev({ k: 'open', id: 'faq' }).at(500).ev({ k: 'dn', x: 1, y: 1, sec: 'faq' })
    for (const id of ['returns', 'delivery']) s.at(s.now + 1000).ev({ k: 'open', id })
    s.tick()
    expect(s.reading.state).toBeNull()
  })

  it('fires on 2 zoom changes within 20 s', () => {
    const s = sim()
    s.ev({ k: 'zm', v: 1.5 }).at(5000).ev({ k: 'zm', v: 2 }).tick()
    expect(s.reading.state).toBe('searching')
    expect(signals(s)).toContain('zoom')
  })
})

describe('hesitating', () => {
  const pay = { id: 'pay', l: 100, t: 100, r: 200, b: 140 }

  it('fires after 2.5 s of a fine pointer within 60 px of a primary control', () => {
    const s = sim({}, { prim: [pay], inView: true })
    s.tick() // layout is known from the first tick
    s.ev({ k: 'mv', x: 150, y: 170, pt: 'f' }) // 30 px below the button
    s.wait(2250)
    expect(s.reading.state).toBeNull()
    s.ev({ k: 'mv', x: 152, y: 172, pt: 'f' }).wait(500)
    expect(s.reading.state).toBe('hesitating')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'dwell_near_primary', target: 'pay' })
    expect(s.firstTime('hesitating')).toBe(2500)
  })

  it('does not dwell-trigger for coarse pointers', () => {
    const s = sim({}, { prim: [pay], inView: true })
    s.ev({ k: 'mv', x: 150, y: 120, pt: 'c' }).wait(4000)
    expect(signals(s)).not.toContain('dwell_near_primary')
  })

  it('a press resets the dwell timer', () => {
    const s = sim({}, { prim: [pay], inView: true })
    s.ev({ k: 'mv', x: 150, y: 120, pt: 'f' }).wait(2000)
    s.ev({ k: 'dn', x: 150, y: 120, pt: 'f' }).wait(2000)
    expect(s.reading.state).toBeNull()
  })

  it('a pointer resting after a press, or during typing, does not dwell', () => {
    const s = sim({}, { prim: [pay], inView: true })
    s.tick()
    s.ev({ k: 'mv', x: 150, y: 120, pt: 'f' }).ev({ k: 'dn', x: 150, y: 120, pt: 'f' }).wait(3000)
    expect(signals(s)).not.toContain('dwell_near_primary')
    s.ev({ k: 'mv', x: 151, y: 121, pt: 'f' })
    for (let i = 0; i < 12; i++) s.ev({ k: 'key', c: 'char' }).wait(250)
    expect(signals(s)).not.toContain('dwell_near_primary')
  })

  it('pointer far from the control never dwells', () => {
    const s = sim({}, { prim: [pay], inView: true })
    s.ev({ k: 'mv', x: 500, y: 500, pt: 'f' }).wait(5000)
    expect(signals(s)).not.toContain('dwell_near_primary')
  })

  it('fires after 8 s with the primary in view, recent input and no progress', () => {
    const s = sim({}, { prim: [{ ...pay, l: 0, r: 10 }], inView: true })
    s.ev({ k: 'step', n: 'payment' }).wait(7750, true)
    expect(s.reading.state).toBeNull()
    s.wait(500, true)
    expect(s.reading.state).toBe('hesitating')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'no_progress' })
  })

  it('scrolling or opening a section restarts the no-progress timer', () => {
    const s = sim({}, { prim: [pay], inView: true })
    s.ev({ k: 'sc', id: 'w', y: 0 }).wait(5000, true)
    s.ev({ k: 'sc', id: 'w', y: 300 }).wait(5000, true)
    s.ev({ k: 'open', id: 'policies' }).wait(5000, true)
    expect(s.reading.state).toBeNull()
    s.wait(3500, true)
    expect(s.reading.state).toBe('hesitating')
  })

  it('progress resets the no-progress timer', () => {
    const s = sim({}, { prim: [pay], inView: true })
    s.wait(6000, true).ev({ k: 'prog' }).wait(6000, true)
    expect(s.reading.state).toBeNull()
  })

  it('fires when toggling between two options 3 times within 15 s', () => {
    const s = sim()
    for (const id of ['std', 'exp', 'std', 'exp']) s.at(s.now + 700).ev({ k: 'opt', id, g: 'plan' })
    s.tick()
    expect(s.reading.state).toBe('hesitating')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'option_toggling', count: 3 })
  })

  it('does not count browsing through three different options', () => {
    const s = sim()
    for (const id of ['a', 'b', 'c', 'a']) s.at(s.now + 700).ev({ k: 'opt', id, g: 'plan' })
    s.tick()
    expect(s.reading.state).toBeNull()
  })
})

describe('agitated', () => {
  it('fires on 3 presses within 1 s inside 30 px', () => {
    const s = sim()
    s.ev({ k: 'dn', x: 100, y: 100, id: 'img' })
    s.at(150).ev({ k: 'dn', x: 110, y: 105, id: 'img' })
    s.at(300).ev({ k: 'dn', x: 104, y: 96, id: 'img' }).tick()
    expect(s.reading.state).toBe('agitated')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'rage_presses', count: 3 })
  })

  it('ignores presses spread apart in space or time', () => {
    const s = sim()
    s.ev({ k: 'dn', x: 100, y: 100 })
    s.at(150).ev({ k: 'dn', x: 300, y: 100 })
    s.at(300).ev({ k: 'dn', x: 500, y: 100 })
    s.at(1500).ev({ k: 'dn', x: 100, y: 100 }).tick()
    expect(s.reading.state).toBeNull()
  })

  it('fires on 6 fast horizontal direction flips within 1 s', () => {
    const s = sim()
    let x = 300
    for (let i = 0; i < 10; i++) {
      x += i % 2 ? -80 : 80
      s.at(s.now + 50).ev({ k: 'mv', x, y: 300, pt: 'f' })
    }
    s.tick()
    expect(s.reading.state).toBe('agitated')
    expect(signals(s)).toContain('pointer_shake')
  })

  it('ignores slow back-and-forth movement', () => {
    const s = sim()
    let x = 300
    for (let i = 0; i < 10; i++) {
      x += i % 2 ? -8 : 8
      s.at(s.now + 50).ev({ k: 'mv', x, y: 300, pt: 'f' })
    }
    s.tick()
    expect(s.reading.state).toBeNull()
  })

  it('fires on two bursts of 5 backspaces within 10 s', () => {
    const s = sim()
    const burst = () => {
      for (let i = 0; i < 5; i++) s.at(s.now + 150).ev({ k: 'key', c: 'backspace' })
    }
    burst()
    s.tick()
    expect(s.reading.state).toBeNull()
    s.at(s.now + 3000)
    burst()
    s.tick()
    expect(s.reading.state).toBe('agitated')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'backspace_burst', count: 2 })
  })
})

describe('idle', () => {
  it('a hidden tab is idle immediately and ends when visible', () => {
    const s = sim()
    s.ev({ k: 'vis', v: 0 }).tick()
    expect(s.reading.state).toBe('idle')
    s.at(5000).ev({ k: 'vis', v: 1 }).tick()
    expect(s.reading.state).toBeNull()
  })

  it('no input for 15 s is idle; any input ends it', () => {
    const s = sim()
    s.wait(14750)
    expect(s.reading.state).toBeNull()
    s.wait(250)
    expect(s.reading.state).toBe('idle')
    s.ev({ k: 'mv', x: 1, y: 1, pt: 'f' }).tick()
    expect(s.reading.state).toBeNull()
  })

  it('a fine pointer outside the window for 1.5 s is idle', () => {
    const s = sim()
    s.ev({ k: 'mv', x: 1, y: 1, pt: 'f' }).ev({ k: 'out' }).wait(1250)
    expect(s.reading.state).toBeNull()
    s.wait(250)
    expect(s.reading.state).toBe('idle')
    expect(s.reading.reasons[0]).toMatchObject({ signal: 'pointer_left' })
    s.ev({ k: 'in' }).tick()
    expect(s.reading.state).toBeNull()
  })

  it('idle overrides an active state', () => {
    const s = sim()
    s.ev({ k: 'dis', id: 'p' }).ev({ k: 'dis', id: 'p' }).tick()
    expect(s.reading.state).toBe('blocked')
    s.ev({ k: 'vis', v: 0 }).tick()
    expect(s.reading.state).toBe('idle')
  })
})
