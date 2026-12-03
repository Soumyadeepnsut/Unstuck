import type { Scores } from './engine'
import type { Ev } from './events'
import type { Reading } from './types'

/** A loaded model as core sees it: class names and a scorer over the ring buffer. */
export type LiveModel = { classes: string[]; score(events: Ev[], now: number): number[] }

// Registry on globalThis: separate entries (e.g. CJS builds without shared chunks) must still see
// each other's registrations.
type Registry = {
  model?: (json: unknown) => LiveModel
  overlay?: (tickMs: number, start: number) => Overlay
}
const reg: Registry = ((globalThis as { __unstuck?: Registry }).__unstuck ??= {})

/** Called by unstuck/model on import. */
export const setModelLoader = (f: (json: unknown) => LiveModel) => {
  reg.model = f
}

/** Core: turn `options.model` into a live model, or warn once and run rules only. */
export function useModel(json: unknown): LiveModel | undefined {
  if (json == null) return
  try {
    if (!reg.model) throw new Error('model support is not in this build; import "unstuck/model"')
    return reg.model(json)
  } catch (e) {
    console.warn(`[unstuck] ${(e as Error).message}. Running rules only.`)
  }
}

/** Debug overlay as core sees it (registered by unstuck/debug). */
export type Overlay = {
  update(r: Reading, sc: Scores, now: number, changed: boolean): void
  remove(): void
}
/** Called by unstuck/debug on import. */
export const setOverlay = (f: (tickMs: number, start: number) => Overlay) => {
  reg.overlay = f
}

export function useOverlay(tickMs: number, start: number): Overlay | undefined {
  if (reg.overlay) return reg.overlay(tickMs, start)
  console.warn('[unstuck] the debug overlay is not in this build; import "unstuck/debug"')
}
