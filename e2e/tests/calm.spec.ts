import { expect, test, type Page } from '@playwright/test'
import { centre, log, open, press, pressAt, report, rng } from './bot'

/**
 * Calm bots: complete the checkout normally at human-like speed with random pauses (all under
 * 15 s, most well under), for 3 minutes. They avoid the planted friction the way a person who
 * knows the page would: they tick the terms box before pressing Pay, type the PIN without a space
 * and press "Use saved address" once and wait. Any non-idle state they trigger is a false alert.
 */
const DURATION_MS = Number(process.env.CALM_MS ?? 180_000)

type Bot = (page: Page, mobile: boolean, r: () => number) => Promise<void>

const pause = (page: Page, r: () => number, min = 400, max = 3500) =>
  page.waitForTimeout(min + r() * (max - min))

/** Wander the mouse somewhere in the content area (desktop only), in a straight line. */
async function wander(page: Page, mobile: boolean, r: () => number) {
  if (mobile) return
  await page.mouse.move(60 + r() * 300, 160 + r() * 300, { steps: 8 + Math.floor(r() * 8) })
}

async function type(page: Page, mobile: boolean, r: () => number, sel: string, text: string) {
  await press(page, mobile, page.locator(sel))
  await page.keyboard.type(text, { delay: 60 + r() * 80 })
  await pause(page, r, 300, 1500)
}

async function scrollBy(page: Page, r: () => number, dy: number) {
  const steps = 2 + Math.floor(r() * 3)
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dy / steps)
    await page.waitForTimeout(120 + r() * 200)
  }
}

/** Fills the address by hand. */
const steady: Bot = async (page, mobile, r) => {
  // cart
  await pause(page, r)
  await wander(page, mobile, r)
  await scrollBy(page, r, 150)
  await pause(page, r, 300, 2000)
  await press(page, mobile, page.locator('#primary'))
  // address
  await pause(page, r)
  await type(page, mobile, r, '#name', 'Asha Verma')
  await type(page, mobile, r, '#phone', '9811122233')
  await type(page, mobile, r, '#line1', '22 Lake Road')
  await type(page, mobile, r, '#city', 'Pune')
  await type(page, mobile, r, '#pin', '411001')
  if (r() < 0.5) {
    await press(page, mobile, page.locator('input[value="exp"]'))
    await pause(page, r, 300, 1500)
  }
  await press(page, mobile, page.locator('#primary'))
  // payment
  await pause(page, r)
  await press(page, mobile, page.locator('input[value="card"]'))
  await pause(page, r, 300, 1500)
  await scrollBy(page, r, 700)
  await pause(page, r, 300, 1500)
  await press(page, mobile, page.locator('#terms'))
  await pause(page, r, 300, 2000)
  await press(page, mobile, page.locator('#primary'))
  // done
  await pause(page, r)
  await press(page, mobile, page.locator('#again'))
}

/** Uses the saved address (pressing once and waiting), reads the policies, changes quantity. */
const browser: Bot = async (page, mobile, r) => {
  // cart: read the policies first
  await pause(page, r)
  await scrollBy(page, r, 400)
  await press(page, mobile, page.locator('#policies summary'))
  await pause(page, r, 1000, 4000)
  await scrollBy(page, r, -400)
  await pause(page, r, 300, 1500)
  await page.locator('#qty').selectOption(r() < 0.5 ? '2' : '1')
  await pause(page, r, 300, 1500)
  await press(page, mobile, page.locator('#primary'))
  // address: saved address, patiently
  await pause(page, r)
  await press(page, mobile, page.locator('#saved'))
  await wander(page, mobile, r)
  await page.waitForTimeout(3600)
  await pause(page, r, 300, 1500)
  await press(page, mobile, page.locator('#primary'))
  // payment
  await pause(page, r)
  await scrollBy(page, r, 700)
  await pause(page, r, 300, 1500)
  await press(page, mobile, page.locator('#terms-label'))
  await pause(page, r, 300, 1500)
  await press(page, mobile, page.locator('#primary'))
  // done
  await pause(page, r)
  await press(page, mobile, page.locator('#again'))
}

for (const [name, bot, seed] of [
  ['steady', steady, 11],
  ['browser', browser, 23],
] as const) {
  test(`calm bot "${name}" completes checkout for 3 minutes without false alerts @slow`, async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(DURATION_MS + 90_000)
    const r = rng(seed + (isMobile ? 1000 : 0))
    await open(page, 'cart')
    const start = Date.now()
    let orders = 0
    while (Date.now() - start < DURATION_MS) {
      await bot(page, isMobile, r)
      orders++
    }
    const entries = await log(page)
    const alerts = entries.filter((e) => e.state && e.state !== 'idle')
    const idle = entries.filter((e) => e.state === 'idle').length
    report(test.info(), {
      seed,
      orders,
      minutes: Math.round((Date.now() - start) / 600) / 100,
      falseAlerts: alerts.length,
      alerts: alerts.map((a) => `${a.state}:${a.reasons.join('+')}`),
      idleEntries: idle,
    })
    expect(orders).toBeGreaterThan(0)
    expect(alerts).toEqual([])
  })
}

// keep helper imports used when only some bots run
void centre
void pressAt
