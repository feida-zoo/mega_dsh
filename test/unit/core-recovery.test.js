import test from 'node:test';
import assert from 'node:assert/strict';
import { Scheduler, MockExecutor, MemoryTaskRepository } from '../../src/core/index.js';

function ids() {
  let sequence = 0;
  return (kind) => `${kind}-${++sequence}`;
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

test('recovery marks persisted running work interrupted instead of pretending it is alive', async () => {
  const repository = new MemoryTaskRepository();
  const originalExecutor = new MockExecutor();
  const original = new Scheduler({ repository, executor: originalExecutor, idGenerator: ids() });
  await original.createTask(spec('root', { retry: { maxAttempts: 1 }, budget: { reserve: 4000, limit: null } }));
  await original.start();
  const executionId = (await repository.getTask('root')).executionId;
  assert.equal((await repository.getTask('root')).status, 'running');

  const restoredExecutor = new MockExecutor();
  const restored = new Scheduler({ repository, executor: restoredExecutor, idGenerator: ids() });
  const interrupted = await restored.recover({ retryInterrupted: false, reason: 'process restarted' });
  assert.deepEqual(interrupted, ['root']);
  const task = await restored.getTask('root');
  assert.equal(task.status, 'failed');
  assert.equal(task.executionId, null);
  assert.equal(task.error.code, 'execution_interrupted');
  assert.equal(task.error.executionId, executionId);
  assert.equal(task.executions[0].outcome, 'interrupted');
  assert.equal(task.executions[0].usage.amount, 0);
  assert.equal(task.budget.used, 0);
  assert.equal((await restored.stats()).active, 0);
  assert.equal(restoredExecutor.starts.length, 0);
});

test('recovery may explicitly retry interrupted work with a new execution ID', async () => {
  const repository = new MemoryTaskRepository();
  const originalExecutor = new MockExecutor();
  const idGenerator = ids();
  const original = new Scheduler({ repository, executor: originalExecutor, idGenerator });
  await original.createTask(spec('root', {
    retry: { maxAttempts: 2, backoffMs: 0 },
  }));
  await original.start();
  const oldExecutionId = originalExecutor.get('root').executionId;

  const restoredExecutor = new MockExecutor();
  const restored = new Scheduler({ repository, executor: restoredExecutor, idGenerator });
  await restored.recover({ retryInterrupted: true, start: false });
  const recovered = await restored.getTask('root');
  assert.equal(recovered.status, 'ready');
  assert.equal(recovered.error.code, 'execution_interrupted');
  assert.equal(recovered.executionId, null);
  assert.equal(restoredExecutor.starts.length, 0);

  await restored.start();
  const retry = restoredExecutor.get('root', 2);
  assert.notEqual(retry.executionId, oldExecutionId);
  assert.equal((await restored.getTask('root')).status, 'running');
  restoredExecutor.complete('root', { summary: 'completed after recovery', data: null }, 2);
  await restored.whenIdle();
  const done = await restored.getTask('root');
  assert.equal(done.status, 'succeeded');
  assert.deepEqual(done.executions.map((execution) => execution.outcome), ['interrupted', 'succeeded']);
});

test('a serialized repository snapshot preserves command idempotency across scheduler instances', async () => {
  const repository = new MemoryTaskRepository();
  const executor = new MockExecutor();
  const scheduler = new Scheduler({ repository, executor, idGenerator: ids() });
  const command = { type: 'create_task', commandId: 'durable-create', task: spec('root') };
  const response = await scheduler.dispatch(command);

  const snapshotRepository = new MemoryTaskRepository(repository.snapshot());
  const restored = new Scheduler({
    repository: snapshotRepository,
    executor: new MockExecutor(),
    idGenerator: ids(),
  });
  assert.deepEqual(await restored.dispatch(command), response);
  assert.equal((await restored.listTasks()).length, 1);
});
