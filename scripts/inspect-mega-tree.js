import { readFile, readdir } from 'node:fs/promises'
import { Context } from '@deepseek-ai/cordis'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { storageKey } from '../src/host/repository.js'
import { resolveRoute } from '../src/host/session-models.js'

const sessionId = process.argv[2]
const requestedRootId = process.argv[3]
if (!sessionId) throw new Error('Usage: node scripts/inspect-mega-tree.js <bossSessionId> [rootTaskId]')
const storeRoot = process.env.DSH_STORAGE_ROOT ?? '/Users/zoo/.dsh/storages/mega_dsh'
const sessionRoot = process.env.DSH_SESSION_ROOT ?? '/Users/zoo/.dsh/sessions'
const record = async (table, id) => JSON.parse(await readFile(`${storeRoot}/${table}/${storageKey(id)}.json`, 'utf8')).record
const mode = await record('mode_bindings', sessionId)
const sessionTasks = []
for (const file of await readdir(`${storeRoot}/tasks`)) {
  if (!file.endsWith('.json')) continue
  const task = JSON.parse(await readFile(`${storeRoot}/tasks/${file}`, 'utf8')).record
  if (task.sessionId === sessionId) sessionTasks.push(task)
}
const roots = sessionTasks.filter(task => task.parentId === null && task.role === 'boss')
  .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
const root = requestedRootId
  ? roots.find(task => task.id === requestedRootId)
  : roots[0]
if (!root) throw new Error(`No Boss root found for ${sessionId}${requestedRootId ? ` and ${requestedRootId}` : ''}`)
const byId = new Map(sessionTasks.map(task => [task.id, task]))
function belongsToRoot(task) {
  const visited = new Set()
  let current = task
  while (current) {
    if (visited.has(current.id)) return false
    visited.add(current.id)
    if (current.id === root.id) return true
    if (current.parentId === null) return false
    current = byId.get(current.parentId)
  }
  return false
}
const tasks = sessionTasks.filter(belongsToRoot)
  .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))

const ctx = new Context()
await JsonlPersistence.apply(ctx, { root: sessionRoot, compression: process.env.DSH_SESSION_COMPRESSION })
const clip = (value, length = 600) => typeof value === 'string' && value.length > length ? `${value.slice(0, length)}…` : value
const textOf = content => (content ?? []).filter(block => block?.type === 'text').map(block => block.text).join('\n')
async function readEvents(id) {
  const handle = await ctx.sessionPersistence.open(id, 'read')
  const events = []
  let offset = 0
  for (;;) {
    const page = await handle.read(offset, 10000)
    events.push(...page.events)
    if (!page.events.length) break
    offset += page.events.length
  }
  const header = handle.header
  await handle.close()
  return { header, events }
}

async function nativeState(id) {
  if (!id) return null
  const { header, events } = await readEvents(id)
  const turns = events.filter(event => event.type === 'turn/end')
  const assistants = events.filter(event => event.type === 'assistant/message')
  const errors = events.filter(event => event.type === 'turn/end' && event.data.reason?.kind === 'error' || event.type === 'tool/result' && (event.data.error || event.data.message?.isError))
  return {
    id,
    origin: header.origin,
    parentSession: header.parentSession,
    depth: header.delegationDepth,
    eventCount: events.length,
    lastEvent: events.at(-1) && { type: events.at(-1).type, time: events.at(-1).time },
    lastTurnEnd: turns.at(-1)?.data ?? null,
    lastAssistant: assistants.at(-1) ? clip(textOf(assistants.at(-1).data.message.content), 400) : null,
    errors: errors.slice(-3).map(event => ({ type: event.type, data: event.type === 'tool/result' ? clip(textOf(event.data.message.content), 500) : event.data.reason })),
    actualModel: actualRoute(events),
  }
}

/** The route this Session's own log proves it used, folded like the board does. */
function actualRoute(events) {
  const context = events.filter(event => event.type === 'request/context').at(-1)?.data ?? null
  const config = events.filter(event => event.type === 'request/header').at(-1)?.data?.header?.config ?? null
  return resolveRoute(context, config)
}

async function actualRouteOf(id) {
  return id ? actualRoute((await readEvents(id)).events) : null
}

try {
  console.log(JSON.stringify({
    inspectedAt: new Date().toISOString(),
    sessionId,
    selectedRootId: root.id,
    availableRoots: roots.map(item => ({ id: item.id, status: item.status, createdAt: item.createdAt, objective: clip(item.objective, 160) })),
    mode,
    root: {
      id: root.id, status: root.status, paused: root.paused, revision: root.revision,
      childIds: root.childIds, blockedReasons: root.blockedReasons,
      executionId: root.executionId, result: root.result,
      error: root.error, recentEvents: root.events.slice(-12),
    },
    tasks: await Promise.all(tasks.map(async task => {
      const native = [...task.progressReports].reverse().find(report => report.data?.kind === 'native_execution')
      const nativeId = [...task.progressReports].reverse().find(report => report.data?.childId)?.data?.childId
      return {
        id: task.id, role: task.role, parentId: task.parentId,
        status: task.status, paused: task.paused, revision: task.revision,
        dependsOn: task.dependsOn, childIds: task.childIds,
        executionId: task.executionId, attempt: task.attempt,
        error: task.error, result: task.result && { ok: task.result.ok, summary: clip(task.result.summary) },
        latestProgress: task.progressReports.at(-1)?.summary,
        // The route Mega selected for this execution, beside the one the native
        // Session log proves. The Boss is the root Session itself.
        selectedModel: native?.data?.roleModel ?? task.model ?? null,
        actualModel: task.role === 'boss' ? await actualRouteOf(task.sessionId) : await actualRouteOf(nativeId),
        native: await nativeState(nativeId),
      }
    })),
  }, null, 2))
} finally {
  await ctx.fiber.dispose()
}
