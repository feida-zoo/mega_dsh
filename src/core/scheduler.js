import { randomUUID } from 'node:crypto';
import {
  DependencyError,
  InvalidStateError,
  LimitError,
  NotFoundError,
  RevisionConflictError,
  SchedulerError,
  StaleExecutionError,
  ValidationError,
} from './errors.js';
import { MemoryTaskRepository } from './repository.js';

export const TASK_STATUSES = Object.freeze([
  'pending',
  'ready',
  'running',
  'blocked',
  'succeeded',
  'failed',
  'cancelled',
]);

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);
const copy = (value) => value === undefined ? undefined : structuredClone(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function requireString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ValidationError('invalid_field', `${field} must be a non-empty string`, { field });
  }
  return value;
}

function nonNegative(value, field, fallback = 0) {
  const result = value ?? fallback;
  if (typeof result !== 'number' || !Number.isFinite(result) || result < 0) {
    throw new ValidationError('invalid_field', `${field} must be a finite non-negative number`, { field });
  }
  return result;
}

function integer(value, field, fallback, minimum = 0) {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < minimum) {
    throw new ValidationError('invalid_field', `${field} must be an integer >= ${minimum}`, { field });
  }
  return result;
}

function errorRecord(error, fallbackCode = 'execution_failed') {
  const source = isObject(error) ? error : {};
  const code = typeof source.code === 'string' ? source.code : fallbackCode;
  const message = typeof source.message === 'string'
    ? source.message
    : typeof error === 'string'
      ? error
      : 'Execution failed';
  const result = {
    code,
    message,
    retryable: source.retryable !== false,
  };
  if (source.details !== undefined) result.details = copy(source.details);
  if (source.stack !== undefined) result.stack = String(source.stack);
  return result;
}

function failureFromResult(result) {
  if (!isObject(result)) return null;
  if (result.ok !== false && result.status !== 'failed' && result.outcome !== 'failure') return null;
  return errorRecord(result.error ?? {
    code: 'execution_failed',
    message: result.summary ?? result.message ?? 'Executor reported failure',
    retryable: result.retryable,
    details: result.data,
  });
}

function normalizeResult(result, now) {
  if (isObject(result)) {
    return {
      ok: true,
      summary: typeof result.summary === 'string' ? result.summary : '',
      data: copy(result.data ?? result.value ?? null),
      metadata: copy(result.metadata ?? {}),
      usage: { amount: nonNegative(result.usage?.amount ?? result.cost, 'result.usage.amount', 0) },
      completedAt: now,
    };
  }
  return {
    ok: true,
    summary: '',
    data: copy(result ?? null),
    metadata: {},
    usage: { amount: 0 },
    completedAt: now,
  };
}

function normalizeArtifacts(artifacts) {
  if (artifacts === undefined) return [];
  if (!Array.isArray(artifacts)) {
    throw new ValidationError('invalid_artifacts', 'artifacts must be an array');
  }
  return artifacts.map((artifact, index) => {
    if (!isObject(artifact)) {
      throw new ValidationError('invalid_artifacts', `Artifact ${index} must be an object`);
    }
    return {
      id: artifact.id ?? `artifact-${index + 1}`,
      name: artifact.name ?? `Artifact ${index + 1}`,
      uri: artifact.uri ?? null,
      mimeType: artifact.mimeType ?? null,
      data: copy(artifact.data ?? null),
      metadata: copy(artifact.metadata ?? {}),
    };
  });
}

/**
 * UI/DSH-independent dynamic DAG scheduler.
 *
 * Public mutations are serialized, while executor promises run concurrently.
 * Every task write uses repository.saveTask(task, previousRevision). A Host can
 * therefore back this class with durable storage without importing DSH here.
 */
export class Scheduler {
  #repository;
  #executor;
  #limits;
  #clock;
  #timers;
  #idGenerator;
  #autoStart;
  #treeBudget;
  #onError;
  #queue = Promise.resolve();
  #active = new Map();
  #wakeTimer = null;
  #wakeAt = null;
  #activityWaiters = new Set();
  #listeners = new Set();

  constructor({
    repository = new MemoryTaskRepository(),
    executor,
    limits = {},
    clock = () => Date.now(),
    timers = globalThis,
    idGenerator = () => randomUUID(),
    autoStart = false,
    treeBudget,
    renewalGraceMs,
    onError,
  } = {}) {
    if (typeof executor?.execute !== 'function') {
      throw new ValidationError('invalid_executor', 'executor.execute(context) is required');
    }
    this.#repository = repository;
    this.#executor = executor;
    this.#clock = clock;
    this.#timers = timers;
    this.#idGenerator = idGenerator;
    this.#autoStart = autoStart;
    this.#treeBudget = treeBudget ?? (() => this.#limits.budget.limit);
    this.#onError = onError;
    const globalBudget = limits.budget ?? {};
    this.#limits = {
      maxDepth: integer(limits.maxDepth, 'limits.maxDepth', 2, 0),
      maxChildren: integer(limits.maxChildren ?? limits.maxSubtasks, 'limits.maxChildren', 16, 0),
      maxTreeAgents: integer(limits.maxTreeAgents, 'limits.maxTreeAgents', 64, 1),
      maxAttempts: integer(limits.maxAttempts, 'limits.maxAttempts', 8, 1),
      // A reached deadline opens a renewal window instead of stopping the
      // execution; only an unrenewed window ends in execution_timeout.
      renewalGraceMs: integer(renewalGraceMs ?? limits.renewalGraceMs, 'limits.renewalGraceMs', 1_800_000, 1),
      budget: {
        limit: globalBudget.limit ?? null,
        unit: globalBudget.unit ?? 'units',
      },
    };
    if (this.#limits.budget.limit !== null) {
      nonNegative(this.#limits.budget.limit, 'limits.budget.limit');
    }
    if (typeof this.#treeBudget !== 'function') {
      throw new ValidationError('invalid_tree_budget', 'treeBudget must resolve a non-negative safe integer or null');
    }
  }

  /**
   * Hot-update the per-tree live Agent ceiling. It gates the next expansion
   * only: running executions are never interrupted by a lowered limit.
   */
  setTreeAgentLimit(value) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new ValidationError('invalid_field', 'limits.maxTreeAgents must be an integer >= 1', { field: 'limits.maxTreeAgents' });
    }
    this.#limits.maxTreeAgents = value;
    return value;
  }

  async #treeBudgetLimit(treeId) {
    const limit = await this.#treeBudget(treeId);
    if (limit === null || limit === undefined) return null;
    if (!Number.isSafeInteger(limit) || limit < 0) {
      throw new ValidationError('invalid_tree_budget', 'Tree budget must be a non-negative safe integer or null');
    }
    return limit;
  }

  /**
   * Root identity of every task in one pass. A Boss root is its own tree; a
   * non-Boss root, a cycle or a broken parent chain falls back to the Session.
   */
  #treeRootResolver(tasks) {
    const byId = new Map(tasks.map((item) => [item.id, item]));
    const resolved = new Map();
    return (task) => {
      if (resolved.has(task.id)) return resolved.get(task.id);
      const path = [];
      const visited = new Set();
      let current = task;
      let rootId = task.sessionId;
      while (current) {
        if (visited.has(current.id)) { rootId = current.sessionId; break; }
        visited.add(current.id);
        if (resolved.has(current.id)) { rootId = resolved.get(current.id); break; }
        path.push(current.id);
        if (current.parentId === null) {
          rootId = current.role === 'boss' ? current.id : current.sessionId;
          break;
        }
        current = byId.get(current.parentId);
      }
      for (const id of path) resolved.set(id, rootId);
      return rootId;
    };
  }

  #treeRootId(tasks, task) {
    return this.#treeRootResolver(tasks)(task);
  }

  #treeTasks(tasks, task) {
    const rootOf = this.#treeRootResolver(tasks);
    const rootId = rootOf(task);
    return tasks.filter((item) => rootOf(item) === rootId);
  }

  #now() {
    const value = typeof this.#clock === 'function' ? this.#clock() : this.#clock.now();
    const timestamp = value instanceof Date ? value.getTime() : value;
    if (!Number.isFinite(timestamp)) throw new ValidationError('invalid_clock', 'clock must return milliseconds');
    return timestamp;
  }

  #enqueue(operation, notify = true) {
    const run = this.#queue.then(async () => {
      try {
        return await operation();
      } finally {
        if (notify) this.#notifyActivity();
      }
    });
    this.#queue = run.then(() => undefined, () => undefined);
    return run;
  }

  #background(operation) {
    this.#enqueue(operation).catch((error) => this.#onError?.(error));
  }

  #notifyActivity() {
    for (const resolve of this.#activityWaiters) resolve();
    this.#activityWaiters.clear();
  }

  async #command(commandId, type, operation) {
    if (commandId === undefined || commandId === null) return operation();
    requireString(commandId, 'commandId');
    const previous = await this.#repository.getCommand(commandId);
    if (previous?.status === 'pending') {
      throw new SchedulerError('command_incomplete', `Command ${commandId} requires recovery review`, { commandId });
    }
    if (previous) return copy(previous.response);
    await this.#repository.saveCommand({
      commandId, type, status: 'pending', response: null, createdAt: this.#now(),
    });
    let response;
    try {
      response = await operation();
    } catch (error) {
      if ([ValidationError, InvalidStateError, DependencyError, LimitError, NotFoundError, RevisionConflictError]
        .some(ErrorType => error instanceof ErrorType)) {
        // Deterministic pre-commit rejection has no business side effect to replay.
        await this.#repository.deleteCommand?.(commandId);
      }
      throw error;
    }
    await this.#repository.saveCommand({
      commandId,
      type,
      status: 'completed',
      response: copy(response),
      createdAt: this.#now(),
    });
    return copy(response);
  }

  async #requireTask(taskId) {
    requireString(taskId, 'taskId');
    const task = await this.#repository.getTask(taskId);
    if (!task) throw new NotFoundError('task_not_found', `Task ${taskId} does not exist`, { taskId });
    return task;
  }

  #checkRevision(task, expectedRevision) {
    if (expectedRevision === undefined) return;
    if (!Number.isSafeInteger(expectedRevision)) {
      throw new ValidationError('invalid_revision', 'expectedRevision must be an integer');
    }
    if (task.revision !== expectedRevision) {
      throw new RevisionConflictError(task.id, expectedRevision, task.revision);
    }
  }

  #event(task, type, data = {}) {
    return {
      sequence: (task.events.at(-1)?.sequence ?? 0) + 1,
      type,
      at: this.#now(),
      revision: task.revision,
      data: copy(data),
    };
  }

  #emit(task, event) {
    for (const listener of this.#listeners) {
      try {
        listener({ taskId: task.id, sessionId: task.sessionId, ...copy(event) });
      } catch (error) {
        this.#onError?.(error);
      }
    }
  }

  async #commit(task, expectedRevision, type, data = {}) {
    task.revision = expectedRevision + 1;
    task.updatedAt = this.#now();
    const event = this.#event(task, type, data);
    task.events.push(event);
    await this.#repository.saveTask(task, expectedRevision);
    this.#emit(task, event);
    return task;
  }

  #normalizeTask(spec, parent = null) {
    if (!isObject(spec)) throw new ValidationError('invalid_task', 'Task specification must be an object');
    const id = spec.id ?? this.#idGenerator('task');
    requireString(id, 'task.id');
    const sessionId = parent?.sessionId ?? spec.sessionId;
    requireString(sessionId, 'task.sessionId');
    requireString(spec.objective, 'task.objective');
    const role = spec.role ?? (parent?.depth === 0 ? 'admin' : 'worker');
    if (!['boss', 'admin', 'worker'].includes(role)) {
      throw new ValidationError('invalid_role', 'role must be boss, admin, or worker');
    }
    const retry = spec.retry ?? {};
    // The unspecific default must respect the configured ceiling: a Host that
    // allows fewer than three attempts could otherwise never create a task.
    const maxAttempts = retry.maxAttempts
      ?? (spec.maxRetries === undefined ? undefined : spec.maxRetries + 1)
      ?? spec.maxAttempts
      ?? Math.min(3, this.#limits.maxAttempts);
    integer(maxAttempts, 'task.retry.maxAttempts', 3, 1);
    if (maxAttempts > this.#limits.maxAttempts) {
      throw new LimitError('retry_limit', `maxAttempts cannot exceed ${this.#limits.maxAttempts}`);
    }
    const timeoutMs = spec.timeoutMs === null ? null : integer(spec.timeoutMs, 'task.timeoutMs', 60_000, 1);
    const budget = spec.budget ?? {};
    const limit = budget.limit ?? null;
    if (limit !== null) nonNegative(limit, 'task.budget.limit');
    const now = this.#now();
    const task = {
      id,
      sessionId,
      parentId: parent?.id ?? spec.parentId ?? null,
      childIds: [],
      dependsOn: [...new Set(spec.dependsOn ?? [])],
      depth: parent ? parent.depth + 1 : integer(spec.depth, 'task.depth', role === 'boss' ? 0 : role === 'admin' ? 1 : 2, 0),
      role,
      // An optional Host-validated task route is durable so retries do not
      // silently drift to a later role default or a different parent route.
      ...spec.model === undefined || spec.model === null ? {} : { model: copy(spec.model) },
      // Boss containers represent the user's existing root Agent. They never
      // acquire an executionId and are never sent to executor.execute().
      container: role === 'boss' || spec.container === true,
      assigneeId: spec.assigneeId ?? null,
      executionId: null,
      objective: spec.objective,
      input: copy(spec.input ?? null),
      completionCriteria: copy(spec.completionCriteria ?? []),
      status: 'pending',
      priority: spec.priority ?? 0,
      attempt: 0,
      retry: {
        maxAttempts,
        backoffMs: nonNegative(retry.backoffMs, 'task.retry.backoffMs', 100),
        backoffMultiplier: nonNegative(retry.backoffMultiplier, 'task.retry.backoffMultiplier', 2),
        maxBackoffMs: nonNegative(retry.maxBackoffMs, 'task.retry.maxBackoffMs', 30_000),
      },
      timeoutMs,
      budget: {
        limit,
        used: 0,
        reserved: 0,
        reserve: nonNegative(budget.reserve, 'task.budget.reserve', 0),
        unit: budget.unit ?? this.#limits.budget.unit,
      },
      result: null,
      artifacts: [],
      progressReports: [],
      error: null,
      blockedReasons: [],
      executions: [],
      events: [],
      paused: false,
      revision: 0,
      createdAt: now,
      updatedAt: now,
      availableAt: null,
      startedAt: null,
      finishedAt: null,
      metadata: copy(spec.metadata ?? {}),
    };
    if (typeof task.priority !== 'number' || !Number.isFinite(task.priority)) {
      throw new ValidationError('invalid_field', 'task.priority must be finite');
    }
    if (task.depth > this.#limits.maxDepth) {
      throw new LimitError('depth_limit', `Task depth ${task.depth} exceeds ${this.#limits.maxDepth}`);
    }
    for (const dependency of task.dependsOn) {
      requireString(dependency, 'task.dependsOn');
      if (dependency === id) throw new DependencyError('dependency_cycle', `Task ${id} depends on itself`);
    }
    task.events.push({
      sequence: 1,
      type: 'task_created',
      at: now,
      revision: 1,
      data: { parentId: task.parentId, role: task.role },
    });
    task.revision = 1;
    return task;
  }

  #assertAcyclic(tasks) {
    const graph = new Map(tasks.map((task) => [task.id, [...task.dependsOn]]));
    // Aggregation adds a parent -> child wait edge. A child dependency back to
    // its parent would otherwise leave both pending forever without a cycle error.
    for (const task of tasks) {
      if (task.parentId && graph.has(task.parentId)) graph.get(task.parentId).push(task.id);
    }
    const visiting = new Set();
    const visited = new Set();
    const visit = (id) => {
      if (visiting.has(id)) throw new DependencyError('dependency_cycle', `Dependency cycle includes ${id}`);
      if (visited.has(id)) return;
      visiting.add(id);
      for (const dependency of graph.get(id) ?? []) visit(dependency);
      visiting.delete(id);
      visited.add(id);
    };
    for (const id of graph.keys()) visit(id);
  }

  /**
   * The Agent ceiling is per Boss tree and counts only live Agents: a settled
   * task and the Boss container itself never occupy a slot, so finished work in
   * this or any other tree cannot block a new delegation.
   */
  #assertTreeAgentCapacity(existing, created, rootOf) {
    const live = new Map();
    for (const task of existing) {
      if (task.container || TERMINAL.has(task.status)) continue;
      const rootId = rootOf(task);
      live.set(rootId, (live.get(rootId) ?? 0) + 1);
    }
    const requested = new Map();
    for (const task of created) {
      if (task.container) continue;
      const rootId = rootOf(task);
      requested.set(rootId, (requested.get(rootId) ?? 0) + 1);
    }
    for (const [rootId, count] of requested) {
      const current = live.get(rootId) ?? 0;
      if (current + count > this.#limits.maxTreeAgents) {
        throw new LimitError(
          'agent_limit',
          `Tree ${rootId} already has ${current} live Agents; adding ${count} would exceed the per-tree limit of ${this.#limits.maxTreeAgents}`,
          { treeId: rootId, live: current, requested: count, limit: this.#limits.maxTreeAgents },
        );
      }
    }
  }

  async #createMany(specs, parent, expectedRevision, atomicCommand = null) {
    const list = Array.isArray(specs) ? specs : [specs];
    if (list.length === 0) throw new ValidationError('empty_batch', 'At least one task is required');
    const existing = await this.#repository.listTasks();
    const byId = new Map(existing.map((task) => [task.id, task]));
    if (parent) {
      this.#checkRevision(parent, expectedRevision);
      if (TERMINAL.has(parent.status)) {
        throw new InvalidStateError('parent_terminal', `Cannot expand ${parent.status} task ${parent.id}`);
      }
      if (parent.childIds.length + list.length > this.#limits.maxChildren) {
        throw new LimitError('children_limit', `Task ${parent.id} exceeds maxChildren`);
      }
    }
    const tasks = list.map((spec) => this.#normalizeTask(spec, parent));
    const ids = new Set();
    for (const task of tasks) {
      if (ids.has(task.id) || byId.has(task.id)) {
        throw new ValidationError('task_exists', `Task ${task.id} already exists`);
      }
      if (!parent && task.parentId && task.parentId !== parent?.id) {
        throw new ValidationError('invalid_parent', 'Use addSubtasks to create a child task');
      }
      ids.add(task.id);
      byId.set(task.id, task);
    }
    const allTasks = [...byId.values()];
    const rootOf = this.#treeRootResolver(allTasks);
    this.#assertTreeAgentCapacity(existing, tasks, rootOf);
    for (const task of tasks) {
      for (const dependency of task.dependsOn) {
        const target = byId.get(dependency);
        if (!target) throw new DependencyError('dependency_not_found', `Dependency ${dependency} does not exist`);
        if (target.sessionId !== task.sessionId) {
          throw new DependencyError('cross_session_dependency', 'Dependencies must share a Boss session');
        }
        if (rootOf(target) !== rootOf(task)) {
          throw new DependencyError('cross_tree_dependency', 'Dependencies must belong to the same Boss objective tree');
        }
      }
    }
    this.#assertAcyclic(allTasks);
    if (parent) {
      const previous = parent.revision;
      parent.childIds.push(...tasks.map((task) => task.id));
      parent.revision = previous + 1;
      parent.updatedAt = this.#now();
      const parentEvent = this.#event(parent, 'children_added', { childIds: tasks.map((task) => task.id) });
      parent.events.push(parentEvent);
      await this.#repository.createTaskBatch({
        parent,
        tasks,
        expectedRevision: previous,
        command: atomicCommand ? {
          commandId: atomicCommand,
          type: 'add_subtasks',
          response: copy(tasks),
          createdAt: this.#now(),
        } : null,
      });
      this.#emit(parent, parentEvent);
    } else {
      for (const task of tasks) await this.#repository.createTask(task);
    }
    for (const task of tasks) this.#emit(task, task.events[0]);
    return copy(tasks);
  }

  createTask(spec, options = {}) {
    return this.#enqueue(async () => {
      const result = await this.#command(options.commandId, 'create_task', async () => {
        const tasks = await this.#createMany(spec, null, options.expectedRevision);
        return tasks[0];
      });
      if (this.#autoStart) await this.#pump();
      return result;
    });
  }

  adoptRootBoss(spec, options = {}) {
    return this.createTask({ ...spec, role: 'boss', container: true, depth: 0 }, options);
  }

  addSubtasks(parentId, specs, options = {}) {
    return this.#enqueue(async () => {
      const commandId = options.commandId ?? null;
      if (commandId !== null) {
        requireString(commandId, 'commandId');
        const previousCommand = await this.#repository.getCommand(commandId);
        if (previousCommand?.status === 'pending') {
          throw new SchedulerError('command_incomplete', `Command ${commandId} requires recovery review`, { commandId });
        }
        if (previousCommand) return copy(previousCommand.response);
      }
      const parent = await this.#requireTask(parentId);
      const result = await this.#createMany(specs, parent, options.expectedRevision, commandId);
      if (this.#autoStart) await this.#pump();
      return result;
    });
  }

  getTask(taskId) {
    return this.#enqueue(() => this.#requireTask(taskId));
  }

  listTasks(filter = {}) {
    return this.#enqueue(() => this.#repository.listTasks(filter));
  }

  onEvent(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #budgetUsage(tasks) {
    return tasks.reduce((total, task) => ({
      used: total.used + task.budget.used,
      reserved: total.reserved + task.budget.reserved,
    }), { used: 0, reserved: 0 });
  }

  async stats() {
    return this.#enqueue(async () => {
      const tasks = await this.#repository.listTasks();
      const counts = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0]));
      for (const task of tasks) counts[task.status] += 1;
      const budget = this.#budgetUsage(tasks);
      return {
        counts,
        active: this.#active.size,
        agents: tasks.filter((task) => task.status !== 'cancelled').length,
        budget: {
          ...budget,
          limit: this.#limits.budget.limit,
          unit: this.#limits.budget.unit,
        },
      };
    });
  }

  #dependencyState(task, byId) {
    const failed = [];
    const waiting = [];
    for (const id of task.dependsOn) {
      const dependency = byId.get(id);
      if (!dependency || dependency.status === 'failed' || dependency.status === 'cancelled') failed.push(id);
      else if (dependency.status !== 'succeeded') waiting.push(id);
    }
    return { failed, waiting };
  }

  /**
   * A dependent whose dependency already failed stays `blocked` for an explicit
   * retry, but it can never run on its own. Aggregation must treat it as settled
   * or the parent would wait forever and finalize would keep answering
   * `descendants_incomplete`.
   */
  #unresolvable(task) {
    return task.status === 'blocked'
      && (task.blockedReasons ?? []).some((reason) => reason.type === 'dependencies' && reason.reason === 'dependency_failed');
  }

  #settled(task) {
    return TERMINAL.has(task.status) || this.#unresolvable(task);
  }

  #unsettledDescendants(descendants) {
    return descendants.filter((item) => !this.#settled(item));
  }

  async #refresh(tasks) {
    const byId = new Map(tasks.map((task) => [task.id, task]));
    let changed = false;
    const now = this.#now();
    for (const task of tasks) {
      if (TERMINAL.has(task.status) || task.status === 'running') continue;
      const dependencies = this.#dependencyState(task, byId);

      // A parent whose own execution has completed waits for descendants. Each
      // child settlement re-enters this path: all success releases the block;
      // any failure makes the parent strictly failed, never falsely succeeded.
      if (!task.paused && ['pending', 'blocked'].includes(task.status) && task.result && task.childIds.length > 0
        && task.blockedReasons.some((reason) => reason.type === 'children')) {
        const descendants = this.#descendants(task.id, byId).filter((item) => item.id !== task.id);
        const failed = descendants.filter((item) => item.status === 'failed' || item.status === 'cancelled' || this.#unresolvable(item));
        const unsettled = this.#unsettledDescendants(descendants);
        if (unsettled.length > 0) continue;
        const ownFailure = task.result.ok === false;
        if ((failed.length > 0 || ownFailure) && unsettled.length === 0) {
          task.status = 'failed';
          if (!ownFailure || !task.error) task.error = {
            code: 'descendant_failed',
            message: 'At least one descendant did not succeed',
            retryable: false,
            details: { taskIds: failed.map((item) => item.id) },
          };
          task.finishedAt = this.#now();
          await this.#commit(task, task.revision, 'finalize_failed', {
            failedTaskIds: failed.map((item) => item.id),
          });
          changed = true;
        } else if (failed.length === 0 && descendants.every((item) => item.status === 'succeeded')) {
          task.status = 'succeeded';
          task.blockedReasons = [];
          task.finishedAt = this.#now();
          await this.#commit(task, task.revision, 'finalized', {
            descendantIds: descendants.map((item) => item.id),
          });
          changed = true;
        }
        continue;
      }

      let status;
      let reasons = [];
      if (task.paused) {
        status = 'pending';
        reasons = task.blockedReasons;
      } else if (dependencies.failed.length > 0) {
        status = 'blocked';
        reasons = [{ type: 'dependencies', taskIds: dependencies.failed, reason: 'dependency_failed' }];
      } else if (dependencies.waiting.length > 0) {
        status = 'pending';
      } else if (task.container) {
        // Containers are aggregation-only nodes, especially the adopted root
        // Boss. Normal descendant progress is pending work, not an actionable
        // block. Only failed dependencies or terminal descendants can block/fail.
        status = 'pending';
        if (task.childIds.length > 0) {
          const descendants = this.#descendants(task.id, byId).filter((item) => item.id !== task.id);
          const waiting = descendants.filter((item) => item.status !== 'succeeded');
          reasons = [{
            type: 'children',
            taskIds: waiting.map((item) => item.id),
            reason: waiting.length > 0 ? 'children_incomplete' : 'awaiting_finalize',
          }];
        }
      } else if (task.availableAt !== null && task.availableAt > now) {
        status = 'pending';
      } else {
        status = 'ready';
      }
      if (task.status !== status || JSON.stringify(task.blockedReasons) !== JSON.stringify(reasons)) {
        const from = task.status;
        task.status = status;
        task.blockedReasons = reasons;
        await this.#commit(task, task.revision, 'status_changed', { from, to: status, reasons });
        changed = true;
      }
    }
    return changed;
  }

  #clearWake() {
    if (this.#wakeTimer !== null) this.#timers.clearTimeout(this.#wakeTimer);
    this.#wakeTimer = null;
    this.#wakeAt = null;
  }

  #scheduleWake(tasks) {
    const now = this.#now();
    const times = tasks
      .filter((task) => task.status === 'pending' && !task.paused && task.availableAt !== null && task.availableAt > now)
      .map((task) => task.availableAt);
    const next = times.length ? Math.min(...times) : null;
    if (next === this.#wakeAt && (next === null) === (this.#wakeTimer === null)) return;
    this.#clearWake();
    if (next === null) return;
    this.#wakeAt = next;
    this.#wakeTimer = this.#timers.setTimeout(() => {
      this.#clearWake();
      this.#background(() => this.#pump());
    }, Math.max(0, next - now));
  }

  #retryDelay(task) {
    const delay = task.retry.backoffMs * (task.retry.backoffMultiplier ** Math.max(0, task.attempt - 1));
    return Math.min(task.retry.maxBackoffMs, delay);
  }

  #finishExecution(task, executionId, outcome, endedAt, error = null, usage = 0) {
    const execution = task.executions.find((entry) => entry.executionId === executionId);
    if (execution) {
      execution.outcome = outcome;
      execution.endedAt = endedAt;
      execution.error = error ? copy(error) : null;
      execution.usage = { amount: usage };
    }
  }

  #releaseActive(task, active, outcome, usage = 0, error = null) {
    this.#timers.clearTimeout(active.timer);
    this.#timers.clearTimeout(active.graceTimer);
    this.#active.delete(task.id);
    task.budget.reserved = Math.max(0, task.budget.reserved - active.reserve);
    task.budget.used += usage;
    this.#finishExecution(task, active.executionId, outcome, this.#now(), error, usage);
    return usage;
  }

  /**
   * Fail a task that could not be admitted without orphaning its descendants.
   * The scheduler aggregates children before the parent settles, so a rejected
   * admission must not flip a parent to failed while a child can still publish.
   */
  async #failAdmission(task, error, allTasks) {
    const from = task.status;
    const byId = new Map(allTasks.map((item) => [item.id, item]));
    const descendants = this.#descendants(task.id, byId).filter((item) => item.id !== task.id);
    const unsettled = this.#unsettledDescendants(descendants);
    task.error = { ...error, at: this.#now() };
    task.availableAt = null;
    if (unsettled.length > 0) {
      task.status = 'pending';
      task.finishedAt = null;
      // A stored failed result lets the aggregation path settle the parent to
      // failed once every descendant is resolved, and only then.
      task.result = {
        ok: false,
        summary: error.message,
        data: null,
        completedAt: this.#now(),
      };
      task.blockedReasons = [{ type: 'children', taskIds: unsettled.map((item) => item.id), reason: 'children_incomplete' }];
    } else {
      task.status = 'failed';
      task.finishedAt = this.#now();
    }
    await this.#commit(task, task.revision, 'admission_failed', {
      from, to: task.status, error, waitingOn: unsettled.map((item) => item.id),
    });
    return { started: false, changed: true };
  }

  async #startTask(task, allTasks) {
    if (task.container) return { started: false, changed: false };
    if (task.parentId) {
      const parent = allTasks.find((item) => item.id === task.parentId);
      if (!parent) {
        return this.#failAdmission(task, {
          code: 'parent_unavailable',
          message: `Parent task ${task.parentId} does not exist; no native parent can admit this task`,
          retryable: false,
        }, allTasks);
      }
      if (TERMINAL.has(parent.status)) {
        return this.#failAdmission(task, {
          code: 'parent_unavailable',
          message: `Parent task ${parent.id} is ${parent.status}; a native parent must exist to admit work`,
          retryable: false,
        }, allTasks);
      }
    }
    if (task.attempt >= task.retry.maxAttempts) {
      return this.#failAdmission(task, {
        code: 'retry_limit', message: `Task ${task.id} has reached maxAttempts=${task.retry.maxAttempts}`, retryable: false,
      }, allTasks);
    }
    const reserve = task.budget.reserve;
    const usage = this.#budgetUsage(this.#treeTasks(allTasks, task));
    const treeLimit = await this.#treeBudgetLimit(this.#treeRootId(allTasks, task));
    const taskExceeded = task.budget.limit !== null && task.budget.used + reserve > task.budget.limit;
    const treeExceeded = treeLimit !== null && usage.used + usage.reserved + reserve > treeLimit;
    if (taskExceeded || treeExceeded) {
      return this.#failAdmission(task, {
        code: 'budget_exhausted',
        message: taskExceeded ? 'Task budget is exhausted' : 'Tree budget is exhausted',
        retryable: false,
        details: { reserve, taskBudget: task.budget, treeBudget: { ...usage, limit: treeLimit } },
      }, allTasks);
    }
    const from = task.status;
    const executionId = this.#idGenerator('execution');
    requireString(executionId, 'executionId');
    const controller = new AbortController();
    const attempt = task.attempt + 1;
    const now = this.#now();
    task.executionId = executionId;
    task.attempt = attempt;
    task.status = 'running';
    task.availableAt = null;
    task.error = null;
    task.startedAt ??= now;
    task.finishedAt = null;
    task.budget.reserved += reserve;
    task.executions.push({
      executionId,
      attempt,
      assigneeId: task.assigneeId,
      startedAt: now,
      endedAt: null,
      outcome: 'running',
      error: null,
      usage: { amount: 0 },
    });
    await this.#commit(task, task.revision, 'execution_started', { from, executionId, attempt, reserve });
    const active = {
      taskId: task.id,
      executionId,
      attempt,
      reserve,
      controller,
      timer: null,
      graceTimer: null,
      deadlineReachedAt: null,
    };
    if (task.timeoutMs !== null) active.timer = this.#armDeadline(task.id, executionId, task.timeoutMs);
    this.#active.set(task.id, active);
    let promise;
    try {
      promise = this.#executor.execute({
        task: copy(task),
        executionId,
        attempt,
        signal: controller.signal,
      });
    } catch (error) {
      promise = Promise.reject(error);
    }
    Promise.resolve(promise).then(
      (result) => this.#background(() => this.#completeFromExecutor(task.id, executionId, result)),
      (error) => this.#background(() => this.#failFromExecutor(task.id, executionId, error)),
    );
    return { started: true, changed: true };
  }

  /**
   * A reached deadline never stops an execution by itself: it opens a renewal
   * window and lets the executor ask for a progress report. Only an unrenewed
   * window ends in execution_timeout.
   */
  #armDeadline(taskId, executionId, ms) {
    return this.#timers.setTimeout(() => {
      this.#background(async () => {
        const current = this.#active.get(taskId);
        if (!current || current.executionId !== executionId) return;
        const task = await this.#requireTask(taskId);
        current.deadlineReachedAt = this.#now();
        current.graceTimer = this.#timers.setTimeout(() => {
          this.#background(async () => {
            const latest = this.#active.get(taskId);
            if (!latest || latest.executionId !== executionId) return;
            const fresh = await this.#requireTask(taskId);
            await this.#failLoaded(fresh, latest, {
              code: 'execution_timeout',
              message: `Execution reached its ${fresh.timeoutMs}ms deadline and was not renewed within ${this.#limits.renewalGraceMs}ms`,
              retryable: true,
              details: { timeoutMs: fresh.timeoutMs, graceMs: this.#limits.renewalGraceMs },
            });
          });
        }, this.#limits.renewalGraceMs);
        await this.#commit(task, task.revision, 'execution_deadline_reached', {
          executionId, timeoutMs: task.timeoutMs, graceMs: this.#limits.renewalGraceMs,
        });
        // The Host answers by steering the executing Agent. This callback already
        // runs inside the serial queue, so the hook must not await a scheduler call.
        Promise.resolve(this.#executor.onDeadline?.({
          task: copy(task), executionId, attempt: current.attempt, signal: current.controller.signal,
        })).catch((error) => this.#onError?.(error));
      });
    }, ms);
  }

  /**
   * Renew the lease of one live execution whose deadline has been reached.
   * A report before the deadline is ordinary progress and extends nothing.
   */
  extendExecution(taskId, executionId, extraMs = undefined) {
    return this.#enqueue(async () => {
      const active = this.#active.get(taskId);
      if (!active || active.executionId !== executionId) return { renewed: false, reason: 'not_running' };
      const task = await this.#requireTask(taskId);
      if (task.timeoutMs === null) return { renewed: false, reason: 'no_deadline' };
      if (active.deadlineReachedAt === null) return { renewed: false, reason: 'before_deadline' };
      const ms = integer(extraMs, 'extraMs', task.timeoutMs, 1);
      this.#timers.clearTimeout(active.graceTimer);
      this.#timers.clearTimeout(active.timer);
      active.graceTimer = null;
      active.deadlineReachedAt = null;
      active.timer = this.#armDeadline(taskId, executionId, ms);
      await this.#commit(task, task.revision, 'execution_renewed', { executionId, timeoutMs: ms });
      return { renewed: true, timeoutMs: ms, deadlineAt: this.#now() + ms };
    });
  }

  async #pump() {
    let tasks = await this.#repository.listTasks();
    for (let pass = 0; pass <= tasks.length; pass += 1) {
      const refreshed = await this.#refresh(tasks);
      const ready = tasks
        .filter((task) => task.status === 'ready' && !task.container && !this.#active.has(task.id))
        // A parent always starts before its own children, whatever their
        // priorities: a native child needs a live native parent to admit it.
        .sort((a, b) => a.depth - b.depth || b.priority - a.priority || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
      if (ready.length === 0) {
        if (refreshed && pass < tasks.length) {
          tasks = await this.#repository.listTasks();
          continue;
        }
        break;
      }
      // Every ready task starts in one pass: Mega has no concurrency cap of its
      // own. The executor waits for native capacity instead of failing a task.
      let progressed = false;
      for (const task of ready) {
        const result = await this.#startTask(task, tasks);
        progressed ||= result.changed;
      }
      if (!progressed) break;
      tasks = await this.#repository.listTasks();
    }
    this.#scheduleWake(tasks);
    this.#notifyActivity();
  }

  start() {
    return this.#enqueue(() => this.#pump());
  }

  pump() {
    return this.start();
  }

  #activeFor(task, executionId, strict) {
    const active = this.#active.get(task.id);
    if (task.status !== 'running' || task.executionId !== executionId || !active || active.executionId !== executionId) {
      if (strict) throw new StaleExecutionError(task.id, task.executionId, executionId);
      return null;
    }
    return active;
  }

  async #completeFromExecutor(taskId, executionId, result) {
    const task = await this.#requireTask(taskId);
    const active = this.#activeFor(task, executionId, false);
    if (!active) return null;
    try {
      return await this.#completeLoaded(task, active, result);
    } catch (rawError) {
      const error = errorRecord(rawError, 'result_processing_failed');
      error.retryable = false;
      const latest = await this.#requireTask(taskId);
      if (latest.executionId !== executionId || TERMINAL.has(latest.status)) return copy(latest);
      const current = this.#active.get(taskId);
      if (latest.status === 'running' && current?.executionId === executionId) {
        return this.#failLoaded(latest, current, error);
      }
      if (latest.status !== 'running') return copy(latest);
      // releaseActive may already have run before a durable commit failed.
      // Repair the persisted running state without charging the execution twice.
      latest.status = 'failed';
      latest.executionId = null;
      latest.availableAt = null;
      latest.finishedAt = this.#now();
      latest.error = error;
      const usage = nonNegative(result?.usage?.amount ?? result?.cost, 'result.usage.amount', 0);
      latest.budget.used += usage;
      latest.budget.reserved = 0;
      this.#finishExecution(latest, executionId, 'failed', this.#now(), error, usage);
      await this.#commit(latest, latest.revision, 'execution_commit_failed', { error });
      await this.#pump();
      return copy(latest);
    }
  }

  async #completeLoaded(task, active, rawResult) {
    const failed = failureFromResult(rawResult);
    if (failed) return this.#failLoaded(task, active, failed);
    const result = normalizeResult(rawResult, this.#now());
    const artifacts = normalizeArtifacts(isObject(rawResult) ? rawResult.artifacts : undefined);
    const usage = isObject(rawResult)
      && (rawResult.usage?.amount !== undefined || rawResult.cost !== undefined)
      ? result.usage.amount
      : active.reserve;
    result.usage.amount = usage;
    const allTasks = await this.#repository.listTasks();
    const projected = allTasks.map((item) => item.id === task.id ? {
      ...item,
      budget: {
        ...item.budget,
        used: item.budget.used + usage,
        reserved: Math.max(0, item.budget.reserved - active.reserve),
      },
    } : item);
    const total = this.#budgetUsage(this.#treeTasks(projected, task));
    const treeLimit = await this.#treeBudgetLimit(this.#treeRootId(projected, task));
    const taskExceeded = task.budget.limit !== null && task.budget.used + usage > task.budget.limit;
    const treeExceeded = treeLimit !== null && total.used + total.reserved > treeLimit;
    this.#releaseActive(task, active, 'succeeded', usage);
    // A budget gates admission; it must never rewrite an execution that already
    // produced a valid result into a failure. Overshoot is recorded, and the
    // exhausted tree can no longer admit new work because usage exceeds its limit.
    task.budget.overrun = taskExceeded || treeExceeded
      ? {
        scope: taskExceeded ? 'task' : 'tree',
        used: task.budget.used,
        limit: taskExceeded ? task.budget.limit : treeLimit,
        treeUsed: taskExceeded ? total.used : null,
        at: this.#now(),
      }
      : null;
    task.executionId = null;
    task.result = result;
    task.artifacts.push(...artifacts);
    task.error = null;
    task.availableAt = null;
    const byId = new Map(allTasks.map((item) => [item.id, item]));
    const descendants = this.#descendants(task.id, byId).filter((item) => item.id !== task.id);
    const failedChildren = descendants.filter((item) => item.status === 'failed' || item.status === 'cancelled' || this.#unresolvable(item));
    const waitingChildren = descendants.filter((item) => item.status !== 'succeeded');
    const from = task.status;
    const unsettledChildren = this.#unsettledDescendants(descendants);
    if (unsettledChildren.length > 0) {
      task.status = 'pending';
      task.blockedReasons = [{ type: 'children', taskIds: waitingChildren.map((item) => item.id), reason: 'children_incomplete' }];
    } else if (failedChildren.length > 0) {
      task.status = 'failed';
      task.finishedAt = this.#now();
      task.error = {
        code: 'descendant_failed',
        message: 'A descendant failed; parent execution cannot be finalized as successful',
        retryable: false,
        details: { taskIds: failedChildren.map((item) => item.id) },
      };
    } else {
      task.status = 'succeeded';
      task.blockedReasons = [];
      task.finishedAt = this.#now();
    }
    await this.#commit(task, task.revision, 'execution_completed', {
      from,
      to: task.status,
      executionId: active.executionId,
      usage,
      budgetOverrun: task.budget.overrun,
      artifactIds: artifacts.map((artifact) => artifact.id),
    });
    await this.#pump();
    return copy(task);
  }

  async #failFromExecutor(taskId, executionId, error) {
    const task = await this.#requireTask(taskId);
    const active = this.#activeFor(task, executionId, false);
    if (!active) return null;
    return this.#failLoaded(task, active, error);
  }

  async #failLoaded(task, active, rawError) {
    try {
      return await this.#failLoadedInternal(task, active, rawError);
    } catch (rawFailure) {
      const error = errorRecord(rawFailure, 'failure_processing_failed');
      error.retryable = false;
      const latest = await this.#requireTask(task.id);
      if (latest.executionId !== active.executionId || TERMINAL.has(latest.status)) return copy(latest);
      const current = this.#active.get(task.id);
      if (latest.status === 'running' && current?.executionId === active.executionId) {
        return this.#failLoadedInternal(latest, current, error);
      }
      if (latest.status !== 'running') return copy(latest);
      latest.status = 'failed';
      latest.executionId = null;
      latest.availableAt = null;
      latest.finishedAt = this.#now();
      latest.error = error;
      const usage = nonNegative(rawError?.usage?.amount, 'error.usage.amount', 0);
      latest.budget.used += usage;
      latest.budget.reserved = 0;
      this.#finishExecution(latest, active.executionId, 'failed', this.#now(), error, usage);
      await this.#commit(latest, latest.revision, 'failure_commit_failed', { error });
      await this.#pump();
      return copy(latest);
    }
  }

  async #failLoadedInternal(task, active, rawError) {
    const error = errorRecord(rawError);
    error.at = this.#now();
    error.attempt = active.attempt;
    error.executionId = active.executionId;
    const usage = nonNegative(rawError?.usage?.amount, 'error.usage.amount', 0);
    active.controller.abort(error);
    this.#releaseActive(task, active, error.code === 'execution_timeout' ? 'timeout' : 'failed', usage, error);
    task.executionId = null;
    task.error = error;
    const allTasks = await this.#repository.listTasks();
    const byId = new Map(allTasks.map((item) => [item.id, item]));
    const descendants = this.#descendants(task.id, byId).filter((item) => item.id !== task.id);
    const unsettled = this.#unsettledDescendants(descendants);
    const retryable = error.retryable !== false && error.code !== 'budget_exhausted';
    const retry = retryable && task.attempt < task.retry.maxAttempts;
    const from = task.status;
    if (unsettled.length > 0) {
      task.status = 'pending';
      task.availableAt = null;
      task.finishedAt = null;
      task.result = { ok: false, summary: error.message, data: null, completedAt: this.#now() };
      task.blockedReasons = [{ type: 'children', taskIds: unsettled.map((item) => item.id), reason: 'children_incomplete' }];
    } else if (retry) {
      task.status = 'pending';
      task.availableAt = this.#now() + this.#retryDelay(task);
      task.finishedAt = null;
    } else {
      task.status = 'failed';
      task.availableAt = null;
      task.finishedAt = this.#now();
    }
    await this.#commit(task, task.revision, 'execution_failed', {
      from,
      to: task.status,
      executionId: active.executionId,
      error,
      usage,
      retryAt: task.availableAt,
    });
    await this.#pump();
    return copy(task);
  }

  recordProgress(taskId, report, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'progress', async () => {
      if (!isObject(report)) throw new ValidationError('invalid_progress', 'Progress report must be an object');
      const task = await this.#requireTask(taskId);
      this.#checkRevision(task, options.expectedRevision);
      const active = this.#activeFor(task, options.executionId ?? task.executionId, true);
      const id = report.id ?? this.#idGenerator('progress');
      requireString(id, 'progress.id');
      const entry = {
        id,
        executionId: active.executionId,
        attempt: active.attempt,
        summary: typeof report.summary === 'string' ? report.summary : '',
        data: copy(report.data ?? null),
        evidence: copy(report.evidence ?? []),
        artifactPreviews: normalizeArtifacts(report.artifactPreviews ?? report.artifacts),
        createdAt: this.#now(),
      };
      task.progressReports.push(entry);
      // Deliberately do not touch status, result, finishedAt, or artifacts:
      // mega_report is progress, never an Activation result callback.
      await this.#commit(task, task.revision, 'progress_reported', {
        reportId: id,
        executionId: active.executionId,
        evidenceCount: Array.isArray(entry.evidence) ? entry.evidence.length : 1,
        artifactPreviewIds: entry.artifactPreviews.map((artifact) => artifact.id),
      });
      return copy(task);
    }));
  }

  submitResult(taskId, result, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'submit_result', async () => {
      const task = await this.#requireTask(taskId);
      this.#checkRevision(task, options.expectedRevision);
      const active = this.#activeFor(task, options.executionId ?? task.executionId, true);
      return this.#completeLoaded(task, active, result);
    }));
  }

  reportFailure(taskId, error, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'report_failure', async () => {
      const task = await this.#requireTask(taskId);
      this.#checkRevision(task, options.expectedRevision);
      const active = this.#activeFor(task, options.executionId ?? task.executionId, true);
      return this.#failLoaded(task, active, error);
    }));
  }

  #descendants(rootId, byId) {
    const result = [];
    const queue = [rootId];
    const seen = new Set();
    while (queue.length > 0) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      const task = byId.get(id);
      if (!task) continue;
      result.push(task);
      queue.push(...task.childIds);
    }
    return result;
  }

  async #forTree(taskId, operation) {
    const tasks = await this.#repository.listTasks();
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const root = byId.get(taskId);
    if (!root) throw new NotFoundError('task_not_found', `Task ${taskId} does not exist`);
    for (const task of this.#descendants(taskId, byId)) await operation(task);
  }

  /**
   * Apply a lifecycle command to a task and, whenever it owns descendants, to
   * its whole subtree. A single-task cancel/pause of a parent would otherwise
   * leave children running under a native parent that no longer exists.
   */
  async #applyLifecycle(taskId, options, operation) {
    const root = await this.#requireTask(taskId);
    this.#checkRevision(root, options.expectedRevision);
    if (options.recursive === false && root.childIds.length === 0) {
      await operation(root);
      return;
    }
    await this.#forTree(taskId, operation);
  }

  reassign(taskId, assigneeId, options = {}) {
    requireString(assigneeId, 'assigneeId');
    return this.#enqueue(() => this.#command(options.commandId, 'reassign', async () => {
      const task = await this.#requireTask(taskId);
      this.#checkRevision(task, options.expectedRevision);
      if (task.status === 'running' || TERMINAL.has(task.status)) {
        throw new InvalidStateError('invalid_reassign', 'Only non-running, non-terminal tasks can be reassigned');
      }
      if (task.assigneeId === assigneeId) return copy(task);
      const previous = task.assigneeId;
      task.assigneeId = assigneeId;
      await this.#commit(task, task.revision, 'assignee_changed', { from: previous, to: assigneeId });
      return copy(task);
    }));
  }

  replace(taskId, assigneeId, options = {}) {
    requireString(assigneeId, 'assigneeId');
    return this.#enqueue(() => this.#command(options.commandId, 'replace', async () => {
      const task = await this.#requireTask(taskId);
      this.#checkRevision(task, options.expectedRevision);
      const active = this.#activeFor(task, options.executionId ?? task.executionId, true);
      const previous = task.assigneeId;
      const oldExecutionId = active.executionId;
      active.controller.abort({ code: 'execution_replaced', message: 'Execution replaced' });
      this.#releaseActive(task, active, 'replaced');
      task.assigneeId = assigneeId;
      task.executionId = null;
      task.status = task.paused ? 'pending' : 'ready';
      task.availableAt = null;
      task.error = null;
      await this.#commit(task, task.revision, 'execution_replaced', {
        previousAssigneeId: previous,
        assigneeId,
        previousExecutionId: oldExecutionId,
      });
      await this.#pump();
      return this.#requireTask(task.id);
    }));
  }

  retry(taskId, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'retry', async () => {
      const task = await this.#requireTask(taskId);
      this.#checkRevision(task, options.expectedRevision);
      if (task.container) throw new InvalidStateError('invalid_retry', 'The root Boss container cannot be retried as an execution');
      if (task.parentId) {
        // A native child needs a live native parent. Retrying under a terminal
        // parent would start an execution that can only fail parent_unavailable,
        // so reject the command instead of fabricating a doomed attempt.
        const parent = await this.#requireTask(task.parentId).catch(() => null);
        if (!parent || TERMINAL.has(parent.status)) {
          throw new InvalidStateError(
            'parent_unavailable',
            `Cannot retry ${task.id}: parent ${task.parentId} is ${parent?.status ?? 'missing'}`,
          );
        }
      }
      if (task.attempt >= task.retry.maxAttempts) {
        throw new LimitError('retry_limit', `Task ${task.id} has reached maxAttempts=${task.retry.maxAttempts}`);
      }
      const active = this.#active.get(task.id);
      if (task.status === 'running' && !active) throw new StaleExecutionError(task.id, task.executionId, null);
      if (!active && !['failed', 'pending', 'ready'].includes(task.status)) {
        throw new InvalidStateError('invalid_retry', `Cannot retry a ${task.status} task`);
      }
      if (!active && task.dependsOn.length > 0) {
        const tasks = await this.#repository.listTasks();
        const byId = new Map(tasks.map(item => [item.id, item]));
        if (this.#dependencyState(task, byId).failed.length > 0) {
          throw new DependencyError('dependency_failed', 'Retry failed dependencies before retrying this task');
        }
      }
      let previousExecutionId = task.executionId;
      if (active) {
        active.controller.abort({ code: 'execution_replaced', message: options.reason ?? 'Retry requested' });
        previousExecutionId = active.executionId;
        this.#releaseActive(task, active, 'replaced');
      }
      if (options.assigneeId !== undefined) {
        requireString(options.assigneeId, 'assigneeId');
        task.assigneeId = options.assigneeId;
      }
      task.executionId = null;
      task.status = task.paused ? 'pending' : 'ready';
      task.availableAt = null;
      task.finishedAt = null;
      task.result = null;
      task.error = null;
      await this.#commit(task, task.revision, 'retry_requested', {
        previousExecutionId,
        attempt: task.attempt,
        reason: options.reason ?? 'Retry requested',
      });
      await this.#pump();
      return this.#requireTask(task.id);
    }));
  }

  pause(taskId, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'pause', async () => {
      const apply = async (task) => {
        if (TERMINAL.has(task.status) || task.paused) return;
        const active = this.#active.get(task.id);
        const from = task.status;
        task.paused = true;
        if (active) {
          active.controller.abort({ code: 'execution_paused', message: 'Execution paused' });
          this.#releaseActive(task, active, 'paused');
          task.executionId = null;
        }
        task.status = 'pending';
        await this.#commit(task, task.revision, 'task_paused', { from });
      };
      await this.#applyLifecycle(taskId, options, apply);
      await this.#pump();
      return this.#requireTask(taskId);
    }));
  }

  resume(taskId, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'resume', async () => {
      const apply = async (task) => {
        if (TERMINAL.has(task.status) || !task.paused) return;
        task.paused = false;
        task.status = 'pending';
        await this.#commit(task, task.revision, 'task_resumed', {});
      };
      // Resume mirrors pause: a parent whose subtree was paused must bring the
      // subtree back, or it would wait forever on descendants nobody resumed.
      await this.#applyLifecycle(taskId, options, apply);
      await this.#pump();
      return this.#requireTask(taskId);
    }));
  }

  cancel(taskId, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'cancel', async () => {
      const apply = async (task) => {
        if (TERMINAL.has(task.status)) return;
        const active = this.#active.get(task.id);
        const from = task.status;
        const reason = options.reason ?? 'Cancelled by command';
        if (active) {
          active.controller.abort({ code: 'task_cancelled', message: reason });
          this.#releaseActive(task, active, 'cancelled');
        }
        task.status = 'cancelled';
        task.paused = false;
        task.executionId = null;
        task.availableAt = null;
        task.finishedAt = this.#now();
        task.error = { code: 'task_cancelled', message: reason, retryable: false };
        await this.#commit(task, task.revision, 'task_cancelled', { from, reason });
      };
      await this.#applyLifecycle(taskId, options, apply);
      await this.#pump();
      return this.#requireTask(taskId);
    }));
  }

  finalize(taskId, aggregateResult = undefined, options = {}) {
    return this.#enqueue(() => this.#command(options.commandId, 'finalize', async () => {
      const task = await this.#requireTask(taskId);
      this.#checkRevision(task, options.expectedRevision);
      if (task.childIds.length === 0 && !task.container) {
        throw new InvalidStateError('not_parent', 'Leaf completion belongs to the ordinary Host/executor path');
      }
      if (task.status === 'cancelled') throw new InvalidStateError('task_cancelled', 'Cancelled tasks cannot be finalized');
      if (task.status === 'running') throw new InvalidStateError('task_running', 'Running tasks cannot be finalized');
      if (task.status === 'succeeded' && aggregateResult === undefined) return copy(task);
      const tasks = await this.#repository.listTasks();
      const byId = new Map(tasks.map((item) => [item.id, item]));
      const descendants = this.#descendants(task.id, byId).filter((item) => item.id !== task.id);
      const unsettled = this.#unsettledDescendants(descendants);
      if (unsettled.length > 0) {
        throw new InvalidStateError('descendants_incomplete', 'All descendants must settle before finalize', {
          taskIds: unsettled.map((item) => item.id),
        });
      }
      const failed = descendants.filter((item) => item.status === 'failed' || item.status === 'cancelled'
        || item.result?.ok === false || this.#unresolvable(item));
      if (failed.length > 0 || aggregateResult && failureFromResult(aggregateResult)) {
        const ownFailure = aggregateResult ? failureFromResult(aggregateResult) : null;
        task.status = 'failed';
        task.executionId = null;
        task.availableAt = null;
        task.finishedAt = this.#now();
        task.error = ownFailure ?? {
          code: 'descendant_failed',
          message: 'At least one descendant did not succeed',
          retryable: false,
          details: { taskIds: failed.map((item) => item.id) },
        };
        if (ownFailure && aggregateResult) task.result = {
          ok: false,
          summary: aggregateResult.summary ?? '',
          data: copy(aggregateResult.data ?? null),
          completedAt: this.#now(),
        };
        await this.#commit(task, task.revision, 'finalize_failed', { failedTaskIds: failed.map((item) => item.id) });
        await this.#pump();
        return copy(task);
      }
      if (task.status === 'failed') {
        throw new InvalidStateError('task_failed', 'A failed task cannot be reopened by finalize');
      }
      const incomplete = descendants.filter((item) => item.status !== 'succeeded' && !this.#unresolvable(item));
      if (incomplete.length > 0) {
        throw new InvalidStateError('descendants_incomplete', 'All descendants must finish before finalize', {
          taskIds: incomplete.map((item) => item.id),
        });
      }
      if (task.result?.ok === false) {
        task.status = 'failed';
        task.finishedAt = this.#now();
        task.error = { code: 'execution_failed', message: 'Stored result is a failure', retryable: false };
        await this.#commit(task, task.revision, 'finalize_failed', {});
        return copy(task);
      }
      task.result = aggregateResult === undefined
        ? task.result ?? normalizeResult({ summary: 'All descendants succeeded', data: { childIds: task.childIds } }, this.#now())
        : normalizeResult(aggregateResult, this.#now());
      if (aggregateResult && isObject(aggregateResult)) task.artifacts.push(...normalizeArtifacts(aggregateResult.artifacts));
      task.status = 'succeeded';
      task.blockedReasons = [];
      task.error = null;
      task.finishedAt = this.#now();
      await this.#commit(task, task.revision, 'finalized', { descendantIds: descendants.map((item) => item.id) });
      await this.#pump();
      return copy(task);
    }));
  }

  recover({ retryInterrupted = true, start = false, reason = 'Scheduler restarted' } = {}) {
    return this.#enqueue(async () => {
      const tasks = await this.#repository.listTasks();
      const interrupted = [];
      for (const task of tasks) {
        if (task.status !== 'running') continue;
        const active = this.#active.get(task.id);
        if (active) {
          active.controller.abort({ code: 'execution_interrupted', message: reason });
          this.#timers.clearTimeout(active.timer);
          this.#active.delete(task.id);
        }
        const reserved = task.budget.reserved;
        task.budget.reserved = 0;
        const error = {
          code: 'execution_interrupted',
          message: reason,
          retryable: retryInterrupted,
          at: this.#now(),
          executionId: task.executionId,
          attempt: task.attempt,
        };
        if (task.executionId) {
          this.#finishExecution(task, task.executionId, 'interrupted', this.#now(), error, 0);
        }
        task.executionId = null;
        task.error = error;
        const retry = retryInterrupted && task.attempt < task.retry.maxAttempts;
        task.status = retry ? 'pending' : 'failed';
        task.availableAt = retry ? this.#now() + this.#retryDelay(task) : null;
        task.finishedAt = retry ? null : this.#now();
        await this.#commit(task, task.revision, 'execution_interrupted', {
          executionId: error.executionId,
          retryAt: task.availableAt,
        });
        interrupted.push(task.id);
      }
      for (const taskId of interrupted) {
        const task = tasks.find((item) => item.id === taskId);
        if (!task) continue;
        const byId = new Map(tasks.map((item) => [item.id, item]));
        const descendants = this.#descendants(task.id, byId).filter((item) => item.id !== task.id);
        const unsettled = this.#unsettledDescendants(descendants);
        if (unsettled.length === 0) continue;
        task.status = 'pending';
        task.availableAt = null;
        task.finishedAt = null;
        task.result = {
          ok: false,
          summary: task.error?.message ?? reason,
          data: null,
          completedAt: this.#now(),
        };
        task.blockedReasons = [{ type: 'children', taskIds: unsettled.map((item) => item.id), reason: 'children_incomplete' }];
        await this.#commit(task, task.revision, 'execution_interrupted_waiting', {
          taskIds: unsettled.map((item) => item.id),
        });
      }
      await this.#refresh(tasks);
      if (start) await this.#pump();
      else this.#clearWake();
      return interrupted;
    });
  }

  async whenIdle() {
    for (;;) {
      const state = await this.#enqueue(async () => {
        await this.#pump();
        const tasks = await this.#repository.listTasks();
        const runnable = tasks.some((task) => task.status === 'ready' || task.status === 'running');
        const idle = !(this.#active.size > 0 || this.#wakeTimer !== null || runnable);
        if (idle) return { idle, changed: null };
        let changed;
        const notification = new Promise((resolve) => { changed = resolve; });
        this.#activityWaiters.add(changed);
        return { idle, changed: notification };
      }, false);
      if (state.idle) return;
      await state.changed;
    }
  }

  /** Execute the idempotent command envelope used by Host RPC/tool adapters. */
  dispatch(command) {
    if (!isObject(command)) throw new ValidationError('invalid_command', 'Command must be an object');
    const { type, commandId } = command;
    requireString(type, 'command.type');
    requireString(commandId, 'command.commandId');
    const options = command;
    switch (type) {
      case 'create_task': return this.createTask(command.task, options);
      case 'add_subtasks': return this.addSubtasks(command.parentId, command.tasks, options);
      case 'progress': return this.recordProgress(command.taskId, command.report, options);
      case 'record_progress': return this.recordProgress(command.taskId, command.report, options);
      case 'submit_result': return this.submitResult(command.taskId, command.result, options);
      case 'report_failure': return this.reportFailure(command.taskId, command.error, options);
      case 'reassign': return this.reassign(command.taskId, command.assigneeId, options);
      case 'replace': return this.replace(command.taskId, command.assigneeId, options);
      case 'retry': return this.retry(command.taskId, options);
      case 'pause': return this.pause(command.taskId, options);
      case 'resume': return this.resume(command.taskId, options);
      case 'cancel': return this.cancel(command.taskId, options);
      case 'finalize': return this.finalize(command.taskId, command.result, options);
      default: throw new ValidationError('unknown_command', `Unknown command type ${type}`);
    }
  }
}
