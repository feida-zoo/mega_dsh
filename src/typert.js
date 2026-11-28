import { z } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'

const snapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  trees: z.array(z.record(z.string(), z.unknown())),
  capabilities: z.object({ dynamicOrganization: z.boolean(), nativeSubagents: z.boolean() }),
  recovery: z.object({ batches: z.array(z.string()), interrupted: z.array(z.string()) }),
})
const actionResultSchema = z.object({ accepted: z.boolean(), value: z.unknown().optional() })
const actionSchema = z.strictObject({
  type: z.enum(['pause', 'resume', 'cancel', 'retry', 'replace', 'reassign', 'start', 'add_task']),
  commandId: z.string().min(1),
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
const methods = {
  'megaBoard/snapshot': {
    service: 'megaBoard', description: 'Read the authoritative Mega board snapshot.',
    invocation: { kind: 'direct' }, parameters: [], cancellation: { parameter: 'signal' },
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
  'megaBoard/watch': {
    service: 'megaBoard', description: 'Stream authoritative Mega board snapshots.',
    invocation: { kind: 'direct' }, mode: 'stream', parameters: [], cancellation: { parameter: 'signal' },
    result: json('Snapshot', snapshotSchema),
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
        { kind: 'method', name: 'snapshot', signature: 'snapshot(signal?: AbortSignal): MegaSnapshot' },
        { kind: 'method', name: 'action', signature: 'action(request: MegaBoardAction, signal?: AbortSignal): MegaActionResult' },
        { kind: 'method', name: 'watch', signature: 'watch(signal?: AbortSignal): AsyncIterable<MegaSnapshot>' },
      ],
      types: [{ name: 'MegaSnapshot', declaration: 'type MegaSnapshot = { revision: number; trees: Record<string, unknown>[] }' }],
    }],
    events: [], objects: [],
  },
}
export default TYPERT_REMOTE
