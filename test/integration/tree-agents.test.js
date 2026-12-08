import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, ownerPeer } from './helpers/runtime.js'

const task = key => ({
  key, objective: `Bounded Admin ${key}`, input: key,
  completionCriteria: ['Return concrete evidence'], dependsOn: [],
})

/**
 * An Admin that never answers keeps its task live for the whole assertion
 * window, instead of looping on a rejected delegation or settling early.
 */
class HeldAdminAdapter extends OrganizationAdapter {
  async route(role, sessionId, signal) {
    if (role === 'admin') {
      await new Promise((_, reject) => {
        const abort = () => reject(signal?.reason ?? new Error('Aborted'))
        if (signal?.aborted) return abort()
        signal?.addEventListener('abort', abort, { once: true })
      })
    }
    return super.route(role, sessionId, signal)
  }
}

test('the per-tree live Agent limit is a Mega setting that gates delegation and survives restart', { timeout: 20000 }, async t => {
  const { ctx, service, boss, root: storageRoot } = await createMegaRuntime(t, new HeldAdminAdapter())
  await service.prepareAgent(boss)
  assert.equal(service.currentSnapshot().settings.maxTreeAgents, 64)

  // The setting travels through the strict Host Typert boundary.
  const base = { peer: ownerPeer(ctx, t.signal), signal: t.signal }
  const invoke = request => ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: { request },
  })
  const accepted = await invoke({ type: 'set_tree_agent_limit', commandId: 'agent-limit-2', limit: 2 })
  assert.equal(accepted.accepted, true)
  assert.equal(accepted.value.maxTreeAgents, 2)
  const snapshot = await ctx.typertGateway.invoke({ ...base, namespace: 'megaBoard', method: 'snapshot', args: {} })
  assert.equal(snapshot.settings.maxTreeAgents, 2)
  // The ceiling is never "unlimited", and a replayed command keeps its first value.
  await assert.rejects(() => invoke({ type: 'set_tree_agent_limit', commandId: 'agent-limit-null', limit: null }), /positive/)
  await assert.rejects(() => service.action({ type: 'set_tree_agent_limit', commandId: 'agent-limit-zero', limit: 0 }, t.signal), /positive/)
  await invoke({ type: 'set_tree_agent_limit', commandId: 'agent-limit-2', limit: 2 })
  assert.equal(service.currentSnapshot().settings.maxTreeAgents, 2)

  const root = await service.ensureBoss(boss, 'Per-tree live Agent limit')
  const first = await service.delegate(boss, {
    idempotencyKey: 'limit-plan-1', tasks: [task('one'), task('two')],
  }, t.signal)
  assert.equal(first.ok, true)
  assert.equal(first.tasks.length, 2)

  // The model-visible tool rejects the next delegation with the tree's own numbers.
  await assert.rejects(() => service.delegate(boss, {
    idempotencyKey: 'limit-plan-2', tasks: [task('three')],
  }, t.signal), error => error.code === 'agent_limit'
    && error.details.live === 2
    && error.details.limit === 2
    && /per-tree limit of 2/.test(error.message))
  assert.equal((await service.scheduler.getTask(root.id)).childIds.length, 2)

  // Raising the ceiling admits the same command key; cancelling frees a slot.
  await service.action({ type: 'set_tree_agent_limit', commandId: 'agent-limit-3', limit: 3 }, t.signal)
  assert.equal((await service.delegate(boss, { idempotencyKey: 'limit-plan-2', tasks: [task('three')] }, t.signal)).ok, true)
  await service.action({ type: 'cancel', taskId: first.tasks[0].id, commandId: 'cancel-one' }, t.signal)
  assert.equal((await service.delegate(boss, { idempotencyKey: 'limit-plan-3', tasks: [task('four')] }, t.signal)).ok, true)

  // A full tree never blocks another Boss Session.
  const second = await ctx.agentLoop.create('second-root', { provider: 'mock', model: 'mock' }, { cwd: process.cwd() })
  await service.selectMode({ sessionId: second.id, executionMode: 'mega', commandId: 'test-mode:second-root' }, t.signal)
  await service.ensureBoss(second, 'Independent second objective')
  const independent = await service.delegate(second, {
    idempotencyKey: 'second-plan-1', tasks: [task('five'), task('six')],
  }, t.signal)
  assert.equal(independent.ok, true)
  assert.equal(service.currentSnapshot().trees.length, 2)

  await service.close()
  await ctx.fiber.dispose()
  const restarted = await createMegaRuntime(t, new HeldAdminAdapter(), { rootPath: storageRoot, resumeBoss: true })
  assert.equal(restarted.service.currentSnapshot().settings.maxTreeAgents, 3)
  await restarted.ctx.fiber.dispose()
})
