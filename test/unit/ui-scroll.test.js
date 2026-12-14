import test from 'node:test'
import assert from 'node:assert/strict'
import { findScroller, scrollToTop } from '../../src/ui/scroll.js'

function recorder() {
  const calls = []
  return {
    calls,
    scrollTo(options) { calls.push(['scrollTo', options]) },
    scrollIntoView(options) { calls.push(['scrollIntoView', options]) },
  }
}

test('the scroller is the nearest ancestor that scrolls, whatever box that is', () => {
  const scroller = { overflow: 'auto', parentElement: { overflow: 'hidden', parentElement: null } }
  const board = { overflow: 'visible', parentElement: { overflow: 'visible', parentElement: scroller } }
  const view = { getComputedStyle: element => ({ overflowY: element.overflow }) }

  assert.equal(findScroller(board, view), scroller)
  assert.equal(findScroller({ parentElement: null }, view), null, 'a detached board falls back to the viewport')
  assert.equal(findScroller(board, {}), null, 'a view without computed styles never guesses')
})

test('returning to the top resets the board itself and the box that scrolls it', () => {
  const board = recorder()
  scrollToTop(board)
  assert.deepEqual(board.calls, [
    ['scrollTo', { top: 0, behavior: 'instant' }],
    ['scrollIntoView', { block: 'start', behavior: 'instant' }],
  ])

  const partial = { scrollTo: () => {} }
  assert.doesNotThrow(() => scrollToTop(partial), 'a box that cannot be scrolled into view is left alone')
  assert.doesNotThrow(() => scrollToTop(null))
})
