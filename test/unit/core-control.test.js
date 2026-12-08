import test from 'node:test';
import assert from 'node:assert/strict';
import { Scheduler, MockExecutor, MemoryTaskRepository } from '../../src/core/index.js';

function ids() {
  let sequence = 0;
  return (kind) => `${kind}-${++sequence}`;
}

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

function setup(options = {}) {
  const repository = options.repository ?? new MemoryTaskRepository();
  const executor = options.executor ?? new MockExecutor();
  const scheduler = new Scheduler({
    repository,
    executor,
    idGenerator: ids(),
    clock: options.clock,
    timers: options.timers,
    limits: options.limits,
    renewalGraceMs: options.renewalGraceMs,
  });
  return { repository, executor, scheduler };
}

function spec(id, extra = {}) {
  return {
    id,
    sessionId: 'boss-session',
    objective: `Objective ${id}`,
    timeoutMs: null,
    ...extra,
  };
}

function nextEvent(scheduler, type, predicate = () => true) {
  let unsubscribe;
  const promise = new Promise((resolve) => {
    unsubscribe = scheduler.onEvent((event) => {
      if (event.type === type && predicate(event)) {
        unsubscribe();
        resolve(event);
      }
    });
  });
  return promise;
}

test('retry backoff is finite, observable, and driven by injected timers', async () => {
  const timers = new FakeTimers();
  const { scheduler, executor } = setup({ clock: timers.clock, timers });
  await scheduler.createTask(spec('root', {
    retry: { maxAttempts: 3, backoffMs: 5, backoffMultiplier: 2, maxBackoffMs: 20 },
  }));
  await scheduler.start();

  const failed1 = nextEvent(scheduler, 'execution_failed', (event) => event.data.attempt === undefined);
  executor.fail('root', new Error('first'));
  await failed1;
  await scheduler.pump();
  let task = await scheduler.getTask('root');
  assert.equal(task.status, 'pending');
  assert.equal(task.attempt, 1);
  assert.equal(task.availableAt, 5);

  const started2 = executor.waitForStart('root', 2);
  await timers.advance(4);
  assert.equal(executor.starts.length, 1);
  await timers.advance(1);
  await started2;
  assert.equal(executor.starts.length, 2);

  const failed2 = nextEvent(scheduler, 'execution_failed', (event) => event.data.executionId === executor.get('root', 2).executionId);
  executor.fail('root', new Error('second'), 2);
  await failed2;
  await scheduler.pump();
  task = await scheduler.getTask('root');
  assert.equal(task.availableAt, 15);

  const started3 = executor.waitForStart('root', 3);
  await timers.advance(9);
  assert.equal(executor.starts.length, 2);
  await timers.advance(1);
  await started3;
  const finalFailure = nextEvent(scheduler, 'execution_failed', (event) => event.data.to === 'failed');
  executor.fail('root', new Error('third'), 3);
  await finalFailure;
  await scheduler.whenIdle();

  task = await scheduler.getTask('root');
  assert.equal(task.status, 'failed');
  assert.equal(task.attempt, 3);
  assert.equal(task.executions.length, 3);
  assert.equal(executor.starts.length, 3);
});

test('an unrenewed deadline stops the execution after its grace window and retries without real sleeps', async () => {
  const timers = new FakeTimers();
  const { scheduler, executor } = setup({ clock: timers.clock, timers, renewalGraceMs: 7 });
  await scheduler.createTask(spec('root', {
    timeoutMs: 5,
    retry: { maxAttempts: 2, backoffMs: 10 },
  }));
  await scheduler.start();

  // The deadline alone never stops the execution: it only opens the window.
  const reached1 = nextEvent(scheduler, 'execution_deadline_reached');
  await timers.advance(5);
  await reached1;
  assert.equal((await scheduler.getTask('root')).status, 'running');

  const timedOut1 = nextEvent(scheduler, 'execution_failed', (event) => event.data.error.code === 'execution_timeout');
  await timers.advance(7);
  await timedOut1;
  await scheduler.pump();
  assert.equal(executor.get('root', 1).state, 'cancelled');
  assert.equal((await scheduler.getTask('root')).status, 'pending');

  const started2 = executor.waitForStart('root', 2);
  await timers.advance(10);
  await started2;
  // Each attempt opens its own window; the second one is never renewed either.
  const reached2 = nextEvent(scheduler, 'execution_deadline_reached');
  await timers.advance(5);
  await reached2;
  const timedOut2 = nextEvent(scheduler, 'execution_failed', (event) => event.data.to === 'failed');
  await timers.advance(7);
  await timedOut2;
  await scheduler.whenIdle();

  const task = await scheduler.getTask('root');
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'execution_timeout');
  assert.equal(task.attempt, 2);
  assert.deepEqual(task.executions.map((execution) => execution.outcome), ['timeout', 'timeout']);
});

test('non-running reassignment and running replacement invalidate stale execution IDs', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', { assigneeId: 'agent-a' }));
  await scheduler.reassign('root', 'agent-b', { expectedRevision: 1 });
  await scheduler.start();
  const first = executor.get('root', 1);
  assert.equal(first.context.task.assigneeId, 'agent-b');

  await scheduler.replace('root', 'agent-c', { executionId: first.executionId });
  const replacement = executor.get('root', 2);
  assert.notEqual(replacement.executionId, first.executionId);
  assert.equal(executor.get('root', 1).state, 'cancelled');
  assert.equal(replacement.context.task.assigneeId, 'agent-c');
  const running = await scheduler.getTask('root');
  assert.equal(running.executionId, replacement.executionId);
  assert.equal(running.executions[0].outcome, 'replaced');

  await assert.rejects(
    scheduler.submitResult('root', { summary: 'stale' }, { executionId: first.executionId }),
    (error) => error.code === 'stale_execution',
  );
  executor.complete('root', { summary: 'replacement succeeded', data: null }, 2);
  await scheduler.whenIdle();
  assert.equal((await scheduler.getTask('root')).status, 'succeeded');
});

test('pause aborts active work without fake running state and resume starts a fresh execution', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root'));
  await scheduler.start();
  const first = executor.get('root', 1);

  await scheduler.pause('root', { recursive: false });
  const paused = await scheduler.getTask('root');
  assert.equal(paused.status, 'pending');
  assert.equal(paused.paused, true);
  assert.equal(paused.executionId, null);
  assert.equal(paused.executions[0].outcome, 'paused');
  assert.equal(executor.get('root', 1).state, 'cancelled');
  assert.equal((await scheduler.stats()).active, 0);

  await assert.rejects(
    scheduler.submitResult('root', { summary: 'late' }, { executionId: first.executionId }),
    (error) => error.code === 'stale_execution',
  );
  await scheduler.resume('root', { recursive: false });
  const second = executor.get('root', 2);
  assert.notEqual(second.executionId, first.executionId);
  assert.equal((await scheduler.getTask('root')).paused, false);
  executor.complete('root', { summary: 'resumed', data: null }, 2);
  await scheduler.whenIdle();
  assert.equal((await scheduler.getTask('root')).status, 'succeeded');
});

test('recursive cancellation aborts the whole subtree and blocks external dependents', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', { role: 'admin', depth: 0 }));
  await scheduler.addSubtasks('root', [spec('child', { role: 'admin' })]);
  await scheduler.addSubtasks('child', [spec('grandchild')]);
  await scheduler.createTask(spec('dependent', { dependsOn: ['child'] }));
  await scheduler.start();
  assert.equal(executor.pending.length, 3);

  await scheduler.cancel('root', { reason: 'test cancellation' });
  await scheduler.whenIdle();
  for (const id of ['root', 'child', 'grandchild']) {
    const task = await scheduler.getTask(id);
    assert.equal(task.status, 'cancelled');
    assert.equal(task.executionId, null);
    assert.equal(task.error.code, 'task_cancelled');
  }
  assert.equal((await scheduler.getTask('dependent')).status, 'blocked');
  assert.equal(executor.pending.length, 0);
  assert.equal((await scheduler.stats()).active, 0);
});

test('depth, direct-child, per-tree live-Agent, and retry limits are enforced at expansion', async () => {
  {
    const { scheduler } = setup({ limits: { maxDepth: 0 } });
    await scheduler.createTask(spec('root', { role: 'boss' }));
    await assert.rejects(scheduler.addSubtasks('root', [spec('child')]), (error) => error.code === 'depth_limit');
  }
  {
    const { scheduler } = setup({ limits: { maxChildren: 1, maxTreeAgents: 10 } });
    await scheduler.createTask(spec('root', { role: 'boss' }));
    await scheduler.addSubtasks('root', [spec('child')]);
    await assert.rejects(scheduler.addSubtasks('root', [spec('extra')]), (error) => error.code === 'children_limit');
  }
  {
    const { scheduler } = setup({ limits: { maxTreeAgents: 1 } });
    await scheduler.createTask(spec('root', { role: 'boss', container: true, depth: 0 }));
    await scheduler.addSubtasks('root', [spec('child')]);
    await assert.rejects(scheduler.addSubtasks('root', [spec('extra')]), (error) => error.code === 'agent_limit');
  }
  {
    const { scheduler } = setup({ limits: { maxAttempts: 2 } });
    await assert.rejects(
      scheduler.createTask(spec('root', { retry: { maxAttempts: 3 } })),
      (error) => error.code === 'retry_limit',
    );
  }
});

test('global reservations prevent parallel budget overrun', async () => {
  const { scheduler, executor } = setup({
    limits: { budget: { limit: 5, unit: 'tokens' } },
  });
  await scheduler.createTask(spec('first', { priority: 2, budget: { reserve: 3 } }));
  await scheduler.createTask(spec('second', { priority: 1, budget: { reserve: 3 } }));
  await scheduler.start();

  assert.equal((await scheduler.getTask('first')).status, 'running');
  const second = await scheduler.getTask('second');
  assert.equal(second.status, 'failed');
  assert.equal(second.error.code, 'budget_exhausted');
  assert.equal(executor.starts.filter((start) => start.taskId === 'second').length, 0);
  assert.equal((await scheduler.stats()).budget.reserved, 3);

  executor.complete('first', { summary: 'done', usage: { amount: 2 } });
  await scheduler.whenIdle();
  assert.equal((await scheduler.stats()).budget.used, 2);
  assert.equal((await scheduler.stats()).budget.reserved, 0);
});

test('retry cannot bypass a finite per-task budget', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', {
    budget: { limit: 3, reserve: 2 },
    retry: { maxAttempts: 2, backoffMs: 0 },
  }));
  await scheduler.start();
  executor.fail('root', Object.assign(new Error('retry me'), { usage: { amount: 2 } }));
  await scheduler.whenIdle();

  const task = await scheduler.getTask('root');
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'budget_exhausted');
  assert.equal(task.attempt, 1);
  assert.equal(task.budget.used, 2);
  assert.equal(executor.starts.length, 1);
});

test('reported usage above budget keeps the completed result and records the overrun', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', { budget: { limit: 1, reserve: 1 } }));
  await scheduler.start();
  executor.complete('root', { summary: 'too expensive', usage: { amount: 2 } });
  await scheduler.whenIdle();
  const task = await scheduler.getTask('root');
  assert.equal(task.status, 'succeeded');
  assert.equal(task.result.summary, 'too expensive');
  assert.equal(task.budget.used, 2);
  assert.equal(task.budget.overrun.scope, 'task');
  assert.equal(task.budget.overrun.limit, 1);
});
