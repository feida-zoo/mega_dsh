import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

let promptSequence = 0
function prompt(text) {
  return { id: `user-${++promptSequence}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

async function start(service, boss, text) {
  const rootId = `boss:${boss.id}`
  const done = waitForTask(service, rootId, task => task.status === 'succeeded', 25000)
  boss.followup(prompt(text))
  return done
}

function leftWorker(tasks) {
  return tasks.find(task => task.role === 'worker' && task.objective.includes('left'))
}

test('invalid Worker output triggers a bounded replacement and preserves evidence', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerParallelism: 2, invalidOutputOnce: true })
  const { service, boss } = await createMegaRuntime(t, adapter)
  const root = await start(service, boss, 'Exercise invalid output recovery')
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const worker = leftWorker(tasks)
  assert.equal(worker.status, 'succeeded')
  assert.equal(worker.attempt, 2)
  const nativeIds = worker.progressReports.filter(report => report.data?.kind === 'native_execution').map(report => report.data.childId)
  assert.equal(new Set(nativeIds).size, 2)
  assert.equal(root.status, 'succeeded')
  assert.equal(root.result.data.failures.length, 0)
})

test('a real Worker deadline expires and a new execution reaches completion', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerParallelism: 1, workerCount: 1, stall: 'first' })
  const { service, boss } = await createMegaRuntime(t, adapter, { taskTimeoutMs: 1000 })
  const root = await start(service, boss, 'Exercise execution deadline recovery').catch(async error => {
    t.diagnostic(`Timeout calls: ${JSON.stringify(adapter.calls)}`)
    t.diagnostic(`Timeout tasks: ${JSON.stringify(service.currentSnapshot().trees.map(tree => tree.tasks.map(task => ({ id: task.id, role: task.role, status: task.status, error: task.error }))))}`)
    for (const task of await service.scheduler.listTasks()) {
      for (const report of task.progressReports.filter(item => item.data?.kind === 'native_execution')) {
        const handle = await service.ctx.sessionPersistence.open(report.data.childId, 'read')
        const events = await handle.read(0, 10000)
        t.diagnostic(`Native log ${report.data.childId}: ${JSON.stringify(events.events.filter(event => event.type === 'turn/end' || event.type === 'tool/result' && event.data.error).map(event => event.data))}`)
        await handle.close()
      }
    }
    throw error
  })
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const worker = leftWorker(tasks)
  assert.equal(worker.status, 'succeeded')
  assert.equal(worker.attempt, 2)
  assert.ok(worker.executions.some(execution => execution.outcome === 'timeout'))
  assert.equal(root.status, 'succeeded')
})

test('cancelling a running Boss recursively settles Admin and Workers as cancelled', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerParallelism: 2, stall: 'all' })
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup(prompt('Exercise recursive cancellation'))
  await Promise.race([
    adapter.waitForWorkers(2),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`Workers did not start: ${JSON.stringify(adapter.calls)}`)), 10000)),
  ])
  t.diagnostic('Both Workers started before cancellation')
  const rootId = `boss:${boss.id}`
  const result = await service.action({ type: 'cancel', taskId: rootId, recursive: true, reason: 'Integration cancellation', commandId: 'cancel-tree' }, t.signal)
  t.diagnostic('Recursive cancel command settled')
  assert.equal(result.accepted, true)
  assert.equal(result.value.status, 'cancelled')
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  assert.equal(tasks.length, 4)
  assert.ok(tasks.every(task => task.status === 'cancelled'))
  const boardTree = service.currentSnapshot().trees[0]
  assert.ok(boardTree.tasks.filter(task => task.role !== 'boss').every(task => task.nativeActivity === 'inactive'))
  assert.equal(boardTree.status, 'cancelled')
})

test('plugin restart restores the same persisted tree without claiming native work is running', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerParallelism: 2, stall: 'all' })
  const first = await createMegaRuntime(t, adapter)
  first.boss.followup(prompt('Exercise durable recovery'))
  await adapter.waitForWorkers(2)
  await first.ctx.fiber.dispose()

  const secondAdapter = new OrganizationAdapter()
  const second = await createMegaRuntime(t, secondAdapter, {
    rootPath: first.root, resumeBoss: true, sessionId: first.boss.id,
  })
  const tasks = await second.service.scheduler.listTasks({ sessionId: first.boss.id })
  assert.equal(tasks.length, 4)
  assert.ok(tasks.every(task => task.paused || task.status === 'pending'))
  const restored = second.service.currentSnapshot().trees[0]
  assert.ok(restored.tasks.every(task => task.nativeActivity === 'inactive'))
  assert.equal(second.service.currentSnapshot().trees.length, 1)
  assert.equal(restored.bossSessionId, first.boss.id)
})
