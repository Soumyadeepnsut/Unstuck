import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Locator, Page, TestInfo } from '@playwright/test'

export type State = 'blocked' | 'searching' | 'hesitating' | 'agitated' | 'idle' | null
type LogEntry = { t: number; state: State; reasons: string[]; target?: string }

/** Open the demo at a step, wait for the detector to start. */
export async function open(page: Page, step = 'cart', extra = '') {
  await page.goto(`/?step=${step}&variant=B${extra}`)
  await page.waitForFunction(() => !!window.__unstuck)
}

/** Page clock (performance.now) so latencies compare with the detector's own timestamps. */
export const clock = (page: Page) => page.evaluate(() => performance.now())

export const log = (page: Page) => page.evaluate(() => window.__log as LogEntry[])

/** Resolve with the first log entry for `state` at or after page time `since`. */
export async function waitState(page: Page, state: State, since: number, timeout = 4000) {
  const h = await page.waitForFunction(
    ([s, t]) => window.__log.find((e) => e.state === s && e.t >= (t as number)) ?? null,
    [state, since] as const,
    { timeout, polling: 50 },
  )
  return (await h.jsonValue()) as LogEntry
}

/**
 * Centre of a locator in viewport coordinates. With `scroll`, first wheel-scrolls (like a person)
 * until the element sits in the clear area between the top and the fixed bottom action bar.
 */
export async function centre(loc: Locator, scroll = true) {
  const fixed = await loc.evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement)
      if (getComputedStyle(n).position === 'fixed') return true
    return false
  })
  if (scroll && !fixed) {
    await loc.scrollIntoViewIfNeeded()
    const page = loc.page()
    let lastY = NaN
    for (let i = 0; i < 6; i++) {
      const b = await loc.boundingBox()
      const vh = page.viewportSize()!.height
      // stop if it is in the clear band, or if it did not move (fixed-position element)
      if (!b || b.y === lastY) break
      const top = 60
      const bottom = vh - 150
      if (b.y >= top && b.y + b.height <= bottom) break
      lastY = b.y
      await page.mouse.wheel(0, b.y + b.height / 2 - (top + bottom) / 2)
      await page.waitForTimeout(150)
    }
  }
  const b = await loc.boundingBox()
  if (!b) throw new Error('element not visible')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Press at a point: touch tap on mobile, real mouse down/up on desktop. */
export async function pressAt(page: Page, mobile: boolean, x: number, y: number) {
  if (mobile) await page.touchscreen.tap(x, y)
  else {
    await page.mouse.move(x, y, { steps: 4 })
    await page.mouse.down()
    await page.mouse.up()
  }
}

export async function press(page: Page, mobile: boolean, loc: Locator) {
  const { x, y } = await centre(loc)
  await pressAt(page, mobile, x, y)
}

/** Seeded PRNG so calm-bot runs are reproducible. */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const results = fileURLToPath(new URL('../test-results/bots/', import.meta.url))

/** Record a result line for the phase report (written under e2e/test-results, gitignored). */
export function report(info: TestInfo, data: Record<string, unknown>) {
  const row = { test: info.title, project: info.project.name, ...data }
  info.annotations.push({ type: 'result', description: JSON.stringify(row) })
  console.log('[bot]', JSON.stringify(row))
  mkdirSync(results, { recursive: true })
  const name = `${info.project.name}-${info.title}`.replace(/[^a-z0-9-]+/gi, '_')
  writeFileSync(results + name + '.json', JSON.stringify(row, null, 2))
}

declare global {
  interface Window {
    __unstuck: unknown
    __log: LogEntry[]
  }
}
