import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime } from './helpers/runtime.js'

test('Mega tools preserve the Host service dependency context across plugin fibers', async t => {
  const { ctx, boss } = await createMegaRuntime(t, new OrganizationAdapter())
  await ctx.plugin({
    inject: ['megaBoard'],
    apply(consumerCtx) {
      const service = consumerCtx.get('megaBoard')
      assert.equal(service.assertLiveAgent(boss), boss)
    },
  })
})
