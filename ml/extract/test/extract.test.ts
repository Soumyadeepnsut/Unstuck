import { describe, expect, it } from 'vitest'
import type { Ev } from '../../../packages/core/src/events'
import { FEATURES } from '../../../packages/core/src/features'
import { report } from '../src/check'
import { sessions } from '../src/export'
import { replayRules, toCsv, windowsFor } from '../src/extract'
import { labelWindow } from '../src/label'

const PID = 'p-1'
type Task = Parameters<typeof labelWindow>[0][number]

/** Input every 200 ms between from and to, so nothing is idle. */
const busy = (from: number, to: number): Ev[] => {
  const out: Ev[] = []
  for (let t = from; t <= to; t += 200) out.push({ t, k: 'mv', x: 100 + (t % 50), y: 200, pt: 'f' })
  return out
}

describe('labelWindow (brief §6)', () => {
  const friction: Task = {
    id: 'T1',
    variant: 'friction',
    start: 0,
    end: 60000,
    on: 10000,
    off: 30000,
    stuck: [],
  }
  const clean: Task = {
    id: 'T3',
    variant: 'clean',
    start: 60000,
    end: 120000,
    on: 60000,
    off: 60000,
    stuck: [],
  }
  const ev = busy(0, 120000)

  it('labels windows fully inside [on, off] of a friction task with its expected state', () => {
    expect(labelWindow([friction], ev, 12000, 17000)).toEqual({ label: 'blocked' })
  })
  it('drops windows straddling on or off', () => {
    expect(labelWindow([friction], ev, 8000, 13000).flag).toBe('straddles')
    expect(labelWindow([friction], ev, 28000, 33000).flag).toBe('straddles')
  })
  it('drops friction-task windows outside the obstacle', () => {
    expect(labelWindow([friction], ev, 40000, 45000).flag).toBe('outside_obstacle')
  })
  it('labels clean-task windows none unless a stuck press is within ±5 s', () => {
    expect(labelWindow([clean], ev, 70000, 75000)).toEqual({ label: 'none' })
    const c2 = { ...clean, stuck: [78000] }
    expect(labelWindow([c2], ev, 70000, 75000).flag).toBe('stuck_in_clean')
    expect(labelWindow([c2], ev, 76000, 81000).flag).toBe('stuck_in_clean')
  })
  it('a stuck press inside a friction window gives the expected state', () => {
    const f2 = { ...friction, stuck: [42000] }
    expect(labelWindow([f2], ev, 40000, 45000)).toEqual({ label: 'blocked' })
  })
  it('hidden page or 15 s without input is idle', () => {
    const hidden: Ev[] = [
      ...busy(0, 12000),
      { t: 12500, k: 'vis', v: 0 },
      { t: 20000, k: 'vis', v: 1 },
    ]
    expect(labelWindow([friction], hidden, 12000, 17000)).toEqual({ label: 'idle' })
    const quiet = busy(0, 10000)
    expect(labelWindow([friction], quiet, 21000, 26000)).toEqual({ label: 'idle' })
  })
  it('T5 is blocked before 3 presses on Saved and agitated after', () => {
    const t5: Task = {
      id: 'T5',
      variant: 'friction',
      start: 0,
      end: 60000,
      on: 1000,
      off: 50000,
      stuck: [],
    }
    const press = (t: number): Ev => ({ t, k: 'dn', id: 'saved', x: 1, y: 1, pt: 'f' })
    const e5 = [...busy(0, 60000), press(1000), press(3000), press(9000)].sort((a, b) => a.t - b.t)
    expect(labelWindow([t5], e5, 2000, 7000)).toEqual({ label: 'blocked' })
    expect(labelWindow([t5], e5, 6000, 11000)).toEqual({ label: 'agitated' })
  })
  it('windows outside every task are dropped', () => {
    expect(labelWindow([friction], ev, 61000, 66000).flag).toBe('between_tasks')
  })
})

describe('extract + check on a synthetic export', () => {
  const rows = [
    {
      type: 'participant',
      id: PID,
      device_class: 'desktop',
      pointer_type: 'fine',
      assignment: { versions: { T1: 'friction' } },
    },
    { type: 'batch', participant_id: PID, task_id: 'T1', seq: 0, payload: busy(0, 20000) },
    { type: 'batch', participant_id: PID, task_id: 'T1', seq: 2, payload: busy(20200, 30000) },
    ...[
      ['task_start', 0],
      ['friction_on', 5000],
      ['friction_off', 20000],
      ['task_end', 30000],
    ].map(([kind, t]) => ({ type: 'label', participant_id: PID, task_id: 'T1', kind, t_ms: t })),
    {
      type: 'result',
      participant_id: PID,
      task_id: 'T1',
      variant: 'friction',
      completed: true,
      duration_ms: 30000,
      seq_score: 3,
    },
  ] as Parameters<typeof sessions>[0]

  it('produces 5 s windows every 500 ms with labels and all features', () => {
    const [s] = sessions(rows)
    const out = windowsFor(s!)
    expect(out).toHaveLength((30000 - 5000) / 500 + 1)
    const blocked = out.filter((r) => r.label === 'blocked')
    expect(blocked).toHaveLength((20000 - 5000 - 5000) / 500 + 1)
    expect(blocked.every((r) => r.window_start >= 5000 && r.window_end <= 20000)).toBe(true)
    const csv = toCsv(out.filter((r) => r.label))
    expect(csv.split('\n')[0]!.split(',')).toHaveLength(10 + FEATURES.length)
  })

  it('reports missing batch sequence numbers and unmatched marks', () => {
    const r = report(sessions(rows)[0]!)
    expect(r.missingSeq).toEqual(['1'])
    expect(r.unmatchedMarks).toEqual(['T1:friction_on', 'T1:friction_off'])
    expect(r.results).toBe(1)
  })
})

describe('rules-only replay', () => {
  it('reproduces the live detector state at window ends', () => {
    const ev: Ev[] = [
      ...busy(0, 6000),
      { t: 2000, k: 'dis', id: 'pay' } as Ev,
      { t: 2300, k: 'dis', id: 'pay' } as Ev,
    ].sort((a, b) => a.t - b.t)
    const [before, during, after] = replayRules(ev, [1500, 2600, 6000])
    expect(before).toBeNull()
    expect(during).toBe('blocked')
    expect(after).toBeNull()
  })
})
