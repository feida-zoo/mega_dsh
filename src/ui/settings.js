import { formatNumber } from './task-views.js'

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
        sessionId: tree.bossSessionId,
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

  function MegaSettings({ snapshot, t, run, pending, createCommandId, formatDate, locale }) {
    const settings = snapshot?.settings
    const defaultBudget = settings?.defaultBudget ?? null
    const overrides = Array.isArray(settings?.overrides) ? settings.overrides : []
    const overridesBySession = new Map(overrides.map(override => [override.sessionId, override]))
    const trees = snapshot?.trees ?? []

    return h('div', { className: 'mega-settings' },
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
              override: overridesBySession.get(tree.bossSessionId),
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
