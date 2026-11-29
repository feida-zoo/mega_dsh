import test from 'node:test'
import assert from 'node:assert/strict'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime } from './helpers/runtime.js'

class TextAdapter extends LlmAdapter {
  async *stream() {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'ordinary' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ordinary' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

test('Mega is an independent pre-turn executionMode and does not create a child at selection', async t => {
  const { service, boss } = await createMegaRuntime(t, new OrganizationAdapter(), { executionMode: 'normal' })
  const mega = await service.selectMode({ sessionId: boss.id, executionMode: 'mega', commandId: 'select-mega' }, t.signal)
  assert.equal(mega.executionMode, 'mega')
  assert.equal(mega.canChange, true)
  assert.match(service.organizationBypassReason(boss, 'subagent'), /bounded scheduler/)
  assert.equal(service.organizationBypassReason(boss, 'read'), undefined)
  const replay = await service.selectMode({ sessionId: boss.id, executionMode: 'mega', commandId: 'select-mega' }, t.signal)
  assert.equal(replay.boundAt, mega.boundAt)
  const normal = await service.selectMode({ sessionId: boss.id, executionMode: 'normal', commandId: 'select-normal' }, t.signal)
  assert.equal(normal.executionMode, 'normal')
  assert.equal((await service.scheduler.listTasks()).length, 0)
  assert.equal(service.ctx.agents.list().length, 1)
  assert.equal(service.ctx.agentPresets.composedPreset(boss.ctx), 'standard')
})

test('an ordinary started Session cannot be converted to Mega later', async t => {
  const { service, boss } = await createMegaRuntime(t, new TextAdapter(), { executionMode: 'normal' })
  boss.followup({ id: 'normal-first', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Stay ordinary' }] })
  await boss.whenIdle()
  assert.equal(service.mode(boss.id, t.signal).executionMode, 'normal')
  assert.equal(service.mode(boss.id, t.signal).locked, true)
  await assert.rejects(() => service.selectMode({ sessionId: boss.id, executionMode: 'mega', commandId: 'late-mega' }, t.signal), /locked after the first turn/)
  assert.equal((await service.scheduler.listTasks()).length, 0)
})
