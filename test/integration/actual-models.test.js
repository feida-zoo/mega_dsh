import test from 'node:test'
import assert from 'node:assert/strict'
import { RouteRecordingAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

function send(boss, text) {
  boss.followup({
    id: `user-${text.length}`, role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text }],
  })
}

async function runOrganization(service, boss) {
  const completed = waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  send(boss, 'Complete a bounded objective using only the organization actually needed.')
  return completed
}

function boardTasks(service) {
  return service.currentSnapshot().trees.flatMap(tree => tree.tasks)
}

/** The authoritative board, once every task knows the route its Session used. */
async function waitForActualModels(service, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const tasks = boardTasks(service)
    if (tasks.length > 0 && tasks.every(task => task.actualModel)) return tasks
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for actual models: ${JSON.stringify(tasks.map(task => [task.id, task.actualModel]))}`)
    }
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

/** Every task's actual route is the route its real model calls really used. */
function assertActualRoutes(tasks, adapter) {
  for (const task of tasks) {
    const sessionId = task.role === 'boss' ? task.sessionId : task.executionEntityId
    const calls = adapter.routes.filter(route => route.sessionId === sessionId)
    assert.ok(calls.length > 0, `${task.role} ${task.id} made real model calls`)
    const last = calls.at(-1)
    assert.equal(task.actualModel.provider, last.provider, `${task.role} ${task.id} provider`)
    assert.equal(task.actualModel.model, last.model, `${task.role} ${task.id} model`)
    assert.equal(task.actualModel.reasoningEffort ?? null, last.reasoningEffort, `${task.role} ${task.id} effort`)
  }
}

test('the board shows the route each native Session actually used, live and after a restart', { timeout: 60000 }, async t => {
  const adapter = new RouteRecordingAdapter()
  const { ctx, service, boss, root: storageRoot } = await createMegaRuntime(t, adapter, { sessionQueryDouble: true })
  await service.action({
    type: 'set_role_model', commandId: 'actual-admin', role: 'admin',
    selection: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' },
  }, t.signal)
  await service.action({
    type: 'set_role_model', commandId: 'actual-worker', role: 'worker',
    selection: { provider: 'mock', model: 'mock-worker' },
  }, t.signal)

  await runOrganization(service, boss)

  const live = await waitForActualModels(service)
  assertActualRoutes(live, adapter)
  assert.equal(live.find(task => task.role === 'admin').actualModel.model, 'mock-admin')
  assert.equal(live.find(task => task.role === 'worker').actualModel.model, 'mock-worker')
  assert.equal(live.find(task => task.role === 'boss').actualModel.model, 'mock')
  // The model-visible status keeps its own smaller shape.
  const status = await service.status(boss)
  assert.ok(status.tasks.every(task => !('actualModel' in task)))

  // A restart loses every in-memory Session: the routes must come from the
  // durable logs again, including the settled children.
  await ctx.fiber.dispose()
  const restarted = await createMegaRuntime(t, new RouteRecordingAdapter(), {
    rootPath: storageRoot, resumeBoss: true, sessionQueryDouble: true,
  })
  const cold = await waitForActualModels(restarted.service)
  assertActualRoutes(cold, adapter)
  const routesById = tasks => Object.fromEntries(tasks.map(task => [task.id, task.actualModel]))
  assert.deepEqual(routesById(cold), routesById(live))
  await restarted.ctx.fiber.dispose()
})

test('a live route change reaches the board without any task event', { timeout: 30000 }, async t => {
  const adapter = new RouteRecordingAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  await runOrganization(service, boss)
  assert.equal(boardTasks(service).find(task => task.role === 'boss').actualModel.model, 'mock')

  boss.model.select({ provider: 'mock', model: 'mock-boss' })
  send(boss, 'Answer this follow-up directly.')
  await boss.whenIdle()

  const deadline = Date.now() + 10000
  let root
  for (;;) {
    root = boardTasks(service).find(task => task.role === 'boss')
    if (root.actualModel?.model === 'mock-boss') break
    if (Date.now() > deadline) throw new Error(`The board kept the old route: ${JSON.stringify(root.actualModel)}`)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const last = adapter.routes.filter(route => route.sessionId === boss.id).at(-1)
  assert.deepEqual(root.actualModel, { provider: last.provider, model: 'mock-boss', ...last.reasoningEffort ? { reasoningEffort: last.reasoningEffort } : {} })
  assert.equal(root.roleModel, null, 'the Boss still has no selected child route')
})
