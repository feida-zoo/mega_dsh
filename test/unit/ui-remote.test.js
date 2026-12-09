import test from 'node:test'
import assert from 'node:assert/strict'
import { createBoardHooks } from '../../src/ui/remote.js'

const frame = { revision: 7, trees: [], bindings: [], settings: {}, capabilities: {}, recovery: {} }
const settle = () => new Promise(resolve => setTimeout(resolve, 20))

function fakeReact() {
  const states = []
  const cleanups = []
  let index = 0
  return {
    states,
    cleanups,
    begin() { index = 0 },
    useState(initial) {
      const slot = index++
      if (states.length <= slot) states[slot] = typeof initial === 'function' ? initial() : initial
      return [states[slot], value => { states[slot] = typeof value === 'function' ? value(states[slot]) : value }]
    },
    useEffect(effect) { cleanups.push(effect()) },
    useCallback(callback) { return callback },
    useRef(initial) { return { current: initial } },
  }
}

function fakeRemote({ scoped }) {
  const calls = []
  const invalid = () => ({ code: 'gateway/arguments-invalid', message: 'args fields do not match the descriptor: unexpected "sessionId"' })
  // The mounted client takes one business argument plus the signal; a Host
  // without the scope parameter takes the signal alone.
  const scopeOf = args => args.length >= 2 ? args[0] : undefined
  return {
    calls,
    async snapshot(...args) {
      const scope = scopeOf(args)
      calls.push(['snapshot', scope])
      if (scope !== undefined && !scoped) return { ok: false, error: invalid() }
      return { ok: true, value: frame }
    },
    watch(...args) {
      const scope = scopeOf(args)
      calls.push(['watch', scope])
      const supported = scope === undefined || scoped
      return {
        async *[Symbol.asyncIterator]() {
          if (!supported) throw invalid()
          yield frame
          await new Promise(() => {})
        },
        dispose() { calls.push(['dispose', scope]) },
      }
    },
  }
}

test('the board uses the Session scope when the Host declares it', async t => {
  const React = fakeReact()
  const remote = fakeRemote({ scoped: true })
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(remote, 'session-a')
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(remote.calls, [['watch', 'session-a']])
  assert.equal(React.states[1].connected, true)
  assert.equal(React.states[1].snapshot, frame)
  assert.equal(React.states[1].error, null)
})

test('an older Host without the scope parameter gets the unscoped calls instead of an error', async t => {
  const React = fakeReact()
  const remote = fakeRemote({ scoped: false })
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(remote, 'session-a')
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(remote.calls.filter(call => call[0] === 'watch'), [['watch', 'session-a'], ['watch', undefined]])
  assert.equal(React.states[1].connected, true)
  assert.equal(React.states[1].snapshot, frame)
  assert.equal(React.states[1].error, null)
  for (const cleanup of React.cleanups.splice(0)) cleanup()
  assert.ok(remote.calls.some(call => call[0] === 'dispose' && call[1] === undefined), 'the fallback stream is disposed with the board')
})

test('the global board passes an explicit empty scope, never the signal as the scope', async t => {
  const React = fakeReact()
  const remote = fakeRemote({ scoped: true })
  const seen = []
  const wrapped = { ...remote, watch: (...args) => { seen.push(args.length); return remote.watch(...args) } }
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(wrapped)
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(seen, [2], 'one business argument plus the signal')
  assert.deepEqual(remote.calls, [['watch', undefined]])
  assert.equal(React.states[1].connected, true)
})

test('returning to the board paints the last known snapshot instead of a connecting placeholder', async t => {
  const React = fakeReact()
  const remote = fakeRemote({ scoped: true })
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  const first = useBoardSnapshot(remote, 'session-a')
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  assert.equal(first.loading, true)
  await settle()
  for (const cleanup of React.cleanups.splice(0)) cleanup()

  React.begin()
  const second = useBoardSnapshot(remote, 'session-a')
  assert.equal(second.loading, false)
  assert.equal(second.snapshot, frame)
})
