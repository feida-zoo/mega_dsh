import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryTaskRepository, MockExecutor, Scheduler } from '../../src/core/index.js'

function setup(options = {}) {
  const executor = new MockExecutor()
  const scheduler = new Scheduler({
    repository: new MemoryTaskRepository(), executor, autoStart: true,
    limits: { maxDepth: 2, maxAttempts: 3, ...options },
  })
  return { executor, scheduler }
}

function rootSpec() {
  return {
    id: 'boss:root', sessionId: 'root', objective: 'A directly completable objective',
    completionCriteria: ['Evidence is present'], timeoutMs: null,
  }
}

test('Boss can verify and finalize a simple objective without creating Agents', async () => {
  const { executor, scheduler } = setup()
  await scheduler.adoptRootBoss(rootSpec(), { commandId: 'adopt-direct' })
  const root = await scheduler.finalize('boss:root', {
    summary: 'Directly verified result', data: { evidence: ['checked'] }, artifacts: [],
  }, { commandId: 'finalize-direct' })
  assert.equal(root.status, 'succeeded')
  assert.equal(root.result.summary, 'Directly verified result')
  assert.equal(executor.starts.length, 0)
})

test('manual retry of a failed task creates one bounded replacement', async () => {
  const { executor, scheduler } = setup()
  const created = await scheduler.createTask({
    id: 'task-retry', sessionId: 'root', role: 'worker', objective: 'Retry safely',
    completionCriteria: [], retry: { maxAttempts: 2, backoffMs: 0 },
  }, { commandId: 'create-retry' })
  await executor.waitForStart(created.id, 1)
  const error = new Error('Non-retryable tool failure')
  error.retryable = false
  executor.fail(created.id, error, 1)
  await scheduler.whenIdle()
  assert.equal((await scheduler.getTask(created.id)).status, 'failed')
  const acceptedRetry = await scheduler.retry(created.id, { commandId: 'manual-retry', reason: 'Replace failed Worker' })
  await executor.waitForStart(created.id, 2)
  executor.complete(created.id, { summary: 'replacement evidence', data: { ok: true }, artifacts: [] }, 2)
  await scheduler.whenIdle()
  const task = await scheduler.getTask(created.id)
  assert.equal(task.status, 'succeeded')
  assert.equal(task.attempt, 2)
  assert.equal(executor.starts.length, 2)
  const replay = await scheduler.retry(created.id, { commandId: 'manual-retry' })
  assert.equal(replay.revision, acceptedRetry.revision)
  assert.equal(executor.starts.length, 2)
})

test('manual retry cannot bypass the configured attempt ceiling', async () => {
  const { executor, scheduler } = setup({ maxAttempts: 1 })
  const task = await scheduler.createTask({
    id: 'task-ceiling', sessionId: 'root', role: 'worker', objective: 'Enforce ceiling',
    completionCriteria: [], retry: { maxAttempts: 1, backoffMs: 0 },
  }, { commandId: 'create-ceiling' })
  await executor.waitForStart(task.id, 1)
  const error = new Error('Terminal failure')
  error.retryable = false
  executor.fail(task.id, error, 1)
  await scheduler.whenIdle()
  await assert.rejects(() => scheduler.retry(task.id, { commandId: 'forbidden-retry' }), error => error.code === 'retry_limit')
})
