import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

test('Admin coordination outlives a Worker timeout and bounded replacement', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({
    workerCount: 1, workerParallelism: 1, stall: 'first', useDefaultTimeouts: true,
  })
  const { service, boss } = await createMegaRuntime(t, adapter, { taskTimeoutMs: 1000 })
  boss.followup({
    id: 'admin-timeout-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Verify Admin and Worker timeout separation' }],
  })
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const admin = tasks.find(task => task.role === 'admin')
  const worker = tasks.find(task => task.role === 'worker')
  assert.equal(admin.timeoutMs, null)
  assert.equal(admin.attempt, 1)
  assert.equal(admin.executions.some(execution => execution.outcome === 'timeout'), false)
  assert.equal(worker.timeoutMs, 1000)
  assert.equal(worker.attempt, 2)
  assert.equal(worker.executions.some(execution => execution.outcome === 'timeout'), true)
  assert.equal(worker.status, 'succeeded')
})

test('an explicit Admin timeout settles a held Worker without leaving native work behind', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerCount: 1, workerParallelism: 1, holdUntilRelease: true, useDefaultTimeouts: true, adminTimeoutMs: 1000 })
  const { service, boss } = await createMegaRuntime(t, adapter, { taskTimeoutMs: 10000, maxAttempts: 1 })
  boss.followup({
    id: 'explicit-admin-timeout', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Verify explicit Admin timeout cleanup' }],
  })
  await adapter.waitForWorkers(1)
  const started = await service.scheduler.listTasks({ sessionId: boss.id })
  const adminId = started.find(task => task.role === 'admin').id
  const workerId = started.find(task => task.role === 'worker').id
  const admin = await waitForTask(service, adminId, task => task.status === 'failed', 25000)
  assert.equal(admin.error.code, 'execution_timeout')
  const worker = await waitForTask(service, workerId, task => task.status === 'failed')
  assert.equal(worker.status, 'failed')
  await service.executor.whenSettled()
  assert.ok(service.currentSnapshot().trees[0].tasks.every(task => task.nativeActivity === 'inactive'))
})
