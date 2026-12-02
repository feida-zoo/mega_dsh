import test from 'node:test'
import assert from 'node:assert/strict'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { createMegaRuntime } from './helpers/runtime.js'

class DirectFinalizeAdapter extends LlmAdapter {
  calls = 0
  promptSeen = false
  async *stream(options) {
    this.calls += 1
    const allText = options.messages.flatMap(message => message.content ?? [])
      .filter(block => block.type === 'text').map(block => block.text).join('\n')
    this.promptSeen ||= allText.includes('if no children are needed, do this directly in the first turn')
    if (this.calls === 1) {
      const args = {
        idempotencyKey: 'direct-finalize-v1', summary: 'ok', data: {}, artifacts: [], verified: true,
      }
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id: 'direct-finalize', name: 'mega_finalize', argumentsDelta: JSON.stringify(args) }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'direct-finalize', name: 'mega_finalize', arguments: JSON.stringify(args) } }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'ok' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ok' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

test('a no-child Boss finalizes before the final answer without corrective notices', async t => {
  const adapter = new DirectFinalizeAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup({
    id: 'direct-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Reply ok' }],
  })
  await boss.whenIdle()
  const events = boss.session.snapshotEvents()
  assert.equal(events.filter(event => event.type === 'user/message' && event.data.source.kind === 'mega').length, 0)
  assert.equal(adapter.promptSeen, true)
  const resultEvent = events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === 'direct-finalize')
  const resultText = resultEvent.data.message.content.find(block => block.type === 'text').text
  const result = JSON.parse(resultText)
  assert.equal(result.ok, true)
  assert.equal(result.status, 'succeeded')
  assert.equal(result.taskId, `boss:${boss.id}`)
  assert.equal(Object.hasOwn(result, 'task'), false)
  assert.equal(Object.hasOwn(result, 'events'), false)
  const assistants = events.filter(event => event.type === 'assistant/message')
  assert.equal(assistants.at(-1).data.message.content[0].text, 'ok')
})
