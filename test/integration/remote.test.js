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
  assert.equal((await iterator.next()).value.trees[0].tasks[0].paused, false)
  await iterator.return()

  await assert.rejects(() => ctx.typertGateway.invoke({
    ...base, namespace: 'megaBoard', method: 'action', args: { request: { type: 'pause' } },
  }), error => error.code === 'gateway/input-invalid')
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
  const result = await client.remote.megaBoard.snapshot()
  assert.equal(result.ok, true)
  assert.equal(result.value.trees[0].rootTaskId, root.id)
  const action = await client.remote.megaBoard.action({ type: 'pause', taskId: root.id, commandId: 'client-pause' })
  assert.equal(action.ok, true)
  assert.equal(action.value.value.paused, true)
  await unmount()
})
