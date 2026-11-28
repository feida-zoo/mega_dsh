import { RevisionConflictError, SchedulerError } from './errors.js';

const copy = (value) => value === undefined ? undefined : structuredClone(value);

/**
 * Deterministic reference repository. A Host adapter only needs to implement
 * these asynchronous methods with the same optimistic-concurrency semantics.
 */
export class MemoryTaskRepository {
  #tasks = new Map();
  #commands = new Map();

  constructor(snapshot = {}) {
    for (const task of snapshot.tasks ?? []) {
      this.#tasks.set(task.id, copy(task));
    }
    for (const command of snapshot.commands ?? []) {
      this.#commands.set(command.commandId, copy(command));
    }
  }

  async createTask(task) {
    if (this.#tasks.has(task.id)) {
      throw new SchedulerError('task_exists', `Task ${task.id} already exists`, { taskId: task.id });
    }
    this.#tasks.set(task.id, copy(task));
    return copy(task);
  }

  async getTask(taskId) {
    return copy(this.#tasks.get(taskId)) ?? null;
  }

  async listTasks({ sessionId } = {}) {
    const tasks = [...this.#tasks.values()]
      .filter((task) => sessionId === undefined || task.sessionId === sessionId);
    return copy(tasks);
  }

  async saveTask(task, expectedRevision) {
    const current = this.#tasks.get(task.id);
    if (!current) {
      throw new SchedulerError('task_not_found', `Task ${task.id} does not exist`, { taskId: task.id });
    }
    if (current.revision !== expectedRevision || task.revision !== expectedRevision + 1) {
      throw new RevisionConflictError(task.id, expectedRevision, current.revision);
    }
    this.#tasks.set(task.id, copy(task));
    return copy(task);
  }

  async getCommand(commandId) {
    return copy(this.#commands.get(commandId)) ?? null;
  }

  async saveCommand(command) {
    if (this.#commands.has(command.commandId)) {
      throw new SchedulerError(
        'command_exists',
        `Command ${command.commandId} already exists`,
        { commandId: command.commandId },
      );
    }
    this.#commands.set(command.commandId, copy(command));
  }

  snapshot() {
    return copy({
      tasks: [...this.#tasks.values()],
      commands: [...this.#commands.values()],
    });
  }
}
