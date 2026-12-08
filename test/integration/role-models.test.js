import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, mountMegaClient, ownerPeer, waitForTask } from './helpers/runtime.js'

const efforts = [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }]
const advertised = ['mock', 'mock-boss', 'mock-admin', 'mock-worker', 'mock-task']

/** The scripted model plus a real advertised catalog and a per-call route log. */
class RoleModelAdapter extends OrganizationAdapter {
  constructor(options) {
    super(options)
    this.routes = []
    this.catalog = [...advertised]
  }

  listModels(provider) {
    return Promise.resolve(this.catalog.map(id => ({ provider, id, name: id })))
  }

  resolveModel(provider, model) {
    return Promise.resolve({ provider, id: model, name: model, reasoning: { efforts, defaultEffort: 'low' } })
  }

  async *stream(options) {
    this.routes.push({
      sessionId: options.sessionId,
      provider: options.provider,
      model: options.model,
      reasoningEffort: options.reasoningEffort ?? null,
    })
    yield* super.stream(options)
  }

  /** Every real model call one role made, in call order. */
  callsFor(role) {
    return this.routes.filter(entry => (this.roles.get(entry.sessionId) ?? 'boss') === role)
  }
}

/** A Boss that turns the user's model request into the structured task field. */
class TaskModelAdapter extends RoleModelAdapter {
  async route(role, sessionId, signal) {
    if (role === 'boss') {
      const agent = this.service.ctx.agents.get(sessionId)
      const root = await this.service.rootForAgent(agent)
      const status = await this.service.status(agent)
      const children = root ? status.tasks.filter(task => task.id !== root.id) : []
      if (children.length === 0) return { name: 'mega_delegate', args: {
        idempotencyKey: 'boss-task-model-v1',
        tasks: [{
          key: 'domain', objective: 'Own the bounded domain with the user-requested model',
          input: 'Use dynamic Workers', completionCriteria: ['All necessary work has evidence'],
          model: { provider: 'mock', model: 'mock-task', reasoningEffort: 'high' },
        }],
      } }
    }
    return super.route(role, sessionId, signal)
  }
}

function send(boss, text) {
  boss.followup({
    id: `user-${text.length}`, role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text }],
  })
}

async function runOrganization(service, boss, adapter) {
  const completed = waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  send(boss, 'Complete a bounded objective using only the organization actually needed.')
  return completed.catch(error => {
    throw new Error(`${error.message}; routes: ${JSON.stringify(adapter.routes)}`)
  })
}

test('configured role defaults reach the real Admin and Worker model calls', { timeout: 30000 }, async t => {
  const adapter = new RoleModelAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  await service.action({
    type: 'set_role_model', commandId: 'role-admin', role: 'admin',
    selection: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' },
  }, t.signal)
  await service.action({
    type: 'set_role_model', commandId: 'role-worker', role: 'worker',
    selection: { provider: 'mock', model: 'mock-worker' },
  }, t.signal)

  await runOrganization(service, boss, adapter)

  const bossCalls = adapter.callsFor('boss')
  const adminCalls = adapter.callsFor('admin')
  const workerCalls = adapter.callsFor('worker')
  assert.ok(bossCalls.length > 0 && adminCalls.length > 0 && workerCalls.length > 0)
  // The Boss is the user's own Session: no role default was configured for it.
  assert.ok(bossCalls.every(call => call.model === 'mock' && call.reasoningEffort === 'low'))
  assert.ok(adminCalls.every(call => call.model === 'mock-admin' && call.reasoningEffort === 'high'))
  // A different route without an explicit effort resolves the model's own default
  // instead of inheriting the Admin's effort.
  assert.ok(workerCalls.every(call => call.model === 'mock-worker' && call.reasoningEffort === 'low'))

  const tree = service.currentSnapshot().trees[0]
  const admin = tree.tasks.find(task => task.role === 'admin')
  const worker = tree.tasks.find(task => task.role === 'worker')
  const root = tree.tasks.find(task => task.role === 'boss')
  assert.deepEqual(admin.roleModel, { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' })
  assert.deepEqual(worker.roleModel, { provider: 'mock', model: 'mock-worker' })
  assert.equal(root.roleModel, null)
})

test('a per-task model overrides the Admin role default and survives restart', { timeout: 30000 }, async t => {
  const adapter = new TaskModelAdapter()
  const { ctx, service, boss, root: storageRoot } = await createMegaRuntime(t, adapter)
  await service.action({
    type: 'set_role_model', commandId: 'role-admin-before-task', role: 'admin',
    selection: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'low' },
  }, t.signal)
  await service.action({
    type: 'set_role_model', commandId: 'role-worker-for-task', role: 'worker',
    selection: { provider: 'mock', model: 'mock-worker' },
  }, t.signal)

  await runOrganization(service, boss, adapter)

  const adminCalls = adapter.callsFor('admin')
  assert.ok(adminCalls.length > 0)
  assert.ok(adminCalls.every(call => call.model === 'mock-task' && call.reasoningEffort === 'high'))
  assert.ok(adapter.callsFor('worker').every(call => call.model === 'mock-worker'))
  const admin = service.currentSnapshot().trees[0].tasks.find(task => task.role === 'admin')
  assert.deepEqual(admin.model, { provider: 'mock', model: 'mock-task', reasoningEffort: 'high' })
  assert.deepEqual(admin.roleModel, admin.model)

  // A completed command replays its original response even if the catalog no
  // longer advertises the route or the already-finalized tree cannot expand.
  adapter.catalog = advertised.filter(id => id !== 'mock-task')
  const replay = await service.delegate(boss, {
    idempotencyKey: 'boss-task-model-v1',
    tasks: [{
      key: 'domain', objective: 'Own the bounded domain with the user-requested model',
      input: 'Use dynamic Workers', completionCriteria: ['All necessary work has evidence'],
      model: { provider: 'mock', model: 'mock-task', reasoningEffort: 'high' },
    }],
  }, t.signal)
  assert.equal(replay.ok, true)
  assert.equal(replay.tasks[0].id, admin.id)
  assert.deepEqual(replay.tasks[0].model, admin.model)

  await ctx.fiber.dispose()
  const restarted = await createMegaRuntime(t, new RoleModelAdapter(), { rootPath: storageRoot, resumeBoss: true })
  const restored = restarted.service.currentSnapshot().trees[0].tasks.find(task => task.role === 'admin')
  assert.deepEqual(restored.model, admin.model, 'the task route is durable rather than recomputed from settings')
  await restarted.ctx.fiber.dispose()
})

test('task model routes are model-visible and invalid routes create no Boss tree', { timeout: 15000 }, async t => {
  const { service, boss } = await createMegaRuntime(t, new RoleModelAdapter())
  await service.prepareAgent(boss)
  const schema = boss.ctx.tools.schemas(boss).find(tool => tool.name === 'mega_delegate')
  const taskProperties = schema?.parameters?.properties?.tasks?.items?.properties ?? {}
  assert.equal(taskProperties.model?.type, 'object', JSON.stringify(taskProperties))
  assert.deepEqual(taskProperties.model?.additionalProperties, false)

  const delegateWith = model => service.delegate(boss, {
    idempotencyKey: `invalid-task-model-${model.provider}-${model.model}-${model.reasoningEffort ?? 'default'}`,
    tasks: [{ objective: 'Reject an invalid child route', completionCriteria: ['No task is created'], model }],
  }, t.signal)
  await assert.rejects(() => delegateWith({ provider: 'absent', model: 'mock' }), /Unknown model provider/)
  await assert.rejects(() => delegateWith({ provider: 'mock', model: 'absent' }), /does not advertise/)
  await assert.rejects(() => delegateWith({ provider: 'mock', model: 'mock-task', reasoningEffort: 'extreme' }), /reasoning effort/)
  await assert.rejects(() => delegateWith({ provider: 'mock', model: 'mock-task', reasoning_effort: 'high' }), /unsupported fields/)
  assert.equal(await service.rootForAgent(boss), null, 'validation happens before lazy Boss adoption')
})

test('the Boss default applies before the first turn and children inherit it', { timeout: 30000 }, async t => {
  const adapter = new RoleModelAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  await service.action({
    type: 'set_role_model', commandId: 'role-boss', role: 'boss',
    selection: { provider: 'mock', model: 'mock-boss', reasoningEffort: 'high' },
  }, t.signal)
  assert.equal(boss.session.snapshotEvents().some(event => event.type === 'model/selection'), false)

  await runOrganization(service, boss, adapter)

  // The very first Boss model call already uses the role default, and unset
  // Admin/Worker roles inherit the Boss route through native spawn.
  assert.ok(adapter.callsFor('boss').every(call => call.model === 'mock-boss' && call.reasoningEffort === 'high'))
  assert.ok(adapter.callsFor('admin').every(call => call.model === 'mock-boss' && call.reasoningEffort === 'high'))
  assert.ok(adapter.callsFor('worker').every(call => call.model === 'mock-boss' && call.reasoningEffort === 'high'))
  const selections = boss.session.snapshotEvents().filter(event => event.type === 'model/selection')
  assert.equal(selections.length, 1, 'the default is recorded once as an ordinary model selection')
  assert.deepEqual(selections[0].data, { provider: 'mock', model: 'mock-boss', reasoningEffort: 'high' })
})

test('an explicit Session selection wins over the Boss default', { timeout: 30000 }, async t => {
  const adapter = new RoleModelAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  // The user picks a model in the Session before the first message.
  boss.model.select({ provider: 'mock', model: 'mock' })
  await service.action({
    type: 'set_role_model', commandId: 'role-boss', role: 'boss',
    selection: { provider: 'mock', model: 'mock-boss', reasoningEffort: 'high' },
  }, t.signal)

  await runOrganization(service, boss, adapter)

  assert.ok(adapter.callsFor('boss').every(call => call.model === 'mock'))
  assert.equal(boss.session.snapshotEvents().filter(event => event.type === 'model/selection').length, 1)
})

test('a started Mega Session is never re-routed by a later Boss default', { timeout: 30000 }, async t => {
  const adapter = new RoleModelAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  await runOrganization(service, boss, adapter)
  assert.ok(adapter.callsFor('boss').every(call => call.model === 'mock'))

  await service.action({
    type: 'set_role_model', commandId: 'role-boss-late', role: 'boss',
    selection: { provider: 'mock', model: 'mock-boss', reasoningEffort: 'high' },
  }, t.signal)
  send(boss, 'Answer this follow-up directly.')
  await boss.whenIdle()

  assert.ok(adapter.callsFor('boss').every(call => call.model === 'mock'))
  assert.equal(boss.session.snapshotEvents().some(event => event.type === 'model/selection'), false)
  // The setting itself is saved; it applies to the next Mega Session.
  assert.deepEqual(service.currentSnapshot().settings.roleModels.boss, {
    provider: 'mock', model: 'mock-boss', reasoningEffort: 'high',
  })
})

test('role defaults validate against the live catalog, replay idempotently and survive restart', { timeout: 30000 }, async t => {
  const { service, root: storageRoot } = await createMegaRuntime(t, new RoleModelAdapter())
  const set = (commandId, role, selection) => service.action({ type: 'set_role_model', commandId, role, selection }, t.signal)
  const empty = { boss: null, admin: null, worker: null }
  assert.deepEqual(service.currentSnapshot().settings.roleModels, empty)

  const catalog = await service.models(t.signal)
  assert.deepEqual(catalog.groups.map(group => group.id), ['mock'])
  assert.deepEqual(catalog.groups[0].models.map(model => model.id), advertised)
  assert.deepEqual(catalog.groups[0].models[0].reasoning, { efforts, defaultEffort: 'low' })
  assert.deepEqual(catalog.failures, [])

  await assert.rejects(() => set('bad-provider', 'admin', { provider: 'absent', model: 'mock' }), /Unknown model provider/)
  await assert.rejects(() => set('bad-model', 'admin', { provider: 'mock', model: 'absent' }), /does not advertise/)
  await assert.rejects(() => set('bad-effort', 'admin', { provider: 'mock', model: 'mock', reasoningEffort: 'extreme' }), /reasoning effort/)
  await assert.rejects(() => set('bad-role', 'root', null), /Unsupported Mega role/)
  await assert.rejects(() => set('bad-shape', 'admin', { provider: 'mock' }), /provider and model/)
  await assert.rejects(() => service.action({ type: 'set_role_model', commandId: 'bad-missing', role: 'admin' }, t.signal), /explicit selection/)
  assert.deepEqual(service.currentSnapshot().settings.roleModels, empty, 'a rejected update changes nothing')

  const saved = await set('ok-admin', 'admin', { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' })
  assert.deepEqual(saved.value.roleModels.admin, { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' })
  await set('ok-worker', 'worker', { provider: 'mock', model: 'mock-worker' })
  const replay = await set('ok-admin', 'admin', { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' })
  assert.deepEqual(replay.value.roleModels.admin, { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' })

  await service.close()
  const restarted = await createMegaRuntime(t, new RoleModelAdapter(), { rootPath: storageRoot })
  assert.deepEqual(restarted.service.currentSnapshot().settings.roleModels, {
    boss: null,
    admin: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' },
    worker: { provider: 'mock', model: 'mock-worker' },
  })
  await restarted.service.action({ type: 'set_role_model', commandId: 'clear-admin', role: 'admin', selection: null }, t.signal)
  assert.equal(restarted.service.currentSnapshot().settings.roleModels.admin, null)
  await restarted.ctx.fiber.dispose()
})

test('role model payloads pass the strict Host and Client Typert boundaries', { timeout: 15000 }, async t => {
  const { ctx } = await createMegaRuntime(t, new RoleModelAdapter())
  const base = { peer: ownerPeer(ctx, t.signal), signal: t.signal }
  const invoke = request => ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: { request },
  })
  const accepted = await invoke({
    type: 'set_role_model', commandId: 'strict-admin', role: 'admin',
    selection: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' },
  })
  assert.equal(accepted.accepted, true)
  assert.deepEqual(accepted.value.roleModels.admin, { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' })
  const cleared = await invoke({ type: 'set_role_model', commandId: 'strict-clear', role: 'admin', selection: null })
  assert.equal(cleared.value.roleModels.admin, null)
  const catalog = await ctx.typertGateway.invoke({ ...base, namespace: 'megaBoard', method: 'models', args: {} })
  assert.deepEqual(catalog.groups[0].models.map(model => model.id), advertised)
  await assert.rejects(() => invoke({ type: 'set_role_model', commandId: 'strict-bad', role: 'root', selection: null }),
    error => error.code === 'gateway/input-invalid')

  const client = await mountMegaClient(ctx, t)
  const action = await client.remote.megaBoard.action({
    type: 'set_role_model', commandId: 'client-worker', role: 'worker',
    selection: { provider: 'mock', model: 'mock-worker' },
  })
  assert.equal(action.ok, true, JSON.stringify(action))
  const models = await client.remote.megaBoard.models()
  assert.equal(models.ok, true)
  assert.deepEqual(models.value.groups[0].models[2].reasoning.efforts.map(effort => effort.id), ['low', 'high'])
  const snapshot = await client.remote.megaBoard.snapshot()
  assert.deepEqual(snapshot.value.settings.roleModels.worker, { provider: 'mock', model: 'mock-worker' })
  await client.unmount()
})
