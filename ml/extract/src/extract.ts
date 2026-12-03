/**
 * Admin export JSONL -> windowed, labelled feature rows.
 *
 *   npm run extract -w @unstuck/extract -- data/export.jsonl data/features.csv
 *
 * Windows are 5 s long, every 500 ms. Each window gets the same 30 s of history the live ring
 * buffer would have. Rows go to data/ (gitignored); dropped windows with a review flag go to
 * <out>.flagged.csv.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { FEATURES, HISTORY_MS, extractFeatures } from '../../../packages/core/src/features'
import type { Ev } from '../../../packages/core/src/events'
import { DEFAULTS } from '../../../packages/core/src/config'
import { createEngine, type Ctx, type Rect } from '../../../packages/core/src/engine'
import { readExport, sessions, type Session } from './export'
import { labelWindow } from './label'

export const WINDOW_MS = 5000
export const STEP_MS = 500

/** Events in [from, to] by binary search on a time-ordered stream. */
function slice(ev: Ev[], from: number, to: number) {
  let lo = 0
  let hi = ev.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (ev[m]!.t < from) lo = m + 1
    else hi = m
  }
  let end = lo
  while (end < ev.length && ev[end]!.t <= to) end++
  return ev.slice(lo, end)
}

/**
 * Rules-only baseline: replay the stream through the real engine, ticking every 250 ms as the live
 * detector does, with layout from the recorded `pr` / `rs` events. Returns the state at each time.
 */
export function replayRules(ev: Ev[], at: number[]): (string | null)[] {
  if (!ev.length) return at.map(() => null)
  const eng = createEngine(DEFAULTS, ev[0]!.t)
  let prim: Rect[] = []
  let primAt = -Infinity
  let vh = 800
  let vw = 400
  const ctx = (): Ctx => ({
    prim,
    inView: prim.some((r) => r.b > 0 && r.t < vh && r.r > 0 && r.l < vw),
  })
  const targets = at.map((t, i) => [t, i] as const).sort((a, b) => a[0] - b[0])
  let i = 0
  let ti = 0
  const end = Math.max(ev.at(-1)!.t, targets.at(-1)?.[0] ?? 0)
  const results: (string | null)[] = new Array(at.length).fill(null)
  for (let now = ev[0]!.t; now <= end + 250; now += 250) {
    while (i < ev.length && ev[i]!.t <= now) {
      const e = ev[i++]!
      if (e.k === 'pr') {
        if (e.t !== primAt) prim = []
        primAt = e.t
        if (e.id) prim.push({ id: e.id, l: e.x!, t: e.y!, r: e.x! + e.w!, b: e.y! + e.h! })
      } else if (e.k === 'rs') {
        vw = e.w!
        vh = e.h!
      }
      if (e.k !== 'mark') eng.push(e)
    }
    const state = eng.tick(now, ctx()).reading.state
    while (ti < targets.length && targets[ti]![0] <= now) results[targets[ti++]![1]] = state
  }
  return results
}

export type OutRow = {
  participant_id: string
  task_id: string
  variant: string
  pointer_type: string
  window_start: number
  window_end: number
  label: string | null
  flag: string
  /** friction_on time of the window's task (friction tasks only), for latency metrics */
  obstacle_on: number | null
  rules_state: string | null
  features: Float64Array
}

export function windowsFor(s: Session): OutRow[] {
  const out: Omit<OutRow, 'rules_state'>[] = []
  const ev = s.events.filter((e) => e.k !== 'mark') // labels are not model input
  for (const task of s.tasks) {
    for (let a = task.start; a + WINDOW_MS <= task.end; a += STEP_MS) {
      const b = a + WINDOW_MS
      const l = labelWindow(s.tasks, s.events, a, b)
      const history = slice(ev, b - HISTORY_MS, b)
      out.push({
        participant_id: s.participant.id,
        task_id: task.id,
        variant: task.variant,
        pointer_type: s.participant.pointer_type,
        window_start: Math.round(a),
        window_end: Math.round(b),
        label: l.label,
        flag: l.flag ?? '',
        obstacle_on: task.variant === 'friction' && task.on != null ? Math.round(task.on) : null,
        features: extractFeatures(history, a, b),
      })
    }
  }
  const rules = replayRules(
    s.events,
    out.map((r) => r.window_end),
  )
  return out.map((r, i) => ({ ...r, rules_state: rules[i] ?? null }))
}

export function toCsv(rows: OutRow[]) {
  const head = [
    'participant_id',
    'task_id',
    'variant',
    'pointer_type',
    'window_start',
    'window_end',
    'label',
    'flag',
    'obstacle_on',
    'rules_state',
    ...FEATURES,
  ]
  const lines = rows.map((r) =>
    [
      r.participant_id,
      r.task_id,
      r.variant,
      r.pointer_type,
      r.window_start,
      r.window_end,
      r.label ?? '',
      r.flag,
      r.obstacle_on ?? '',
      r.rules_state ?? 'none',
      ...Array.from(r.features, (x) => +x.toPrecision(10)),
    ].join(','),
  )
  return [head.join(','), ...lines].join('\n') + '\n'
}

function main() {
  const [inPath = 'data/export.jsonl', outPath = 'data/features.csv'] = process.argv.slice(2)
  const all = sessions(readExport(resolve(inPath))).flatMap(windowsFor)
  const kept = all.filter((r) => r.label)
  const flagged = all.filter((r) => !r.label && r.flag === 'stuck_in_clean')
  mkdirSync(dirname(resolve(outPath)), { recursive: true })
  writeFileSync(outPath, toCsv(kept))
  writeFileSync(outPath.replace(/\.csv$/, '') + '.flagged.csv', toCsv(flagged))
  const counts: Record<string, number> = {}
  for (const r of all)
    counts[r.label ?? `dropped:${r.flag}`] = (counts[r.label ?? `dropped:${r.flag}`] ?? 0) + 1
  console.log(`windows: ${all.length}, kept: ${kept.length}, flagged for review: ${flagged.length}`)
  console.log(counts)
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()!)
)
  main()
