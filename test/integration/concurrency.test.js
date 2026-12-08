import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

async function until(predicate, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await predicate()
    if (value) return value
    if (Date.now() > deadline) throw new Error('Timed out waiting for the queued Worker')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

test('a Worker beyond the native child capacity waits for a slot instead of failing', { timeout: 30000 }, async t => {
  // DSH admits two live native children per root tree: the Admin and one Worker.
  const adapter = new OrganizationAdapter({ workerCount: 2, workerParallelism: 1 })
  const { service, boss } = await createMegaRuntime(t, adapter, { maxActiveSubagents: 2 })
  boss.followup({
    id: 'native-capacity-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Exercise native child capacity' }],
  })

  // Mega starts every ready task; the executor absorbs DSH's rejection and waits.
  const queued = await until(() => {
    const workers = service.currentSnapshot().trees[0]?.tasks.filter(task => task.role === 'worker') ?? []
    return workers.length === 2 ? workers.find(task => task.nativeActivity === 'queued') : null
  })
  assert.equal(queued.status, 'running')
  assert.equal(service.executor.isQueued(queued.executionId), true)

  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const workers = tasks.filter(task => task.role === 'worker')
  assert.equal(workers.length, 2)
  assert.ok(workers.every(task => task.status === 'succeeded' && task.attempt === 1), 'waiting for a slot is not a failed attempt')
  assert.ok(workers.every(task => task.executions.length === 1 && task.executions[0].outcome === 'succeeded'))
  assert.equal(adapter.workerStarted.size, 2)
  assert.equal(adapter.maxConcurrentWorkers, 1)
  assert.equal(root.status, 'succeeded')
})
