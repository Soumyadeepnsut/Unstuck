/** Reading the admin export (JSONL) and reconstructing per-participant sessions. */
import { readFileSync } from 'node:fs'
import type { Ev } from '../../../packages/core/src/events'

export type Participant = {
  type: 'participant'
  id: string
  device_class: string
  pointer_type: string
  assignment: { versions?: Record<string, string> }
}
export type Batch = {
  type: 'batch'
  participant_id: string
  task_id: string
  seq: number
  payload: Ev[]
}
export type Label = {
  type: 'label'
  participant_id: string
  task_id: string
  kind: string
  t_ms: number
}
export type Result = {
  type: 'result'
  participant_id: string
  task_id: string
  variant: string
  completed: boolean
  duration_ms: number
  seq_score: number | null
}
type Row = Participant | Batch | Label | Result

export type Task = {
  id: string
  variant: 'friction' | 'clean'
  start: number
  end: number
  on?: number
  off?: number
  stuck: number[]
}

export type Session = {
  participant: Participant
  events: Ev[]
  labels: Label[]
  batches: Batch[]
  results: Result[]
  tasks: Task[]
}

export function readExport(path: string): Row[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row)
}

export function sessions(rows: Row[]): Session[] {
  const by = new Map<string, Session>()
  for (const r of rows)
    if (r.type === 'participant')
      by.set(r.id, { participant: r, events: [], labels: [], batches: [], results: [], tasks: [] })
  for (const r of rows) {
    if (r.type === 'participant') continue
    const s = by.get(r.participant_id)
    if (!s) continue
    if (r.type === 'batch') s.batches.push(r)
    else if (r.type === 'label') s.labels.push(r)
    else s.results.push(r)
  }
  for (const s of by.values()) {
    // one page session: all tasks share the performance.now() clock
    s.events = s.batches.flatMap((b) => b.payload).sort((a, b) => a.t - b.t)
    s.labels.sort((a, b) => a.t_ms - b.t_ms)
    const versions = s.participant.assignment.versions ?? {}
    for (const start of s.labels.filter((l) => l.kind === 'task_start')) {
      const id = start.task_id
      const ls = s.labels.filter((l) => l.task_id === id)
      const end = ls.find((l) => l.kind === 'task_end' || l.kind === 'task_skipped')
      const variant = (s.results.find((r) => r.task_id === id)?.variant ??
        versions[id] ??
        'clean') as 'friction' | 'clean'
      s.tasks.push({
        id,
        variant,
        start: start.t_ms,
        end: end?.t_ms ?? s.events.at(-1)?.t ?? start.t_ms,
        on: ls.find((l) => l.kind === 'friction_on' || l.kind === 'clean_on')?.t_ms,
        off: ls.find((l) => l.kind === 'friction_off' || l.kind === 'clean_off')?.t_ms,
        stuck: ls.filter((l) => l.kind === 'stuck').map((l) => l.t_ms),
      })
    }
  }
  return [...by.values()]
}
