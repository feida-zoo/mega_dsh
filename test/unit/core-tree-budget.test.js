import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryTaskRepository, MockExecutor, Scheduler } from '../../src/core/index.js'

function spec(id, sessionId) {
  return {
    id, sessionId, objective: id, completionCriteria: [], timeoutMs: null,
    budget: { reserve: 10, limit: null, unit: 'tokens' }, retry: { maxAttempts: 3 },
  }
}

test('tree budgets gate admission while a completed execution keeps its result', async () => {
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
  const completed = await scheduler.getTask('a1')
  assert.equal(completed.status, 'succeeded', JSON.stringify(completed))
  assert.equal(completed.result.summary, 'Over tree A')
  assert.equal(completed.budget.overrun.scope, 'tree')
  assert.equal(completed.budget.overrun.limit, 10)

  // The tree is over its limit, so no further execution may start there.
  await scheduler.createTask(spec('a2', 'tree-a'))
  await scheduler.whenIdle()
  const rejected = await scheduler.getTask('a2')
  assert.equal(rejected.status, 'failed')
  assert.equal(rejected.error.code, 'budget_exhausted')
  assert.equal(executor.starts.filter(start => start.taskId === 'a2').length, 0)

  // Independent trees keep their own budget.
  budgets['tree-b'] = 50
  await scheduler.createTask(spec('b1', 'tree-b'))
  await executor.waitForStart('b1')
  executor.complete('b1', { summary: 'Isolated tree B', data: {}, artifacts: [], usage: { amount: 1000 } })
  await scheduler.whenIdle()
  const isolated = await scheduler.getTask('b1')
  assert.equal(isolated.status, 'succeeded')
  assert.equal(isolated.budget.overrun.scope, 'tree')
  assert.equal(isolated.budget.overrun.limit, 50)
})

test('sequential Boss objectives have independent budget scopes', async () => {
  const executor = new MockExecutor()
  const limits = new Map()
  const requestedScopes = []
  const scheduler = new Scheduler({
    repository: new MemoryTaskRepository(), executor, autoStart: true,
    limits: { budget: { unit: 'tokens', limit: null } },
    treeBudget: rootId => { requestedScopes.push(rootId); return limits.get(rootId) ?? null },
  })
  const boss = id => ({
    ...spec(id, 'shared-session'), role: 'boss', container: true, depth: 0,
    budget: { reserve: 0, limit: null, unit: 'tokens' },
  })
  const first = await scheduler.createTask(boss('boss:first'))
  const second = await scheduler.createTask(boss('boss:second'))
  limits.set(first.id, 10)

  await scheduler.addSubtasks(first.id, [spec('first-work', 'shared-session')])
  await executor.waitForStart('first-work')
  executor.complete('first-work', { summary: 'First objective', data: {}, artifacts: [], usage: { amount: 20 } })
  await scheduler.whenIdle()
  assert.equal((await scheduler.getTask('first-work')).budget.overrun.limit, 10)

  await scheduler.addSubtasks(second.id, [spec('second-work', 'shared-session')])
  await executor.waitForStart('second-work')
  executor.complete('second-work', { summary: 'Second objective', data: {}, artifacts: [], usage: { amount: 1000 } })
  await scheduler.whenIdle()
  const secondWork = await scheduler.getTask('second-work')
  assert.equal(secondWork.status, 'succeeded')
  assert.equal(secondWork.budget.overrun, null, 'the second objective does not inherit the first tree usage or override')
  assert.ok(requestedScopes.includes(first.id) && requestedScopes.includes(second.id))
})

test('raising a tree budget admits new work without silently retrying failures', async () => {
  const executor = new MockExecutor()
  const budgets = { 'tree-c': null }
  const scheduler = new Scheduler({
    repository: new MemoryTaskRepository(), executor, autoStart: true,
    limits: { budget: { unit: 'tokens', limit: null } },
    treeBudget: sessionId => budgets[sessionId],
  })

  await scheduler.createTask(spec('c1', 'tree-c'))
  await executor.waitForStart('c1')
  // A limit lowered mid-execution cannot rewrite the already valid result.
  budgets['tree-c'] = 5
  executor.complete('c1', { summary: 'Changed while running', data: {}, artifacts: [], usage: { amount: 1000 } })
  await scheduler.whenIdle()
  const live = await scheduler.getTask('c1')
  assert.equal(live.status, 'succeeded')
  assert.equal(live.budget.overrun.limit, 5)

  await scheduler.createTask(spec('c2', 'tree-c'))
  await scheduler.whenIdle()
  assert.equal((await scheduler.getTask('c2')).error.code, 'budget_exhausted')

  budgets['tree-c'] = null
  await scheduler.retry('c2')
  await executor.waitForStart('c2')
  executor.complete('c2', { summary: 'Unlimited after hot update', data: {}, artifacts: [], usage: { amount: 5000 } })
  await scheduler.whenIdle()
  const retried = await scheduler.getTask('c2')
  assert.equal(retried.status, 'succeeded')
  assert.equal(retried.budget.overrun, null)
})
