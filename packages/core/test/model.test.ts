// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FEATURES } from '../src/features'
import { loadModel, predict, validate } from '../src/model'
import { createUnstuck } from '../src/unstuck'

const N = FEATURES.length
const CLASSES = ['none', 'blocked', 'searching', 'hesitating', 'agitated', 'idle']

/** two stumps on disabled_presses: >= 1 pushes 'blocked' up */
const gbdt = () => ({
  schema: 'unstuck-gbdt-1',
  version: 'test',
  features: [...FEATURES],
  classes: CLASSES,
  base: [1, 0, 0, 0, 0, 0],
  trees: [
    {
      class: 1,
      f: [FEATURES.indexOf('disabled_presses'), -1, -1],
      t: [0.5, 0, 0],
      l: [1, 0, 0],
      r: [2, 0, 0],
      v: [0, -2, 4],
    },
    { class: 0, f: [-1], t: [0], l: [0], r: [0], v: [0.25] },
  ],
})

afterEach(() => vi.restoreAllMocks())

describe('model evaluator', () => {
  it('evaluates gbdt trees with softmax', () => {
    const m = validate(gbdt())
    const x = new Float64Array(N)
    const p0 = predict(m, x)
    expect(p0.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    x[FEATURES.indexOf('disabled_presses')] = 2
    const p1 = predict(m, x)
    expect(p1[1]).toBeGreaterThan(0.85)
    // hand-computed: z = [1.25, 4, 0, 0, 0, 0]
    const z = [1.25, 4, 0, 0, 0, 0].map(Math.exp)
    const s = z.reduce((a, b) => a + b, 0)
    p1.forEach((p, i) => expect(p).toBeCloseTo(z[i]! / s, 12))
  })

  it('evaluates logistic regression with standardisation', () => {
    const m = validate({
      schema: 'unstuck-logreg-1',
      version: 't',
      features: [...FEATURES],
      classes: ['none', 'blocked'],
      mean: Array(N).fill(1),
      scale: Array(N).fill(2),
      weights: [Array(N).fill(0), Array(N).fill(0.5)],
      bias: [0, -1],
    })
    const p = predict(m, new Float64Array(N).fill(3)) // each z_i = (3-1)/2 = 1 -> blocked = 0.5*N - 1
    const zb = 0.5 * N - 1
    expect(p[1]).toBeCloseTo(Math.exp(zb) / (1 + Math.exp(zb)), 12)
  })

  it('refuses a model whose features differ from the core list', () => {
    expect(() => validate({ ...gbdt(), features: ['speed_mean'] })).toThrow(/feature list/)
    expect(() => validate({ ...gbdt(), schema: 'other' })).toThrow(/schema/)
    expect(() =>
      validate({ ...gbdt(), trees: [{ class: 9, f: [-1], t: [0], l: [0], r: [0], v: [0] }] }),
    ).toThrow(/tree/)
  })

  it('createUnstuck warns once and runs rules only on an invalid model', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    document.body.innerHTML = '<p></p>'
    const u = createUnstuck({ model: { schema: 'nope' } })
    u.start()
    u.stop()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(u.reading().source).toBe('rules')
  })

  it('a loaded model drives the reading when rules are quiet', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    document.body.innerHTML = '<button id="pay" data-unstuck-id="pay" disabled>Pay</button>'
    const m = gbdt()
    m.trees[0]!.v = [0, -2, 9]
    const u = createUnstuck({ model: m })
    u.start()
    // one disabled press: below the 2-press rule, enough for this toy model
    $press()
    vi.advanceTimersByTime(250)
    expect(u.reading().state).toBe('blocked')
    expect(u.reading().source).toBe('model')
    u.stop()
    vi.useRealTimers()
  })

  it('loadModel exposes classes and scores the ring buffer', () => {
    const lm = loadModel(gbdt())
    expect(lm.classes).toEqual(CLASSES)
    const p = lm.score([{ t: 1000, k: 'dis', id: 'pay' }], 2000)
    expect(p[1]).toBeGreaterThan(0.85)
  })
})

function $press() {
  document.querySelector('#pay')!.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      clientX: 5,
      clientY: 5,
      pointerType: 'mouse',
    }),
  )
}
