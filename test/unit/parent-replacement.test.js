import test from 'node:test'
import assert from 'node:assert/strict'
import { MegaService } from '../../src/host/service.js'

function serviceFixture() {
  const currentParent = { id: 'mega-new' }
  const service = Object.create(MegaService.prototype)
  service.availableParent = true
  service.hostCtx = { agents: { get: id => id === currentParent.id && service.availableParent ? currentParent : undefined } }
  service.executionById = new Map()
  service.executionHistory = new Map()
  service.executionListeners = new Set()
  service.taskByAgent = new Map()
  service.stateChanged = () => {}
  service.scheduler = {
    getTask: async () => ({
      id: 'admin-task', status: 'running', executionId: 'new-execution',
      progressReports: [{ data: { kind: 'native_execution', childId: 'mega-new' } }],
    }),
    recordProgress: async () => ({}),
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
})

test('a parent ending before publication rejects instead of waiting forever', async () => {
  const { service, currentParent } = serviceFixture()
  service.availableParent = false
  const waiting = service.resolveParentAgent(worker, new AbortController().signal)
  service.bindExecution({ taskId: 'admin-task', executionId: 'new-execution', childId: currentParent.id })
  service.unbindExecution('new-execution')
  await assert.rejects(waiting, /ended before admitting/)
})
