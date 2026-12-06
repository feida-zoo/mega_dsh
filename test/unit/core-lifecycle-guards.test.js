import test from 'node:test'
import assert from 'node:assert/strict'
import { MockExecutor, Scheduler } from '../../src/core/index.js'

const spec = (id, extra = {}) => ({ id, sessionId: 'root', objective: id, completionCriteria: [], timeoutMs: null, ...extra })

function waitFor(scheduler, id, predicate) {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {}
    const timer = setTimeout(() => { unsubscribe(); reject(new Error(`Timed out waiting for ${id}`)) }, 1000)
    const check = async () => {
      const task = await scheduler.getTask(id)
      if (predicate(task)) { clearTimeout(timer); unsubscribe(); resolve(task) }
    }
    unsubscribe = scheduler.onEvent(() => { void check() })
    void check()
  })
}

/** A paused gate task keeps a dependent child pending and unsettled. */
async function parkedGate(scheduler, executor) {
  await scheduler.createTask(spec('gate'))
  await scheduler.start()
  await executor.waitForStart('gate')
  await scheduler.pause('gate', { recursive: false })
  assert.equal((await scheduler.getTask('gate')).paused, true)
}

test('manual retry under a terminal parent is rejected instead of starting a doomed execution', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1, retry: { maxAttempts: 1 } }))
  await scheduler.addSubtasks('parent', [spec('child', { retry: { maxAttempts: 1 } })])
  await Promise.all(['parent', 'child'].map(id => executor.waitForStart(id)))
  executor.fail('child', Object.assign(new Error('child broke'), { retryable: false }))
  await waitFor(scheduler, 'child', task => task.status === 'failed')
  executor.fail('parent', Object.assign(new Error('parent broke'), { retryable: false }))
  await waitFor(scheduler, 'parent', task => task.status === 'failed')

  const startsBefore = executor.starts.length
  await assert.rejects(
    () => scheduler.retry('child', { commandId: 'retry-under-dead-parent' }),
    error => error.code === 'parent_unavailable',
  )
  assert.equal(executor.starts.length, startsBefore, 'no native execution may start without a live parent')
})

test('retry_limit admission waits for unsettled descendants before failing the parent', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: false })
  await parkedGate(scheduler, executor)
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1, retry: { maxAttempts: 1 } }))
  await scheduler.addSubtasks('parent', [spec('child', { dependsOn: ['gate'] })])
  await scheduler.start()
  await executor.waitForStart('parent')

  // Replacing a running execution re-admits it. With maxAttempts exhausted and
  // a pending child, the parent must wait instead of failing and orphaning it.
  await scheduler.replace('parent', 'replacement')
  const waiting = await waitFor(scheduler, 'parent',
    task => task.status === 'pending' && task.blockedReasons?.some(reason => reason.type === 'children'))
  assert.equal(waiting.error.code, 'retry_limit')
  assert.equal(executor.starts.filter(start => start.taskId === 'parent').length, 1)

  await scheduler.cancel('gate', { recursive: false })
  const failed = await waitFor(scheduler, 'parent', task => task.status === 'failed')
  assert.equal(failed.error.code, 'retry_limit')
})

test('budget exhaustion at admission waits for unsettled descendants before failing the parent', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: false })
  await parkedGate(scheduler, executor)
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1, budget: { limit: 1, reserve: 2 } }))
  await scheduler.addSubtasks('parent', [spec('child', { dependsOn: ['gate'] })])
  await scheduler.start()

  const waiting = await waitFor(scheduler, 'parent',
    task => task.status === 'pending' && task.blockedReasons?.some(reason => reason.type === 'children'))
  assert.equal(waiting.error.code, 'budget_exhausted')
  assert.equal(executor.starts.filter(start => start.taskId === 'parent').length, 0)

  await scheduler.cancel('gate', { recursive: false })
  const failed = await waitFor(scheduler, 'parent', task => task.status === 'failed')
  assert.equal(failed.error.code, 'budget_exhausted')
})

test('single-task pause and cancel still cover a parent subtree', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1 }))
  await scheduler.addSubtasks('parent', [spec('child')])
  await Promise.all(['parent', 'child'].map(id => executor.waitForStart(id)))

  await scheduler.pause('parent', { recursive: false })
  const pausedChild = await scheduler.getTask('child')
  assert.equal(pausedChild.paused, true)
  assert.equal(pausedChild.status, 'pending')
  assert.equal(pausedChild.executions.at(-1).outcome, 'paused')

  await scheduler.resume('parent', { recursive: false })
  await executor.waitForStart('child', 2)
  assert.equal((await scheduler.getTask('child')).paused, false)
  assert.equal((await scheduler.getTask('parent')).paused, false)

  await scheduler.cancel('parent', { recursive: false })
  const tasks = await scheduler.listTasks()
  assert.ok(tasks.every(task => task.status === 'cancelled'), JSON.stringify(tasks.map(task => [task.id, task.status])))
})
