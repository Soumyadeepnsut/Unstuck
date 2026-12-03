import type { Scores } from './engine'
import { STATES, type Reading } from './types'

const COLORS = ['#e5484d', '#3e8ef7', '#f5a623', '#d6409f', '#8b8d98']

/** Debug panel: state, score bar, top reasons and a 20 s sparkline per state. */
export function overlay(tickMs: number) {
  const el = document.createElement('div')
  el.setAttribute('data-unstuck-ignore', '')
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText =
    'position:fixed;top:8px;right:8px;z-index:2147483647;width:200px;padding:8px;box-sizing:border-box;font:11px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#f2f2f2;background:rgba(18,18,22,.86);border-radius:8px;pointer-events:none'
  el.innerHTML =
    '<b></b><div style="height:4px;background:#3a3a40;margin:4px 0;border-radius:2px"><div style="height:4px;width:0;border-radius:2px"></div></div><div style="white-space:pre;min-height:3.9em"></div><canvas width="184" height="80" style="display:block;width:184px;height:80px"></canvas>'
  document.body.appendChild(el)
  const [label, barWrap, why, canvas] = Array.from(el.children) as HTMLElement[]
  const bar = barWrap!.firstChild as HTMLElement
  const g = (canvas as HTMLCanvasElement).getContext('2d')
  const n = Math.max(2, Math.round(20000 / tickMs))

  const W = 168 // sparkline width; x < 16 holds the state letters
  const w = W / n
  let text = ''
  if (g)
    STATES.forEach((s, j) => {
      g.fillStyle = COLORS[j]!
      g.fillText(s[0]!.toUpperCase(), 2, j * 16 + 12)
    })

  return {
    update(r: Reading, sc: Scores) {
      const i = r.state ? STATES.indexOf(r.state) : -1
      const head = `${r.state ?? 'calm'} ${r.score.toFixed(2)} · ${r.source}`
      const t = r.reasons
        .map((x) => x.signal + (x.count ? ` ×${x.count}` : '') + (x.target ? ` @${x.target}` : ''))
        .join('\n')
      label!.textContent = head
      if (t !== text) {
        text = t
        why!.textContent = t
      }
      bar.style.background = i < 0 ? '#9a9aa2' : COLORS[i]!
      bar.style.width = `${Math.round(r.score * 100)}%`
      if (!g) return
      // scroll the sparklines left by one column and draw only the newest one
      g.drawImage(g.canvas, 16 + w, 0, W - w, 80, 16, 0, W - w, 80)
      g.clearRect(16 + W - w, 0, w, 80)
      STATES.forEach((s, j) => {
        const v = sc[s]
        g.fillStyle = COLORS[j]!
        if (v > 0.01) g.fillRect(16 + W - w, j * 16 + 15 - v * 14, w, v * 14)
        g.fillStyle = '#2a2a30'
        g.fillRect(16 + W - w, j * 16 + 15, w, 1)
      })
    },
    remove: () => el.remove(),
  }
}
