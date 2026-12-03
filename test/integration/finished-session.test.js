import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime } from './helpers/runtime.js'

test('a finished Mega tree cannot be expanded again', { timeout: 20000 }, async t => {
  const { service, boss } = await createMegaRuntime(t, new OrganizationAdapter({ workerCount: 1, workerParallelism: 1 }))
  const root = await service.ensureBoss(boss, 'A first objective that already finished')
  await service.scheduler.finalize(root.id, { summary: 'First objective delivered', data: {}, artifacts: [] })
  assert.equal((await service.scheduler.getTask(root.id)).status, 'succeeded')

  const result = await service.delegate(boss, {
    idempotencyKey: 'after-finished-tree',
    tasks: [{ key: 'more', objective: 'New work', completionCriteria: ['Done'] }],
  }, t.signal)

  // An honest structured refusal keeps the model conversational instead of
  // producing a raw parent_terminal error bubble.
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'session_objective_finished')
  assert.equal(result.error.retryable, false)
  assert.equal((await service.scheduler.listTasks({ sessionId: boss.id })).length, 1)
})
