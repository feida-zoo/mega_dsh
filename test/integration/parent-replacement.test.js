import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

const nativeId = task => [...task.progressReports].reverse().find(report => report.data?.kind === 'native_execution')?.data?.childId

test('a failed Worker can be re-dispatched under a replacement native Admin', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerCount: 1, workerParallelism: 1, holdUntilRelease: true })
  const { ctx, service, boss } = await createMegaRuntime(t, adapter)
  boss.followup({
    id: 'replacement-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Exercise native parent replacement' }],
  })
  await adapter.waitForWorkers(1)
  let tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const admin = tasks.find(task => task.role === 'admin')
  const worker = tasks.find(task => task.role === 'worker')
  const oldAdminId = nativeId(admin)
  assert.ok(oldAdminId)

  await service.action({
    type: 'retry', taskId: admin.id, commandId: 'replace-native-admin', reason: 'Replace Admin for recovery',
  }, t.signal)
  const replacement = await waitForTask(service, admin.id, task => task.attempt === 2 && nativeId(task) && nativeId(task) !== oldAdminId)
  const newAdminId = nativeId(replacement)
  await waitForTask(service, worker.id, task => task.status === 'failed')

  await service.action({
    type: 'retry', taskId: worker.id, commandId: 'retry-under-new-admin', reason: 'Attach to the current Admin',
  }, t.signal)
  adapter.releaseWork()
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
  tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const settledWorker = tasks.find(task => task.id === worker.id)
  assert.equal(settledWorker.status, 'succeeded')
  const newWorkerId = nativeId(settledWorker)
  const handle = await ctx.sessionPersistence.open(newWorkerId, 'read')
  assert.equal(handle.header.parentSession, newAdminId)
  assert.notEqual(newAdminId, oldAdminId)
  await handle.close()
})
