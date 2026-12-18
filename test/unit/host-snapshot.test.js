import test from 'node:test'
import assert from 'node:assert/strict'
import { MegaService } from '../../src/host/service.js'
import { DshTaskRepository, storageKey } from '../../src/host/repository.js'

function table(records = {}) {
  const map = new Map(Object.entries(records))
  return {
    get: key => map.get(key),
    entries: () => [...map.entries()][Symbol.iterator](),
    put: async (key, value) => { map.set(key, value) },
    delete: async key => { map.delete(key) },
  }
}

function domain(tables = {}) {
  return { table: name => tables[name] ?? table() }
}

function task(id, sessionId, extra = {}) {
  return {
    id, sessionId, parentId: null, childIds: [], role: 'boss', status: 'running', container: true,
    createdAt: 1, updatedAt: 1, revision: 1, metadata: {}, executionId: null, objective: id,
    progressReports: [], artifacts: [], budget: { used: 5, reserved: 0, reserve: 0, limit: null, unit: 'tokens' },
    ...extra,
  }
}

/** A Host service whose only storage is in-memory tables, counting full copies. */
function serviceOver(tables) {
  const repository = new DshTaskRepository(domain(tables))
  let fullCopies = 0
  const copy = repository.snapshot
  repository.snapshot = () => { fullCopies += 1; return copy() }
  const service = Object.create(MegaService.prototype)
  Object.assign(service, {
    repository,
    domain: domain(tables),
    defaultTreeBudget: 1000,
    treeAgentLimit: 64,
    roleModels: { boss: null, admin: null, worker: null },
    executionById: new Map(),
    executor: { isQueued: () => false },
    watchers: new Set(),
    sessionModels: { routeOf: () => null },
    revision: 3,
    recoveredBatches: [],
    interruptedOnStart: [],
  })
  return { service, repository, fullCopies: () => fullCopies }
}

const rootA = task('boss:session-a', 'session-a')
const childA = task('task-a1', 'session-a', { parentId: 'boss:session-a', role: 'worker', container: false })
const laterA = task('boss:session-a:5', 'session-a', { createdAt: 2 })
const rootB = task('boss:session-b', 'session-b')
const childB = task('task-b1', 'session-b', { parentId: 'boss:session-b', role: 'admin', container: false })

const tables = () => ({
  tasks: table({
    [storageKey(rootA.id)]: rootA,
    [storageKey(childA.id)]: childA,
    [storageKey(laterA.id)]: laterA,
    [storageKey(rootB.id)]: rootB,
    [storageKey(childB.id)]: childB,
  }),
  idempotency: table({ [storageKey('delegate:1')]: { commandId: 'delegate:1', response: [] } }),
  events: table(),
  tree_budgets: table({
    [storageKey('boss:session-a')]: { treeId: 'boss:session-a', sessionId: 'session-a', limit: 250, updatedAt: 1 },
    [storageKey('session-b')]: { sessionId: 'session-b', limit: 77, updatedAt: 2 },
  }),
  mode_bindings: table({
    [storageKey('session-a')]: { sessionId: 'session-a', executionMode: 'mega', locked: true, boundAt: 1 },
  }),
})

test('a board snapshot reads stored records by id and scope instead of copying the whole repository', () => {
  const { service, fullCopies } = serviceOver(tables())

  const snapshot = service.currentSnapshot()

  assert.equal(fullCopies(), 0, 'building a snapshot must not copy every task and command')
  assert.deepEqual(snapshot.trees.map(tree => tree.id).sort(), [rootA.id, laterA.id, rootB.id].sort())
  const byId = new Map(snapshot.trees.map(tree => [tree.id, tree]))
  assert.deepEqual(byId.get(rootA.id).tasks.map(item => item.id).sort(), [rootA.id, childA.id].sort())
  assert.deepEqual(byId.get(rootB.id).tasks.map(item => item.id).sort(), [rootB.id, childB.id].sort())
  // A later objective of the same Session is its own tree.
  assert.deepEqual(byId.get(laterA.id).tasks.map(item => item.id), [laterA.id])

  const scoped = service.currentSnapshot('session-b')
  assert.equal(fullCopies(), 0, 'a Session scope must not copy the other Sessions either')
  assert.deepEqual(scoped.trees.map(tree => tree.id), [rootB.id])
  assert.deepEqual(scoped.bindings.map(binding => binding.sessionId), [])
  assert.deepEqual(scoped.trees[0].tasks.map(item => item.id).sort(), [rootB.id, childB.id].sort())
})

test('per-tree budgets resolve from the single stored record, including legacy Session overrides', () => {
  const { service, fullCopies } = serviceOver(tables())

  const byId = new Map(service.currentSnapshot().trees.map(tree => [tree.id, tree]))

  assert.equal(byId.get(rootA.id).budgetLimit, 250)
  assert.equal(byId.get(rootA.id).budgetSource, 'override')
  // The legacy record was keyed by Session when only `boss:<session>` existed.
  assert.equal(byId.get(rootB.id).budgetLimit, 77)
  assert.equal(byId.get(rootB.id).budgetSource, 'override')
  assert.equal(byId.get(laterA.id).budgetLimit, 1000, 'a later objective never inherits the original tree override')
  assert.equal(byId.get(laterA.id).budgetSource, 'default')

  assert.equal(service.treeBudgetLimit(rootB.id), 77)
  assert.equal(service.treeBudgetLimit(laterA.id), 1000)
  assert.equal(service.treeBudgetLimit('task-b1'), 1000)
  assert.equal(fullCopies(), 0)
})

test('snapshot views are detached from the stored records', () => {
  const { service, repository } = serviceOver(tables())

  const snapshot = service.currentSnapshot()
  const view = snapshot.trees.find(tree => tree.id === rootB.id).tasks.find(item => item.id === childB.id)
  view.objective = 'changed by the caller'
  view.budget.used = 999

  const stored = repository.tasks.get(storageKey(childB.id))
  assert.equal(stored.objective, childB.id)
  assert.equal(stored.budget.used, 5)
})

test('a tree window forwards only the requested Boss trees and counts the rest', () => {
  const { service } = serviceOver(tables())
  const original = service.taskView.bind(service)
  const viewed = []
  service.taskView = (task, options) => {
    viewed.push(task.id)
    return original(task, options)
  }

  const latest = service.currentSnapshot(undefined, { latestPerSession: true })
  assert.deepEqual(latest.trees.map(tree => tree.id), [laterA.id, rootB.id])
  assert.equal(latest.treeCount, 3)
  assert.deepEqual(viewed.sort(), [laterA.id, rootB.id, childB.id].sort(),
    'the excluded history is never turned into a task view')

  viewed.length = 0
  const sessionLatest = service.currentSnapshot('session-a', { history: 0 })
  assert.deepEqual(sessionLatest.trees.map(tree => tree.id), [laterA.id])
  assert.equal(sessionLatest.treeCount, 2)
  assert.deepEqual(viewed.sort(), [laterA.id].sort())

  viewed.length = 0
  const oneOlder = service.currentSnapshot('session-a', { history: 1 })
  assert.deepEqual(oneOlder.trees.map(tree => tree.id), [laterA.id, rootA.id])
  assert.equal(oneOlder.treeCount, 2)
  assert.deepEqual(viewed.sort(), [rootA.id, childA.id, laterA.id].sort())
})

test('a member Session window returns only the tree that owns it', async () => {
  const memberTables = tables()
  const member = task('task-a2', 'session-a', {
    parentId: 'boss:session-a', role: 'worker', container: false,
    progressReports: [{ data: { kind: 'native_execution', childId: 'session-child-a' } }],
  })
  await memberTables.tasks.put(storageKey(member.id), member)
  const { service } = serviceOver(memberTables)

  const owned = service.currentSnapshot('session-a', { memberSession: 'session-child-a' })
  assert.deepEqual(owned.trees.map(tree => tree.id), [rootA.id])
  assert.equal(owned.treeCount, 1)
  assert.deepEqual(owned.trees[0].tasks.map(item => item.id).sort(), [rootA.id, childA.id, member.id].sort())

  const unknown = service.currentSnapshot('session-a', { memberSession: 'session-missing' })
  assert.deepEqual(unknown.trees, [])
  assert.equal(unknown.treeCount, 0)
})

test('the direct snapshot method still accepts its previous signal position', () => {
  const { service } = serviceOver(tables())
  const snapshot = service.snapshot(undefined, new AbortController().signal)
  assert.equal(snapshot.trees.length, 3)
  assert.equal(snapshot.treeCount, 3)
})

test('watch keeps its previous argument position and streams the requested window', async () => {
  const { service } = serviceOver(tables())
  const legacyController = new AbortController()
  const legacy = service.watch('session-a', legacyController.signal)
  assert.equal((await legacy.next()).value.trees.length, 2, 'without a window the old watch shape keeps all trees')
  legacyController.abort()
  assert.equal((await legacy.next()).done, true)

  const windowController = new AbortController()
  const windowed = service.watch('session-a', { history: 0 }, windowController.signal)
  assert.deepEqual((await windowed.next()).value.trees.map(tree => tree.id), [laterA.id])
  windowController.abort()
  assert.equal((await windowed.next()).done, true)
})
