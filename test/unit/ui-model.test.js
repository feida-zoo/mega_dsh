import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TASK_STATUSES,
  actionableBlockedReasons,
  adminActionRequest,
  briefText,
  budgetAlertTasks,
  budgetOverrideRequest,
  bossSessionTarget,
  canAction,
  catalogEfforts,
  catalogGroups,
  catalogModels,
  conversationTarget,
  deliveryArtifacts,
  dependencyViews,
  displayStatus,
  errorMessage,
  filterArchivedTrees,
  groupTasksByStatus,
  historyScopeKey,
  isLongText,
  isMegaSession,
  latestTreesPerSession,
  orderSessionTrees,
  organizationRows,
  organizationSummary,
  organizationTree,
  parseAdminForm,
  parseBudgetInput,
  progressBrief,
  recentEvents,
  resolveTask,
  resolveTree,
  revealHistoryPage,
  revealedHistoryCount,
  roleModelLabel,
  roleModelRequest,
  rootSessionOf,
  rootTask,
  safeHttpUrl,
  sessionLink,
  sessionTreeWindow,
  stringifyValue,
  summarizeTree,
  targetSessionId,
  taskActionRequest,
  taskBudget,
  taskForSession,
  taskModelView,
  treesForSession,
} from '../../src/ui/model.js'

function makeTask(id, extra = {}) {
  return {
    id,
    sessionId: 'boss-session',
    bossSessionId: 'boss-session',
    parentId: null,
    childIds: [],
    dependsOn: [],
    role: 'worker',
    container: false,
    objective: `Objective ${id}`,
    status: 'pending',
    priority: 0,
    attempt: 0,
    retry: { maxAttempts: 3 },
    budget: { used: 0, reserved: 0, reserve: 0, limit: null, unit: 'tokens' },
    progressReports: [],
    artifacts: [],
    events: [],
    metadata: {},
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    nativeActivity: 'inactive',
    paused: false,
    ...extra,
  }
}

function makeTree(tasks, extra = {}) {
  return {
    id: 'root',
    rootTaskId: 'root',
    bossSessionId: 'boss-session',
    title: 'Root',
    status: 'running',
    tasks,
    budget: tasks.reduce((sum, task) => sum + task.budget.used, 0),
    failed: tasks.filter(task => task.status === 'failed').length,
    blocked: tasks.filter(task => task.status === 'blocked').length,
    finalResult: null,
    ...extra,
  }
}

test('tree and task selection preserves a valid multi-tree selection and falls back safely', () => {
  const first = makeTree([makeTask('root', { role: 'boss', container: true })])
  const second = makeTree([makeTask('second-root', { role: 'boss', container: true })], {
    id: 'second', rootTaskId: 'second-root', title: 'Second',
  })
  const snapshot = { trees: [first, second] }
  assert.equal(resolveTree(snapshot, 'second'), second)
  assert.equal(resolveTree(snapshot, 'missing'), first)
  assert.equal(resolveTree(snapshot, null), first)
  assert.equal(resolveTree({ trees: [] }, null), null)
  assert.equal(rootTask(second).id, 'second-root')
  assert.equal(resolveTask(second, 'missing').id, 'second-root')
})

test('organization rows are ordered, retain orphans, and expose cycles without recursion failure', () => {
  const root = makeTask('root', { role: 'boss', childIds: ['b', 'a'], metadata: { order: 0 } })
  const a = makeTask('a', { parentId: 'root', metadata: { order: 2 } })
  const b = makeTask('b', { parentId: 'root', metadata: { order: 1 } })
  const child = makeTask('child', { parentId: 'a', metadata: { order: 0 } })
  const orphan = makeTask('orphan', { parentId: 'absent', metadata: { order: 3 } })
  const rows = organizationRows([root, a, b, child, orphan])
  assert.deepEqual(rows.map(row => row.task.id), ['root', 'b', 'a', 'child', 'orphan'])
  assert.deepEqual(rows.map(row => row.depth), [0, 1, 1, 2, 0])

  const cycleA = makeTask('cycle-a', { parentId: 'cycle-b' })
  const cycleB = makeTask('cycle-b', { parentId: 'cycle-a' })
  const cycleRows = organizationRows([cycleA, cycleB])
  assert.equal(cycleRows.length, 2)
  assert.ok(cycleRows.some(row => row.cyclic))
})

test('organization rows carry connector guides and last-child flags for a visible tree', () => {
  const root = makeTask('root', { role: 'boss' })
  const a = makeTask('a', { parentId: 'root', role: 'admin', metadata: { order: 1 } })
  const b = makeTask('b', { parentId: 'root', role: 'admin', metadata: { order: 2 } })
  const a1 = makeTask('a1', { parentId: 'a', metadata: { order: 1 } })
  const a1x = makeTask('a1x', { parentId: 'a1', metadata: { order: 1 } })
  const rows = organizationRows([root, a, b, a1, a1x])
  assert.deepEqual(rows.map(row => row.task.id), ['root', 'a', 'a1', 'a1x', 'b'])
  assert.deepEqual(rows.map(row => row.depth), [0, 1, 2, 3, 1])
  // guides[i] is true only while the ancestor at level i still has a following sibling.
  assert.deepEqual(rows.map(row => row.guides), [
    [],
    [false],
    [false, true],
    [false, true, false],
    [false],
  ])
  assert.deepEqual(rows.map(row => row.last), [true, false, true, true, true])
  // Every guide list is exactly as long as the depth, so connectors never misalign.
  for (const row of rows) assert.equal(row.guides.length, row.depth)
})

test('compact organization tree nests children, cuts cycles, and keeps orphans as roots', () => {
  const root = makeTask('root', { role: 'boss' })
  const a = makeTask('a', { parentId: 'root', role: 'admin', metadata: { order: 1 } })
  const b = makeTask('b', { parentId: 'root', role: 'admin', metadata: { order: 2 } })
  const a1 = makeTask('a1', { parentId: 'a', metadata: { order: 1 } })
  const orphan = makeTask('orphan', { parentId: 'absent' })
  const [tree, orphanRoot] = organizationTree([root, a, b, a1, orphan])
  assert.equal(tree.task.id, 'root')
  assert.deepEqual(tree.children.map(node => node.task.id), ['a', 'b'])
  assert.deepEqual(tree.children[0].children.map(node => node.task.id), ['a1'])
  assert.equal(tree.children[1].children.length, 0)
  assert.equal(orphanRoot.task.id, 'orphan')
  assert.equal(orphanRoot.orphan, true)
  assert.equal(tree.orphan, false)

  const cycleA = makeTask('cycle-a', { parentId: 'cycle-b' })
  const cycleB = makeTask('cycle-b', { parentId: 'cycle-a' })
  const cycle = organizationTree([cycleA, cycleB])
  assert.equal(cycle.length, 1)
  assert.equal(cycle[0].task.id, 'cycle-a')
  assert.equal(cycle[0].cyclic, true, 'the repeated ancestor is flagged')
  assert.deepEqual(cycle[0].children.map(node => node.task.id), ['cycle-b'])
  assert.equal(cycle[0].children[0].children.length, 0, 'the back-edge is cut instead of recursing')

  const seen = []
  const walk = nodes => nodes.forEach(node => { seen.push(node.task.id); walk(node.children) })
  walk(organizationTree([root, a, b, a1, orphan]))
  assert.deepEqual(seen.sort(), ['a', 'a1', 'b', 'orphan', 'root'], 'every task appears exactly once')
})

test('organization summary counts roles in hierarchy order and spans authoritative depth', () => {
  const tasks = [
    makeTask('root', { role: 'boss', depth: 0 }),
    makeTask('a', { role: 'admin', parentId: 'root', depth: 1 }),
    makeTask('w1', { role: 'worker', parentId: 'a', depth: 2 }),
    makeTask('w2', { role: 'worker', parentId: 'a', depth: 2 }),
  ]
  assert.deepEqual(organizationSummary(tasks), {
    total: 4,
    levels: 3,
    roles: [{ role: 'boss', count: 1 }, { role: 'admin', count: 1 }, { role: 'worker', count: 2 }],
  })
  assert.deepEqual(organizationSummary([]), { total: 0, levels: 0, roles: [] })
})

test('dense views receive bounded briefs while the authoritative text stays untouched', () => {
  const long = `第一行\n第二行   ${'x'.repeat(400)}`
  const brief = briefText(long, 40)
  assert.ok(Array.from(brief).length <= 40)
  assert.ok(brief.endsWith('…'))
  assert.ok(!brief.includes('\n'))
  assert.equal(briefText('short text', 40), 'short text')
  assert.equal(briefText('  a \n b  ', 40), 'a b')
  assert.equal(briefText(null), '')
  assert.equal(briefText(undefined), '')
  assert.equal(briefText('abc', 1), 'abc', 'an unusable limit falls back to the default')
  assert.equal(briefText('😀😀😀😀😀', 3), '😀😀…', 'slicing never splits a code point')

  const task = makeTask('t', { progress: long })
  assert.equal(progressBrief(task, 20), briefText(long, 20))
  assert.equal(progressBrief(makeTask('t')), '')
  assert.equal(task.progress, long, 'projection never mutates the authoritative progress')
  assert.equal(isLongText(long, 40), true)
  assert.equal(isLongText('short', 40), false)
  assert.equal(isLongText(undefined), false)
})

test('seven-status grouping includes every column and sorts by priority then metadata order', () => {
  const low = makeTask('low', { status: 'ready', priority: 0 })
  const high = makeTask('high', { status: 'ready', priority: 10 })
  const blocked = makeTask('blocked', { status: 'blocked' })
  const groups = groupTasksByStatus([low, blocked, high])
  assert.deepEqual(Object.keys(groups), TASK_STATUSES)
  assert.deepEqual(groups.ready.map(task => task.id), ['high', 'low'])
  assert.deepEqual(groups.blocked.map(task => task.id), ['blocked'])
  for (const status of TASK_STATUSES.filter(status => !['ready', 'blocked'].includes(status))) {
    assert.deepEqual(groups[status], [])
  }
})

test('budget projections distinguish warning, exhausted, exceeded, and unbounded states', () => {
  assert.equal(taskBudget(makeTask('a')).state, 'unbounded')
  assert.equal(taskBudget(makeTask('a', { budget: { used: 80, limit: 100 } })).state, 'warning')
  assert.equal(taskBudget(makeTask('a', { budget: { used: 100, limit: 100 } })).state, 'exhausted')
  assert.equal(taskBudget(makeTask('a', { budget: { used: 101, limit: 100 } })).state, 'exceeded')
  assert.equal(taskBudget(makeTask('a', { budget: { used: 1, limit: 0 } })).ratio, Infinity)
  // A retained result that overshot a user tree budget stays visibly flagged.
  const overrun = makeTask('overrun', { budget: { used: 20, limit: null, overrun: { scope: 'tree', limit: 10 } } })
  assert.equal(taskBudget(overrun).state, 'exceeded')
  assert.equal(taskBudget(overrun).overrun.scope, 'tree')

  const warning = makeTask('warning', { budget: { used: 90, reserved: 5, limit: 100, unit: 'tokens' } })
  const reason = makeTask('reason', { blockedReasons: [{ type: 'budget' }] })
  const tree = makeTree([warning, reason], { budgetLimit: 100, budgetSource: 'override' })
  const summary = summarizeTree(tree)
  assert.equal(summary.used, 90)
  assert.equal(summary.reserved, 5)
  assert.equal(summary.limit, 100)
  assert.equal(summary.budgetSource, 'override')
  assert.equal(summary.budgetAlerts, 1)
  assert.deepEqual(budgetAlertTasks(tree.tasks).map(task => task.id), ['warning', 'reason'])
})

test('tree summaries use the effective tree limit and source rather than summing task limits', () => {
  const root = makeTask('root', { budget: { used: 10, reserved: 2, limit: 100 } })
  const child = makeTask('child', { parentId: 'root', budget: { used: 20, reserved: 3, limit: 200 } })
  const summary = summarizeTree(makeTree([root, child], { budgetLimit: 50, budgetSource: 'default' }))
  assert.equal(summary.used, 30)
  assert.equal(summary.reserved, 5)
  assert.equal(summary.limit, 50)
  assert.equal(summary.budgetSource, 'default')

  const unlimited = summarizeTree(makeTree([root, child], { budgetLimit: null, budgetSource: 'override' }))
  assert.equal(unlimited.limit, null)
  assert.equal(unlimited.budgetSource, 'override')
})

test('budget input accepts empty unlimited values and positive safe integers only', () => {
  for (const value of ['', '   ', null, undefined]) {
    assert.deepEqual(parseBudgetInput(value), { ok: true, value: null })
  }
  for (const [input, value] of [['1', 1], [' 42 ', 42], [99, 99], [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]]) {
    assert.deepEqual(parseBudgetInput(input), { ok: true, value })
  }
  for (const input of ['0', 0, '-1', -1, '1.5', 1.5, '1e3', 'abc', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, true, {}]) {
    assert.deepEqual(parseBudgetInput(input), { ok: false, error: 'invalid_budget' })
  }
})

test('budget override requests distinguish inheritance, custom limits, and explicit unlimited', () => {
  assert.deepEqual(budgetOverrideRequest({ commandId: 'clear', sessionId: 'boss', mode: 'inherit', limit: 100 }), {
    type: 'clear_tree_budget', commandId: 'clear', sessionId: 'boss',
  })
  assert.deepEqual(budgetOverrideRequest({ commandId: 'custom', sessionId: 'boss', mode: 'custom', limit: 100 }), {
    type: 'set_tree_budget', commandId: 'custom', sessionId: 'boss', limit: 100,
  })
  assert.deepEqual(budgetOverrideRequest({ commandId: 'unlimited', sessionId: 'boss', mode: 'unlimited', limit: 100 }), {
    type: 'set_tree_budget', commandId: 'unlimited', sessionId: 'boss', limit: null,
  })
})

test('dependency views retain authoritative statuses and missing dependencies', () => {
  const dependency = makeTask('dependency', { status: 'succeeded' })
  const task = makeTask('task', { dependsOn: ['dependency', 'missing'] })
  assert.deepEqual(dependencyViews(task, [dependency, task]), [
    { id: 'dependency', task: dependency },
    { id: 'missing', task: null },
  ])
})

test('action guards enforce terminal states, pause state, native activity, and finite retries', () => {
  const running = makeTask('running', { status: 'running', attempt: 1, nativeActivity: 'running' })
  assert.equal(canAction(running, 'pause'), true)
  assert.equal(canAction(running, 'resume'), false)
  assert.equal(canAction(running, 'cancel'), true)
  assert.equal(canAction(running, 'reassign'), false)
  assert.equal(canAction(running, 'retry'), true)
  assert.equal(canAction({ ...running, nativeActivity: 'published' }, 'retry'), false)

  const paused = makeTask('paused', { paused: true })
  assert.equal(canAction(paused, 'pause'), false)
  assert.equal(canAction(paused, 'resume'), true)
  assert.equal(canAction(paused, 'reassign'), true)

  const exhausted = makeTask('failed', { status: 'failed', attempt: 3 })
  assert.equal(canAction(exhausted, 'retry'), false)
  assert.equal(canAction({ ...exhausted, container: true, attempt: 1 }, 'retry'), false)
  for (const status of ['succeeded', 'failed', 'cancelled']) {
    const terminal = makeTask(status, { status })
    assert.equal(canAction(terminal, 'pause'), false)
    assert.equal(canAction(terminal, 'resume'), false)
    assert.equal(canAction(terminal, 'cancel'), false)
    assert.equal(canAction(terminal, 'reassign'), false)
  }
  assert.equal(canAction(null, 'start'), true)
})

test('task actions carry command IDs, optimistic revisions, recursion, and trimmed optional fields', () => {
  const task = makeTask('task', { revision: 17 })
  assert.deepEqual(taskActionRequest({ type: 'start', commandId: 'start-id' }), {
    type: 'start', commandId: 'start-id',
  })
  assert.deepEqual(taskActionRequest({ type: 'pause', commandId: 'pause-id', task, recursive: true, reason: '  why  ' }), {
    type: 'pause', commandId: 'pause-id', taskId: 'task', expectedRevision: 17, recursive: true, reason: 'why',
  })
  assert.deepEqual(taskActionRequest({ type: 'reassign', commandId: 'assign-id', task, assigneeId: ' agent-b ' }), {
    type: 'reassign', commandId: 'assign-id', taskId: 'task', expectedRevision: 17, assigneeId: 'agent-b',
  })
})

test('Admin form parsing validates JSON and emits only the real add_task contract', () => {
  assert.deepEqual(parseAdminForm({ objective: ' ', input: '', completionCriteria: '' }), {
    ok: false, error: 'objective_required',
  })
  assert.deepEqual(parseAdminForm({ objective: 'Goal', input: '{bad', completionCriteria: '' }), {
    ok: false, error: 'invalid_input_json',
  })
  const parsed = parseAdminForm({
    objective: '  Goal  ',
    input: '{"source":"user"}',
    completionCriteria: ' first \n\n second\r\n',
  })
  assert.deepEqual(parsed, {
    ok: true,
    value: { objective: 'Goal', input: { source: 'user' }, completionCriteria: ['first', 'second'] },
  })
  const root = makeTask('root', { role: 'boss', container: true, revision: 9 })
  const tree = makeTree([root])
  assert.deepEqual(adminActionRequest({ commandId: 'add-id', tree, form: parsed.value }), {
    type: 'add_task',
    commandId: 'add-id',
    parentId: 'root',
    expectedRevision: 9,
    objective: 'Goal',
    input: { source: 'user' },
    completionCriteria: ['first', 'second'],
  })
})

test('delivery and event projections do not fabricate or mutate authoritative data', () => {
  const artifact = { id: 'artifact-1', name: 'Report', uri: 'https://example.test/report' }
  const root = makeTask('root', {
    role: 'boss',
    artifacts: [artifact],
    events: [{ sequence: 1, type: 'created' }, { sequence: 3, type: 'completed' }, { sequence: 2, type: 'progress' }],
  })
  const tree = makeTree([root], { finalResult: { artifacts: [artifact] } })
  assert.deepEqual(deliveryArtifacts(tree), [artifact])
  assert.deepEqual(recentEvents(root, 2).map(event => event.sequence), [3, 2])
  assert.deepEqual(root.events.map(event => event.sequence), [1, 3, 2])
  assert.equal(deliveryArtifacts(makeTree([makeTask('root')])).length, 0)
})

test('value and error formatting preserve structured evidence and reject unsafe artifact links', () => {
  assert.equal(stringifyValue('plain'), 'plain')
  assert.equal(stringifyValue(undefined), '—')
  assert.equal(stringifyValue({ a: 1 }), '{\n  "a": 1\n}')
  assert.equal(safeHttpUrl('https://example.test/a'), 'https://example.test/a')
  assert.equal(safeHttpUrl('http://example.test/a'), 'http://example.test/a')
  assert.equal(safeHttpUrl('javascript:alert(1)'), null)
  assert.equal(safeHttpUrl('file:///tmp/result'), null)
  assert.equal(errorMessage({ message: 'denied', details: { issues: [{ path: ['taskId'] }] } }), 'denied: [\n  {\n    "path": [\n      "taskId"\n    ]\n  }\n]')
})

test('Session views filter exact Boss IDs and Mega badges use authoritative bindings', () => {
  const first = makeTree([], { id: 'tree-a', bossSessionId: 'session-a' })
  const second = makeTree([], { id: 'tree-b', bossSessionId: 'session-b' })
  const snapshot = {
    trees: [first, second],
    bindings: [{ sessionId: 'session-a', executionMode: 'mega' }, { sessionId: 'session-b', executionMode: 'normal' }],
  }
  assert.deepEqual(treesForSession(snapshot, 'session-a'), [first])
  assert.deepEqual(treesForSession(snapshot, 'session-b'), [second])
  assert.deepEqual(treesForSession(snapshot, 'missing'), [])
  assert.deepEqual(treesForSession(snapshot, undefined), [])
  assert.equal(isMegaSession(snapshot, 'session-a'), true)
  assert.equal(isMegaSession(snapshot, 'session-b'), false)
  assert.equal(isMegaSession(snapshot, 'missing'), false)
  assert.equal(bossSessionTarget(first), 'session-a')
  assert.equal(bossSessionTarget({ id: 'tree-a', executionEntityId: 'child-should-not-open' }), null)

  const older = makeTree([], { id: 'boss:session-a', bossSessionId: 'session-a', createdAt: 10, status: 'succeeded' })
  const newer = makeTree([], { id: 'boss:session-a:20', bossSessionId: 'session-a', createdAt: 20, status: 'running' })
  const historical = { trees: [older, newer] }
  assert.deepEqual(treesForSession(historical, 'session-a'), [newer, older], 'latest active objective is the Session default')
  assert.equal(resolveTree({ ...historical, trees: treesForSession(historical, 'session-a') }, null), newer)
  assert.equal(resolveTree(historical, older.id), older, 'explicit historical selection remains valid')
  const resumed = { trees: [{ ...older, status: 'running' }, { ...newer, status: 'succeeded' }] }
  assert.deepEqual(treesForSession(resumed, 'session-a').map(tree => tree.id), [older.id, newer.id], 'an active historical tree precedes a terminal newer tree')
})

test('a native child Session sees the tree that owns it, and a conversation change links to that Agent', () => {
  const boss = makeTask('root', { role: 'boss', container: true, childIds: ['admin'] })
  const admin = makeTask('admin', { role: 'admin', parentId: 'root', executionEntityId: 'mega-admin', childIds: ['worker'] })
  const worker = makeTask('worker', { role: 'worker', parentId: 'admin', executionEntityId: 'mega-worker' })
  const tree = makeTree([boss, admin, worker])
  const other = makeTree([makeTask('other-root', { role: 'boss', container: true })], {
    id: 'other', rootTaskId: 'other-root', bossSessionId: 'session-b',
  })
  const snapshot = { trees: [tree, other] }

  assert.deepEqual(treesForSession(snapshot, 'boss-session'), [tree])
  assert.deepEqual(treesForSession(snapshot, 'mega-admin'), [tree], 'an Admin sees its Boss tree')
  assert.deepEqual(treesForSession(snapshot, 'mega-worker'), [tree], 'a Worker sees its Boss tree')
  assert.deepEqual(treesForSession(snapshot, 'unrelated'), [], 'an unknown Session never falls back to another tree')
  assert.equal(taskForSession(tree, 'boss-session').id, 'root')
  assert.equal(taskForSession(tree, 'mega-worker').id, 'worker')
  assert.equal(taskForSession(tree, 'unrelated'), null)
  assert.equal(taskForSession(null, 'mega-worker'), null)

  assert.deepEqual(sessionLink(tree, 'mega-admin', null), { treeId: 'root', taskId: 'admin' })
  assert.equal(sessionLink(tree, 'mega-admin', 'mega-admin'), null, 'one conversation change links once')
  assert.equal(sessionLink(tree, 'unrelated', null), null)
  assert.equal(sessionLink(tree, undefined, null), null)
})

test('the Boss root comes from DSH lineage, and conversation targets address real native children', () => {
  const addresses = {
    'mega-worker': { parentSessionId: 'mega-admin', childSessionId: 'mega-worker', mode: 'continuable' },
    'mega-admin': { parentSessionId: 'boss-session', childSessionId: 'mega-admin', mode: 'unknown' },
  }
  const sessions = { subagentAddress: id => addresses[id] }
  assert.equal(rootSessionOf(sessions, 'mega-worker'), 'boss-session')
  assert.equal(rootSessionOf(sessions, 'mega-admin'), 'boss-session')
  assert.equal(rootSessionOf(sessions, 'boss-session'), 'boss-session', 'a Session without lineage evidence is its own root')
  assert.equal(rootSessionOf(null, 'mega-worker'), 'mega-worker')
  assert.equal(rootSessionOf({}, undefined), undefined)
  assert.equal(rootSessionOf({ subagentAddress: () => ({ parentSessionId: '' }) }, 'x'), 'x')
  assert.equal(rootSessionOf({ subagentAddress: id => ({ parentSessionId: id === 'a' ? 'b' : 'a' }) }, 'a'), 'a', 'a lineage cycle stops at the repeat')
  assert.equal(rootSessionOf({ subagentAddress: id => ({ parentSessionId: `${id}.parent` }) }, 'x', 3), 'x.parent.parent.parent', 'the walk is bounded')

  const boss = makeTask('root', { role: 'boss', container: true, childIds: ['admin'] })
  const admin = makeTask('admin', { role: 'admin', parentId: 'root', executionEntityId: 'mega-admin', childIds: ['worker', 'pending'] })
  const worker = makeTask('worker', { role: 'worker', parentId: 'admin', executionEntityId: 'mega-worker' })
  const pending = makeTask('pending', { role: 'worker', parentId: 'admin' })
  const tree = makeTree([boss, admin, worker, pending])

  assert.equal(conversationTarget(tree, boss, sessions), 'boss-session')
  assert.deepEqual(conversationTarget(tree, admin, sessions), addresses['mega-admin'], 'the Session Controller address wins')
  assert.deepEqual(conversationTarget(tree, worker, null), {
    parentSessionId: 'mega-admin', childSessionId: 'mega-worker', mode: 'continuable',
  }, 'an undiscovered Worker is addressed from its Admin task')
  assert.deepEqual(conversationTarget(tree, admin, null), {
    parentSessionId: 'boss-session', childSessionId: 'mega-admin', mode: 'continuable',
  }, 'an undiscovered Admin is addressed from its Boss Session')
  assert.equal(conversationTarget(tree, pending, sessions), null, 'a task without a native child has no conversation')
  assert.equal(conversationTarget(null, boss, sessions), null)
  assert.equal(conversationTarget(tree, null, sessions), null)
  assert.equal(targetSessionId('boss-session'), 'boss-session')
  assert.equal(targetSessionId(addresses['mega-worker']), 'mega-worker')
  assert.equal(targetSessionId(null), null)
})

test('archived Boss trees leave the global board and recover without deleting task data', () => {
  const archived = makeTree([makeTask('root-a')], { id: 'tree-a', bossSessionId: 'session-a' })
  const active = makeTree([makeTask('root-b')], { id: 'tree-b', bossSessionId: 'session-b' })
  const snapshot = { trees: [archived, active], bindings: [] }
  const filtered = filterArchivedTrees(snapshot, ['session-a'])
  assert.deepEqual(filtered.trees, [active])
  assert.equal(snapshot.trees.length, 2, 'the authoritative snapshot is not mutated or erased')
  assert.equal(filtered.bindings, snapshot.bindings)
  assert.deepEqual(filterArchivedTrees(snapshot, []).trees, [archived, active])
  assert.equal(filterArchivedTrees(null, ['session-a']), null)
})

test('normal child progress is pending, while only actionable causes remain blocked', () => {
  const waiting = makeTask('root', {
    status: 'pending', childIds: ['child'],
    blockedReasons: [{ type: 'children', reason: 'children_incomplete', taskIds: ['child'] }],
  })
  assert.equal(displayStatus(waiting), 'waitingChildren')
  assert.deepEqual(actionableBlockedReasons(waiting), [])
  assert.equal(displayStatus({ ...waiting, blockedReasons: [{ type: 'children', reason: 'awaiting_finalize' }] }), 'awaitingFinalize')
  assert.equal(displayStatus({ ...waiting, paused: true }), 'paused')
  const dependencyFailure = makeTask('dependent', {
    status: 'blocked', blockedReasons: [{ type: 'dependencies', reason: 'dependency_failed' }],
  })
  assert.equal(displayStatus(dependencyFailure), 'blocked')
  assert.equal(actionableBlockedReasons(dependencyFailure).length, 1)
})

test('role model requests carry a complete route or clear the role default', () => {
  assert.deepEqual(roleModelRequest({ commandId: 'c1', role: 'admin', mode: 'inherit' }), {
    ok: true,
    value: { type: 'set_role_model', commandId: 'c1', role: 'admin', selection: null },
  })
  assert.deepEqual(roleModelRequest({
    commandId: 'c2', role: 'worker', mode: 'custom', provider: 'mock', model: 'mock-worker', reasoningEffort: 'high',
  }), {
    ok: true,
    value: {
      type: 'set_role_model', commandId: 'c2', role: 'worker',
      selection: { provider: 'mock', model: 'mock-worker', reasoningEffort: 'high' },
    },
  })
  // An omitted effort follows the model's own default instead of pinning one.
  assert.deepEqual(roleModelRequest({
    commandId: 'c3', role: 'boss', mode: 'custom', provider: 'mock', model: 'mock-boss', reasoningEffort: '',
  }).value.selection, { provider: 'mock', model: 'mock-boss' })
  assert.deepEqual(roleModelRequest({ commandId: 'c4', role: 'boss', mode: 'custom', provider: 'mock', model: '' }), {
    ok: false, error: 'model_required',
  })
  assert.deepEqual(roleModelRequest({ commandId: 'c5', role: 'root', mode: 'custom', provider: 'mock', model: 'mock' }), {
    ok: false, error: 'invalid_role',
  })
  // Clearing a role default never needs a route.
  assert.equal(roleModelRequest({ commandId: 'c6', role: 'root', mode: 'inherit' }).ok, true)
})

test('the model line prefers the actual route, falls back to the selected one, and flags a real mismatch', () => {
  const actual = { provider: 'mock', model: 'mock-actual', reasoningEffort: 'high' }
  assert.deepEqual(taskModelView({ role: 'admin', actualModel: actual, roleModel: { provider: 'mock', model: 'mock-actual' } }), {
    kind: 'actual', selection: actual, label: 'mock/mock-actual · high', short: 'mock-actual · high', mismatch: false,
  })
  // A differently resolved effort is not a routing mismatch.
  assert.equal(taskModelView({ role: 'admin', actualModel: actual, roleModel: { provider: 'mock', model: 'mock-actual', reasoningEffort: 'low' } }).mismatch, false)
  const mismatch = taskModelView({ role: 'admin', actualModel: { provider: 'mock', model: 'mock-actual' }, roleModel: { provider: 'mock', model: 'mock-selected' } })
  assert.equal(mismatch.kind, 'actual')
  assert.equal(mismatch.mismatch, true)
  assert.equal(mismatch.short, 'mock-actual')

  assert.deepEqual(taskModelView({ role: 'worker', actualModel: null, roleModel: { provider: 'mock', model: 'mock-worker' } }), {
    kind: 'selected', selection: { provider: 'mock', model: 'mock-worker' }, label: 'mock/mock-worker', short: 'mock-worker', mismatch: false,
  })
  assert.deepEqual(taskModelView({ role: 'worker' }), { kind: 'inherit', selection: null, label: null, short: null, mismatch: false })
  assert.equal(taskModelView({ role: 'boss' }).kind, 'unknown', 'the Boss has no selected child route to fall back to')
  assert.equal(taskModelView({ role: 'admin', actualModel: { provider: 'mock' } }).kind, 'inherit', 'a partial route is not a route')
  assert.equal(taskModelView(null).kind, 'inherit')
})

test('role model labels and catalog projections never invent a route', () => {
  assert.equal(roleModelLabel({ provider: 'mock', model: 'mock-admin' }), 'mock/mock-admin')
  assert.equal(roleModelLabel({ provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' }), 'mock/mock-admin · high')
  assert.equal(roleModelLabel(null), null)
  assert.equal(roleModelLabel({ provider: 'mock' }), null)
  const catalog = {
    groups: [{
      id: 'mock', name: 'Mock', models: [
        { id: 'mock', name: 'Mock' },
        { id: 'mock-admin', name: 'Mock Admin', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' } },
      ],
    }],
  }
  assert.deepEqual(catalogGroups(catalog).map(group => group.id), ['mock'])
  assert.deepEqual(catalogModels(catalog, 'mock').map(model => model.id), ['mock', 'mock-admin'])
  assert.deepEqual(catalogEfforts(catalog, 'mock', 'mock-admin').map(effort => effort.id), ['low', 'high'])
  assert.deepEqual(catalogEfforts(catalog, 'mock', 'mock'), [])
  assert.deepEqual(catalogModels(catalog, 'absent'), [])
  assert.deepEqual(catalogGroups(undefined), [])
})

test('Session history keeps the latest objective and reveals older trees newest first', () => {
  const active = makeTree([], { id: 'active', status: 'running', createdAt: 1, bossSessionId: 'session-a' })
  const newerDone = makeTree([], { id: 'newer', status: 'succeeded', createdAt: 3, bossSessionId: 'session-a' })
  const otherDone = makeTree([], { id: 'other', status: 'failed', createdAt: 2, bossSessionId: 'session-a' })
  const trees = [otherDone, newerDone, active]
  assert.deepEqual(orderSessionTrees(trees).map(tree => tree.id), ['active', 'newer', 'other'],
    'the active objective stays first; history is newest first')
  const snapshot = { trees }
  assert.deepEqual(treesForSession(snapshot, 'session-a').map(tree => tree.id), ['active', 'newer', 'other'])

  const hidden = sessionTreeWindow(trees, 0)
  assert.deepEqual(hidden.trees.map(tree => tree.id), ['active'])
  assert.equal(hidden.total, 3)
  assert.equal(hidden.remaining, 2)

  const shown = sessionTreeWindow(trees, 2)
  assert.deepEqual(shown.trees.map(tree => tree.id), ['active', 'newer', 'other'])
  assert.equal(shown.remaining, 0)

  const hostWindow = sessionTreeWindow([active], 3, 9)
  assert.deepEqual(hostWindow.trees.map(tree => tree.id), ['active'])
  assert.equal(hostWindow.total, 9)
  assert.equal(hostWindow.remaining, 8, 'the Host tree count keeps the omitted history countable')
})

test('the global board groups trees by Session and keeps the latest one', () => {
  const oldDone = makeTree([], { id: 'a-old', bossSessionId: 'a', status: 'succeeded', createdAt: 1 })
  const newDone = makeTree([], { id: 'a-new', bossSessionId: 'a', status: 'succeeded', createdAt: 4 })
  const activeB = makeTree([], { id: 'b-active', bossSessionId: 'b', status: 'running', createdAt: 2 })
  const doneC = makeTree([], { id: 'c', bossSessionId: 'c', status: 'succeeded', createdAt: 3 })
  assert.deepEqual(latestTreesPerSession([oldDone, activeB, newDone, doneC]).map(tree => tree.id),
    ['a-new', 'c', 'b-active'], 'one latest tree per Session, newest first')
  assert.deepEqual(latestTreesPerSession([{ ...oldDone, status: 'running' }, newDone]).map(tree => tree.id),
    ['a-old'], 'the active objective wins over a newer terminal one, as on the Session board')
})

test('Session history expansion is scoped and advances by three', () => {
  const scopeA = historyScopeKey('session-a', 'session-a')
  const scopeB = historyScopeKey('session-b', 'session-b')
  assert.equal(revealedHistoryCount(null, scopeA), 0)
  const first = revealHistoryPage(null, scopeA)
  assert.deepEqual(first, { scope: scopeA, revealed: 3 })
  const second = revealHistoryPage(first, scopeA)
  assert.equal(second.revealed, 6)
  assert.equal(revealedHistoryCount(first, scopeB), 0, 'another Session starts collapsed')
  assert.equal(revealedHistoryCount(second, scopeA), 6)
  assert.deepEqual(revealHistoryPage(second, scopeB), { scope: scopeB, revealed: 3 })
  assert.equal(revealHistoryPage(first, scopeA, 0).revealed, 6, 'a non-positive page falls back to three')
})
