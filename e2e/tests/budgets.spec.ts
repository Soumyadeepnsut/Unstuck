import { expect, test, type Page } from '@playwright/test'
import { centre, open, report } from './bot'

/** Mixed, non-stuck activity: moves, the odd press on the photo, gentle scrolls. */
async function activity(page: Page, ms: number) {
  const end = Date.now() + ms
  let i = 0
  const p = await centre(page.locator('#thumb'))
  while (Date.now() < end) {
    await page.mouse.move(80 + ((i * 37) % 300), 150 + ((i * 53) % 300), { steps: 6 })
    if (i % 5 === 0) {
      await page.mouse.click(p.x, p.y)
    }
    if (i % 7 === 0) await page.mouse.wheel(0, i % 14 ? 120 : -120)
    await page.waitForTimeout(120)
    i++
  }
}

test.describe('budgets', () => {
  test.skip(({ isMobile }) => isMobile, 'measured on the desktop Chromium profile')

  const ticks = async (page: Page, extra: string) => {
    await open(page, 'cart', extra)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.evaluate(() => performance.clearMeasures('unstuck:tick'))
    await activity(page, 10_000)
    const d = await page.evaluate(() =>
      performance.getEntriesByName('unstuck:tick').map((e) => e.duration),
    )
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    d.sort((a, b) => a - b)
    const q = (p: number) => d[Math.min(d.length - 1, Math.floor(d.length * p))]!
    return {
      ticks: d.length,
      meanMs: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(3),
      p50Ms: +q(0.5).toFixed(3),
      p95Ms: +q(0.95).toFixed(3),
      maxMs: +d[d.length - 1]!.toFixed(3),
    }
  }

  test('tick work stays under 1 ms with 4x CPU throttling', async ({ page }) => {
    const row = await ticks(page, '&timing=1')
    report(test.info(), row)
    expect(row.ticks).toBeGreaterThan(20)
    expect(row.p95Ms).toBeLessThan(1)
  })

  test('debug overlay cost (informational)', async ({ page }) => {
    const row = await ticks(page, '&debug=1')
    report(test.info(), { ...row, note: 'tick + overlay redraw; debug only, not budgeted' })
    expect(row.ticks).toBeGreaterThan(20)
  })

  test('no memory growth over a 10-minute session @slow', async ({ page }) => {
    test.setTimeout(13 * 60_000)
    await open(page, 'cart')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('HeapProfiler.enable')
    const heap = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      return ((await cdp.send('Runtime.getHeapUsage')) as { usedSize: number }).usedSize
    }
    await activity(page, 60_000)
    const at1 = await heap()
    await activity(page, 9 * 60_000)
    const at10 = await heap()
    const growthKb = Math.round((at10 - at1) / 1024)
    report(test.info(), {
      heapAt1minKb: Math.round(at1 / 1024),
      heapAt10minKb: Math.round(at10 / 1024),
      growthKb,
    })
    expect(growthKb).toBeLessThan(512)
  })
})
