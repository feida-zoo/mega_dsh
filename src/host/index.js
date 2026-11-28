import z from '@deepseek-ai/schemastery'
import { MegaService } from './service.js'

export const name = 'mega'
export const inject = ['storageDomain']
export const Config = z.object({})

export function apply(ctx, config) {
  return new MegaService(ctx, config)
}
