import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'mega-agent'
export const inject = ['tools', 'megaBoard']
export const Config = z.object({})

const output = {
  schema: { type: 'object', properties: { ok: { type: 'boolean', required: true } }, additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
}
const jsonResult = value => [{ type: 'text', text: JSON.stringify(value) }]
const taskSpecProperties = {
  key: { type: 'string', description: 'Optional plan-local key; later sibling dependsOn entries may reference this key.' },
  objective: { type: 'string', required: true, description: 'A concrete, independently assessable sub-goal.' },
  input: { type: 'json', description: 'Self-contained task input; do not assume access to the Boss transcript.' },
  completionCriteria: { type: 'array', required: true, items: { type: 'string' }, description: 'Observable completion conditions.' },
  dependsOn: { type: 'array', items: { type: 'string' }, description: 'IDs of sibling tasks that must succeed first.' },
  priority: { type: 'number', description: 'Higher values run first when capacity is available.' },
  timeoutMs: { type: 'number', description: 'Positive execution deadline in milliseconds.' },
  model: {
    type: 'object', additionalProperties: false,
    description: 'Optional exact model route for this child task. It overrides the role default and parent inheritance, is validated against the live catalog, and is persisted for retries. Use it when the user requests a specific child model or when an advertised route is known; never invent provider or model IDs. Naming a model in objective text alone does not change the route.',
    properties: {
      provider: { type: 'string', required: true, description: 'Exact registered provider ID.' },
      model: { type: 'string', required: true, description: 'Exact model ID advertised by that provider.' },
      reasoningEffort: { type: 'string', description: 'Optional reasoning effort supported by this exact model.' },
    },
  },
}

function liveAgent(service, exec) {
  return service.assertLiveAgent(exec.agent)
}

function defineDelegate(service) {
  return defineTool({
    name: 'mega_delegate',
    description: 'Dynamically create bounded child tasks. Boss calls create Admins; Admin calls create Workers. The number and goals must come from the actual user objective, never a fixed team template. Independent tasks execute in parallel. Reuse one idempotencyKey when retrying the same plan call. Do not specify token budgets per task; the tree budget is configured by the user in Mega settings.',
    parameters: {
      idempotencyKey: { type: 'string', required: true, description: 'Stable unique key for this delegation decision.' },
      tasks: {
        type: 'array', required: true,
        items: { type: 'object', additionalProperties: false, properties: taskSpecProperties },
      },
    },
    output,
    isConcurrencySafe: () => false,
    execute: (args, exec) => service.delegate(liveAgent(service, exec), args, exec.signal),
  })
}

function defineReport(service) {
  return defineTool({
    name: 'mega_report',
    description: 'Persist a complete progress/final report with real evidence and artifacts. This records a report but does not by itself mark the task successful; finish with structured_output using the same complete result. Never omit failures or unresolved work.',
    parameters: {
      summary: { type: 'string', required: true, description: 'Self-contained outcome, not merely "done".' },
      data: { type: 'json', description: 'Additional structured result data.' },
      evidence: { type: 'array', required: true, items: { type: 'string' }, description: 'Concrete observations, test results, or sources.' },
      artifacts: {
        type: 'array', required: true,
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            name: { type: 'string', required: true }, uri: { type: 'string', required: true },
            mimeType: { type: 'string' }, description: { type: 'string' }, data: { type: 'json' },
          },
        },
      },
      unresolved: { type: 'array', required: true, items: { type: 'string' }, description: 'Work remaining in this task only; empty when your own work is done. Project defects belong in findings, verification limits in caveats.' },
      findings: { type: 'array', items: { type: 'string' }, description: 'Optional discoveries about the reviewed system, separate from unfinished task work.' },
      caveats: { type: 'array', items: { type: 'string' }, description: 'Optional verification limits you could not remove: not run because of a read-only constraint, out of scope, or an unreachable source. Never unfinished work.' },
      error: { type: 'string', required: true, description: 'Empty string on success; otherwise the concrete error.' },
    },
    output,
    execute: (args, exec) => service.report(liveAgent(service, exec), args, exec.signal),
  })
}

function defineStatus(service) {
  return defineTool({
    name: 'mega_status',
    description: 'Read the authoritative current task/subtree state, including dependencies, native execution status, failures, retries, budget, result summaries and artifacts.',
    parameters: {},
    output,
    isConcurrencySafe: () => true,
    execute: async (_args, exec) => ({ ok: true, ...(await service.status(liveAgent(service, exec))) }),
  })
}

function defineFinalize(service) {
  return defineTool({
    name: 'mega_finalize',
    description: 'Validate and finalize the Boss result. The scheduler rejects success while any necessary descendant is unfinished or failed. Use only after checking all completion criteria and preserving evidence and artifacts.',
    parameters: {
      idempotencyKey: { type: 'string', required: true, description: 'Stable key for this exact final delivery decision.' },
      summary: { type: 'string', required: true },
      data: { type: 'json', description: 'Complete final structured result.' },
      artifacts: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
        name: { type: 'string', required: true }, uri: { type: 'string', required: true }, mimeType: { type: 'string' }, description: { type: 'string' },
      } } },
      verified: { type: 'boolean', required: true, description: 'True only after every completion criterion has been checked against evidence.' },
    },
    output,
    execute: (args, exec) => service.finalize(liveAgent(service, exec), args, exec.signal, exec),
  })
}

function defineRetry(service) {
  return defineTool({
    name: 'mega_retry',
    description: 'Request a bounded retry/replacement of a failed or interrupted direct child. The same retry decision must reuse idempotencyKey; configured attempt limits and remaining budget are checked before the new execution starts.',
    parameters: {
      taskId: { type: 'string', required: true },
      idempotencyKey: { type: 'string', required: true },
      reason: { type: 'string' },
    },
    output,
    isConcurrencySafe: () => false,
    execute: (args, exec) => service.retry(liveAgent(service, exec), args, exec.signal),
  })
}

export function apply(ctx) {
  const service = ctx.get('megaBoard')
  if (!service) throw new Error('Mega Host service is unavailable')
  ctx.effect(() => ctx.tools.guard(exec => service.organizationBypassReason(exec.agent, exec.name)))
  // An Admin's final result ends its native run, so Mega accepts it only once
  // every direct child has succeeded and the Admin can no longer need its tools.
  ctx.effect(() => ctx.tools.guard(exec => exec.name === 'structured_output' ? service.adminFinalizeBlock(exec.agent) : undefined))
  ctx.effect(() => ctx.tools.register(defineStatus(service), {
    when: ({ agent, signal }) => service.isMegaAgent(agent, signal),
  }))
  ctx.effect(() => ctx.tools.register(defineReport(service), {
    when: async ({ agent, signal }) => agent.session.header.origin === 'subagent'
      && await service.isMegaAgent(agent, signal),
  }))
  ctx.effect(() => ctx.tools.register(defineDelegate(service), {
    when: ({ agent, signal }) => service.canDelegate(agent, signal),
  }))
  ctx.effect(() => ctx.tools.register(defineRetry(service), {
    when: ({ agent, signal }) => service.canDelegate(agent, signal),
  }))
  ctx.effect(() => ctx.tools.register(defineFinalize(service), {
    when: async ({ agent, signal }) => agent.session.header.origin !== 'subagent'
      && await service.isMegaAgent(agent, signal),
  }))
}
