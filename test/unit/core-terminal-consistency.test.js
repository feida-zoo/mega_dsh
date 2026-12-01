import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryTaskRepository, MockExecutor, Scheduler } from '../../src/core/index.js'

function waitFor(scheduler, id, predicate) {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {}
    const timer = setTimeout(() => {
      unsubscribe()
      reject(new Error(`Timed out waiting for ${id}`))
    }, 1000)
    const check = async () => {
      const task = await scheduler.getTask(id)
      if (predicate(task)) {
        clearTimeout(timer)
        unsubscribe()
        resolve(task)
      }
    }
    unsubscribe = scheduler.onEvent(() => { void check() })
    void check()
  })
}

test('a failed descendant cannot terminate a parent while another descendant still runs', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ repository: new MemoryTaskRepository(), executor, autoStart: true })
  const parent = await scheduler.createTask({
    id: 'admin-root', sessionId: 'root', role: 'admin', depth: 1,
    objective: 'Aggregate two executions', completionCriteria: [], timeoutMs: null,
  }, { commandId: 'create-parent' })
  await executor.waitForStart(parent.id)
  const children = await scheduler.addSubtasks(parent.id, [
    { id: 'child-failed', objective: 'Fail explicitly', completionCriteria: [], retry: { maxAttempts: 1 } },
    { id: 'child-running', objective: 'Remain active', completionCriteria: [], retry: { maxAttempts: 1 } },
  ], { commandId: 'create-children' })
  await Promise.all(children.map(task => executor.waitForStart(task.id)))
  executor.complete(parent.id, { summary: 'Own execution completed', data: {}, artifacts: [] })
  await waitFor(scheduler, parent.id, task => task.status === 'blocked')

  const error = new Error('Explicit failure')
  error.retryable = false
  executor.fail('child-failed', error)
  await waitFor(scheduler, 'child-failed', task => task.status === 'failed')
  assert.equal((await scheduler.getTask(parent.id)).status, 'blocked')
  assert.equal((await scheduler.getTask('child-running')).status, 'running')
  await assert.rejects(
    () => scheduler.finalize(parent.id, { summary: 'Must not settle yet', data: {}, artifacts: [] }, { commandId: 'early-finalize' }),
    error => error.code === 'descendants_incomplete',
  )

  executor.complete('child-running', { summary: 'Second execution settled', data: {}, artifacts: [] })
  const settled = await waitFor(scheduler, parent.id, task => task.status === 'failed')
  assert.ok(settled.finishedAt !== null)
  assert.equal((await scheduler.getTask('child-running')).status, 'succeeded')
  await scheduler.whenIdle()
  assert.equal((await scheduler.stats()).active, 0)
})
