/** Thin client for the study backend. Lab events go through unstuck/lab; these are the rest. */
/** Built site is served by the API itself (same origin, under /api); dev talks to localhost:8000. */
export const API =
  (import.meta.env.VITE_API_URL as string | undefined) ??
  (import.meta.env.PROD ? `${location.origin}/api` : 'http://localhost:8000')

export type Versions = Record<string, 'friction' | 'clean'>
export type Assignment = { order: string[]; versions: Versions; pattern?: number }

async function post(path: string, body: unknown, retries = 3): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(API + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true,
      })
      if (r.ok || r.status < 500 || i >= retries) return r
    } catch (e) {
      if (i >= retries) throw e
    }
    // free-tier servers cold-start: back off and retry
    await new Promise((res) => setTimeout(res, 1500 * 2 ** i))
  }
}

export async function createParticipant(info: {
  device_class: string
  pointer_type: string
  viewport_w: number
  viewport_h: number
  order: string[]
}): Promise<{ id: string; assignment: Assignment }> {
  const { order, ...rest } = info
  const r = await post('/lab/participants', { ...rest, assignment: { order } }, 5)
  if (!r.ok) throw new Error(`participant: ${r.status}`)
  return r.json()
}

export const label = (participant_id: string, task_id: string, kind: string, t_ms: number) =>
  post('/lab/labels', { participant_id, task_id, kind, t_ms }).catch(() => undefined)

export const result = (r: {
  participant_id: string
  task_id: string
  variant: 'friction' | 'clean'
  completed: boolean
  duration_ms: number
  seq_score: number | null
}) => post('/lab/results', r).catch(() => undefined)

export const deleteParticipant = (id: string) =>
  fetch(`${API}/lab/participants/${id}`, { method: 'DELETE' })
