import test from 'node:test'
import assert from 'node:assert/strict'
import { MegaService } from '../../src/host/service.js'

function task(id, sessionId, extra = {}) {
  return {
    id, sessionId, parentId: null, role: 'worker', status: 'pending',
    createdAt: 1, updatedAt: 1, revision: 1, metadata: {}, executionId: null,
    progressReports: [], budget: { used: 0, reserved: 0, reserve: 0, limit: null, unit: 'tokens' },
    ...extra,
  }
}

test('orphan and cycle diagnostics never cross Session or objective boundaries', () => {
  const rootA = task('boss:a', 'session-a', { role: 'boss', createdAt: 10 })
  const rootB = task('boss:b', 'session-b', { role: 'boss', createdAt: 20 })
  const orphanA = task('orphan-a', 'session-a', { parentId: 'missing-a' })
  const cycleA1 = task('cycle-a1', 'session-a', { parentId: 'cycle-a2' })
  const cycleA2 = task('cycle-a2', 'session-a', { parentId: 'cycle-a1' })
  const tasks = [rootA, rootB, orphanA, cycleA1, cycleA2]
  const service = Object.create(MegaService.prototype)
  service.executionById = new Map()
  service.executor = { isQueued: () => false }
  service.roleModels = { boss: null, admin: null, worker: null }
  service.repository = {
    taskRecords: ({ sessionId } = {}) => tasks.filter(task => sessionId === undefined || task.sessionId === sessionId),
    rootRecord: taskId => tasks.find(task => task.id === taskId && task.parentId === null),
  }
  service.treeBudgetRecord = () => null
  service.treeBudgetLimit = () => null
  service.settingsView = () => ({ defaultBudget: null, overrides: [], roleModels: service.roleModels })
  service.domain = { table: () => ({ entries: () => [] }) }
  service.revision = 1
  service.recoveredBatches = []
  service.interruptedOnStart = []

  const snapshot = service.currentSnapshot()
  const treeA = snapshot.trees.find(tree => tree.id === rootA.id)
  const treeB = snapshot.trees.find(tree => tree.id === rootB.id)
  assert.deepEqual(treeA.tasks.map(item => item.id).sort(), ['boss:a', 'cycle-a1', 'cycle-a2', 'orphan-a'])
  assert.deepEqual(treeB.tasks.map(item => item.id), ['boss:b'], 'Session B receives no Session A diagnostics')
})
