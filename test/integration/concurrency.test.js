import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

test('a coordinating Admin does not starve its Worker at maxConcurrent=1', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerCount: 1, workerParallelism: 1 })
  const { service, boss } = await createMegaRuntime(t, adapter, { maxConcurrent: 1 })
  boss.followup({
    id: 'single-slot-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Exercise one-slot native coordination' }],
  })
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  assert.equal(tasks.find(task => task.role === 'admin').status, 'succeeded')
  const worker = tasks.find(task => task.role === 'worker')
  assert.equal(worker.status, 'succeeded')
  assert.equal(worker.attempt, 1)
  assert.equal(adapter.workerStarted.size, 1)
})
