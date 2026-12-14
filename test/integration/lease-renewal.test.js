import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

const textOf = messages => messages
  .map(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n'))
  .join('\n')

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * A Worker whose first model call outlives its lease. It then sees the deadline
 * notice, renews with a stage report, and only afterwards finishes the task.
 */
class RenewingAdapter extends OrganizationAdapter {
  constructor() {
    super({ workerCount: 1, workerParallelism: 1 })
    this.deadlineSeen = new Set()
    this.stageReported = new Set()
    this.firstCalls = new Set()
  }

  async *stream(options) {
    if (textOf(options.messages).includes('Mega execution deadline reached')) this.deadlineSeen.add(options.sessionId)
    yield* super.stream(options)
  }

  async route(role, sessionId, signal) {
    if (role === 'worker' && !this.firstCalls.has(sessionId)) {
      this.firstCalls.add(sessionId)
      await delay(1500)
      return { name: 'mega_status', args: {} }
    }
    if (role === 'worker' && this.deadlineSeen.has(sessionId) && !this.stageReported.has(sessionId)) {
      this.stageReported.add(sessionId)
      return { name: 'mega_report', args: {
        summary: 'Stage progress: half of the bounded work is done and the rest is in progress.',
        data: { stage: 1 },
        evidence: ['Outlived the first execution lease'],
        artifacts: [],
        unresolved: ['Remaining half of the work'],
        error: '',
      } }
    }
    return super.route(role, sessionId, signal)
  }
}

test('a Worker that reports at its deadline renews its lease and hands the stage progress to its Admin', { timeout: 30000 }, async t => {
  const adapter = new RenewingAdapter()
  const { ctx, service, boss } = await createMegaRuntime(t, adapter, { taskTimeoutMs: 500, renewalGraceMs: 10000 })
  boss.followup({
    id: 'lease-renewal-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Exercise execution lease renewal' }],
  })
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')

  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const admin = tasks.find(task => task.role === 'admin')
  const worker = tasks.find(task => task.role === 'worker')
  assert.equal(worker.status, 'succeeded')
  assert.equal(worker.attempt, 1, 'a renewed lease is not a new attempt')
  assert.deepEqual(worker.executions.map(execution => execution.outcome), ['succeeded'])
  const eventTypes = worker.events.map(event => event.type)
  assert.ok(eventTypes.includes('execution_deadline_reached'))
  assert.ok(eventTypes.includes('execution_renewed'))
  assert.ok(eventTypes.indexOf('execution_deadline_reached') < eventTypes.indexOf('execution_renewed'))

  // The stage report and the final report are two durable entries of one execution.
  const reports = worker.progressReports.filter(report => String(report.id).startsWith('report:'))
  assert.equal(reports.length, 2)
  assert.deepEqual(reports.map(report => report.id), [`report:${worker.executions[0].executionId}:1`, `report:${worker.executions[0].executionId}:2`])
  assert.match(reports[0].summary, /Stage progress/)
  assert.equal(adapter.deadlineSeen.size, 1)
  assert.equal(adapter.stageReported.size, 1)

  // The Admin received the stage progress as an internal Mega notice.
  const adminChildId = [...admin.progressReports].reverse().find(report => report.data?.kind === 'native_execution')?.data?.childId
  const handle = await ctx.sessionPersistence.open(adminChildId, 'read')
  const events = []
  for (let offset = 0; ;) {
    const page = await handle.read(offset, 5000)
    events.push(...page.events)
    if (page.events.length === 0) break
    offset += page.events.length
  }
  await handle.close()
  const notices = events
    .filter(event => event.type === 'user/message' && event.data.source?.kind === 'mega')
    .map(event => textOf([{ content: event.data.content }]))
  assert.ok(notices.some(text => text.includes('renewed its lease') && text.includes('Stage progress')), JSON.stringify(notices))
})

/**
 * An Admin held in its child barrier while its Worker runs. The barrier must
 * let the Admin's own deadline notice through, or the Admin can never renew.
 */
class RenewingAdminAdapter extends OrganizationAdapter {
  constructor() {
    super({ workerCount: 1, workerParallelism: 1, holdUntilRelease: true, useDefaultTimeouts: true, adminTimeoutMs: 500 })
    this.deadlineSeen = new Set()
    this.renewed = new Set()
  }

  async *stream(options) {
    const text = textOf(options.messages)
    if (text.includes('Mega execution deadline reached') && text.includes('You are the ADMIN for a bounded Mega task')) this.deadlineSeen.add(options.sessionId)
    yield* super.stream(options)
  }

  async route(role, sessionId, signal) {
    if (role === 'admin' && this.deadlineSeen.has(sessionId) && !this.renewed.has(sessionId)) {
      this.renewed.add(sessionId)
      return { name: 'mega_report', args: {
        summary: 'Admin stage progress: the Worker is still running and nothing is final yet.',
        data: { stage: 1 },
        evidence: ['Outlived the first Admin execution lease while waiting for the Worker'],
        artifacts: [],
        unresolved: ['Worker still running'], error: '',
      } }
    }
    return super.route(role, sessionId, signal)
  }
}

test('an Admin waiting for a Worker receives its own deadline notice and renews its lease', { timeout: 30000 }, async t => {
  const adapter = new RenewingAdminAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter, { taskTimeoutMs: 10000, renewalGraceMs: 1500 })
  boss.followup({
    id: 'admin-lease-renewal-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Exercise Admin execution lease renewal while a Worker runs' }],
  })
  await adapter.waitForWorkers(1)
  const started = await service.scheduler.listTasks({ sessionId: boss.id })
  const adminId = started.find(task => task.role === 'admin').id
  const renewed = await waitForTask(service, adminId, task => task.events.some(event => event.type === 'execution_renewed'), 10000)
  assert.equal(renewed.status, 'running')
  adapter.releaseWork()

  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
  const admin = (await service.scheduler.listTasks({ sessionId: boss.id })).find(task => task.role === 'admin')
  assert.equal(admin.status, 'succeeded')
  assert.equal(admin.attempt, 1, 'a renewed lease is not a new attempt')
  assert.equal(admin.executions.some(execution => execution.outcome === 'timeout'), false)
  assert.equal(adapter.deadlineSeen.size, 1)
  assert.equal(adapter.renewed.size, 1)
})
