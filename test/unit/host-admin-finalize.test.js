import test from 'node:test'
import assert from 'node:assert/strict'
import { MegaService } from '../../src/host/service.js'

const adminTask = { id: 'task-admin', role: 'admin', status: 'running', parentId: 'boss:root' }
const child = (id, status, attempt = 1) => ({
  id, role: 'worker', status, parentId: 'task-admin', attempt, retry: { maxAttempts: 3 },
})
const adminAgent = { id: 'mega-admin', session: { header: { origin: 'subagent', delegationDepth: 1 } } }

function service(records, agentId = 'mega-admin', taskId = 'task-admin') {
  const instance = Object.create(MegaService.prototype)
  instance.taskByAgent = new Map(agentId === null ? [] : [[agentId, taskId]])
  instance.repository = { taskRecords: () => records }
  return instance
}

test('an Admin cannot seal its run while a direct child is running or failed', () => {
  const reason = service([adminTask, child('task-a', 'running'), child('task-b', 'failed', 3), child('task-c', 'succeeded')])
    .adminFinalizeBlock(adminAgent)
  assert.match(reason, /Mega has not accepted this final result/)
  assert.match(reason, /task-a is running \(attempt 1\/3\)/)
  assert.match(reason, /task-b is failed \(attempt 3\/3\)/)
  assert.doesNotMatch(reason, /task-c/)
})

test('an Admin whose direct children all succeeded may submit its final result', () => {
  assert.equal(service([adminTask, child('task-a', 'succeeded'), child('task-b', 'succeeded')]).adminFinalizeBlock(adminAgent), undefined)
})

test('an Admin without children, a Worker, the Boss and an unknown Agent are never blocked', () => {
  assert.equal(service([adminTask]).adminFinalizeBlock(adminAgent), undefined)
  const workerTask = { id: 'task-worker', role: 'worker', status: 'running', parentId: 'task-admin' }
  const worker = { id: 'mega-worker', session: { header: { origin: 'subagent', delegationDepth: 2 } } }
  assert.equal(service([adminTask, workerTask, child('task-a', 'running')], 'mega-worker', 'task-worker').adminFinalizeBlock(worker), undefined)
  assert.equal(service([adminTask, child('task-a', 'running')], 'mega-boss').adminFinalizeBlock({ id: 'mega-boss', session: { header: { origin: undefined } } }), undefined)
  assert.equal(service([adminTask, child('task-a', 'running')], null).adminFinalizeBlock(adminAgent), undefined)
})

test('a settled Admin task no longer gates the tool', () => {
  const records = [{ ...adminTask, status: 'succeeded' }, child('task-a', 'failed', 3)]
  assert.equal(service(records).adminFinalizeBlock(adminAgent), undefined)
})

test('only a successful structured output marks a native run as sealed', () => {
  const instance = Object.create(MegaService.prototype)
  instance.pendingStructuredCalls = new Map()
  instance.sealedAgents = new Set()
  const session = { id: 'mega-admin' }
  instance.trackStructuredOutput(session, { type: 'tool/call', data: { name: 'structured_output', callId: 'call-1' } })
  instance.trackStructuredOutput(session, { type: 'tool/result', data: { message: { toolCallId: 'call-1', isError: true } } })
  assert.equal(instance.sealedAgents.has('mega-admin'), false)
  instance.trackStructuredOutput(session, { type: 'tool/call', data: { name: 'structured_output', callId: 'call-2' } })
  instance.trackStructuredOutput(session, { type: 'tool/result', data: { message: { toolCallId: 'call-2', isError: false } } })
  assert.equal(instance.sealedAgents.has('mega-admin'), true)
  assert.equal(instance.pendingStructuredCalls.size, 0)
})
