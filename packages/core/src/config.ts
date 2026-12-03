/**
 * Starting thresholds. Every value is configurable via `createUnstuck({ thresholds })`.
 * Values marked "brief" come from the project brief; the others are initial design choices
 * documented in docs/DESIGN.md and expected to be tuned with study data.
 */
export const DEFAULTS = {
  // blocked
  disabledPresses: 2, // brief
  disabledWindowMs: 4000, // brief
  deadPresses: 2, // brief
  deadWindowMs: 4000, // brief
  deadWatchMs: 1000, // brief
  fieldRejections: 2, // brief
  fieldWindowMs: 60000, // brief
  // searching
  scrollReversals: 4, // brief
  scrollWindowMs: 6000, // brief
  scrollMinTravel: 300, // brief
  revisits: 3, // brief
  revisitWindowMs: 30000, // brief
  sectionsUnused: 3, // brief
  sectionsWindowMs: 30000,
  zooms: 2, // brief
  zoomWindowMs: 20000, // brief
  // hesitating
  dwellRadius: 60, // brief
  dwellMs: 2500, // brief
  noProgressMs: 8000, // brief
  inputRecentMs: 15000,
  optionToggles: 3, // brief
  optionWindowMs: 15000, // brief
  // agitated
  ragePresses: 3, // brief
  rageWindowMs: 1000, // brief
  rageRadius: 30, // brief
  shakeFlips: 6, // brief
  shakeWindowMs: 1000, // brief
  shakeMinSpeed: 0.6, // px/ms, used before the personal pace is known
  shakeFloorSpeed: 0.3, // px/ms, lower bound for the personal 75th percentile
  backspaces: 5, // brief
  backspaceWindowMs: 2000, // brief
  backspaceBursts: 2, // brief
  burstWindowMs: 10000, // brief
  // idle
  leaveMs: 1500, // brief
  noInputMs: 15000, // brief
  // state machine
  halfLifeMs: 1500, // brief
  enter: 0.5, // brief
  exit: 0.3, // brief
  holdMs: 600, // brief
  paceWarmupMs: 20000, // brief
}

export type Thresholds = typeof DEFAULTS
