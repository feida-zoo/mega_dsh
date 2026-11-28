import test from 'node:test';
import assert from 'node:assert/strict';
import { Scheduler, MockExecutor, MemoryTaskRepository } from '../../src/core/index.js';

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
    idGenerator: options.idGenerator ?? ids(),
    limits: options.limits,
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

test('adoptRootBoss is a non-executing Boss0/Admin1/Worker2 container and finalizes aggregates', async () => {
  const { scheduler, executor } = setup();
  const boss = await scheduler.adoptRootBoss(spec('boss'));
  assert.equal(boss.role, 'boss');
  assert.equal(boss.container, true);
  assert.equal(boss.depth, 0);
  await scheduler.start();
  assert.equal(executor.starts.length, 0);
  assert.equal((await scheduler.getTask('boss')).status, 'pending');

  const [admin] = await scheduler.addSubtasks('boss', [spec('admin')]);
  const [worker] = await scheduler.addSubtasks('admin', [spec('worker')]);
  assert.equal(admin.role, 'admin');
  assert.equal(admin.depth, 1);
  assert.equal(worker.role, 'worker');
  assert.equal(worker.depth, 2);
  await assert.rejects(
    scheduler.addSubtasks('worker', [spec('too-deep')]),
    (error) => error.code === 'depth_limit',
  );

  await scheduler.start();
  assert.deepEqual(executor.starts.map((start) => start.taskId).sort(), ['admin', 'worker']);
  assert.equal(executor.starts.some((start) => start.taskId === 'boss'), false);
  assert.equal((await scheduler.getTask('boss')).status, 'blocked');

  executor.complete('admin', { summary: 'admin own result', data: null });
  await scheduler.pump();
  assert.equal((await scheduler.getTask('admin')).status, 'blocked');
  executor.complete('worker', { summary: 'worker result', data: { value: 1 } });
  await scheduler.whenIdle();

  // The completed child releases the parent's block through strict automatic
  // reconciliation; the adopted Boss still requires aggregate finalization.
  assert.equal((await scheduler.getTask('admin')).status, 'succeeded');
  const waitingBoss = await scheduler.getTask('boss');
  assert.equal(waitingBoss.status, 'blocked');
  assert.equal(waitingBoss.blockedReasons[0].reason, 'awaiting_finalize');
  const finalized = await scheduler.finalize('boss');
  assert.equal(finalized.status, 'succeeded');
  assert.equal(finalized.result.ok, true);
  assert.deepEqual(finalized.result.data, { childIds: ['admin'] });
  assert.equal(executor.starts.filter((start) => start.taskId === 'boss').length, 0);
});

test('deeper hierarchies are opt-in rather than enabled by default', async () => {
  const { scheduler } = setup({ limits: { maxDepth: 3 } });
  await scheduler.adoptRootBoss(spec('boss'));
  await scheduler.addSubtasks('boss', [spec('admin')]);
  await scheduler.addSubtasks('admin', [spec('worker')]);
  const [deep] = await scheduler.addSubtasks('worker', [spec('deep')]);
  assert.equal(deep.depth, 3);
});

test('subtask batches are atomic, idempotent, and may depend on siblings in the same batch', async () => {
  const { scheduler, repository } = setup();
  await scheduler.adoptRootBoss(spec('boss'));
  const command = {
    type: 'add_subtasks',
    commandId: 'expand-batch',
    parentId: 'boss',
    tasks: [spec('admin-a', { dependsOn: ['admin-b'] }), spec('admin-b')],
  };
  const created = await scheduler.dispatch(command);
  assert.equal(created.length, 2);
  assert.deepEqual(created[0].dependsOn, ['admin-b']);
  const replay = await scheduler.dispatch({ ...command, tasks: [spec('different')] });
  assert.deepEqual(replay, created);
  assert.deepEqual((await scheduler.getTask('boss')).childIds, ['admin-a', 'admin-b']);
  assert.equal((await scheduler.listTasks()).length, 3);
  assert.ok(await repository.getCommand('expand-batch'));

  const before = repository.snapshot();
  await assert.rejects(
    scheduler.addSubtasks('boss', [spec('must-not-persist')], {
      commandId: 'stale-expansion',
      expectedRevision: 1,
    }),
    (error) => error.code === 'revision_conflict',
  );
  assert.deepEqual(repository.snapshot(), before);
});

test('progress persists evidence and previews without completing work, including across recovery', async () => {
  const { scheduler, repository, executor } = setup();
  await scheduler.createTask(spec('worker'));
  await scheduler.start();
  const running = await scheduler.getTask('worker');
  const command = {
    type: 'progress',
    commandId: 'progress-1',
    taskId: 'worker',
    executionId: running.executionId,
    report: {
      id: 'report-1',
      summary: 'half complete',
      data: { percent: 50 },
      evidence: [{ kind: 'log', text: 'validated input' }],
      artifactPreviews: [{ id: 'draft', name: 'Draft', data: { bytes: 10 } }],
    },
  };
  const reported = await scheduler.dispatch(command);
  assert.equal(reported.status, 'running');
  assert.equal(reported.result, null);
  assert.equal(reported.artifacts.length, 0);
  assert.equal(reported.progressReports.length, 1);
  assert.deepEqual(reported.progressReports[0].evidence, [{ kind: 'log', text: 'validated input' }]);
  assert.equal(reported.progressReports[0].artifactPreviews[0].id, 'draft');
  assert.equal(reported.events.at(-1).type, 'progress_reported');

  const replay = await scheduler.dispatch(command);
  assert.deepEqual(replay, reported);
  assert.equal((await scheduler.getTask('worker')).progressReports.length, 1);
  assert.equal(executor.pending.length, 1);

  const restored = new Scheduler({
    repository,
    executor: new MockExecutor(),
    idGenerator: ids(),
  });
  await restored.recover({ retryInterrupted: false, reason: 'restart after report' });
  const recovered = await restored.getTask('worker');
  assert.equal(recovered.status, 'failed');
  assert.equal(recovered.error.code, 'execution_interrupted');
  assert.equal(recovered.progressReports.length, 1);
  assert.equal(recovered.progressReports[0].summary, 'half complete');
  assert.equal(recovered.result, null);
  await assert.rejects(
    restored.recordProgress('worker', { summary: 'late' }, { executionId: running.executionId }),
    (error) => error.code === 'stale_execution',
  );
});
