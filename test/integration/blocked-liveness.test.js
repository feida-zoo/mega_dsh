import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

/**
 * Boss delegates an Admin and a dependent Admin. The dependency fails, so the
 * dependent settles as `blocked`. The Boss then ends its turn without
 * finalizing: supervision must steer it instead of leaving the tree pending.
 */
class BlockedSupervisionAdapter extends OrganizationAdapter {
  constructor() {
    super({ workerCount: 1, workerParallelism: 1 })
    this.awaitingFinalize = new Set()
    this.finalized = new Set()
  }

  async route(role, sessionId, signal) {
    const service = this.service
    const agent = service.ctx.agents.get(sessionId)
    if (role === 'boss') {
      const status = await service.status(agent)
      const root = status.tasks.find(task => task.parentId === null)
      const children = root ? status.tasks.filter(task => task.parentId === root.id) : []
      if (children.length === 0) {
        return { name: 'mega_delegate', args: {
          idempotencyKey: 'blocked-plan-v1',
          tasks: [
            { key: 'dependency', objective: 'Dependency whose execution fails', completionCriteria: ['Return evidence'] },
            { key: 'dependent', objective: 'Dependent blocked by that failure', completionCriteria: ['Return evidence'], dependsOn: ['dependency'] },
          ],
        } }
      }
      if (this.finalized.has(sessionId)) return { text: 'The dependency failed, so the tree failed.' }
      const settled = children.every(task => ['succeeded', 'failed', 'cancelled', 'blocked'].includes(task.status))
      if (!settled) return { text: 'Admins are still running; awaiting native completion notices.' }
      if (!this.awaitingFinalize.has(sessionId)) {
        // Model-typical behavior: end the turn after seeing the failure without
        // finalizing. The Host must steer instead of leaving the Boss pending.
        this.awaitingFinalize.add(sessionId)
        return { text: 'One Admin failed; I will review the outcome before reporting.' }
      }
      this.finalized.add(sessionId)
      return { name: 'mega_finalize', args: {
        idempotencyKey: 'blocked-final-v1', verified: true,
        summary: 'Dependency failed; dependent blocked', data: {}, artifacts: [],
      } }
    }
    if (role === 'admin') {
      const task = await service.taskForAgent(agent)
      const evidence = [`Native Admin execution for ${task?.id ?? sessionId}`]
      if (task?.objective.includes('Dependency whose execution fails')) {
        return { name: 'structured_output', args: {
          summary: 'Dependency work encountered an unresolved blocker', evidence,
          artifacts: [], unresolved: ['The dependency cannot be verified'], error: '',
        } }
      }
      return { name: 'structured_output', args: { summary: 'Dependent work complete', evidence, artifacts: [], unresolved: [], error: '' } }
    }
    return super.route(role, sessionId, signal)
  }
}

test('a failed dependency plus a blocked dependent steers the Boss to a real finalize', { timeout: 30000 }, async t => {
  const adapter = new BlockedSupervisionAdapter()
  const { service, boss } = await createMegaRuntime(t, adapter, { maxAttempts: 1 })
  boss.followup({
    id: 'blocked-liveness-objective', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Execute the dependent review work' }],
  })

  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'failed', 25000)
  assert.equal(root.error.code, 'descendant_failed')
  assert.equal(root.result, null)

  const tasks = await service.scheduler.listTasks({ sessionId: boss.id })
  const dependent = tasks.find(task => task.objective.startsWith('Dependent blocked'))
  assert.equal(dependent.status, 'blocked')
  assert.equal(dependent.attempt, 0, 'the blocked dependent never ran')
  assert.ok(root.error.details.taskIds.includes(dependent.id))
  assert.equal(service.turnNudges.get(boss.id), 1, 'the Boss was steered once to finalize')
})
