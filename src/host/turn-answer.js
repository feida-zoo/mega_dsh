/**
 * Whether the current turn already carries the answer the user must see.
 *
 * A page of work usually starts with a preamble that ships together with tool
 * calls ("let me look at the project"). That text is visible, but it is not the
 * answer, so ending the turn on it leaves the user with nothing. The answer
 * counts in exactly two shapes: a message that is only text, and the message
 * that carried this `mega_finalize` call when it holds no other tool call.
 */
const textContent = content => typeof content === 'string'
  ? content
  : (content ?? []).filter(block => block?.type === 'text').map(block => block.text).join('\n')

const toolCalls = content => (Array.isArray(content) ? content : []).filter(block => block?.type === 'tool-call')

/** The turn number the Agent is in right now, or undefined before the first turn. */
export function currentTurnOf(events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index].type === 'turn/start') return events[index].data?.turn
  }
  return undefined
}

export function hasVisibleAnswer(events, turn) {
  const messages = events.filter(event => event.type === 'assistant/message' && event.data?.turn === turn)
  return messages.some((event, index) => {
    const content = event.data?.message?.content
    if (textContent(content).trim().length === 0) return false
    const calls = toolCalls(content)
    if (calls.length === 0) return true
    // The finalize call runs inside the last message of the turn; text beside
    // it is the delivery only when that message asks for nothing else.
    return index === messages.length - 1 && calls.every(call => call.name === 'mega_finalize')
  })
}
