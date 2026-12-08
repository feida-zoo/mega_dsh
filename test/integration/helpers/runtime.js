import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SubagentRuntime } from '@deepseek-ai/dsh-subagent'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import Storage from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as DomainStorage from '@deepseek-ai/dsh-storage-domain'
import { TypertGatewayService } from '@deepseek-ai/dsh-api-gateway'
import * as ClientGateway from '@deepseek-ai/dsh-api-gateway/client'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { apply as mountMegaHost, inject as megaHostInject, Config as MegaHostConfig } from '../../../src/host/index.js'
import { TYPERT, TYPERT_REMOTE } from '../../../src/typert.js'
import { apply as installMegaTools } from '../../../src/host/agent.js'

/**
 * A Host session-query stand-in for cold logs. The real service is a separate
 * Host package; Mega only needs one exact cold inspection, so the test runtime
 * serves it from the same durable JSONL store the runtime already uses.
 */
function sessionQueryDouble(ctx) {
  return {
    async inspectSession(sessionId, read) {
      let handle
      try {
        handle = await ctx.sessionPersistence.open(sessionId, 'read')
      } catch (error) {
        if (error?.name === 'SessionPersistenceNotFoundError') {
          throw Object.assign(new Error(error.message), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' })
        }
        throw error
      }
      try {
        const events = []
        let offset = 0
        for (;;) {
          const page = await handle.read(offset, 5000)
          events.push(...page.events)
          if (!page.events.length) break
          offset += page.events.length
        }
        const context = events.filter(event => event.type === 'request/context').at(-1)?.data ?? null
        const config = events.filter(event => event.type === 'request/header').at(-1)?.data?.header?.config ?? null
        return read({ requestContext: () => context, requestHeader: () => config === null ? undefined : { config } })
      } finally {
        await handle.close()
      }
    },
  }
}

/** Real DSH Host/AgentLoop/Session/Subagent runtime with a scripted model adapter. */
export async function createMegaRuntime(t, adapter, config = {}) {
  const { preset = 'standard', executionMode = 'mega', sessionId = 'boss-root', rootPath, resumeBoss = false, sessionQueryDouble: coldReads = false, maxActiveSubagents = 16, ...limits } = config
  const root = rootPath ?? await mkdtemp(path.join(tmpdir(), 'mega-dsh-integration-'))
  const ctx = new Context()
  ctx.on('agent/error', ({ agent, error }) => t.diagnostic(`Native agent error ${agent.id}: ${String(error?.message ?? error)}`))
  t.after(async () => { await ctx.fiber.dispose() })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(JsonlPersistence, { root: path.join(root, 'sessions'), compression: 'none' })
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(SubagentRuntime, { maxDepth: limits.maxDepth ?? 2, maxActiveSubagents })
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(Storage)
  await ctx.plugin(JsonStorage, { root: path.join(root, 'storage') })
  await ctx.plugin(DomainStorage, { backend: 'json' })
  ctx.provide('agentPresets', {
    presetForSession: () => preset,
    composedPreset: () => preset,
    composeFrom: () => preset,
  })
  ctx.llm.registerAdapter(['mock'], adapter)
  await ctx.plugin(TypertRegistry)
  ctx.provide('remoteAccess', { decide: async () => ({ allowed: true }) })
  if (coldReads) ctx.provide('sessionQuery', sessionQueryDouble(ctx))
  await ctx.plugin(TypertGatewayService, {})
  ctx.effect(() => ctx.typert.register(TYPERT))
  await ctx.plugin({ apply: mountMegaHost, inject: megaHostInject, Config: MegaHostConfig }, {
    maxDepth: 2, maxChildren: 16, maxTreeAgents: 64,
    maxAttempts: 3, taskTimeoutMs: 10000, renewalGraceMs: 1000,
    allowNestedAdmins: false, ...limits,
  })
  const service = ctx.get('megaBoard')
  adapter.service = service
  // Match the installed Loader: Host service and tools live in separate fibers.
  await ctx.plugin({ inject: ['tools', 'megaBoard'], apply: installMegaTools })
  const boss = resumeBoss
    ? (await ctx.agents.resume({ resumeSessionId: sessionId, agentOptions: { provider: 'mock', model: 'mock' } })).agent
    : await ctx.agentLoop.create(sessionId, { provider: 'mock', model: 'mock' }, { cwd: process.cwd() })
  if (executionMode === 'mega' && !resumeBoss) {
    await service.selectMode({ sessionId, executionMode: 'mega', commandId: `test-mode:${sessionId}` }, t.signal)
  }
  return { ctx, service, boss, root, sessionId }
}

export function waitForTask(service, taskId, predicate, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {}
    const timer = setTimeout(() => {
      unsubscribe()
      reject(new Error(`Timed out waiting for task ${taskId}`))
    }, timeoutMs)
    const check = async () => {
      try {
        const task = await service.scheduler.getTask(taskId)
        if (predicate(task)) {
          clearTimeout(timer)
          unsubscribe()
          resolve(task)
        }
      } catch { /* task may not have been adopted yet */ }
    }
    unsubscribe = service.scheduler.onEvent(check)
    void check()
  })
}

/** Owner peer accepted by the Host Typert gateway in the in-process carrier. */
export function ownerPeer(ctx, signal) {
  return {
    id: 'integration-owner-peer', ctx, principal: { kind: 'owner' }, signal,
    interactions: 'none', dispose: async () => {},
  }
}

/** Official Client `$mount` over a labelled in-process unary carrier. */
export async function mountMegaClient(ctx, t) {
  const peer = ownerPeer(ctx, t.signal)
  const client = new Context()
  t.after(async () => { await client.fiber.dispose() })
  client.provide('connection', {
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
  })
  await client.plugin(TypertRegistry)
  await client.plugin(ClientGateway)
  const unmount = await client.remote.$mount(TYPERT_REMOTE)
  return { remote: client.remote, unmount: () => unmount() }
}
