/** Public types for Unstuck. */
import type { Thresholds } from './config'
import type { Ev } from './events'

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
  | 'model'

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

export type Mode = 'live' | 'lab' | 'aggregate'

export type Options = {
  root?: Element
  mode?: Mode
  /** parsed model JSON (unstuck-gbdt-1 / unstuck-logreg-1); needs the unstuck/model entry */
  model?: unknown
  /** how model probabilities combine with rule scores per state (default 'max') */
  blend?: 'max' | 'rules' | 'model'
  endpoint?: string
  site?: string
  tickMs?: number
  thresholds?: Partial<Thresholds>
  onChange?: (r: Reading) => void
  debug?: boolean
  /** record performance.measure('unstuck:tick') for each tick (budget checks); implied by debug */
  timing?: boolean
  /** receives every compact event (used by unstuck/lab to stream study data) */
  tap?: (e: Ev) => void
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
