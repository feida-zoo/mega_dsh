import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime } from './helpers/runtime.js'

test('per-task token budgets are not model-settable and never limit delegated work', { timeout: 20000 }, async t => {
  const { service, boss } = await createMegaRuntime(t, new OrganizationAdapter({ workerCount: 1, workerParallelism: 1 }))
  await service.prepareAgent(boss)

  // The model-facing schema must not offer a budget knob: Agents cannot estimate
  // consumption, and a mistaken limit previously failed successful executions.
  const schema = boss.ctx.tools.schemas(boss).find(tool => tool.name === 'mega_delegate')
  assert.ok(schema, 'mega_delegate is visible to the Boss')
  const taskProperties = schema.parameters?.properties?.tasks?.items?.properties ?? {}
  assert.equal(Object.hasOwn(taskProperties, 'budget'), false, JSON.stringify(taskProperties))

  // Defense in depth: a direct caller that still passes a budget cannot set a
  // consumer-side limit that would fail the task later.
  await service.ensureBoss(boss, 'Direct budget regression objective')
  const created = await service.delegate(boss, {
    idempotencyKey: 'direct-budget',
    tasks: [{ key: 'one', objective: 'Bounded work', completionCriteria: ['Done'], budget: { limit: 1, reserve: 1 } }],
  }, t.signal)
  const task = await service.scheduler.getTask(created.tasks[0].id)
  assert.equal(task.budget.limit, null)
  assert.equal(task.budget.unit, 'tokens')
})
