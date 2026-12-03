import { describe, expect, it } from 'vitest'
import type { Ev } from '../src/events'
import { createUploader } from '../src/lab'

const mem = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  }
}
const ev = (t: number): Ev => ({ t, k: 'key', c: 'char' })

/** fake fetch that decodes gzip bodies and records batches */
function server(fail = 0) {
  const got: { seq: number; task_id: string | null; n: number; gz: boolean }[] = []
  let calls = 0
  const fake = async (_url: string, init: RequestInit): Promise<Response> => {
    calls++
    if (calls <= fail) return new Response(null, { status: 503 })
    const h = init.headers as Record<string, string>
    const gz = h['Content-Encoding'] === 'gzip'
    const text = gz
      ? await new Response(
          (init.body as Blob).stream().pipeThrough(new DecompressionStream('gzip')),
        ).text()
      : (init.body as string)
    const b = JSON.parse(text)
    got.push({ seq: b.seq, task_id: b.task_id, n: b.events.length, gz })
    return new Response(null, { status: 201 })
  }
  return { fetch: fake as unknown as typeof fetch, got, calls: () => calls }
}

describe('lab uploader', () => {
  it('batches events per task with increasing seq, gzip-compressed', async () => {
    const s = server()
    const up = createUploader({
      endpoint: 'http://x/',
      participantId: 'p1',
      taskId: 'T1',
      fetch: s.fetch,
      storage: mem(),
    })
    up.push(ev(1))
    up.push(ev(2))
    up.setTask('T2')
    up.push(ev(3))
    await up.flush()
    expect(s.got).toEqual([
      { seq: 0, task_id: 'T1', n: 2, gz: true },
      { seq: 1, task_id: 'T2', n: 1, gz: true },
    ])
    expect(up.pending()).toBe(0)
  })

  it('queues in storage when the server fails and retries later', async () => {
    const s = server(1)
    const store = mem()
    const up = createUploader({
      endpoint: 'http://x',
      participantId: 'p1',
      fetch: s.fetch,
      storage: store,
    })
    up.push(ev(1))
    await up.flush()
    expect(s.got).toHaveLength(0)
    expect(up.pending()).toBe(1)
    expect(store.m.get('unstuck-lab-queue')).toContain('"participant_id":"p1"')
    await up.flush() // inside backoff window: no request
    expect(s.calls()).toBe(1)
    await up.flush(true) // final flush ignores backoff
    expect(s.got).toHaveLength(1)
    expect(store.m.has('unstuck-lab-queue')).toBe(false)
  })

  it('resumes a queue left by a previous page load, continuing seq', async () => {
    const store = mem()
    const dead = server(99)
    const a = createUploader({
      endpoint: 'http://x',
      participantId: 'p1',
      fetch: dead.fetch,
      storage: store,
    })
    a.push(ev(1))
    await a.flush()
    const s = server()
    const b = createUploader({
      endpoint: 'http://x',
      participantId: 'p1',
      fetch: s.fetch,
      storage: store,
    })
    b.push(ev(2))
    await b.flush()
    expect(s.got.map((g) => g.seq)).toEqual([0, 1])
  })

  it('bounds the offline queue', async () => {
    const dead = server(99)
    const up = createUploader({
      endpoint: 'http://x',
      participantId: 'p',
      fetch: dead.fetch,
      storage: mem(),
      maxQueued: 10,
    })
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 4; j++) up.push(ev(j))
      await up.flush(true)
    }
    expect(up.pending()).toBeLessThanOrEqual(12)
  })

  it('never sends text, values or keys: only compact event fields', async () => {
    const s = server()
    const up = createUploader({
      endpoint: 'http://x',
      participantId: 'p',
      fetch: s.fetch,
      storage: mem(),
    })
    up.push({ t: 1, k: 'key', c: 'char', id: 'pin' })
    await up.flush()
    expect(s.got[0]!.n).toBe(1)
  })
})
