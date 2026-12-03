import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import type { Ev } from '../../packages/core/src/events'
import { FEATURES, extractFeatures } from '../../packages/core/src/features'
import { open } from './bot'

const dist = (f: string) => fileURLToPath(new URL(`../../packages/core/dist/${f}`, import.meta.url))

/**
 * Parity: the same recorded event stream gives bit-identical feature vectors in Chromium (IIFE
 * build) and in Node (source, as ml/extract runs it).
 */
test('extractFeatures is identical in the browser and in Node', async ({ page, isMobile }) => {
  test.skip(isMobile, 'one environment pair is enough')
  await open(page, 'address')
  await page.addScriptTag({ path: dist('unstuck.min.js') })
  await page.addScriptTag({ path: dist('unstuck.features.min.js') })
  // record a fresh session with a second, tapped instance
  await page.evaluate(() => {
    const w = window as unknown as {
      Unstuck: { createUnstuck(o: object): { start(): void } }
      __rec: unknown[]
    }
    w.__rec = []
    w.Unstuck.createUnstuck({ tap: (e: unknown) => w.__rec.push(e) }).start()
  })
  // a mix of behaviour: moves, a shake, typing with backspaces, option toggles, scroll thrash
  await page.mouse.move(100, 200)
  for (let i = 0; i < 10; i++) await page.mouse.move(i % 2 ? 120 : 280, 220, { steps: 2 })
  await page.locator('#name').click()
  await page.keyboard.type('Test Person', { delay: 20 })
  for (let i = 0; i < 6; i++) await page.keyboard.press('Backspace')
  for (const v of ['exp', 'std', 'exp']) await page.locator(`input[value="${v}"]`).click()
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, i % 2 ? -200 : 200)
  await page.waitForTimeout(400)

  const events = (await page.evaluate(() => (window as unknown as { __rec: Ev[] }).__rec)) as Ev[]
  expect(events.length).toBeGreaterThan(50)
  const t0 = events[0]!.t
  const t1 = events[events.length - 1]!.t
  const wins: [number, number][] = []
  for (let s = t0 - 4000; s <= t1; s += 500) wins.push([s, s + 5000])

  const browser = await page.evaluate(
    ([ev, ws]) => {
      const F = (
        window as unknown as { UnstuckFeatures: { extractFeatures: typeof extractFeatures } }
      ).UnstuckFeatures
      return ws.map(([a, b]) => Array.from(F.extractFeatures(ev, a, b)))
    },
    [events, wins] as const,
  )
  const node = wins.map(([a, b]) => Array.from(extractFeatures(events, a, b)))
  expect(browser).toHaveLength(node.length)
  let nonzero = 0
  for (let i = 0; i < node.length; i++)
    for (let j = 0; j < FEATURES.length; j++) {
      expect(Object.is(browser[i]![j], node[i]![j]), `${FEATURES[j]} window ${i}`).toBe(true)
      if (node[i]![j]) nonzero++
    }
  expect(nonzero).toBeGreaterThan(50)
})
