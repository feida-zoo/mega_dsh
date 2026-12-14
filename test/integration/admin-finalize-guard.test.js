import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

const textOf = messages => messages
  .map(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n'))
  .join('\n')

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

async function until(predicate, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await delay(25)
  }
  throw new Error('Timed out waiting for a condition')
}

async function waitForRole(service, sessionId, role, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const task = (await service.scheduler.listTasks({ sessionId })).find(item => item.role === role)
    if (task) return task
    if (Date.now() > deadline) throw new Error(`Timed out waiting for a ${role} task`)
    await delay(25)
  }
}

async function readEvents(ctx, sessionId) {
  const handle = await ctx.sessionPersistence.open(sessionId, 'read')
  const events = []
  for (let offset = 0; ;) {
    const page = await handle.read(offset, 5000)
    events.push(...page.events)
    if (page.events.length === 0) break
    offset += page.events.length
  }
  await handle.close()
  return events
}

const childIdOf = task => [...task.progressReports].reverse().find(report => report.data?.kind === 'native_execution')?.data?.childId

const objective = (id, text) => ({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })

/**
 * An Admin that submits its final result while its Worker is still running.
 * DSH seals the run at that moment, so Mega has to deny the tool instead.
 */
class EarlyFinalizeAdapter extends OrganizationAdapter {
  constructor() {
    super({ workerCount: 1, workerParallelism: 1, holdUntilRelease: true })
    this.premature = new Set()
    this.denials = new Set()
  }

  async *stream(options) {
    if (textOf(options.messages).includes('Mega has not accepted this final result')) this.denials.add(options.sessionId)
    yield* super.stream(options)
  }

  async route(role, sessionId, signal) {
    const agent = this.service.ctx.agents.get(sessionId)
    if (role === 'admin' && !this.premature.has(sessionId)) {
      const current = await this.service.taskForAgent(agent)
      const status = await this.service.status(agent)
      const children = status.tasks.filter(task => task.parentId === current.id)
      if (children.length > 0 && children.some(task => task.status !== 'succeeded')) {
        this.premature.add(sessionId)
        return { name: 'structured_output', args: { summary: 'Premature final result', evidence: [], artifacts: [], unresolved: [], error: '' } }
      }
    }
    return super.route(role, sessionId, signal)
  }
}

test('an Admin that submits while a Worker is running is denied and still finishes in one attempt', { timeout: 30000 }, async t => {
  const adapter = new EarlyFinalizeAdapter()
  const { ctx, service, boss } = await createMegaRuntime(t, adapter)
  boss.followup(objective('premature-finalize', 'Verify that a premature Admin final result is denied'))
  await adapter.waitForWorkers(1)
  await until(() => adapter.denials.size === 1)
  adapter.releaseWork()

  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const admin = tasks.find(task => task.role === 'admin')
  const worker = tasks.find(task => task.role === 'worker')
  assert.equal(admin.status, 'succeeded')
  assert.equal(admin.attempt, 1, 'a denied final result must not cost an attempt')
  assert.equal(worker.status, 'succeeded')
  assert.equal(adapter.premature.size, 1)
  assert.equal(adapter.denials.size, 1)

  const events = await readEvents(ctx, childIdOf(admin))
  const results = events.filter(event => event.type === 'tool/result')
  assert.ok(results.some(event => event.data?.message?.isError === true), 'the premature structured output is a tool error')
  assert.equal(
    results.filter(event => (event.data?.message?.content ?? []).some(block => block.text?.includes('structured output already recorded'))).length,
    0,
    'the Admin never loses its tools',
  )
})

/**
 * A Worker that never submits a structured result fails every attempt. The
 * Admin tries to finish anyway, which Mega denies; its next attempt must be
 * told why the previous one ended.
 */
class UnrecoverableWorkerAdapter extends OrganizationAdapter {
  constructor() {
    super({ workerCount: 2, workerParallelism: 2 })
    this.tried = new Set()
    this.leftCalls = new Map()
    this.denials = new Set()
    this.adminPrompts = new Map()
  }

  async *stream(options) {
    const text = textOf(options.messages)
    if (text.includes('Mega has not accepted this final result')) this.denials.add(options.sessionId)
    if (text.includes('You are the ADMIN for a bounded Mega task') && !this.adminPrompts.has(options.sessionId)) {
      this.adminPrompts.set(options.sessionId, text)
    }
    yield* super.stream(options)
  }

  async route(role, sessionId, signal) {
    const agent = this.service.ctx.agents.get(sessionId)
    if (role === 'worker') {
      const current = await this.service.taskForAgent(agent)
      if (current.objective.includes('left independent work')) {
        // The first call still passes the scripted Worker gate and reports; the
        // second ends the turn with text, which DSH records as a failed run.
        const calls = (this.leftCalls.get(sessionId) ?? 0) + 1
        this.leftCalls.set(sessionId, calls)
        if (calls > 1) return { text: 'I will not submit a structured result' }
      }
    }
    if (role === 'admin') {
      const current = await this.service.taskForAgent(agent)
      const status = await this.service.status(agent)
      const children = status.tasks.filter(task => task.parentId === current.id)
      if (children.some(task => task.status === 'failed')) {
        if (this.tried.has(sessionId)) return { text: 'The Worker cannot be recovered.' }
        this.tried.add(sessionId)
        return { name: 'structured_output', args: { summary: 'Final result with a failed Worker', evidence: [], artifacts: [], unresolved: [], error: '' } }
      }
    }
    return super.route(role, sessionId, signal)
  }
}

test('a failed Worker blocks the Admin final result and the Admin retry is told why', { timeout: 40000 }, async t => {
  const adapter = new UnrecoverableWorkerAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup(objective('failed-worker-finalize', 'Verify that a failed Worker blocks the Admin final result'))
  const adminId = (await waitForRole(service, boss.id, 'admin')).id
  const admin = await waitForTask(service, adminId, task => task.status === 'failed', 30000)
  assert.equal(admin.error.code, 'subagent_error')
  assert.equal(admin.attempt, 3)
  const left = (await service.scheduler.listTasks({ sessionId: boss.id })).find(task => task.objective.includes('left independent work'))
  assert.equal(left.status, 'failed')
  assert.equal(left.attempt, 3)
  assert.equal(adapter.denials.size, 3, 'every Admin attempt was denied while the Worker was failed')

  const retries = [...adapter.adminPrompts.values()].filter(text => text.includes('was rejected'))
  assert.equal(retries.length, 2, 'the second and third attempts carry the rejection of the previous one')
  for (const prompt of retries) {
    assert.match(prompt, /was rejected: subagent_error/)
    assert.match(prompt, /Its last message was: The Worker cannot be recovered\./)
  }
})
