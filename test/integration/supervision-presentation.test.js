import test from 'node:test'
import assert from 'node:assert/strict'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

class CorrectiveAdapter extends LlmAdapter {
  calls = 0
  async *stream() {
    this.calls += 1
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'ok' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ok' } }
    const args = { idempotencyKey: 'corrective-finalize', summary: 'ok', data: {}, artifacts: [], verified: true }
    yield { type: 'block-start', index: 1, blockType: 'tool-call' }
    yield { type: 'tool-call-delta', index: 1, id: 'corrective-finalize', name: 'mega_finalize', argumentsDelta: JSON.stringify(args) }
    yield { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'corrective-finalize', name: 'mega_finalize', arguments: JSON.stringify(args) } }
    yield { type: 'finish', reason: { kind: 'tool-calls' } }
  }
}

test('lazy finalization does not duplicate the visible answer or add internal notices', async t => {
  const adapter = new CorrectiveAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup({
    id: 'human-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Reply ok' }],
  })
  await boss.whenIdle()
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded')
  assert.equal(root.result.summary, 'ok')
  const events = boss.session.snapshotEvents()
  const supervision = events.filter(event => event.type === 'user/message' && event.data.source.kind === 'mega')
  assert.equal(supervision.length, 0)
  const answers = events.filter(event => event.type === 'assistant/message')
    .flatMap(event => event.data.message.content ?? []).filter(block => block.type === 'text' && block.text === 'ok')
  assert.equal(answers.length, 1)
  assert.equal(adapter.calls, 1)
})
