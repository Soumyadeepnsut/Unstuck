import { expect, test } from '@playwright/test'
import { centre, clock, open, press, pressAt, report, waitState } from './bot'

/**
 * One bot per state. Each acts the behaviour out on desktop (mouse) and mobile (touch) and checks
 * that the state appears within 1.5 s of the moment the rule's condition is met. For rules with no
 * built-in duration (presses, scroll thrash, toggling, hidden tab) that moment is the start of the
 * behaviour; for duration rules (2.5 s dwell, 8 s no progress, 15 s no input) it is when the
 * duration has elapsed.
 */
const GATE_MS = 1500

test.describe('blocked', () => {
  test('presses the disabled Pay button', async ({ page, isMobile }) => {
    await open(page, 'payment')
    const pay = page.locator('#primary')
    await expect(pay).toBeDisabled()
    const p = await centre(pay, false)
    const t0 = await clock(page)
    await pressAt(page, isMobile, p.x, p.y)
    await page.waitForTimeout(300)
    const t1 = await clock(page)
    await pressAt(page, isMobile, p.x, p.y)
    const e = await waitState(page, 'blocked', t0)
    const latency = Math.round(e.t - t1)
    report(test.info(), {
      state: e.state,
      reasons: e.reasons,
      target: e.target,
      latency,
      fromStart: Math.round(e.t - t0),
    })
    expect(e.reasons).toContain('disabled_press')
    expect(e.target).toBe('pay')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
    // variant B: the unlocking element is outlined and its hint shows
    await expect(page.locator('#terms-label')).toHaveAttribute('data-unstuck-highlight', '')
    await expect(page.locator('[data-unstuck-for="pay"]')).toBeVisible()
  })

  test('PIN field rejects a valid code with a space', async ({ page, isMobile }) => {
    await open(page, 'address')
    for (const [id, v] of [
      ['#name', 'Test Person'],
      ['#phone', '9800000001'],
      ['#line1', '1 Park Street'],
      ['#city', 'Kolkata'],
      ['#pin', '700 016'],
    ] as const)
      await page.locator(id).fill(v)
    const t0 = await clock(page)
    await press(page, isMobile, page.locator('#primary'))
    await expect(page.locator('#pin-error')).toBeVisible()
    await page.waitForTimeout(700)
    const t1 = await clock(page)
    await press(page, isMobile, page.locator('#primary'))
    const e = await waitState(page, 'blocked', t0)
    const latency = Math.round(e.t - t1)
    report(test.info(), {
      state: e.state,
      reasons: e.reasons,
      target: e.target,
      latency,
      fromStart: Math.round(e.t - t0),
    })
    expect(e.reasons).toContain('field_rejected')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
    await expect(page.locator('[data-unstuck-for="pin"]')).toBeVisible()
  })

  test('presses "Use saved address", which stays silent for 3 s', async ({ page, isMobile }) => {
    await open(page, 'address')
    const btn = page.locator('#saved')
    const p = await centre(btn)
    const t0 = await clock(page)
    await pressAt(page, isMobile, p.x, p.y)
    await page.waitForTimeout(600)
    const t1 = await clock(page)
    await pressAt(page, isMobile, p.x, p.y)
    // the second press is judged dead once its 1 s watch window passes with no response
    const e = await waitState(page, 'blocked', t0)
    const latency = Math.round(e.t - t1 - 1000)
    report(test.info(), {
      state: e.state,
      reasons: e.reasons,
      target: e.target,
      latency,
      fromStart: Math.round(e.t - t0),
    })
    expect(e.reasons).toContain('dead_press')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })
})

test.describe('agitated', () => {
  test('rage-taps the product photo', async ({ page, isMobile }) => {
    await open(page, 'cart')
    const p = await centre(page.locator('#thumb'))
    const t0 = await clock(page)
    for (let i = 0; i < 4; i++) {
      await pressAt(page, isMobile, p.x + (i % 2) * 6, p.y + (i % 3) * 4)
      await page.waitForTimeout(90)
    }
    const e = await waitState(page, 'agitated', t0)
    const latency = Math.round(e.t - t0)
    report(test.info(), { state: e.state, reasons: e.reasons, latency })
    expect(e.reasons).toContain('rage_presses')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
    await expect(page.getByText('Having trouble?')).toBeVisible()
  })

  test('shakes the pointer', async ({ page, isMobile }) => {
    test.skip(isMobile, 'pointer shake is a fine-pointer signal')
    await open(page, 'cart')
    await page.mouse.move(300, 300)
    const t0 = await clock(page)
    for (let i = 0; i < 12; i++) {
      await page.mouse.move(i % 2 ? 220 : 380, 300 + (i % 3) * 5, { steps: 2 })
      await page.waitForTimeout(16)
    }
    const e = await waitState(page, 'agitated', t0)
    const latency = Math.round(e.t - t0)
    report(test.info(), { state: e.state, reasons: e.reasons, latency })
    expect(e.reasons).toContain('pointer_shake')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })

  test('deletes text in bursts', async ({ page }) => {
    await open(page, 'address')
    await page.locator('#name').fill('Somebody With A Long Name')
    await page.locator('#name').focus()
    const t0 = await clock(page)
    let t1 = t0
    for (let b = 0; b < 2; b++) {
      for (let i = 0; i < 5; i++) {
        t1 = await clock(page)
        await page.keyboard.press('Backspace', { delay: 20 })
      }
      await page.waitForTimeout(300)
    }
    const e = await waitState(page, 'agitated', t0)
    const latency = Math.round(e.t - t1)
    report(test.info(), {
      state: e.state,
      reasons: e.reasons,
      latency,
      fromStart: Math.round(e.t - t0),
    })
    expect(e.reasons).toContain('backspace_burst')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })
})

test.describe('searching', () => {
  test('thrashes the page up and down', async ({ page }) => {
    await open(page, 'payment')
    await page.mouse.move(200, 200)
    await page.mouse.wheel(0, 400)
    await page.waitForTimeout(200)
    const t0 = await clock(page)
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, i % 2 ? 250 : -250)
      await page.waitForTimeout(160)
    }
    const e = await waitState(page, 'searching', t0)
    const latency = Math.round(e.t - t0)
    report(test.info(), { state: e.state, reasons: e.reasons, latency })
    expect(e.reasons).toContain('scroll_reversals')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
    await expect(page.locator('#chip')).toBeVisible()
  })

  test('goes back and forth between steps', async ({ page, isMobile }) => {
    await open(page, 'cart')
    const t0 = await clock(page)
    const presses: number[] = []
    for (let i = 0; i < 4; i++) {
      presses.push(await clock(page))
      await press(page, isMobile, page.locator('#primary'))
      await page.waitForTimeout(250)
      if (i === 3) break
      presses.push(await clock(page))
      await press(page, isMobile, page.locator('[data-back="cart"]'))
      await page.waitForTimeout(250)
    }
    const e = await waitState(page, 'searching', t0)
    // the third revisit completes the rule: measure from the press that caused it
    const t1 = Math.max(...presses.filter((t) => t <= e.t))
    const latency = Math.round(e.t - t1)
    report(test.info(), {
      state: e.state,
      reasons: e.reasons,
      latency,
      fromStart: Math.round(e.t - t0),
    })
    expect(e.reasons).toContain('revisits')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })
})

test.describe('hesitating', () => {
  test('dwells next to Continue without pressing', async ({ page, isMobile }) => {
    test.skip(isMobile, 'dwell is a fine-pointer signal')
    await open(page, 'cart')
    const p = await centre(page.locator('#primary'), false)
    await page.mouse.move(p.x - 80, p.y - 40, { steps: 5 })
    const t0 = await clock(page)
    for (let i = 0; i < 12; i++) {
      await page.mouse.move(p.x - 20 + (i % 3) * 6, p.y - 30 + (i % 2) * 4, { steps: 2 })
      await page.waitForTimeout(240)
    }
    const e = await waitState(page, 'hesitating', t0)
    const latency = Math.round(e.t - t0 - 2500)
    report(test.info(), { state: e.state, reasons: e.reasons, target: e.target, latency })
    expect(e.reasons).toContain('dwell_near_primary')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
    await expect(page.getByText('7-day returns')).toBeVisible()
  })

  test('toggles between two delivery plans', async ({ page, isMobile }) => {
    await open(page, 'address')
    const t0 = await clock(page)
    let t1 = t0
    for (const v of ['exp', 'std', 'exp', 'std']) {
      t1 = await clock(page)
      await press(page, isMobile, page.locator(`input[value="${v}"]`))
      await page.waitForTimeout(400)
    }
    const e = await waitState(page, 'hesitating', t0)
    const latency = Math.round(e.t - t1)
    report(test.info(), {
      state: e.state,
      reasons: e.reasons,
      latency,
      fromStart: Math.round(e.t - t0),
    })
    expect(e.reasons).toContain('option_toggling')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })

  test('stays on a step for 8 s without progress', async ({ page, isMobile }) => {
    await open(page, 'cart')
    const t0 = await clock(page)
    const p = await centre(page.locator('#s-cart h1'))
    for (let i = 0; i < 9; i++) {
      await pressAt(page, isMobile, p.x + i * 3, p.y)
      await page.waitForTimeout(1000)
      if (i >= 7) break
    }
    const e = await waitState(page, 'hesitating', t0, 6000)
    const latency = Math.round(e.t - t0 - 8000)
    report(test.info(), { state: e.state, reasons: e.reasons, latency })
    expect(e.reasons).toContain('no_progress')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })
})

test.describe('idle', () => {
  test('switches to another tab', async ({ page }) => {
    await open(page, 'cart')
    const t0 = await clock(page)
    // Simulate the tab becoming hidden (Playwright cannot background a headless tab).
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const e = await waitState(page, 'idle', t0)
    const latency = Math.round(e.t - t0)
    report(test.info(), { state: e.state, reasons: e.reasons, latency })
    expect(e.reasons).toContain('tab_hidden')
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })

  test('stops interacting for 15 s', async ({ page, isMobile }) => {
    test.setTimeout(45_000)
    await open(page, 'cart')
    await pressAt(page, isMobile, 30, 300)
    const t0 = await clock(page)
    const e = await waitState(page, 'idle', t0, 20_000)
    const latency = Math.round(e.t - t0 - 15000)
    report(test.info(), { state: e.state, reasons: e.reasons, latency })
    expect(e.reasons.some((r) => r === 'no_input' || r === 'pointer_left')).toBe(true)
    expect(latency).toBeLessThanOrEqual(GATE_MS)
  })
})
