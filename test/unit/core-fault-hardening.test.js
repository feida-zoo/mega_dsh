import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryTaskRepository, MockExecutor, Scheduler } from '../../src/core/index.js'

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

test('parent/child aggregation plus dependency back-edge is rejected as a cycle', async () => {
  const scheduler = new Scheduler({ executor: new MockExecutor() })
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1 }))
  await assert.rejects(
    scheduler.addSubtasks('parent', [spec('child', { dependsOn: ['parent'] })]),
    error => error.code === 'dependency_cycle',
  )
})

test('parent failure waits for running descendants and then preserves failure', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1 }))
  await scheduler.addSubtasks('parent', [spec('child-a'), spec('child-b')])
  await Promise.all(['parent', 'child-a', 'child-b'].map(id => executor.waitForStart(id)))
  executor.fail('parent', Object.assign(new Error('Parent failed'), { retryable: false }))
  const waiting = await waitFor(scheduler, 'parent', task => task.status === 'pending' && task.result?.ok === false)
  assert.equal(waiting.error.code, 'execution_failed')
  assert.equal((await scheduler.getTask('child-a')).status, 'running')
  executor.complete('child-a', { summary: 'A settled' })
  executor.complete('child-b', { summary: 'B settled' })
  const failed = await waitFor(scheduler, 'parent', task => task.status === 'failed')
  assert.equal(failed.result.ok, false)
  await scheduler.whenIdle()
  assert.equal((await scheduler.stats()).active, 0)
})

test('invalid result usage becomes a bounded failure instead of stuck running', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('invalid-result'))
  executor.complete('invalid-result', { summary: 'bad usage', usage: { amount: -1 } })
  const task = await waitFor(scheduler, 'invalid-result', current => current.status === 'failed')
  assert.equal(task.error.code, 'invalid_field')
  assert.equal((await scheduler.stats()).active, 0)
  await scheduler.whenIdle()
})

test('a completion commit failure repairs persisted running state', async () => {
  class FailOnceRepository extends MemoryTaskRepository {
    failed = false
    async saveTask(task, expectedRevision) {
      if (!this.failed && task.events.at(-1)?.type === 'execution_completed') {
        this.failed = true
        throw new Error('injected completion write failure')
      }
      return super.saveTask(task, expectedRevision)
    }
  }
  const repository = new FailOnceRepository()
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ repository, executor, autoStart: true })
  await scheduler.createTask(spec('commit-failure'))
  executor.complete('commit-failure', { summary: 'cannot persist completion', usage: { amount: 7 } })
  const task = await waitFor(scheduler, 'commit-failure', current => current.status === 'failed')
  assert.equal(task.executionId, null)
  assert.equal(task.budget.used, 7)
  assert.equal(task.executions.at(-1).usage.amount, 7)
  assert.equal((await scheduler.stats()).active, 0)
  await scheduler.whenIdle()
})

test('command save failure leaves a durable incomplete intent instead of replaying effects', async () => {
  class FailCompletionRepository extends MemoryTaskRepository {
    failed = false
    async saveCommand(command) {
      if (!this.failed && command.commandId === 'completion-command' && command.status === 'completed') {
        this.failed = true
        throw new Error('injected saveCommand failure')
      }
      return super.saveCommand(command)
    }
  }
  const repository = new FailCompletionRepository()
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ repository, executor, autoStart: true })
  await scheduler.createTask(spec('command-failure'))
  const started = await executor.waitForStart('command-failure')
  const options = { commandId: 'completion-command', executionId: started.executionId }
  await assert.rejects(scheduler.submitResult('command-failure', { summary: 'committed' }, options), /injected saveCommand failure/)
  assert.equal((await scheduler.getTask('command-failure')).status, 'succeeded')
  await assert.rejects(
    scheduler.submitResult('command-failure', { summary: 'committed' }, options),
    error => error.code === 'command_incomplete',
  )
  await scheduler.whenIdle()
})

test('pause/resume and replacement cannot start past maxAttempts', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  for (const id of ['paused', 'replaced']) await scheduler.createTask(spec(id, { retry: { maxAttempts: 1 } }))
  await Promise.all(['paused', 'replaced'].map(id => executor.waitForStart(id)))
  await scheduler.pause('paused', { recursive: false })
  await scheduler.resume('paused', { recursive: false })
  await scheduler.replace('replaced', 'new-assignee')
  assert.deepEqual(executor.starts.map(start => start.taskId).sort(), ['paused', 'replaced'])
  for (const id of ['paused', 'replaced']) {
    const task = await waitFor(scheduler, id, current => current.status === 'failed')
    assert.equal(task.error.code, 'retry_limit')
  }
  await scheduler.whenIdle()
})

test('native Error cancellation metadata survives without a retry', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('cancel-error', { retry: { maxAttempts: 2, backoffMs: 0 } }))
  const started = await executor.waitForStart('cancel-error')
  const error = Object.assign(new Error('native cancellation'), { code: 'task_cancelled', retryable: false })
  await scheduler.reportFailure('cancel-error', error, { executionId: started.executionId })
  const task = await waitFor(scheduler, 'cancel-error', current => current.status === 'failed')
  assert.equal(task.error.code, 'task_cancelled')
  assert.equal(task.attempt, 1)
  assert.equal(executor.starts.length, 1)
  await scheduler.whenIdle()
})

test('pause/resume preserves parent aggregation instead of starting a duplicate parent', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1 }))
  await scheduler.addSubtasks('parent', [spec('child')])
  await Promise.all(['parent', 'child'].map(id => executor.waitForStart(id)))
  executor.complete('parent', { summary: 'own result' })
  await waitFor(scheduler, 'parent', task => task.status === 'pending' && task.result?.ok === true)
  // A single-task pause of a parent still covers its subtree: children must not
  // keep executing under a native parent that cannot admit or settle them.
  await scheduler.pause('parent', { recursive: false })
  assert.equal((await scheduler.getTask('child')).paused, true)
  await scheduler.resume('parent', { recursive: false })
  assert.equal((await scheduler.getTask('parent')).status, 'pending')
  assert.equal(executor.starts.filter(start => start.taskId === 'parent').length, 1)
  await executor.waitForStart('child', 2)
  executor.complete('child', { summary: 'child result' }, 2)
  assert.equal((await waitFor(scheduler, 'parent', task => task.status === 'succeeded')).status, 'succeeded')
  await scheduler.whenIdle()
})

test('recovery does not fail a parent before its descendants settle', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('parent', { role: 'admin', depth: 1 }))
  await scheduler.addSubtasks('parent', [spec('child')])
  await Promise.all(['parent', 'child'].map(id => executor.waitForStart(id)))
  await scheduler.recover({ start: false })
  const parent = await scheduler.getTask('parent')
  assert.equal(parent.status, 'pending')
  assert.equal(parent.result?.ok, false)
  assert.equal((await scheduler.getTask('child')).status, 'pending')
  await scheduler.start()
  await executor.waitForStart('child', 2)
  assert.equal((await scheduler.getTask('parent')).status, 'pending')
  executor.complete('child', { summary: 'recovered child' })
  assert.equal((await waitFor(scheduler, 'parent', task => task.status === 'failed')).status, 'failed')
  await scheduler.whenIdle()
})

test('a deterministic finalize rejection permits a legitimate same-key retry', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.adoptRootBoss(spec('root'))
  await scheduler.addSubtasks('root', [spec('child')])
  await executor.waitForStart('child')
  await assert.rejects(
    scheduler.finalize('root', undefined, { commandId: 'same-finalize' }),
    error => error.code === 'descendants_incomplete',
  )
  executor.complete('child', { summary: 'ready' })
  await scheduler.whenIdle()
  const finalized = await scheduler.finalize('root', undefined, { commandId: 'same-finalize' })
  assert.equal(finalized.status, 'succeeded')
})

test('a failure-record commit failure also repairs running state and usage', async () => {
  class FailFailureRepository extends MemoryTaskRepository {
    failed = false
    async saveTask(task, expectedRevision) {
      if (!this.failed && task.events.at(-1)?.type === 'execution_failed') {
        this.failed = true
        throw new Error('injected failure write failure')
      }
      return super.saveTask(task, expectedRevision)
    }
  }
  const repository = new FailFailureRepository()
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ repository, executor, autoStart: true })
  await scheduler.createTask(spec('failure-commit'))
  executor.fail('failure-commit', Object.assign(new Error('real failure'), { usage: { amount: 7 }, retryable: false }))
  const task = await waitFor(scheduler, 'failure-commit', current => current.status === 'failed')
  assert.equal(task.executionId, null)
  assert.equal(task.budget.used, 7)
  assert.equal(task.executions.at(-1).usage.amount, 7)
  assert.equal((await scheduler.stats()).active, 0)
  await scheduler.whenIdle()
})

test('pause releases reservations without inventing unobserved token usage', async () => {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({ executor, autoStart: true })
  await scheduler.createTask(spec('reserved', { budget: { reserve: 4000, limit: null } }))
  await executor.waitForStart('reserved')
  await scheduler.pause('reserved', { recursive: false })
  const task = await scheduler.getTask('reserved')
  assert.equal(task.budget.used, 0)
  assert.equal(task.budget.reserved, 0)
  await scheduler.whenIdle()
})
