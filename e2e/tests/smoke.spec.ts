import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

const iife = fileURLToPath(new URL('../../packages/core/dist/unstuck.min.js', import.meta.url))

test('IIFE bundle exposes window.Unstuck', async ({ page }) => {
  await page.setContent('<!doctype html><html><body><main>Basket</main></body></html>')
  await page.addScriptTag({ path: iife })
  const surface = await page.evaluate(() => {
    const u = (window as unknown as { Unstuck?: { VERSION: string; STATES: string[] } }).Unstuck
    return u ? { version: u.VERSION, states: u.STATES } : null
  })
  expect(surface).not.toBeNull()
  expect(surface?.version).toMatch(/^\d+\.\d+\.\d+$/)
  expect(surface?.states).toContain('blocked')
})
