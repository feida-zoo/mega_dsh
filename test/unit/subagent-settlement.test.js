import test from 'node:test'
import assert from 'node:assert/strict'
import { SubagentExecutor } from '../../src/host/subagent-executor.js'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('settlement tracks pending startActivation and filters unrelated trees', async () => {
  const starting = deferred()
  const result = deferred()
  const parent = { id: 'root' }
  const ctx = { subagents: { startActivation: () => starting.promise } }
  const host = {
    config: { maxDepth: 2 },
    resolveParentAgent: async () => parent,
    scheduler: { getTask: async () => null },
    roleAgentOptions: () => undefined,
    bindExecution() {}, unbindExecution() {}, logError() {},
  }
  const executor = new SubagentExecutor(ctx, host)
  const task = {
    id: 'task-pending', sessionId: 'root', role: 'worker', container: false,
    objective: 'Pending start', input: null, completionCriteria: [], dependsOn: [], metadata: { parentAgentId: 'root' },
  }
  const executing = executor.execute({ task, executionId: 'pending-execution', attempt: 1, signal: new AbortController().signal })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(executor.pendingStarts.has('pending-execution'), true)
  await executor.whenSettled(['unrelated-tree-execution'])

  let settled = false
  const waiting = executor.whenSettled(['pending-execution']).then(() => { settled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  starting.resolve({
    result: result.promise,
    dispose: async () => {},
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  result.resolve({
    stopReason: 'completed', output: [],
    structured: { summary: 'done', evidence: [], artifacts: [], unresolved: [], error: '' },
  })
  await waiting
  assert.equal(settled, true)
  assert.equal((await executing).summary, 'done')
})

function settlementHost(parent = { id: 'root' }, errors = []) {
  return {
    config: { maxDepth: 2 },
    resolveParentAgent: async () => parent,
    scheduler: { getTask: async () => null },
    roleAgentOptions: () => undefined,
    bindExecution() {}, unbindExecution() {},
    logError: (_scope, error) => errors.push(error),
  }
}

const workerTask = {
  id: 'task-worker', sessionId: 'root', role: 'worker', container: false,
  objective: 'Worker', input: null, completionCriteria: [], dependsOn: [], metadata: {},
}

const adminTask = { ...workerTask, id: 'task-admin', role: 'admin', objective: 'Admin' }

test('an abort between publication and assignment disposes the published Activation', async () => {
  const starting = deferred()
  const disposed = []
  const controller = new AbortController()
  const executor = new SubagentExecutor(
    { subagents: { startActivation: () => starting.promise } },
    settlementHost(),
  )
  const executing = executor.execute({
    task: workerTask, executionId: 'aborted-start', attempt: 1, signal: controller.signal,
  })
  await new Promise(resolve => setImmediate(resolve))
  controller.abort({ code: 'task_cancelled', message: 'Cancelled before assignment' })
  starting.resolve({ result: new Promise(() => {}), dispose: async () => disposed.push('activation') })
  await assert.rejects(executing, error => error.code === 'task_cancelled' && error.retryable === false)
  assert.deepEqual(disposed, ['activation'])
  assert.equal(executor.settlements.size, 0)
  await executor.whenSettled(['aborted-start'])
})

test('descendant disposal aborts pending starts with a non-retryable parent_closed failure', async () => {
  const executor = new SubagentExecutor({}, settlementHost())
  const pending = deferred()
  const controller = new AbortController()
  executor.pendingStarts.set('pending-child', {
    executionId: 'pending-child', childId: 'mega-child', parent: { id: 'admin' }, controller,
    promise: pending.promise,
  })
  const cleaning = executor.disposeDescendants('admin', { code: 'parent_closed', message: 'The Mega Admin execution ended' })
  pending.reject(new Error('publication aborted'))
  await cleaning
  const reason = controller.signal.reason
  assert.ok(reason instanceof Error)
  assert.equal(reason.code, 'parent_closed')
  assert.equal(reason.retryable, false, 'a closed parent must never be retried against')
})

test('whenSettled waits for Admin descendant disposal, not just the native result', async () => {
  const disposalStarted = deferred()
  const disposalDone = deferred()
  const activation = {
    result: Promise.resolve({ stopReason: 'completed', output: [], structured: { summary: 'done' } }),
    dispose: async () => {},
  }
  const executor = new SubagentExecutor({ subagents: { startActivation: async () => activation } }, settlementHost())
  executor.disposeDescendants = async () => {
    disposalStarted.resolve()
    await disposalDone.promise
  }
  const executing = executor.execute({
    task: adminTask, executionId: 'admin-exec', attempt: 1, signal: new AbortController().signal,
  })
  await disposalStarted.promise
  let settled = false
  const waiting = executor.whenSettled(['admin-exec']).then(() => { settled = true })
  // Drain several event-loop turns: a settlement that only crossed one
  // `setImmediate` would already have resolved here.
  for (let turn = 0; turn < 5; turn += 1) await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false, 'the native result alone does not mean the Admin settled')
  disposalDone.resolve()
  await waiting
  assert.equal(settled, true)
  assert.equal((await executing).summary, 'done')
})

test('Admin cleanup disposes only its own native generation, including pending starts', async () => {
  const errors = []
  const executor = new SubagentExecutor({}, { logError: (_scope, error) => errors.push(error) })
  const disposed = []
  const oldParent = { id: 'mega-old-admin' }
  const newParent = { id: 'mega-new-admin' }
  const oldController = new AbortController()
  const newController = new AbortController()
  const pendingController = new AbortController()
  const pending = deferred()
  executor.activations.set('old-worker', {
    executionId: 'old-worker', childId: 'mega-old-worker', parent: oldParent, controller: oldController,
    activation: { dispose: async () => { disposed.push('old-worker') } },
  })
  executor.activations.set('new-worker', {
    executionId: 'new-worker', childId: 'mega-new-worker', parent: newParent, controller: newController,
    activation: { dispose: async () => { disposed.push('new-worker') } },
  })
  executor.pendingStarts.set('old-pending', {
    executionId: 'old-pending', childId: 'mega-old-pending', parent: oldParent,
    controller: pendingController, promise: pending.promise,
  })

  const cleaning = executor.disposeDescendants(oldParent.id, { code: 'parent_closed' })
  pending.reject(new Error('Publication aborted'))
  await cleaning
  assert.equal(oldController.signal.aborted, true)
  assert.equal(pendingController.signal.aborted, true)
  assert.equal(newController.signal.aborted, false)
  assert.deepEqual(disposed, ['old-worker'])
  assert.deepEqual(errors, [])
})
