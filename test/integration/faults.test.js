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

test('a paused Worker holds the Admin barrier and resuming finishes the same tree', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerCount: 1, workerParallelism: 1, stall: 'first' })
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup(prompt('Exercise pause and resume under the Admin barrier'))
  await adapter.waitForWorkers(1)
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const admin = tasks.find(task => task.role === 'admin')
  const worker = tasks.find(task => task.role === 'worker')
  await service.action({
    type: 'pause', taskId: worker.id, recursive: false, reason: 'Hold the Worker', commandId: 'pause-worker',
  }, t.signal)
  const paused = await waitForTask(service, worker.id, task => task.paused && task.status === 'pending', 10000)
  assert.equal(paused.paused, true)
  await new Promise(resolve => setTimeout(resolve, 500))
  const held = await service.scheduler.getTask(admin.id)
  assert.equal(held.status, 'running', 'the Admin must stay live while a paused child is unsettled')
  assert.equal(held.result, null)
  await service.action({
    type: 'resume', taskId: worker.id, recursive: false, reason: 'Resume the Worker', commandId: 'resume-worker',
  }, t.signal)
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
  const finished = await service.scheduler.listTasks({ sessionId: boss.id })
  assert.ok(finished.every(task => task.status === 'succeeded'), JSON.stringify(finished.map(task => [task.id, task.status])))
})

test('a Worker publication failure produces an Admin fallback notice', { timeout: 15000 }, async t => {
  const adapter = new OrganizationAdapter({ workerCount: 1, workerParallelism: 1 })
  const { ctx, service, boss } = await createMegaRuntime(t, adapter, { maxAttempts: 1 })
  const startActivation = ctx.subagents.startActivation.bind(ctx.subagents)
  const publication = Promise.withResolvers()
  ctx.subagents.startActivation = spec => spec.parent.session.header.delegationDepth === 1
    ? publication.promise
    : startActivation(spec)
  const barrierEntered = Promise.withResolvers()
  const waitForAdminChildren = service.waitForAdminChildren.bind(service)
  service.waitForAdminChildren = async (...args) => {
    barrierEntered.resolve()
    return waitForAdminChildren(...args)
  }
  let notify
  const fallback = new Promise(resolve => { notify = resolve })
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'user/message') return
    const copy = (event.data.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
    if (event.data.source?.kind === 'mega') t.diagnostic(`Mega notice ${session.id}: ${copy}`)
    if (event.data.source?.kind !== 'mega') return
    if (copy.includes('without a native notice')) notify(session.id)
  })
  boss.followup(prompt('Exercise Worker publication failure'))
  await barrierEntered.promise
  const error = new Error('Forced pre-publication failure')
  error.retryable = false
  publication.reject(error)
  let timeout
  const adminSessionId = await Promise.race([
    fallback,
    new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error(`No Admin fallback: ${JSON.stringify(adapter.calls)}`)), 10000) }),
  ]).finally(() => clearTimeout(timeout))
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const admin = tasks.find(task => task.role === 'admin')
  const worker = tasks.find(task => task.role === 'worker')
  const nativeAdminId = [...admin.progressReports].reverse().find(report => report.data?.kind === 'native_execution')?.data?.childId
  assert.equal(adminSessionId, nativeAdminId)
  assert.equal(worker.status, 'failed')
  assert.match(worker.error.message, /Forced pre-publication failure/)
  await service.action({ type: 'cancel', taskId: `boss:${boss.id}`, recursive: true, reason: 'Publication test complete', commandId: 'cancel-publication-test' }, t.signal)
})
