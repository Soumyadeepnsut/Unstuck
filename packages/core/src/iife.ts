// IIFE entry: unstuck.min.js -> window.Unstuck
// <script src="unstuck.min.js" data-auto [data-debug]></script> starts a detector on document.body
// and exposes it as window.Unstuck.auto.
import { createUnstuck } from './unstuck'
import type { Unstuck } from './types'

export { createUnstuck, VERSION, DEFAULTS, STATES } from './index'

export let auto: Unstuck | undefined

const s = typeof document !== 'undefined' ? document.currentScript : null
if (s?.hasAttribute('data-auto')) {
  const go = () => {
    auto = createUnstuck({ debug: s.hasAttribute('data-debug') })
    auto.start()
  }
  if (document.body) go()
  else document.addEventListener('DOMContentLoaded', go)
}
