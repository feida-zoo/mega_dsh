/**
 * Scroll helpers for the board. The global board scrolls itself, while DSH's
 * own view area scrolls a Session's Mega view, so each helper starts at the
 * board element and works outward instead of assuming which box scrolls.
 */

/** The nearest ancestor that scrolls the given element, or null for the viewport. */
export function findScroller(node, view = globalThis) {
  for (let current = node?.parentElement ?? null; current; current = current.parentElement) {
    const overflow = view.getComputedStyle?.(current)?.overflowY
    if (overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay') return current
  }
  return null
}

/** Back to the very top of the board, whichever box scrolls it. */
export function scrollToTop(node) {
  if (!node) return
  node.scrollTo?.({ top: 0, behavior: 'instant' })
  node.scrollIntoView?.({ block: 'start', behavior: 'instant' })
}
