import { Context } from '@deepseek-ai/cordis'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'

const ids = process.argv.slice(2)
if (ids.length === 0) throw new Error('Usage: node scripts/inspect-session.js <sessionId> [...]')
const root = process.env.DSH_SESSION_ROOT ?? '/Users/zoo/.dsh/sessions'
const ctx = new Context()

const text = content => (content ?? []).filter(block => block?.type === 'text').map(block => block.text).join('\n')
const clip = (value, max = 5000) => {
  const raw = typeof value === 'string' ? value : JSON.stringify(value)
  return raw.length > max ? `${raw.slice(0, max)}…[truncated ${raw.length - max}]` : raw
}
const compactEvent = event => {
  const data = event.data
  if (event.type === 'assistant/message') return { role: 'assistant', text: clip(text(data.message?.content), 3000), usage: data.usage, interrupted: data.interrupted }
  if (event.type === 'user/message') return { role: 'user', text: clip(text(data.content), 3000), source: data.source }
  if (event.type === 'tool/call') return { name: data.name, callId: data.callId, arguments: clip(data.arguments, 2500) }
  if (event.type === 'tool/result') return {
    callId: data.message?.toolCallId,
    error: data.error ?? null,
    isError: data.message?.isError ?? false,
    text: clip(text(data.message?.content), 4000),
  }
  return data
}

try {
  await JsonlPersistence.apply(ctx, { root, compression: process.env.DSH_SESSION_COMPRESSION })
  for (const id of ids) {
    const handle = await ctx.sessionPersistence.open(id, 'read')
    const events = []
    let offset = 0
    for (;;) {
      const page = await handle.read(offset, 10000)
      events.push(...page.events)
      if (page.events.length === 0) break
      offset += page.events.length
      if (offset > 100000) throw new Error(`Session ${id} exceeds diagnostic read budget`)
    }
    const counts = Object.fromEntries([...new Set(events.map(event => event.type))].map(type => [type, events.filter(event => event.type === type).length]))
    const interesting = events.filter(event => [
      'turn/end', 'tool/result', 'user/message', 'assistant/message',
      'subagent/catalog', 'subagent/descriptor', 'agent-preset/selected',
      'agent/inbox/discarded', 'agent/inbox/inserted', 'agent/inbox/claimed',
    ].includes(event.type))
    console.log(JSON.stringify({
      sessionId: id,
      header: handle.header,
      eventCount: events.length,
      counts,
      turns: events.filter(event => event.type === 'turn/end').map(event => ({ seq: event.seq, time: event.time, data: event.data })),
      errors: events.filter(event => event.type === 'turn/end' && event.data.reason?.kind === 'error' || event.type === 'tool/result' && (event.data.error || event.data.message?.isError))
        .map(event => ({ seq: event.seq, time: event.time, type: event.type, data: compactEvent(event) })),
      timeline: interesting.map(event => ({ seq: event.seq, time: event.time, type: event.type, data: compactEvent(event) })),
    }, null, 2))
    await handle.close()
  }
} finally {
  await ctx.fiber.dispose()
}
