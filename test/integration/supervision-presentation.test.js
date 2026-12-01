import test from 'node:test'
import assert from 'node:assert/strict'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { createMegaRuntime } from './helpers/runtime.js'

class PlainAdapter extends LlmAdapter {
  async *stream() {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'done' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'done' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

test('internal corrective steering is a collapsed Mega notice, never a human user source', async t => {
  const { service, boss } = await createMegaRuntime(t, new PlainAdapter())
  boss.followup({
    id: 'human-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Return a short result' }],
  })
  await boss.whenIdle()
  const events = boss.session.snapshotEvents().filter(event => event.type === 'user/message')
  const supervision = events.filter(event => event.data.source.kind === 'mega')
  assert.equal(supervision.length, 2)
  for (const event of supervision) {
    assert.equal(event.data.source.form, 'notice')
    assert.equal(event.data.source.summary, 'Mega 正在处理任务状态')
    assert.match(event.data.content[0].text, /Mega|finalize/)
  }
  assert.equal(events.filter(event => event.data.source.kind === 'user').length, 1)
})
