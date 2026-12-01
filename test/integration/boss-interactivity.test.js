import test from 'node:test'
import assert from 'node:assert/strict'
import { OrganizationAdapter } from './helpers/scripted-adapter.js'
import { createMegaRuntime, waitForTask } from './helpers/runtime.js'

test('Boss stays interactive and pending while native descendants run', { timeout: 30000 }, async t => {
  const adapter = new OrganizationAdapter({ workerCount: 1, workerParallelism: 1, holdUntilRelease: true })
  const { service, boss } = await createMegaRuntime(t, adapter)
  boss.followup({
    id: 'interactive-initial', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Start a bounded dynamic task' }],
  })
  await adapter.waitForWorkers(1)
  const waiting = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'pending' && task.childIds.length > 0)
  assert.equal(waiting.paused, false)
  assert.equal(waiting.events.some(event => event.type === 'status_changed' && event.data.to === 'blocked'), false)

  boss.followup({
    id: 'interactive-followup', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Report current status without waiting for descendants' }],
  })
  await boss.whenIdle()
  const events = boss.session.snapshotEvents()
  const inputs = events.filter(event => event.type === 'user/message' && event.data.source.kind === 'user')
  assert.ok(inputs.some(event => event.data.id === 'interactive-followup'))
  const assistants = events.filter(event => event.type === 'assistant/message')
  const texts = assistants.map(event => event.data.message.content.filter(block => block.type === 'text').map(block => block.text).join(''))
  assert.ok(texts.at(-1)?.includes('Admin is running'), JSON.stringify(texts))
  assert.equal((await service.scheduler.getTask(`boss:${boss.id}`)).status, 'pending')

  adapter.releaseWork()
  const root = await waitForTask(service, `boss:${boss.id}`, task => task.status === 'succeeded', 25000)
  assert.equal(root.status, 'succeeded')
})
