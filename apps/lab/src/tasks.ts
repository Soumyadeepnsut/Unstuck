/**
 * The six study tasks (docs/STUDY_PROTOCOL.md). Each renders into `root` in its friction or clean
 * version and reports the obstacle window through `on()` / `off()` and the end through `done()`.
 * In clean versions on()/off() are recorded as clean_on / clean_off (never labelled stuck).
 */
export type TaskCtx = {
  root: HTMLElement
  friction: boolean
  /** obstacle starts (friction_on / clean_on); only the first call counts */
  on(): void
  /** obstacle passed (friction_off / clean_off); only the first call counts */
  off(): void
  step(name: string): void
  progress(): void
  done(completed: boolean): void
  /** cleanup hook registration */
  later(fn: () => void): void
}

export type Task = { id: string; goal: string; run(ctx: TaskCtx): void }

const html = (root: HTMLElement, s: string) => {
  root.innerHTML = s
  return <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as T
}

const SHIRT = `<article class="item"><div class="thumb" aria-hidden="true"></div><div>
  <h2>Cotton Oxford shirt</h2><p class="muted">Sky blue · Size <span class="size">M</span></p>
  <p class="price">₹1,299</p></div></article>`

const FILLER = `<div class="info"><h3>About your payment</h3>
  <p>Payments are processed by a certified payment partner. Basket never sees or stores your card
  number or UPI PIN.</p><p>You will get an SMS and an email as soon as the order is placed. You can
  cancel free of charge until the order ships.</p><p>Cash on delivery orders are confirmed by a short
  call before dispatch.</p><p>Need an invoice with GSTIN? You can add it after placing the order.</p></div>`

export const TASKS: Task[] = [
  {
    id: 'T1',
    goal: 'Buy the item in your cart',
    run(c) {
      const $ = html(
        c.root,
        `<section><h1>Payment</h1>${SHIRT}
        <fieldset class="plans"><legend>Pay with</legend>
          <label class="plan"><input type="radio" name="m" checked> UPI</label>
          <label class="plan"><input type="radio" name="m"> Card</label></fieldset>
        ${FILLER}${FILLER}
        ${c.friction ? '<div class="terms"><label><input type="checkbox" id="terms"> I agree to the terms of sale</label></div>' : ''}
        </section>
        <div class="bar">${c.friction ? '' : '<label class="terms-inline"><input type="checkbox" id="terms"> I agree to the terms of sale</label>'}
        <span class="pay-wrap"><button type="button" id="pay" class="primary" data-unstuck-primary data-unstuck-id="pay" disabled>Pay ₹1,299</button></span></div>`,
      )
      c.step('payment')
      const pay = $<HTMLButtonElement>('#pay')
      // Pay is in a fixed bar, so it is in view from the start: obstacle starts after 3 s
      const t = setTimeout(() => c.on(), 3000)
      c.later(() => clearTimeout(t))
      $('.pay-wrap').addEventListener('pointerdown', () => pay.disabled && c.on())
      $('#terms').addEventListener('change', (e) => {
        pay.disabled = !(e.target as HTMLInputElement).checked
        if (!pay.disabled) {
          c.on()
          c.off()
          c.progress()
        }
      })
      pay.addEventListener('click', () => c.done(true))
    },
  },
  {
    id: 'T2',
    goal: 'Add a delivery address (use the details on the card)',
    run(c) {
      const $ = html(
        c.root,
        `<section><h1>Delivery address</h1>
        <div class="card-note"><b>Use these details</b><br>Test Person · 98000 00001<br>
        1 Park Street, Kolkata<br>PIN code: 110 001</div>
        <form id="f" novalidate>
          <label>Full name <input id="name"></label>
          <label>Mobile number <input id="phone" inputmode="tel"></label>
          <label>Address <input id="line1"></label>
          <label>City <input id="city"></label>
          <label>PIN code <input id="pin" inputmode="numeric" data-unstuck-id="pin"></label>
          <p class="error" id="err" role="alert" hidden>Invalid input</p>
        </form></section>
        <div class="bar"><button type="button" id="save" class="primary" data-unstuck-primary data-unstuck-id="save">Save address</button></div>`,
      )
      c.step('address')
      const pin = $<HTMLInputElement>('#pin')
      pin.addEventListener('input', () => {
        pin.removeAttribute('aria-invalid')
        $('#err').hidden = true
      })
      c.root.addEventListener('change', () => c.progress())
      $('#save').addEventListener('click', () => {
        const filled = ['#name', '#phone', '#line1', '#city'].every((s) =>
          $<HTMLInputElement>(s).value.trim(),
        )
        let v = pin.value.trim()
        if (!c.friction) v = v.replace(/\s+/g, '')
        if (!/^\d{6}$/.test(v)) {
          pin.setAttribute('aria-invalid', 'true')
          $('#err').hidden = false
          if (/^\d{3}\s\d{3}$/.test(pin.value.trim())) c.on() // valid code rejected for its space
          return
        }
        c.on()
        c.off()
        if (filled) c.done(true)
        else $('#err').hidden = false
      })
    },
  },
  {
    id: 'T3',
    goal: 'Find how many days you have to return this shirt, then type the number',
    run(c) {
      const $ = html(
        c.root,
        `<section><h1>Cotton Oxford shirt</h1>${SHIRT}
        ${c.friction ? '' : '<p class="returns" id="ret">Easy returns within <b>7 days</b> of delivery.</p>'}
        <p>Soft, breathable cotton with a button-down collar. Machine washable.</p>
        <form id="a" class="answer"><label>Days to return <input id="days" inputmode="numeric"></label>
        <button type="submit" class="secondary" data-unstuck-primary data-unstuck-id="answer">Submit answer</button></form>
        </section>
        <footer class="foot">${
          c.friction
            ? '<details id="pol"><summary>Policies</summary><h3>Shipping</h3><p>Ships in 1–2 days.</p><h3>Returns</h3><p id="ret">You can return clothing within <b>7 days</b> of delivery.</p></details>'
            : '<p>Questions? Contact support.</p>'
        }</footer>`,
      )
      c.step('product')
      c.on()
      if (!c.friction) c.off() // revealed from the start
      $('#pol')?.addEventListener('toggle', (e) => (e.target as HTMLDetailsElement).open && c.off())
      $('#a').addEventListener('submit', (e) => {
        e.preventDefault()
        c.done($<HTMLInputElement>('#days').value.trim() === '7')
      })
    },
  },
  {
    id: 'T4',
    goal: 'Pick the cheapest delivery option and confirm it',
    run(c) {
      const fee = { std: 79, eco: 49 }
      let seenFee = !c.friction
      let pick: 'std' | 'eco' | null = null
      const choose = () => {
        const $ = html(
          c.root,
          `<section><h1>Delivery</h1><fieldset class="plans"><legend>Choose a plan</legend>
          <label class="plan"><input type="radio" name="p" value="std" ${pick === 'std' ? 'checked' : ''}>
            <span><b>Standard</b> · arrives in 4–6 days${c.friction ? '' : ` · ₹${fee.std}`}</span></label>
          <label class="plan"><input type="radio" name="p" value="eco" ${pick === 'eco' ? 'checked' : ''}>
            <span><b>Standard Saver</b> · arrives in 4–6 days${c.friction ? '' : ` · ₹${fee.eco}`}</span></label>
          </fieldset></section>
          <div class="bar"><button type="button" id="next" class="primary" data-unstuck-primary data-unstuck-id="next">Review order</button></div>`,
        )
        c.step('delivery')
        c.root.querySelectorAll('input[name=p]').forEach((r) =>
          r.addEventListener('change', (e) => {
            pick = (e.target as HTMLInputElement).value as 'std' | 'eco'
            c.progress()
            if (seenFee) c.off() // plan selected after the fee was visible
          }),
        )
        $('#next').addEventListener('click', () => pick && review())
      }
      const review = () => {
        const $ = html(
          c.root,
          `<section><h1>Review</h1><p>Delivery: <b>${pick === 'std' ? 'Standard' : 'Standard Saver'}</b>
          · fee <b>₹${fee[pick!]}</b></p><button type="button" id="back" class="link">← Change delivery plan</button></section>
          <div class="bar"><button type="button" id="ok" class="primary" data-unstuck-primary data-unstuck-id="confirm">Confirm</button></div>`,
        )
        c.step('review')
        seenFee = true
        $('#back').addEventListener('click', choose)
        $('#ok').addEventListener('click', () => {
          c.off()
          c.done(pick === 'eco')
        })
      }
      c.on()
      choose()
    },
  },
  {
    id: 'T5',
    goal: 'Use your saved address, then continue',
    run(c) {
      const $ = html(
        c.root,
        `<section><h1>Delivery address</h1>
        <button type="button" id="saved" class="secondary" data-unstuck-id="saved">Use saved address</button>
        <form><label>Full name <input id="name"></label><label>Address <input id="line1"></label>
        <label>City <input id="city"></label><label>PIN code <input id="pin" inputmode="numeric"></label></form></section>
        <div class="bar"><button type="button" id="go" class="primary" data-unstuck-primary data-unstuck-id="continue">Continue</button></div>`,
      )
      c.step('address')
      let applied = false
      let busy = false
      $('#saved').addEventListener('click', () => {
        c.on()
        if (busy || applied) return
        busy = true
        const apply = () => {
          const v: Record<string, string> = {
            '#name': 'Test Person',
            '#line1': '1 Park Street',
            '#city': 'Kolkata',
            '#pin': '700016',
          }
          for (const [s, x] of Object.entries(v)) $<HTMLInputElement>(s).value = x
          applied = true
          busy = false
          c.off()
          c.progress()
        }
        if (c.friction) {
          const t = setTimeout(apply, 3000)
          c.later(() => clearTimeout(t))
        } else apply()
      })
      $('#go').addEventListener('click', () => applied && c.done(true))
    },
  },
  {
    id: 'T6',
    goal: 'Change the size of the item in your cart to L',
    run(c) {
      const $ = html(
        c.root,
        `<section><h1>Your basket</h1>${SHIRT}
        ${
          c.friction
            ? '<button type="button" id="size" class="icon" data-unstuck-id="size"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>'
            : '<button type="button" id="size" class="secondary" data-unstuck-id="size">Change size</button>'
        }
        <div id="picker" class="picker" hidden><button type="button" data-s="S">S</button><button type="button" data-s="M">M</button><button type="button" data-s="L">L</button><button type="button" data-s="XL">XL</button></div>
        </section>
        <div class="bar"><button type="button" id="go" class="primary" data-unstuck-primary data-unstuck-id="checkout">Go to checkout</button></div>`,
      )
      c.step('cart')
      c.on()
      $('#size').addEventListener('click', () => ($('#picker').hidden = false))
      $('#picker').addEventListener('click', (e) => {
        const s = (e.target as HTMLElement).dataset.s
        if (!s) return
        c.root.querySelector('.size')!.textContent = s
        $('#picker').hidden = true
        c.progress()
        if (s === 'L') c.off()
      })
      $('#go').addEventListener('click', () =>
        c.done(c.root.querySelector('.size')!.textContent === 'L'),
      )
    },
  },
]
