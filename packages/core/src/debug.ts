/**
 * unstuck/debug — registers the debug overlay (and model support) with createUnstuck.
 * Import it once (ESM) or use the unstuck.debug.min.js script; core builds stay lean.
 */
import './overlay'
export { loadModel, predict, validate } from './model'
