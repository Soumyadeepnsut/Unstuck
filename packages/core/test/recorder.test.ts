// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULTS } from '../src/config'
import { effects } from '../src/effects'
import { createEngine } from '../src/engine'
import type { Ev } from '../src/events'
import { idOf } from '../src/identity'
import { record, type Recorder } from '../src/recorder'
import '../src/overlay'
import { createUnstuck } from '../src/unstuck'

let rec: Recorder | undefined
let eng: ReturnType<typeof createEngine>

const start = (html: string) => {
  document.body.innerHTML = html
  eng = createEngine(DEFAULTS, performance.now())
  rec = record(document.body, eng, DEFAULTS)
}
const events = (k?: Ev['k']) => eng.events().filter((e) => !k || e.k === k)
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T
const pointer = (el: Element, type = 'pointerdown', x = 10, y = 10, pointerType = 'mouse') =>
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      pointerType,
    } as PointerEventInit),
  )

afterEach(() => {
  rec?.stop()
  rec = undefined
  vi.useRealTimers()
})

describe('privacy', () => {
  it('records key categories only, never keys or values', () => {
    start('<input id="pin" data-unstuck-id="pin">')
    const input = $<HTMLInputElement>('#pin')
    for (const key of ['s', 'e', 'c', 'r', 'e', 't', 'Backspace', 'Enter', 'ArrowLeft', 'Shift']) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    }
    input.value = 'secret'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const keys = events('key')
    expect(keys.map((e) => e.c)).toEqual([
      'char',
      'char',
      'char',
      'char',
      'char',
      'char',
      'backspace',
      'enter',
      'nav',
    ])
    const dump = JSON.stringify(eng.events())
    expect(dump).not.toMatch(/secret|"s"|ArrowLeft|Shift/)
    for (const e of keys) expect(Object.keys(e).sort()).toEqual(['c', 'id', 'k', 't'])
  })

  it('ignores auto-repeat keydowns', () => {
    start('<input>')
    $('input').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Backspace', repeat: true, bubbles: true }),
    )
    expect(events('key')).toHaveLength(0)
  })

  it('records nothing inside data-unstuck-ignore', () => {
    start('<div data-unstuck-ignore><button id="b">x</button><input id="i"></div>')
    pointer($('#b'))
    $('#i').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(eng.events().filter((e) => e.k !== 'rs')).toHaveLength(0) // only the initial viewport
  })
})

describe('identity', () => {
  it('prefers data-unstuck-id', () => {
    document.body.innerHTML = '<button data-unstuck-id="pay">Pay ₹1,299</button>'
    expect(idOf($('button'))).toBe('pay')
  })

  it('is structural: same position gives the same id regardless of text', () => {
    document.body.innerHTML = '<main><p>a</p><button>Pay now</button></main>'
    const a = idOf($('button'))
    document.body.innerHTML = '<main><p>b</p><button>Something else entirely</button></main>'
    expect(idOf($('button'))).toBe(a)
    document.body.innerHTML = '<main><button>Pay now</button><p>a</p></main>'
    expect(idOf($('button'))).not.toBe(a)
    expect(a).toMatch(/^[0-9a-z]{1,7}$/)
  })
})

describe('presses', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))

  it('flags presses on disabled controls', () => {
    start('<button id="pay" data-unstuck-id="pay" data-unstuck-primary disabled>Pay</button>')
    pointer($('#pay'))
    expect(events('dn')[0]).toMatchObject({ id: 'pay', f: 7, pt: 'f', x: 10, y: 10 })
    expect(events('dis')[0]).toMatchObject({ id: 'pay' })
  })

  it('flags aria-disabled ancestors', () => {
    start(
      '<div role="button" aria-disabled="true" data-unstuck-id="go"><span id="s">Go</span></div>',
    )
    pointer($('#s'))
    expect(events('dis')[0]).toMatchObject({ id: 'go' })
  })

  it('reports a dead press when nothing responds within 1 s', () => {
    start('<section><button id="b" data-unstuck-id="saved">Use saved address</button></section>')
    pointer($('#b'))
    vi.advanceTimersByTime(999)
    expect(events('dead')).toHaveLength(0)
    vi.advanceTimersByTime(2)
    expect(events('dead')[0]).toMatchObject({ id: 'saved' })
  })

  it('a DOM change in the same section counts as a response', async () => {
    start('<section><button id="b">Add</button><p id="out"></p></section>')
    $('#b').addEventListener('pointerdown', () =>
      setTimeout(() => ($('#out').textContent = 'Added'), 300),
    )
    pointer($('#b'))
    vi.advanceTimersByTime(400)
    await Promise.resolve() // flush MutationObserver microtask
    vi.advanceTimersByTime(700)
    expect(events('dead')).toHaveLength(0)
  })

  it('step() / progress() count as a response', () => {
    document.body.innerHTML = '<section><button id="b">Next</button></section>'
    const u = createUnstuck()
    u.start()
    pointer($('#b'))
    u.step('address')
    vi.advanceTimersByTime(1100)
    u.stop()
    // the instance's engine is private: check via its reading that nothing went blocked
    expect(u.reading().reasons.find((r) => r.signal === 'dead_press')).toBeUndefined()
  })

  it('marks presses on non-interactive elements as empty presses', () => {
    start('<div><img id="img" alt=""></div>')
    pointer($('#img'))
    expect(events('empty')).toHaveLength(1)
  })

  it('records option selections with their group, not their labels', () => {
    start(
      '<fieldset data-unstuck-id="plan"><label><input type="radio" name="p" data-unstuck-id="std"> Standard</label>' +
        '<label id="l2"><input type="radio" name="p" data-unstuck-id="exp"> <span id="t">Express</span></label></fieldset>',
    )
    pointer($('#t'))
    expect(events('opt')[0]).toMatchObject({ id: 'exp', g: 'plan' })
    expect(events('dead')).toHaveLength(0)
  })

  it('marks presses inside an opened section', async () => {
    start('<details id="d"><summary>Returns</summary><a id="a" href="#x">Policy</a></details>')
    const d = $<HTMLDetailsElement>('#d')
    d.open = true
    d.dispatchEvent(new Event('toggle'))
    pointer($('#a'))
    const open = events('open')[0]
    expect(open).toBeDefined()
    expect(events('dn')[0]!.sec).toBe(open!.id)
  })
})

describe('validity and sections', () => {
  it('records aria-invalid rejections and clears', async () => {
    start('<input id="pin" data-unstuck-id="pin">')
    $('#pin').setAttribute('aria-invalid', 'true')
    await Promise.resolve()
    $('#pin').setAttribute('aria-invalid', 'false')
    await Promise.resolve()
    expect(events('inv').map((e) => e.v)).toEqual([1, 0])
  })

  it('records sections opened via aria-expanded', async () => {
    start(
      '<button id="t" aria-expanded="false" aria-controls="r">FAQ</button><div id="r" data-unstuck-id="faq"></div>',
    )
    $('#t').setAttribute('aria-expanded', 'true')
    await Promise.resolve()
    expect(events('open')[0]).toMatchObject({ id: 'faq' })
  })

  it('records visibility changes', () => {
    start('<p></p>')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(events('vis')).toHaveLength(1)
  })
})

describe('effects', () => {
  let e: ReturnType<typeof effects>
  beforeEach(() => {
    e = effects(document.body)
  })
  const fx = () => e
  const reading = (state: 'blocked' | null, target?: string) => ({
    state,
    score: state ? 0.8 : 0,
    reasons: state ? [{ signal: 'disabled_press', target }] : [],
    target,
    since: 0,
    source: 'rules' as const,
  })

  it('sets state attribute and score variable on <html>', () => {
    document.body.innerHTML = ''
    fx().apply(reading('blocked', 'pay'), 0)
    expect(document.documentElement.getAttribute('data-unstuck-state')).toBe('blocked')
    expect(document.documentElement.style.getPropertyValue('--unstuck')).toBe('0.80')
    fx().apply(reading(null), 100)
    expect(document.documentElement.hasAttribute('data-unstuck-state')).toBe(false)
  })

  it('shows hints for the state, scoped by data-unstuck-for, with optional linger', () => {
    document.body.innerHTML =
      '<p id="a" data-unstuck-show="blocked" hidden></p>' +
      '<p id="b" data-unstuck-show="blocked" data-unstuck-for="pay" hidden></p>' +
      '<p id="c" data-unstuck-show="blocked" data-unstuck-for="pin" hidden></p>' +
      '<p id="d" data-unstuck-show="searching blocked" data-unstuck-linger="1000" hidden></p>'
    fx().apply(reading('blocked', 'pay'), 0)
    expect(['a', 'b', 'c', 'd'].map((id) => $(`#${id}`).hidden)).toEqual([
      false,
      false,
      true,
      false,
    ])
    fx().apply(reading(null), 500)
    expect(['a', 'b', 'c', 'd'].map((id) => $(`#${id}`).hidden)).toEqual([true, true, true, false])
    fx().apply(reading(null), 1200)
    expect($('#d').hidden).toBe(true)
  })
})

describe('effects scan skipping', () => {
  it('hides hints rendered visible on the first apply, then skips the scan while calm', () => {
    document.body.innerHTML = '<p id="h" data-unstuck-show="blocked"></p>'
    const e = effects(document.body)
    const calm = { state: null, score: 0, reasons: [], since: 0, source: 'rules' as const }
    e.apply(calm, 0)
    expect($('#h').hidden).toBe(true)
    const spy = vi.spyOn(document.body, 'querySelectorAll')
    e.apply(calm, 250)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('debug overlay', () => {
  it('copies the reading log as JSON', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    document.body.innerHTML = '<button id="pay" data-unstuck-id="pay" disabled>Pay</button>'
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t: string) => void (copied = t) },
    })
    const u = createUnstuck({ debug: true })
    u.start()
    pointer($('#pay'))
    pointer($('#pay'))
    vi.advanceTimersByTime(250)
    const btn = [...document.querySelectorAll('[data-unstuck-ignore] button')].find(
      (b) => b.textContent === 'Copy log',
    ) as HTMLButtonElement
    btn.click()
    await vi.waitFor(() => expect(btn.textContent).toBe('Copied'))
    const log = JSON.parse(copied)
    expect(log.kind).toBe('unstuck-debug-log')
    expect(log.changes.at(-1)).toMatchObject({ state: 'blocked' })
    expect(log.current.reasons[0].signal).toBe('disabled_press')
    u.stop()
  })
})

describe('createUnstuck', () => {
  it('starts, ticks, emits changes and cleans up on stop', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    document.body.innerHTML =
      '<button id="pay" data-unstuck-id="pay" disabled>Pay</button><p data-unstuck-show="blocked" hidden id="h"></p>'
    const changes: (string | null)[] = []
    const u = createUnstuck({ onChange: (r) => changes.push(r.state), debug: true })
    u.start()
    expect(document.querySelector('[data-unstuck-ignore]')).not.toBeNull() // overlay
    pointer($('#pay'))
    pointer($('#pay'))
    vi.advanceTimersByTime(250)
    expect(u.reading().state).toBe('blocked')
    expect(changes).toEqual(['blocked'])
    expect($('#h').hidden).toBe(false)
    u.stop()
    expect(document.documentElement.hasAttribute('data-unstuck-state')).toBe(false)
    expect($('#h').hidden).toBe(true)
    expect(document.querySelector('[data-unstuck-ignore]')).toBeNull()
  })
})
