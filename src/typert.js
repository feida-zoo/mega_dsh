import { z } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'

const snapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  trees: z.array(z.unknown()),
  capabilities: z.object({
    dynamicOrganization: z.boolean(),
    nativeSubagents: z.boolean(),
  }),
})
const actionResultSchema = z.object({ accepted: z.boolean(), revision: z.number().int().nonnegative() })
const actionSchema = z.strictObject({ type: z.literal('ping') })
const json = schema => ({
  mode: 'strict',
  typeSymbol: `@mega-dsh/mega#${schema.description ?? 'value'}`,
  create: () => schema,
})
const methods = {
  'megaBoard/snapshot': {
    service: 'megaBoard',
    description: 'Read the authoritative Mega board snapshot.',
    invocation: { kind: 'direct' },
    parameters: [],
    cancellation: { parameter: 'signal' },
    result: json(snapshotSchema),
  },
  'megaBoard/action': {
    service: 'megaBoard',
    description: 'Execute one validated Mega board operation.',
    invocation: { kind: 'direct' },
    parameters: [{
      name: 'request', source: 'json',
      codec: { ...json(actionSchema), jsonSchema: { type: 'object', properties: { type: { type: 'string', const: 'ping' } }, required: ['type'], additionalProperties: false } },
      strictCodec: { ...json(actionSchema), jsonSchema: { type: 'object', properties: { type: { type: 'string', const: 'ping' } }, required: ['type'], additionalProperties: false } },
    }],
    cancellation: { parameter: 'signal' },
    result: json(actionResultSchema),
  },
  'megaBoard/watch': {
    service: 'megaBoard',
    description: 'Stream authoritative Mega board snapshots.',
    invocation: { kind: 'direct' },
    mode: 'stream',
    parameters: [],
    cancellation: { parameter: 'signal' },
    result: json(snapshotSchema),
  },
}

export const remoteSpec = { package: '@mega-dsh/mega', methods }
export const TYPERT_REMOTE = createTypertRemoteInfo(remoteSpec, z)
export const TYPERT = {
  package: '@mega-dsh/mega',
  face: 'host',
  schemas: [],
  get invocations() { return createTypertRemoteInfo(remoteSpec, z).descriptors },
  model: { services: [], events: [], objects: [] },
}
export default TYPERT_REMOTE
