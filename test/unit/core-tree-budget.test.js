import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryTaskRepository, MockExecutor, Scheduler } from '../../src/core/index.js'

function spec(id, sessionId) {
  return {
    id, sessionId, objective: id, completionCriteria: [], timeoutMs: null,
    budget: { reserve: 10, limit: null, unit: 'tokens' }, retry: { maxAttempts: 3 },
  }
}

test('tree budgets are isolated, unlimited by default, and hot updates affect live settlement', async () => {
  const executor = new MockExecutor()
  const budgets = { 'tree-a': 10, 'tree-b': null }
  const scheduler = new Scheduler({
    repository: new MemoryTaskRepository(), executor, autoStart: true,
    limits: { budget: { unit: 'tokens', limit: null } },
    treeBudget: sessionId => budgets[sessionId],
  })

  await scheduler.createTask(spec('a1', 'tree-a'))
  await executor.waitForStart('a1')
  executor.complete('a1', { summary: 'Over tree A', data: {}, artifacts: [], usage: { amount: 20 } })
  await scheduler.whenIdle()
  const failedA = await scheduler.getTask('a1')
  assert.equal(failedA.status, 'failed', JSON.stringify(failedA))
  assert.equal(failedA.error.details.treeBudget.limit, 10)

  await scheduler.createTask(spec('b1', 'tree-b'))
  await executor.waitForStart('b1')
  budgets['tree-b'] = 50
  executor.complete('b1', { summary: 'Changed while running', data: {}, artifacts: [], usage: { amount: 1000 } })
  await scheduler.whenIdle()
  assert.equal((await scheduler.getTask('b1')).status, 'failed')

  budgets['tree-b'] = null
  await scheduler.retry('b1')
  await executor.waitForStart('b1')
  executor.complete('b1', { summary: 'Unlimited after hot update', data: {}, artifacts: [], usage: { amount: 1000 } })
  await scheduler.whenIdle()
  assert.equal((await scheduler.getTask('b1')).status, 'succeeded')

  budgets['tree-a'] = null
  await scheduler.createTask(spec('a2', 'tree-a'))
  await executor.waitForStart('a2')
  executor.complete('a2', { summary: 'Independent tree A', data: {}, artifacts: [], usage: { amount: 5000 } })
  await scheduler.whenIdle()
  assert.equal((await scheduler.getTask('a2')).status, 'succeeded')
})
