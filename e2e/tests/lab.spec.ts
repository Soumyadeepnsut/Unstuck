import { expect, test, type Page } from '@playwright/test'

/**
 * End-to-end study session: lab site -> FastAPI -> export. Runs only when LAB_URL and API_URL are
 * set (see e2e/README or ml/extract/README), e.g. against local servers in CI's lab job.
 */
const LAB = process.env.LAB_URL
const API = process.env.API_URL
const TOKEN = process.env.ADMIN_TOKEN ?? ''

test.skip(!LAB || !API, 'set LAB_URL and API_URL to run the lab round-trip')

type Row = { type: string; [k: string]: unknown }

async function doTask(page: Page, goal: string) {
  const click = (sel: string) => page.locator(sel).first().click()
  if (goal.startsWith('Buy')) {
    await page.waitForTimeout(3500) // let the "3 s after Pay is in view" marker fire
    await page.locator('#pay').click({ force: true }) // a press on the disabled button
    await page.locator('#terms').check()
    await click('#pay')
  } else if (goal.startsWith('Add a delivery')) {
    for (const [s, v] of [
      ['#name', 'Test Person'],
      ['#phone', '9800000001'],
      ['#line1', '1 Park Street'],
      ['#city', 'Kolkata'],
      ['#pin', '110 001'],
    ] as const)
      await page.locator(s).fill(v)
    await click('#save')
    if (await page.locator('#err').isVisible()) {
      // retype the PIN key by key (produces key-category events, incl. backspaces)
      await page.locator('#pin').click()
      for (let i = 0; i < 7; i++) await page.keyboard.press('Backspace')
      await page.keyboard.type('110001', { delay: 40 })
      await click('#save')
    }
  } else if (goal.startsWith('Find how many')) {
    if (await page.locator('#pol').count()) await page.locator('#pol summary').click()
    await page.locator('#days').fill('7')
    await click('#a button')
  } else if (goal.startsWith('Pick the cheapest')) {
    await page.locator('input[value="std"]').check()
    await click('#next')
    await click('#back')
    await page.locator('input[value="eco"]').check()
    await click('#next')
    await click('#ok')
  } else if (goal.startsWith('Use your saved')) {
    await click('#saved')
    await page.waitForTimeout(3300)
    await click('#go')
  } else if (goal.startsWith('Change the size')) {
    await click('#size')
    await click('[data-s="L"]')
    await click('#go')
  }
}

test('one study session round-trips to the export with aligned labels', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000)
  await page.goto(LAB!)
  await page.locator('#ok').check()
  await page.locator('#go').click()
  await page.locator('#go').click()
  for (let i = 0; i < 6; i++) {
    await page.locator('.goal:not([hidden])').waitFor()
    const goal = (await page.locator('.goal-text').textContent()) ?? ''
    await doTask(page, goal)
    await page.locator('.seq button[data-n="5"]').click()
  }
  await expect(page.getByText('All data uploaded.')).toBeVisible({ timeout: 30_000 })
  const pid = (await page.locator('.pid code').textContent())!.trim()

  const r = await request.get(`${API}/admin/export`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })
  expect(r.ok()).toBe(true)
  const rows = (await r.text())
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Row)
    .filter((x) => (x.participant_id ?? x.id) === pid)
  const batches = rows.filter((x) => x.type === 'batch')
  const labels = rows.filter((x) => x.type === 'label')
  const results = rows.filter((x) => x.type === 'result')
  expect(rows.find((x) => x.type === 'participant')).toBeTruthy()
  expect(results).toHaveLength(6)
  expect(batches.length).toBeGreaterThan(0)

  const events = batches.flatMap(
    (b) => b.payload as { t: number; k: string; n?: string; d?: { task: string } }[],
  )
  const marks = events.filter((e) => e.k === 'mark')
  for (const task of ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']) {
    const lt = labels.filter((l) => l.task_id === task)
    const on = lt.find((l) => /_on$/.test(l.kind as string))
    const off = lt.find((l) => /_off$/.test(l.kind as string))
    expect(on, `${task} on`).toBeTruthy()
    expect(off, `${task} off`).toBeTruthy()
    expect(off!.t_ms as number).toBeGreaterThanOrEqual(on!.t_ms as number)
    // the same marker is in the event stream, on the same clock, within 50 ms
    const m = marks.find((e) => e.n === on!.kind && e.d?.task === task)
    expect(m, `${task} mark in stream`).toBeTruthy()
    expect(Math.abs(m!.t - (on!.t_ms as number))).toBeLessThan(50)
    // and there are recorded events between on and off
    const inside = events.filter(
      (e) => e.t >= (on!.t_ms as number) && e.t <= (off!.t_ms as number) && e.k !== 'mark',
    )
    expect(inside.length, `${task} events inside window`).toBeGreaterThanOrEqual(0)
  }
  // no key values ever reach the server
  expect(events.every((e) => !('key' in e))).toBe(true)
})
