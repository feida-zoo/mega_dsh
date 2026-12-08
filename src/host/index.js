import z from '@deepseek-ai/schemastery'
import { MegaService } from './service.js'

export const name = 'mega'
// The Loader applies this exported list to the Host fiber. Keep it aligned with
// MegaService.inject; constructing the Service manually does not widen the fiber.
export const inject = ['storageDomain', 'agents', 'sessions', 'subagents', 'systemPrompt', 'llm']
export const Config = z.object({
  maxDepth: z.number().default(2),
  maxChildren: z.number().default(16),
  maxTreeAgents: z.number().default(64),
  maxAttempts: z.number().default(3),
  taskTimeoutMs: z.number().default(7200000),
  renewalGraceMs: z.number().default(1800000),
  allowNestedAdmins: z.boolean().default(false),
})

export function apply(ctx, config) {
  return new MegaService(ctx, config)
}
