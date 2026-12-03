/**
 * unstuck/lab — study-mode event streaming. Kept out of the core bundle.
 *
 * Events are batched every 5 s and on visibilitychange(hidden)/pagehide, gzip-compressed where
 * CompressionStream exists, and queued in localStorage when offline or when the server is
 * cold-starting, then retried with exponential backoff. Only the compact events defined in
 * docs/PRIVACY.md are sent, under a random participant id; never names, emails or values.
 */
import type { Ev } from './events'
import type { Options, Unstuck } from './types'
import { createUnstuck } from './unstuck'

export type UploaderOptions = {
  endpoint: string
  participantId: string
  /** current task id; can be changed with setTask() */
  taskId?: string
  flushMs?: number
  /** max events kept in the offline queue (oldest batches dropped first) */
  maxQueued?: number
  /** injectable for tests */
  fetch?: typeof fetch
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
}

export type LabOptions = Omit<Options, 'mode' | 'tap' | 'endpoint'> & UploaderOptions

export type Batch = { participant_id: string; task_id: string | null; seq: number; events: Ev[] }

export type LabUnstuck = Unstuck & {
  setTask(taskId: string | null): void
  flush(final?: boolean): Promise<void>
  pending(): number
}

const KEY = 'unstuck-lab-queue'

async function gzip(body: string): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined') return null
  const s = new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Response(s).blob()
}

/** A batching, retrying uploader; independent of the DOM so it can be unit-tested. */
export function createUploader(o: UploaderOptions) {
  const f = o.fetch ?? globalThis.fetch.bind(globalThis)
  const store =
    o.storage === undefined
      ? typeof localStorage !== 'undefined'
        ? localStorage
        : null
      : o.storage
  const url = o.endpoint.replace(/\/$/, '') + '/lab/events'
  const max = o.maxQueued ?? 50_000
  let buf: Ev[] = []
  let task: string | null = o.taskId ?? null
  let seq = 0
  let queue: Batch[] = []
  try {
    queue = JSON.parse(store?.getItem(KEY) ?? '[]')
    seq = queue.reduce((m, b) => Math.max(m, b.seq + 1), 0)
  } catch {
    queue = []
  }
  let backoff = 0
  let retryAt = 0
  let sending = false

  const save = () => {
    try {
      let n = queue.reduce((a, b) => a + b.events.length, 0)
      while (n > max && queue.length > 1) n -= queue.shift()!.events.length
      if (queue.length) store?.setItem(KEY, JSON.stringify(queue))
      else store?.removeItem(KEY)
    } catch {
      /* storage full or unavailable: keep in memory */
    }
  }

  const cut = () => {
    if (!buf.length) return
    queue.push({ participant_id: o.participantId, task_id: task, seq: seq++, events: buf })
    buf = []
    save()
  }

  async function send(b: Batch, final: boolean) {
    const body = JSON.stringify(b)
    if (final && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      // beacons cannot set headers: send uncompressed text/plain (a CORS-safelisted type)
      if (navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return true
    }
    const z = await gzip(body)
    const r = await f(url, {
      method: 'POST',
      body: z ?? body,
      headers: z
        ? { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }
        : { 'Content-Type': 'application/json' },
      keepalive: final,
    })
    if (r.status === 409) return true // duplicate seq: already stored
    return r.ok
  }

  async function flush(final = false) {
    cut()
    if (sending || !queue.length || (!final && Date.now() < retryAt)) return
    sending = true
    try {
      while (queue.length) {
        if (!(await send(queue[0]!, final))) throw new Error('upload failed')
        queue.shift()
        save()
      }
      backoff = 0
    } catch {
      backoff = Math.min(60_000, backoff ? backoff * 2 : 2_000)
      retryAt = Date.now() + backoff
    } finally {
      sending = false
    }
  }

  return {
    push: (e: Ev) => buf.push(e),
    setTask(t: string | null) {
      cut()
      task = t
    },
    flush,
    pending: () => buf.length + queue.reduce((a, b) => a + b.events.length, 0),
  }
}

/** createUnstuck in lab mode: streams every compact event to `endpoint`. */
export function createLabUnstuck(opts: LabOptions): LabUnstuck {
  const up = createUploader(opts)
  const u = createUnstuck({ ...opts, mode: 'lab', tap: up.push })
  let timer: ReturnType<typeof setInterval> | undefined
  const final = () => void up.flush(true)
  const onVis = () => document.visibilityState === 'hidden' && final()
  return {
    ...u,
    start() {
      u.start()
      timer ??= setInterval(() => void up.flush(), opts.flushMs ?? 5000)
      document.addEventListener('visibilitychange', onVis)
      addEventListener('pagehide', final)
    },
    stop() {
      u.stop()
      clearInterval(timer)
      timer = undefined
      document.removeEventListener('visibilitychange', onVis)
      removeEventListener('pagehide', final)
      final()
    },
    setTask: up.setTask,
    flush: up.flush,
    pending: up.pending,
  }
}
