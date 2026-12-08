import test from 'node:test'
import assert from 'node:assert/strict'
import { SessionModelObserver, resolveRoute, sessionRoute } from '../../src/host/session-models.js'

const tick = () => new Promise(resolve => setImmediate(resolve))

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function session({ context = null, config = null } = {}) {
  return {
    requestContext: () => context,
    requestHeader: () => config === null ? undefined : { config },
  }
}

function observer({ live = {}, query = undefined, ...options } = {}) {
  const changes = []
  const errors = []
  const instance = new SessionModelObserver({
    sessions: { get: id => live[id] },
    query: () => query,
    onChanged: () => changes.push(true),
    onError: (scope, error) => errors.push({ scope, error }),
    ...options,
  })
  return { instance, changes, errors }
}

test('a route is the resolved request context, with the effort of the matching header', () => {
  assert.deepEqual(resolveRoute(
    { provider: 'mock', model: 'mock-task', contextWindow: 1000 },
    { provider: 'mock', model: 'mock-task', reasoningEffort: 'high' },
  ), { provider: 'mock', model: 'mock-task', reasoningEffort: 'high' })
  // A header for another route contributes nothing but its own provider/model.
  assert.deepEqual(resolveRoute(
    { provider: 'mock', model: 'mock-task' },
    { provider: 'mock', model: 'mock-other', reasoningEffort: 'high' },
  ), { provider: 'mock', model: 'mock-task' })
  assert.deepEqual(resolveRoute(null, { provider: 'mock', model: 'mock-boss' }), { provider: 'mock', model: 'mock-boss' })
  assert.equal(resolveRoute(null, null), null)
  assert.equal(resolveRoute({ provider: 'mock' }, { model: 'mock' }), null)
  assert.equal(resolveRoute({ provider: '', model: 'mock' }, null), null)

  assert.deepEqual(sessionRoute(session({
    context: { provider: 'mock', model: 'mock-worker' },
    config: { provider: 'mock', model: 'mock-worker', reasoningEffort: 'max' },
  })), { provider: 'mock', model: 'mock-worker', reasoningEffort: 'max' })
  assert.equal(sessionRoute(session()), null, 'a Session without a model request has no route')
  assert.equal(sessionRoute(undefined), null)
})

test('a live Session is read directly and only a real route change is reported', () => {
  const live = { 'mega-child': session({ context: { provider: 'mock', model: 'mock-a' } }) }
  const { instance, changes } = observer({ live })
  assert.deepEqual(instance.routeOf('mega-child'), { provider: 'mock', model: 'mock-a' })
  assert.equal(instance.refresh('mega-child'), false, 'an unchanged route needs no republication')
  assert.equal(instance.refresh('never-shown'), false, 'a Session the board never showed is ignored')

  live['mega-child'] = session({
    context: { provider: 'mock', model: 'mock-b' },
    config: { provider: 'mock', model: 'mock-b', reasoningEffort: 'low' },
  })
  assert.equal(instance.refresh('mega-child'), true)
  assert.deepEqual(instance.routeOf('mega-child'), { provider: 'mock', model: 'mock-b', reasoningEffort: 'low' })
  assert.equal(changes.length, 0, 'refresh only reports; the owner publishes')
  assert.equal(instance.routeOf(null), null)
})

test('a cold Session is read once through the query service and then cached', async () => {
  const pending = deferred()
  let calls = 0
  const query = {
    inspectSession(id, read) {
      calls += 1
      assert.equal(id, 'mega-cold')
      return pending.promise.then(() => read(session({ context: { provider: 'mock', model: 'mock-cold' } })))
    },
  }
  const { instance, changes, errors } = observer({ query })
  assert.equal(instance.routeOf('mega-cold'), undefined, 'the first read is still unknown')
  assert.equal(instance.routeOf('mega-cold'), undefined)
  assert.equal(calls, 1, 'a pending read is never duplicated')
  assert.equal(changes.length, 0)

  pending.resolve()
  await tick()
  assert.equal(changes.length, 1, 'the owner republishes once the route is known')
  assert.deepEqual(instance.routeOf('mega-cold'), { provider: 'mock', model: 'mock-cold' })
  assert.equal(calls, 1, 'a finished log is never read again')
  assert.deepEqual(errors, [])
})

test('a cold Session that made no model request is cached as having no route', async () => {
  const query = { inspectSession: (id, read) => Promise.resolve(read(session())) }
  const { instance, changes } = observer({ query })
  assert.equal(instance.routeOf('mega-empty'), undefined)
  await tick()
  assert.equal(instance.routeOf('mega-empty'), null)
  assert.equal(changes.length, 1)
})

test('an unreadable Session is not retried, while a transient failure waits before retrying', async () => {
  const attempts = []
  const query = {
    inspectSession(id) {
      attempts.push(id)
      if (attempts.length === 1) return Promise.reject(Object.assign(new Error('missing'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' }))
      if (attempts.length === 2) return Promise.reject(new Error('backend unavailable'))
      return Promise.resolve({ provider: 'mock', model: 'mock-recovered' })
    },
  }
  let now = 1000
  const { instance, errors } = observer({ query, now: () => now, retryDelayMs: 50 })

  assert.equal(instance.routeOf('mega-gone'), undefined)
  await tick()
  assert.equal(instance.routeOf('mega-gone'), null, 'a permanently unreadable Session stays unknown-free')
  assert.equal(instance.routeOf('mega-gone'), null)
  assert.equal(attempts.length, 1, 'a permanent failure is never retried')
  assert.equal(errors.length, 1)

  assert.equal(instance.routeOf('mega-flaky'), undefined)
  await tick()
  assert.equal(instance.routeOf('mega-flaky'), undefined)
  assert.equal(attempts.length, 2, 'a retryable failure waits for its delay')
  now += 50
  assert.equal(instance.routeOf('mega-flaky'), undefined)
  await tick()
  assert.deepEqual(instance.routeOf('mega-flaky'), { provider: 'mock', model: 'mock-recovered' })
  assert.equal(attempts.length, 3)
  assert.equal(errors.length, 2)
})

test('without a query service a cold Session stays unknown instead of failing', () => {
  const { instance, changes, errors } = observer()
  assert.equal(instance.routeOf('mega-cold'), undefined)
  assert.equal(instance.routeOf('mega-cold'), undefined)
  assert.deepEqual(changes, [])
  assert.deepEqual(errors, [])
})

test('cold reads are bounded, and a synchronous query failure is isolated', async () => {
  const pending = new Map()
  const query = {
    inspectSession(id) {
      if (id === 'mega-broken') throw new Error('query rejected synchronously')
      const entry = deferred()
      pending.set(id, entry)
      return entry.promise
    },
  }
  const { instance, errors } = observer({ query, maxParallel: 2 })
  for (const id of ['mega-1', 'mega-2', 'mega-3', 'mega-broken', 'mega-4']) assert.equal(instance.routeOf(id), undefined)
  assert.deepEqual([...pending.keys()], ['mega-1', 'mega-2'], 'only the parallel limit reads at once')
  assert.deepEqual(errors, [])

  pending.get('mega-1').resolve({ provider: 'mock', model: 'mock-1' })
  await tick()
  assert.deepEqual(instance.routeOf('mega-1'), { provider: 'mock', model: 'mock-1' })
  assert.ok(pending.has('mega-3'), 'a freed slot starts the next queued read')

  pending.get('mega-2').resolve({ provider: 'mock', model: 'mock-2' })
  await tick()
  assert.equal(errors.length, 1, 'the synchronous failure is reported like any other')
  assert.ok(pending.has('mega-4'), 'the failed read does not block the queue')
  assert.equal(instance.routeOf('mega-broken'), undefined, 'a failed read waits before it retries')
})

test('disposal aborts pending cold reads and publishes nothing afterwards', async () => {
  const pending = deferred()
  let signal
  const query = {
    inspectSession(id, read, abortSignal) {
      signal = abortSignal
      return pending.promise
    },
  }
  const { instance, changes, errors } = observer({ query })
  assert.equal(instance.routeOf('mega-cold'), undefined)
  instance.dispose()
  assert.equal(signal.aborted, true)
  pending.resolve({ provider: 'mock', model: 'mock-cold' })
  await tick()
  assert.deepEqual(changes, [])
  assert.deepEqual(errors, [])
  assert.equal(instance.routeOf('mega-cold'), undefined, 'a disposed observer starts no new read')
})
