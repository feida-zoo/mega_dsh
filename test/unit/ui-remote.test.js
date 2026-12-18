import test from 'node:test'
import assert from 'node:assert/strict'
import { createBoardHooks } from '../../src/ui/remote.js'

const frame = { revision: 7, trees: [], treeCount: 0, bindings: [], settings: {}, capabilities: {}, recovery: {} }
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

/**
 * The current Client always calls two business arguments plus a signal. A
 * Host with an older cached descriptor rejects the wire fields it does not
 * know, exactly like the live gateway.
 */
function fakeRemote({ scope = true, window = true } = {}) {
  const calls = []
  const disposed = []
  const invalid = field => ({
    code: 'gateway/arguments-invalid',
    message: `args fields do not match the descriptor: unexpected "${field}"`,
  })
  const record = (name, args) => {
    const call = [name, ...args.slice(0, -1)]
    calls.push(call)
    return call
  }
  const validate = args => {
    if (args.length !== 3) {
      throw new Error(`client api: megaBoard expected 2 business argument(s) plus an optional AbortSignal, got ${args.length}`)
    }
    const [sessionId, windowValue] = args
    if (sessionId !== undefined && !scope) return invalid('sessionId')
    if (windowValue !== undefined && !window) return invalid('window')
    return null
  }
  return {
    calls,
    disposed,
    async snapshot(...args) {
      record('snapshot', args)
      const error = validate(args)
      if (error !== null) return { ok: false, error }
      return { ok: true, value: frame }
    },
    watch(...args) {
      const call = record('watch', args)
      return {
        async *[Symbol.asyncIterator]() {
          const error = validate(args)
          if (error !== null) throw error
          yield frame
          await new Promise(() => {})
        },
        dispose() { disposed.push(call) },
      }
    },
  }
}

test('the board subscribes to the Session tree window when the Host supports it', async t => {
  const React = fakeReact()
  const remote = fakeRemote()
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(remote, 'session-a', { history: 3 })
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(remote.calls, [['watch', 'session-a', { history: 3 }]])
  assert.equal(React.states[1].connected, true)
  assert.equal(React.states[1].snapshot, frame)
  assert.equal(React.states[1].error, null)
})

test('the global board asks for the latest tree of each Session', async t => {
  const React = fakeReact()
  const remote = fakeRemote()
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(remote, undefined, { latestPerSession: true })
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(remote.calls, [['watch', undefined, { latestPerSession: true }]])
  assert.equal(React.states[1].connected, true)
})

test('a child conversation asks for the tree containing its Session', async t => {
  const React = fakeReact()
  const remote = fakeRemote()
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(remote, 'boss-session', { memberSession: 'mega-admin' })
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(remote.calls, [['watch', 'boss-session', { memberSession: 'mega-admin' }]])
})

test('the global board passes explicit scope and window holes, never the signal', async t => {
  const React = fakeReact()
  const remote = fakeRemote()
  const seen = []
  const wrapped = { ...remote, watch: (...args) => { seen.push(args); return remote.watch(...args) } }
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(wrapped)
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.equal(seen.length, 1)
  assert.equal(seen[0].length, 3, 'two business arguments plus the signal')
  assert.equal(seen[0][0], undefined)
  assert.equal(seen[0][1], undefined)
  assert.ok(seen[0][2] instanceof AbortSignal, 'the signal stays in the cancellation position')
  assert.deepEqual(remote.calls, [['watch', undefined, undefined]])
  assert.equal(React.states[1].connected, true)
})

test('a Host without the window falls back to the older wire shape', async t => {
  const React = fakeReact()
  const remote = fakeRemote({ window: false })
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(remote, 'session-a', { history: 3 })
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(remote.calls, [
    ['watch', 'session-a', { history: 3 }],
    ['watch', 'session-a', undefined],
  ])
  assert.equal(React.states[1].connected, true)
  assert.equal(React.states[1].snapshot, frame)
  assert.equal(React.states[1].error, null)
  for (const cleanup of React.cleanups.splice(0)) cleanup()
  assert.deepEqual(remote.disposed, [
    ['watch', 'session-a', { history: 3 }],
    ['watch', 'session-a', undefined],
  ], 'both the rejected and the working streams are disposed with the board')
})

test('the oldest Host without the scope gets an empty wire scope instead of an error', async t => {
  const React = fakeReact()
  const remote = fakeRemote({ scope: false, window: false })
  const { useBoardSnapshot } = createBoardHooks(React)
  React.begin()
  useBoardSnapshot(remote, 'session-a', { history: 3 })
  t.after(() => { for (const cleanup of React.cleanups.splice(0)) cleanup() })
  await settle()
  assert.deepEqual(remote.calls, [
    ['watch', 'session-a', { history: 3 }],
    ['watch', 'session-a', undefined],
    ['watch', undefined, undefined],
  ])
  assert.equal(React.states[1].connected, true)
  assert.equal(React.states[1].snapshot, frame)
})

test('returning to the board paints the last known snapshot instead of a connecting placeholder', async t => {
  const React = fakeReact()
  const remote = fakeRemote()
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
