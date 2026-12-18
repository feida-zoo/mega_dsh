import { randomUUID } from 'node:crypto'
import { Service } from '@deepseek-ai/cordis'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import { Scheduler } from '../core/scheduler.js'
import { DshTaskRepository, storageKey } from './repository.js'
import { groupTreeTasks, latestTreesPerSession, orderSessionTrees } from '../core/board-window.js'
import { SessionModelObserver } from './session-models.js'
import { SubagentExecutor } from './subagent-executor.js'
import { megaSupervisionSource } from './notice.js'
import { currentTurnOf, hasVisibleAnswer } from './turn-answer.js'
import { markRemote } from './remote.js'

const record = z.record(z.string(), z.unknown())
const domainSpec = {
  name: 'mega_dsh', version: 1, layout: 'per-record',
  global: { schema: z.object({ revision: z.number().int().nonnegative() }), initial: { revision: 0 } },
  tables: {
    trees: { valueSchema: record }, tasks: { valueSchema: record }, agents: { valueSchema: record },
    events: { valueSchema: record }, idempotency: { valueSchema: record },
    mode_bindings: { valueSchema: record },
    settings: { valueSchema: record }, tree_budgets: { valueSchema: record },
  },
}
const clone = value => value === undefined ? undefined : structuredClone(value)
/** Scheduler events publish at most this often; route changes wait longer. */
const PUBLISH_DEBOUNCE_MS = 80
const MODEL_PUBLISH_DEBOUNCE_MS = 500
const textContent = content => typeof content === 'string'
  ? content
  : (content ?? []).filter(block => block?.type === 'text').map(block => block.text).join('\n')
const terminal = new Set(['succeeded', 'failed', 'cancelled'])
/** Roles whose default model and reasoning effort the user can configure. */
export const ROLE_MODEL_ROLES = Object.freeze(['boss', 'admin', 'worker'])

/**
 * A dependent whose dependency already failed stays `blocked` for an explicit
 * retry but can never run on its own. Supervision and finalize must treat it as
 * settled, exactly like the scheduler aggregation does.
 */
const dependencyBlocked = task => task.status === 'blocked'
  && (task.blockedReasons ?? []).some(reason => reason.type === 'dependencies' && reason.reason === 'dependency_failed')

function delegationResult(parentTaskId, tasks) {
  return {
    ok: true,
    parentTaskId,
    tasks: tasks.map(task => ({
      id: task.id, key: task.metadata.key, role: task.role, objective: task.objective,
      status: task.status, dependsOn: task.dependsOn, model: task.model ?? null,
    })),
    message: 'Tasks persisted. Independent tasks execute in parallel; parent completion notices arrive through native Subagent delivery.',
  }
}

function rootOfTask(tasks, task) {
  const byId = new Map(tasks.map(item => [item.id, item]))
  const visited = new Set()
  let current = task
  while (current) {
    if (visited.has(current.id)) return null
    visited.add(current.id)
    if (current.parentId === null) return current
    current = byId.get(current.parentId)
  }
  return null
}

function treeMembers(tasks, root) {
  const scoped = tasks.filter(task => task.sessionId === root.sessionId)
  const members = scoped.filter(task => rootOfTask(scoped, task)?.id === root.id)
  if (latestRoot(scoped)?.id !== root.id) return members
  // Keep malformed legacy orphans/cycles diagnosable on the latest tree of the
  // same Session only, never on another Session's root.
  const assigned = new Set(members.map(task => task.id))
  return [...members, ...scoped.filter(task => !assigned.has(task.id) && rootOfTask(scoped, task) === null)]
}

function latestRoot(tasks) {
  return tasks.filter(task => task.parentId === null && task.role === 'boss')
    .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))[0] ?? null
}

/** A child that already settled durably, so the Admin can safely be released. */
const childSettled = task => terminal.has(task.status) || dependencyBlocked(task)

/** A board scope window arrives from the wire as an optional plain object. */
function boardWindowOf(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return {
    latestPerSession: value.latestPerSession === true,
    history: Number.isSafeInteger(value.history) && value.history >= 0 ? value.history : 0,
    memberSession: typeof value.memberSession === 'string' && value.memberSession.length > 0
      ? value.memberSession
      : undefined,
  }
}

/** Identify one distinct watcher scope and tree window. */
function boardWindowKey(sessionId, window) {
  const scope = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : ''
  if (window === undefined) return `${scope}\u0000legacy`
  return `${scope}\u0000${window.latestPerSession ? 'latest' : 'all'}\u0000${window.history}\u0000${window.memberSession ?? ''}`
}

/** Keep the previous direct signature (sessionId, signal) usable in-process. */
function invocationWindow(window, signal) {
  if (signal === undefined && window !== null && typeof window === 'object'
    && typeof window.aborted === 'boolean' && typeof window.addEventListener === 'function') {
    return { window: undefined, signal: window }
  }
  return { window, signal }
}

const latestNativeChildId = task =>
  [...(task.progressReports ?? [])].reverse()
    .find(report => report.data?.kind === 'native_execution')?.data?.childId ?? null

/** One authoritative Host service shared by model tools and the board. */
export class MegaService extends TypertRemoteService {
  static inject = ['storageDomain', 'agents', 'sessions', 'subagents', 'systemPrompt', 'llm']

  constructor(ctx, config = {}) {
    super(ctx, 'megaBoard')
    // Cordis narrows service.ctx to a consuming plugin's injection list when
    // accessed across fibers. Retain the authoritative Host Context explicitly.
    this.hostCtx = ctx
    this.config = {
      maxDepth: config.maxDepth ?? 2,
      maxChildren: config.maxChildren ?? 16,
      maxTreeAgents: config.maxTreeAgents ?? 64,
      maxAttempts: config.maxAttempts ?? 3,
      taskTimeoutMs: config.taskTimeoutMs ?? 7200000,
      renewalGraceMs: config.renewalGraceMs ?? 1800000,
      tokenBudget: config.tokenBudget ?? null,
      allowNestedAdmins: config.allowNestedAdmins ?? false,
    }
    this.watchers = new Set()
    this.taskByAgent = new Map()
    this.executionById = new Map()
    this.executionHistory = new Map()
    this.executionListeners = new Set()
    this.turnNudges = new Map()
    // Parents with an unread child renewal notice, and the barrier waiters it wakes.
    this.renewalNotices = new Map()
    this.renewalWaiters = new Map()
    // Admins whose own deadline notice must pass the child barrier to be answered.
    this.deadlineNotices = new Set()
    // Agents whose native run DSH has already sealed with a structured output.
    this.pendingStructuredCalls = new Map()
    this.sealedAgents = new Set()
    this.promptDisposers = new Map()
    this.toolRestrictions = new Map()
    this.modelSelectedSessions = new Set()
    this.revision = 0
    this.closed = false
    markRemote(this, 'snapshot')
    markRemote(this, 'action')
    markRemote(this, 'models')
    markRemote(this, 'watch', { name: 'watch', mode: 'stream' })
    markRemote(this, 'mode')
    markRemote(this, 'selectMode')
  }

  async [Service.init]() {
    this.domain = await this.hostCtx.storageDomain.open(domainSpec)
    this.repository = new DshTaskRepository(this.domain)
    this.recoveredBatches = await this.repository.recoverBatches()
    const savedBudget = this.domain.table('settings').get(storageKey('budget'))
    this.defaultTreeBudget = normalizeBudgetLimit(savedBudget?.defaultBudget ?? this.config.tokenBudget ?? null)
    const savedAgentLimit = this.domain.table('settings').get(storageKey('agent-limit'))
    try {
      this.treeAgentLimit = normalizeAgentLimit(savedAgentLimit?.maxTreeAgents ?? this.config.maxTreeAgents)
    } catch (error) {
      // A corrupt stored value must not prevent Mega from loading; the user can
      // simply save the limit again.
      this.logError('agent_limit', error)
      this.treeAgentLimit = normalizeAgentLimit(this.config.maxTreeAgents)
    }
    const savedRoleModels = this.domain.table('settings').get(storageKey('role-models'))
    try {
      this.roleModels = normalizeRoleModels(savedRoleModels?.roles)
    } catch (error) {
      // A corrupt stored value must not prevent Mega from loading; the user can
      // simply save the role defaults again.
      this.logError('role_models', error)
      this.roleModels = normalizeRoleModels(null)
    }
    this.executor = new SubagentExecutor(this.hostCtx, this)
    // Actual model routes come from the native Session logs, never from Mega's
    // own record of what it requested. Cold logs are read in the background so
    // the board snapshot stays synchronous.
    this.sessionModels = new SessionModelObserver({
      sessions: this.hostCtx.sessions,
      query: () => this.hostCtx.get('sessionQuery'),
      onChanged: () => this.scheduleModelPublish(),
      onError: (scope, error) => this.logError(scope, error),
    })
    this.scheduler = new Scheduler({
      repository: this.repository,
      executor: this.executor,
      autoStart: true,
      limits: {
        maxDepth: this.config.maxDepth,
        maxChildren: this.config.maxChildren,
        maxTreeAgents: this.treeAgentLimit,
        maxAttempts: this.config.maxAttempts,
        budget: { limit: null, unit: 'tokens' },
      },
      renewalGraceMs: this.config.renewalGraceMs,
      treeBudget: sessionId => this.treeBudgetLimit(sessionId),
      onError: error => this.logError('scheduler', error),
    })
    this.unsubscribeScheduler = this.scheduler.onEvent(() => this.stateChanged())
    const tasks = await this.scheduler.listTasks()
    this.revision = Math.max(this.domain.global.get().revision, tasks.reduce((sum, task) => sum + task.revision, 0))
    this.interruptedOnStart = await this.scheduler.recover({
      retryInterrupted: true, start: false,
      reason: 'DSH or the Mega plugin restarted; the previous Activation is not assumed to be running',
    })
    this.hostCtx.on('session/event', (session, event) => {
      void this.onSessionEvent(session, event).catch(error => this.logError('session_event', error))
    })
    this.hostCtx.on('agent/created', ({ agent }) => {
      void this.prepareAgent(agent).catch(error => this.logError('agent_prepare', error))
    })
    this.hostCtx.on('agent/pre-step', async ({ agent, messages }, next) => {
      // Preserve the original request; only await the binding before its first model call.
      await this.prepareAgent(agent)
      if (agent.session.header.origin !== 'subagent') {
        await this.lockMode(agent.session)
      }
      return next()
    })
    this.hostCtx.on('agent/turn-stopping', payload => this.onTurnStopping(payload))
    // The step's model selection is captured before `agent/pre-step` runs, so
    // the Boss default is applied on the synchronous wake that precedes step
    // preparation. `agent/status` is the last point that still reaches the
    // first model call of a turn.
    this.hostCtx.on('agent/status', ({ agent, status }) => {
      if (status !== 'running') return
      try {
        this.applyBossRoleModel(agent)
      } catch (error) {
        this.logError('boss_model', error)
      }
    })
    this.hostCtx.on('agent/disposed', ({ agent }) => {
      this.promptDisposers.delete(agent.id)
      this.toolRestrictions.delete(agent.id)
      for (const key of this.turnNudges.keys()) {
        if (key === agent.id || key.startsWith(`boss:${agent.id}`)) this.turnNudges.delete(key)
      }
      this.modelSelectedSessions.delete(agent.id)
    })
    this.hostCtx.effect(() => () => this.close())
  }

  async close() {
    if (this.closed) return
    this.closed = true
    this.unsubscribeScheduler?.()
    this.sessionModels?.dispose()
    clearTimeout(this.modelPublishTimer)
    this.modelPublishTimer = undefined
    clearTimeout(this.publishTimer)
    this.publishTimer = undefined
    const tasks = await this.scheduler.listTasks()
    for (const task of tasks.filter(task => task.parentId === null && !terminal.has(task.status))) {
      await this.scheduler.pause(task.id, { recursive: true, reason: 'Mega plugin unloading' }).catch(error => this.logError('unload', error))
    }
    for (const listener of this.executionListeners) listener({ closed: true })
    this.executionListeners.clear()
    for (const watcher of [...this.watchers]) watcher.close()
    this.watchers.clear()
    for (const dispose of this.promptDisposers.values()) dispose()
    this.promptDisposers.clear()
    for (const dispose of this.toolRestrictions.values()) dispose()
    this.toolRestrictions.clear()
    await this.domain.close()
  }

  logError(scope, error) {
    this.hostCtx.logger.warn(`mega:${scope}: ${String(error?.message ?? error).replace(/(?:sk|api|key|token)[-_][A-Za-z0-9_-]+/gi, '[redacted]')}`)
  }

  modeBinding(sessionId) {
    return this.domain.table('mode_bindings').get(storageKey(sessionId)) ?? null
  }

  modeView(sessionId) {
    const binding = this.modeBinding(sessionId)
    const session = this.hostCtx.sessions.get(sessionId)
    const boundary = session ? this.hostCtx.agents.turnBoundaryOf(session) : null
    const started = boundary ? boundary.openTurnStartSeq !== null || boundary.lastTurn > 0 : Boolean(binding?.locked)
    return {
      sessionId,
      executionMode: binding?.executionMode ?? 'normal',
      locked: Boolean(binding?.locked || started),
      canChange: !started,
      boundAt: binding?.boundAt ?? null,
    }
  }

  mode(sessionId, signal) {
    signal?.throwIfAborted()
    return this.modeView(sessionId)
  }

  async selectMode(request, signal) {
    signal.throwIfAborted()
    const { sessionId, executionMode, commandId } = request
    if (!commandId) throw new Error('Mode selection requires a stable commandId')
    if (!['normal', 'mega'].includes(executionMode)) throw new Error('Invalid executionMode')
    const session = this.hostCtx.sessions.get(sessionId)
    if (!session || session.header.origin === 'subagent') throw new Error('Mode selection requires a live ordinary root Session')
    const previous = await this.repository.getCommand(`mode:${commandId}`)
    if (previous) return clone(previous.response)
    if (!this.modeView(sessionId).canChange) throw new Error('Execution mode is locked after the first turn')
    const binding = {
      sessionId, executionMode, locked: false, boundAt: Date.now(),
    }
    await this.domain.table('mode_bindings').put(storageKey(sessionId), binding)
    const response = this.modeView(sessionId)
    await this.repository.saveCommand({
      commandId: `mode:${commandId}`, type: 'select_mode', response: clone(response), createdAt: Date.now(),
    })
    this.stateChanged()
    return response
  }

  async lockMode(session) {
    const existing = this.modeBinding(session.id)
    if (existing?.locked) return existing
    const binding = {
      sessionId: session.id,
      executionMode: existing?.executionMode ?? 'normal',
      locked: true,
      boundAt: existing?.boundAt ?? Date.now(),
    }
    await this.domain.table('mode_bindings').put(storageKey(session.id), binding)
    this.stateChanged()
    return binding
  }

  assertLiveAgent(agent) {
    if (!agent || this.hostCtx.agents.get(agent.id) !== agent) {
      throw new Error('Mega tools require the exact live calling Agent')
    }
    return agent
  }

  async isMegaAgent(agent) {
    if (this.hostCtx.agents.get(agent.id) !== agent) return false
    if (agent.session.header.origin !== 'subagent') {
      return this.modeBinding(agent.id)?.executionMode === 'mega'
    }
    return Boolean(await this.taskForAgent(agent))
  }

  organizationBypassReason(agent, toolName) {
    if (!agent || !['subagent', 'subagent_fork', 'workflow', 'spawn_teammate'].includes(toolName)) return undefined
    const mega = agent.session.header.origin === 'subagent'
      ? this.taskByAgent.has(agent.id)
      : this.modeBinding(agent.id)?.executionMode === 'mega'
    return mega ? `Use Mega's bounded scheduler instead of the unrelated ${toolName} tool` : undefined
  }

  /** Direct children of one Admin task that have not succeeded yet, read from the durable records. */
  openChildRecords(taskId) {
    return this.repository.taskRecords().filter(task => task.parentId === taskId && task.status !== 'succeeded')
  }

  /**
   * DSH seals a child's run the moment structured output is recorded and then
   * rejects every tool, so an Admin that submits while a direct child is
   * unsettled or failed could never recover that child afterwards. Mega denies
   * the final result until every direct child has succeeded. The denial is an
   * ordinary tool error and the turn continues.
   */
  adminFinalizeBlock(agent) {
    if (agent?.session?.header?.origin !== 'subagent') return undefined
    const taskId = this.taskByAgent.get(agent.id)
    if (!taskId) return undefined
    const records = this.repository.taskRecords()
    const task = records.find(item => item.id === taskId)
    if (!task || task.role !== 'admin' || task.status !== 'running') return undefined
    const open = records.filter(item => item.parentId === task.id && item.status !== 'succeeded')
    if (open.length === 0) return undefined
    const detail = open.map(item => `${item.id} is ${item.status} (attempt ${item.attempt}/${item.retry.maxAttempts})`).join('; ')
    return `Mega has not accepted this final result: ${detail}. A recorded structured output ends this run and locks every tool, so recover first: wait for the settlement notices, then use mega_retry while attempts remain or mega_delegate a replacement. Mega accepts structured_output only after every Worker has succeeded.`
  }

  /** Remember the Agents whose native run DSH has already sealed with a structured output. */
  trackStructuredOutput(session, event) {
    if (event.type === 'tool/call' && event.data?.name === 'structured_output') {
      this.pendingStructuredCalls.set(session.id, event.data.callId)
      return
    }
    if (event.type !== 'tool/result' || event.data?.message?.isError) return
    if (this.pendingStructuredCalls.get(session.id) !== event.data?.message?.toolCallId) return
    this.pendingStructuredCalls.delete(session.id)
    this.sealedAgents.add(session.id)
  }

  /**
   * An Admin held in its child barrier cannot read its own deadline notice, so
   * it could never renew its lease. Release the barrier once when the notice
   * has actually been steered; an Admin that is not waiting needs no release.
   */
  adminDeadlineReached(taskId) {
    const waiters = this.renewalWaiters.get(taskId)
    if (!waiters || waiters.size === 0) return
    this.deadlineNotices.add(taskId)
    for (const wake of [...waiters]) wake()
  }

  async onSessionEvent(session, event) {
    this.executor.observeSessionEvent(session, event)
    this.trackStructuredOutput(session, event)
    // A route event changes what the board shows for a Session it already
    // displays; an unrelated Session must never republish the board.
    if ((event.type === 'request/header' || event.type === 'request/context') && this.sessionModels.refresh(session.id)) {
      this.scheduleModelPublish()
    }
    if (event.type !== 'user/message' || event.data.source.kind !== 'user') return
    if (session.header.origin === 'subagent') return
    await this.lockMode(session)
  }

  async ensureBoss(agent, objective, binding = {}) {
    const rootId = binding.rootId ?? `boss:${agent.id}`
    const existing = await this.scheduler.getTask(rootId).catch(() => null)
    if (existing) return existing
    const root = await this.scheduler.adoptRootBoss({
      id: rootId,
      sessionId: agent.id,
      objective,
      input: { initialUserMessage: objective },
      completionCriteria: ['The Boss has verified the requested outcome and preserved all evidence and artifacts'],
      timeoutMs: null,
      budget: { limit: null, reserve: 0 },
      metadata: {
        title: objective.slice(0, 160), boundBy: 'executionMode:mega',
        ...Number.isSafeInteger(binding.userMessageSeq) ? { userMessageSeq: binding.userMessageSeq } : {},
      },
    }, { commandId: `activate:${rootId}` })
    await this.domain.table('trees').put(storageKey(root.id), {
      bossSessionId: agent.id, rootTaskId: root.id, mode: 'mega', createdAt: root.createdAt,
    })
    this.stateChanged()
    return root
  }

  async bossObjectivePlan(agent) {
    const existing = await this.rootForAgent(agent)
    // A running objective still owns follow-up questions and corrections. Only
    // a genuinely new user objective after a terminal tree starts a new root.
    if (existing && !terminal.has(existing.status)) return { root: existing, rootId: existing.id }
    const objective = [...agent.session.snapshotEvents()].reverse()
      .find(event => event.type === 'user/message' && event.data.source.kind === 'user')
    const text = objective ? textContent(objective.data.content).trim() : ''
    if (!objective || !text) {
      if (existing) return { root: existing, rootId: existing.id }
      return { root: null, rootId: `boss:${agent.id}`, objective: null, userMessageSeq: null }
    }
    if (existing) {
      const boundSeq = existing.metadata?.userMessageSeq
      if (Number.isSafeInteger(boundSeq)) {
        if (objective.seq <= boundSeq) return { root: existing, rootId: existing.id }
      } else if (!Number.isFinite(objective.time) || objective.time <= existing.createdAt) {
        // Legacy roots predate userMessageSeq. Their creation time still
        // distinguishes the original objective from a later user request.
        return { root: existing, rootId: existing.id }
      }
    }
    return {
      root: null,
      rootId: existing ? `boss:${agent.id}:${objective.seq}` : `boss:${agent.id}`,
      objective: text,
      userMessageSeq: objective.seq,
    }
  }

  async ensureBossForAgent(agent) {
    const plan = await this.bossObjectivePlan(agent)
    return plan.root ?? this.ensureBoss(agent, plan.objective, plan)
  }

  async rootForAgent(agent) {
    if (agent.session.header.origin !== 'subagent') {
      return latestRoot(await this.scheduler.listTasks({ sessionId: agent.id }))
    }
    const task = await this.taskForAgent(agent)
    if (!task) return null
    return rootOfTask(await this.scheduler.listTasks({ sessionId: task.sessionId }), task)
  }

  async tasksForRoot(root) {
    return treeMembers(await this.scheduler.listTasks({ sessionId: root.sessionId }), root)
  }

  async taskForAgent(agent) {
    const mapped = this.taskByAgent.get(agent.id)
    if (mapped) return this.scheduler.getTask(mapped).catch(() => null)
    const tasks = await this.scheduler.listTasks()
    const found = tasks.find(task => [...task.progressReports ?? []].reverse().some(report => report.data?.childId === agent.id))
    if (found) this.taskByAgent.set(agent.id, found.id)
    return found ?? null
  }

  async canDelegate(agent, signal) {
    signal?.throwIfAborted()
    if (this.hostCtx.agents.get(agent.id) !== agent) return false
    const depth = agent.session.header.delegationDepth ?? 0
    if (depth >= this.config.maxDepth) return false
    if (agent.session.header.origin !== 'subagent') {
      return this.modeBinding(agent.id)?.executionMode === 'mega'
    }
    // Native depth plus the pre-reserved task association prevent workers from delegating.
    return (depth === 1 || this.config.allowNestedAdmins) && Boolean(await this.taskForAgent(agent))
  }

  async delegate(agent, args, signal) {
    signal.throwIfAborted()
    if (!await this.canDelegate(agent, signal)) throw new Error('Delegation is denied at this role/depth')
    // Resolve the deterministic command against the planned root before live
    // catalog validation. A later objective must never reuse the old root's
    // command namespace, and a completed replay must survive catalog changes.
    const isChild = agent.session.header.origin === 'subagent'
    const bossPlan = isChild ? null : await this.bossObjectivePlan(agent)
    const existingParent = isChild ? await this.taskForAgent(agent) : bossPlan.root
    const parentId = isChild ? existingParent?.id ?? `missing:${agent.id}` : bossPlan.rootId
    const commandId = `delegate:${parentId}:${args.idempotencyKey}`
    const previousCommand = await this.repository.getCommand(commandId)
    if (previousCommand?.status !== 'pending' && Array.isArray(previousCommand?.response)) {
      return delegationResult(parentId, previousCommand.response)
    }
    // Validate every requested route before lazily adopting a Boss or persisting
    // any child. A model name embedded only in objective text never reaches here.
    const requestedModels = args.tasks.map(spec => normalizeRoleSelection(spec.model ?? null))
    if (!previousCommand) {
      for (const selection of requestedModels) {
        if (selection) await this.assertRoleModelAvailable(selection)
      }
    }
    const root = bossPlan
      ? bossPlan.root ?? await this.ensureBoss(agent, bossPlan.objective, bossPlan)
      : await this.ensureBossForAgent(agent)
    const parent = isChild ? await this.taskForAgent(agent) : root
    if (!parent) throw new Error('The calling Agent has no current task assignment')
    // A terminal parent here belongs to the same historical objective (a new
    // user objective would already have planned a fresh root above).
    if (parent.role === 'boss' && terminal.has(parent.status)) {
      return {
        ok: false,
        parentTaskId: parent.id,
        error: {
          code: 'session_objective_finished', retryable: false,
          message: 'This historical Mega objective is already finished and cannot be expanded. A later user objective automatically receives a fresh Boss tree.',
        },
      }
    }
    const parentDepth = parent.depth
    const ids = new Map()
    const specs = args.tasks.map((spec, index) => {
      const id = `task-${randomUUID()}`
      if (spec.key) ids.set(spec.key, id)
      return { spec, id, index }
    })
    const tasks = specs.map(({ spec, id, index }) => ({
      id,
      objective: spec.objective,
      input: spec.input ?? null,
      completionCriteria: spec.completionCriteria,
      dependsOn: (spec.dependsOn ?? []).map(dependency => ids.get(dependency) ?? dependency),
      priority: spec.priority ?? 0,
      // Admins coordinate native descendants; a Worker-style total deadline
      // would abort healthy children while they are still executing.
      timeoutMs: spec.timeoutMs ?? (parent.role === 'boss' ? null : this.config.taskTimeoutMs),
      ...requestedModels[index] ? { model: requestedModels[index] } : {},
      // Token budgets are user policy (Mega settings), never a per-task model
      // guess: an Agent cannot estimate consumption and a mistaken limit used
      // to fail an otherwise successful execution.
      budget: { reserve: 4000, limit: null, unit: 'tokens' },
      metadata: {
        key: spec.key ?? null,
        requestedBy: agent.id,
        parentAgentId: agent.id,
        order: index,
      },
    }))
    const created = await this.scheduler.addSubtasks(parent.id, tasks, {
      commandId,
      expectedRevision: args.expectedRevision,
    })
    return delegationResult(parent.id, created)
  }

  async report(agent, args, signal) {
    signal.throwIfAborted()
    if (agent.session.header.origin !== 'subagent') throw new Error('Only a native child Agent can report through mega_report')
    const task = await this.taskForAgent(agent)
    if (!task) throw new Error('The current Agent is not associated with a running Mega task')
    // One execution may report many times: each stage report is its own durable
    // entry, so a renewal report never replays the first one.
    const sequence = (task.progressReports ?? [])
      .filter(report => report.executionId === task.executionId && String(report.id).startsWith('report:')).length + 1
    const updated = await this.scheduler.recordProgress(task.id, {
      id: `report:${task.executionId}:${sequence}`,
      summary: args.summary,
      data: {
        ...(args.data && typeof args.data === 'object' ? args.data : {}),
        unresolved: args.unresolved,
        findings: args.findings ?? [],
        caveats: args.caveats ?? [],
        error: args.error,
      },
      evidence: args.evidence,
      artifacts: args.artifacts,
      unresolved: args.unresolved,
      error: args.error,
    }, {
      commandId: `report:${task.id}:${task.executionId}:${sequence}`,
      executionId: task.executionId,
    })
    // A report after the deadline is the renewal request: the lease is extended
    // and the parent Agent receives the stage progress.
    const renewal = await this.scheduler.extendExecution(task.id, task.executionId)
    if (renewal.renewed) this.notifyParentOfRenewal(task, args.summary)
    // An Admin with open Workers must not be pushed into the final result: it
    // would seal the run and lose the tools needed to recover those Workers.
    const open = task.role === 'admin' ? this.openChildRecords(task.id) : []
    return {
      ok: true, taskId: task.id, executionId: task.executionId, revision: updated.revision,
      renewed: renewal.renewed,
      message: renewal.renewed
        ? 'Stage progress recorded and the execution lease renewed for another full period. Continue the task; call structured_output only when it is complete.'
        : open.length > 0
          ? `Report durably recorded. ${open.length} Worker(s) have not succeeded yet (${open.map(item => `${item.id}: ${item.status}`).join('; ')}). Mega accepts structured_output only after every Worker has succeeded.`
          : 'Report durably recorded. Call structured_output with the same summary, evidence, artifacts, unresolved issues, and error to settle this Activation.',
    }
  }

  /**
   * Hand one child's stage progress to its live parent Agent as an internal
   * notice, and wake a parent that Mega is holding in its child barrier.
   */
  notifyParentOfRenewal(task, summary) {
    const record = this.executionById.get(task.executionId)
    const parent = record?.parent ? this.hostCtx.agents.get(record.parent.id) : null
    if (parent) {
      parent.steer({
        id: `mega-${randomUUID()}`, role: 'user', source: megaSupervisionSource(),
        content: [{ type: 'text', text: `Mega child ${task.id} (${task.role}) reached its execution deadline and renewed its lease with this stage progress: ${stageBrief(summary)} It keeps running; cancel or replace it if it should not continue, and do not report it as finished.` }],
      })
    }
    this.renewalNotices.set(task.parentId, (this.renewalNotices.get(task.parentId) ?? 0) + 1)
    for (const wake of [...this.renewalWaiters.get(task.parentId) ?? []]) wake()
  }

  async status(agent) {
    const root = await this.rootForAgent(agent)
    if (!root) return { bound: false, tasks: [] }
    const all = await this.tasksForRoot(root)
    let tasks = all
    if (agent.session.header.origin === 'subagent') {
      const current = await this.taskForAgent(agent)
      if (current?.role === 'worker') tasks = all.filter(task => task.id === current.id)
      else if (current) {
        const allowed = new Set([current.id])
        let changed = true
        while (changed) {
          changed = false
          for (const task of all) if (task.parentId && allowed.has(task.parentId) && !allowed.has(task.id)) {
            allowed.add(task.id); changed = true
          }
        }
        tasks = all.filter(task => allowed.has(task.id))
      }
    }
    return { bound: true, rootTaskId: root.id, tasks: tasks.map(task => this.taskView(task)) }
  }

  async finalize(agent, args, signal, toolExec) {
    signal.throwIfAborted()
    if (agent.session.header.origin === 'subagent') throw new Error('Only the root Boss can finalize a Mega tree')
    if (this.modeBinding(agent.id)?.executionMode !== 'mega') throw new Error('The current Session is not Mega')
    if (args.verified !== true) throw new Error('Finalization requires verified=true after checking all completion criteria')
    const root = await this.ensureBossForAgent(agent)
    const tasks = await this.tasksForRoot(root)
    const descendants = tasks.filter(task => task.id !== root.id)
    const artifacts = [...(args.artifacts ?? [])]
    for (const task of descendants) for (const artifact of task.artifacts) {
      if (!artifacts.some(existing => existing.uri === artifact.uri && existing.name === artifact.name)) artifacts.push(artifact)
    }
    const result = await this.scheduler.finalize(root.id, {
      summary: args.summary,
      data: {
        ...(args.data && typeof args.data === 'object' ? args.data : {}),
        tasks: descendants.map(task => ({
          id: task.id, parentId: task.parentId, role: task.role, status: task.status,
          result: task.result, artifacts: task.artifacts, error: task.error,
          unresolved: task.progressReports.at(-1)?.data?.unresolved ?? [],
        })),
        failures: descendants.filter(task => task.status === 'failed' || task.status === 'cancelled')
          .map(task => ({ taskId: task.id, error: task.error })),
      },
      artifacts,
      metadata: { verified: true, verifiedBy: agent.id },
      usage: { amount: 0 },
    }, { commandId: `finalize:${root.id}:${args.idempotencyKey}` })
    const events = agent.session.snapshotEvents()
    // Ending the turn here is only safe when the user already has the answer.
    // A preamble that shipped with work tool calls is not an answer, so the
    // turn continues and the Boss writes the final response after this result.
    if (result.status === 'succeeded' && hasVisibleAnswer(events, currentTurnOf(events))) toolExec?.concludeTurn()
    return {
      ok: result.status === 'succeeded',
      taskId: result.id,
      status: result.status,
      summary: result.result?.summary ?? null,
      error: result.error ? clone(result.error) : null,
    }
  }

  async retry(agent, args, signal) {
    signal.throwIfAborted()
    if (!await this.canDelegate(agent, signal)) throw new Error('Retry/replacement is denied at this role/depth')
    const root = await this.rootForAgent(agent)
    const target = await this.scheduler.getTask(args.taskId)
    if (!root || target.sessionId !== root.sessionId) throw new Error('Cannot control a task from another Mega tree')
    if (!(await this.tasksForRoot(root)).some(task => task.id === target.id)) {
      throw new Error('Cannot control a task from another objective tree')
    }
    if (agent.session.header.origin === 'subagent') {
      const parent = await this.taskForAgent(agent)
      if (target.parentId !== parent?.id) throw new Error('Admin can retry only a direct child task')
    }
    const task = await this.scheduler.retry(target.id, {
      commandId: `retry:${root.id}:${agent.id}:${args.idempotencyKey}`,
      reason: args.reason,
    })
    return { ok: true, task: this.taskView(task) }
  }

  treeBudgetRecord(treeId) {
    const direct = this.domain.table('tree_budgets').get(storageKey(treeId))
    if (direct) return clone(direct)
    // Legacy overrides were keyed by Session when only `boss:<session>` could
    // exist. They continue to apply to that original tree only. The root is
    // read by id: this runs for every tree of every board snapshot and for
    // every admission check, so it must never copy the whole task history.
    const root = this.repository.rootRecord(treeId)
    if (!root || root.id !== `boss:${root.sessionId}`) return null
    const legacy = this.domain.table('tree_budgets').get(storageKey(root.sessionId))
    return legacy ? clone({ ...legacy, treeId }) : null
  }

  treeBudgetLimit(treeId) {
    const override = this.treeBudgetRecord(treeId)
    return normalizeBudgetLimit(override ? override.limit : this.defaultTreeBudget)
  }

  settingsView() {
    return {
      defaultBudget: this.defaultTreeBudget,
      maxTreeAgents: this.treeAgentLimit,
      overrides: [...this.domain.table('tree_budgets').entries()].map(([, value]) => clone({
        ...value, treeId: value.treeId ?? `boss:${value.sessionId}`,
      })),
      roleModels: clone(this.roleModels),
    }
  }

  budgetRoot(request) {
    const tasks = this.repository.taskRecords()
    if (request.treeId) {
      const root = tasks.find(task => task.id === request.treeId && task.parentId === null && task.role === 'boss')
      if (!root) throw new Error('Unknown Boss task tree')
      return root
    }
    const root = tasks.find(task => task.id === `boss:${request.sessionId}` && task.parentId === null && task.role === 'boss')
    if (!root) throw new Error('Unknown Boss task tree; use treeId for a later objective')
    return root
  }

  /**
   * Per-child Agent options. A Host-validated task route wins over the role
   * default. With neither, native spawn inherits the parent's live route.
   */
  roleAgentOptions(role, requestedModel = null) {
    const selection = requestedModel ?? this.roleModels[role]
    return selection ? clone(selection) : undefined
  }

  /** Provider-grouped models and their reasoning efforts for the settings UI. */
  async models(signal) {
    signal?.throwIfAborted()
    const llm = this.hostCtx.llm
    const results = await Promise.all(llm.listProviders().map(async provider => {
      try {
        const models = await llm.listModels(provider.id)
        const entries = await Promise.all(models.map(async model => {
          const resolved = await llm.resolveModelInfo(provider.id, model.id, signal)
          const reasoning = resolved.reasoning
          return {
            id: model.id,
            name: model.name,
            ...reasoning === undefined ? {} : {
              reasoning: {
                efforts: reasoning.efforts.map(effort => ({ id: effort.id, name: effort.name })),
                ...reasoning.defaultEffort === undefined ? {} : { defaultEffort: reasoning.defaultEffort },
              },
            },
          }
        }))
        return { group: { id: provider.id, name: provider.name, models: entries } }
      } catch (error) {
        return { failure: { id: provider.id, name: provider.name, message: String(error?.message ?? error) } }
      }
    }))
    return {
      groups: results.flatMap(result => result.group ? [result.group] : []).filter(group => group.models.length > 0),
      failures: results.flatMap(result => result.failure ? [result.failure] : []),
    }
  }

  async setRoleModel(role, selection, command) {
    if (!ROLE_MODEL_ROLES.includes(role)) throw new Error(`Unsupported Mega role: ${role}`)
    if (selection === undefined) throw new Error('A role model update requires an explicit selection, or null to clear it')
    const value = normalizeRoleSelection(selection)
    return this.settingsCommand(command, 'set_role_model', async () => {
      // Fail at save time instead of at the next spawn: an unadvertised route or
      // an effort the exact model does not support must never reach a child.
      if (value) await this.assertRoleModelAvailable(value)
      this.roleModels = { ...this.roleModels, [role]: value }
      await this.domain.table('settings').put(storageKey('role-models'), {
        roles: clone(this.roleModels), updatedAt: Date.now(),
      })
      return this.settingsView()
    })
  }

  async assertRoleModelAvailable(selection) {
    const llm = this.hostCtx.llm
    if (!llm.listProviders().some(provider => provider.id === selection.provider)) {
      throw new Error(`Unknown model provider "${selection.provider}"`)
    }
    const models = await llm.listModels(selection.provider)
    if (!models.some(model => model.id === selection.model)) {
      throw new Error(`Provider "${selection.provider}" does not advertise model "${selection.model}"`)
    }
    await llm.resolveCallConfig(selection)
  }

  /**
   * The Boss is the user's own root Agent, so its role default is a true
   * default: it applies only before the first turn of a Mega Session that has
   * never recorded a model selection. An explicit user selection always wins,
   * and a started Session is never re-routed by a later settings change.
   */
  applyBossRoleModel(agent) {
    const selection = this.roleModels.boss
    if (!selection) return false
    if (typeof agent?.model?.select !== 'function') return false
    if (agent.session.header.origin === 'subagent') return false
    if (this.modeBinding(agent.id)?.executionMode !== 'mega') return false
    if (!this.modeView(agent.id).canChange) return false
    if (this.hasModelSelection(agent)) return false
    agent.model.select(selection)
    this.modelSelectedSessions.add(agent.id)
    return true
  }

  hasModelSelection(agent) {
    if (this.modelSelectedSessions.has(agent.id)) return true
    const recorded = agent.session.snapshotEvents().some(event => event.type === 'model/selection')
    if (recorded) this.modelSelectedSessions.add(agent.id)
    return recorded
  }

  async setDefaultBudget(limit, command) {
    const value = normalizeBudgetLimit(limit)
    return this.settingsCommand(command, 'set_default_budget', async () => {
      this.defaultTreeBudget = value
      await this.domain.table('settings').put(storageKey('budget'), { defaultBudget: value, updatedAt: Date.now() })
      return this.settingsView()
    })
  }

  /**
   * The per-tree live Agent ceiling is user policy (Mega settings). It gates the
   * next expansion only; running executions are never interrupted.
   */
  async setTreeAgentLimit(limit, command) {
    const value = normalizeAgentLimit(limit)
    return this.settingsCommand(command, 'set_tree_agent_limit', async () => {
      this.treeAgentLimit = value
      await this.domain.table('settings').put(storageKey('agent-limit'), { maxTreeAgents: value, updatedAt: Date.now() })
      this.scheduler.setTreeAgentLimit(value)
      return this.settingsView()
    })
  }

  async setTreeBudget(root, limit, command) {
    const value = normalizeBudgetLimit(limit)
    return this.settingsCommand(command, 'set_tree_budget', async () => {
      const record = { treeId: root.id, sessionId: root.sessionId, limit: value, updatedAt: Date.now() }
      await this.domain.table('tree_budgets').put(storageKey(root.id), record)
      if (root.id === `boss:${root.sessionId}`) {
        await this.domain.table('tree_budgets').delete(storageKey(root.sessionId))
      }
      return record
    })
  }

  async clearTreeBudget(root, command) {
    return this.settingsCommand(command, 'clear_tree_budget', async () => {
      await this.domain.table('tree_budgets').delete(storageKey(root.id))
      if (root.id === `boss:${root.sessionId}`) {
        await this.domain.table('tree_budgets').delete(storageKey(root.sessionId))
      }
      return { treeId: root.id, sessionId: root.sessionId, inherited: true, defaultBudget: this.defaultTreeBudget }
    })
  }

  async settingsCommand(command, type, operation) {
    const previous = await this.repository.getCommand(command.commandId)
    if (previous) return clone(previous.response)
    const response = await operation()
    await this.repository.saveCommand({ ...command, type, response: clone(response), createdAt: Date.now() })
    await this.scheduler.start()
    return response
  }

  async executionIdsForTree(taskId) {
    const tasks = await this.scheduler.listTasks()
    const byId = new Map(tasks.map(task => [task.id, task]))
    const ids = new Set()
    const queue = [taskId]
    while (queue.length) {
      const id = queue.shift()
      if (ids.has(id)) continue
      ids.add(id)
      for (const childId of byId.get(id)?.childIds ?? []) queue.push(childId)
    }
    return tasks.filter(task => ids.has(task.id) && task.executionId).map(task => task.executionId)
  }

  async action(request, signal) {
    signal.throwIfAborted()
    if (!request.commandId) throw new Error('Every board operation requires a stable commandId')
    const command = { ...request, commandId: `board:${request.commandId}` }
    const settlementIds = request.type === 'cancel' || request.type === 'pause'
      ? await this.executionIdsForTree(request.taskId)
      : null
    let value
    switch (request.type) {
      case 'pause': case 'resume': case 'cancel': case 'retry':
        value = await this.scheduler.dispatch(command)
        break
      case 'replace':
        value = await this.scheduler.replace(request.taskId, request.assigneeId, command)
        break
      case 'reassign':
        value = await this.scheduler.reassign(request.taskId, request.assigneeId, command)
        break
      case 'set_default_budget':
        value = await this.setDefaultBudget(request.limit, command)
        break
      case 'set_tree_agent_limit':
        value = await this.setTreeAgentLimit(request.limit, command)
        break
      case 'set_tree_budget':
        value = await this.setTreeBudget(this.budgetRoot(request), request.limit, command)
        break
      case 'clear_tree_budget':
        value = await this.clearTreeBudget(this.budgetRoot(request), command)
        break
      case 'set_role_model':
        value = await this.setRoleModel(request.role, request.selection, command)
        break
      case 'start':
        value = await this.scheduler.start()
        // Recovery remains auditable in task events; clear the one-shot action
        // prompt only after the scheduler accepted the recovery scan.
        this.interruptedOnStart = []
        this.recoveredBatches = []
        break
      case 'add_task': {
        const parent = await this.scheduler.getTask(request.parentId)
        if (!parent.container) throw new Error('Board task append currently targets a root Boss; Admin expansion uses mega_delegate')
        value = await this.scheduler.addSubtasks(parent.id, [{
          objective: request.objective,
          input: request.input ?? null,
          completionCriteria: request.completionCriteria ?? [],
          timeoutMs: null,
          budget: { reserve: 4000, unit: 'tokens' },
          metadata: { parentAgentId: parent.sessionId, requestedBy: 'board' },
        }], command)
        break
      }
      default: throw new Error(`Unsupported Mega action: ${request.type}`)
    }
    if (request.type === 'cancel' || request.type === 'pause') {
      await this.executor.whenSettled(settlementIds)
    }
    this.stateChanged()
    return { accepted: true, value: clone(value) }
  }

  /**
   * One task as the board and the model-visible tools see it.
   * @param {object} task authoritative scheduler task
   * @param {{ actual?: boolean }} [options] `actual` adds the model route the
   *   native Session actually used; the model-visible status keeps its own
   *   smaller shape.
   */
  taskView(task, { actual = false } = {}) {
    const active = task.executionId ? this.executionById.has(task.executionId) : false
    const native = [...task.progressReports ?? []].reverse().find(report => report.data?.kind === 'native_execution')
    // Before publication, show the selected child task/role route instead of
    // the misleading "inherit" fallback. Boss has no native child route. Once
    // a native record exists, preserve its historical value (including null).
    const selectedModel = native
      ? native.data.roleModel ?? null
      : task.role === 'admin' || task.role === 'worker'
        ? task.model ?? this.roleModels[task.role] ?? null
        : null
    // The Boss is the user's own root Session; every other role executes as
    // the native child recorded by its latest publication.
    const sessionId = task.role === 'boss' ? task.sessionId : native?.data?.childId ?? null
    return {
      ...clone(task),
      bossSessionId: task.sessionId,
      executionEntityId: native?.data?.childId ?? null,
      roleModel: clone(selectedModel),
      ...actual ? { actualModel: clone(this.sessionModels?.routeOf(sessionId) ?? null) } : {},
      nativeActivity: this.executor.isQueued(task.executionId) ? 'queued' : active ? 'running' : task.executionId ? 'published' : 'inactive',
      progress: task.progressReports?.at(-1)?.summary ?? null,
    }
  }

  /**
   * One authoritative board snapshot. A Session scope keeps only that Session's
   * trees and binding, so a Session view never pays for every other tree. The
   * stored records are filtered before any copy is made, and each included task
   * is detached exactly once by its view.
   */
  currentSnapshot(sessionId = undefined, window = undefined) {
    const scoped = typeof sessionId === 'string' && sessionId.length > 0
    const request = boardWindowOf(window)
    const tasks = this.repository.taskRecords(scoped ? { sessionId } : {})
    const groups = groupTreeTasks(tasks)
    let selected = groups
    let treeCount = groups.length
    const byRoot = new Map(groups.map(group => [group.root.id, group]))
    if (request !== undefined) {
      if (scoped) {
        if (request.memberSession !== undefined && request.memberSession !== sessionId) {
          const group = groups.find(group =>
            group.members.some(task => latestNativeChildId(task) === request.memberSession)) ?? null
          selected = group === null ? [] : [group]
          treeCount = selected.length
        } else {
          selected = orderSessionTrees(groups.map(group => group.root))
            .slice(0, 1 + request.history)
            .map(root => byRoot.get(root.id))
          treeCount = groups.length
        }
      } else if (request.latestPerSession) {
        selected = latestTreesPerSession(groups.map(group => group.root), root => root.sessionId)
          .map(root => byRoot.get(root.id))
        treeCount = groups.length
      }
    }
    const trees = selected.map(({ root, members }) => {
      const views = members.map(task => this.taskView(task, { actual: true }))
      const budgetRecord = this.treeBudgetRecord(root.id)
      return {
        id: root.id, bossSessionId: root.sessionId, title: root.metadata?.title ?? root.objective,
        rootTaskId: root.id, status: root.status, createdAt: root.createdAt, updatedAt: root.updatedAt,
        finalResult: root.result, tasks: views,
        budget: views.reduce((sum, task) => sum + task.budget.used, 0),
        budgetLimit: normalizeBudgetLimit(budgetRecord ? budgetRecord.limit : this.defaultTreeBudget),
        budgetSource: budgetRecord ? 'override' : 'default',
        failed: views.filter(task => task.status === 'failed').length,
        blocked: views.filter(task => task.status === 'blocked').length,
      }
    })
    return {
      revision: this.revision,
      trees,
      treeCount,
      bindings: [...this.domain.table('mode_bindings').entries()]
        .filter(([, binding]) => !scoped || binding.sessionId === sessionId)
        .map(([, binding]) => clone(binding)),
      settings: this.settingsView(),
      capabilities: { dynamicOrganization: true, nativeSubagents: true },
      recovery: { batches: this.recoveredBatches ?? [], interrupted: this.interruptedOnStart ?? [] },
    }
  }

  snapshot(sessionId, window, signal) {
    const invocation = invocationWindow(window, signal)
    invocation.signal?.throwIfAborted()
    return this.currentSnapshot(sessionId, invocation.window)
  }

  async *watch(sessionId, window, signal) {
    const invocation = invocationWindow(window, signal)
    const queue = new SnapshotQueue(this, sessionId, boardWindowOf(invocation.window), invocation.signal)
    try {
      yield this.currentSnapshot(sessionId, queue.window)
      yield *queue
    } finally { queue.close() }
  }

  stateChanged() {
    if (this.closed) return
    this.revision += 1
    this.schedulePublish()
  }

  /** Coalesce a burst of scheduler events into one publication. */
  schedulePublish() {
    if (this.closed || this.publishTimer) return
    this.publishTimer = setTimeout(() => {
      this.publishTimer = undefined
      this.publish()
    }, PUBLISH_DEBOUNCE_MS)
    this.publishTimer.unref?.()
  }

  /**
   * Route resolutions and cold session reads are not urgent: one slow trailing
   * publication carries a whole burst instead of one full snapshot per read.
   */
  scheduleModelPublish() {
    if (this.closed || this.modelPublishTimer) return
    this.modelPublishTimer = setTimeout(() => {
      this.modelPublishTimer = undefined
      if (this.closed) return
      this.revision += 1
      this.publish()
    }, MODEL_PUBLISH_DEBOUNCE_MS)
    this.modelPublishTimer.unref?.()
  }

  /** Build one snapshot per distinct watcher scope and hand it to that watcher. */
  publish() {
    if (this.closed) return
    const revision = this.revision
    void this.domain.global.set({ revision }).catch(error => this.logError('revision', error))
    const cache = new Map()
    const build = (sessionId, window) => {
      const key = boardWindowKey(sessionId, window)
      if (!cache.has(key)) cache.set(key, this.currentSnapshot(sessionId, window))
      return cache.get(key)
    }
    for (const watcher of [...this.watchers]) {
      try {
        watcher.push(build(watcher.sessionId, watcher.window))
      } catch (error) {
        this.logError('publish', error)
      }
    }
  }

  async resolveParentAgent(task, signal) {
    signal?.throwIfAborted()
    const parentTask = task.parentId
      ? await this.scheduler.getTask(task.parentId).catch(() => null)
      : null
    const execution = parentTask?.executionId ? this.executionById.get(parentTask.executionId) : null
    const bound = execution?.activation ? this.hostCtx.agents.get(execution.childId) : null
    if (bound) return bound
    if (parentTask?.status === 'running' && parentTask.executionId) {
      return this.waitForParentAgent(parentTask.id, parentTask.executionId, signal)
    }
    // A parent that is queued to start admits its children as soon as its own
    // native Agent exists. Starting a child first could only fail. The root
    // Boss container never executes; its live Agent is the user's own Session.
    if (parentTask && !parentTask.container && !terminal.has(parentTask.status) && !parentTask.paused && !parentTask.result) {
      return this.waitForParentStart(parentTask.id, signal)
    }
    const currentNativeId = parentTask
      ? [...parentTask.progressReports].reverse().find(report => report.data?.kind === 'native_execution')?.data?.childId
      : undefined
    const current = this.hostCtx.agents.get(currentNativeId ?? task.metadata?.parentAgentId)
    if (current) return current
    throw new Error(`Parent Agent for ${task.id} is not live; escalate for replanning`)
  }

  /** A child never starts before its parent: wait until the parent's own execution is live. */
  waitForParentStart(parentTaskId, signal) {
    signal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      let done = false
      const finish = (fn, value) => {
        if (done) return
        done = true
        cleanup()
        fn(value)
      }
      const check = async () => {
        try {
          const parent = await this.scheduler.getTask(parentTaskId).catch(() => null)
          if (!parent || terminal.has(parent.status)) {
            finish(reject, new Error(`Parent task ${parentTaskId} ended (${parent?.status ?? 'missing'}) before admitting the child`))
            return
          }
          if (parent.status !== 'running' || !parent.executionId) return
          const execution = this.executionById.get(parent.executionId)
          const agent = execution?.activation ? this.hostCtx.agents.get(execution.childId) : null
          if (agent) {
            finish(resolve, agent)
            return
          }
          // Running but not published yet: the execution waiter owns the rest.
          finish(() => this.waitForParentAgent(parentTaskId, parent.executionId, signal).then(resolve, reject))
        } catch (error) {
          finish(reject, error)
        }
      }
      const cleanup = () => {
        unsubscribe()
        this.executionListeners.delete(closed)
        signal?.removeEventListener('abort', abort)
      }
      const closed = record => { if (record?.closed) finish(reject, new Error(`Parent task ${parentTaskId} is unavailable because Mega is closing`)) }
      const abort = () => finish(reject, signal?.reason ?? new Error('Parent admission cancelled'))
      const unsubscribe = this.scheduler.onEvent(event => { if (event.taskId === parentTaskId) void check() })
      this.executionListeners.add(closed)
      signal?.addEventListener('abort', abort, { once: true })
      // The task lookup above is asynchronous, so check once more after subscribing.
      void check()
    })
  }

  waitForParentAgent(taskId, executionId, signal) {
    signal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      const listener = record => {
        if (record?.closed) {
          cleanup()
          reject(new Error(`Parent execution ${executionId} is unavailable because Mega is closing`))
          return
        }
        if (!record || record.taskId !== taskId || record.executionId !== executionId) return
        if (record.ended) {
          cleanup()
          reject(new Error(`Parent execution ${executionId} ended before admitting the child`))
          return
        }
        const agent = this.hostCtx.agents.get(record.childId)
        if (!record.activation || !agent) return
        cleanup()
        resolve(agent)
      }
      const cleanup = () => {
        this.executionListeners.delete(listener)
        signal?.removeEventListener('abort', abort)
      }
      const abort = () => {
        cleanup()
        reject(signal.reason ?? new Error('Parent admission cancelled'))
      }
      this.executionListeners.add(listener)
      signal?.addEventListener('abort', abort, { once: true })
      // The parent task lookup above is asynchronous. Check the last event as
      // well as the live map so a bind/end racing that read cannot be missed.
      const current = this.executionById.get(executionId) ?? this.executionHistory.get(executionId)
      if (current) listener(current)
    })
  }

  bindExecution(record) {
    this.executionById.set(record.executionId, record)
    this.executionHistory.set(record.executionId, record)
    this.taskByAgent.set(record.childId, record.taskId)
    for (const listener of this.executionListeners) listener(record)
    void this.scheduler.recordProgress(record.taskId, {
      id: `native:${record.executionId}`,
      summary: 'Native Subagent execution published',
      data: { kind: 'native_execution', childId: record.childId, parentAgentId: record.parent?.id ?? null, ...record.roleModel ? { roleModel: record.roleModel } : {} },
      evidence: [], artifacts: [],
    }, {
      commandId: `native:${record.executionId}:published`, executionId: record.executionId,
    }).then(() => this.stateChanged()).catch(error => this.logError('bind_execution', error))
  }

  unbindExecution(executionId) {
    const record = this.executionById.get(executionId)
    this.executionById.delete(executionId)
    if (record) this.executionHistory.set(executionId, { ...record, ended: true })
    if (record && !record.activation) this.taskByAgent.delete(record.childId)
    for (const listener of this.executionListeners) listener({ ...record, ended: true })
    this.stateChanged()
  }

  async prepareAgent(agent) {
    if (!await this.isMegaAgent(agent)) return
    this.installAgentPrompt(agent)
    this.restrictMegaTools(agent)
  }

  restrictMegaTools(agent) {
    if (this.toolRestrictions.has(agent.id)) return
    const unrelated = ['subagent', 'subagent_fork', 'workflow', 'spawn_teammate']
      .filter(name => agent.ctx.tools.get(name) !== undefined)
    if (unrelated.length === 0) return
    const disposer = agent.ctx.tools.restrict({ deny: unrelated })
    this.toolRestrictions.set(agent.id, disposer)
    agent.ctx.effect(() => disposer, 'mega: scoped tool restriction')
    this.hostCtx.effect(() => () => {
      this.toolRestrictions.delete(agent.id)
      disposer()
    }, 'mega: tool restriction owner')
  }

  installAgentPrompt(agent) {
    if (this.promptDisposers.has(agent.id)) return
    const systemPrompt = agent.ctx.get('systemPrompt') ?? this.hostCtx.get('systemPrompt')
    if (!systemPrompt) return
    const role = agent.session.header.origin === 'subagent'
      ? (agent.session.header.delegationDepth === 1 ? 'Admin' : 'Worker')
      : 'Boss'
    const responsibility = role === 'Boss'
      ? 'Analyze the user objective, decide whether Admins are actually needed, and use only mega_delegate for child organization. When the objective is ready to deliver, call mega_finalize with verified=true before the final response; if no children are needed, do this directly in the first turn. Keep the final response limited to what the user requested, without a separate process summary.'
      : role === 'Admin'
        ? 'Own this bounded subdomain. Use only mega_delegate when Workers are actually needed, supervise native completion notices, and report failures without concealing them. Recover a failed Worker with mega_retry while attempts remain or with a replacement mega_delegate: Mega accepts your final result only after every Worker has succeeded, and a recorded final result locks every tool.'
        : 'Execute only this bounded Worker task. Do not delegate. Use mega_report and then structured_output with complete evidence, artifacts, errors, and unresolved items.'
    const disposer = systemPrompt.section({
      name: 'mega:policy', order: 650,
      text: `You are the ${role} in a Mega dynamic organization. ${responsibility} Use mega_status for authoritative task state. When delegating, use the optional per-task model field for a user-requested child model; naming a model only in objective text does not change the route. Never use unrelated subagent/workflow/team tools for Mega work. Never claim unfinished or failed work succeeded.`,
    })
    this.promptDisposers.set(agent.id, disposer)
    agent.ctx.effect(() => disposer, 'mega: agent policy')
    // Keep a Host-owned disposer as well: plugin unload does not dispose Agents.
    this.hostCtx.effect(() => () => {
      this.promptDisposers.delete(agent.id)
      disposer()
    }, 'mega: policy owner')
  }

  async onTurnStopping({ agent, signal }) {
    if (this.closed) return
    if (agent.session.header.origin === 'subagent') {
      await this.onAdminTurnStopping(agent, signal)
      return
    }
    if (this.modeBinding(agent.id)?.executionMode !== 'mega') return
    const root = await this.rootForAgent(agent)
    if (!root) return
    const events = agent.session.snapshotEvents()
    if (terminal.has(root.status)) {
      // A finished tree still owes the user a visible outcome in this turn.
      if (root.status === 'succeeded' && hasVisibleAnswer(events, currentTurnOf(events))) return
      const answered = this.turnNudges.get(root.id) ?? 0
      if (answered >= 2) return
      this.turnNudges.set(root.id, answered + 1)
      agent.steer({
        id: `mega-${randomUUID()}`, role: 'user', source: megaSupervisionSource(),
        content: [{ type: 'text', text: root.status === 'succeeded'
          ? 'The Mega objective is finalized and verified, and the user has not seen the answer in this turn. Write the final response now, limited to what the user asked for, and call no more tools.'
          : `The Mega objective ended as ${root.status}, and the user has not seen an answer in this turn. State the outcome now, including every failure and unresolved item, and call no more tools.` }],
      })
      return
    }
    const tasks = await this.tasksForRoot(root)
    const children = tasks.filter(task => task.id !== root.id)
    if (children.some(task => task.status === 'running' || task.status === 'ready')) return
    if (children.some(task => !terminal.has(task.status) && !dependencyBlocked(task))) return
    const count = this.turnNudges.get(root.id) ?? 0
    if (count >= 2) return
    this.turnNudges.set(root.id, count + 1)
    const failed = children.filter(task => task.status === 'failed' || task.status === 'cancelled' || dependencyBlocked(task))
    const instruction = failed.length
      ? `Mega has failed/cancelled descendants: ${failed.map(task => task.id).join(', ')}. Inspect mega_status, retry/replan where allowed, and do not report overall success.`
      : 'The Mega objective is not finalized. Verify the actual outcome and call mega_finalize with verified=true only if every completion criterion is met; otherwise state the unresolved work.'
    agent.steer({
      id: `mega-${randomUUID()}`, role: 'user', source: megaSupervisionSource(),
      content: [{ type: 'text', text: instruction }],
    })
  }

  adminExecutionIsCurrent(agent, parent, current) {
    const binding = this.executionById.get(parent.executionId)
    return current?.status === 'running' && current.executionId === parent.executionId
      && binding?.childId === agent.id && Boolean(binding.activation)
  }

  /** Wait for durable child state, including ready tasks without a native Activation yet. */
  async waitForAdminChildren(agent, parent, signal) {
    if (signal?.aborted || this.closed) return
    let gate = Promise.withResolvers()
    const notify = () => {
      const current = gate
      gate = Promise.withResolvers()
      current.resolve()
    }
    const unsubscribe = this.scheduler.onEvent(event => {
      if (event.sessionId === parent.sessionId) notify()
    })
    const closed = record => { if (record?.closed) notify() }
    const renewed = () => notify()
    this.executionListeners.add(closed)
    this.renewalWaiters.set(parent.id, new Set([...(this.renewalWaiters.get(parent.id) ?? []), renewed]))
    signal?.addEventListener('abort', notify, { once: true })
    try {
      while (!signal?.aborted && !this.closed) {
        // Capture the gate before reading: an event before, during, or after the
        // durable read can only cause an immediate recheck, never a lost wake.
        const waiting = gate.promise
        const tasks = await this.scheduler.listTasks({ sessionId: parent.sessionId })
        const current = tasks.find(task => task.id === parent.id)
        if (!this.adminExecutionIsCurrent(agent, parent, current)) return
        // Paused children stay unsettled in the scheduler, so a released barrier
        // would let the Admin finish and leave them without a live native parent.
        const busy = tasks.some(task => task.parentId === parent.id && !childSettled(task))
        if (!busy) return
        // A child that renewed its lease needs the Admin now, not when every
        // child settles. Its notice is already in the inbox and resumes the turn.
        if (this.renewalNotices.get(parent.id)) {
          this.renewalNotices.delete(parent.id)
          return
        }
        // The Admin's own deadline notice is in the inbox too, and it is the
        // only way the Admin can renew its lease.
        if (this.deadlineNotices.delete(parent.id)) return
        await waiting
      }
    } finally {
      this.deadlineNotices.delete(parent.id)
      unsubscribe()
      this.executionListeners.delete(closed)
      const waiters = this.renewalWaiters.get(parent.id)
      waiters?.delete(renewed)
      if (waiters?.size === 0) this.renewalWaiters.delete(parent.id)
      signal?.removeEventListener('abort', notify)
    }
  }

  /** Native completion notices suffice when they target this exact Admin generation. */
  async adminChildrenNeedSteer(agent, parent) {
    const tasks = await this.scheduler.listTasks({ sessionId: parent.sessionId })
    const current = tasks.find(task => task.id === parent.id)
    if (!this.adminExecutionIsCurrent(agent, parent, current)) return false
    return tasks.some(task => {
      if (task.parentId !== parent.id) return false
      const native = [...task.progressReports ?? []].reverse().find(report => report.data?.kind === 'native_execution')
      if (!native) return true
      const execution = this.executionHistory.get(native.executionId)
      return !execution?.activation || execution.parent?.id !== agent.id
    })
  }

  async onAdminTurnStopping(agent, signal) {
    if (signal?.aborted || this.closed) return
    const current = await this.taskForAgent(agent)
    if (!current || current.role !== 'admin' || current.paused) return
    const all = await this.scheduler.listTasks({ sessionId: current.sessionId })
    if (!this.adminExecutionIsCurrent(agent, current, all.find(task => task.id === current.id))) return
    const children = all.filter(task => task.parentId === current.id)
    if (children.length === 0) return
    if (children.some(task => !childSettled(task))) {
      await this.waitForAdminChildren(agent, current, signal)
      if (signal?.aborted || this.closed) return
      if (!await this.adminChildrenNeedSteer(agent, current)) return
      const latest = await this.scheduler.getTask(current.id).catch(() => null)
      if (!this.adminExecutionIsCurrent(agent, current, latest)) return
      const count = this.turnNudges.get(agent.id) ?? 0
      if (count >= 3) return
      this.turnNudges.set(agent.id, count + 1)
      agent.steer({
        id: `mega-${randomUUID()}`, role: 'user', source: megaSupervisionSource(),
        content: [{ type: 'text', text: 'Mega child state changed without a native notice for this Admin. Inspect mega_status, incorporate every current Worker result, and continue supervision; do not finish before every necessary Worker succeeds.' }],
      })
      return
    }
    const failed = children.filter(task => task.status === 'failed' || task.status === 'cancelled' || dependencyBlocked(task))
    const paused = children.filter(task => task.paused)
    const latest = await this.scheduler.getTask(current.id).catch(() => null)
    if (!this.adminExecutionIsCurrent(agent, current, latest)) return
    const count = this.turnNudges.get(agent.id) ?? 0
    if (failed.length === 0 && paused.length === 0 && children.every(task => task.status === 'succeeded')) {
      // An unsealed run can still submit: recording the final result now is the
      // only step left, and a sealed run would only be told to call a locked tool.
      if (this.sealedAgents.has(agent.id) || count >= 3) return
      this.turnNudges.set(agent.id, count + 1)
      agent.steer({
        id: `mega-${randomUUID()}`, role: 'user', source: megaSupervisionSource(),
        content: [{ type: 'text', text: 'Every Worker has succeeded. Call structured_output now with the final result for this Admin task; Mega accepts it and nothing else is left to do.' }],
      })
      return
    }
    if (count >= 3) return
    this.turnNudges.set(agent.id, count + 1)
    agent.steer({
      id: `mega-${randomUUID()}`, role: 'user', source: megaSupervisionSource(),
      content: [{ type: 'text', text: paused.length
        ? `Mega child tasks are paused: ${paused.map(task => task.id).join(', ')}. Inspect mega_status and resume or replan explicitly; do not report them as completed.`
        : failed.length
          ? `Mega child failures: ${failed.map(task => task.id).join(', ')}. Use mega_status, then recover each one with mega_retry while attempts remain or with a replacement mega_delegate. Mega does not accept your final result until every Worker has succeeded; if a Worker cannot be recovered, end your turn and state exactly why.`
          : 'A Mega child needs attention. Inspect mega_status and continue supervision; do not submit a final result before every necessary Worker succeeds.' }],
    })
  }
}

function normalizeBudgetLimit(value) {
  if (value === null || value === undefined || value === '') return null
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Budget must be a positive safe integer or null for unlimited')
  return value
}

function normalizeAgentLimit(value) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error('The per-tree Agent limit must be a positive safe integer')
  }
  return value
}

function normalizeRoleSelection(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('A role model selection must be an object or null')
  const unsupported = Object.keys(value).filter(key => !['provider', 'model', 'reasoningEffort'].includes(key))
  if (unsupported.length > 0) throw new Error(`A model selection contains unsupported fields: ${unsupported.join(', ')}`)
  const { provider, model, reasoningEffort } = value
  if (typeof provider !== 'string' || provider.length === 0 || typeof model !== 'string' || model.length === 0) {
    throw new Error('A role model selection requires a non-empty provider and model')
  }
  if (reasoningEffort !== undefined && (typeof reasoningEffort !== 'string' || reasoningEffort.length === 0)) {
    throw new Error('A role reasoning effort must be a non-empty string')
  }
  return { provider, model, ...reasoningEffort === undefined ? {} : { reasoningEffort } }
}

function normalizeRoleModels(value) {
  const roles = value !== null && typeof value === 'object' ? value : {}
  return Object.fromEntries(ROLE_MODEL_ROLES.map(role => [role, normalizeRoleSelection(roles[role] ?? null)]))
}

/** A stage report is a notice, not a document: keep the parent's context small. */
function stageBrief(summary, limit = 600) {
  const text = String(summary ?? '').replace(/\s+/g, ' ').trim()
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

class SnapshotQueue {
  constructor(service, sessionId, window, signal) {
    this.service = service
    this.sessionId = sessionId
    this.window = window
    this.values = []
    this.waiter = undefined
    this.closed = false
    service.watchers.add(this)
    this.abort = () => this.close()
    signal?.addEventListener('abort', this.abort, { once: true })
    this.signal = signal
  }
  push(value) {
    if (this.closed) return
    this.values.push(value)
    this.waiter?.()
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.service.watchers.delete(this)
    this.signal?.removeEventListener('abort', this.abort)
    this.waiter?.()
  }
  async next() {
    while (!this.closed) {
      if (this.values.length > 0) return { done: false, value: this.values.shift() }
      await new Promise(resolve => { this.waiter = resolve })
      this.waiter = undefined
    }
    return { done: true, value: undefined }
  }
  [Symbol.asyncIterator]() { return this }
}
