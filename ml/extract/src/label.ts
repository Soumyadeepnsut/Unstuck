/**
 * Window labelling rules (project brief §6, docs/STUDY_PROTOCOL.md). Pure: unit-tested.
 */
import type { Ev } from '../../../packages/core/src/events'
import type { Task } from './export'

export type WindowLabel =
  | {
      label: 'blocked' | 'searching' | 'hesitating' | 'agitated' | 'idle' | 'none'
      flag?: undefined
    }
  | { label: null; flag?: 'stuck_in_clean' | 'straddles' | 'outside_obstacle' | 'between_tasks' }

const EXPECTED: Record<string, 'blocked' | 'searching' | 'hesitating' | 'agitated'> = {
  T1: 'blocked',
  T2: 'blocked',
  T3: 'searching',
  T4: 'hesitating',
  T5: 'blocked', // becomes agitated after 3+ presses, see below
  T6: 'searching',
}

const INPUT = new Set(['mv', 'dn', 'key', 'sc', 'zm'])

/** Expected state of a friction task at time `t` (T5 depends on how often Saved was pressed). */
export function expected(task: Task, events: Ev[], t: number) {
  if (task.id !== 'T5') return EXPECTED[task.id] ?? null
  const presses = events.filter(
    (e) => e.k === 'dn' && e.id === 'saved' && e.t >= (task.on ?? task.start) && e.t <= t,
  ).length
  return presses >= 3 ? 'agitated' : 'blocked'
}

/**
 * Label the window [a, b]. `events` is the participant's whole stream (time-ordered).
 * Order of rules: outside a task → drop; idle → idle; stuck press inside → expected (friction) or
 * drop+flag (clean); straddling on/off → drop; inside [on, off] of friction → expected;
 * clean task with no stuck press within ±5 s → none; anything else → drop.
 */
export function labelWindow(tasks: Task[], events: Ev[], a: number, b: number): WindowLabel {
  const task = tasks.find((t) => a >= t.start && b <= t.end)
  if (!task) return { label: null, flag: 'between_tasks' }

  // idle: page hidden at any point in the window, or no input for >= 15 s at its end
  let hidden = false
  let lastInput = -Infinity
  for (const e of events) {
    if (e.t > b) break
    if (e.k === 'vis') hidden = !e.v
    if (e.k === 'vis' && !e.v && e.t >= a) return { label: 'idle' }
    if (INPUT.has(e.k)) lastInput = e.t
  }
  if (hidden || b - lastInput >= 15000) return { label: 'idle' }

  const friction = task.variant === 'friction'
  if (task.stuck.some((t) => t >= a && t <= b)) {
    if (friction) return { label: expected(task, events, b)! }
    return { label: null, flag: 'stuck_in_clean' }
  }
  if (friction) {
    const on = task.on ?? Infinity
    const off = task.off ?? task.end
    const straddles = (x: number) => a < x && x < b
    if (straddles(on) || straddles(off)) return { label: null, flag: 'straddles' }
    if (a >= on && b <= off) return { label: expected(task, events, b)! }
    return { label: null, flag: 'outside_obstacle' }
  }
  if (task.stuck.some((t) => t >= a - 5000 && t <= b + 5000))
    return { label: null, flag: 'stuck_in_clean' }
  return { label: 'none' }
}
