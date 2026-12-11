import {
  STATUS_TONES,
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
  statusTone,
  stringifyValue,
  taskBudget,
  taskModelView,
} from './model.js'

/** Dense views never render a whole report; the details panel keeps the full text. */
const CARD_PROGRESS_LIMIT = 120
const ORG_PROGRESS_LIMIT = 100
const DETAIL_TEXT_LIMIT = 160
const TOOLTIP_LIMIT = 500

/** Group-separated digits for every token amount; a non-number stays a dash. */
export function formatNumber(value, locale) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  try {
    return new Intl.NumberFormat(locale).format(value)
  } catch {
    return String(value)
  }
}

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
    return h('span', { className: 'mega-status', 'data-status': statusTone(presentation) }, t(`status.${presentation}`))
  }

  function StatusDot({ tone }) {
    return h('span', { className: 'mega-status-dot', 'data-tone': tone, 'aria-hidden': true })
  }

  /**
   * The model line every dense view carries: the route the native Session
   * actually used, Mega's selected route until one exists, or the honest
   * inheritance fallback. The full route stays in the tooltip.
   */
  function ModelTag({ task, t }) {
    const view = taskModelView(task)
    if (!view.selection) {
      return view.kind === 'inherit'
        ? h('span', { className: 'mega-model', 'data-kind': 'inherit' }, t('roleModelInherit'))
        : null
    }
    const label = `${t(view.kind === 'actual' ? 'actualModel' : 'selectedModel')}: ${view.label}`
    const description = view.mismatch ? `${label} · ${t('modelMismatch')}` : label
    return h('span', {
      className: 'mega-model',
      'data-kind': view.kind,
      'data-mismatch': view.mismatch ? 'true' : 'false',
      title: description,
      'aria-label': description,
    }, view.short)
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

  function BudgetLine({ task, t, locale, compact = false }) {
    const budget = taskBudget(task)
    const alert = ['warning', 'exhausted', 'exceeded'].includes(budget.state)
    const limit = budget.limit === null ? t('unlimited') : formatNumber(budget.limit, locale)
    const amount = `${formatNumber(budget.used, locale)} / ${limit}`
    return h('div', { className: compact ? 'mega-task-budget' : 'mega-budget', 'data-alert': alert ? 'true' : 'false' },
      h('span', { className: 'mega-budget-amount' }, `${t('budget')} ${amount}`),
      h('span', { className: 'mega-budget-unit' }, budget.unit),
      !compact && budget.limit !== null
        ? h('progress', {
            className: 'mega-meter',
            'data-alert': alert ? 'true' : 'false',
            max: Math.max(1, budget.limit),
            value: Math.min(budget.used, Math.max(1, budget.limit)),
            'aria-label': `${t('budget')}: ${amount} ${budget.unit}`,
          })
        : null,
      !compact
        ? h('div', { className: 'mega-tree-meta' },
            h('span', null, `${t('reserved')} ${formatNumber(budget.reserved, locale)} ${budget.unit}`),
            h('span', null, `${t('reserve')} ${formatNumber(budget.reserve, locale)} ${budget.unit}`),
            h('span', null, `${t('limit')} ${limit}`))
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

  function TaskCard({ task, tasks, selected, onSelect, t, locale }) {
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
          h('span', { className: 'mega-role-badge', 'data-role': task.role }, t(`role.${task.role}`)),
          h(StatusBadge, { task, t })),
        h('span', { className: 'mega-task-title' }, task.objective)),
      progress
        ? h('p', {
            className: 'mega-task-progress',
            title: `${t('progress')}: ${progressBrief(task, TOOLTIP_LIMIT)}`,
          }, progress)
        : null,
      h('div', { className: 'mega-task-meta' },
        h(ModelTag, { task, t }),
        h('span', { title: task.assigneeId ?? undefined }, task.assigneeId ?? t('unassigned')),
        h('span', null, `${t('attempts')} ${task.attempt}/${task.retry?.maxAttempts ?? '—'}`),
        h('span', { title: task.executionEntityId ?? undefined }, t(`activity.${task.nativeActivity}`))),
      h(BudgetLine, { task, t, locale, compact: true }),
      h(DependencyChips, { task, tasks, t }),
      blockedReasons.length || task.error || budgetAlert
        ? h('div', { className: 'mega-task-flags' },
            blockedReasons.length ? h('span', { className: 'mega-flag' }, t('blockedReasons')) : null,
            task.error ? h('span', { className: 'mega-flag', 'data-tone': 'error' }, task.error.code ?? t('error')) : null,
            budgetAlert ? h('span', { className: 'mega-flag' }, t('budgetWarning')) : null)
        : null)
  }

  /** All seven statuses with their counts, so empty columns cost no space. */
  function StatusStrip({ groups, t }) {
    return h('div', { className: 'mega-status-strip', role: 'list', 'aria-label': t('statusOverview') },
      TASK_STATUSES.map(status => h('span', {
        className: 'mega-status-chip',
        'data-empty': groups[status].length === 0 ? 'true' : 'false',
        role: 'listitem',
        key: status,
      },
        h(StatusDot, { tone: STATUS_TONES[status] }),
        h('span', null, t(`status.${status}`)),
        h('span', { className: 'mega-status-chip-count' }, groups[status].length))))
  }

  /**
   * The status strip keeps the seven-status overview in one line, while only
   * non-empty statuses render a labelled group of cards below it.
   */
  function Kanban({ tree, selectedTaskId, onSelect, t, locale }) {
    const groups = groupTasksByStatus(tree.tasks)
    const active = TASK_STATUSES.filter(status => groups[status].length > 0)
    return h('section', { className: 'mega-panel', 'aria-labelledby': 'mega-kanban-title' },
      h('div', { className: 'mega-panel-heading' },
        h('h2', { id: 'mega-kanban-title' }, t('kanban')),
        h(StatusStrip, { groups, t })),
      active.length
        ? h('div', { className: 'mega-board-groups' }, active.map(status => h('section', {
            className: 'mega-group',
            key: status,
            'aria-labelledby': `mega-column-${status}`,
          },
            h('div', { className: 'mega-group-heading' },
              h(StatusDot, { tone: STATUS_TONES[status] }),
              h('h3', { id: `mega-column-${status}` }, t(`status.${status}`)),
              h('span', { className: 'mega-column-count' }, groups[status].length)),
            h('div', { className: 'mega-card-list' }, groups[status].map(task => h(TaskCard, {
              key: task.id,
              task,
              tasks: tree.tasks,
              selected: task.id === selectedTaskId,
              onSelect,
              t,
              locale,
            }))))))
        : h('p', { className: 'mega-column-empty' }, t('emptyColumn')))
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

  function OrgRow({ row, ids, selected, current, onSelect, t }) {
    const { task, depth, cyclic, guides, last } = row
    const orphan = Boolean(task.parentId) && !ids.has(task.parentId)
    const progress = progressBrief(task, ORG_PROGRESS_LIMIT)
    return h('li', { className: 'mega-org-row', 'data-role': task.role, key: task.id },
      h(OrgGuides, { depth, guides, last }),
      h('button', {
        type: 'button',
        className: 'mega-org-node',
        'data-active': selected ? 'true' : 'false',
        'data-current': current ? 'true' : 'false',
        'aria-pressed': selected,
        onClick: () => onSelect(task.id),
      },
        h('span', { className: 'mega-org-topline' },
          h('span', { className: 'mega-role-badge', 'data-role': task.role }, t(`role.${task.role}`)),
          h(StatusBadge, { task, t }),
          h(ModelTag, { task, t }),
          current ? h('span', { className: 'mega-org-current' }, t('currentConversation')) : null,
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
  function ChartNode({ node, selectedTaskId, currentTaskId, onSelect, t }) {
    const { task } = node
    const current = task.id === currentTaskId
    return h('li', { className: 'mega-chart-item' },
      h('button', {
        type: 'button',
        className: 'mega-chart-node',
        'data-role': task.role,
        'data-active': task.id === selectedTaskId ? 'true' : 'false',
        'data-current': current ? 'true' : 'false',
        'aria-pressed': task.id === selectedTaskId,
        title: task.objective,
        onClick: () => onSelect(task.id),
      },
        h('span', { className: 'mega-chart-topline' },
          h('span', { className: 'mega-role-badge', 'data-role': task.role }, t(`role.${task.role}`)),
          h(StatusBadge, { task, t }),
          h(ModelTag, { task, t }),
          current ? h('span', { className: 'mega-org-current' }, t('currentConversation')) : null),
        h('span', { className: 'mega-chart-objective' }, task.objective),
        node.cyclic || node.orphan
          ? h('span', { className: 'mega-org-warning' }, node.cyclic ? t('cyclicReference') : t('orphanTask'))
          : null),
      node.children.length
        ? h('ul', { className: 'mega-chart-children' }, node.children.map(child => h(ChartNode, {
          key: child.task.id,
          node: child,
          selectedTaskId,
          currentTaskId,
          onSelect,
          t,
        })))
        : null)
  }

  /**
   * The organization tree is the primary structural view. The default compact
   * mode is a top-down chart of small cards with real connectors; the detailed
   * mode keeps the indented list with objectives and progress briefs. The node
   * whose Agent's conversation is open carries the current-conversation mark.
   */
  function OrganizationTree({ tree, selectedTaskId, currentTaskId = null, linked = false, onSelect, t }) {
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
            }, `${t(`role.${role}`)} ${count}`)),
            linked ? h('span', { className: 'mega-org-legend-item mega-org-legend-hint' }, t('orgSwitchHint')) : null),
          h('div', { className: 'mega-panel-tools', role: 'group', 'aria-label': t('orgViewMode') },
            modeButton('compact', t('orgCompact')),
            modeButton('detailed', t('orgDetailed'))))),
      mode === 'compact'
        ? h('div', { className: 'mega-chart-scroll' }, organizationTree(tree.tasks).map(node => h('ul', {
          className: 'mega-chart',
          key: node.task.id,
        }, h(ChartNode, { node, selectedTaskId, currentTaskId, onSelect, t }))))
        : h('ul', { className: 'mega-org-list' }, organizationRows(tree.tasks).map(row => h(OrgRow, {
          key: row.task.id,
          row,
          ids,
          selected: row.task.id === selectedTaskId,
          current: row.task.id === currentTaskId,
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

  function BudgetAlerts({ tree, t, locale }) {
    const tasks = budgetAlertTasks(tree.tasks)
    if (!tasks.length) return null
    return h('div', { className: 'mega-alert', role: 'alert' },
      h('p', { className: 'mega-alert-title' }, t('treeBudgetWarning')),
      h('p', { className: 'mega-alert-body' }, tasks.map(task => {
        const budget = taskBudget(task)
        const limit = budget.limit === null ? t('unlimited') : formatNumber(budget.limit, locale)
        return `${task.id}: ${formatNumber(budget.used, locale)} / ${limit}`
      }).join('\n')))
  }

  return {
    ArtifactList,
    BudgetAlerts,
    BudgetLine,
    DependencyChips,
    Kanban,
    LongText,
    ModelTag,
    OrganizationTree,
    StatusBadge,
    StatusDot,
    StatusStrip,
    TaskCard,
    ValuePre,
    formatDate,
  }
}
