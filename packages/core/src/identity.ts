const cache = new WeakMap<Element, string>()

/**
 * Element identity: `data-unstuck-id` if present, else a short structural hash of
 * tag + role + sibling position for up to 12 ancestors. Never uses text content.
 */
export function idOf(el: Element): string {
  const own = el.getAttribute('data-unstuck-id')
  if (own) return own
  let id = cache.get(el)
  if (id) return id
  let s = ''
  let n: Element | null = el
  for (let d = 0; n && d < 12; d++) {
    const p: Element | null = n.parentElement
    s +=
      n.tagName +
      (n.getAttribute('role') ?? '') +
      (p ? Array.prototype.indexOf.call(p.children, n) : 0) +
      '/'
    n = p
  }
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  id = (h >>> 0).toString(36)
  cache.set(el, id)
  return id
}
