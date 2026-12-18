import { latestTreesPerSession, orderSessionTrees, sessionTreeWindow } from '../core/board-window.js'

export { latestTreesPerSession, orderSessionTrees, sessionTreeWindow }

export const TASK_STATUSES = Object.freeze([
  'pending',
  'ready',
  'running',
  'blocked',
  'succeeded',
  'failed',
  'cancelled',
])

export const TERMINAL_STATUSES = Object.freeze(['succeeded', 'failed', 'cancelled'])

const terminal = new Set(TERMINAL_STATUSES)

/** A terminal task can no longer change, so no tree-level mutation applies to it. */
export function isTerminalTask(task) {
  return terminal.has(task?.status)
}

/** Semantic tone per raw status, shared by status badges, dots and the overview strip. */
export const STATUS_TONES = Object.freeze({
  pending: 'idle',
  ready: 'brand',
  running: 'brand',
  blocked: 'warn',
  succeeded: 'success',
  failed: 'error',
  cancelled: 'idle',
})

/** Presentation states that are still waiting map to the neutral pending tone. */
export function statusTone(presentation) {
  return ['waitingChildren', 'awaitingFinalize', 'paused'].includes(presentation) ? 'pending' : presentation
}
const finite = value => typeof value === 'number' && Number.isFinite(value)
const nonNegative = value => finite(value) && value >= 0 ? value : 0

export function rootTask(tree) {
  return tree?.tasks?.find(task => task.id === tree.rootTaskId)
    ?? tree?.tasks?.find(task => task.parentId === null)
    ?? null
}

export function filterArchivedTrees(snapshot, archivedSessionIds = []) {
  if (!snapshot) return snapshot
  const archived = new Set(archivedSessionIds)
  return {
    ...snapshot,
    trees: (snapshot.trees ?? []).filter(tree => !archived.has(tree.bossSessionId)),
  }
}

/**
 * Whether a Session belongs to a tree: the Boss Session itself, or the Session
 * of one task's latest native child. An unknown Session belongs to no tree.
 */
export function treeContainsSession(tree, sessionId) {
  if (!tree || typeof sessionId !== 'string' || sessionId.length === 0) return false
  return tree.bossSessionId === sessionId
    || (tree.tasks ?? []).some(task => task.executionEntityId === sessionId)
}

/** The one task whose Agent a Session shows, or null when the Session is not in the tree. */
export function taskForSession(tree, sessionId) {
  if (!treeContainsSession(tree, sessionId)) return null
  if (tree.bossSessionId === sessionId) return rootTask(tree)
  return tree.tasks.find(task => task.executionEntityId === sessionId) ?? null
}

export function treesForSession(snapshot, sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return []
  return orderSessionTrees((snapshot?.trees ?? []).filter(tree => treeContainsSession(tree, sessionId)))
}

/** The Session board reveals three older Boss objectives per request. */
export const HISTORY_PAGE = 3

/** Expansion state belongs to one conversation/root pair and resets otherwise. */
export function historyScopeKey(sessionId, rootSessionId) {
  return `${sessionId ?? ''}\u0000${rootSessionId ?? ''}`
}

export function revealedHistoryCount(state, scope) {
  return state?.scope === scope && Number.isSafeInteger(state.revealed) && state.revealed > 0
    ? state.revealed
    : 0
}

export function revealHistoryPage(state, scope, page = HISTORY_PAGE) {
  const current = revealedHistoryCount(state, scope)
  return { scope, revealed: current + (Number.isSafeInteger(page) && page > 0 ? page : HISTORY_PAGE) }
}

/**
 * The Boss root Session a Session belongs to, read from DSH's own lineage: a
 * retained address, a loaded parent catalog, or a listed subagent header. A
 * Session without that evidence is its own root, so Mega is asked for exactly
 * the scope its contract names; tree membership is then verified against the
 * authoritative tasks rather than trusted from the lineage.
 */
export function rootSessionOf(sessions, sessionId, maxDepth = 16) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return sessionId
  const seen = new Set()
  let current = sessionId
  for (let depth = 0; depth < maxDepth; depth += 1) {
    if (seen.has(current)) break
    seen.add(current)
    const parent = sessions?.subagentAddress?.(current)?.parentSessionId
    if (typeof parent !== 'string' || parent.length === 0 || parent === current) break
    current = parent
  }
  return current
}

/**
 * What opening one task's conversation needs: the Boss Session itself, or the
 * native child's durable direct-parent address. The Session Controller's own
 * address wins; a child it has not discovered yet is addressed from Mega's
 * task graph, and every Mega child is a continuable native spawn.
 */
export function conversationTarget(tree, task, sessions = null) {
  if (!tree || !task) return null
  if (task.role === 'boss') return bossSessionTarget(tree)
  const childSessionId = task.executionEntityId
  if (typeof childSessionId !== 'string' || childSessionId.length === 0) return null
  const known = sessions?.subagentAddress?.(childSessionId)
  if (known) return known
  const parentTask = (tree.tasks ?? []).find(candidate => candidate.id === task.parentId)
  if (!parentTask) return null
  const parentSessionId = parentTask.role === 'boss' ? tree.bossSessionId : parentTask.executionEntityId
  if (typeof parentSessionId !== 'string' || parentSessionId.length === 0) return null
  return { parentSessionId, childSessionId, mode: 'continuable' }
}

/** The Session one conversation target opens, whatever shape the target has. */
export function targetSessionId(target) {
  if (typeof target === 'string') return target
  return typeof target?.childSessionId === 'string' ? target.childSessionId : null
}

/**
 * The selection a Session's own conversation links to, or null while it is
 * already linked. A conversation change therefore selects that Agent's node.
 */
export function sessionLink(tree, sessionId, linkedSessionId) {
  const task = taskForSession(tree, sessionId)
  if (!task || linkedSessionId === sessionId) return null
  return { treeId: tree.id, taskId: task.id }
}

export function isMegaSession(snapshot, sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return false
  return (snapshot?.bindings ?? []).some(binding => binding.sessionId === sessionId && binding.executionMode === 'mega')
}

export function bossSessionTarget(tree) {
  return typeof tree?.bossSessionId === 'string' && tree.bossSessionId.length > 0 ? tree.bossSessionId : null
}

export function resolveTree(snapshot, preferredId) {
  const trees = snapshot?.trees ?? []
  return trees.find(tree => tree.id === preferredId) ?? trees[0] ?? null
}

export function resolveTask(tree, preferredId) {
  return tree?.tasks?.find(task => task.id === preferredId) ?? rootTask(tree)
}

export function compareTasks(left, right) {
  const priority = (right.priority ?? 0) - (left.priority ?? 0)
  if (priority) return priority
  const leftOrder = finite(left.metadata?.order) ? left.metadata.order : 0
  const rightOrder = finite(right.metadata?.order) ? right.metadata.order : 0
  if (leftOrder !== rightOrder) return leftOrder - rightOrder
  const created = (left.createdAt ?? 0) - (right.createdAt ?? 0)
  if (created) return created
  return String(left.id).localeCompare(String(right.id))
}

/**
 * Flatten the authoritative parent/child graph for a robust, cycle-safe tree
 * view. Orphans and malformed cycles remain visible instead of disappearing.
 *
 * Each row also carries the connector layout a visible tree needs:
 * `guides[i]` tells whether the ancestor at level `i` has following siblings
 * (its vertical line continues), and `last` tells whether this node is the
 * final child of its parent (its elbow stops at the node).
 */
export function organizationRows(tasks = []) {
  const byId = new Map(tasks.map(task => [task.id, task]))
  const children = new Map(tasks.map(task => [task.id, []]))
  const roots = []
  for (const task of tasks) {
    if (task.parentId && byId.has(task.parentId) && task.parentId !== task.id) {
      children.get(task.parentId).push(task)
    } else {
      roots.push(task)
    }
  }
  for (const list of children.values()) list.sort(compareTasks)
  // The real Boss root leads; an orphan or a detached task never precedes it.
  roots.sort((left, right) => Number(Boolean(left.parentId)) - Number(Boolean(right.parentId)) || compareTasks(left, right))

  const rows = []
  const visited = new Set()
  const visit = (task, depth, ancestry, guides, last) => {
    if (visited.has(task.id)) return
    visited.add(task.id)
    const cyclic = ancestry.has(task.id) || task.parentId === task.id
    const nextAncestry = new Set(ancestry).add(task.id)
    const directChildren = children.get(task.id) ?? []
    rows.push({
      task,
      depth,
      cyclic,
      hasChildren: directChildren.length > 0 || (task.childIds?.length ?? 0) > 0,
      guides,
      last,
    })
    if (cyclic) return
    directChildren.forEach((child, index) => {
      if (nextAncestry.has(child.id)) {
        const ancestor = rows.find(row => row.task.id === child.id)
        if (ancestor) ancestor.cyclic = true
      } else {
        visit(
          child,
          depth + 1,
          nextAncestry,
          [...guides, !last],
          index === directChildren.length - 1,
        )
      }
    })
  }
  for (const task of roots) visit(task, 0, new Set(), [], true)
  // A cycle has no root, so explicitly retain every otherwise unreachable task.
  for (const task of [...tasks].sort(compareTasks)) visit(task, 0, new Set(), [], true)
  return rows
}

export const ORG_ROLES = Object.freeze(['boss', 'admin', 'worker'])

/**
 * Nest the authoritative parent/child graph for the compact chart. A cycle is
 * cut at the first repeated ancestor (and that ancestor is flagged), while an
 * orphan stays visible as an extra root instead of disappearing.
 */
export function organizationTree(tasks = []) {
  const byId = new Map(tasks.map(task => [task.id, task]))
  const children = new Map(tasks.map(task => [task.id, []]))
  const roots = []
  for (const task of tasks) {
    if (task.parentId && byId.has(task.parentId) && task.parentId !== task.id) {
      children.get(task.parentId).push(task)
    } else {
      roots.push(task)
    }
  }
  for (const list of children.values()) list.sort(compareTasks)
  // The real Boss root leads; an orphan or a detached task never precedes it.
  roots.sort((left, right) => Number(Boolean(left.parentId)) - Number(Boolean(right.parentId)) || compareTasks(left, right))

  const nodes = new Map()
  const visited = new Set()
  const build = (task, ancestry) => {
    visited.add(task.id)
    const cyclic = ancestry.has(task.id) || task.parentId === task.id
    const nextAncestry = new Set(ancestry).add(task.id)
    const node = {
      task,
      cyclic,
      orphan: Boolean(task.parentId) && !byId.has(task.parentId),
      children: [],
    }
    nodes.set(task.id, node)
    if (!cyclic) {
      for (const child of children.get(task.id) ?? []) {
        if (nextAncestry.has(child.id)) {
          const ancestor = nodes.get(child.id)
          if (ancestor) ancestor.cyclic = true
          continue
        }
        node.children.push(build(child, nextAncestry))
      }
    }
    return node
  }
  const result = roots.map(task => build(task, new Set()))
  // A cycle has no root, so explicitly retain every otherwise unreachable task.
  for (const task of [...tasks].sort(compareTasks)) {
    if (!visited.has(task.id)) result.push(build(task, new Set()))
  }
  return result
}

/** Role counts and authoritative depth span for the organization tree legend. */
export function organizationSummary(tasks = []) {
  const counts = new Map()
  let maxDepth = 0
  for (const task of tasks) {
    counts.set(task.role, (counts.get(task.role) ?? 0) + 1)
    if (finite(task.depth) && task.depth > maxDepth) maxDepth = task.depth
  }
  const roles = [...counts.entries()]
    .sort(([left], [right]) => {
      const leftIndex = ORG_ROLES.indexOf(left)
      const rightIndex = ORG_ROLES.indexOf(right)
      if (leftIndex === -1 && rightIndex === -1) return String(left).localeCompare(String(right))
      if (leftIndex === -1) return 1
      if (rightIndex === -1) return -1
      return leftIndex - rightIndex
    })
    .map(([role, count]) => ({ role, count }))
  return { total: tasks.length, levels: tasks.length ? maxDepth + 1 : 0, roles }
}

const BRIEF_ELLIPSIS = '…'

/** Collapse whitespace so a dense view can show one compact line. */
export function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

/**
 * Dense board views show only a bounded brief; the full authoritative text
 * stays available in the task details. Slicing is code-point safe.
 */
export function briefText(value, limit = 140) {
  const text = normalizeText(value)
  const size = Number.isInteger(limit) && limit > 1 ? limit : 140
  const points = Array.from(text)
  if (points.length <= size) return text
  return `${points.slice(0, size - 1).join('').trimEnd()}${BRIEF_ELLIPSIS}`
}

/** True when a text is long enough that a dense view must collapse it. */
export function isLongText(value, limit = 140) {
  const size = Number.isInteger(limit) && limit > 1 ? limit : 140
  return Array.from(typeof value === 'string' ? value.trim() : '').length > size
}

/** The Host-projected latest progress summary, whitespace-normalized. */
export function progressText(task) {
  return normalizeText(task?.progress)
}

export function progressBrief(task, limit = 140) {
  return briefText(task?.progress, limit)
}

export function groupTasksByStatus(tasks = []) {
  const groups = Object.fromEntries(TASK_STATUSES.map(status => [status, []]))
  for (const task of [...tasks].sort(compareTasks)) {
    if (groups[task.status]) groups[task.status].push(task)
  }
  return groups
}

export function taskBudget(task) {
  const used = nonNegative(task?.budget?.used)
  const reserved = nonNegative(task?.budget?.reserved)
  const limit = finite(task?.budget?.limit) && task.budget.limit >= 0 ? task.budget.limit : null
  const ratio = limit === null ? null : limit === 0 ? (used > 0 ? Infinity : 0) : used / limit
  const overrun = task?.budget?.overrun ?? null
  const state = overrun
    ? 'exceeded'
    : limit === null
      ? 'unbounded'
      : used > limit || limit === 0 && used > 0
        ? 'exceeded'
        : used === limit
          ? 'exhausted'
          : ratio >= 0.8
            ? 'warning'
            : 'normal'
  return {
    used,
    reserved,
    reserve: nonNegative(task?.budget?.reserve),
    limit,
    ratio,
    state,
    overrun,
    unit: task?.budget?.unit ?? 'tokens',
  }
}

export function summarizeTree(tree) {
  const tasks = tree?.tasks ?? []
  const counts = Object.fromEntries(TASK_STATUSES.map(status => [status, 0]))
  let calculatedUsed = 0
  let reserved = 0
  let budgetAlerts = 0
  for (const task of tasks) {
    if (task.status in counts) counts[task.status] += 1
    const budget = taskBudget(task)
    calculatedUsed += budget.used
    reserved += budget.reserved
    if (['warning', 'exhausted', 'exceeded'].includes(budget.state)) budgetAlerts += 1
  }
  return {
    counts,
    total: tasks.length,
    used: finite(tree?.budget) ? tree.budget : calculatedUsed,
    reserved,
    limit: finite(tree?.budgetLimit) && tree.budgetLimit >= 0 ? tree.budgetLimit : null,
    budgetSource: tree?.budgetSource === 'override' ? 'override' : 'default',
    budgetAlerts,
    failed: tree?.failed ?? counts.failed,
    blocked: tree?.blocked ?? counts.blocked,
  }
}

/** Empty (or null) means unlimited; configured budgets are positive safe integers. */
export function parseBudgetInput(input) {
  if (input === null || input === undefined) return { ok: true, value: null }
  if (typeof input === 'string') {
    const value = input.trim()
    if (!value) return { ok: true, value: null }
    if (!/^\d+$/.test(value)) return { ok: false, error: 'invalid_budget' }
    const parsed = Number(value)
    return Number.isSafeInteger(parsed) && parsed > 0
      ? { ok: true, value: parsed }
      : { ok: false, error: 'invalid_budget' }
  }
  return typeof input === 'number' && Number.isSafeInteger(input) && input > 0
    ? { ok: true, value: input }
    : { ok: false, error: 'invalid_budget' }
}

/** An absent override inherits the default; an override may explicitly be unlimited. */
export function budgetOverrideRequest({ commandId, sessionId, treeId, mode, limit = null }) {
  const scope = treeId ? { treeId } : { sessionId }
  if (mode === 'inherit') return { type: 'clear_tree_budget', commandId, ...scope }
  return {
    type: 'set_tree_budget',
    commandId,
    ...scope,
    limit: mode === 'unlimited' ? null : limit,
  }
}

/** The per-tree Agent ceiling is always a positive safe integer: empty is invalid. */
export function parseAgentLimitInput(input) {
  const parsed = parseBudgetInput(input)
  return parsed.ok && parsed.value !== null ? parsed : { ok: false, error: 'invalid_agent_limit' }
}

export const ROLE_MODEL_ROLES = Object.freeze(['boss', 'admin', 'worker'])

/**
 * One role-default request. `inherit` clears the role default; `custom` needs a
 * complete route, and an omitted effort follows the model's own default.
 */
export function roleModelRequest({ commandId, role, mode, provider, model, reasoningEffort }) {
  if (mode === 'inherit') return { ok: true, value: { type: 'set_role_model', commandId, role, selection: null } }
  if (!ROLE_MODEL_ROLES.includes(role)) return { ok: false, error: 'invalid_role' }
  if (typeof provider !== 'string' || !provider || typeof model !== 'string' || !model) {
    return { ok: false, error: 'model_required' }
  }
  return {
    ok: true,
    value: {
      type: 'set_role_model',
      commandId,
      role,
      selection: {
        provider,
        model,
        ...reasoningEffort ? { reasoningEffort } : {},
      },
    },
  }
}

/** `provider/model · effort` for a saved or applied role selection. */
export function roleModelLabel(selection) {
  if (!selection?.provider || !selection?.model) return null
  return selection.reasoningEffort
    ? `${selection.provider}/${selection.model} · ${selection.reasoningEffort}`
    : `${selection.provider}/${selection.model}`
}

const routeOf = value => typeof value?.provider === 'string' && value.provider.length > 0
  && typeof value?.model === 'string' && value.model.length > 0 ? value : null
const sameRoute = (left, right) => left.provider === right.provider && left.model === right.model

/**
 * What one task's model line shows. The route the native Session actually
 * used wins; Mega's selected route is the honest fallback until a real one
 * exists, and a child without either one inherits its parent.
 *
 * `kind` is `actual`, `selected`, `inherit` (a child with no route yet), or
 * `unknown` (the Boss Session's own route is not readable). `mismatch` marks a
 * real route that differs from the route Mega selected for that execution;
 * a differently resolved reasoning effort is not a mismatch.
 */
export function taskModelView(task) {
  const actual = routeOf(task?.actualModel)
  const selected = routeOf(task?.roleModel)
  if (actual) {
    return {
      kind: 'actual',
      selection: actual,
      label: roleModelLabel(actual),
      short: actual.reasoningEffort ? `${actual.model} · ${actual.reasoningEffort}` : actual.model,
      mismatch: Boolean(selected) && !sameRoute(actual, selected),
    }
  }
  if (selected) {
    return {
      kind: 'selected',
      selection: selected,
      label: roleModelLabel(selected),
      short: selected.reasoningEffort ? `${selected.model} · ${selected.reasoningEffort}` : selected.model,
      mismatch: false,
    }
  }
  return { kind: task?.role === 'boss' ? 'unknown' : 'inherit', selection: null, label: null, short: null, mismatch: false }
}

export function catalogGroups(catalog) {
  return Array.isArray(catalog?.groups) ? catalog.groups : []
}

export function catalogModels(catalog, provider) {
  return catalogGroups(catalog).find(group => group.id === provider)?.models ?? []
}

export function catalogEfforts(catalog, provider, model) {
  return catalogModels(catalog, provider).find(entry => entry.id === model)?.reasoning?.efforts ?? []
}

export function budgetAlertTasks(tasks = []) {
  return tasks.filter(task => {
    const budget = taskBudget(task)
    return ['warning', 'exhausted', 'exceeded'].includes(budget.state)
      || (task.blockedReasons ?? []).some(reason => reason.type === 'budget' || reason.reason === 'budget_exhausted')
  })
}

export function dependencyViews(task, tasks = []) {
  const byId = new Map(tasks.map(candidate => [candidate.id, candidate]))
  return (task?.dependsOn ?? []).map(id => ({ id, task: byId.get(id) ?? null }))
}

export function displayStatus(task) {
  if (!task) return 'pending'
  if (task.paused && !terminal.has(task.status)) return 'paused'
  if (task.status !== 'pending') return task.status
  const reason = task.blockedReasons?.find(item => item.type === 'children')?.reason
  if (reason === 'awaiting_finalize') return 'awaitingFinalize'
  if (reason === 'children_incomplete' || task.childIds?.length > 0) return 'waitingChildren'
  return 'pending'
}

export function actionableBlockedReasons(task) {
  const reasons = task?.blockedReasons ?? []
  if (task?.status === 'pending' && reasons.every(reason => reason.type === 'children')) return []
  return reasons
}

export function canAction(task, type) {
  if (type === 'start') return true
  if (!task) return false
  if (type === 'pause') return !terminal.has(task.status) && !task.paused
  if (type === 'resume') return !terminal.has(task.status) && Boolean(task.paused)
  if (type === 'cancel') return !terminal.has(task.status)
  if (type === 'reassign') return !terminal.has(task.status) && task.status !== 'running'
  if (type === 'retry') {
    const attemptsRemain = (task.attempt ?? 0) < (task.retry?.maxAttempts ?? 0)
    const validStatus = ['failed', 'pending', 'ready'].includes(task.status)
      || task.status === 'running' && task.nativeActivity === 'running'
    return !task.container && attemptsRemain && validStatus
  }
  return false
}

export function taskActionRequest({
  type,
  commandId,
  task,
  recursive = false,
  reason,
  assigneeId,
}) {
  const request = { type, commandId }
  if (type === 'start') return request
  request.taskId = task.id
  request.expectedRevision = task.revision
  if (['pause', 'resume', 'cancel'].includes(type)) request.recursive = Boolean(recursive)
  if (reason?.trim() && ['pause', 'cancel', 'retry'].includes(type)) request.reason = reason.trim()
  if (assigneeId?.trim() && ['reassign', 'retry'].includes(type)) request.assigneeId = assigneeId.trim()
  return request
}

export function parseAdminForm({ objective, input, completionCriteria }) {
  if (!objective?.trim()) return { ok: false, error: 'objective_required' }
  let parsedInput = null
  if (input?.trim()) {
    try {
      parsedInput = JSON.parse(input)
    } catch {
      return { ok: false, error: 'invalid_input_json' }
    }
  }
  return {
    ok: true,
    value: {
      objective: objective.trim(),
      input: parsedInput,
      completionCriteria: (completionCriteria ?? '')
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean),
    },
  }
}

export function adminActionRequest({ commandId, tree, form }) {
  const root = rootTask(tree)
  return {
    type: 'add_task',
    commandId,
    parentId: tree.rootTaskId,
    expectedRevision: root.revision,
    objective: form.objective,
    input: form.input,
    completionCriteria: form.completionCriteria,
  }
}

export function deliveryArtifacts(tree) {
  const root = rootTask(tree)
  const candidates = [
    ...(root?.artifacts ?? []),
    ...(tree?.finalResult?.artifacts ?? []),
  ]
  const seen = new Set()
  return candidates.filter((artifact, index) => {
    const key = `${artifact.id ?? index}\0${artifact.uri ?? ''}\0${artifact.name ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function recentEvents(task, limit = 100) {
  return [...(task?.events ?? [])]
    .sort((left, right) => (right.sequence ?? 0) - (left.sequence ?? 0) || (right.at ?? 0) - (left.at ?? 0))
    .slice(0, limit)
}

export function stringifyValue(value) {
  if (typeof value === 'string') return value
  if (value === undefined) return '—'
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return String(value)
  }
}

export function safeHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null
}

export function errorMessage(error) {
  if (error === null || error === undefined) return ''
  if (typeof error === 'string') return error
  const message = error.message ?? error.error?.message
  const issues = error.details?.issues
  if (issues?.length) return `${message ?? 'Remote request failed'}: ${stringifyValue(issues)}`
  return message ?? stringifyValue(error)
}

/**
 * A page keeps running the client bundle it loaded. After the Host contract or
 * the bundle changes, that older code is rejected with argument errors on every
 * call, so reconnecting can never recover it; only a page refresh can.
 */
const STALE_CLIENT_ERROR = /arguments-invalid|do not match the descriptor|boundary validation|business argument/i

export function isStaleClientError(message) {
  return typeof message === 'string' && STALE_CLIENT_ERROR.test(message)
}
