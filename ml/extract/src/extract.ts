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

export type OutRow = {
  participant_id: string
  task_id: string
  variant: string
  pointer_type: string
  window_start: number
  window_end: number
  label: string | null
  flag: string
  features: Float64Array
}

export function windowsFor(s: Session): OutRow[] {
  const out: OutRow[] = []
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
        features: extractFeatures(history, a, b),
      })
    }
  }
  return out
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
