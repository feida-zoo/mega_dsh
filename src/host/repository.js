import { RevisionConflictError, SchedulerError } from '../core/errors.js'

const clone = value => value === undefined ? undefined : structuredClone(value)
/** storage-json per-record keys allow only letters, digits, underscore and dash. */
export const storageKey = id => `k-${Buffer.from(id, 'utf8').toString('base64url')}`

/**
 * Durable storageDomain repository. Dynamic expansion uses a write-ahead batch
 * journal because the native KV API has no multi-record transaction. An
 * interrupted batch is explicitly replayed at startup before scheduling.
 */
export class DshTaskRepository {
  constructor(domain) {
    this.domain = domain
    this.tasks = domain.table('tasks')
    this.commands = domain.table('idempotency')
    this.events = domain.table('events')
  }

  async createTask(task) {
    if (this.tasks.get(storageKey(task.id)) !== undefined) {
      throw new SchedulerError('task_exists', `Task ${task.id} already exists`, { taskId: task.id })
    }
    await this.tasks.put(storageKey(task.id), clone(task))
    return clone(task)
  }

  async createTaskBatch({ parent, tasks, expectedRevision, command }) {
    const current = this.tasks.get(storageKey(parent.id))
    if (!current) throw new SchedulerError('task_not_found', `Task ${parent.id} does not exist`)
    if (current.revision !== expectedRevision || parent.revision !== expectedRevision + 1) {
      throw new RevisionConflictError(parent.id, expectedRevision, current.revision)
    }
    for (const task of tasks) {
      if (this.tasks.get(storageKey(task.id)) !== undefined) throw new SchedulerError('task_exists', `Task ${task.id} already exists`)
    }
    if (command && this.commands.get(storageKey(command.commandId)) !== undefined) {
      throw new SchedulerError('command_exists', `Command ${command.commandId} already exists`)
    }
    const journalId = `batch:${command?.commandId ?? `${parent.id}:${expectedRevision}`}`
    const intent = {
      type: 'task_batch', status: 'intent', parent: clone(parent), tasks: clone(tasks),
      expectedRevision, command: clone(command), createdAt: Date.now(),
    }
    await this.events.put(storageKey(journalId), intent)
    await this.applyBatch(intent)
    await this.events.put(storageKey(journalId), { ...intent, status: 'committed', committedAt: Date.now() })
    return { parent: clone(parent), tasks: clone(tasks) }
  }

  async applyBatch(batch) {
    for (const task of batch.tasks) await this.tasks.put(storageKey(task.id), clone(task))
    await this.tasks.put(storageKey(batch.parent.id), clone(batch.parent))
    if (batch.command) await this.commands.put(storageKey(batch.command.commandId), clone(batch.command))
  }

  async recoverBatches() {
    const recovered = []
    for (const [id, batch] of [...this.events.entries()]) {
      if (batch.type !== 'task_batch' || batch.status !== 'intent') continue
      const parent = this.tasks.get(storageKey(batch.parent.id))
      if (parent && parent.revision !== batch.expectedRevision && parent.revision !== batch.expectedRevision + 1) {
        throw new SchedulerError('recovery_conflict', `Cannot recover batch ${id}: parent revision ${parent.revision}`)
      }
      for (const task of batch.tasks) {
        const current = this.tasks.get(storageKey(task.id))
        if (current && current.revision !== task.revision) {
          throw new SchedulerError('recovery_conflict', `Cannot recover batch ${id}: task ${task.id} changed independently`)
        }
      }
      await this.applyBatch(batch)
      await this.events.put(id, { ...batch, status: 'committed', recoveredAt: Date.now(), committedAt: Date.now() })
      recovered.push(id)
    }
    return recovered
  }

  async getTask(taskId) { return clone(this.tasks.get(storageKey(taskId))) ?? null }

  /**
   * Stored task records for internal read-only use, optionally narrowed to one
   * Session before anything is copied. Board snapshots build their own detached
   * views from these, so a Session scope never pays for every other tree and no
   * caller ever receives the live records themselves.
   * @param {{ sessionId?: string }} [filter]
   * @returns {object[]} records owned by the repository; never mutate or retain them
   */
  taskRecords({ sessionId } = {}) {
    const tasks = []
    for (const [, task] of this.tasks.entries()) {
      if (sessionId === undefined || task.sessionId === sessionId) tasks.push(task)
    }
    return tasks
  }

  /** The one stored root record with this id, or undefined; never mutate it. */
  rootRecord(taskId) {
    const task = this.tasks.get(storageKey(taskId))
    return task?.parentId === null ? task : undefined
  }

  async listTasks({ sessionId } = {}) {
    const tasks = []
    for (const [, task] of this.tasks.entries()) {
      if (sessionId === undefined || task.sessionId === sessionId) tasks.push(task)
    }
    return clone(tasks)
  }

  async saveTask(task, expectedRevision) {
    const current = this.tasks.get(storageKey(task.id))
    if (!current) throw new SchedulerError('task_not_found', `Task ${task.id} does not exist`)
    if (current.revision !== expectedRevision || task.revision !== expectedRevision + 1) {
      throw new RevisionConflictError(task.id, expectedRevision, current.revision)
    }
    await this.tasks.put(storageKey(task.id), clone(task))
    return clone(task)
  }

  async getCommand(commandId) { return clone(this.commands.get(storageKey(commandId))) ?? null }

  async saveCommand(command) {
    const current = this.commands.get(storageKey(command.commandId))
    const completingPending = current?.status === 'pending' && command.status === 'completed'
    if (current !== undefined && !completingPending) {
      throw new SchedulerError('command_exists', `Command ${command.commandId} already exists`)
    }
    await this.commands.put(storageKey(command.commandId), clone(command))
  }

  async deleteCommand(commandId) { return this.commands.delete(storageKey(commandId)) }

  snapshot() {
    return clone({
      tasks: [...this.tasks.entries()].map(([, task]) => task),
      commands: [...this.commands.entries()].map(([, command]) => command),
    })
  }
}
