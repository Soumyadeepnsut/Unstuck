/** Public types for Unstuck. Behaviour is implemented from Phase 1 onwards. */

export type State = 'blocked' | 'searching' | 'hesitating' | 'agitated' | 'idle'

export const STATES: readonly State[] = ['blocked', 'searching', 'hesitating', 'agitated', 'idle']

/** Names of the signals that can appear as a reason. */
export type SignalName =
  | 'disabled_press'
  | 'dead_press'
  | 'empty_press'
  | 'field_rejected'
  | 'scroll_reversals'
  | 'revisits'
  | 'sections_unused'
  | 'zoom'
  | 'dwell_near_primary'
  | 'no_progress'
  | 'option_toggling'
  | 'rage_presses'
  | 'pointer_shake'
  | 'backspace_burst'
  | 'tab_hidden'
  | 'pointer_left'
  | 'no_input'

export type Reason = {
  signal: SignalName | (string & {})
  count?: number
  windowMs?: number
  /** data-unstuck-id or structural hash; never inner text */
  target?: string
}

export type Reading = {
  state: State | null
  /** 0..1, smoothed */
  score: number
  /** strongest first, max 3 */
  reasons: Reason[]
  target?: string
  /** ms in current state */
  since: number
  source: 'rules' | 'model' | 'both'
}

/** All starting thresholds are configurable; defaults are documented in docs/DESIGN.md. */
export type Thresholds = Record<string, number>

export type Mode = 'live' | 'lab' | 'aggregate'

export type Options = {
  root?: Element
  mode?: Mode
  model?: unknown
  endpoint?: string
  site?: string
  tickMs?: number
  thresholds?: Partial<Thresholds>
  onChange?: (r: Reading) => void
  debug?: boolean
}

export type MarkData = Record<string, string | number | boolean>

export type Unstuck = {
  start(): void
  stop(): void
  step(name: string): void
  progress(label?: string): void
  mark(name: string, data?: MarkData): void
  reading(): Reading
  on(event: 'change', fn: (r: Reading) => void): () => void
}
