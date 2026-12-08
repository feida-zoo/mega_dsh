import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryTaskRepository, MockExecutor, Scheduler } from '../../src/core/index.js'

function spec(id, sessionId, extra = {}) {
  return { id, sessionId, objective: id, completionCriteria: [], timeoutMs: null, ...extra }
}

function boss(id, sessionId) {
  return spec(id, sessionId, { role: 'boss', container: true, depth: 0 })
}

function setup({ maxTreeAgents = 2, autoStart = false } = {}) {
  const repository = new MemoryTaskRepository()
  const executor = new MockExecutor()
  const scheduler = new Scheduler({
    repository, executor, autoStart, limits: { maxTreeAgents },
  })
  return { repository, executor, scheduler }
}

/** Resolve once the scheduler has durably reached the expected status. */
function waitForStatus(scheduler, taskId, status) {
  return new Promise((resolve) => {
    const check = async () => {
      try {
        const task = await scheduler.getTask(taskId)
        if (task?.status === status) {
          unsubscribe()
          resolve(task)
        }
      } catch { /* the task may not exist yet */ }
    }
    const unsubscribe = scheduler.onEvent(() => { void check() })
    void check()
  })
}

test('one tree admits live Agents up to its own ceiling and rejects the next expansion', async () => {
  const { scheduler } = setup({ maxTreeAgents: 2 })
  await scheduler.createTask(boss('boss:a', 'session-a'))
  const created = await scheduler.addSubtasks('boss:a', [spec('a1', 'session-a'), spec('a2', 'session-a')])
  assert.deepEqual(created.map(task => task.id), ['a1', 'a2'])

  await assert.rejects(
    scheduler.addSubtasks('boss:a', [spec('a3', 'session-a')]),
    error => error.code === 'agent_limit'
      && error.details.treeId === 'boss:a'
      && error.details.live === 2
      && error.details.requested === 1
      && error.details.limit === 2,
  )
  // The Boss container is not an Agent, so it never occupies one of the two slots.
  assert.equal((await scheduler.getTask('boss:a')).childIds.length, 2)
  await assert.rejects(scheduler.getTask('a3'), error => error.code === 'task_not_found')
})

test('a succeeded, cancelled or terminally failed task frees its slot', async () => {
  const expected = { succeed: 'succeeded', cancel: 'cancelled', fail: 'failed' }
  for (const [settleWith, status] of Object.entries(expected)) {
    const { scheduler, executor } = setup({ maxTreeAgents: 1, autoStart: true })
    await scheduler.createTask(boss('boss:a', 'session-a'))
    await scheduler.addSubtasks('boss:a', [spec('a1', 'session-a', { retry: { maxAttempts: 1 } })])
    await assert.rejects(scheduler.addSubtasks('boss:a', [spec('a2', 'session-a')]), error => error.code === 'agent_limit')

    await executor.waitForStart('a1')
    if (settleWith === 'succeed') executor.complete('a1', { summary: 'a1' })
    else if (settleWith === 'cancel') await scheduler.cancel('a1')
    else executor.fail('a1', new Error('terminal failure'))
    assert.equal((await waitForStatus(scheduler, 'a1', status)).status, status)

    await scheduler.addSubtasks('boss:a', [spec('a2', 'session-a')])
    assert.equal((await scheduler.getTask('boss:a')).childIds.length, 2, settleWith)
  }
})

test('other trees and later objectives of one Session are independent', async () => {
  const { scheduler, executor } = setup({ maxTreeAgents: 1, autoStart: true })
  await scheduler.createTask(boss('boss:a', 'session-a'))
  await scheduler.addSubtasks('boss:a', [spec('a1', 'session-a')])
  await executor.waitForStart('a1')
  await assert.rejects(scheduler.addSubtasks('boss:a', [spec('a2', 'session-a')]), error => error.code === 'agent_limit')

  await scheduler.createTask(boss('boss:b', 'session-b'))
  await scheduler.addSubtasks('boss:b', [spec('b1', 'session-b')])
  await executor.waitForStart('b1')
  await scheduler.createTask(boss('boss:a:2', 'session-a'))
  await scheduler.addSubtasks('boss:a:2', [spec('a-next', 'session-a')])
  await executor.waitForStart('a-next')
  assert.equal(executor.pending.length, 3)
})

test('finished history in other trees cannot block a new objective', async () => {
  const { scheduler, executor } = setup({ maxTreeAgents: 8, autoStart: true })
  await scheduler.createTask(boss('boss:old', 'session-old'))
  for (let index = 0; index < 8; index += 1) {
    await scheduler.addSubtasks('boss:old', [spec(`old-${index}`, 'session-old')])
    await executor.waitForStart(`old-${index}`)
    executor.complete(`old-${index}`, { summary: `old-${index}` })
    await waitForStatus(scheduler, `old-${index}`, 'succeeded')
  }
  // The persisted history stays, but the live count of that tree is zero again.
  assert.equal((await scheduler.listTasks()).length, 9)
  scheduler.setTreeAgentLimit(1)
  await scheduler.createTask(boss('boss:new', 'session-new'))
  await scheduler.addSubtasks('boss:new', [spec('new-1', 'session-new')])
  await assert.rejects(scheduler.addSubtasks('boss:new', [spec('new-2', 'session-new')]), error => error.code === 'agent_limit')
})

test('a dependency-blocked task keeps its slot until it settles', async () => {
  const { scheduler, executor } = setup({ maxTreeAgents: 2, autoStart: true })
  await scheduler.createTask(boss('boss:a', 'session-a'))
  await scheduler.addSubtasks('boss:a', [
    spec('a1', 'session-a', { retry: { maxAttempts: 1 } }),
    spec('a2', 'session-a', { dependsOn: ['a1'] }),
  ])
  await executor.waitForStart('a1')
  executor.fail('a1', new Error('dependency failed'))
  assert.equal((await waitForStatus(scheduler, 'a2', 'blocked')).status, 'blocked')

  // The blocked task still occupies its slot: one more Agent fits, two do not.
  await scheduler.addSubtasks('boss:a', [spec('a3', 'session-a')])
  await assert.rejects(
    scheduler.addSubtasks('boss:a', [spec('a4', 'session-a'), spec('a5', 'session-a')]),
    error => error.code === 'agent_limit' && error.details.live === 2,
  )
  await scheduler.cancel('a3')
  await scheduler.cancel('a2')
  await scheduler.addSubtasks('boss:a', [spec('a4', 'session-a'), spec('a5', 'session-a')])
  assert.equal((await scheduler.getTask('boss:a')).childIds.length, 5)
})

test('a rejected batch creates nothing and leaves its command key reusable', async () => {
  const { scheduler } = setup({ maxTreeAgents: 1 })
  await scheduler.createTask(boss('boss:a', 'session-a'))
  await scheduler.addSubtasks('boss:a', [spec('a1', 'session-a')])
  await assert.rejects(
    scheduler.addSubtasks('boss:a', [spec('a2', 'session-a'), spec('a3', 'session-a')], { commandId: 'expand-a' }),
    error => error.code === 'agent_limit',
  )
  assert.equal((await scheduler.listTasks()).length, 2)
  assert.equal((await scheduler.getTask('boss:a')).childIds.length, 1)

  await scheduler.cancel('a1')
  const replayed = await scheduler.addSubtasks('boss:a', [spec('a2', 'session-a')], { commandId: 'expand-a' })
  assert.deepEqual(replayed.map(task => task.id), ['a2'])
})

test('the ceiling is hot-updatable and never interrupts running executions', async () => {
  const { scheduler, executor } = setup({ maxTreeAgents: 1, autoStart: true })
  await scheduler.createTask(boss('boss:a', 'session-a'))
  await scheduler.addSubtasks('boss:a', [spec('a1', 'session-a')])
  await executor.waitForStart('a1')

  assert.equal(scheduler.setTreeAgentLimit(2), 2)
  await scheduler.addSubtasks('boss:a', [spec('a2', 'session-a')])
  await executor.waitForStart('a2')
  assert.equal(scheduler.setTreeAgentLimit(1), 1)
  await assert.rejects(scheduler.addSubtasks('boss:a', [spec('a3', 'session-a')]), error => error.code === 'agent_limit')
  assert.equal(executor.pending.length, 2, 'lowering the ceiling does not abort live executions')

  assert.throws(() => scheduler.setTreeAgentLimit(0), error => error.code === 'invalid_field')
  assert.throws(() => scheduler.setTreeAgentLimit(null), error => error.code === 'invalid_field')
  assert.throws(() => new Scheduler({ executor, limits: { maxTreeAgents: 0 } }), error => error.code === 'invalid_field')
})

test('a standalone root Agent counts in its own Session tree', async () => {
  const { scheduler } = setup({ maxTreeAgents: 1 })
  await scheduler.createTask(spec('root-1', 'session-a'))
  await assert.rejects(scheduler.createTask(spec('root-2', 'session-a')), error => error.code === 'agent_limit')
  await scheduler.createTask(spec('root-3', 'session-b'))
  assert.equal((await scheduler.listTasks()).length, 2)
})
