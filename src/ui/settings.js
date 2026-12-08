import { formatNumber } from './task-views.js'
import {
  ROLE_MODEL_ROLES,
  catalogEfforts,
  catalogGroups,
  catalogModels,
  parseAgentLimitInput,
  roleModelLabel,
  roleModelRequest,
} from './model.js'

const EMPTY_CATALOG = Object.freeze({ loading: false, groups: [], failures: [], error: null, reload() {} })

export function createSettingsViews(React, model) {
  const h = React.createElement
  const { budgetOverrideRequest, parseBudgetInput } = model

  const inputValue = value => value === null || value === undefined ? '' : String(value)
  const tokenLimit = (value, t, locale) => value === null || value === undefined
    ? t('unlimited')
    : `${formatNumber(value, locale)} ${t('tokens')}`

  function DefaultBudgetForm({ value, t, locale, run, pending, createCommandId }) {
    const [input, setInput] = React.useState(inputValue(value))
    const [formError, setFormError] = React.useState(null)
    const inputId = React.useId()
    const helpId = React.useId()

    React.useEffect(() => {
      setInput(inputValue(value))
      setFormError(null)
    }, [value])

    const submit = async event => {
      event.preventDefault()
      const parsed = parseBudgetInput(input)
      if (!parsed.ok) {
        setFormError(parsed.error)
        return
      }
      setFormError(null)
      await run({
        type: 'set_default_budget',
        commandId: createCommandId(),
        limit: parsed.value,
      })
    }

    return h('form', { className: 'mega-settings-default', onSubmit: submit, noValidate: true },
      h('div', { className: 'mega-settings-heading' },
        h('h2', { id: 'mega-default-budget-title' }, t('defaultBudget')),
        h('span', { className: 'mega-settings-current' }, `${t('currentValue')}: ${tokenLimit(value, t, locale)}`)),
      h('div', { className: 'mega-settings-controls' },
        h('div', { className: 'mega-form-row mega-settings-input' },
          h('label', { htmlFor: inputId }, t('defaultBudget')),
          h('input', {
            id: inputId,
            className: 'mega-input',
            type: 'text',
            inputMode: 'numeric',
            autoComplete: 'off',
            value: input,
            placeholder: t('unlimited'),
            disabled: Boolean(pending),
            'aria-describedby': helpId,
            'aria-invalid': formError ? true : undefined,
            onChange: event => { setInput(event.target.value); setFormError(null) },
          }),
          h('p', { id: helpId, className: 'mega-form-help' }, t('defaultBudgetHelp'))),
        h('button', {
          type: 'submit',
          className: 'mega-button',
          'data-variant': 'primary',
          disabled: Boolean(pending),
        }, pending === 'set_default_budget' ? t('actionPending') : t('saveBudget'))),
      formError ? h('p', { className: 'mega-settings-error', role: 'alert' }, t('invalidBudget')) : null)
  }

  function TreeAgentLimitForm({ value, t, locale, run, pending, createCommandId }) {
    const [input, setInput] = React.useState(inputValue(value))
    const [formError, setFormError] = React.useState(null)
    const inputId = React.useId()
    const helpId = React.useId()

    React.useEffect(() => {
      setInput(inputValue(value))
      setFormError(null)
    }, [value])

    const submit = async event => {
      event.preventDefault()
      const parsed = parseAgentLimitInput(input)
      if (!parsed.ok) {
        setFormError(parsed.error)
        return
      }
      setFormError(null)
      await run({
        type: 'set_tree_agent_limit',
        commandId: createCommandId(),
        limit: parsed.value,
      })
    }

    return h('form', { className: 'mega-settings-default', onSubmit: submit, noValidate: true },
      h('div', { className: 'mega-settings-heading' },
        h('h2', { id: 'mega-agent-limit-title' }, t('agentLimit')),
        h('span', { className: 'mega-settings-current' }, `${t('currentValue')}: ${formatNumber(value, locale)}`)),
      h('div', { className: 'mega-settings-controls' },
        h('div', { className: 'mega-form-row mega-settings-input' },
          h('label', { htmlFor: inputId }, t('agentLimit')),
          h('input', {
            id: inputId,
            className: 'mega-input',
            type: 'text',
            inputMode: 'numeric',
            autoComplete: 'off',
            value: input,
            placeholder: t('positiveInteger'),
            disabled: Boolean(pending),
            'aria-describedby': helpId,
            'aria-invalid': formError ? true : undefined,
            onChange: event => { setInput(event.target.value); setFormError(null) },
          }),
          h('p', { id: helpId, className: 'mega-form-help' }, t('agentLimitHelp'))),
        h('button', {
          type: 'submit',
          className: 'mega-button',
          'data-variant': 'primary',
          disabled: Boolean(pending),
        }, pending === 'set_tree_agent_limit' ? t('actionPending') : t('saveAgentLimit'))),
      formError ? h('p', { className: 'mega-settings-error', role: 'alert' }, t('invalidAgentLimit')) : null)
  }

  function TreeBudgetForm({ tree, override, t, locale, run, pending, createCommandId, formatDate }) {
    const initialMode = override ? (override.limit === null ? 'unlimited' : 'custom') : 'inherit'
    const [mode, setMode] = React.useState(initialMode)
    const [input, setInput] = React.useState(inputValue(override?.limit))
    const [formError, setFormError] = React.useState(null)
    const modeId = React.useId()
    const inputId = React.useId()

    React.useEffect(() => {
      setMode(override ? (override.limit === null ? 'unlimited' : 'custom') : 'inherit')
      setInput(inputValue(override?.limit))
      setFormError(null)
    }, [tree.id, override?.limit, override?.updatedAt])

    const submit = async event => {
      event.preventDefault()
      let limit = null
      if (mode === 'custom') {
        const parsed = parseBudgetInput(input)
        if (!parsed.ok || parsed.value === null) {
          setFormError('invalid_budget')
          return
        }
        limit = parsed.value
      }
      setFormError(null)
      await run(budgetOverrideRequest({
        commandId: createCommandId(),
        treeId: tree.id,
        mode,
        limit,
      }))
    }

    const used = typeof tree.budget === 'number' && Number.isFinite(tree.budget) ? tree.budget : 0
    const overrideValue = !override
      ? t('inheritDefault')
      : override.limit === null
        ? t('explicitUnlimited')
        : `${formatNumber(override.limit, locale)} ${t('tokens')}`

    return h('article', { className: 'mega-settings-tree' },
      h('div', { className: 'mega-settings-tree-heading' },
        h('div', { className: 'mega-settings-tree-title' },
          h('h3', null, tree.title),
          h('code', null, tree.bossSessionId)),
        h('span', {
          className: 'mega-status',
          'data-status': tree.budgetSource === 'override' ? 'ready' : 'pending',
        }, tree.budgetSource === 'override' ? t('sourceOverride') : t('sourceDefault'))),
      h('dl', { className: 'mega-settings-values' },
        h('div', null, h('dt', null, t('used')), h('dd', null, `${formatNumber(used, locale)} ${t('tokens')}`)),
        h('div', null, h('dt', null, t('effectiveLimit')), h('dd', null, tokenLimit(tree.budgetLimit, t, locale))),
        h('div', null, h('dt', null, t('savedOverride')), h('dd', null, overrideValue)),
        override
          ? h('div', null, h('dt', null, t('updated')), h('dd', null, formatDate(override.updatedAt, locale)))
          : null),
      h('form', { className: 'mega-settings-tree-form', onSubmit: submit, noValidate: true },
        h('div', { className: 'mega-settings-controls' },
          h('div', { className: 'mega-form-row mega-settings-mode' },
            h('label', { htmlFor: modeId }, t('overrideMode')),
            h('select', {
              id: modeId,
              className: 'mega-input',
              value: mode,
              disabled: Boolean(pending),
              onChange: event => { setMode(event.target.value); setFormError(null) },
            },
              h('option', { value: 'inherit' }, t('inheritDefault')),
              h('option', { value: 'custom' }, t('customLimit')),
              h('option', { value: 'unlimited' }, t('explicitUnlimited')))),
          mode === 'custom'
            ? h('div', { className: 'mega-form-row mega-settings-input' },
                h('label', { htmlFor: inputId }, t('customLimit')),
                h('input', {
                  id: inputId,
                  className: 'mega-input',
                  type: 'text',
                  inputMode: 'numeric',
                  autoComplete: 'off',
                  value: input,
                  placeholder: t('positiveInteger'),
                  disabled: Boolean(pending),
                  'aria-invalid': formError ? true : undefined,
                  onChange: event => { setInput(event.target.value); setFormError(null) },
                }))
            : null,
          h('button', {
            type: 'submit',
            className: 'mega-button',
            'data-variant': mode === 'inherit' ? undefined : 'primary',
            disabled: Boolean(pending),
          }, pending === 'set_tree_budget' || pending === 'clear_tree_budget'
            ? t('actionPending')
            : mode === 'inherit' ? t('clearOverride') : t('saveBudget'))),
        formError ? h('p', { className: 'mega-settings-error', role: 'alert' }, t('invalidBudget')) : null))
  }

  function RoleModelForm({ role, selection, catalog, t, run, pending, createCommandId }) {
    const groups = catalogGroups(catalog)
    const saved = selection ?? null
    const [mode, setMode] = React.useState(saved ? 'custom' : 'inherit')
    const [provider, setProvider] = React.useState(saved?.provider ?? groups[0]?.id ?? '')
    const [model, setModel] = React.useState(saved?.model ?? '')
    const [effort, setEffort] = React.useState(saved?.reasoningEffort ?? '')
    const [formError, setFormError] = React.useState(null)
    // An accepted clear hides the action immediately, instead of keeping a
    // "clear" button until the next authoritative snapshot drops the default.
    const [cleared, setCleared] = React.useState(false)
    const modeId = React.useId()
    const providerId = React.useId()
    const modelId = React.useId()
    const effortId = React.useId()

    React.useEffect(() => {
      setMode(saved ? 'custom' : 'inherit')
      setProvider(saved?.provider ?? groups[0]?.id ?? '')
      setModel(saved?.model ?? '')
      setEffort(saved?.reasoningEffort ?? '')
      setCleared(false)
      setFormError(null)
    }, [role, saved?.provider, saved?.model, saved?.reasoningEffort, catalog])

    // A saved route that the current catalog no longer advertises stays visible
    // as an unavailable option instead of silently disappearing.
    const withSaved = (options, savedId) => savedId && !options.some(option => option.id === savedId)
      ? [...options, { id: savedId, name: savedId, unavailable: true }]
      : options
    const matchesSaved = Boolean(saved) && provider === saved.provider && model === saved.model
    const providerOptions = withSaved(groups, saved?.provider)
    const modelOptions = withSaved(catalogModels(catalog, provider), matchesSaved ? saved.model : null)
    const effortOptions = withSaved(catalogEfforts(catalog, provider, model), matchesSaved ? saved.reasoningEffort : null)
    const optionLabel = option => option.unavailable ? `${option.name} (${t('modelUnavailable')})` : option.name

    // The action exists only when it would do something: a saved default can be
    // cleared, and a custom route can be saved. Everything else shows no button.
    const showClear = mode === 'inherit' && Boolean(saved) && !cleared
    const showAction = showClear || mode === 'custom'
    // An accepted clear is shown as inherited right away, so the row never
    // claims a saved route while offering no action for it.
    const displayed = cleared ? null : saved

    const submit = async event => {
      event.preventDefault()
      if (!showAction) return
      const request = roleModelRequest({
        commandId: createCommandId(), role, mode, provider, model, reasoningEffort: effort,
      })
      if (!request.ok) {
        setFormError(request.error)
        return
      }
      setFormError(null)
      const accepted = await run(request.value)
      if (accepted && request.value.selection === null) setCleared(true)
    }

    return h('article', { className: 'mega-settings-role' },
      h('div', { className: 'mega-settings-tree-heading' },
        h('div', { className: 'mega-settings-tree-title' },
          h('h3', null, t(`role.${role}`)),
          h('span', { className: 'mega-settings-current' },
            displayed ? roleModelLabel(displayed) : t(role === 'boss' ? 'roleModelSession' : 'roleModelInherit'))),
        h('span', { className: 'mega-status', 'data-status': displayed ? 'ready' : 'pending' },
          displayed ? t('roleModelCustom') : t(role === 'boss' ? 'roleModelSession' : 'roleModelInherit'))),
      h('form', { className: 'mega-settings-tree-form', onSubmit: submit, noValidate: true },
        h('div', { className: 'mega-settings-controls' },
          h('div', { className: 'mega-form-row mega-settings-mode' },
            h('label', { htmlFor: modeId }, t('roleModelMode')),
            h('select', {
              id: modeId,
              className: 'mega-input',
              value: mode,
              disabled: Boolean(pending),
              onChange: event => { setMode(event.target.value); setFormError(null) },
            },
              h('option', { value: 'inherit' }, t(role === 'boss' ? 'roleModelSession' : 'roleModelInherit')),
              h('option', { value: 'custom' }, t('roleModelCustom')))),
          mode === 'custom'
            ? h('div', { className: 'mega-form-row mega-settings-input' },
                h('label', { htmlFor: providerId }, t('roleModelProvider')),
                h('select', {
                  id: providerId,
                  className: 'mega-input',
                  value: provider,
                  disabled: Boolean(pending),
                  onChange: event => {
                    const next = event.target.value
                    setProvider(next)
                    setModel(catalogModels(catalog, next)[0]?.id ?? '')
                    setEffort('')
                    setFormError(null)
                  },
                },
                  providerOptions.length
                    ? providerOptions.map(option => h('option', { key: option.id, value: option.id, disabled: Boolean(option.unavailable) }, optionLabel(option)))
                    : h('option', { value: '' }, t('noModels'))))
            : null,
          mode === 'custom'
            ? h('div', { className: 'mega-form-row mega-settings-input' },
                h('label', { htmlFor: modelId }, t('roleModelModel')),
                h('select', {
                  id: modelId,
                  className: 'mega-input',
                  value: model,
                  disabled: Boolean(pending),
                  onChange: event => { setModel(event.target.value); setEffort(''); setFormError(null) },
                },
                  h('option', { value: '' }, t('selectModel')),
                  modelOptions.map(option => h('option', { key: option.id, value: option.id, disabled: Boolean(option.unavailable) }, optionLabel(option)))))
            : null,
          mode === 'custom' && effortOptions.length
            ? h('div', { className: 'mega-form-row mega-settings-mode' },
                h('label', { htmlFor: effortId }, t('roleModelEffort')),
                h('select', {
                  id: effortId,
                  className: 'mega-input',
                  value: effort,
                  disabled: Boolean(pending),
                  onChange: event => { setEffort(event.target.value); setFormError(null) },
                },
                  h('option', { value: '' }, t('effortDefault')),
                  effortOptions.map(option => h('option', { key: option.id, value: option.id, disabled: Boolean(option.unavailable) }, optionLabel(option)))))
            : null,
          // Only a saved default can be cleared: an inherited role shows no
          // action at all instead of a button that would submit a no-op.
          showAction
            ? h('button', {
                type: 'submit',
                className: 'mega-button',
                'data-variant': mode === 'inherit' ? undefined : 'primary',
                disabled: Boolean(pending),
              }, pending === 'set_role_model'
                ? t('actionPending')
                : mode === 'inherit' ? t('clearRoleModel') : t('saveRoleModel'))
            : null),
        formError
          ? h('p', { className: 'mega-settings-error', role: 'alert' },
              t(formError === 'invalid_role' ? 'invalidRole' : 'modelRequired'))
          : null))
  }

  function MegaSettings({ snapshot, t, run, pending, createCommandId, formatDate, locale, catalog = EMPTY_CATALOG }) {
    const settings = snapshot?.settings
    const defaultBudget = settings?.defaultBudget ?? null
    const agentLimit = settings?.maxTreeAgents ?? null
    const overrides = Array.isArray(settings?.overrides) ? settings.overrides : []
    const overridesByTree = new Map(overrides.map(override => [override.treeId ?? `boss:${override.sessionId}`, override]))
    const roleModels = settings?.roleModels ?? {}
    const trees = snapshot?.trees ?? []
    const failures = Array.isArray(catalog.failures) ? catalog.failures : []

    return h('div', { className: 'mega-settings' },
      h('section', { className: 'mega-panel', 'aria-labelledby': 'mega-role-models-title' },
        h('div', { className: 'mega-panel-heading' },
          h('h2', { id: 'mega-role-models-title' }, t('roleModels')),
          h('button', {
            type: 'button',
            className: 'mega-button',
            'data-small': 'true',
            disabled: Boolean(catalog.loading),
            onClick: () => catalog.reload?.(),
          }, catalog.loading ? t('actionPending') : t('reloadModels'))),
        h('p', { className: 'mega-form-help' }, t('roleModelsHelp')),
        catalog.error
          ? h('p', { className: 'mega-settings-error', role: 'alert' }, `${t('modelCatalogError')}: ${catalog.error}`)
          : null,
        failures.length
          ? h('p', { className: 'mega-form-help' },
              `${t('modelCatalogFailures')}: ${failures.map(failure => `${failure.name} (${failure.message})`).join(' · ')}`)
          : null,
        h('div', { className: 'mega-settings-role-list' }, ROLE_MODEL_ROLES.map(role => h(RoleModelForm, {
          key: role,
          role,
          selection: roleModels[role] ?? null,
          catalog,
          t,
          run,
          pending,
          createCommandId,
        })))),
      h('section', { className: 'mega-panel', 'aria-labelledby': 'mega-agent-limit-title' },
        h(TreeAgentLimitForm, {
          value: agentLimit,
          t,
          locale,
          run,
          pending,
          createCommandId,
        })),
      h('section', { className: 'mega-panel', 'aria-labelledby': 'mega-default-budget-title' },
        h(DefaultBudgetForm, {
          value: defaultBudget,
          t,
          locale,
          run,
          pending,
          createCommandId,
        }),
        h('p', { className: 'mega-form-help mega-settings-hot-save' }, t('budgetHotSaveHelp'))),
      h('section', { className: 'mega-panel', 'aria-labelledby': 'mega-tree-budgets-title' },
        h('div', { className: 'mega-panel-heading' },
          h('h2', { id: 'mega-tree-budgets-title' }, t('treeBudgets')),
          h('span', { className: 'mega-column-count' }, trees.length)),
        trees.length
          ? h('div', { className: 'mega-settings-tree-list' }, trees.map(tree => h(TreeBudgetForm, {
              key: tree.id,
              tree,
              override: overridesByTree.get(tree.id),
              t,
              locale,
              run,
              pending,
              createCommandId,
              formatDate,
            })))
          : h('p', { className: 'mega-form-help' }, t('noTreeBudgets'))))
  }

  return { MegaSettings }
}
