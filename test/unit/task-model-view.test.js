import test from 'node:test'
import assert from 'node:assert/strict'
import { MegaService } from '../../src/host/service.js'

function fixture(roleModel = null) {
  const service = Object.create(MegaService.prototype)
  service.executionById = new Map()
  service.roleModels = { boss: null, admin: roleModel, worker: null }
  return service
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
