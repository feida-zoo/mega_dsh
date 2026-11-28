import { randomUUID } from 'node:crypto';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function executionCancelled(reason) {
  const error = new Error(reason?.message ?? 'Mock execution cancelled');
  error.name = 'AbortError';
  error.code = reason?.code ?? 'execution_cancelled';
  error.retryable = false;
  return error;
}

/**
 * A controllable executor: execute() starts immediately and remains pending
 * until complete()/fail() is called. No timers or sleeps are used.
 */
export class MockExecutor {
  #executions = new Map();
  #starts = [];
  #waiters = new Set();

  execute(context) {
    const completion = deferred();
    const record = {
      taskId: context.task.id,
      executionId: context.executionId,
      attempt: context.attempt,
      context,
      state: 'running',
      completion,
      abort: () => {
        if (record.state !== 'running') return;
        record.state = 'cancelled';
        completion.reject(executionCancelled(context.signal.reason));
      },
    };
    this.#executions.set(record.executionId, record);
    this.#starts.push(record);
    if (context.signal.aborted) record.abort();
    else context.signal.addEventListener('abort', record.abort, { once: true });
    for (const waiter of [...this.#waiters]) {
      if (waiter.predicate(record)) {
        this.#waiters.delete(waiter);
        waiter.resolve(this.#view(record));
      }
    }
    return completion.promise;
  }

  #view(record) {
    return {
      taskId: record.taskId,
      executionId: record.executionId,
      attempt: record.attempt,
      state: record.state,
      context: record.context,
    };
  }

  #find(id, attempt) {
    const direct = this.#executions.get(id);
    if (direct && (attempt === undefined || direct.attempt === attempt)) return direct;
    const candidates = this.#starts.filter((record) => record.taskId === id
      && (attempt === undefined || record.attempt === attempt));
    if (candidates.length === 0) {
      throw new Error(`No mock execution for ${id}${attempt === undefined ? '' : ` attempt ${attempt}`}`);
    }
    return candidates.at(-1);
  }

  get(id, attempt) {
    return this.#view(this.#find(id, attempt));
  }

  waitForStart(id, attempt) {
    const found = this.#starts.find((record) => (record.taskId === id || record.executionId === id)
      && (attempt === undefined || record.attempt === attempt));
    if (found) return Promise.resolve(this.#view(found));
    return new Promise((resolve) => {
      this.#waiters.add({
        predicate: (record) => (record.taskId === id || record.executionId === id)
          && (attempt === undefined || record.attempt === attempt),
        resolve,
      });
    });
  }

  complete(id, result = { summary: 'completed', data: null }, attempt) {
    const record = this.#find(id, attempt);
    if (record.state !== 'running') throw new Error(`Mock execution ${record.executionId} is ${record.state}`);
    record.state = 'completed';
    record.context.signal.removeEventListener('abort', record.abort);
    record.completion.resolve(result);
  }

  fail(id, error = new Error('Mock execution failed'), attempt) {
    const record = this.#find(id, attempt);
    if (record.state !== 'running') throw new Error(`Mock execution ${record.executionId} is ${record.state}`);
    record.state = 'failed';
    record.context.signal.removeEventListener('abort', record.abort);
    record.completion.reject(error);
  }

  get pending() {
    return this.#starts.filter((record) => record.state === 'running').map((record) => this.#view(record));
  }

  get starts() {
    return this.#starts.map((record) => this.#view(record));
  }
}

/** Small helper for tests that need an explicit parallel barrier. */
export function controlledExecutor() {
  const gate = deferred();
  const starts = [];
  return {
    starts,
    release: (value = { summary: 'released', data: null }) => gate.resolve(value),
    execute(context) {
      starts.push({ taskId: context.task.id, executionId: context.executionId ?? randomUUID() });
      return gate.promise;
    },
  };
}
