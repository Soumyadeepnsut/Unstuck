/**
 * unstuck/model — evaluator for models exported by ml/train/export.py, plus live feature
 * extraction. Importing this entry registers it with createUnstuck, so `{ model: json }` works.
 * Kept out of the core bundle (unstuck.min.js); the model build is unstuck.model.min.js.
 *
 * Schemas:
 *   unstuck-gbdt-1:   { schema, version, features, classes, base: number[],
 *                       trees: [{ class, f: int[], t: number[], l: int[], r: int[], v: number[] }] }
 *                     node i: leaf when f[i] < 0 (value v[i]); else go to l[i] if x[f[i]] <= t[i], else r[i]
 *   unstuck-logreg-1: { schema, version, features, classes, mean, scale, weights: number[][], bias }
 * Class probabilities are the softmax of the per-class raw scores.
 */
import { FEATURES, HISTORY_MS, extractFeatures } from './features'
import type { Ev } from './events'
import { setModelLoader, type LiveModel } from './plugin'

type Tree = { class: number; f: number[]; t: number[]; l: number[]; r: number[]; v: number[] }
type Gbdt = {
  schema: 'unstuck-gbdt-1'
  features: string[]
  classes: string[]
  base: number[]
  trees: Tree[]
}
type LogReg = {
  schema: 'unstuck-logreg-1'
  features: string[]
  classes: string[]
  mean: number[]
  scale: number[]
  weights: number[][]
  bias: number[]
}
export type ModelJson = Gbdt | LogReg

const softmax = (z: number[]) => {
  const m = Math.max(...z)
  const e = z.map((x) => Math.exp(x - m))
  const s = e.reduce((a, b) => a + b, 0)
  return e.map((x) => x / s)
}

/** Validate a parsed model JSON; throws with a reason. Features must match the core list exactly. */
export function validate(m: unknown): ModelJson {
  const j = m as ModelJson
  const fail = (why: string) => {
    throw new Error(`invalid Unstuck model: ${why}`)
  }
  if (!j || typeof j !== 'object') fail('not an object')
  if (j.schema !== 'unstuck-gbdt-1' && j.schema !== 'unstuck-logreg-1') fail('unknown schema')
  if (!Array.isArray(j.features) || j.features.join() !== FEATURES.join())
    fail('feature list differs from this version of Unstuck')
  if (!Array.isArray(j.classes) || !j.classes.length) fail('no classes')
  const K = j.classes.length
  if (j.schema === 'unstuck-gbdt-1') {
    if (j.base?.length !== K || !Array.isArray(j.trees)) fail('bad gbdt')
    for (const t of j.trees) {
      const n = t.f?.length
      if (!(t.class >= 0 && t.class < K) || !n || [t.t, t.l, t.r, t.v].some((a) => a?.length !== n))
        fail('bad tree')
    }
  } else if (
    j.weights?.length !== K ||
    j.bias?.length !== K ||
    j.mean?.length !== FEATURES.length ||
    j.scale?.length !== FEATURES.length
  )
    fail('bad logreg')
  return j
}

/** Class probabilities for one feature vector. */
export function predict(m: ModelJson, x: ArrayLike<number>): number[] {
  if (m.schema === 'unstuck-logreg-1')
    return softmax(
      m.weights.map((w, k) =>
        w.reduce((s, wi, i) => s + wi * ((x[i]! - m.mean[i]!) / m.scale[i]!), m.bias[k]!),
      ),
    )
  const z = m.base.slice()
  for (const t of m.trees) {
    let i = 0
    while (t.f[i]! >= 0) i = x[t.f[i]!]! <= t.t[i]! ? t.l[i]! : t.r[i]!
    z[t.class] = z[t.class]! + t.v[i]!
  }
  return softmax(z)
}

/** Live model: features over the last 5 s (with the ring's 30 s of history) -> class probabilities. */
export function loadModel(json: unknown): LiveModel {
  const m = validate(json)
  return {
    classes: m.classes,
    score(events: Ev[], now: number) {
      const hist = events.filter((e) => e.t >= now - HISTORY_MS && e.k !== 'mark')
      return predict(m, extractFeatures(hist, now - 5000, now))
    },
  }
}

setModelLoader(loadModel)
