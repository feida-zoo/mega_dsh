import { randomUUID } from 'node:crypto'
import { megaSupervisionSource } from './notice.js'

const text = value => [{ type: 'text', text: value }]
/** DSH rejects a start while the root tree already holds its live native children. */
const NATIVE_CAPACITY_CODE = 'ACTIVATION_LIMIT_REACHED'
const CAPACITY_RETRY_MS = 2000
const minutes = ms => Math.max(1, Math.round(ms / 60000))

function failure(code, message, retryable = true, details = undefined) {
  const error = new Error(message)
  error.code = code
  error.retryable = retryable
  if (details !== undefined) error.details = details
  return error
}

function contentText(blocks = []) {
  return blocks.filter(block => block?.type === 'text').map(block => block.text).join('\n')
}

/** Native DSH spawn adapter. Each execution owns one real SubagentActivation. */
export class SubagentExecutor {
  constructor(ctx, host) {
    this.ctx = ctx
    this.host = host
    this.activations = new Map()
    this.pendingStarts = new Map()
    this.tokenUsage = new Map()
    // One promise per execution, resolved only after the adapter's own cleanup
    // (including Admin descendant disposal) has finished. Settlement waits on it
    // instead of guessing that one event-loop turn is enough.
    this.settlements = new Map()
    // Executions waiting for a native child slot, and the waiters a settled
    // activation wakes. DSH owns the capacity; Mega only waits for it.
    this.queued = new Set()
    this.capacityWaiters = new Set()
  }

  isQueued(executionId) {
    return executionId !== null && executionId !== undefined && this.queued.has(executionId)
  }

  #releaseCapacity() {
    for (const wake of [...this.capacityWaiters]) wake()
  }

  /** Resolve when a native child may have been released, or after a short retry delay. */
  waitForNativeCapacity(signal) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); resolve() }, CAPACITY_RETRY_MS)
      timer.unref?.()
      const cleanup = () => {
        clearTimeout(timer)
        this.capacityWaiters.delete(wake)
        signal.removeEventListener('abort', abort)
      }
      const wake = () => { cleanup(); resolve() }
      const abort = () => { cleanup(); reject(signal.reason ?? new Error('Native admission cancelled')) }
      this.capacityWaiters.add(wake)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
    })
  }

  /**
   * A reached execution deadline is a renewal point, not a stop. The executing
   * Agent is asked for a stage report; an execution that has no native child
   * yet cannot report, so its lease is renewed silently.
   */
  onDeadline({ task, executionId }) {
    const record = this.activations.get(executionId)
    const agent = record?.activation ? this.ctx.agents.get(record.childId) : null
    if (!agent) {
      void this.host.scheduler.extendExecution(task.id, executionId)
        .catch(error => this.host.logError('deadline_renew', error))
      return
    }
    agent.steer({
      id: `mega-${randomUUID()}`, role: 'user', source: megaSupervisionSource(),
      content: text([
        `Mega execution deadline reached: this execution has used its ${minutes(task.timeoutMs)}-minute lease. It is not stopped yet.`,
        'Call mega_report now with a self-contained stage progress report: what is done, what remains, concrete evidence, and unresolved issues. That report renews the lease for another full period.',
        `Without a report within ${minutes(this.host.config.renewalGraceMs)} minutes the execution is stopped and recorded as execution_timeout.`,
      ].join(' ')),
    })
    // An Admin held in its child barrier cannot read the notice it was just
    // steered, so the barrier releases once and the Admin renews for itself.
    if (task.role === 'admin') this.host.adminDeadlineReached?.(task.id)
  }

  observeSessionEvent(session, event) {
    if (!this.tokenUsage.has(session.id) || event.type !== 'assistant/message') return
    const usage = event.data.usage
    if (!usage) return
    const amount = usage.totalTokens ?? ((usage.inputTokens ?? 0) + (usage.outputTokens ?? 0))
    this.tokenUsage.set(session.id, (this.tokenUsage.get(session.id) ?? 0) + amount)
  }

  withUsage(error, childId) {
    error.usage = { amount: this.tokenUsage.get(childId) ?? 0 }
    return error
  }

  abortFailure(reason, executionId) {
    const error = failure(
      typeof reason?.code === 'string' ? reason.code : 'execution_aborted',
      typeof reason?.message === 'string' ? reason.message : 'Execution aborted before it could run',
      false,
      { executionId },
    )
    if (reason?.details !== undefined) error.details = reason.details
    return error
  }

  async execute({ task, executionId, attempt, signal }) {
    const settlement = Promise.withResolvers()
    this.settlements.set(executionId, settlement.promise)
    try {
      return await this.#run({ task, executionId, attempt, signal })
    } finally {
      settlement.resolve()
      this.settlements.delete(executionId)
    }
  }

  async #run({ task, executionId, attempt, signal }) {
    if (task.container || task.role === 'boss') {
      throw failure('invalid_root_execution', 'The existing root Boss Agent must not be spawned by the executor', false)
    }
    let parent
    this.queued.add(executionId)
    try {
      parent = await this.host.resolveParentAgent(task, signal)
    } catch (error) {
      error.code ??= 'parent_unavailable'
      error.retryable ??= false
      throw error
    } finally {
      this.queued.delete(executionId)
    }
    const dependencies = await Promise.all(task.dependsOn.map(id => this.host.scheduler.getTask(id)))

    const prompt = this.taskPrompt(task, executionId, attempt, dependencies)
    // A durable per-task route wins over the configured role default; an
    // absent one keeps the existing role-default/native-inheritance behavior.
    const agentOptions = this.host.roleAgentOptions(task.role, task.model)
    // Reserve the public local-child identity before publication. Tool
    // preparation in the child can then resolve its task without a startup race.
    const childId = `mega-${randomUUID()}`
    const pending = { parent, childId, taskId: task.id, executionId, roleModel: agentOptions ?? null }
    this.host.bindExecution(pending)
    let activation
    let disposedByAbort = false
    const controller = new AbortController()
    const onAbort = () => {
      controller.abort(signal.reason)
      if (!activation) return
      disposedByAbort = true
      void activation.dispose().catch(error => this.host.logError('subagent_dispose', error))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
    // One promise per execution covers the whole admission, including waits for
    // native capacity, so disposal and settlement never see a half-started child.
    const admission = Promise.withResolvers()
    admission.promise.catch(() => {})
    this.pendingStarts.set(executionId, { ...pending, promise: admission.promise, controller })
    try {
      for (;;) {
        try {
          activation = await this.ctx.subagents.startActivation({
            provider: 'spawn', childId,
            label: `${task.role}:${task.objective.slice(0, 80)}`,
            delivery: 'parent',
            signal: controller.signal,
            parent,
            prompt: text(prompt),
            // Fresh spawn inherits the parent's exact Mega preset revision without
            // copying its conversation. Role/depth policy is enforced by Mega tools.
            maxDepth: this.host.config.maxDepth,
            outputSchema: nativeResultSchema,
            ...agentOptions ? { agentOptions } : {},
          })
          break
        } catch (error) {
          // DSH admits a bounded number of live native children per root tree.
          // A rejected start is not a task failure: wait for a slot and retry.
          if (error?.code !== NATIVE_CAPACITY_CODE || controller.signal.aborted) throw error
          this.queued.add(executionId)
          try {
            await this.waitForNativeCapacity(controller.signal)
          } finally {
            this.queued.delete(executionId)
          }
        }
      }
      admission.resolve(activation)
      // An abort while the publication promise was pending cannot reach the
      // abort listener (it never saw an Activation), so dispose the published
      // Activation here instead of leaking a live native child.
      if (signal.aborted) {
        await activation.dispose().catch(error => this.host.logError('subagent_dispose', error))
        throw this.abortFailure(signal.reason, executionId)
      }
    } catch (error) {
      admission.reject(error)
      this.pendingStarts.delete(executionId)
      signal.removeEventListener('abort', onAbort)
      this.host.unbindExecution(executionId)
      this.#releaseCapacity()
      throw error
    }
    this.tokenUsage.set(childId, 0)
    const record = { ...pending, activation, controller }
    this.activations.set(executionId, record)
    this.host.bindExecution(record)
    this.pendingStarts.delete(executionId)
    this.#releaseCapacity()
    if (signal.aborted) {
      // The abort listener only disposes an Activation it has already observed;
      // close the accept→assign window before waiting on the native result.
      signal.removeEventListener('abort', onAbort)
      this.activations.delete(executionId)
      this.host.unbindExecution(executionId)
      if (!disposedByAbort) await activation.dispose().catch(error => this.host.logError('subagent_dispose', error))
      throw this.abortFailure(signal.reason, executionId)
    }
    try {
      const result = await activation.result
      if (result.stopReason !== 'completed') {
        const error = failure(
          `subagent_${result.stopReason}`,
          result.diagnostic || `Subagent stopped: ${result.stopReason}`,
          result.stopReason !== 'aborted',
          { childId, stopReason: result.stopReason, output: contentText(result.output).slice(0, 2000) },
        )
        error.usage = { amount: this.tokenUsage.get(childId) ?? 0 }
        throw error
      }
      if (!result.structured || typeof result.structured !== 'object') {
        throw this.withUsage(failure('invalid_output', 'Subagent did not submit the required structured result', true, {
          childId, output: contentText(result.output).slice(0, 2000),
        }), childId)
      }
      const structured = result.structured
      if (typeof structured.summary !== 'string' || structured.summary.trim().length === 0) {
        throw this.withUsage(failure('invalid_output', 'Structured result summary must be non-empty', true, { childId }), childId)
      }
      const reportedError = typeof structured.error === 'string' ? structured.error.trim() : ''
      const unresolved = Array.isArray(structured.unresolved)
        ? structured.unresolved.filter(item => typeof item === 'string' && item.trim().length > 0)
        : []
      if (reportedError || unresolved.length > 0) {
        throw this.withUsage(failure('execution_incomplete', 'Subagent explicitly reported an error or unresolved work', true, {
          childId, error: reportedError || null, unresolved,
        }), childId)
      }
      const usage = this.tokenUsage.get(childId) ?? 0
      return {
        summary: structured.summary,
        data: {
          ...structured,
          nativeOutput: contentText(result.output),
          unresolved: structured.unresolved ?? [],
        },
        artifacts: (structured.artifacts ?? []).map((artifact, index) => ({
          id: artifact.id ?? `${childId}:artifact:${index + 1}`,
          name: artifact.name ?? `Artifact ${index + 1}`,
          uri: artifact.uri ?? null,
          mimeType: artifact.mimeType ?? null,
          data: artifact.data ?? null,
          metadata: { description: artifact.description ?? '' },
        })),
        usage: { amount: usage },
        metadata: { childId, stopReason: result.stopReason, diagnostic: result.diagnostic ?? null },
      }
    } finally {
      signal.removeEventListener('abort', onAbort)
      if (task.role === 'admin') {
        await this.disposeDescendants(childId, { code: 'parent_closed', message: 'The Mega Admin execution ended' })
      }
      this.activations.delete(executionId)
      this.host.unbindExecution(executionId)
      this.#releaseCapacity()
    }
  }

  /** Reproduce Mega's former child-first cleanup without relying on native parent ownership. */
  async disposeDescendants(parentId, reason = { code: 'parent_cleanup', message: 'Parent execution ended' }) {
    const abortReason = reason instanceof Error
      ? reason
      : failure(reason?.code ?? 'parent_cleanup', reason?.message ?? 'Parent execution ended', false)
    const records = new Map()
    const queue = [parentId]
    for (let index = 0; index < queue.length; index += 1) {
      const current = queue[index]
      for (const record of [...this.activations.values(), ...this.pendingStarts.values()]) {
        if (record.parent.id !== current || records.has(record.executionId)) continue
        records.set(record.executionId, record)
        queue.push(record.childId)
      }
    }
    const disposed = await Promise.allSettled([...records.values()].reverse().map(async record => {
      // The abort reason must be a real failure with retryable:false, or a child
      // whose parent closed would be auto-retried against a dead native parent.
      record.controller.abort(abortReason)
      const activation = record.activation ?? await record.promise.catch(() => null)
      await activation?.dispose()
    }))
    for (const result of disposed) {
      if (result.status === 'rejected') this.host.logError('subagent_dispose', result.reason)
    }
    this.#releaseCapacity()
  }

  async whenSettled(executionIds = undefined) {
    const selected = executionIds ? new Set(executionIds) : null
    const pick = entries => [...entries].filter(([executionId]) => !selected || selected.has(executionId))
    for (let pass = 0; pass < 3; pass += 1) {
      const active = pick(this.activations).map(([, record]) => record.activation.result)
      const starting = pick(this.pendingStarts).map(([, record]) => record.promise.then(activation => activation.result))
      // The adapter's own finally (Admin descendant disposal) runs after the
      // Activation result resolves, so its completion promise is part of
      // settlement; one event-loop turn alone was never a guarantee.
      const completions = pick(this.settlements).map(([, promise]) => promise)
      if (active.length + starting.length + completions.length === 0) return
      await Promise.allSettled([...active, ...starting, ...completions])
      await new Promise(resolve => setImmediate(resolve))
      if (pick(this.activations).length + pick(this.pendingStarts).length + pick(this.settlements).length === 0) return
    }
  }

  taskPrompt(task, executionId, attempt, dependencies = []) {
    return [
      `You are the ${task.role.toUpperCase()} for a bounded Mega task.`,
      `Root Boss session: ${task.sessionId}`,
      `Task ID: ${task.id}`,
      `Execution ID: ${executionId}`,
      `Attempt: ${attempt}`,
      `Objective: ${task.objective}`,
      `Input: ${JSON.stringify(task.input)}`,
      `Completion criteria: ${JSON.stringify(task.completionCriteria)}`,
      `Dependencies already satisfied: ${JSON.stringify(task.dependsOn)}`,
      dependencies.length ? `Succeeded dependency results: ${JSON.stringify(dependencies.map(dependency => ({ id: dependency.id, result: dependency.result, artifacts: dependency.artifacts })))}` : '',
      task.role === 'admin'
        ? 'Decide from the actual objective whether to create Workers with mega_delegate. Supervise their results, replace failures when useful, and do not report completion while necessary work is unfinished. Mega accepts structured_output only after every Worker has succeeded, and a recorded structured output locks every tool, so recover a failed Worker with mega_retry (while attempts remain) or a replacement mega_delegate before finishing.'
        : 'Execute only this bounded task. You cannot create more Agents. Use authorized tools as needed and preserve concrete evidence.',
      'Before finishing, call mega_report with a complete self-contained summary, evidence, artifacts and unresolved issues. Then call structured_output with the same complete result.',
      'unresolved means only work you were asked to do and did not finish, and a non-empty unresolved fails the attempt. Verification limits you could not remove (a read-only constraint, out of scope, an unreachable source) are caveats. Discovered project defects belong in findings.',
      'Keep report payloads compact: a summary of at most about 2000 characters, small flat data, and long tables or transcripts in files listed as artifacts.',
      'Never claim success for missing, failed, or incomplete work. Do not include credentials in reports.',
      this.retryFeedback(task),
    ].filter(Boolean).join('\n\n')
  }

  /**
   * Why the previous attempt of this task was rejected. Without it a fresh
   * Agent repeats the same ending, which is how a retry budget is spent.
   */
  retryFeedback(task) {
    const previous = [...task.executions ?? []].reverse().find(entry => entry.outcome !== 'running' && entry.error)
    if (!previous) return ''
    const error = previous.error
    const unresolved = Array.isArray(error.details?.unresolved) ? error.details.unresolved : []
    const clip = (value, max) => typeof value === 'string' && value.length > max ? `${value.slice(0, max)}…` : value
    return [
      `Your previous attempt (attempt ${previous.attempt}) was rejected: ${error.code} — ${error.message}.`,
      error.details?.error ? `It reported this error: ${clip(error.details.error, 400)}` : '',
      unresolved.length > 0 ? `It reported unresolved work:\n${unresolved.slice(0, 8).map(item => `- ${clip(item, 300)}`).join('\n')}` : '',
      error.details?.output ? `Its last message was: ${clip(error.details.output, 1200)}` : '',
      'Do not repeat that ending. Move verification limits to caveats, recover every failed Worker before finishing, and submit the complete result with mega_report and then structured_output.',
    ].filter(Boolean).join('\n')
  }
}

export const nativeResultSchema = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    evidence: { type: 'array', items: { type: 'string' } },
    artifacts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' }, name: { type: 'string' }, uri: { oneOf: [{ type: 'string' }, { type: 'null' }] },
          mimeType: { oneOf: [{ type: 'string' }, { type: 'null' }] }, description: { type: 'string' }, data: {},
        },
        required: ['name', 'uri'],
        additionalProperties: false,
      },
    },
    unresolved: { type: 'array', items: { type: 'string' } },
    findings: { type: 'array', items: { type: 'string' } },
    caveats: { type: 'array', items: { type: 'string' } },
    error: { type: 'string' },
  },
  required: ['summary', 'evidence', 'artifacts', 'unresolved', 'error'],
  additionalProperties: false,
}
