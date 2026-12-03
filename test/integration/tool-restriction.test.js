import test from 'node:test'
import assert from 'node:assert/strict'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

const unrelated = ['subagent', 'subagent_fork', 'workflow', 'spawn_teammate']
const output = {
  schema: { type: 'object', properties: { ok: { type: 'boolean', required: true } }, additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
}
function installDelegationFixtures(ctx) {
  for (const name of unrelated) ctx.tools.register(defineTool({
    name, description: `Test-only ${name} registration`, parameters: {}, output,
    execute: () => ({ ok: true }),
  }))
}

test('Mega hides unrelated delegation tools without changing ordinary Sessions', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerCount: 1, workerParallelism: 1 })
  const { ctx, service, boss } = await createMegaRuntime(t, adapter)
  installDelegationFixtures(ctx)
  await service.prepareAgent(boss)
  const hidden = boss.ctx.tools.schemas(boss).map(tool => tool.name)
  for (const name of unrelated) assert.equal(hidden.includes(name), false, JSON.stringify({ hidden, restrictions: service.toolRestrictions.size }))
  boss.followup({
    id: 'restriction-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Use only Mega tools for this bounded task' }],
  })
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
  const admitted = adapter.toolNamesBySession.get(boss.id) ?? []
  for (const name of unrelated) assert.equal(admitted.includes(name), false)
  assert.ok(admitted.includes('mega_delegate'))

  const ordinary = await createMegaRuntime(t, new OrganizationAdapter(), { executionMode: 'normal', sessionId: 'ordinary-restriction' })
  installDelegationFixtures(ordinary.ctx)
  await ordinary.service.prepareAgent(ordinary.boss)
  const visible = ordinary.boss.ctx.tools.schemas(ordinary.boss).map(tool => tool.name)
  assert.equal(visible.includes('subagent'), true, JSON.stringify(visible))
  await ordinary.ctx.fiber.dispose()
})
