import {
  TASK_STATUSES,
  actionableBlockedReasons,
  briefText,
  budgetAlertTasks,
  dependencyViews,
  displayStatus,
  groupTasksByStatus,
  isLongText,
  organizationRows,
  organizationSummary,
  organizationTree,
  progressBrief,
  safeHttpUrl,
  stringifyValue,
  taskBudget,
} from './model.js'

/** Dense views never render a whole report; the details panel keeps the full text. */
const CARD_PROGRESS_LIMIT = 120
const ORG_PROGRESS_LIMIT = 100
const DETAIL_TEXT_LIMIT = 160
const TOOLTIP_LIMIT = 500

export function createTaskViews(React) {
  const h = React.createElement

  function formatDate(value, locale) {
    if (value === null || value === undefined) return '—'
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return String(value)
    try {
      return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(date)
    } catch {
      return date.toLocaleString()
    }
  }

  function StatusBadge({ status, task, t }) {
    const presentation = task ? displayStatus(task) : status
    const tone = ['waitingChildren', 'awaitingFinalize', 'paused'].includes(presentation) ? 'pending' : presentation
    return h('span', { className: 'mega-status', 'data-status': tone }, t(`status.${presentation}`))
  }

  function ValuePre({ value }) {
    return h('pre', null, stringifyValue(value))
  }

  /**
   * Long authoritative text stays in the DOM but collapses to a one-line brief,
   * so a single report can never take over a panel.
   */
  function LongText({ value, t, limit = DETAIL_TEXT_LIMIT }) {
    const text = typeof value === 'string' ? value.trim() : ''
    if (!text) return null
    if (!isLongText(text, limit)) return h('p', { className: 'mega-longtext-body' }, text)
    return h('details', { className: 'mega-longtext' },
      h('summary', { className: 'mega-longtext-summary', title: t('expandText') }, briefText(text, limit)),
      h('p', { className: 'mega-longtext-body' }, text))
  }

  function BudgetLine({ task, t, compact = false }) {
    const budget = taskBudget(task)
    const alert = ['warning', 'exhausted', 'exceeded'].includes(budget.state)
    const amount = `${budget.used} / ${budget.limit === null ? t('unlimited') : budget.limit} ${budget.unit}`
    return h('div', { className: compact ? 'mega-task-meta' : null },
      h('span', null, `${t('budget')}: ${amount}`),
      !compact && budget.limit !== null
        ? h('progress', {
            className: 'mega-meter',
            'data-alert': alert ? 'true' : 'false',
            max: Math.max(1, budget.limit),
            value: Math.min(budget.used, Math.max(1, budget.limit)),
            'aria-label': `${t('budget')}: ${amount}`,
          })
        : null,
      !compact
        ? h('div', { className: 'mega-tree-meta' },
            h('span', null, `${t('reserved')}: ${budget.reserved} ${budget.unit}`),
            h('span', null, `${t('reserve')}: ${budget.reserve} ${budget.unit}`),
            h('span', null, `${t('limit')}: ${budget.limit ?? t('unlimited')}`))
        : null,
      alert
        ? h('span', { className: 'mega-flag', 'data-tone': 'error' },
            budget.overrun?.scope === 'tree'
              ? t('budgetOverrunTree')
              : budget.state === 'exceeded' ? t('budgetExceeded') : t('budgetWarning'))
        : null)
  }

  function DependencyChips({ task, tasks, t }) {
    const dependencies = dependencyViews(task, tasks)
    if (!dependencies.length) return null
    return h('div', { className: 'mega-chip-list', 'aria-label': t('dependsOn') },
      dependencies.map(({ id, task: dependency }) => h('span', {
        className: 'mega-chip',
        key: id,
        title: dependency ? undefined : t('missingDependency'),
      }, `${id}${dependency ? ` · ${t(`status.${dependency.status}`)}` : ' · ?'}`)))
  }

  function TaskCard({ task, tasks, selected, onSelect, t }) {
    const budget = taskBudget(task)
    const budgetAlert = ['warning', 'exhausted', 'exceeded'].includes(budget.state)
    const blockedReasons = actionableBlockedReasons(task)
    const progress = progressBrief(task, CARD_PROGRESS_LIMIT)
    return h('article', { className: 'mega-task-card', 'data-selected': selected ? 'true' : 'false' },
      h('button', {
        type: 'button',
        className: 'mega-task-select',
        onClick: () => onSelect(task.id),
        'aria-pressed': selected,
        'aria-label': `${task.objective} — ${t(`status.${task.status}`)}`,
      },
        h('span', { className: 'mega-task-topline' },
          h('span', { className: 'mega-role' }, t(`role.${task.role}`)),
          h(StatusBadge, { task, t })),
        h('span', { className: 'mega-task-title' }, task.objective)),
      h('div', { className: 'mega-task-meta' },
        h('span', null, `${t('assignee')}: ${task.assigneeId ?? t('unassigned')}`),
        h('span', null, `${t('attempts')}: ${task.attempt}/${task.retry?.maxAttempts ?? '—'}`),
        h('span', { title: task.executionEntityId ?? undefined },
          `${t(`activity.${task.nativeActivity}`)}${task.executionEntityId ? ` · ${task.executionEntityId}` : ''}`)),
      h(BudgetLine, { task, t, compact: true }),
      progress
        ? h('p', {
            className: 'mega-task-progress',
            title: `${t('progress')}: ${progressBrief(task, TOOLTIP_LIMIT)}`,
          }, progress)
        : null,
      h(DependencyChips, { task, tasks, t }),
      blockedReasons.length || task.error || budgetAlert
        ? h('div', { className: 'mega-task-flags' },
            blockedReasons.length ? h('span', { className: 'mega-flag' }, t('blockedReasons')) : null,
            task.error ? h('span', { className: 'mega-flag', 'data-tone': 'error' }, task.error.code ?? t('error')) : null,
            budgetAlert ? h('span', { className: 'mega-flag' }, t('budgetWarning')) : null)
        : null)
  }

  function Kanban({ tree, selectedTaskId, onSelect, t }) {
    const groups = groupTasksByStatus(tree.tasks)
    return h('section', { className: 'mega-panel', 'aria-labelledby': 'mega-kanban-title' },
      h('div', { className: 'mega-panel-heading' },
        h('h2', { id: 'mega-kanban-title' }, t('kanban'))),
      h('div', { className: 'mega-kanban' },
        TASK_STATUSES.map(status => h('section', {
          className: 'mega-column',
          key: status,
          'aria-labelledby': `mega-column-${status}`,
        },
          h('div', { className: 'mega-column-heading' },
            h('h3', { id: `mega-column-${status}` }, t(`status.${status}`)),
            h('span', { className: 'mega-column-count' }, groups[status].length)),
          groups[status].length
            ? h('div', { className: 'mega-card-list' }, groups[status].map(task => h(TaskCard, {
                key: task.id,
                task,
                tasks: tree.tasks,
                selected: task.id === selectedTaskId,
                onSelect,
                t,
              })))
            : h('p', { className: 'mega-column-empty' }, t('emptyColumn'))))))
  }

  function OrgGuides({ depth, guides, last }) {
    if (depth <= 0) return null
    const spans = []
    for (let index = 0; index < depth - 1; index += 1) {
      spans.push(h('span', {
        key: `guide-${index}`,
        className: 'mega-org-guide',
        'data-line': guides[index] ? 'true' : 'false',
        'aria-hidden': true,
      }))
    }
    spans.push(h('span', {
      key: 'elbow',
      className: 'mega-org-elbow',
      'data-last': last ? 'true' : 'false',
      'aria-hidden': true,
    }))
    return h('span', { className: 'mega-org-guides' }, spans)
  }

  function OrgRow({ row, ids, selected, onSelect, t }) {
    const { task, depth, cyclic, guides, last } = row
    const orphan = Boolean(task.parentId) && !ids.has(task.parentId)
    const progress = progressBrief(task, ORG_PROGRESS_LIMIT)
    return h('li', { className: 'mega-org-row', 'data-role': task.role, key: task.id },
      h(OrgGuides, { depth, guides, last }),
      h('button', {
        type: 'button',
        className: 'mega-org-node',
        'data-active': selected ? 'true' : 'false',
        'aria-pressed': selected,
        onClick: () => onSelect(task.id),
      },
        h('span', { className: 'mega-org-topline' },
          h('span', { className: 'mega-role-badge', 'data-role': task.role }, t(`role.${task.role}`)),
          h(StatusBadge, { task, t }),
          h('span', { className: 'mega-org-objective', title: task.objective }, task.objective)),
        progress
          ? h('span', {
              className: 'mega-org-progress',
              title: `${t('progress')}: ${progressBrief(task, TOOLTIP_LIMIT)}`,
            }, progress)
          : null,
        cyclic || orphan
          ? h('span', { className: 'mega-org-warning' }, cyclic ? t('cyclicReference') : t('orphanTask'))
          : null))
  }

  /** One compact chart card; its children hang below it as a nested list. */
  function ChartNode({ node, selectedTaskId, onSelect, t }) {
    const { task } = node
    return h('li', { className: 'mega-chart-item' },
      h('button', {
        type: 'button',
        className: 'mega-chart-node',
        'data-role': task.role,
        'data-active': task.id === selectedTaskId ? 'true' : 'false',
        'aria-pressed': task.id === selectedTaskId,
        title: task.objective,
        onClick: () => onSelect(task.id),
      },
        h('span', { className: 'mega-chart-topline' },
          h('span', { className: 'mega-role-badge', 'data-role': task.role }, t(`role.${task.role}`)),
          h(StatusBadge, { task, t })),
        h('span', { className: 'mega-chart-objective' }, task.objective),
        node.cyclic || node.orphan
          ? h('span', { className: 'mega-org-warning' }, node.cyclic ? t('cyclicReference') : t('orphanTask'))
          : null),
      node.children.length
        ? h('ul', { className: 'mega-chart-children' }, node.children.map(child => h(ChartNode, {
          key: child.task.id,
          node: child,
          selectedTaskId,
          onSelect,
          t,
        })))
        : null)
  }

  /**
   * The organization tree is the primary structural view. The default compact
   * mode is a top-down chart of small cards with real connectors; the detailed
   * mode keeps the indented list with objectives and progress briefs.
   */
  function OrganizationTree({ tree, selectedTaskId, onSelect, t }) {
    const [mode, setMode] = React.useState('compact')
    const ids = new Set(tree.tasks.map(task => task.id))
    const summary = organizationSummary(tree.tasks)
    const modeButton = (value, label) => h('button', {
      type: 'button',
      className: 'mega-button',
      'data-small': 'true',
      'data-active': mode === value ? 'true' : 'false',
      'aria-pressed': mode === value,
      onClick: () => setMode(value),
    }, label)
    return h('section', { className: 'mega-panel mega-org-panel', 'aria-labelledby': 'mega-organization-title' },
      h('div', { className: 'mega-panel-heading' },
        h('h2', { id: 'mega-organization-title' }, t('organization')),
        h('div', { className: 'mega-panel-tools' },
          h('div', { className: 'mega-org-legend', 'aria-label': t('organizationLegend') },
            h('span', { className: 'mega-org-legend-item' }, `${t('nodeCount')} ${summary.total}`),
            h('span', { className: 'mega-org-legend-item' }, `${t('levelCount')} ${summary.levels}`),
            summary.roles.map(({ role, count }) => h('span', {
              className: 'mega-role-badge',
              'data-role': role,
              key: role,
            }, `${t(`role.${role}`)} ${count}`))),
          h('div', { className: 'mega-panel-tools', role: 'group', 'aria-label': t('orgViewMode') },
            modeButton('compact', t('orgCompact')),
            modeButton('detailed', t('orgDetailed'))))),
      mode === 'compact'
        ? h('div', { className: 'mega-chart-scroll' }, organizationTree(tree.tasks).map(node => h('ul', {
          className: 'mega-chart',
          key: node.task.id,
        }, h(ChartNode, { node, selectedTaskId, onSelect, t }))))
        : h('ul', { className: 'mega-org-list' }, organizationRows(tree.tasks).map(row => h(OrgRow, {
          key: row.task.id,
          row,
          ids,
          selected: row.task.id === selectedTaskId,
          onSelect,
          t,
        }))))
  }

  function ArtifactList({ artifacts, t }) {
    if (!artifacts?.length) return h('p', { className: 'mega-value' }, t('noArtifacts'))
    return h('div', null, artifacts.map((artifact, index) => {
      const href = safeHttpUrl(artifact.uri)
      return h('article', { className: 'mega-artifact', key: artifact.id ?? `${artifact.name}-${index}` },
        h('div', { className: 'mega-artifact-title' }, artifact.name ?? `${t('artifacts')} ${index + 1}`),
        h('p', { className: 'mega-artifact-meta' },
          [artifact.id, artifact.mimeType].filter(Boolean).join(' · ') || t('emptyValue')),
        artifact.uri
          ? h('p', { className: 'mega-artifact-meta' },
              href
                ? h('a', { href, target: '_blank', rel: 'noreferrer' }, `${t('openArtifact')}: ${artifact.uri}`)
                : h('code', null, artifact.uri))
          : null,
        artifact.data !== null && artifact.data !== undefined ? h(ValuePre, { value: artifact.data }) : null,
        artifact.metadata && Object.keys(artifact.metadata).length ? h(ValuePre, { value: artifact.metadata }) : null)
    }))
  }

  function BudgetAlerts({ tree, t }) {
    const tasks = budgetAlertTasks(tree.tasks)
    if (!tasks.length) return null
    return h('div', { className: 'mega-alert', role: 'alert' },
      h('p', { className: 'mega-alert-title' }, t('treeBudgetWarning')),
      h('p', { className: 'mega-alert-body' }, tasks.map(task => `${task.id}: ${taskBudget(task).used}/${taskBudget(task).limit ?? t('unlimited')}`).join('\n')))
  }

  return {
    ArtifactList,
    BudgetAlerts,
    BudgetLine,
    DependencyChips,
    Kanban,
    LongText,
    OrganizationTree,
    StatusBadge,
    TaskCard,
    ValuePre,
    formatDate,
  }
}
