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
