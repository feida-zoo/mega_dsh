import { randomUUID } from 'node:crypto'
import { OrganizationAdapter } from '../../test/integration/helpers/scripted-adapter.js'
import { createMegaRuntime } from '../../test/integration/helpers/runtime.js'

const rootPath = process.argv[2]
if (!rootPath) throw new Error('Usage: prepare-session.js <isolatedRoot>')
const sessionId = `session-e2e-${randomUUID()}`
const controller = new AbortController()
const cleanup = []
const t = { signal: controller.signal, after: fn => cleanup.push(fn), diagnostic() {} }
let context
try {
  const runtime = await createMegaRuntime(t, new OrganizationAdapter(), { sessionId, rootPath })
  context = runtime.ctx
  await context.sessions.flush(runtime.boss.session)
  console.log(JSON.stringify({ sessionId, rootPath: runtime.root }))
} finally {
  await context?.fiber.dispose()
  for (const dispose of cleanup.reverse()) await dispose()
}
