/**
 * Data-quality report for a study export.
 *
 *   npm run check -w @unstuck/extract -- data/export.jsonl
 *
 * Per participant: duration, events by kind, labels by kind, missing batch sequence numbers,
 * gaps in the event stream while the page was visible, tasks without an on/off pair, and whether
 * each friction label has a matching mark in the event stream.
 */
import { resolve } from 'node:path'
import { readExport, sessions, type Session } from './export'

export type Report = {
  participant: string
  device: string
  pointer: string
  durationS: number
  events: Record<string, number>
  labels: Record<string, number>
  missingSeq: string[]
  gaps: { atS: number; lengthS: number }[]
  tasksWithoutOnOff: string[]
  unmatchedMarks: string[]
  results: number
}

const count = (xs: string[]) =>
  xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})

export function report(s: Session, gapMs = 10_000): Report {
  const ev = s.events
  const t0 = ev[0]?.t ?? 0
  const missingSeq: string[] = []
  const byTask = new Map<string, number[]>()
  for (const b of s.batches) byTask.set(b.task_id, [...(byTask.get(b.task_id) ?? []), b.seq])
  const allSeq = s.batches.map((b) => b.seq).sort((a, b) => a - b)
  for (let i = 1; i < allSeq.length; i++)
    for (let q = allSeq[i - 1]! + 1; q < allSeq[i]!; q++) missingSeq.push(String(q))
  const gaps: Report['gaps'] = []
  let hidden = false
  for (let i = 1; i < ev.length; i++) {
    if (ev[i - 1]!.k === 'vis') hidden = !ev[i - 1]!.v
    const g = ev[i]!.t - ev[i - 1]!.t
    if (!hidden && g >= gapMs)
      gaps.push({ atS: +((ev[i - 1]!.t - t0) / 1000).toFixed(1), lengthS: +(g / 1000).toFixed(1) })
  }
  const marks = ev.filter((e) => e.k === 'mark')
  const unmatchedMarks = s.labels
    .filter((l) => /_(on|off)$/.test(l.kind))
    .filter((l) => !marks.some((m) => m.n === l.kind && Math.abs(m.t - l.t_ms) < 50))
    .map((l) => `${l.task_id}:${l.kind}`)
  return {
    participant: s.participant.id,
    device: s.participant.device_class,
    pointer: s.participant.pointer_type,
    durationS: ev.length ? +((ev.at(-1)!.t - t0) / 1000).toFixed(1) : 0,
    events: count(ev.map((e) => e.k)),
    labels: count(s.labels.map((l) => l.kind)),
    missingSeq,
    gaps,
    tasksWithoutOnOff: s.tasks.filter((t) => t.on == null || t.off == null).map((t) => t.id),
    unmatchedMarks,
    results: s.results.length,
  }
}

function main() {
  const [inPath = 'data/export.jsonl'] = process.argv.slice(2)
  const reports = sessions(readExport(resolve(inPath))).map((s) => report(s))
  for (const r of reports) {
    console.log(`\n== ${r.participant}  (${r.device}, ${r.pointer})`)
    console.log(`duration ${r.durationS} s · ${r.results}/6 results`)
    console.log('events  ', JSON.stringify(r.events))
    console.log('labels  ', JSON.stringify(r.labels))
    if (r.missingSeq.length) console.log('MISSING batch seq:', r.missingSeq.join(', '))
    if (r.gaps.length) console.log('gaps (visible, >= 10 s):', JSON.stringify(r.gaps))
    if (r.tasksWithoutOnOff.length)
      console.log('tasks without on/off:', r.tasksWithoutOnOff.join(', '))
    if (r.unmatchedMarks.length)
      console.log('labels without a matching mark:', r.unmatchedMarks.join(', '))
  }
  console.log(`\n${reports.length} participant(s)`)
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()!)
)
  main()
