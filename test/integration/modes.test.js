import test from 'node:test'
import assert from 'node:assert/strict'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

class OrdinaryAdapter extends LlmAdapter {
  calls = 0
  async *stream(options) {
    this.calls++
    options.signal?.throwIfAborted()
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'ordinary response' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ordinary response' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

function prompt(id, text) {
  return { id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

test('ordinary mode remains a plain DSH turn with no Mega task or child', { timeout: 15000 }, async t => {
  const adapter = new OrdinaryAdapter()
  const { ctx, service, boss } = await createMegaRuntime(t, adapter, { preset: 'standard', executionMode: 'normal', sessionId: 'ordinary-root' })
  boss.followup(prompt('ordinary-message', 'Answer normally without Mega'))
  await boss.whenIdle()
  assert.equal(adapter.calls, 1)
  assert.equal((await service.scheduler.listTasks()).length, 0)
  assert.equal(ctx.agents.list().length, 1)
  assert.equal(ctx.agents.list()[0].id, 'ordinary-root')
  assert.equal(service.currentSnapshot().trees.length, 0)
  const assistant = boss.session.snapshotEvents().filter(event => event.type === 'assistant/message').at(-1)
  assert.equal(assistant.data.message.content[0].text, 'ordinary response')
  const systemText = boss.session.snapshotEvents().filter(event => event.type === 'system/message')
    .flatMap(event => event.data.message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
  assert.doesNotMatch(systemText, /Mega dynamic organization/)
})

test('two user-created Boss sessions grow independent trees and board roots', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerParallelism: 2 })
  const { ctx, service, boss } = await createMegaRuntime(t, adapter, { sessionId: 'first-root' })
  boss.followup(prompt('first-message', 'First independent Mega objective'))
  const first = await waitForTask(service, 'boss:first-root', task => task.status === 'succeeded', 25000)

  const second = await ctx.agentLoop.create('second-root', { provider: 'mock', model: 'mock' }, { cwd: process.cwd() })
  await service.selectMode({ sessionId: second.id, executionMode: 'mega', commandId: 'test-mode:second-root' }, t.signal)
  second.followup(prompt('second-message', 'Second independent Mega objective'))
  const secondRoot = await waitForTask(service, 'boss:second-root', task => task.status === 'succeeded', 25000)

  assert.notEqual(first.id, secondRoot.id)
  const firstTasks = (await service.scheduler.listTasks()).filter(task => task.sessionId === first.sessionId)
  const secondTasks = (await service.scheduler.listTasks()).filter(task => task.sessionId === secondRoot.sessionId)
  assert.equal(firstTasks.length, 4)
  assert.equal(secondTasks.length, 4)
  assert.ok(firstTasks.every(task => task.sessionId === first.sessionId))
  assert.ok(secondTasks.every(task => task.sessionId === second.id))
  const snapshot = service.currentSnapshot()
  assert.equal(snapshot.trees.length, 2)
  assert.deepEqual(new Set(snapshot.trees.map(tree => tree.bossSessionId)), new Set([first.sessionId, second.id]))
  assert.equal(snapshot.trees.find(tree => tree.id === first.id).finalResult.data.failures.length, 0)
  assert.equal(snapshot.trees.find(tree => tree.id === secondRoot.id).finalResult.data.failures.length, 0)
})
