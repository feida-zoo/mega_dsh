import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Scheduler,
  MockExecutor,
  MemoryTaskRepository,
  controlledExecutor,
} from '../../src/core/index.js';

function ids() {
  let sequence = 0;
  return (kind) => `${kind}-${++sequence}`;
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
    autoStart: options.autoStart,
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
        queueMicrotask(() => unsubscribe());
        resolve(event);
      }
    });
  });
  return promise;
}

test('persists the complete task model, structured result, artifacts, and execution history', async () => {
  const { scheduler, repository, executor } = setup();
  const created = await scheduler.createTask(spec('root', {
    role: 'admin',
    assigneeId: 'agent-a',
    input: { query: 'mega' },
    model: { provider: 'mock', model: 'mock-task', reasoningEffort: 'high' },
    completionCriteria: ['structured result'],
    priority: 7,
    metadata: { source: 'unit-test' },
    budget: { limit: 10, reserve: 2, unit: 'tokens' },
  }));

  for (const field of [
    'id', 'sessionId', 'parentId', 'childIds', 'dependsOn', 'depth', 'role',
    'container', 'assigneeId', 'executionId', 'objective', 'input', 'model', 'completionCriteria',
    'status', 'priority', 'attempt', 'retry', 'timeoutMs', 'budget', 'result',
    'artifacts', 'progressReports', 'error', 'blockedReasons', 'executions', 'events', 'paused',
    'revision', 'createdAt', 'updatedAt', 'availableAt', 'startedAt', 'finishedAt',
    'metadata',
  ]) assert.ok(Object.hasOwn(created, field), `missing persistent field ${field}`);

  assert.equal(created.status, 'pending');
  assert.equal(created.revision, 1);
  await scheduler.start();
  const running = await scheduler.getTask('root');
  assert.equal(running.status, 'running');
  assert.equal(running.executionId, 'execution-1');
  assert.equal(running.budget.reserved, 2);

  executor.complete('root', {
    summary: 'done',
    data: { answer: 42 },
    metadata: { schema: 'answer-v1' },
    usage: { amount: 1 },
    artifacts: [{ id: 'report', name: 'Report', uri: 'memory://report', data: { ok: true } }],
  });
  await scheduler.whenIdle();

  const done = await scheduler.getTask('root');
  assert.equal(done.status, 'succeeded');
  assert.equal(done.executionId, null);
  assert.equal(done.result.ok, true);
  assert.deepEqual(done.result.data, { answer: 42 });
  assert.equal(done.artifacts[0].uri, 'memory://report');
  assert.equal(done.budget.used, 1);
  assert.equal(done.budget.reserved, 0);
  assert.equal(done.executions[0].outcome, 'succeeded');
  assert.ok(done.events.some((event) => event.type === 'execution_completed'));

  const restored = new MemoryTaskRepository(repository.snapshot());
  assert.deepEqual(await restored.getTask('root'), done);
});

test('independent tasks execute concurrently and global concurrency is enforced by priority', async () => {
  const barrier = controlledExecutor();
  const { scheduler } = setup({ executor: barrier, limits: { maxConcurrent: 2 } });
  await scheduler.createTask(spec('low', { priority: 1 }));
  await scheduler.createTask(spec('high', { priority: 10 }));
  await scheduler.createTask(spec('middle', { priority: 5 }));

  await scheduler.start();
  assert.deepEqual(barrier.starts.map((start) => start.taskId), ['high', 'middle']);
  assert.equal((await scheduler.getTask('low')).status, 'ready');
  assert.equal((await scheduler.getTask('high')).status, 'running');
  assert.equal((await scheduler.getTask('middle')).status, 'running');

  // Both executor calls are still blocked on the same explicit barrier. No
  // sleep is involved: releasing it completes both genuinely parallel calls.
  barrier.release({ summary: 'parallel complete', data: null });
  await scheduler.whenIdle();
  assert.deepEqual(barrier.starts.map((start) => start.taskId), ['high', 'middle', 'low']);
  for (const id of ['high', 'middle', 'low']) {
    assert.equal((await scheduler.getTask(id)).status, 'succeeded');
  }
});

test('MockExecutor controls completion order and DAG dependencies gate execution', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('a'));
  await scheduler.createTask(spec('b'));
  await scheduler.createTask(spec('c', { dependsOn: ['a', 'b'] }));
  await scheduler.start();

  assert.equal(executor.pending.length, 2);
  assert.equal((await scheduler.getTask('c')).status, 'pending');
  executor.complete('a', { summary: 'A', data: 'a' });
  await scheduler.pump();
  assert.equal((await scheduler.getTask('c')).status, 'pending');
  assert.equal(executor.starts.filter((start) => start.taskId === 'c').length, 0);

  const cStarted = executor.waitForStart('c');
  executor.complete('b', { summary: 'B', data: 'b' });
  await cStarted;
  assert.equal((await scheduler.getTask('c')).status, 'running');
  executor.complete('c', { summary: 'C', data: 'c' });
  await scheduler.whenIdle();
  assert.equal((await scheduler.getTask('c')).status, 'succeeded');
});

test('a pre-expanded coordinating parent does not stall its ready child at one slot', async () => {
  const { scheduler, executor } = setup({ limits: { maxConcurrent: 1 } });
  await scheduler.createTask(spec('parent', { role: 'admin', priority: 10 }));
  await scheduler.addSubtasks('parent', [spec('child', { priority: 1 })]);
  await scheduler.start();

  // One pass must admit both: the parent owns native coordination, so it does
  // not consume the single Worker admission slot its child needs.
  assert.equal((await scheduler.getTask('parent')).status, 'running');
  assert.equal((await scheduler.getTask('child')).status, 'running');
  assert.deepEqual(executor.starts.map(start => start.taskId).sort(), ['child', 'parent']);
});

test('an unspecified attempt count respects a lower configured ceiling', async () => {
  const { scheduler } = setup({ limits: { maxAttempts: 1 } });
  const task = await scheduler.createTask(spec('limited'));
  assert.equal(task.retry.maxAttempts, 1);
});

test('failed dependencies permanently block dependents instead of executing them', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('a', { retry: { maxAttempts: 1 } }));
  await scheduler.createTask(spec('dependent', { dependsOn: ['a'] }));
  await scheduler.start();
  executor.fail('a', Object.assign(new Error('no'), { code: 'bad_input', retryable: false }));
  await scheduler.whenIdle();

  assert.equal((await scheduler.getTask('a')).status, 'failed');
  const dependent = await scheduler.getTask('dependent');
  assert.equal(dependent.status, 'blocked');
  assert.deepEqual(dependent.blockedReasons[0].taskIds, ['a']);
  assert.equal(executor.starts.filter((start) => start.taskId === 'dependent').length, 0);
});

test('a dependency-blocked descendant fails its parent instead of blocking finalize forever', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', { role: 'admin', retry: { maxAttempts: 1 } }));
  await scheduler.addSubtasks('root', [
    spec('dep', { retry: { maxAttempts: 1 } }),
    spec('blocked-dependent', { dependsOn: ['dep'] }),
  ]);
  await scheduler.start();
  await executor.waitForStart('root');
  executor.complete('root', { summary: 'coordinated' });
  await executor.waitForStart('dep');
  executor.fail('dep', Object.assign(new Error('no'), { code: 'bad_input', retryable: false }));
  await scheduler.whenIdle();

  const dependent = await scheduler.getTask('blocked-dependent');
  assert.equal(dependent.status, 'blocked');
  const root = await scheduler.getTask('root');
  assert.equal(root.status, 'failed', JSON.stringify(root.blockedReasons));
  assert.equal(root.error.code, 'descendant_failed');
  assert.deepEqual(root.error.details.taskIds.sort(), ['blocked-dependent', 'dep']);

  // Finalize answers with the real failed tree instead of descendants_incomplete.
  const finalized = await scheduler.finalize('root');
  assert.equal(finalized.status, 'failed');
});

test('dependencies cannot cross sequential Boss objective trees', async () => {
  const { scheduler, repository } = setup()
  const rootA = await scheduler.createTask(spec('boss:root-a', { role: 'boss', container: true, depth: 0 }))
  const rootB = await scheduler.createTask(spec('boss:root-b', { role: 'boss', container: true, depth: 0 }))
  await scheduler.addSubtasks(rootA.id, [spec('work-a')])
  await assert.rejects(
    () => scheduler.addSubtasks(rootB.id, [spec('work-b', { dependsOn: ['work-a'] })]),
    error => error.code === 'cross_tree_dependency',
  )
  assert.equal(repository.snapshot().tasks.some(task => task.id === 'work-b'), false)
})

test('bulk dynamic expansion supports internal DAGs and rejects missing dependencies and cycles', async () => {
  const { scheduler } = setup();
  await scheduler.createTask(spec('root', { role: 'admin' }));
  const children = await scheduler.addSubtasks('root', [
    spec('child-a', { dependsOn: ['child-b'] }),
    spec('child-b'),
  ]);
  assert.equal(children.length, 2);
  assert.deepEqual((await scheduler.getTask('root')).childIds, ['child-a', 'child-b']);
  assert.equal(children[0].depth, 2);
  assert.equal(children[0].parentId, 'root');

  await assert.rejects(
    scheduler.addSubtasks('root', [spec('missing', { dependsOn: ['does-not-exist'] })]),
    (error) => error.code === 'dependency_not_found',
  );
  await assert.rejects(
    scheduler.addSubtasks('root', [
      spec('cycle-a', { dependsOn: ['cycle-b'] }),
      spec('cycle-b', { dependsOn: ['cycle-a'] }),
    ]),
    (error) => error.code === 'dependency_cycle',
  );
});

test('idempotent command envelopes replay their original response without duplicate effects', async () => {
  const { scheduler, repository, executor } = setup();
  const command = {
    type: 'create_task',
    commandId: 'command-create-root',
    task: spec('root'),
  };
  const first = await scheduler.dispatch(command);
  const replay = await scheduler.dispatch({ ...command, task: spec('different') });
  assert.deepEqual(replay, first);
  assert.equal((await scheduler.listTasks()).length, 1);
  assert.ok(await repository.getCommand('command-create-root'));

  await scheduler.start();
  const executionId = executor.get('root').executionId;
  const completion = {
    type: 'submit_result',
    commandId: 'command-complete-root',
    taskId: 'root',
    executionId,
    result: { summary: 'once', data: { count: 1 } },
  };
  const completed = await scheduler.dispatch(completion);
  const completedReplay = await scheduler.dispatch(completion);
  assert.deepEqual(completedReplay, completed);
  assert.equal((await scheduler.getTask('root')).executions.length, 1);

  // The executor's later response belongs to an old execution and is ignored.
  executor.complete(executionId, { summary: 'late', data: null });
  await scheduler.whenIdle();
  assert.equal((await scheduler.getTask('root')).result.summary, 'once');
});

test('expectedRevision and repository CAS reject stale writes', async () => {
  const { scheduler, repository } = setup();
  await scheduler.createTask(spec('root'));
  await assert.rejects(
    scheduler.reassign('root', 'agent-b', { expectedRevision: 0 }),
    (error) => error.code === 'revision_conflict',
  );
  const changed = await scheduler.reassign('root', 'agent-b', { expectedRevision: 1 });
  assert.equal(changed.revision, 2);
  assert.equal(changed.assigneeId, 'agent-b');

  const stored = await repository.getTask('root');
  stored.priority = 99;
  stored.revision = 3;
  await repository.saveTask(stored, 2);
  await assert.rejects(repository.saveTask(stored, 2), (error) => error.code === 'revision_conflict');
});

test('strict finalize never wraps a failed or cancelled descendant as success', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', { role: 'admin' }));
  await scheduler.addSubtasks('root', [spec('ok'), spec('bad', { retry: { maxAttempts: 1 } })]);
  await scheduler.start();

  executor.complete('root', { summary: 'own work done', data: null });
  await scheduler.pump();
  assert.equal((await scheduler.getTask('root')).status, 'pending');
  executor.complete('ok', { summary: 'ok', data: null });
  executor.fail('bad', Object.assign(new Error('failed'), { retryable: false }));
  await scheduler.whenIdle();

  const finalized = await scheduler.finalize('root', { ok: true, summary: 'pretend all worked' });
  assert.equal(finalized.status, 'failed');
  assert.equal(finalized.error.code, 'descendant_failed');
  assert.deepEqual(finalized.error.details.taskIds, ['bad']);
});

test('finalize requires complete descendants and only aggregates all-success trees', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', { role: 'admin' }));
  await scheduler.addSubtasks('root', [spec('child')]);
  await scheduler.start();
  executor.complete('root', { summary: 'parent execution', data: null });
  await scheduler.pump();

  await assert.rejects(scheduler.finalize('root'), (error) => error.code === 'descendants_incomplete');
  assert.equal((await scheduler.getTask('root')).status, 'pending');
  executor.complete('child', { summary: 'child complete', data: 1 });
  await scheduler.whenIdle();

  const finalized = await scheduler.finalize('root', {
    summary: 'validated aggregate',
    data: { childCount: 1 },
    artifacts: [{ id: 'aggregate', data: { valid: true } }],
  });
  assert.equal(finalized.status, 'succeeded');
  assert.equal(finalized.result.ok, true);
  assert.equal(finalized.result.summary, 'validated aggregate');
  assert.equal(finalized.artifacts[0].id, 'aggregate');

  await assert.rejects(scheduler.finalize('child'), (error) => error.code === 'not_parent');
});

test('an explicit executor failure result follows failure retry semantics, never success', async () => {
  const { scheduler, executor } = setup();
  await scheduler.createTask(spec('root', { retry: { maxAttempts: 1 } }));
  await scheduler.start();
  executor.complete('root', { ok: false, error: { code: 'tool_failed', message: 'tool failed', retryable: false } });
  await scheduler.whenIdle();
  const task = await scheduler.getTask('root');
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'tool_failed');
  assert.equal(task.result, null);
});
