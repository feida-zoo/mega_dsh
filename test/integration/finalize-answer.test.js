import test from 'node:test'
import assert from 'node:assert/strict'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

const ANSWER = '项目进展：基础库、Steam 协议与运行库管理均已落地并提交。'

async function* text(value) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text: value }
  yield { type: 'block-end', index: 0, block: { type: 'text', text: value } }
}

/** One visible preamble block followed by one tool call in the same message. */
async function* preambleThenTool(value, name, args, id) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text: value }
  yield { type: 'block-end', index: 0, block: { type: 'text', text: value } }
  yield { type: 'block-start', index: 1, blockType: 'tool-call' }
  yield { type: 'tool-call-delta', index: 1, id, name, argumentsDelta: JSON.stringify(args) }
  yield { type: 'block-end', index: 1, block: { type: 'tool-call', id, name, arguments: JSON.stringify(args) } }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

async function* tool(name, args, id) {
  yield { type: 'block-start', index: 0, blockType: 'tool-call' }
  yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: JSON.stringify(args) }
  yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: JSON.stringify(args) } }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

/**
 * The shape of the real session that lost its report: a preamble that ships
 * with work tool calls, more work, then mega_finalize with no visible text.
 */
class PreambleAdapter extends LlmAdapter {
  calls = 0
  constructor({ silentAfterFinalize = false } = {}) {
    super()
    this.silentAfterFinalize = silentAfterFinalize
  }

  async *stream() {
    this.calls += 1
    if (this.calls === 1) {
      yield* preambleThenTool('我先看看项目。', 'mega_status', {}, 'status-1')
      return
    }
    if (this.calls === 2) {
      yield* tool('mega_finalize', {
        idempotencyKey: 'preamble-final', summary: 'Verified the project state', data: {}, artifacts: [], verified: true,
      }, 'finalize-1')
      return
    }
    if (this.calls === 3 && this.silentAfterFinalize) {
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    yield* text(ANSWER)
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

const visibleAnswers = boss => boss.session.snapshotEvents()
  .filter(event => event.type === 'assistant/message')
  .flatMap(event => event.data.message.content ?? [])
  .filter(block => block.type === 'text' && block.text.trim().length > 0)
  .map(block => block.text)

const megaNotices = boss => boss.session.snapshotEvents()
  .filter(event => event.type === 'user/message' && event.data.source.kind === 'mega').length

test('finalizing after a preamble keeps the turn open until the Boss answers', async t => {
  const adapter = new PreambleAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup({
    id: 'human-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: '汇报一下当前项目进展' }],
  })
  await boss.whenIdle()
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded')
  assert.equal(root.result.summary, 'Verified the project state')
  assert.equal(adapter.calls, 3, 'the turn continued after mega_finalize')
  assert.deepEqual(visibleAnswers(boss), ['我先看看项目。', ANSWER])
  assert.equal(megaNotices(boss), 0, 'the ordinary finalize-then-answer flow adds no notice')
})

test('a Boss that stays silent after finalizing is asked once for the outcome', async t => {
  const adapter = new PreambleAdapter({ silentAfterFinalize: true })
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup({
    id: 'human-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: '汇报一下当前项目进展' }],
  })
  await boss.whenIdle()
  await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded')
  assert.equal(adapter.calls, 4, 'the turn-stopping nudge produced the missing answer')
  assert.deepEqual(visibleAnswers(boss), ['我先看看项目。', ANSWER])
  assert.equal(megaNotices(boss), 1, 'exactly one internal nudge asks for the outcome')
})
