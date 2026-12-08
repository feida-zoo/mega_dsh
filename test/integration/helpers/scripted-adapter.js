import { LlmAdapter } from '@deepseek-ai/dsh-llm'

function deferred() {
  let resolve
  const promise = new Promise(res => { resolve = res })
  return { promise, resolve }
}

/** A deterministic model script; execution beneath it is the real DSH loop. */
export class OrganizationAdapter extends LlmAdapter {
  constructor({ workerParallelism = 2, workerCount = 2, invalidOutputOnce = false, stall = 'never', holdUntilRelease = false, useDefaultTimeouts = false, adminTimeoutMs = undefined } = {}) {
    super()
    this.workerCount = workerCount
    this.invalidOutputOnce = invalidOutputOnce
    this.invalidated = false
    this.invalidTargets = new Set()
    this.stall = stall
    this.holdUntilRelease = holdUntilRelease
    this.useDefaultTimeouts = useDefaultTimeouts
    this.adminTimeoutMs = adminTimeoutMs
    this.releaseDeferred = deferred()
    this.stalled = false
    this.startWaiters = new Map()
    this.roles = new Map()
    this.reported = new Set()
    this.workerStarted = new Set()
    this.workerGate = deferred()
    this.workerParallelism = workerParallelism
    this.activeWorkers = new Set()
    this.maxConcurrentWorkers = 0
    this.calls = []
    this.toolNamesBySession = new Map()
  }

  async *stream(options) {
    const sessionId = options.sessionId
    this.toolNamesBySession.set(sessionId, (options.tools ?? []).map(tool => tool.name))
    const allText = options.messages.map(message => (message.content ?? [])
      .filter(block => block.type === 'text').map(block => block.text).join('\n')).join('\n')
    if (allText.includes('You are the ADMIN for a bounded Mega task')) this.roles.set(sessionId, 'admin')
    if (allText.includes('You are the WORKER for a bounded Mega task')) this.roles.set(sessionId, 'worker')
    if (allText.includes('left independent work')) this.invalidTargets.add(sessionId)
    const nativeAgent = this.service?.ctx.agents.get(sessionId)
    const role = nativeAgent && nativeAgent.session.header.origin !== 'subagent' ? 'boss' : this.roles.get(sessionId)
    const route = await this.route(role, sessionId, options.signal)
    options.signal?.throwIfAborted()
    this.calls.push({ sessionId, role, name: route.name ?? 'text' })
    const callId = `call-${sessionId}-${this.calls.length}`
    if (route.name) yield* tool(route.name, route.args, callId)
    else yield* text(route.text)
  }

  waitForWorkers(count) {
    if (this.workerStarted.size >= count) return Promise.resolve()
    const gate = deferred()
    this.startWaiters.set(count, gate)
    return gate.promise
  }

  releaseWork() {
    this.releaseDeferred.resolve()
  }

  async route(role, sessionId, signal) {
    const service = this.service
    const agent = service.ctx.agents.get(sessionId)
    if (role === 'worker') {
      this.activeWorkers.add(sessionId)
      this.maxConcurrentWorkers = Math.max(this.maxConcurrentWorkers, this.activeWorkers.size)
      this.workerStarted.add(sessionId)
      if (this.workerStarted.size >= this.workerParallelism) this.workerGate.resolve()
      for (const [count, gate] of this.startWaiters) if (this.workerStarted.size >= count) gate.resolve()
      try {
        // Both real Worker model calls must arrive before either can proceed.
        await abortable(this.workerGate.promise, signal)
        if (this.holdUntilRelease) await abortable(this.releaseDeferred.promise, signal)
        if (this.stall === 'all' || (this.stall === 'first' && !this.stalled)) {
          this.stalled = true
          await abortable(new Promise(() => {}), signal)
        }
        if (this.invalidOutputOnce && this.invalidTargets.has(sessionId) && !this.invalidated) {
          this.invalidated = true
          return { text: 'Intentionally invalid non-structured output for the first execution' }
        }
        if (!this.reported.has(sessionId)) {
          this.reported.add(sessionId)
          return { name: 'mega_report', args: {
            summary: `Completed bounded work in ${sessionId}`,
            data: { unresolved: [], error: '' },
            evidence: [`Real DSH AgentLoop execution for ${sessionId}`],
            artifacts: [{ name: 'execution-evidence', uri: `mega://artifact/${sessionId}`, description: 'Scripted integration evidence' }],
            unresolved: [], error: '',
          } }
        }
        return { name: 'structured_output', args: {
          summary: `Completed bounded work in ${sessionId}`,
          evidence: [`Real DSH AgentLoop execution for ${sessionId}`],
          artifacts: [{ name: 'execution-evidence', uri: `mega://artifact/${sessionId}`, description: 'Scripted integration evidence' }],
          unresolved: [], error: '',
        } }
      } finally {
        this.activeWorkers.delete(sessionId)
      }
    }
    if (role === 'admin') {
      const current = await service.taskForAgent(agent)
      const status = await service.status(agent)
      const children = status.tasks.filter(task => task.parentId === current.id)
      if (children.length === 0) return { name: 'mega_delegate', args: {
        idempotencyKey: 'admin-plan-v1',
        tasks: [
          { key: 'left', objective: 'Complete left independent work', input: 'left', completionCriteria: ['Return concrete evidence'], dependsOn: [], ...(this.useDefaultTimeouts ? {} : { timeoutMs: service.config.taskTimeoutMs }) },
          { key: 'right', objective: 'Complete right independent work', input: 'right', completionCriteria: ['Return concrete evidence'], dependsOn: [], ...(this.useDefaultTimeouts ? {} : { timeoutMs: service.config.taskTimeoutMs }) },
        ].slice(0, this.workerCount),
      } }
      if (children.some(task => task.status !== 'succeeded')) return { text: 'Workers are still running; awaiting native completion notices.' }
      if (!this.reported.has(sessionId)) {
        this.reported.add(sessionId)
        return { name: 'mega_report', args: {
          summary: 'Both dynamic Workers succeeded', data: { unresolved: [], error: '' },
          evidence: children.map(task => `${task.id}:${task.status}`), artifacts: [], unresolved: [], error: '',
        } }
      }
      return { name: 'structured_output', args: {
        summary: 'Both dynamic Workers succeeded', evidence: children.map(task => `${task.id}:${task.status}`),
        artifacts: [], unresolved: [], error: '',
      } }
    }
    if (role === 'boss') {
      const root = await service.rootForAgent(agent)
      const status = await service.status(agent)
      const children = status.tasks.filter(task => task.id !== root.id)
      if (children.length === 0) return { name: 'mega_delegate', args: {
        idempotencyKey: 'boss-plan-v1',
        tasks: [{ key: 'domain', objective: 'Own the bounded domain and coordinate its work', input: 'Use dynamic Workers', completionCriteria: ['All necessary work has evidence'], dependsOn: [], ...(this.adminTimeoutMs !== undefined ? { timeoutMs: this.adminTimeoutMs } : this.useDefaultTimeouts ? {} : { timeoutMs: Math.max(5000, service.config.taskTimeoutMs) }) }],
      } }
      if (children.some(task => task.status !== 'succeeded')) return { text: 'Admin is running; awaiting native completion.' }
      if (root.status !== 'succeeded') return { name: 'mega_finalize', args: {
        idempotencyKey: 'boss-final-v1', verified: true,
        summary: 'Verified the complete dynamic organization result',
        data: { source: 'scripted DSH integration' }, artifacts: [],
      } }
      return { text: 'Mega integration completed with verified evidence.' }
    }
    throw new Error(`No model script for ${sessionId}`)
  }
}

async function* tool(name, args, id) {
  yield { type: 'block-start', index: 0, blockType: 'tool-call' }
  yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: JSON.stringify(args) }
  yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: JSON.stringify(args) } }
  yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

function abortable(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new Error('Aborted'))
    signal.addEventListener('abort', abort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

async function* text(value) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text: value }
  yield { type: 'block-end', index: 0, block: { type: 'text', text: value } }
  yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

export const CATALOG_EFFORTS = [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }]
export const ADVERTISED_MODELS = ['mock', 'mock-boss', 'mock-admin', 'mock-worker', 'mock-task']

/** The scripted model plus a real advertised catalog and a per-call route log. */
export class RouteRecordingAdapter extends OrganizationAdapter {
  constructor(options) {
    super(options)
    this.routes = []
    this.catalog = [...ADVERTISED_MODELS]
  }

  listModels(provider) {
    return Promise.resolve(this.catalog.map(id => ({ provider, id, name: id })))
  }

  resolveModel(provider, model) {
    return Promise.resolve({ provider, id: model, name: model, reasoning: { efforts: CATALOG_EFFORTS, defaultEffort: 'low' } })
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
