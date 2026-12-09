import test from 'node:test'
import assert from 'node:assert/strict'
import { currentTurnOf, hasVisibleAnswer } from '../../src/host/turn-answer.js'

const message = (turn, content) => ({ type: 'assistant/message', data: { turn, message: { content } } })
const text = value => ({ type: 'text', text: value })
const call = name => ({ type: 'tool-call', id: `call-${name}`, name, arguments: '{}' })
const reasoning = { type: 'reasoning', text: 'thinking' }

test('a preamble that shipped with work tool calls is not the answer', () => {
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    message(1, [reasoning, text('我来了解一下项目现状。'), call('bash'), call('list_agents')]),
    message(1, [reasoning, call('read')]),
    message(1, [reasoning, call('mega_finalize')]),
  ]
  assert.equal(currentTurnOf(events), 1)
  assert.equal(hasVisibleAnswer(events, 1), false)
})

test('the message that carried only the finalize call delivers its text', () => {
  assert.equal(hasVisibleAnswer([message(2, [text('ok'), call('mega_finalize')])], 2), true)
})

test('text beside the finalize call and other work is still a preamble', () => {
  assert.equal(hasVisibleAnswer([message(1, [text('Let me check.'), call('mega_finalize'), call('bash')])], 1), false)
})

test('a message that is only text is the answer, and other turns do not count', () => {
  const events = [
    message(1, [text('The full report.')]),
    { type: 'turn/start', data: { turn: 2 } },
    message(2, [call('mega_finalize')]),
  ]
  assert.equal(currentTurnOf(events), 2)
  assert.equal(hasVisibleAnswer(events, 2), false)
  assert.equal(hasVisibleAnswer(events, 1), true)
})

test('blank text, plain string content and an empty turn', () => {
  assert.equal(hasVisibleAnswer([message(1, [text('   '), call('mega_finalize')])], 1), false)
  assert.equal(hasVisibleAnswer([message(1, [text('')])], 1), false)
  assert.equal(hasVisibleAnswer([message(1, 'plain answer')], 1), true)
  assert.equal(hasVisibleAnswer([], undefined), false)
  assert.equal(currentTurnOf([]), undefined)
})
