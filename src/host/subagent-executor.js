import { randomUUID } from 'node:crypto'

const text = value => [{ type: 'text', text: value }]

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

  async execute({ task, executionId, attempt, signal }) {
    if (task.container || task.role === 'boss') {
      throw failure('invalid_root_execution', 'The existing root Boss Agent must not be spawned by the executor', false)
    }
    let parent
    try {
      parent = await this.host.resolveParentAgent(task, signal)
    } catch (error) {
      error.code ??= 'parent_unavailable'
      error.retryable ??= false
      throw error
    }
    const dependencies = await Promise.all(task.dependsOn.map(id => this.host.scheduler.getTask(id)))

    const prompt = this.taskPrompt(task, executionId, attempt, dependencies)
    // A configured role default overrides the parent's inherited route; an
    // absent one keeps native inheritance.
    const agentOptions = this.host.roleAgentOptions(task.role)
    // Reserve the public local-child identity before publication. Tool
    // preparation in the child can then resolve its task without a startup race.
    const childId = `mega-${randomUUID()}`
    const pending = { parent, childId, taskId: task.id, executionId, roleModel: agentOptions ?? null }
    this.host.bindExecution(pending)
    let activation
    try {
      const starting = this.ctx.subagents.startActivation({
        provider: 'spawn', childId,
        label: `${task.role}:${task.objective.slice(0, 80)}`,
        delivery: 'parent',
        signal,
        request: {
          parent,
          prompt: text(prompt),
          // Fresh spawn inherits the parent's exact Mega preset revision without
          // copying its conversation. Role/depth policy is enforced by Mega tools.
          maxDepth: this.host.config.maxDepth,
          outputSchema: nativeResultSchema,
          ...agentOptions ? { agentOptions } : {},
        },
      })
      this.pendingStarts.set(executionId, starting)
      activation = await starting
    } catch (error) {
      this.pendingStarts.delete(executionId)
      this.host.unbindExecution(executionId)
      throw error
    }
    this.tokenUsage.set(childId, 0)
    const record = { ...pending, activation }
    this.activations.set(executionId, record)
    this.host.bindExecution(record)
    this.pendingStarts.delete(executionId)
    const onAbort = () => {
      void activation.dispose().catch(error => this.host.logError('subagent_dispose', error))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
    try {
      const result = await activation.result
      if (result.stopReason !== 'completed') {
        const error = failure(
          `subagent_${result.stopReason}`,
          result.diagnostic || `Subagent stopped: ${result.stopReason}`,
          result.stopReason !== 'aborted',
          { childId, stopReason: result.stopReason },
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
      this.activations.delete(executionId)
      this.host.unbindExecution(executionId)
    }
  }

  async whenSettled(executionIds = undefined) {
    const selected = executionIds ? new Set(executionIds) : null
    const active = [...this.activations.values()]
      .filter(record => !selected || selected.has(record.executionId))
      .map(record => record.activation.result)
    const starting = [...this.pendingStarts.entries()]
      .filter(([executionId]) => !selected || selected.has(executionId))
      .map(([, promise]) => promise.then(activation => activation.result))
    await Promise.allSettled([...active, ...starting])
    // Activation settlement resolves before the adapter's own finally callback;
    // cross one event-loop boundary so executionById is actually cleaned up.
    await new Promise(resolve => setImmediate(resolve))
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
        ? 'Decide from the actual objective whether to create Workers with mega_delegate. Supervise their results, replace failures when useful, and do not report completion while necessary work is unfinished.'
        : 'Execute only this bounded task. You cannot create more Agents. Use authorized tools as needed and preserve concrete evidence.',
      'Before finishing, call mega_report with a complete self-contained summary, evidence, artifacts and unresolved issues. Then call structured_output with the same complete result.',
      'For review/audit tasks, put discovered project defects in findings, not unresolved. unresolved means only work remaining in your own task.',
      'Never claim success for missing, failed, or incomplete work. Do not include credentials in reports.',
    ].filter(Boolean).join('\n\n')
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
    error: { type: 'string' },
  },
  required: ['summary', 'evidence', 'artifacts', 'unresolved', 'error'],
  additionalProperties: false,
}
