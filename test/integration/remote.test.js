import test from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import * as ClientGateway from '@deepseek-ai/dsh-api-gateway/client'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime } from './helpers/runtime.js'
import { TYPERT_REMOTE } from '../../src/typert.js'

function ownerPeer(ctx, signal) {
  return {
    id: 'integration-owner-peer', ctx, principal: { kind: 'owner' }, signal,
    interactions: 'none', dispose: async () => {},
  }
}

test('strict Host Remote invokes actions and streams authoritative snapshots', { timeout: 15000 }, async t => {
  const { ctx, service, boss } = await createMegaRuntime(t, new OrganizationAdapter())
  const root = await service.ensureBoss(boss, 'Remote integration objective')
  const base = { peer: ownerPeer(ctx, t.signal), signal: t.signal }
  const snapshot = await ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'snapshot', args: {},
  })
  assert.equal(snapshot.trees.length, 1)
  assert.equal(snapshot.capabilities.nativeSubagents, true)

  const paused = await ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: {
      request: { type: 'pause', taskId: root.id, commandId: 'remote-pause' },
    },
  })
  assert.equal(paused.accepted, true)
  assert.equal(paused.value.paused, true)
  const replayed = await ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: {
      request: { type: 'pause', taskId: root.id, commandId: 'remote-pause' },
    },
  })
  assert.equal(replayed.value.revision, paused.value.revision)
  const appended = await ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: {
      request: {
        type: 'add_task', parentId: root.id, commandId: 'remote-paused-admin',
        objective: 'Admin appended while paused', completionCriteria: [],
      },
    },
  })
  assert.equal(appended.value[0].timeoutMs, null)

  const stream = await ctx.typertGateway.stream({
    ...base, namespace: 'megaBoard', method: 'watch', args: {},
  })
  const iterator = stream[Symbol.asyncIterator]()
  assert.equal((await iterator.next()).value.trees[0].rootTaskId, root.id)
  await ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: {
      request: { type: 'resume', taskId: root.id, commandId: 'remote-resume' },
    },
  })
  let resumed
  for (let index = 0; index < 10; index += 1) {
    resumed = (await iterator.next()).value
    if (!resumed.trees[0].tasks[0].paused) break
  }
  assert.equal(resumed.trees[0].tasks[0].paused, false)
  await iterator.return()

  await assert.rejects(() => ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: { request: { type: 'pause' } },
  }), error => error.code === 'gateway/input-invalid')
})

test('UI budget payloads pass the strict Host Typert boundary', { timeout: 15000 }, async t => {
  const { ctx, service, boss } = await createMegaRuntime(t, new OrganizationAdapter())
  await service.ensureBoss(boss, 'Strict budget boundary')
  const base = { peer: ownerPeer(ctx, t.signal), signal: t.signal }
  const invoke = request => ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: { request },
  })
  await invoke({ type: 'set_default_budget', commandId: 'strict-null-default', limit: null })
  await invoke({ type: 'set_default_budget', commandId: 'strict-custom-default', limit: 500000 })
  await invoke({ type: 'set_tree_budget', commandId: 'strict-custom-tree', sessionId: boss.id, limit: 250 })
  await invoke({ type: 'set_tree_budget', commandId: 'strict-null-tree', sessionId: boss.id, limit: null })
  await invoke({ type: 'clear_tree_budget', commandId: 'strict-clear-tree', sessionId: boss.id })
  assert.equal(service.currentSnapshot().trees[0].budgetLimit, 500000)
  await invoke({ type: 'set_tree_budget', commandId: 'strict-tree-id', treeId: `boss:${boss.id}`, limit: 321 })
  assert.equal(service.currentSnapshot().trees[0].budgetLimit, 321)
  const snapshot = await ctx.typertGateway.invoke({ ...base, namespace: 'megaBoard', method: 'snapshot', args: {} })
  assert.equal(snapshot.settings.overrides[0].treeId, `boss:${boss.id}`)
})

test('budget defaults and per-tree overrides are idempotent and survive restart', { timeout: 15000 }, async t => {
  const { ctx, service, boss, root: storageRoot } = await createMegaRuntime(t, new OrganizationAdapter())
  await service.ensureBoss(boss, 'Budget settings persistence')
  assert.equal(service.currentSnapshot().settings.defaultBudget, null)
  await assert.rejects(() => service.action({ type: 'set_default_budget', commandId: 'invalid-zero', limit: 0 }, t.signal), /positive/)
  await service.action({ type: 'set_default_budget', commandId: 'default-100k', limit: 100000 }, t.signal)
  assert.equal(service.currentSnapshot().trees[0].budgetLimit, 100000)
  assert.equal(service.currentSnapshot().trees[0].budgetSource, 'default')
  await service.action({ type: 'set_tree_budget', commandId: 'tree-unlimited', sessionId: boss.id, limit: null }, t.signal)
  assert.equal(service.currentSnapshot().trees[0].budgetLimit, null)
  assert.equal(service.currentSnapshot().trees[0].budgetSource, 'override')
  await service.action({ type: 'clear_tree_budget', commandId: 'clear-tree', sessionId: boss.id }, t.signal)
  assert.equal(service.currentSnapshot().trees[0].budgetLimit, 100000)
  await service.action({ type: 'set_default_budget', commandId: 'default-unlimited', limit: null }, t.signal)
  await service.action({ type: 'set_default_budget', commandId: 'default-100k', limit: 100000 }, t.signal)
  assert.equal(service.currentSnapshot().settings.defaultBudget, null, 'replayed command must not overwrite newer settings')

  await service.close()
  const restarted = await createMegaRuntime(t, new OrganizationAdapter(), { rootPath: storageRoot })
  assert.equal(restarted.service.currentSnapshot().settings.defaultBudget, null)
  assert.equal(restarted.service.currentSnapshot().trees[0].budgetLimit, null)
  await restarted.ctx.fiber.dispose()
})

test('a Session-scoped snapshot and watch carry only that Session', { timeout: 15000 }, async t => {
  const { ctx, service, boss } = await createMegaRuntime(t, new OrganizationAdapter())
  await service.ensureBoss(boss, 'Scoped objective')
  const second = await ctx.agentLoop.create('second-root', { provider: 'mock', model: 'mock' }, { cwd: process.cwd() })
  await service.selectMode({ sessionId: second.id, executionMode: 'mega', commandId: 'test-mode:second-root' }, t.signal)
  await service.ensureBoss(second, 'Other objective')
  const base = { peer: ownerPeer(ctx, t.signal), signal: t.signal }
  const invoke = (method, args) => ctx.typertGateway.invoke({ ...base, namespace: 'megaBoard', method, args })

  const scoped = await invoke('snapshot', { sessionId: boss.id })
  assert.deepEqual(scoped.trees.map(tree => tree.bossSessionId), [boss.id])
  assert.deepEqual(scoped.bindings.map(binding => binding.sessionId), [boss.id])
  const everything = await invoke('snapshot', {})
  assert.deepEqual(everything.trees.map(tree => tree.bossSessionId).sort(), [boss.id, second.id].sort())
  assert.equal(everything.bindings.length, 2)

  const stream = await ctx.typertGateway.stream({ ...base, namespace: 'megaBoard', method: 'watch', args: { sessionId: second.id } })
  const iterator = stream[Symbol.asyncIterator]()
  const first = (await iterator.next()).value
  assert.deepEqual(first.trees.map(tree => tree.bossSessionId), [second.id])
  await service.action({ type: 'pause', taskId: `boss:${boss.id}`, commandId: 'scoped-pause' }, t.signal)
  const next = (await iterator.next()).value
  assert.deepEqual(next.trees.map(tree => tree.bossSessionId), [second.id], 'a publication for another Session stays scoped')
  await iterator.return()
})

test('a Session history window is enforced by the strict Host boundary', { timeout: 15000 }, async t => {
  const { ctx, service, boss } = await createMegaRuntime(t, new OrganizationAdapter())
  const first = await service.ensureBoss(boss, 'First objective')
  const second = await service.ensureBoss(boss, 'Second objective', {
    rootId: `boss:${boss.id}:2`, userMessageSeq: 2,
  })
  const base = { peer: ownerPeer(ctx, t.signal), signal: t.signal }
  const invoke = (method, args) => ctx.typertGateway.invoke({ ...base, namespace: 'megaBoard', method, args })

  const latest = await invoke('snapshot', { sessionId: boss.id, window: { history: 0 } })
  assert.equal(latest.treeCount, 2)
  assert.deepEqual(latest.trees.map(tree => tree.id), [second.id])
  const older = await invoke('snapshot', { sessionId: boss.id, window: { history: 1 } })
  assert.deepEqual(older.trees.map(tree => tree.id), [second.id, first.id])
  assert.equal(older.treeCount, 2)
  assert.equal(older.trees[1].id, first.id)

  const globalLatest = await invoke('snapshot', { window: { latestPerSession: true } })
  assert.deepEqual(globalLatest.trees.map(tree => tree.id), [second.id])
  assert.equal(globalLatest.treeCount, 2)

  const stream = await ctx.typertGateway.stream({
    ...base, namespace: 'megaBoard', method: 'watch', args: { sessionId: boss.id, window: { history: 0 } },
  })
  const iterator = stream[Symbol.asyncIterator]()
  const frame = (await iterator.next()).value
  assert.deepEqual(frame.trees.map(tree => tree.id), [second.id])
  assert.equal(frame.treeCount, 2)
  await iterator.return()

  await assert.rejects(
    () => invoke('snapshot', { sessionId: boss.id, window: { history: -1 } }),
    error => error.code === 'gateway/input-invalid',
  )
})

test('official Client $mount installs callable megaBoard namespace', { timeout: 15000 }, async t => {
  const { ctx, service, boss } = await createMegaRuntime(t, new OrganizationAdapter())
  const root = await service.ensureBoss(boss, 'Client mount objective')
  const peer = ownerPeer(ctx, t.signal)
  const client = new Context()
  t.after(async () => { await client.fiber.dispose() })
  const connection = {
    interactions: 'none', isLoopback: true,
    generation: { getSnapshot: () => undefined },
    start: () => ({ stop() {} }),
    openWebSocket: () => { throw new Error('No WebSocket in the in-process test carrier') },
    rpc: {
      call: async (_path, endpoint, payload, signal) => {
        const separator = endpoint.indexOf('/')
        try {
          const value = await ctx.typertGateway.invoke({
            namespace: endpoint.slice(0, separator), method: endpoint.slice(separator + 1),
            args: payload.args, peer, signal,
          })
          return { ok: true, value }
        } catch (error) {
          return { ok: false, error: { code: error.code ?? 'gateway/internal', message: error.message, details: error.details ?? {} } }
        }
      },
      open: () => { throw new Error('This unary test carrier declares no stream') },
    },
  }
  client.provide('connection', connection)
  await client.plugin(TypertRegistry)
  await client.plugin(ClientGateway)
  const unmount = await client.remote.$mount(TYPERT_REMOTE)
  const result = await client.remote.megaBoard.snapshot(undefined, { latestPerSession: true })
  assert.equal(result.ok, true)
  assert.equal(result.value.trees[0].rootTaskId, root.id)
  assert.equal(result.value.treeCount, 1)
  // The mounted descriptor takes the Session scope and window plus the signal.
  const scoped = await client.remote.megaBoard.snapshot(boss.id, { history: 0 })
  assert.equal(scoped.ok, true, JSON.stringify(scoped))
  assert.deepEqual(scoped.value.trees.map(tree => tree.bossSessionId), [boss.id])
  assert.equal(scoped.value.treeCount, 1)
  const action = await client.remote.megaBoard.action({ type: 'pause', taskId: root.id, commandId: 'client-pause' })
  assert.equal(action.ok, true)
  assert.equal(action.value.value.paused, true)
  const budget = await client.remote.megaBoard.action({ type: 'set_default_budget', commandId: 'client-null-budget', limit: null })
  assert.equal(budget.ok, true, JSON.stringify(budget))
  const custom = await client.remote.megaBoard.action({ type: 'set_default_budget', commandId: 'client-custom-budget', limit: 500000 })
  assert.equal(custom.ok, true, JSON.stringify(custom))
  const customTree = await client.remote.megaBoard.action({ type: 'set_tree_budget', commandId: 'client-custom-tree', sessionId: boss.id, limit: 250 })
  assert.equal(customTree.ok, true, JSON.stringify(customTree))
  const tree = await client.remote.megaBoard.action({ type: 'set_tree_budget', commandId: 'client-null-tree', sessionId: boss.id, limit: null })
  assert.equal(tree.ok, true, JSON.stringify(tree))
  const clear = await client.remote.megaBoard.action({ type: 'clear_tree_budget', commandId: 'client-clear-tree', sessionId: boss.id })
  assert.equal(clear.ok, true, JSON.stringify(clear))
  await unmount()
})
