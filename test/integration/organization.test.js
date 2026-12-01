import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

test('real DSH spawn executes Boss → Admin → two parallel Workers with durable results', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerParallelism: 2 })
  const { ctx, service, boss } = await createMegaRuntime(t, adapter)
  ctx.on('agent/error', ({ agent, error }) => t.diagnostic(`Agent error ${agent.id}: ${String(error?.stack ?? error)}`))
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/end') t.diagnostic(`Turn end ${session.id}: ${JSON.stringify(event.data.reason)}`)
  })
  const completed = waitForTask(service, 'boss:boss-root', task => task.status === 'succeeded', 25000)
  boss.followup({
    id: 'user-initial', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Complete a bounded objective using only the organization actually needed.' }],
  })
  const root = await completed.catch(error => {
    t.diagnostic(`Adapter calls: ${JSON.stringify(adapter.calls)}`)
    t.diagnostic(`Tasks at timeout: ${JSON.stringify(service.currentSnapshot().trees.map(tree => tree.tasks.map(task => ({ id: task.id, role: task.role, status: task.status, error: task.error, progress: task.progress }))))}`)
    throw error
  })
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const admins = tasks.filter(task => task.role === 'admin')
  const workers = tasks.filter(task => task.role === 'worker')
  assert.equal(admins.length, 1)
  assert.equal(workers.length, 2)
  assert.ok(workers.every(task => task.status === 'succeeded'))
  assert.equal(adapter.maxConcurrentWorkers, 2, 'both real Worker model calls were active at the same barrier')
  assert.equal(root.result.data.tasks.length, 3)
  assert.equal(root.result.data.failures.length, 0)

  const nativeOf = task => task.progressReports.find(report => report.data?.kind === 'native_execution')?.data?.childId
  const promptText = events => events.filter(event => event.type === 'system/message')
    .flatMap(event => event.data.message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
  const adminId = nativeOf(admins[0])
  assert.ok(adminId)
  const adminHandle = await ctx.sessionPersistence.open(adminId, 'read')
  assert.equal(adminHandle.header.origin, 'subagent')
  assert.equal(adminHandle.header.parentSession, boss.id)
  assert.equal(adminHandle.header.delegationDepth, 1)
  assert.match(promptText((await adminHandle.read(0, 10000)).events), /Admin in a Mega dynamic organization/)
  await adminHandle.close()
  for (const worker of workers) {
    const childId = nativeOf(worker)
    assert.ok(childId)
    assert.equal(childId === adminId, false)
    const handle = await ctx.sessionPersistence.open(childId, 'read')
    assert.equal(handle.header.origin, 'subagent')
    assert.equal(handle.header.parentSession, adminId)
    assert.equal(handle.header.delegationDepth, 2)
    assert.match(promptText((await handle.read(0, 10000)).events), /Worker in a Mega dynamic organization/)
    assert.ok(worker.result.summary.includes('Completed bounded work'))
    assert.equal(worker.artifacts.length, 1)
    await handle.close()
  }
  const board = service.currentSnapshot()
  assert.equal(board.trees.length, 1)
  assert.equal(board.trees[0].tasks.length, 4)
  assert.equal(board.trees[0].finalResult.summary, 'Verified the complete dynamic organization result')
  assert.ok(board.trees[0].budget > 0, 'real DSH assistant usage was captured into the token budget')
  assert.match(promptText(boss.session.snapshotEvents()), /Boss in a Mega dynamic organization/)
})
