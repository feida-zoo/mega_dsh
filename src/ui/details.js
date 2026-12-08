import {
  adminActionRequest,
  actionableBlockedReasons,
  canAction,
  deliveryArtifacts,
  parseAdminForm,
  recentEvents,
  roleModelLabel,
  rootTask,
  taskActionRequest,
} from './model.js'
import { formatNumber } from './task-views.js'

export function createDetailViews(React, views) {
  const h = React.createElement
  const {
    ArtifactList,
    BudgetLine,
    DependencyChips,
    LongText,
    ModelTag,
    StatusBadge,
    ValuePre,
    formatDate,
  } = views

  function DetailSection({ title, children }) {
    return h('section', { className: 'mega-detail-section' },
      h('h3', null, title),
      children)
  }

  /** Low-frequency diagnostics stay in the DOM but start collapsed. */
  function Collapsible({ title, count = null, nested = false, children }) {
    return h('details', {
      className: nested ? 'mega-collapsible' : 'mega-detail-section mega-collapsible',
    },
      h('summary', { className: 'mega-collapsible-summary' },
        h('h3', null, title),
        count === null ? null : h('span', { className: 'mega-column-count' }, count)),
      h('div', { className: 'mega-collapsible-body' }, children))
  }

  function DefinitionList({ items }) {
    return h('dl', { className: 'mega-definition-list' }, items.flatMap(([label, value], index) => [
      h('dt', { key: `label-${index}` }, label),
      h('dd', { key: `value-${index}` }, value === null || value === undefined || value === '' ? '—' : value),
    ]))
  }

  function TaskActions({ task, t, run, pending }) {
    const [reason, setReason] = React.useState('')
    const [assigneeId, setAssigneeId] = React.useState('')
    const reasonId = React.useId()
    const assigneeInputId = React.useId()
    React.useEffect(() => {
      setReason('')
      setAssigneeId('')
    }, [task.id])

    const execute = type => {
      if (type === 'cancel' && !globalThis.confirm(t('confirmCancelTask'))) return
      void run(taskActionRequest({
        type,
        commandId: globalThis.crypto.randomUUID(),
        task,
        recursive: false,
        reason,
      }))
    }
    const retryLeft = (task.retry?.maxAttempts ?? 0) - task.attempt
    return h(DetailSection, { title: t('actions') },
      h('div', { className: 'mega-form-row' },
        h('label', { htmlFor: reasonId }, t('reason')),
        h('input', {
          id: reasonId,
          className: 'mega-input',
          value: reason,
          placeholder: t('reasonPlaceholder'),
          onChange: event => setReason(event.target.value),
        })),
      h('div', { className: 'mega-action-bar' },
        h('button', {
          type: 'button', className: 'mega-button',
          disabled: Boolean(pending) || !canAction(task, 'pause'),
          onClick: () => execute('pause'),
        }, t('pause')),
        h('button', {
          type: 'button', className: 'mega-button',
          disabled: Boolean(pending) || !canAction(task, 'resume'),
          onClick: () => execute('resume'),
        }, t('resume')),
        h('button', {
          type: 'button', className: 'mega-button',
          title: retryLeft <= 0 ? t('retryLimitReached') : undefined,
          disabled: Boolean(pending) || !canAction(task, 'retry'),
          onClick: () => execute('retry'),
        }, `${t('retry')} (${task.attempt}/${task.retry?.maxAttempts ?? '—'})`),
        h('button', {
          type: 'button', className: 'mega-button', 'data-variant': 'danger',
          disabled: Boolean(pending) || !canAction(task, 'cancel'),
          onClick: () => execute('cancel'),
        }, t('cancel'))),
      h('div', { className: 'mega-form-row' },
        h('label', { htmlFor: assigneeInputId }, t('reassign')),
        h('div', { className: 'mega-reassign' },
          h('input', {
            id: assigneeInputId,
            className: 'mega-input',
            value: assigneeId,
            placeholder: t('assigneePlaceholder'),
            onChange: event => setAssigneeId(event.target.value),
          }),
          h('button', {
            type: 'button', className: 'mega-button',
            disabled: Boolean(pending) || !assigneeId.trim() || !canAction(task, 'reassign'),
            onClick: () => {
              void run(taskActionRequest({
                type: 'reassign',
                commandId: globalThis.crypto.randomUUID(),
                task,
                assigneeId,
              }))
            },
          }, t('reassign')))))
  }

  function AdminForm({ tree, t, run, pending, onClose }) {
    const [objective, setObjective] = React.useState('')
    const [input, setInput] = React.useState('')
    const [completionCriteria, setCompletionCriteria] = React.useState('')
    const [formError, setFormError] = React.useState(null)
    const objectiveId = React.useId()
    const inputId = React.useId()
    const criteriaId = React.useId()
    const titleId = React.useId()

    const submit = async event => {
      event.preventDefault()
      const parsed = parseAdminForm({ objective, input, completionCriteria })
      if (!parsed.ok) {
        setFormError(parsed.error)
        return
      }
      setFormError(null)
      const accepted = await run(adminActionRequest({
        commandId: globalThis.crypto.randomUUID(),
        tree,
        form: parsed.value,
      }))
      if (accepted) {
        setObjective('')
        setInput('')
        setCompletionCriteria('')
        onClose()
      }
    }

    return h('form', { className: 'mega-form', onSubmit: submit, noValidate: true, 'aria-labelledby': titleId },
      h('h3', { id: titleId }, t('adminTitle')),
      h('p', { className: 'mega-form-help' }, t('adminHelp')),
      h('p', { className: 'mega-form-help' }, `${t('rootTask')}: ${tree.rootTaskId} · ${t('revision')} ${rootTask(tree)?.revision ?? '—'}`),
      h('div', { className: 'mega-form-row' },
        h('label', { htmlFor: objectiveId }, t('adminObjective')),
        h('textarea', {
          id: objectiveId,
          className: 'mega-input mega-textarea',
          value: objective,
          required: true,
          onChange: event => setObjective(event.target.value),
        })),
      h('div', { className: 'mega-form-row' },
        h('label', { htmlFor: inputId }, t('adminInput')),
        h('textarea', {
          id: inputId,
          className: 'mega-input mega-textarea',
          value: input,
          placeholder: '{"key":"value"}',
          spellCheck: false,
          onChange: event => setInput(event.target.value),
        })),
      h('div', { className: 'mega-form-row' },
        h('label', { htmlFor: criteriaId }, t('adminCompletion')),
        h('textarea', {
          id: criteriaId,
          className: 'mega-input mega-textarea',
          value: completionCriteria,
          onChange: event => setCompletionCriteria(event.target.value),
        })),
      formError ? h('p', { className: 'mega-alert', role: 'alert' }, t(formError === 'objective_required' ? 'objectiveRequired' : 'invalidInputJson')) : null,
      h('div', { className: 'mega-form-actions' },
        h('button', { type: 'submit', className: 'mega-button', 'data-variant': 'primary', disabled: Boolean(pending) },
          pending === 'add_task' ? t('actionPending') : t('adminSubmit')),
        h('button', { type: 'button', className: 'mega-button', disabled: Boolean(pending), onClick: onClose }, t('cancelEdit'))))
  }

  function ProgressReports({ task, t, locale }) {
    const reports = [...(task.progressReports ?? [])].reverse()
    if (!reports.length) return h('p', { className: 'mega-value' }, t('noProgress'))
    return h('ol', { className: 'mega-timeline' }, reports.map((report, index) => h('li', {
      className: 'mega-timeline-item',
      key: report.id ?? index,
    },
      h('div', { className: 'mega-timeline-heading' },
        h('strong', null, `#${report.attempt ?? '—'}`),
        h('span', { className: 'mega-timeline-time' }, formatDate(report.createdAt, locale))),
      report.summary
        ? h(LongText, { value: report.summary, t })
        : h('p', { className: 'mega-value' }, t('noProgress')),
      h('div', { className: 'mega-timeline-data' }, report.executionId ?? '—'),
      report.data !== null && report.data !== undefined ? h(ValuePre, { value: report.data }) : null,
      report.evidence?.length
        ? h('div', null, h('strong', null, t('evidence')), h(ValuePre, { value: report.evidence }))
        : null,
      report.artifactPreviews?.length
        ? h(ArtifactList, { artifacts: report.artifactPreviews, t })
        : null)))
  }

  function Executions({ task, t, locale }) {
    const executions = [...(task.executions ?? [])].reverse()
    if (!executions.length) return h('p', { className: 'mega-value' }, t('emptyValue'))
    return h('ol', { className: 'mega-timeline' }, executions.map(execution => h('li', {
      className: 'mega-timeline-item',
      key: execution.executionId,
    },
      h('div', { className: 'mega-timeline-heading' },
        h('strong', null, `${execution.outcome} · #${execution.attempt}`),
        h('span', { className: 'mega-timeline-time' }, formatDate(execution.startedAt, locale))),
      h(DefinitionList, {
        items: [
          [t('executionId'), h('code', null, execution.executionId)],
          [t('assignee'), execution.assigneeId ?? t('unassigned')],
          [t('finishedAt'), formatDate(execution.endedAt, locale)],
          [t('used'), formatNumber(execution.usage?.amount ?? 0, locale)],
        ],
      }),
      execution.error ? h(ValuePre, { value: execution.error }) : null)))
  }

  function Events({ task, t, locale }) {
    const events = recentEvents(task)
    if (!events.length) return h('p', { className: 'mega-value' }, t('emptyValue'))
    return h(React.Fragment, null,
      (task.events?.length ?? 0) > events.length ? h('p', { className: 'mega-form-help' }, t('eventCount')) : null,
      h('ol', { className: 'mega-timeline' }, events.map(event => h('li', {
        className: 'mega-timeline-item',
        key: `${event.sequence}-${event.type}`,
      },
        h('div', { className: 'mega-timeline-heading' },
          h('strong', null, `${event.sequence}. ${event.type}`),
          h('span', { className: 'mega-timeline-time' }, formatDate(event.at, locale))),
        h('div', { className: 'mega-timeline-data' }, `${t('revision')} ${event.revision}`),
        event.data && Object.keys(event.data).length ? h(ValuePre, { value: event.data }) : null))))
  }

  function TaskDetails({ task, tree, t, locale, run, pending }) {
    const result = task.result
    const blockedReasons = actionableBlockedReasons(task)
    return h(React.Fragment, null,
      h('div', { className: 'mega-detail-header' },
        h('div', { className: 'mega-detail-title' },
          h('h2', null, task.objective),
          h('p', { className: 'mega-detail-id' },
            h('span', { className: 'mega-role-badge', 'data-role': task.role }, t(`role.${task.role}`)),
            h(ModelTag, { task, t }),
            h('code', null, task.id))),
        h(StatusBadge, { task, t })),
      h('div', { className: 'mega-detail-columns' },
        h('div', { className: 'mega-detail-col' },
          h(DetailSection, { title: t('completionCriteria') },
            task.completionCriteria?.length
              ? h('ul', { className: 'mega-list' }, task.completionCriteria.map((criterion, index) => h('li', { key: index }, criterion)))
              : h('p', { className: 'mega-value' }, t('noCompletionCriteria'))),
          h(DetailSection, { title: t('result') },
            result
              ? h(React.Fragment, null,
                  h(DefinitionList, {
                    items: [
                      [t('summary'), result.summary ? h(LongText, { value: result.summary, t }) : t('emptyValue')],
                      [t('completedAt'), formatDate(result.completedAt, locale)],
                      [t('used'), formatNumber(result.usage?.amount, locale)],
                    ],
                  }),
                  h(Collapsible, { title: t('resultData'), nested: true }, h(ValuePre, { value: result.data })),
                  result.metadata && Object.keys(result.metadata).length
                    ? h(Collapsible, { title: t('metadata'), nested: true }, h(ValuePre, { value: result.metadata }))
                    : null)
              : h('p', { className: 'mega-value' }, t('emptyValue'))),
          task.error
            ? h(DetailSection, { title: t('error') }, h(ValuePre, { value: task.error }))
            : null,
          blockedReasons.length
            ? h(DetailSection, { title: t('blockedReasons') }, h(ValuePre, { value: blockedReasons }))
            : null,
          h(DetailSection, { title: t('progressReports') }, h(ProgressReports, { task, t, locale })),
          h(DetailSection, { title: t('artifacts') }, h(ArtifactList, { artifacts: task.artifacts, t }))),
        h('div', { className: 'mega-detail-col' },
          h(TaskActions, { task, t, run, pending }),
          h(DetailSection, { title: t('budget') }, h(BudgetLine, { task, t, locale })),
          task.dependsOn?.length
            ? h(DetailSection, { title: t('dependsOn') },
                h(DependencyChips, { task, tasks: tree.tasks, t }))
            : null,
          h(Collapsible, { title: t('taskDetails') },
            h(DefinitionList, {
              items: [
                [t('taskId'), h('code', null, task.id)],
                [t('sessionId'), h('code', null, task.sessionId)],
                [t('bossSession'), h('code', null, task.bossSessionId)],
                [t('revision'), task.revision],
                [t('depth'), task.depth],
                [t('parentTask'), h('code', null, task.parentId)],
                [t('childTasks'), task.childIds?.join(', ')],
                [t('assignee'), task.assigneeId ?? t('unassigned')],
                [t('priority'), task.priority],
                [t('paused'), task.paused ? t('yes') : t('no')],
                [t('attempts'), `${task.attempt} / ${task.retry?.maxAttempts ?? '—'}`],
                [t('retryBackoff'), task.retry ? `${task.retry.backoffMs} ${t('milliseconds')} × ${task.retry.backoffMultiplier} · max ${task.retry.maxBackoffMs} ${t('milliseconds')}` : '—'],
                [t('progress'), task.progress ? h(LongText, { value: task.progress, t }) : t('noProgress')],
                [t('nativeActivity'), t(`activity.${task.nativeActivity}`)],
                [t('executionEntity'), h('code', null, task.executionEntityId)],
                [t('executionId'), h('code', null, task.executionId)],
                [t('actualModel'), roleModelLabel(task.actualModel) ?? t('actualModelNone')],
                ...task.role === 'boss'
                  ? []
                  : [[t('roleModel'), roleModelLabel(task.roleModel) ?? t('roleModelInherit')]],
              ],
            })),
          h(Collapsible, { title: t('input') }, h(ValuePre, { value: task.input })),
          h(Collapsible, { title: t('timeline') },
            h(DefinitionList, {
              items: [
                [t('created'), formatDate(task.createdAt, locale)],
                [t('updated'), formatDate(task.updatedAt, locale)],
                [t('availableAt'), formatDate(task.availableAt, locale)],
                [t('startedAt'), formatDate(task.startedAt, locale)],
                [t('finishedAt'), formatDate(task.finishedAt, locale)],
                [t('timeout'), task.timeoutMs === null ? t('unlimitedTimeout') : `${task.timeoutMs} ${t('milliseconds')}`],
              ],
            })),
          h(Collapsible, { title: t('executions'), count: task.executions?.length ?? 0 },
            h(Executions, { task, t, locale })),
          h(Collapsible, { title: t('events'), count: task.events?.length ?? 0 },
            h(Events, { task, t, locale })),
          h(Collapsible, { title: t('metadata') }, h(ValuePre, { value: task.metadata })))))
  }

  function FinalDelivery({ tree, t, locale }) {
    const root = rootTask(tree)
    const result = tree.finalResult
    const artifacts = deliveryArtifacts(tree)
    return h(React.Fragment, null,
      h('div', { className: 'mega-detail-header' },
        h('div', { className: 'mega-detail-title' },
          h('h2', null, t('finalDelivery')),
          h('p', { className: 'mega-detail-id' }, tree.title)),
        h(StatusBadge, { task: root, t })),
      h('p', { className: 'mega-form-help' }, t('deliveryIntro')),
      h('div', { className: 'mega-detail-columns' },
        h('div', { className: 'mega-detail-col' },
          h(DetailSection, { title: t('result') },
            result
              ? h(React.Fragment, null,
                  h(DefinitionList, {
                    items: [
                      [t('summary'), result.summary ? h(LongText, { value: result.summary, t }) : t('emptyValue')],
                      [t('completedAt'), formatDate(result.completedAt, locale)],
                      [t('used'), formatNumber(result.usage?.amount, locale)],
                    ],
                  }),
                  h(Collapsible, { title: t('rawData'), nested: true }, h(ValuePre, { value: result.data })))
              : h('p', { className: 'mega-value' }, t('emptyDelivery'))),
          root?.error ? h(DetailSection, { title: t('error') }, h(ValuePre, { value: root.error })) : null,
          h(DetailSection, { title: t('artifacts') }, h(ArtifactList, { artifacts, t })))))
  }

  return { AdminForm, FinalDelivery, TaskDetails }
}
