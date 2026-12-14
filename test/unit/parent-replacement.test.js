import test from 'node:test'
import assert from 'node:assert/strict'
import { MegaService } from '../../src/host/service.js'

function serviceFixture() {
  const currentParent = { id: 'mega-new' }
  const service = Object.create(MegaService.prototype)
  service.availableParent = true
  service.hostCtx = { agents: { get: id => id === currentParent.id && service.availableParent ? currentParent : undefined } }
  service.executionById = new Map([['new-execution', {
    taskId: 'admin-task', executionId: 'new-execution', childId: currentParent.id,
    parent: currentParent, activation: {},
  }]])
  service.executionHistory = new Map()
  service.executionListeners = new Set()
  service.taskByAgent = new Map()
  service.stateChanged = () => {}
  service.progressReports = []
  service.scheduler = {
    getTask: async () => ({
      id: 'admin-task', status: 'running', executionId: 'new-execution',
      progressReports: [{ data: { kind: 'native_execution', childId: 'mega-old' } }],
    }),
    recordProgress: async (_taskId, report) => { service.progressReports.push(report); return {} },
    onEvent(listener) {
      const listeners = service.schedulerListeners ??= new Set()
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit(event) { for (const listener of [...service.schedulerListeners ?? []]) listener(event) },
  }
  return { service, currentParent }
}

const worker = { id: 'worker-task', parentId: 'admin-task', metadata: { parentAgentId: 'mega-old' } }

test('a Worker resolves the current native parent instead of the replaced creation parent', async () => {
  const { service, currentParent } = serviceFixture()
  assert.equal(await service.resolveParentAgent(worker, new AbortController().signal), currentParent)
})

test('a replacement parent can admit a waiting child through its real execution event', async () => {
  const { service, currentParent } = serviceFixture()
  service.availableParent = false
  const waiting = service.resolveParentAgent(worker, new AbortController().signal)
  service.availableParent = true
  service.bindExecution({
    taskId: 'admin-task', executionId: 'new-execution', childId: currentParent.id,
    activation: {}, parent: currentParent,
  })
  assert.equal(await waiting, currentParent)
  assert.equal(service.progressReports.at(-1).data.parentAgentId, currentParent.id)
})

test('a parent ending before publication rejects instead of waiting forever', async () => {
  const { service, currentParent } = serviceFixture()
  service.availableParent = false
  const waiting = service.resolveParentAgent(worker, new AbortController().signal)
  service.bindExecution({ taskId: 'admin-task', executionId: 'new-execution', childId: currentParent.id })
  service.unbindExecution('new-execution')
  await assert.rejects(waiting, /ended before admitting/)
})

const tick = () => new Promise(resolve => setImmediate(resolve))

test('a child of the root Boss container resolves the live Boss Agent at once', async () => {
  const { service } = serviceFixture()
  const bossAgent = { id: 'boss-agent' }
  service.hostCtx.agents.get = id => id === bossAgent.id ? bossAgent : undefined
  service.scheduler.getTask = async () => ({
    id: 'boss:root', status: 'pending', container: true, executionId: null,
    paused: false, result: null, progressReports: [],
  })
  const admin = { id: 'admin-task', parentId: 'boss:root', metadata: { parentAgentId: bossAgent.id } }
  assert.equal(await service.resolveParentAgent(admin, new AbortController().signal), bossAgent)
})

test('a child waits for a parent that is queued to start instead of failing', async () => {
  const { service, currentParent } = serviceFixture()
  let parent = { id: 'admin-task', status: 'ready', executionId: null, paused: false, result: null }
  service.scheduler.getTask = async () => structuredClone(parent)

  let settled = false
  const waiting = service.resolveParentAgent(worker, new AbortController().signal)
    .then(agent => { settled = true; return agent }, error => { settled = true; throw error })
  await tick()
  await tick()
  assert.equal(settled, false, 'the child does not fail while its parent is about to start')

  parent = { ...parent, status: 'running', executionId: 'new-execution' }
  service.bindExecution({
    taskId: 'admin-task', executionId: 'new-execution', childId: currentParent.id,
    activation: {}, parent: currentParent,
  })
  service.scheduler.emit({ taskId: 'admin-task' })
  assert.equal(await waiting, currentParent)
})

test('a child stops waiting when its queued parent ends before starting', async () => {
  const { service } = serviceFixture()
  let parent = { id: 'admin-task', status: 'ready', executionId: null, paused: false, result: null }
  service.scheduler.getTask = async () => structuredClone(parent)

  const waiting = service.resolveParentAgent(worker, new AbortController().signal)
  await tick()
  parent = { ...parent, status: 'failed' }
  service.scheduler.emit({ taskId: 'admin-task' })
  await assert.rejects(waiting, /ended \(failed\) before admitting the child/)
})

function childBarrierFixture() {
  const service = Object.create(MegaService.prototype)
  service.closed = false
  service.executionListeners = new Set()
  service.renewalNotices = new Map()
  service.renewalWaiters = new Map()
  service.deadlineNotices = new Set()
  const listeners = new Set()
  let tasks = []
  service.scheduler = {
    listTasks: async () => structuredClone(tasks),
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const parent = { id: 'admin-task', sessionId: 'root', executionId: 'admin-execution' }
  const agent = { id: 'mega-admin' }
  service.executionById = new Map([[parent.executionId, {
    executionId: parent.executionId, childId: agent.id, activation: {},
  }]])
  const setTasks = (entries, parentExecutionId = parent.executionId) => {
    tasks = [
      { id: parent.id, sessionId: parent.sessionId, executionId: parentExecutionId, status: 'running' },
      ...entries.map((entry, index) => {
        const state = typeof entry === 'string' ? { status: entry } : entry
        return {
          id: `worker-${index}`, parentId: parent.id, sessionId: parent.sessionId,
          paused: false, blockedReasons: [], ...state,
        }
      }),
    ]
    for (const listener of listeners) listener({ sessionId: parent.sessionId })
  }
  return { service, agent, parent, listeners, setTasks }
}

test('the Admin barrier follows durable pending/ready/running generations before releasing', { timeout: 1000 }, async () => {
  const { service, agent, parent, listeners, setTasks } = childBarrierFixture()
  setTasks(['running'])
  let settled = false
  const waiting = service.waitForAdminChildren(agent, parent, new AbortController().signal).then(() => { settled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  setTasks(['pending'])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false, 'an automatic retry backoff does not release the Admin')
  setTasks(['ready'])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false, 'a ready replacement without a native Activation still holds the Admin')
  setTasks(['running'])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  setTasks(['succeeded'])
  await waiting
  assert.equal(settled, true)
  assert.equal(listeners.size, 0)
  assert.equal(service.executionListeners.size, 0)
})

test('a paused child keeps the Admin barrier until it settles', { timeout: 1000 }, async () => {
  const { service, agent, parent, setTasks } = childBarrierFixture()
  setTasks([{ status: 'pending', paused: true }])
  let settled = false
  const waiting = service.waitForAdminChildren(agent, parent, new AbortController().signal).then(() => { settled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false, 'a paused child is unsettled, so the Admin must not be released')
  setTasks([{ status: 'pending', paused: false }])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  setTasks(['running'])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  setTasks(['failed'])
  await waiting
  assert.equal(settled, true)
})

test('the Admin barrier stops waiting when its execution owner is replaced', { timeout: 1000 }, async () => {
  const { service, agent, parent, listeners, setTasks } = childBarrierFixture()
  setTasks(['running'])
  const waiting = service.waitForAdminChildren(agent, parent, new AbortController().signal)
  setTasks(['running'], 'replacement-admin-execution')
  await waiting
  assert.equal(listeners.size, 0)
  assert.equal(service.executionListeners.size, 0)
})

test('fallback steering requires an accepted Activation for the latest native execution', async () => {
  const agent = { id: 'mega-admin' }
  const parent = { id: 'admin-task', sessionId: 'root', executionId: 'admin-execution', status: 'running' }
  const child = {
    id: 'worker-task', parentId: parent.id, sessionId: parent.sessionId,
    progressReports: [{ executionId: 'worker-execution', data: { kind: 'native_execution' } }],
  }
  const service = Object.create(MegaService.prototype)
  service.executionById = new Map([[parent.executionId, { childId: agent.id, activation: {} }]])
  service.executionHistory = new Map([['worker-execution', { parent: agent }]])
  service.scheduler = { listTasks: async () => [parent, child] }
  assert.equal(await service.adminChildrenNeedSteer(agent, parent), true, 'a pre-publication failure has no native notice')

  service.executionHistory.set('worker-execution', { parent: agent, activation: {} })
  assert.equal(await service.adminChildrenNeedSteer(agent, parent), false, 'an accepted Activation delivers the native notice')

  child.progressReports.push({ executionId: 'worker-retry', data: { kind: 'native_execution' } })
  service.executionHistory.set('worker-retry', { parent: agent })
  assert.equal(await service.adminChildrenNeedSteer(agent, parent), true, 'a retry that fails before publication needs a fresh fallback')
})

test('the Admin barrier releases once for the Admin own deadline notice', { timeout: 1000 }, async () => {
  const { service, agent, parent, setTasks } = childBarrierFixture()
  setTasks(['running'])
  let settled = false
  const waiting = service.waitForAdminChildren(agent, parent, new AbortController().signal).then(() => { settled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  service.adminDeadlineReached(parent.id)
  await waiting
  assert.equal(settled, true, 'the Admin must be able to read and answer its own deadline notice')

  // The notice is consumed: a later barrier keeps waiting for the children.
  setTasks(['running'])
  let releasedAgain = false
  const second = service.waitForAdminChildren(agent, parent, new AbortController().signal).then(() => { releasedAgain = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(releasedAgain, false)
  setTasks(['succeeded'])
  await second
  assert.equal(releasedAgain, true)
})

test('an Admin that is not waiting in the barrier keeps no stale deadline release', () => {
  const { service, parent } = childBarrierFixture()
  service.adminDeadlineReached(parent.id)
  assert.equal(service.deadlineNotices.size, 0)
})

test('the Admin barrier releases on abort and plugin close without leaking listeners', { timeout: 1000 }, async () => {
  const aborted = childBarrierFixture()
  aborted.setTasks(['running'])
  const controller = new AbortController()
  const waiting = aborted.service.waitForAdminChildren(aborted.agent, aborted.parent, controller.signal)
  controller.abort()
  await waiting
  assert.equal(aborted.listeners.size, 0)
  assert.equal(aborted.service.executionListeners.size, 0)

  const closed = childBarrierFixture()
  closed.setTasks(['ready'])
  const closing = closed.service.waitForAdminChildren(closed.agent, closed.parent, new AbortController().signal)
  closed.service.closed = true
  for (const listener of closed.service.executionListeners) listener({ closed: true })
  await closing
  assert.equal(closed.listeners.size, 0)
  assert.equal(closed.service.executionListeners.size, 0)
})
