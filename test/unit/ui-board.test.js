import test from 'node:test'
import assert from 'node:assert/strict'
import { createMegaBoard } from '../../src/ui/board.js'
import { formatNumber } from '../../src/ui/task-views.js'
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

function renderBoard({ trees, sessionId, mainTab = 'board', archivedSessionIds = [] }) {
  const snapshot = {
    revision: 7,
    trees,
    bindings: [{ sessionId: 'session-a', executionMode: 'mega' }],
    capabilities: { dynamicOrganization: true, nativeSubagents: true },
    recovery: { batches: [], interrupted: [] },
    settings: { defaultBudget: null, overrides: [] },
  }
  const { MegaBoard } = createMegaBoard(reactStub({ snapshot, mainTab }), {}, locale)
  const useWorkspaces = selector => selector({ archivedSessionIds })
  return materialize(MegaBoard(sessionId ? { sessionId, useWorkspaces } : { useWorkspaces }))
}

const buttons = view => collectWhere(view, node => node.type === 'button').map(node => text(node).trim())
const byClass = (view, className) => collectWhere(view, node => node.props.className === className)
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
  assert.equal(bossList(multiView).length, 1, 'multiple objectives retain a Session history selector')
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
