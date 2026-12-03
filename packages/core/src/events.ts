import type { MarkData } from './types'

export type KeyCat = 'char' | 'backspace' | 'delete' | 'enter' | 'tab' | 'nav'

/**
 * Compact event kinds.
 * mv pointer move · dn press · dis press on disabled control · dead press with no response ·
 * empty press on non-interactive element · sc scroll · key key category · fo focus ·
 * inv field validity (v: 1 rejected, 0 cleared) · vis visibility (v: 1 visible) ·
 * out/in pointer left/entered window · rs resize · zm zoom (v: scale) · step · prog progress ·
 * mark lab label · open section opened · opt option selected ·
 * pr primary-control rect (x, y, w, h; no id = no primary visible)
 */
export type Kind =
  | 'mv'
  | 'dn'
  | 'dis'
  | 'dead'
  | 'empty'
  | 'sc'
  | 'key'
  | 'fo'
  | 'inv'
  | 'vis'
  | 'out'
  | 'in'
  | 'rs'
  | 'zm'
  | 'step'
  | 'prog'
  | 'mark'
  | 'open'
  | 'opt'
  | 'pr'

export type Ev = {
  t: number
  k: Kind
  x?: number
  y?: number
  /** element identity: data-unstuck-id or structural hash, never text */
  id?: string
  /** pointer type: f fine (mouse, pen), c coarse (touch) */
  pt?: 'f' | 'c'
  /** press flags: 1 interactive, 2 disabled, 4 primary */
  f?: number
  c?: KeyCat
  v?: number
  w?: number
  h?: number
  /** step / progress / mark name reported by the app */
  n?: string
  /** option group identity */
  g?: string
  /** identity of an opened section that contains this press */
  sec?: string
  d?: MarkData
}

/** Time-bounded, size-capped event buffer (default: last 30 s, at most 8192 events). */
export function createRing(spanMs = 30000, cap = 8192) {
  let a: Ev[] = []
  let head = 0 // index of the oldest live event; compacted in chunks to keep pushes O(1)
  const compact = () => {
    if (a.length - head > cap) head = a.length - cap
    if (head > 1024) {
      a = a.slice(head)
      head = 0
    }
  }
  return {
    push(e: Ev) {
      a.push(e)
      if (a.length - head > cap) compact()
    },
    prune(now: number) {
      while (head < a.length && a[head]!.t < now - spanMs) head++
      compact()
    },
    all: () => a.slice(head),
    size: () => a.length - head,
    /** allocated slots, including not-yet-compacted ones (for memory tests) */
    slots: () => a.length,
  }
}

export type Ring = ReturnType<typeof createRing>
