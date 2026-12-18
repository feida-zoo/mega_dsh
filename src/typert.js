import { z } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'

const roleSelectionSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  reasoningEffort: z.string().min(1).optional(),
}).nullable()
const snapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  trees: z.array(z.record(z.string(), z.unknown())),
  treeCount: z.number().int().nonnegative().optional(),
  bindings: z.array(z.record(z.string(), z.unknown())),
  capabilities: z.object({ dynamicOrganization: z.boolean(), nativeSubagents: z.boolean() }),
  recovery: z.object({ batches: z.array(z.string()), interrupted: z.array(z.string()) }),
  settings: z.object({
    defaultBudget: z.number().int().positive().nullable(),
    maxTreeAgents: z.number().int().positive(),
    overrides: z.array(z.object({
      sessionId: z.string(), treeId: z.string().optional(),
      limit: z.number().int().positive().nullable(), updatedAt: z.number(),
    })),
    roleModels: z.object({ boss: roleSelectionSchema, admin: roleSelectionSchema, worker: roleSelectionSchema }),
  }),
})
const modelCatalogSchema = z.object({
  groups: z.array(z.object({
    id: z.string().min(1),
    name: z.string(),
    models: z.array(z.object({
      id: z.string().min(1),
      name: z.string(),
      reasoning: z.object({
        efforts: z.array(z.object({ id: z.string().min(1), name: z.string() })),
        defaultEffort: z.string().min(1).optional(),
      }).optional(),
    })),
  })),
  failures: z.array(z.object({ id: z.string().min(1), name: z.string(), message: z.string() })),
})
const actionResultSchema = z.object({ accepted: z.boolean(), value: z.unknown().optional() })
/** Optional tree window: the Session board pages older Boss trees on demand. */
const boardWindowSchema = z.strictObject({
  latestPerSession: z.boolean().optional(),
  history: z.number().int().nonnegative().optional(),
  memberSession: z.string().min(1).optional(),
})
const modeSchema = z.object({
  sessionId: z.string(), executionMode: z.enum(['normal', 'mega']),
  locked: z.boolean(), canChange: z.boolean(), boundAt: z.number().nullable(),
})
const modeRequestSchema = z.strictObject({
  sessionId: z.string().min(1), executionMode: z.enum(['normal', 'mega']), commandId: z.string().min(1),
})
const actionSchema = z.strictObject({
  type: z.enum(['pause', 'resume', 'cancel', 'retry', 'replace', 'reassign', 'start', 'add_task', 'set_default_budget', 'set_tree_budget', 'clear_tree_budget', 'set_tree_agent_limit', 'set_role_model']),
  commandId: z.string().min(1),
  sessionId: z.string().optional(),
  treeId: z.string().optional(),
  limit: z.number().int().positive().nullable().optional(),
  role: z.enum(['boss', 'admin', 'worker']).optional(),
  selection: roleSelectionSchema.optional(),
  taskId: z.string().optional(),
  parentId: z.string().optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
  assigneeId: z.string().optional(),
  objective: z.string().optional(),
  input: z.unknown().optional(),
  completionCriteria: z.array(z.string()).optional(),
  recursive: z.boolean().optional(),
})
const json = (name, schema) => ({
  mode: 'strict', typeSymbol: `@mega-dsh/mega#${name}`, create: () => schema,
})
/** Optional scope: a Session view only needs that Session's trees and binding. */
const sessionScope = {
  name: 'sessionId', wire: 'sessionId', source: 'json', acceptsUndefined: true,
  codec: json('SessionScope', z.string()), strictCodec: json('SessionScopeStrict', z.string()),
}
/** Optional window: latest per Session globally, or latest + history for one Session. */
const boardWindow = {
  name: 'window', wire: 'window', source: 'json', acceptsUndefined: true,
  description: 'Tree window: latestPerSession, history count, or a member Session to include.',
  codec: json('BoardWindow', boardWindowSchema), strictCodec: json('BoardWindowStrict', boardWindowSchema),
}
const methods = {
  'megaBoard/snapshot': {
    service: 'megaBoard', description: 'Read the authoritative Mega board snapshot, scoped to one root Session and/or a tree window.',
    invocation: { kind: 'direct' }, parameters: [sessionScope, boardWindow], cancellation: { parameter: 'signal' },
    result: json('Snapshot', snapshotSchema),
  },
  'megaBoard/action': {
    service: 'megaBoard', description: 'Execute one validated Mega board operation.',
    invocation: { kind: 'direct' },
    parameters: [{
      name: 'request', wire: 'request', source: 'json',
      codec: json('BoardAction', actionSchema), strictCodec: json('BoardActionStrict', actionSchema),
    }],
    cancellation: { parameter: 'signal' }, result: json('ActionResult', actionResultSchema),
  },
  'megaBoard/models': {
    service: 'megaBoard', description: 'Read the provider-grouped model and reasoning-effort catalog for Mega role defaults.',
    invocation: { kind: 'direct' }, parameters: [], cancellation: { parameter: 'signal' },
    result: json('ModelCatalog', modelCatalogSchema),
  },
  'megaBoard/watch': {
    service: 'megaBoard', description: 'Stream authoritative Mega board snapshots, scoped to one root Session and/or a tree window.',
    invocation: { kind: 'direct' }, mode: 'stream', parameters: [sessionScope, boardWindow], cancellation: { parameter: 'signal' },
    result: json('Snapshot', snapshotSchema),
  },
  'megaBoard/mode': {
    service: 'megaBoard', description: 'Read one root Session execution-mode binding.',
    invocation: { kind: 'direct' },
    parameters: [{ name: 'sessionId', wire: 'sessionId', source: 'json', codec: json('SessionId', z.string()), strictCodec: json('SessionIdStrict', z.string()) }],
    cancellation: { parameter: 'signal' }, result: json('ModeBinding', modeSchema),
  },
  'megaBoard/selectMode': {
    service: 'megaBoard', description: 'Select normal or Mega execution before the first turn.',
    invocation: { kind: 'direct' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: json('ModeRequest', modeRequestSchema), strictCodec: json('ModeRequestStrict', modeRequestSchema) }],
    cancellation: { parameter: 'signal' }, result: json('ModeBinding', modeSchema),
  },
}

export const remoteSpec = { package: '@mega-dsh/mega', methods }
export const TYPERT_REMOTE = createTypertRemoteInfo(remoteSpec, z)
export const TYPERT = {
  package: '@mega-dsh/mega', face: 'host', schemas: [],
  get invocations() { return createTypertRemoteInfo(remoteSpec, z).descriptors },
  model: {
    services: [{
      key: 'megaBoard', exportName: 'MegaService',
      description: 'Authoritative Mega task-tree snapshots and scheduler operations.',
      tags: [],
      members: [
        { kind: 'method', name: 'snapshot', signature: 'snapshot(sessionId?: string, window?: MegaBoardWindow, signal?: AbortSignal): MegaSnapshot' },
        { kind: 'method', name: 'action', signature: 'action(request: MegaBoardAction, signal?: AbortSignal): MegaActionResult' },
        { kind: 'method', name: 'models', signature: 'models(signal?: AbortSignal): MegaModelCatalog' },
        { kind: 'method', name: 'watch', signature: 'watch(sessionId?: string, window?: MegaBoardWindow, signal?: AbortSignal): AsyncIterable<MegaSnapshot>' },
        { kind: 'method', name: 'mode', signature: 'mode(sessionId: SessionId, signal?: AbortSignal): MegaModeBinding' },
        { kind: 'method', name: 'selectMode', signature: 'selectMode(request: MegaModeRequest, signal?: AbortSignal): MegaModeBinding' },
      ],
      types: [
        { name: 'MegaSnapshot', declaration: 'type MegaSnapshot = { revision: number; trees: Record<string, unknown>[]; treeCount?: number }' },
        { name: 'MegaBoardWindow', declaration: 'type MegaBoardWindow = { latestPerSession?: boolean; history?: number; memberSession?: string }' },
      ],
    }],
    events: [], objects: [],
  },
}
export default TYPERT_REMOTE
