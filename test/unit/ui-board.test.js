import test from 'node:test'
import assert from 'node:assert/strict'
import { createMegaBoard } from '../../src/ui/board.js'
import { createDetailViews } from '../../src/ui/details.js'
import { createTaskViews, formatNumber } from '../../src/ui/task-views.js'
import { collectWhere, materialize, reactStub, text } from './helpers/view-harness.js'

const t = key => key
const locale = {
  subscribe() { return () => {} },
  getSnapshot() { return { active: 'en' } },
  bind() { return t },
}

function makeTask(id, extra = {}) {
  return {
    id,
    sessionId: 'session-a',
    bossSessionId: 'session-a',
    parentId: null,
    childIds: [],
    dependsOn: [],
    role: 'worker',
    container: false,
    objective: `Objective ${id}`,
    status: 'pending',
    priority: 0,
    attempt: 1,
    retry: { maxAttempts: 3 },
    budget: { used: 0, reserved: 0, reserve: 0, limit: null, unit: 'tokens' },
    progress: null,
    progressReports: [],
    artifacts: [],
    events: [],
    executions: [],
    metadata: {},
    input: null,
    completionCriteria: [],
    result: null,
    revision: 1,
    depth: 0,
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
    bossSessionId: 'session-a',
    title: 'Review the repository',
    status: 'running',
    tasks,
    budget: tasks.reduce((sum, task) => sum + task.budget.used, 0),
    budgetLimit: null,
    budgetSource: 'default',
    failed: tasks.filter(task => task.status === 'failed').length,
    blocked: tasks.filter(task => task.status === 'blocked').length,
    finalResult: null,
    createdAt: 1,
    updatedAt: 2,
    ...extra,
  }
}

function renderBoard({ trees, sessionId, mainTab = 'board', archivedSessionIds = [], boardError = null, navigation = null, sessions = null, treeCount = undefined }) {
  const snapshot = {
    revision: 7,
    trees,
    ...treeCount === undefined ? {} : { treeCount },
    bindings: [{ sessionId: 'session-a', executionMode: 'mega' }],
    capabilities: { dynamicOrganization: true, nativeSubagents: true },
    recovery: { batches: [], interrupted: [] },
    settings: { defaultBudget: null, overrides: [] },
  }
  const { MegaBoard } = createMegaBoard(reactStub({ snapshot, mainTab, boardError }), {}, locale, navigation, sessions)
  const useWorkspaces = selector => selector({ archivedSessionIds })
  return materialize(MegaBoard(sessionId ? { sessionId, useWorkspaces } : { useWorkspaces }))
}

const buttons = view => collectWhere(view, node => node.type === 'button').map(node => text(node).trim())
const byClass = (view, className) => collectWhere(view, node => node.props.className === className)
const withClass = (view, className) => collectWhere(view, node => String(node.props.className ?? '').split(/\s+/).includes(className))
const treeCard = view => byClass(view, 'mega-panel mega-tree-card')[0]
const treeButtons = view => collectWhere(treeCard(view), node => node.type === 'button').map(node => text(node).trim())

test('token amounts are group-separated and non-numbers stay a dash', () => {
  assert.equal(formatNumber(21709478, 'en'), '21,709,478')
  assert.equal(formatNumber(0, 'en'), '0')
  assert.equal(formatNumber(1234.5, 'en-US'), '1,234.5')
  assert.equal(formatNumber(null), '—')
  assert.equal(formatNumber(Number.NaN), '—')
  assert.equal(formatNumber('12'), '—')
})

test('a Session board drops the redundant Boss list while the global board keeps it', () => {
  const tree = makeTree([makeTask('root', { role: 'boss', status: 'running' })])
  const sessionView = renderBoard({ trees: [tree], sessionId: 'session-a' })
  const globalView = renderBoard({ trees: [tree] })
  const bossList = view => collectWhere(view, node => node.props['aria-labelledby'] === 'mega-bosses-title')
  assert.equal(bossList(sessionView).length, 0)
  assert.equal(bossList(globalView).length, 1)
  assert.match(text(treeCard(sessionView)), /Review the repository/)
  const sessionMeta = text(byClass(treeCard(sessionView), 'mega-tree-meta')[0])
  const globalMeta = text(byClass(treeCard(globalView), 'mega-tree-meta')[0])
  assert.doesNotMatch(sessionMeta, /session-a/, 'the Session view does not repeat its own Session ID')
  assert.match(globalMeta, /bossSession\s+session-a/)

  const second = makeTree([makeTask('second-root', { role: 'boss', status: 'succeeded' })], {
    id: 'second', rootTaskId: 'second-root', title: 'Second objective', status: 'succeeded', createdAt: 2,
  })
  const multiView = renderBoard({ trees: [tree, second], sessionId: 'session-a' })
  assert.equal(bossList(multiView).length, 1, 'history makes the Session Boss panel visible')
  assert.equal(byClass(multiView, 'mega-tree-choice').length, 1, 'only the latest objective is shown initially')
  const historyButton = withClass(multiView, 'mega-history-button')[0]
  assert.match(text(historyButton), /viewHistory\s*\(1\)/)
  assert.equal(historyButton.props['aria-expanded'], 'false')
})

test('the global board keeps only the latest Boss tree of each Session, with no history button', () => {
  const oldA = makeTree([makeTask('old-root', { role: 'boss', status: 'succeeded' })], {
    id: 'a-old', rootTaskId: 'old-root', title: 'Old A', bossSessionId: 'session-a', status: 'succeeded', createdAt: 1,
  })
  const newA = makeTree([makeTask('new-root', { role: 'boss', status: 'succeeded' })], {
    id: 'a-new', rootTaskId: 'new-root', title: 'New A', bossSessionId: 'session-a', status: 'succeeded', createdAt: 2,
  })
  const otherB = makeTree([makeTask('b-root', { role: 'boss', status: 'succeeded' })], {
    id: 'b', rootTaskId: 'b-root', title: 'B', bossSessionId: 'session-b', status: 'succeeded', createdAt: 3,
  })
  const view = renderBoard({ trees: [oldA, newA, otherB] })
  assert.deepEqual(byClass(view, 'mega-tree-choice-title').map(node => text(node)), ['B', 'New A'])
  assert.equal(withClass(view, 'mega-history-button').length, 0)
})

test('a Session board shows the latest tree and counts the hidden history', () => {
  const latest = makeTree([makeTask('root', { role: 'boss', status: 'running' })], {
    id: 'latest', rootTaskId: 'root', createdAt: 5,
  })
  const view = renderBoard({ trees: [latest], sessionId: 'session-a', treeCount: 5 })
  assert.equal(byClass(view, 'mega-tree-choice').length, 1)
  const button = withClass(view, 'mega-history-button')[0]
  assert.ok(button, 'the history button is shown even though only the latest tree is loaded')
  assert.match(text(button), /viewHistory\s*\(4\)/)
  assert.equal(button.props['aria-expanded'], 'false')
})

test('the header and Boss list are docked above the panels, and a Boss task always returns to the top', () => {
  const first = makeTree([makeTask('root', { role: 'boss', status: 'running' })])
  const second = makeTree([makeTask('second-root', { role: 'boss', status: 'succeeded' })], {
    id: 'second', rootTaskId: 'second-root', title: 'Second objective', status: 'succeeded', createdAt: 2,
    bossSessionId: 'session-b',
  })
  const view = renderBoard({ trees: [first, second] })
  const board = byClass(view, 'mega-board')[0]
  const dock = byClass(view, 'mega-dock')[0]
  assert.ok(dock, 'the dock is a block of its own')
  assert.equal(dock.props['data-docked'], 'false', 'it only reads as docked once the page scrolls under it')
  assert.equal(byClass(view, 'mega-dock-probe').length, 1, 'the probe sits just above the dock, outside it')
  assert.equal(byClass(dock, 'mega-header').length, 1, 'the header is docked')
  assert.equal(withClass(dock, 'mega-bosses').length, 1, 'so is the Boss list')
  assert.equal(byClass(dock, 'mega-panel mega-tree-card').length, 0, 'the tree card is not')

  const choices = byClass(view, 'mega-tree-choice')
  assert.deepEqual(choices.map(choice => choice.props['data-active']), ['true', 'false'])
  const toTop = [
    ['scrollTo', { top: 0, behavior: 'instant' }],
    ['scrollIntoView', { block: 'start', behavior: 'instant' }],
  ]
  choices[1].props.onClick()
  assert.deepEqual(board.props.ref.current.calls, toTop, 'switching the tree returns to the top')
  choices[0].props.onClick()
  assert.deepEqual(board.props.ref.current.calls, [...toTop, ...toTop],
    'the tree already shown returns to the top as well')
})

test('tree actions follow the real state, so a finished tree shows no dead buttons', () => {
  const running = renderBoard({
    trees: [makeTree([makeTask('root', { role: 'boss', status: 'running' })])],
    sessionId: 'session-a',
  })
  const finished = renderBoard({
    trees: [makeTree([makeTask('root', { role: 'boss', status: 'succeeded' })])],
    sessionId: 'session-a',
  })
  assert.deepEqual(treeButtons(running), ['pauseTree', 'cancelTree', 'finalDelivery', 'addAdmin'])
  assert.deepEqual(treeButtons(finished), ['finalDelivery'])
  assert.match(text(treeCard(finished)), /treeEnded/)
  assert.doesNotMatch(text(treeCard(running)), /treeEnded/)
})

test('a finished tree records its failures without asking for actions that no longer exist', () => {
  const tasks = rootStatus => [
    makeTask('root', { role: 'boss', status: rootStatus, childIds: ['worker'] }),
    makeTask('worker', { parentId: 'root', status: 'failed', error: { code: 'execution_incomplete', message: 'unresolved work' } }),
  ]
  const alertFor = view => byClass(view, 'mega-alert')[0]

  const live = renderBoard({ trees: [makeTree(tasks('running'))], sessionId: 'session-a' })
  assert.equal(alertFor(live).props.role, 'alert')
  assert.equal(alertFor(live).props['data-tone'], 'error')
  assert.match(text(alertFor(live)), /treeFailuresBody/)
  assert.doesNotMatch(text(alertFor(live)), /treeFailuresEnded/)

  const finished = renderBoard({ trees: [makeTree(tasks('cancelled'), { status: 'cancelled' })], sessionId: 'session-a' })
  assert.equal(alertFor(finished).props.role, 'status')
  assert.equal(alertFor(finished).props['data-tone'], 'warning')
  assert.match(text(alertFor(finished)), /treeFailuresEndedBody/)
  assert.match(text(treeCard(finished)), /treeEnded/)

  const clean = renderBoard({ trees: [makeTree([makeTask('root', { role: 'boss', status: 'succeeded' })])], sessionId: 'session-a' })
  assert.equal(alertFor(clean), undefined)
})

test('a contract mismatch asks for a page refresh instead of promising a reconnect', () => {
  const trees = [makeTree([makeTask('root', { role: 'boss', status: 'running' })])]
  const alertFor = view => byClass(view, 'mega-alert')[0]

  const stale = renderBoard({
    trees,
    sessionId: 'session-a',
    boardError: 'typert gateway: megaBoard/snapshot: wire field "sessionId" failed boundary validation',
  })
  assert.equal(alertFor(stale).props.role, 'alert')
  assert.match(text(alertFor(stale)), /connectionError/)
  assert.match(text(alertFor(stale)), /staleClient/)
  assert.doesNotMatch(text(alertFor(stale)), /reconnect/)

  const transient = renderBoard({ trees, sessionId: 'session-a', boardError: 'Mega board watch ended before disposal' })
  assert.match(text(alertFor(transient)), /reconnect/)
  assert.doesNotMatch(text(alertFor(transient)), /staleClient/)
})

test('the board shows all seven statuses in one strip and groups only non-empty ones', () => {
  const view = renderBoard({
    trees: [makeTree([
      makeTask('root', { role: 'boss', status: 'running', childIds: ['a', 'b'] }),
      makeTask('a', { role: 'admin', parentId: 'root', status: 'succeeded' }),
      makeTask('b', { role: 'admin', parentId: 'root', status: 'failed' }),
    ])],
    sessionId: 'session-a',
  })
  const strip = collectWhere(view, node => node.props['aria-label'] === 'statusOverview')
  assert.equal(strip.length, 1)
  const chips = strip[0].children.filter(child => child?.props?.role === 'listitem')
  assert.equal(chips.length, 7)
  assert.deepEqual(chips.map(chip => text(chip).replace(/\s+/g, ' ').trim()), [
    'status.pending 0',
    'status.ready 0',
    'status.running 1',
    'status.blocked 0',
    'status.succeeded 1',
    'status.failed 1',
    'status.cancelled 0',
  ])
  assert.deepEqual(byClass(view, 'mega-group').map(group => text(group.children[0]).replace(/\s+/g, ' ').trim()), [
    'status.running 1',
    'status.succeeded 1',
    'status.failed 1',
  ])
  assert.equal(byClass(view, 'mega-column-empty').length, 0)
})

test('tree vital signs format token amounts and omit an empty reservation', () => {
  const task = makeTask('root', { role: 'boss', status: 'succeeded', budget: { used: 21709478, reserved: 0, reserve: 0, limit: null, unit: 'tokens' } })
  const view = renderBoard({ trees: [makeTree([task], { budget: 21709478 })], sessionId: 'session-a' })
  const strip = byClass(view, 'mega-stat-strip')
  assert.equal(strip.length, 1)
  const copy = text(strip[0]).replace(/\s+/g, ' ')
  assert.match(copy, /used 21,709,478 tokens/)
  assert.match(copy, /limit unlimited/)
  assert.doesNotMatch(copy, /reserved/)
})

test('task details keep diagnostics collapsed and primary content open', () => {
  const task = makeTask('root', {
    role: 'boss',
    status: 'succeeded',
    events: [{ sequence: 1, type: 'created', revision: 1, at: 1 }],
    executions: [{ executionId: 'execution-1', outcome: 'succeeded', attempt: 1, startedAt: 1 }],
    metadata: { order: 1 },
    input: { source: 'user' },
  })
  const view = renderBoard({ trees: [makeTree([task])], sessionId: 'session-a' })
  const collapsibles = collectWhere(view, node => node.type === 'details' && String(node.props.className).includes('mega-collapsible'))
  assert.deepEqual(collapsibles.map(node => text(node.children[0]).replace(/\s+/g, ' ').trim()), [
    'taskDetails',
    'input',
    'timeline',
    'executions 1',
    'events 1',
    'metadata',
  ])
  assert.ok(collapsibles.every(node => node.props.open === undefined), 'diagnostics start collapsed')
  const sections = collectWhere(view, node => node.type === 'section' && node.props.className === 'mega-detail-section')
  const titles = sections.map(section => text(section.children[0]).trim())
  for (const title of ['completionCriteria', 'result', 'progressReports', 'artifacts', 'actions', 'budget']) {
    assert.ok(titles.includes(title), `${title} stays visible`)
  }
  assert.ok(!titles.includes('objective'), 'the header already is the objective, so it is not repeated')
  assert.match(text(byClass(view, 'mega-detail-header')[0]), /Objective root/)
  assert.equal(byClass(view, 'mega-detail-columns').length, 1)
})

test('every dense view carries the model each agent actually used', () => {
  const boss = makeTask('root', {
    role: 'boss', status: 'running', childIds: ['a', 'w', 'p'],
    actualModel: { provider: 'mock', model: 'mock-boss', reasoningEffort: 'max' },
  })
  const admin = makeTask('a', {
    role: 'admin', parentId: 'root', status: 'running',
    actualModel: { provider: 'mock', model: 'mock-actual' },
    roleModel: { provider: 'mock', model: 'mock-selected' },
  })
  const worker = makeTask('w', {
    role: 'worker', parentId: 'a', status: 'running', metadata: { order: 1 },
    roleModel: { provider: 'mock', model: 'mock-worker' },
  })
  const pending = makeTask('p', { role: 'worker', parentId: 'a', status: 'pending', metadata: { order: 2 } })
  const tree = makeTree([boss, admin, worker, pending])
  const view = renderBoard({ trees: [tree], sessionId: 'session-a' })

  const tags = node => collectWhere(node, candidate => candidate.props.className === 'mega-model')
    .map(tag => `${tag.props['data-kind']}:${tag.props['data-mismatch'] ?? '-'}:${text(tag).trim()}`)
  const expected = ['actual:false:mock-boss · max', 'actual:true:mock-actual', 'selected:false:mock-worker', 'inherit:-:roleModelInherit']

  // The compact organization chart, the status cards, and the detail header.
  assert.deepEqual(byClass(view, 'mega-chart-node').map(tags), expected.map(line => [line]))
  // Cards follow the seven-status order, then priority, order, creation, and ID.
  assert.deepEqual(byClass(view, 'mega-task-card').map(tags), [
    ['inherit:-:roleModelInherit'], ['actual:true:mock-actual'], ['actual:false:mock-boss · max'], ['selected:false:mock-worker'],
  ])
  assert.deepEqual(tags(byClass(view, 'mega-detail-id')[0]), ['actual:false:mock-boss · max'])

  const adminTag = tags(byClass(view, 'mega-chart-node')[1])
  assert.equal(adminTag.length, 1)
  const tooltip = collectWhere(byClass(view, 'mega-chart-node')[1], candidate => candidate.props.className === 'mega-model')[0].props.title
  assert.equal(tooltip, 'actualModel: mock/mock-actual · modelMismatch')

  // The detailed organization list shows the same lines.
  const detailed = { ...reactStub(), useState: initial => [initial === 'compact' ? 'detailed' : initial, () => {}] }
  const list = materialize(createTaskViews(detailed).OrganizationTree({ tree, selectedTaskId: null, onSelect: () => {}, t }))
  assert.deepEqual(byClass(list, 'mega-org-node').map(tags), expected.map(line => [line]))

  // The details keep both facts apart: what ran, and what Mega selected.
  const React = reactStub()
  const { TaskDetails } = createDetailViews(React, createTaskViews(React))
  const details = materialize(TaskDetails({ task: admin, tree, t, locale: 'en', run: () => {}, pending: null }))
  const facts = text(byClass(details, 'mega-definition-list')[0]).replace(/\s+/g, ' ')
  assert.match(facts, /actualModel mock\/mock-actual/)
  assert.match(facts, /roleModel mock\/mock-selected/)
  const bossFacts = text(byClass(materialize(TaskDetails({ task: boss, tree, t, locale: 'en', run: () => {}, pending: null })), 'mega-definition-list')[0]).replace(/\s+/g, ' ')
  assert.match(bossFacts, /actualModel mock\/mock-boss · max/)
  assert.doesNotMatch(bossFacts, /roleModel /, 'the Boss has no selected child route')
})

test('a Session organization tree marks the open conversation and switches to the clicked Agent', () => {
  const boss = makeTask('root', { role: 'boss', status: 'running', childIds: ['admin'] })
  const admin = makeTask('admin', {
    role: 'admin', parentId: 'root', status: 'running', executionEntityId: 'mega-admin', childIds: ['worker', 'pending'],
  })
  const worker = makeTask('worker', {
    role: 'worker', parentId: 'admin', status: 'running', executionEntityId: 'mega-worker', metadata: { order: 1 },
  })
  const pending = makeTask('pending', { role: 'worker', parentId: 'admin', status: 'pending', metadata: { order: 2 } })
  const tree = makeTree([boss, admin, worker, pending])
  const opened = []
  const navigation = { openSession: target => opened.push(target) }
  const sessions = {
    list: { subscribe: () => () => {} },
    subagentAddress: id => id === 'mega-admin'
      ? { parentSessionId: 'session-a', childSessionId: id, mode: 'continuable' }
      : undefined,
  }
  const hadFrame = typeof globalThis.requestAnimationFrame === 'function'
  const frame = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = () => {}
  try {
    const adminView = renderBoard({ trees: [tree], sessionId: 'mega-admin', navigation, sessions })
    const nodes = byClass(adminView, 'mega-chart-node')
    assert.deepEqual(nodes.map(node => node.props['data-current']), ['false', 'true', 'false', 'false'],
      'the Admin conversation marks the Admin node')
    assert.equal(byClass(adminView, 'mega-org-current').length, 1)
    assert.equal(withClass(adminView, 'mega-org-legend-hint').length, 1)

    nodes[2].props.onClick()
    nodes[0].props.onClick()
    nodes[1].props.onClick()
    nodes[3].props.onClick()
    assert.deepEqual(opened, [
      { parentSessionId: 'mega-admin', childSessionId: 'mega-worker', mode: 'continuable' },
      'session-a',
    ], 'a Worker opens through its Admin, the Boss opens its own Session, and nothing else navigates')

    const bossView = renderBoard({ trees: [tree], sessionId: 'session-a', navigation, sessions })
    assert.deepEqual(byClass(bossView, 'mega-chart-node').map(node => node.props['data-current']), ['true', 'false', 'false', 'false'])
    byClass(bossView, 'mega-chart-node')[1].props.onClick()
    assert.deepEqual(opened.at(-1), { parentSessionId: 'session-a', childSessionId: 'mega-admin', mode: 'continuable' })

    const globalView = renderBoard({ trees: [tree], navigation, sessions })
    byClass(globalView, 'mega-chart-node')[2].props.onClick()
    assert.equal(opened.length, 3, 'the global board has no conversation to switch')
    assert.equal(withClass(globalView, 'mega-org-legend-hint').length, 0)
    assert.equal(byClass(globalView, 'mega-org-current').length, 0)

    // The detailed list carries the same mark.
    const detailed = { ...reactStub(), useState: initial => [initial === 'compact' ? 'detailed' : initial, () => {}] }
    const list = materialize(createTaskViews(detailed).OrganizationTree({
      tree, selectedTaskId: null, currentTaskId: 'worker', linked: true, onSelect: () => {}, t,
    }))
    assert.deepEqual(byClass(list, 'mega-org-node').map(node => node.props['data-current']), ['false', 'false', 'true', 'false'])
  } finally {
    if (hadFrame) globalThis.requestAnimationFrame = frame
    else delete globalThis.requestAnimationFrame
  }
})
