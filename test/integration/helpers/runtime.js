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
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { apply as mountMegaHost, inject as megaHostInject, Config as MegaHostConfig } from '../../../src/host/index.js'
import { TYPERT } from '../../../src/typert.js'
import { apply as installMegaTools } from '../../../src/host/agent.js'

/** Real DSH Host/AgentLoop/Session/Subagent runtime with a scripted model adapter. */
export async function createMegaRuntime(t, adapter, config = {}) {
  const { preset = 'standard', executionMode = 'mega', sessionId = 'boss-root', rootPath, resumeBoss = false, ...limits } = config
  const root = rootPath ?? await mkdtemp(path.join(tmpdir(), 'mega-dsh-integration-'))
  const ctx = new Context()
  ctx.on('agent/error', ({ agent, error }) => t.diagnostic(`Native agent error ${agent.id}: ${String(error?.message ?? error)}`))
  t.after(async () => { await ctx.fiber.dispose() })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(JsonlPersistence, { root: path.join(root, 'sessions'), compression: 'none' })
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(SubagentRuntime, { maxDepth: limits.maxDepth ?? 2, maxActiveSubagents: 16 })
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
  await ctx.plugin(TypertGatewayService, {})
  ctx.effect(() => ctx.typert.register(TYPERT))
  await ctx.plugin({ apply: mountMegaHost, inject: megaHostInject, Config: MegaHostConfig }, {
    maxDepth: 2, maxChildren: 16, maxAgents: 64, maxConcurrent: 4,
    maxAttempts: 3, taskTimeoutMs: 10000, tokenBudget: 500000,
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
