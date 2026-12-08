import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetOverrideRequest, parseBudgetInput } from '../../src/ui/model.js'
import { createSettingsViews } from '../../src/ui/settings.js'
import { createMegaBoard } from '../../src/ui/board.js'
import { collect, collectWhere, materialize, reactStub, text } from './helpers/view-harness.js'

const t = key => key
const formatDate = (value, locale) => `${locale}:${value}`

const catalog = {
  loading: false,
  error: null,
  failures: [],
  reload() {},
  groups: [{
    id: 'mock',
    name: 'Mock',
    models: [
      { id: 'mock', name: 'Mock' },
      {
        id: 'mock-admin',
        name: 'Mock Admin',
        reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' },
      },
    ],
  }],
}

function renderSettings(snapshot, requests, modelCatalog = catalog) {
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
    catalog: modelCatalog,
  })
  return materialize(element)
}

function roleForms(view) {
  return collectWhere(view, node => typeof node.props.className === 'string' && node.props.className.split(' ').includes('mega-settings-role'))
}

function optionValues(select) {
  return collect(select, 'option').map(option => option.props.value)
}

function submitButtons(node) {
  return collectWhere(node, candidate => candidate.type === 'button' && candidate.props.type === 'submit')
}

test('settings forms emit the exact default and per-tree hot-save action contracts', async () => {
  const requests = []
  const snapshot = {
    settings: {
      defaultBudget: null,
      maxTreeAgents: 64,
      overrides: [
        { sessionId: 'boss-custom', limit: 250, updatedAt: 20 },
        { sessionId: 'boss-unlimited', treeId: 'boss:boss-unlimited', limit: null, updatedAt: 30 },
      ],
      roleModels: {
        boss: null,
        admin: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' },
        worker: null,
      },
    },
    trees: [
      { id: 'boss:boss-inherit', title: 'Inherit', bossSessionId: 'boss-inherit', budget: 10, budgetLimit: null, budgetSource: 'default' },
      { id: 'boss:boss-custom', title: 'Custom', bossSessionId: 'boss-custom', budget: 20, budgetLimit: 250, budgetSource: 'override' },
      { id: 'boss:boss-unlimited', title: 'Unlimited', bossSessionId: 'boss-unlimited', budget: 30, budgetLimit: null, budgetSource: 'override' },
    ],
  }
  const view = renderSettings(snapshot, requests)
  const forms = collect(view, 'form')
  assert.equal(forms.length, 8, 'three role forms, the Agent limit form, the default budget form and three tree forms')
  // An unset role has nothing to clear, so it renders no action at all.
  assert.equal(submitButtons(view).length, 6, 'Admin save, Agent limit, default budget and three tree forms')

  for (const form of forms) await form.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(requests, [
    { type: 'set_role_model', commandId: 'command-1', role: 'admin', selection: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' } },
    { type: 'set_tree_agent_limit', commandId: 'command-2', limit: 64 },
    { type: 'set_default_budget', commandId: 'command-3', limit: null },
    { type: 'clear_tree_budget', commandId: 'command-4', treeId: 'boss:boss-inherit' },
    { type: 'set_tree_budget', commandId: 'command-5', treeId: 'boss:boss-custom', limit: 250 },
    { type: 'set_tree_budget', commandId: 'command-6', treeId: 'boss:boss-unlimited', limit: null },
  ])

  const copy = text(view)
  assert.match(copy, /Current value|currentValue/)
  assert.match(copy, /250 tokens/)
  assert.match(copy, /sourceDefault/)
  assert.match(copy, /sourceOverride/)
  assert.match(copy, /explicitUnlimited/)
  assert.match(copy, /budgetHotSaveHelp/)
  assert.match(copy, /agentLimitHelp/)
  assert.match(copy, /roleModelsHelp/)
  assert.match(copy, /mock-admin · high/)
  // Three tree modes, three role modes, and provider/model/effort only for the configured role.
  assert.equal(collect(view, 'select').length, 9)
})

test('the per-tree Agent limit form saves a positive integer and never submits an empty value', async () => {
  const requests = []
  const snapshot = settings => ({ settings: { defaultBudget: null, overrides: [], roleModels: { boss: null, admin: null, worker: null }, ...settings }, trees: [] })
  const saved = renderSettings(snapshot({ maxTreeAgents: 64 }), requests)
  const [agentLimitForm] = collectWhere(saved, node => node.type === 'form' && collect(node, 'h2').some(heading => text(heading) === 'agentLimit'))
  assert.ok(agentLimitForm, 'the Agent limit form renders its own heading')
  assert.match(text(saved), /currentValue: 64/)
  const [input] = collect(agentLimitForm, 'input')
  assert.equal(input.props.value, '64')
  assert.equal(input.props.placeholder, 'positiveInteger')
  await agentLimitForm.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(requests, [{ type: 'set_tree_agent_limit', commandId: 'command-1', limit: 64 }])

  // An absent or empty value is not "unlimited": nothing is submitted.
  const missingRequests = []
  const missing = renderSettings(snapshot({}), missingRequests)
  const [missingForm] = collectWhere(missing, node => node.type === 'form' && collect(node, 'h2').some(heading => text(heading) === 'agentLimit'))
  assert.equal(collect(missingForm, 'input')[0].props.value, '')
  await missingForm.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(missingRequests, [])
})

test('role model forms render the Host catalog and keep an unadvertised saved route visible', async () => {
  const requests = []
  const snapshot = {
    settings: {
      defaultBudget: null,
      overrides: [],
      roleModels: {
        boss: { provider: 'gone', model: 'gone-boss' },
        admin: { provider: 'mock', model: 'mock-admin' },
        worker: null,
      },
    },
    trees: [],
  }
  const view = renderSettings(snapshot, requests)
  const [boss, admin, worker] = roleForms(view)
  assert.equal(roleForms(view).length, 3)

  // Boss: a saved provider that left the catalog stays visible but unavailable.
  const bossSelects = collect(boss, 'select')
  assert.deepEqual(bossSelects.map(select => select.props.value), ['custom', 'gone', 'gone-boss'])
  assert.deepEqual(optionValues(bossSelects[1]), ['mock', 'gone'])
  assert.equal(collect(bossSelects[1], 'option')[1].props.disabled, true)
  assert.equal(collect(bossSelects[2], 'option')[1].props.disabled, true)
  assert.match(text(boss), /gone-boss/)

  // Admin: the saved route is advertised, and its effort row follows the model's own levels.
  const adminSelects = collect(admin, 'select')
  assert.deepEqual(adminSelects.map(select => select.props.value), ['custom', 'mock', 'mock-admin', ''])
  assert.deepEqual(optionValues(adminSelects[2]), ['', 'mock', 'mock-admin'])
  assert.deepEqual(optionValues(adminSelects[3]), ['', 'low', 'high'])
  assert.deepEqual(optionValues(adminSelects[1]), ['mock'])

  // Worker: inherit mode exposes no route controls and, with no saved default,
  // no action either — there would be nothing to clear.
  assert.deepEqual(collect(worker, 'select').map(select => select.props.value), ['inherit'])
  assert.equal(submitButtons(worker).length, 0)
  assert.equal(submitButtons(boss).length, 1)
  assert.equal(submitButtons(admin).length, 1)

  // The effort row exists exactly for a model that advertises efforts.
  const effortView = renderSettings({
    settings: {
      defaultBudget: null,
      overrides: [],
      roleModels: { boss: null, admin: null, worker: { provider: 'mock', model: 'mock-admin', reasoningEffort: 'high' } },
    },
    trees: [],
  }, [])
  const effortSelects = collect(roleForms(effortView)[2], 'select')
  assert.deepEqual(effortSelects.map(select => select.props.value), ['custom', 'mock', 'mock-admin', 'high'])
  assert.deepEqual(optionValues(effortSelects[3]), ['', 'low', 'high'])

  // A model without reasoning metadata offers no effort row at all.
  const plainView = renderSettings({
    settings: {
      defaultBudget: null,
      overrides: [],
      roleModels: { boss: { provider: 'mock', model: 'mock' }, admin: null, worker: null },
    },
    trees: [],
  }, [])
  assert.deepEqual(collect(roleForms(plainView)[0], 'select').map(select => select.props.value), ['custom', 'mock', 'mock'])

  for (const form of collect(view, 'form')) await form.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(requests[0], { type: 'set_role_model', commandId: 'command-1', role: 'boss', selection: { provider: 'gone', model: 'gone-boss' } })
  assert.deepEqual(requests[1].selection, { provider: 'mock', model: 'mock-admin' })
  // The unset Worker form stays silent even when submitted programmatically.
  assert.equal(requests.some(request => request.role === 'worker'), false)

  // After a clear the snapshot reports no default, so the action disappears and
  // the row reads as inherited until a new route is saved.
  const clearedView = renderSettings({
    settings: {
      defaultBudget: null,
      overrides: [],
      roleModels: { boss: null, admin: null, worker: null },
    },
    trees: [],
  }, [])
  for (const role of roleForms(clearedView)) {
    assert.equal(submitButtons(role).length, 0)
    assert.deepEqual(collect(role, 'select').map(select => select.props.value), ['inherit'])
  }
  // Only the Agent limit and default-budget forms keep an action once every role is inherited.
  assert.equal(submitButtons(clearedView).length, 2)
})

test('role model forms report catalog failures and an empty catalog without inventing routes', async () => {
  const requests = []
  const view = renderSettings({
    settings: { defaultBudget: null, overrides: [], roleModels: { boss: null, admin: null, worker: null } },
    trees: [],
  }, requests, { loading: false, error: 'offline', failures: [{ id: 'mock', name: 'Mock', message: 'unauthorized' }], groups: [], reload() {} })
  assert.match(text(view), /modelCatalogError: offline/)
  assert.match(text(view), /modelCatalogFailures: Mock \(unauthorized\)/)
  const [boss] = collect(view, 'form')
  assert.deepEqual(collect(boss, 'select').map(select => select.props.value), ['inherit'])
  // Nothing is saved and the catalog is empty, so no role offers an action.
  assert.equal(submitButtons(boss).length, 0)
  await boss.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(requests, [])
})

test('settings tolerate an empty active tree list and retain the default form', () => {
  const requests = []
  const view = renderSettings({ settings: { defaultBudget: 100, maxTreeAgents: 64, overrides: [] } }, requests)
  assert.equal(collect(view, 'form').length, 5)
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
    settings: { defaultBudget: null, maxTreeAgents: 64, overrides: [], roleModels: { boss: null, admin: null, worker: null } },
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

test('global Mega settings defaults to Settings and the Session view stays board-only', () => {
  const { MegaBoard } = createMegaBoard(reactStub(), {}, locale)
  const globalView = materialize(MegaBoard({}))
  const tabs = collectWhere(globalView, node => node.props.role === 'tab')
  assert.deepEqual(tabs.map(tab => [tab.props.id, tab.props['aria-selected']]), [
    ['mega-settings-tab', true],
    ['mega-board-tab', false],
  ])
  assert.equal(collectWhere(globalView, node => node.props.id === 'mega-settings-panel').length, 1)
  assert.equal(collectWhere(globalView, node => node.props.id === 'mega-board-panel').length, 0)
  assert.match(text(globalView), /roleModelsHelp/)

  const sessionView = materialize(MegaBoard({ sessionId: 'ordinary' }))
  assert.equal(collectWhere(sessionView, node => node.props.role === 'tab').length, 0)
  assert.doesNotMatch(text(sessionView), /budgetHotSaveHelp/)
  assert.doesNotMatch(text(sessionView), /roleModelsHelp/)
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
  assert.match(copy, /roleModelsHelp/)
  assert.equal(collect(globalView, 'form').length, 6, 'three role forms, the Agent limit form, the default form and the visible tree form')
  assert.equal(collectWhere(globalView, node => node.props.id === 'mega-settings-tab')[0].props['aria-selected'], true)

  const ordinaryView = materialize(MegaBoard({ sessionId: 'ordinary', useWorkspaces }))
  assert.equal(collectWhere(ordinaryView, node => node.props.role === 'tab').length, 0)
  assert.equal(collect(ordinaryView, 'form').length, 0)
  assert.match(text(ordinaryView), /sessionNoMega/)
})
