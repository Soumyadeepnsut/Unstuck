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

// Playwright's trace recorder snapshots the DOM after every action inside the page; its
// allocations trigger GC pauses that land in our ticks. Measure the library, not the harness.
test.use({ trace: 'off' })

test.describe('budgets', () => {
  test.skip(({ isMobile }) => isMobile, 'measured on the desktop Chromium profile')

  const ticks = async (page: Page, extra: string) => {
    await open(page, 'cart', extra)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.evaluate(() => {
      performance.clearMeasures('unstuck:tick')
      // Control: a fixed, allocation-free workload timed the same way on the same throttled
      // page. Its spread shows how much of the measured spread comes from the throttler itself.
      const w = window as unknown as { __ctl: number[]; __ctlTimer: number }
      w.__ctl = []
      let sink = 0
      w.__ctlTimer = window.setInterval(() => {
        const t0 = performance.now()
        for (let i = 0; i < 20_000; i++) sink = (sink + i * 7) % 1013
        w.__ctl.push(performance.now() - t0 + sink * 0)
      }, 250)
    })
    // 2 s warm-up (JIT, first layouts), then discard what was measured so far
    await activity(page, 2_000)
    await page.evaluate(() => {
      performance.clearMeasures('unstuck:tick')
      ;(window as unknown as { __ctl: number[] }).__ctl.length = 0
    })
    await activity(page, 10_000)
    const d = await page.evaluate(() =>
      performance.getEntriesByName('unstuck:tick').map((e) => e.duration),
    )
    const ctl = await page.evaluate(() => {
      const w = window as unknown as { __ctl: number[]; __ctlTimer: number }
      clearInterval(w.__ctlTimer)
      return w.__ctl.slice().sort((a, b) => a - b)
    })
    const cq = (p: number) => ctl[Math.min(ctl.length - 1, Math.floor(ctl.length * p))]!
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    // in time order, to tell start-up (JIT) spikes from random (GC) ones
    const series = d.map((x) => +x.toFixed(1))
    d.sort((a, b) => a - b)
    const q = (p: number) => d[Math.min(d.length - 1, Math.floor(d.length * p))]!
    return {
      ticks: d.length,
      meanMs: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(3),
      p50Ms: +q(0.5).toFixed(3),
      p95Ms: +q(0.95).toFixed(3),
      maxMs: +d[d.length - 1]!.toFixed(3),
      series,
      control: {
        p50Ms: +cq(0.5).toFixed(3),
        p95Ms: +cq(0.95).toFixed(3),
        maxMs: +cq(1).toFixed(3),
      },
    }
  }

  test('tick work stays under 1 ms with 4x CPU throttling', async ({ page }) => {
    const row = await ticks(page, '&timing=1')
    report(test.info(), row)
    expect(row.ticks).toBeGreaterThan(20)
    // Budget (owner decision): mean tick work < 1 ms. The p95 is compared against a fixed control
    // workload timed in the same run, because 4x CPU throttling inflates short spans at random.
    expect(row.meanMs).toBeLessThan(1)
    expect(row.p95Ms).toBeLessThanOrEqual(row.control.p95Ms + 1)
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
