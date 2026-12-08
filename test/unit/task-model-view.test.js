import test from 'node:test'
import assert from 'node:assert/strict'
import { MegaService } from '../../src/host/service.js'
import { SessionModelObserver } from '../../src/host/session-models.js'

function fixture(roleModel = null, sessions = {}) {
  const service = Object.create(MegaService.prototype)
  service.executionById = new Map()
  service.executor = { isQueued: () => false }
  service.roleModels = { boss: null, admin: roleModel, worker: null }
  service.sessionModels = new SessionModelObserver({ sessions: { get: id => sessions[id] }, query: () => undefined })
  return service
}

function nativeSession(context, config = null) {
  return { requestContext: () => context, requestHeader: () => config === null ? undefined : { config } }
}

function task(extra = {}) {
  return {
    id: 'task-view', sessionId: 'boss-root', role: 'admin', executionId: null,
    progressReports: [], metadata: {}, ...extra,
  }
}

test('task view shows selected routes before publication and preserves native history', () => {
  const taskModel = { provider: 'mock', model: 'mock-task', reasoningEffort: 'high' }
  const roleModel = { provider: 'mock', model: 'mock-admin', reasoningEffort: 'low' }
  const service = fixture(roleModel)

  // Before native publication the effective selected route must not be
  // misreported as parent inheritance.
  assert.deepEqual(service.taskView(task({ model: taskModel })).roleModel, taskModel)
  assert.deepEqual(service.taskView(task()).roleModel, roleModel)
  assert.equal(fixture().taskView(task()).roleModel, null)
  service.roleModels.boss = { provider: 'mock', model: 'mock-boss' }
  assert.equal(service.taskView(task({ role: 'boss' })).roleModel, null, 'Boss defaults are not native child execution routes')

  // Once a native record exists it is historical evidence. In particular, an
  // inherited null must not turn into a newly configured role default later.
  const nativeInherited = task({ progressReports: [{ data: { kind: 'native_execution', childId: 'mega-old' } }] })
  assert.equal(service.taskView(nativeInherited).roleModel, null)
  const nativeOverride = task({
    model: taskModel,
    progressReports: [{ data: { kind: 'native_execution', childId: 'mega-old', roleModel } }],
  })
  assert.deepEqual(service.taskView(nativeOverride).roleModel, roleModel)

  // Snapshot consumers receive detached values, never references to task input
  // or the authoritative role settings.
  const pendingTask = task({ model: taskModel })
  const pendingView = service.taskView(pendingTask)
  pendingView.roleModel.model = 'mutated'
  assert.equal(pendingTask.model.model, 'mock-task')
  const roleView = service.taskView(task())
  roleView.roleModel.model = 'mutated'
  assert.equal(service.roleModels.admin.model, 'mock-admin')
})

test('the board view adds the route the executing Session actually used', () => {
  const service = fixture(null, {
    'boss-root': nativeSession({ provider: 'mock', model: 'mock-boss' }, { provider: 'mock', model: 'mock-boss', reasoningEffort: 'max' }),
    'mega-child': nativeSession({ provider: 'mock', model: 'mock-actual' }, { provider: 'mock', model: 'mock-actual', reasoningEffort: 'high' }),
  })
  const child = task({
    progressReports: [{ data: { kind: 'native_execution', childId: 'mega-child', roleModel: { provider: 'mock', model: 'mock-selected' } } }],
  })

  const board = service.taskView(child, { actual: true })
  assert.deepEqual(board.actualModel, { provider: 'mock', model: 'mock-actual', reasoningEffort: 'high' })
  assert.deepEqual(board.roleModel, { provider: 'mock', model: 'mock-selected' }, 'the selected route stays visible beside the actual one')
  assert.equal('actualModel' in service.taskView(child), false, 'the model-visible status keeps its own shape')

  const boss = service.taskView(task({ role: 'boss' }), { actual: true })
  assert.deepEqual(boss.actualModel, { provider: 'mock', model: 'mock-boss', reasoningEffort: 'max' }, 'the Boss reads its own root Session')
  assert.equal(boss.roleModel, null)

  // Snapshot consumers receive detached values, never the observer's cached route.
  board.actualModel.model = 'mutated'
  assert.deepEqual(service.taskView(child, { actual: true }).actualModel, { provider: 'mock', model: 'mock-actual', reasoningEffort: 'high' })
})

test('a task without an executing Session has no actual route and reads no Session', () => {
  const service = Object.create(MegaService.prototype)
  service.executionById = new Map()
  service.executor = { isQueued: () => false }
  service.roleModels = { boss: null, admin: null, worker: null }
  service.sessionModels = new SessionModelObserver({
    sessions: { get: id => id === 'boss-root' ? nativeSession(null) : undefined },
    query: () => undefined,
  })
  assert.equal(service.taskView(task(), { actual: true }).actualModel, null)
  assert.equal(service.taskView(task({ role: 'boss' }), { actual: true }).actualModel, null,
    'a Boss Session that made no model request has no route')
})
