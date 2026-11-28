export class SchedulerError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export class ValidationError extends SchedulerError {}
export class NotFoundError extends SchedulerError {}
export class InvalidStateError extends SchedulerError {}
export class DependencyError extends SchedulerError {}
export class LimitError extends SchedulerError {}
export class BudgetError extends SchedulerError {}

export class RevisionConflictError extends SchedulerError {
  constructor(taskId, expected, actual) {
    super(
      'revision_conflict',
      `Task ${taskId} revision conflict: expected ${expected}, actual ${actual}`,
      { taskId, expected, actual },
    );
  }
}

export class StaleExecutionError extends SchedulerError {
  constructor(taskId, expected, actual) {
    super(
      'stale_execution',
      `Task ${taskId} execution is stale: expected ${expected ?? 'none'}, actual ${actual ?? 'none'}`,
      { taskId, expected, actual },
    );
  }
}
