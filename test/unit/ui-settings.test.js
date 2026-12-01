import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetOverrideRequest, parseBudgetInput } from '../../src/ui/model.js'
import { createSettingsViews } from '../../src/ui/settings.js'
import { createMegaBoard } from '../../src/ui/board.js'

function reactStub({ snapshot = null, mainTab = 'board' } = {}) {
  let nextId = 0
  return {
    Fragment: 'fragment',
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity) }
    },
    useState(initial) {
      if (snapshot && initial && typeof initial === 'object' && 'loading' in initial && 'snapshot' in initial) {
        return [{ loading: false, connected: true, snapshot, error: null }, () => {}]
      }
      if (initial === 'board') return [mainTab, () => {}]
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useId() {
      nextId += 1
      return `test-id-${nextId}`
    },
    useRef(initial) {
      return { current: initial }
    },
    useCallback(callback) {
      return callback
    },
    useMemo(factory) {
      return factory()
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      return getSnapshot()
    },
  }
}

function materialize(node) {
  if (node === null || node === undefined || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(materialize)
  if (typeof node.type === 'function') {
    return materialize(node.type({ ...node.props, children: node.children }))
  }
  return { ...node, children: node.children.map(materialize) }
}

function collect(node, type, matches = []) {
  if (!node || typeof node !== 'object') return matches
  if (Array.isArray(node)) {
    for (const child of node) collect(child, type, matches)
    return matches
  }
  if (node.type === type) matches.push(node)
  for (const child of node.children ?? []) collect(child, type, matches)
  return matches
}

function collectWhere(node, predicate, matches = []) {
  if (!node || typeof node !== 'object') return matches
  if (Array.isArray(node)) {
    for (const child of node) collectWhere(child, predicate, matches)
    return matches
  }
  if (predicate(node)) matches.push(node)
  for (const child of node.children ?? []) collectWhere(child, predicate, matches)
  return matches
}

function text(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join(' ')
  return text(node.children)
}

const t = key => key
const formatDate = (value, locale) => `${locale}:${value}`

function renderSettings(snapshot, requests) {
  const React = reactStub()
  const { MegaSettings } = createSettingsViews(React, { budgetOverrideRequest, parseBudgetInput })
  let command = 0
  const element = MegaSettings({
    snapshot,
    t,
    run: async request => {
      requests.push(request)
      return true
    },
    pending: null,
    createCommandId: () => `command-${++command}`,
    formatDate,
    locale: 'en',
  })
  return materialize(element)
}

test('settings forms emit the exact default and per-tree hot-save action contracts', async () => {
  const requests = []
  const snapshot = {
    settings: {
      defaultBudget: null,
      overrides: [
        { sessionId: 'boss-custom', limit: 250, updatedAt: 20 },
        { sessionId: 'boss-unlimited', limit: null, updatedAt: 30 },
      ],
    },
    trees: [
      { id: 'inherit', title: 'Inherit', bossSessionId: 'boss-inherit', budget: 10, budgetLimit: null, budgetSource: 'default' },
      { id: 'custom', title: 'Custom', bossSessionId: 'boss-custom', budget: 20, budgetLimit: 250, budgetSource: 'override' },
      { id: 'unlimited', title: 'Unlimited', bossSessionId: 'boss-unlimited', budget: 30, budgetLimit: null, budgetSource: 'override' },
    ],
  }
  const view = renderSettings(snapshot, requests)
  const forms = collect(view, 'form')
  assert.equal(forms.length, 4)

  for (const form of forms) await form.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(requests, [
    { type: 'set_default_budget', commandId: 'command-1', limit: null },
    { type: 'clear_tree_budget', commandId: 'command-2', sessionId: 'boss-inherit' },
    { type: 'set_tree_budget', commandId: 'command-3', sessionId: 'boss-custom', limit: 250 },
    { type: 'set_tree_budget', commandId: 'command-4', sessionId: 'boss-unlimited', limit: null },
  ])

  const copy = text(view)
  assert.match(copy, /Current value|currentValue/)
  assert.match(copy, /250 tokens/)
  assert.match(copy, /sourceDefault/)
  assert.match(copy, /sourceOverride/)
  assert.match(copy, /explicitUnlimited/)
  assert.match(copy, /budgetHotSaveHelp/)
  assert.equal(collect(view, 'select').length, 3)
})

test('settings tolerate an empty active tree list and retain the default form', () => {
  const requests = []
  const view = renderSettings({ settings: { defaultBudget: 100, overrides: [] }, trees: [] }, requests)
  assert.equal(collect(view, 'form').length, 1)
  assert.match(text(view), /100 tokens/)
  assert.match(text(view), /noTreeBudgets/)
  assert.equal(requests.length, 0)
})

const locale = {
  subscribe() { return () => {} },
  getSnapshot() { return { active: 'en' } },
  bind() { return t },
}

function boardSnapshot(trees) {
  return {
    revision: 1,
    trees,
    bindings: [{ sessionId: 'ordinary', executionMode: 'normal' }],
    capabilities: { dynamicOrganization: true, nativeSubagents: true },
    recovery: { batches: [], interrupted: [] },
    settings: { defaultBudget: null, overrides: [] },
  }
}

function boardTree(id, bossSessionId, title) {
  return {
    id,
    rootTaskId: id,
    bossSessionId,
    title,
    tasks: [],
    budget: 0,
    budgetLimit: null,
    budgetSource: 'default',
    failed: 0,
    blocked: 0,
  }
}

test('global Mega settings defaults to Board and the Session view stays board-only', () => {
  const { MegaBoard } = createMegaBoard(reactStub(), {}, locale)
  const globalView = materialize(MegaBoard({}))
  const tabs = collectWhere(globalView, node => node.props.role === 'tab')
  assert.deepEqual(tabs.map(tab => [tab.props.id, tab.props['aria-selected']]), [
    ['mega-board-tab', true],
    ['mega-settings-tab', false],
  ])
  assert.match(text(globalView), /title/)

  const sessionView = materialize(MegaBoard({ sessionId: 'ordinary' }))
  assert.equal(collectWhere(sessionView, node => node.props.role === 'tab').length, 0)
  assert.doesNotMatch(text(sessionView), /budgetHotSaveHelp/)
  assert.match(text(sessionView), /sessionTitle/)
})

test('global budget settings use active trees while ordinary Sessions receive no settings', () => {
  const archived = boardTree('archived', 'archived-session', 'Archived tree')
  const active = boardTree('active', 'active-session', 'Active tree')
  const snapshot = boardSnapshot([archived, active])
  const useWorkspaces = selector => selector({ archivedSessionIds: ['archived-session'] })
  const { MegaBoard } = createMegaBoard(reactStub({ snapshot, mainTab: 'settings' }), {}, locale)
  const globalView = materialize(MegaBoard({ useWorkspaces }))
  const copy = text(globalView)
  assert.match(copy, /Active tree/)
  assert.doesNotMatch(copy, /Archived tree/)
  assert.equal(collect(globalView, 'form').length, 2, 'default form plus the visible tree form')
  assert.equal(collectWhere(globalView, node => node.props.id === 'mega-settings-tab')[0].props['aria-selected'], true)

  const ordinaryView = materialize(MegaBoard({ sessionId: 'ordinary', useWorkspaces }))
  assert.equal(collectWhere(ordinaryView, node => node.props.role === 'tab').length, 0)
  assert.equal(collect(ordinaryView, 'form').length, 0)
  assert.match(text(ordinaryView), /sessionNoMega/)
})
