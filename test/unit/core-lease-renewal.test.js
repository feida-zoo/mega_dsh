import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryTaskRepository, MockExecutor, Scheduler } from '../../src/core/index.js'

class FakeTimers {
  now = 0;
  #nextId = 1;
  #timers = new Map();
  clock = () => this.now;
  setTimeout = (callback, delay) => {
    const id = this.#nextId++;
    this.#timers.set(id, { at: this.now + Math.max(0, delay), callback });
    return id;
  };
  clearTimeout = (id) => this.#timers.delete(id);

  async advance(milliseconds) {
    const target = this.now + milliseconds;
    for (;;) {
      const next = [...this.#timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      this.now = next[1].at;
      this.#timers.delete(next[0]);
      next[1].callback();
      await Promise.resolve();
    }
    this.now = target;
  }
}

function spec(id, extra = {}) {
  return { id, sessionId: 'boss-session', objective: id, timeoutMs: null, ...extra };
}

function setup({ renewalGraceMs = 10 } = {}) {
  const timers = new FakeTimers();
  const mock = new MockExecutor();
  const deadlines = [];
  const executor = {
    execute: context => mock.execute(context),
    onDeadline: context => { deadlines.push(context) },
  };
  const scheduler = new Scheduler({
    repository: new MemoryTaskRepository(), executor, clock: timers.clock, timers, autoStart: true, renewalGraceMs,
  });
  // Reading through the serial queue waits for any deadline work in flight.
  const settle = () => scheduler.listTasks();
  return { scheduler, mock, timers, deadlines, settle };
}

test('a reached deadline opens a renewal window instead of stopping the execution', async () => {
  const { scheduler, mock, timers, deadlines, settle } = setup({ renewalGraceMs: 10 })
  await scheduler.createTask(spec('root', { timeoutMs: 5 }))
  await mock.waitForStart('root')
  await timers.advance(5)
  await settle()

  const task = await scheduler.getTask('root')
  assert.equal(task.status, 'running')
  assert.equal(task.events.at(-1).type, 'execution_deadline_reached')
  assert.equal(deadlines.length, 1)
  assert.equal(deadlines[0].executionId, task.executionId)
  assert.equal(deadlines[0].task.id, 'root')
  assert.equal(mock.get('root', 1).state, 'running', 'the native execution is untouched')
})

test('a renewal inside the window grants a full new lease and keeps the result', async () => {
  const { scheduler, mock, timers, deadlines, settle } = setup({ renewalGraceMs: 10 })
  await scheduler.createTask(spec('root', { timeoutMs: 5 }))
  await mock.waitForStart('root')
  await timers.advance(5)
  await settle()
  const running = await scheduler.getTask('root')

  const renewed = await scheduler.extendExecution('root', running.executionId)
  assert.equal(renewed.renewed, true)
  assert.equal(renewed.timeoutMs, 5)
  assert.equal((await scheduler.getTask('root')).events.at(-1).type, 'execution_renewed')

  // The old deadline plus its whole grace window pass without any timeout.
  await timers.advance(10)
  await settle()
  assert.equal((await scheduler.getTask('root')).status, 'running')
  // The new lease reaches its own deadline and opens a new window.
  await timers.advance(5)
  await settle()
  assert.equal(deadlines.length, 2)

  mock.complete('root', { summary: 'finished after renewal' })
  await scheduler.whenIdle()
  const done = await scheduler.getTask('root')
  assert.equal(done.status, 'succeeded')
  assert.equal(done.result.summary, 'finished after renewal')
  assert.deepEqual(done.executions.map(execution => execution.outcome), ['succeeded'])
})

test('an unrenewed window ends in execution_timeout after the grace period', async () => {
  const { scheduler, mock, timers, settle } = setup({ renewalGraceMs: 10 })
  await scheduler.createTask(spec('root', { timeoutMs: 5, retry: { maxAttempts: 1 } }))
  await mock.waitForStart('root')
  await timers.advance(5)
  await settle()
  assert.equal((await scheduler.getTask('root')).status, 'running')

  await timers.advance(10)
  await settle()
  const failed = await scheduler.getTask('root')
  assert.equal(failed.status, 'failed')
  assert.equal(failed.error.code, 'execution_timeout')
  assert.equal(failed.error.details.graceMs, 10)
  assert.deepEqual(failed.executions.map(execution => execution.outcome), ['timeout'])
  assert.equal(mock.get('root', 1).state, 'cancelled')
})

test('a report before the deadline is ordinary progress and extends nothing', async () => {
  const { scheduler, mock, timers, settle } = setup({ renewalGraceMs: 10 })
  await scheduler.createTask(spec('root', { timeoutMs: 5, retry: { maxAttempts: 1 } }))
  await mock.waitForStart('root')
  const running = await scheduler.getTask('root')

  const early = await scheduler.extendExecution('root', running.executionId)
  assert.deepEqual(early, { renewed: false, reason: 'before_deadline' })
  await timers.advance(5)
  await settle()
  await timers.advance(10)
  await settle()
  assert.equal((await scheduler.getTask('root')).error.code, 'execution_timeout')
})

test('renewal is refused for an execution that is no longer live or has no deadline', async () => {
  const { scheduler, mock } = setup()
  await scheduler.createTask(spec('root', { timeoutMs: 5 }))
  await scheduler.createTask(spec('open'))
  await mock.waitForStart('root')
  await mock.waitForStart('open')
  const running = await scheduler.getTask('root')
  assert.deepEqual(await scheduler.extendExecution('open', (await scheduler.getTask('open')).executionId), { renewed: false, reason: 'no_deadline' })

  mock.complete('root', { summary: 'done' })
  mock.complete('open', { summary: 'done' })
  await scheduler.whenIdle()
  assert.deepEqual(await scheduler.extendExecution('root', running.executionId), { renewed: false, reason: 'not_running' })
  assert.deepEqual(await scheduler.extendExecution('absent', 'no-execution'), { renewed: false, reason: 'not_running' })
})

test('settling or cancelling inside the renewal window arms no later timeout', async () => {
  for (const action of ['complete', 'cancel']) {
    const { scheduler, mock, timers, settle } = setup({ renewalGraceMs: 10 })
    await scheduler.createTask(spec('root', { timeoutMs: 5, retry: { maxAttempts: 1 } }))
    await mock.waitForStart('root')
    await timers.advance(5)
    await settle()
    if (action === 'complete') {
      mock.complete('root', { summary: 'done inside the window' })
      await scheduler.whenIdle()
    } else {
      await scheduler.cancel('root')
    }
    const expected = action === 'complete' ? 'succeeded' : 'cancelled'
    await timers.advance(1000)
    await settle()
    const task = await scheduler.getTask('root')
    assert.equal(task.status, expected, action)
    assert.deepEqual(task.executions.map(execution => execution.outcome), [expected])
  }
})

test('the renewal grace window must be a positive integer', async () => {
  assert.throws(() => new Scheduler({ executor: new MockExecutor(), renewalGraceMs: 0 }), error => error.code === 'invalid_field')
  assert.throws(() => new Scheduler({ executor: new MockExecutor(), limits: { renewalGraceMs: 1.5 } }), error => error.code === 'invalid_field')
})
