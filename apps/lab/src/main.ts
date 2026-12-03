import { createLabUnstuck, type LabUnstuck } from 'unstuck/lab'
import { API, createParticipant, deleteParticipant, label, result, type Assignment } from './api'
import { TASKS, type Task } from './tasks'
import './style.css'

const TASK_MS = 180_000
const SKIP_MS = 120_000

const app = document.getElementById('app')!
const goal = document.querySelector<HTMLElement>('.goal')!
const skip = goal.querySelector<HTMLButtonElement>('.skip')!
const stuck = document.getElementById('stuck') as HTMLButtonElement

const shuffle = <T>(a: T[]) => {
  const b = a.slice()
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j]!, b[i]!]
  }
  return b
}

function device() {
  const coarse = matchMedia('(pointer: coarse)').matches
  const fine = matchMedia('(any-pointer: fine)').matches
  const w = innerWidth
  return {
    device_class: w < 600 ? 'phone' : coarse && w < 1100 ? 'tablet' : 'desktop',
    pointer_type: coarse && fine ? 'mixed' : coarse ? 'coarse' : 'fine',
    viewport_w: Math.max(100, w),
    viewport_h: Math.max(100, innerHeight),
  }
}

// ---------------- screens ----------------

function consent() {
  app.innerHTML = `<section class="prose">
    <h1>Help us make checkouts less frustrating</h1>
    <p>You will do six short tasks in a fake online shop. Some tasks contain a deliberate obstacle.
    There is no right or wrong way to behave — just do what you would normally do.</p>
    <p><b>What we record:</b> how the pointer or finger moves, where and when you press, scrolling,
    which <i>kind</i> of key you press (for example "a letter" or "backspace", never which one), and
    your answers to a short rating question after each task.</p>
    <p><b>What we never record:</b> what you type, your name, email, IP address, or screenshots.</p>
    <p>Your data is stored under a random id that is shown at the end. Keep it if you might want your
    data deleted. Data is kept for [TBD by project owner] and used only to improve the Unstuck
    open-source library. You can stop at any time by closing the page.</p>
    <label class="check"><input type="checkbox" id="ok"> I am 18 or older and agree to take part.</label>
    <button type="button" id="go" class="primary" disabled>Continue</button></section>`
  const ok = app.querySelector<HTMLInputElement>('#ok')!
  const go = app.querySelector<HTMLButtonElement>('#go')!
  ok.addEventListener('change', () => (go.disabled = !ok.checked))
  go.addEventListener('click', deviceCheck)
}

function deviceCheck() {
  const d = device()
  app.innerHTML = `<section class="prose"><h1>Device check</h1>
    <p>We detected: <b>${d.device_class}</b>, <b>${d.pointer_type === 'coarse' ? 'touch' : d.pointer_type === 'fine' ? 'mouse or trackpad' : 'touch and mouse'}</b>,
    window ${d.viewport_w} × ${d.viewport_h}.</p>
    ${d.viewport_w < 320 ? '<p class="error">Your window is very narrow. Please widen it if you can.</p>' : ''}
    <p>Please keep this window at its current size during the study.</p>
    <p class="error" id="err" hidden></p>
    <button type="button" id="go" class="primary">Start the tasks</button></section>`
  const go = app.querySelector<HTMLButtonElement>('#go')!
  go.addEventListener('click', async () => {
    go.disabled = true
    go.textContent = 'Connecting…'
    try {
      const order = shuffle(TASKS.map((t) => t.id))
      const p = await createParticipant({ ...d, order })
      run(p.id, p.assignment)
    } catch {
      const err = app.querySelector<HTMLElement>('#err')!
      err.hidden = false
      err.textContent = `Could not reach the study server (${API}). Please try again in a minute.`
      go.disabled = false
      go.textContent = 'Try again'
    }
  })
}

// ---------------- task loop ----------------

function run(pid: string, a: Assignment) {
  const u: LabUnstuck = createLabUnstuck({ endpoint: API, participantId: pid })
  u.start()
  const tasks = a.order.map((id) => TASKS.find((t) => t.id === id)!).filter(Boolean)
  let i = 0
  const next = () => {
    if (i >= tasks.length) return finish(pid, u)
    const task = tasks[i]!
    runTask(pid, u, task, a.versions[task.id] ?? 'clean', i, tasks.length, () => {
      i++
      next()
    })
  }
  next()
}

function runTask(
  pid: string,
  u: LabUnstuck,
  task: Task,
  version: 'friction' | 'clean',
  index: number,
  total: number,
  then: () => void,
) {
  const friction = version === 'friction'
  const t0 = performance.now()
  const cleanups: (() => void)[] = []
  let onAt = false
  let offAt = false
  let ended = false
  const mark = (kind: string) => {
    const t = performance.now()
    u.mark(kind, { task: task.id })
    void label(pid, task.id, kind, t)
  }

  u.setTask(task.id)
  goal.hidden = false
  goal.querySelector('.goal-n')!.textContent = `Task ${index + 1} of ${total}`
  goal.querySelector('.goal-text')!.textContent = task.goal
  skip.hidden = true
  stuck.hidden = false
  mark('task_start')

  const onStuck = () => mark('stuck')
  stuck.addEventListener('click', onStuck)
  const onSkip = () => end(false, true)
  skip.addEventListener('click', onSkip)
  const tSkip = setTimeout(() => (skip.hidden = false), SKIP_MS)
  const tOut = setTimeout(() => end(false, true), TASK_MS)

  function end(completed: boolean, skipped = false) {
    if (ended) return
    ended = true
    const duration = Math.round(performance.now() - t0)
    mark(skipped ? 'task_skipped' : 'task_end')
    cleanups.forEach((f) => f())
    clearTimeout(tSkip)
    clearTimeout(tOut)
    stuck.removeEventListener('click', onStuck)
    skip.removeEventListener('click', onSkip)
    goal.hidden = true
    stuck.hidden = true
    seq((score) => {
      void result({
        participant_id: pid,
        task_id: task.id,
        variant: version,
        completed,
        duration_ms: duration,
        seq_score: score,
      })
      void u.flush()
      then()
    })
  }

  task.run({
    root: app,
    friction,
    on() {
      if (onAt) return
      onAt = true
      mark(friction ? 'friction_on' : 'clean_on')
    },
    off() {
      if (offAt || !onAt) return
      offAt = true
      mark(friction ? 'friction_off' : 'clean_off')
    },
    step: (n) => u.step(`${task.id}:${n}`),
    progress: () => u.progress(),
    done: (completed) => end(completed),
    later: (fn) => cleanups.push(fn),
  })
  window.scrollTo(0, 0)
}

/** Single Ease Question, 1–7. */
function seq(then: (score: number | null) => void) {
  app.innerHTML = `<section class="prose" data-unstuck-ignore><h1>Overall, how difficult or easy was this task?</h1>
    <div class="seq" role="radiogroup" aria-label="1 very difficult, 7 very easy">
      ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join('')}
    </div><div class="seq-ends"><span>Very difficult</span><span>Very easy</span></div></section>`
  app.querySelector('.seq')!.addEventListener('click', (e) => {
    const n = Number((e.target as HTMLElement).dataset.n)
    if (n) then(n)
  })
}

function finish(pid: string, u: LabUnstuck) {
  u.stop()
  app.innerHTML = `<section class="prose"><h1>Thank you!</h1>
    <p>Your participant id is:</p><p class="pid"><code>${pid}</code></p>
    <p>Keep this id if you might want your data deleted later.</p>
    <p id="pending" class="muted"></p>
    <button type="button" id="del" class="secondary">Delete my data now</button>
    <p id="msg" class="muted"></p></section>`
  const pending = app.querySelector<HTMLElement>('#pending')!
  const tick = setInterval(() => {
    const n = u.pending()
    pending.textContent = n ? `Uploading… (${n} events left)` : 'All data uploaded.'
    if (n) void u.flush(true)
    else clearInterval(tick)
  }, 1000)
  app.querySelector('#del')!.addEventListener('click', async () => {
    const msg = app.querySelector<HTMLElement>('#msg')!
    const r = await deleteParticipant(pid).catch(() => null)
    msg.textContent =
      r?.status === 204
        ? 'Your data has been deleted.'
        : 'Could not delete right now. Please try again.'
  })
}

consent()
