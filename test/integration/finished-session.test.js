import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'
import { storageKey } from '../../src/host/repository.js'

const terminal = new Set(['succeeded', 'failed', 'cancelled'])

/** Starts the same delegated Admin shape for each genuinely new user objective. */
class SequentialObjectivesAdapter extends OrganizationAdapter {
  async route(role, sessionId, signal) {
    if (role === 'boss') {
      const agent = this.service.ctx.agents.get(sessionId)
      const root = await this.service.rootForAgent(agent)
      const latestUser = [...agent.session.snapshotEvents()].reverse()
        .find(event => event.type === 'user/message' && event.data.source.kind === 'user')
      if (!root || (terminal.has(root.status) && root.metadata?.userMessageSeq !== latestUser?.seq)) {
        return { name: 'mega_delegate', args: {
          // Deliberately reuse the key: the planned root must namespace it.
          idempotencyKey: 'shared-objective-plan',
          tasks: [{
            key: 'domain', objective: `Own objective ${latestUser?.seq}`,
            input: 'Use dynamic Workers', completionCriteria: ['All necessary work has evidence'],
          }],
        } }
      }
    }
    return super.route(role, sessionId, signal)
  }
}

async function followup(boss, id, text) {
  boss.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
  for (let attempt = 0; attempt < 100; attempt++) {
    const event = [...boss.session.snapshotEvents()].reverse()
      .find(item => item.type === 'user/message' && item.data.id === id)
    if (event) return event
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  throw new Error(`User event ${id} did not reach the Session`)
}

test('a completed objective starts a fresh tree on the next user task', { timeout: 30000 }, async t => {
  const adapter = new SequentialObjectivesAdapter({ workerCount: 1, workerParallelism: 1 })
  const { service, boss } = await createMegaRuntime(t, adapter)

  await followup(boss, 'objective-one', 'Complete the first objective with a real Admin and Worker')
  const first = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  await boss.whenIdle()
  const firstResult = structuredClone(first.result)
  const firstChildren = [...first.childIds]

  // Simulate a pre-multi-objective root with no persisted userMessageSeq.
  const legacy = await service.scheduler.getTask(first.id)
  delete legacy.metadata.userMessageSeq
  await service.repository.saveTask({ ...legacy, revision: legacy.revision + 1 }, legacy.revision)

  const secondMessage = await followup(boss, 'objective-two', 'A genuinely new objective needs another real organization')
  const secondId = `boss:${boss.id}:${secondMessage.seq}`
  const second = await waitForTask(service, secondId, task => task.status === 'succeeded', 25000)
  assert.notEqual(second.id, first.id)

  const firstAfter = await service.scheduler.getTask(first.id)
  assert.equal(firstAfter.status, 'succeeded')
  assert.deepEqual(firstAfter.result, firstResult, 'the old final result is immutable')
  assert.deepEqual(firstAfter.childIds, firstChildren)

  const snapshot = service.currentSnapshot()
  assert.equal(snapshot.trees.length, 2)
  const firstTree = snapshot.trees.find(tree => tree.id === first.id)
  const secondTree = snapshot.trees.find(tree => tree.id === second.id)
  assert.equal(firstTree.tasks.length, 3, 'Boss + Admin + Worker')
  assert.equal(secondTree.tasks.length, 3)
  for (const tree of [firstTree, secondTree]) {
    assert.ok(tree.tasks.every(task => rootFor(tree, task) === tree.id), 'tree members cannot mix objectives')
    assert.ok(tree.tasks.some(task => task.role === 'admin' && task.executionEntityId))
    assert.ok(tree.tasks.some(task => task.role === 'worker' && task.executionEntityId))
  }
  assert.equal(secondTree.finalResult.data.tasks.length, secondTree.tasks.length - 1)

  // A legacy Session-keyed override belongs only to the original Boss tree.
  await service.domain.table('tree_budgets').put(storageKey(boss.id), {
    sessionId: boss.id, limit: 99, updatedAt: Date.now(),
  })
  let trees = service.currentSnapshot().trees
  assert.equal(trees.find(tree => tree.id === first.id).budgetLimit, 99)
  assert.equal(trees.find(tree => tree.id === second.id).budgetLimit, null)

  // New clients address an exact tree; old Session-only clients keep targeting
  // the original tree rather than ambiguously modifying the latest objective.
  await service.action({ type: 'set_tree_budget', treeId: first.id, limit: 111, commandId: 'budget-first' }, t.signal)
  await service.action({ type: 'set_tree_budget', treeId: second.id, limit: 222, commandId: 'budget-second' }, t.signal)
  trees = service.currentSnapshot().trees
  assert.equal(trees.find(tree => tree.id === first.id).budgetLimit, 111)
  assert.equal(trees.find(tree => tree.id === second.id).budgetLimit, 222)
  await service.action({ type: 'set_tree_budget', sessionId: boss.id, limit: 333, commandId: 'budget-legacy' }, t.signal)
  trees = service.currentSnapshot().trees
  assert.equal(trees.find(tree => tree.id === first.id).budgetLimit, 333)
  assert.equal(trees.find(tree => tree.id === second.id).budgetLimit, 222)
})

function rootFor(tree, task) {
  const byId = new Map(tree.tasks.map(item => [item.id, item]))
  let current = task
  while (current?.parentId) current = byId.get(current.parentId)
  return current?.id ?? null
}
