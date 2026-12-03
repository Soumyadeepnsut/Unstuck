import type { MarkData } from './types'

export type KeyCat = 'char' | 'backspace' | 'delete' | 'enter' | 'tab' | 'nav'

/**
 * Compact event kinds.
 * mv pointer move · dn press · dis press on disabled control · dead press with no response ·
 * empty press on non-interactive element · sc scroll · key key category · fo focus ·
 * inv field validity (v: 1 rejected, 0 cleared) · vis visibility (v: 1 visible) ·
 * out/in pointer left/entered window · rs resize · zm zoom (v: scale) · step · prog progress ·
 * mark lab label · open section opened · opt option selected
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
  return {
    push(e: Ev) {
      a.push(e)
      if (a.length > cap + 256) a = a.slice(-cap)
    },
    prune(now: number) {
      let i = 0
      while (i < a.length && a[i]!.t < now - spanMs) i++
      if (i) a = a.slice(i)
      if (a.length > cap) a = a.slice(-cap)
    },
    all: () => a.slice(),
    size: () => a.length,
  }
}

export type Ring = ReturnType<typeof createRing>
