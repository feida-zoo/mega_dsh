import { createBoardHooks } from './remote.js'
import { createTaskViews } from './task-views.js'
import { createDetailViews } from './details.js'
import { createSettingsViews } from './settings.js'
import { NS } from './locale.js'
import {
  canAction,
  budgetOverrideRequest,
  filterArchivedTrees,
  parseBudgetInput,
  resolveTask,
  resolveTree,
  rootTask,
  bossSessionTarget,
  treesForSession,
  summarizeTree,
  taskActionRequest,
} from './model.js'
import { styles } from './styles.js'

export function createMegaBoard(React, remote, locale, navigation = null) {
  const h = React.createElement
  const { useBoardSnapshot, useActionRunner } = createBoardHooks(React)
  const views = createTaskViews(React)
  const { AdminForm, FinalDelivery, TaskDetails } = createDetailViews(React, views)
  const { MegaSettings } = createSettingsViews(React, { budgetOverrideRequest, parseBudgetInput })
  const { BudgetAlerts, Kanban, OrganizationTree, StatusBadge, formatDate } = views

  function PanelIcon({ size = 20 }) {
    return h('svg', {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      xmlns: 'http://www.w3.org/2000/svg',
      'aria-hidden': true,
    },
      h('path', { d: 'M4 7h16M4 17h16', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      h('circle', { cx: 9, cy: 7, r: 2.5, fill: 'var(--dsw-alias-bg-base)', stroke: 'currentColor', strokeWidth: 1.8 }),
      h('circle', { cx: 15, cy: 17, r: 2.5, fill: 'var(--dsw-alias-bg-base)', stroke: 'currentColor', strokeWidth: 1.8 }))
  }

  function Header({ t, board, action, sessionScoped }) {
    const capabilities = board.snapshot?.capabilities
    const needsRecovery = (board.snapshot?.recovery?.interrupted?.length ?? 0) > 0
    return h(React.Fragment, null,
      h('header', { className: 'mega-header' },
        h('div', { className: 'mega-header-copy' },
          h('h1', null, t(sessionScoped ? 'sessionTitle' : 'title')),
          h('p', { className: 'mega-subtitle' }, t(sessionScoped ? 'sessionSubtitle' : 'subtitle'))),
        h('div', { className: 'mega-header-actions' },
          h('button', { type: 'button', className: 'mega-button', onClick: board.reload }, t('refresh')),
          needsRecovery ? h('button', {
            type: 'button',
            className: 'mega-button',
            'data-variant': 'primary',
            disabled: Boolean(action.pending),
            onClick: () => void action.run(taskActionRequest({
              type: 'start',
              commandId: globalThis.crypto.randomUUID(),
            })),
          }, action.pending === 'start' ? t('actionPending') : t('resumeScheduler')) : null)),
      h('div', { className: 'mega-connection' },
        h('span', { className: 'mega-connection-group' },
          h('span', { className: 'mega-live-dot', 'data-connected': board.connected ? 'true' : 'false', 'aria-hidden': true }),
          h('span', { role: 'status' }, board.connected ? t('connected') : board.loading ? t('connecting') : t('disconnected'))),
        h('span', null, `${t('revision')}: ${board.snapshot?.revision ?? '—'}`),
        capabilities
          ? h('span', { className: 'mega-capabilities', 'aria-label': t('capabilities') },
              h('span', null, `${t('dynamicOrganization')}: ${capabilities.dynamicOrganization ? t('available') : t('unavailable')}`),
              h('span', null, `${t('nativeSubagents')}: ${capabilities.nativeSubagents ? t('available') : t('unavailable')}`))
          : null))
  }

  function TreeList({ snapshot, tree, onSelect, t }) {
    return h('nav', { className: 'mega-panel', 'aria-labelledby': 'mega-bosses-title' },
      h('div', { className: 'mega-panel-heading' },
        h('h2', { id: 'mega-bosses-title' }, t('bosses')),
        h('span', { className: 'mega-column-count' }, snapshot.trees.length)),
      h('div', { className: 'mega-tree-list' }, snapshot.trees.map(candidate => h('button', {
        type: 'button',
        className: 'mega-tree-choice',
        'data-active': candidate.id === tree?.id ? 'true' : 'false',
        'aria-pressed': candidate.id === tree?.id,
        key: candidate.id,
        onClick: () => onSelect(candidate.id),
      },
        h('span', { className: 'mega-tree-choice-title', title: candidate.title }, candidate.title),
        h('span', { className: 'mega-tree-choice-meta' },
          h(StatusBadge, { task: rootTask(candidate), t }),
          h('span', null, `${t('taskCount')} ${candidate.tasks.length}`),
          h('span', null, `${t('failedCount')} ${candidate.failed}`),
          h('span', null, `${t('blockedCount')} ${candidate.blocked}`))))))
  }

  function MegaBoard({ sessionId, useWorkspaces } = {}) {
    const subscribeLocale = React.useCallback(callback => locale.subscribe(callback), [locale])
    const getLocale = React.useCallback(() => locale.getSnapshot(), [locale])
    const localeSnapshot = React.useSyncExternalStore(subscribeLocale, getLocale, getLocale)
    const t = React.useMemo(() => locale.bind(NS), [locale])
    const board = useBoardSnapshot(remote)
    const workspaces = useWorkspaces?.(snapshot => snapshot)
    const archivedSessionIds = workspaces?.archivedSessionIds ?? []
    const sessionScoped = typeof sessionId === 'string' && sessionId.length > 0
    const visibleSnapshot = React.useMemo(() => {
      if (!board.snapshot) return board.snapshot
      const active = sessionScoped ? board.snapshot : filterArchivedTrees(board.snapshot, archivedSessionIds)
      return sessionScoped ? { ...active, trees: treesForSession(active, sessionId) } : active
    }, [board.snapshot, archivedSessionIds, sessionId, sessionScoped])
    const sessionBinding = sessionScoped
      ? board.snapshot?.bindings?.find(binding => binding.sessionId === sessionId)
      : null
    const action = useActionRunner(remote)
    const [mainTab, setMainTab] = React.useState('board')
    const boardTabRef = React.useRef(null)
    const settingsTabRef = React.useRef(null)
    const [selectedTreeId, setSelectedTreeId] = React.useState(null)
    const [selectedTaskId, setSelectedTaskId] = React.useState(null)
    const [detailTab, setDetailTab] = React.useState('task')
    const [adminOpen, setAdminOpen] = React.useState(false)
    const detailRef = React.useRef(null)

    const tree = resolveTree(visibleSnapshot, selectedTreeId)
    const task = resolveTask(tree, selectedTaskId)
    const root = rootTask(tree)
    const summary = summarizeTree(tree)
    const recovery = board.snapshot?.recovery
    const showSettings = !sessionScoped && mainTab === 'settings'

    const selectMainTab = tab => {
      setMainTab(tab)
      action.clear()
    }
    const onMainTabKeyDown = event => {
      let next = null
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = mainTab === 'board' ? 'settings' : 'board'
      if (event.key === 'Home') next = 'board'
      if (event.key === 'End') next = 'settings'
      if (!next) return
      event.preventDefault()
      selectMainTab(next)
      const nextRef = next === 'board' ? boardTabRef : settingsTabRef
      nextRef.current?.focus()
    }

    const selectTree = id => {
      const nextTree = resolveTree(visibleSnapshot, id)
      setSelectedTreeId(nextTree?.id ?? null)
      setSelectedTaskId(rootTask(nextTree)?.id ?? null)
      setDetailTab('task')
      setAdminOpen(false)
      action.clear()
    }
    const selectTask = (id, reveal = false) => {
      setSelectedTaskId(id)
      setDetailTab('task')
      setAdminOpen(false)
      if (reveal) {
        globalThis.requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: 'nearest' }))
      }
    }
    const showDelivery = () => {
      setDetailTab('delivery')
      setAdminOpen(false)
      globalThis.requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: 'start' }))
    }
    const executeTree = type => {
      if (!root) return
      if (type === 'cancel' && !globalThis.confirm(t('confirmCancelTree'))) return
      void action.run(taskActionRequest({
        type,
        commandId: globalThis.crypto.randomUUID(),
        task: root,
        recursive: true,
      }))
    }

    return h('main', {
      className: 'mega-board',
      'data-mega-revision': board.snapshot?.revision,
      'data-mega-session': sessionScoped ? sessionId : undefined,
      'data-mega-tab': sessionScoped ? undefined : mainTab,
    },
      h('style', null, styles),
      h(Header, { t, board, action, sessionScoped }),
      board.error
        ? h('div', { className: 'mega-alert', 'data-tone': 'error', role: 'alert' },
            h('p', { className: 'mega-alert-title' }, t('connectionError')),
            h('p', { className: 'mega-alert-body' }, `${board.error}\n${t('reconnect')}`))
        : null,
      action.error
        ? h('div', { className: 'mega-alert', 'data-tone': 'error', role: 'alert' },
            h('p', { className: 'mega-alert-title' }, t('actionFailed')),
            h('p', { className: 'mega-alert-body' }, action.error))
        : null,
      action.accepted
        ? h('div', { className: 'mega-alert', 'data-tone': 'info', role: 'status' }, t('actionSucceeded'))
        : null,
      action.pending ? h('p', { className: 'mega-connection', role: 'status' }, t('actionPending')) : null,
      recovery && (recovery.batches.length || recovery.interrupted.length)
        ? h('div', { className: 'mega-alert', 'data-tone': 'info', role: 'status' },
            h('p', { className: 'mega-alert-title' }, t('recoveryTitle')),
            recovery.batches.length ? h('p', { className: 'mega-alert-body' }, `${t('recoveryBatches')}: ${recovery.batches.join(', ')}`) : null,
            recovery.interrupted.length ? h('p', { className: 'mega-alert-body' }, `${t('recoveryInterrupted')}: ${recovery.interrupted.join(', ')}`) : null)
        : null,
      !sessionScoped
        ? h('div', { className: 'mega-panel-tools mega-main-tabs', role: 'tablist', 'aria-label': t('settingsTabs') },
            h('button', {
              id: 'mega-board-tab',
              ref: boardTabRef,
              type: 'button',
              className: 'mega-button',
              role: 'tab',
              'aria-controls': 'mega-board-panel',
              'aria-selected': mainTab === 'board',
              'data-active': mainTab === 'board' ? 'true' : 'false',
              tabIndex: mainTab === 'board' ? 0 : -1,
              onClick: () => selectMainTab('board'),
              onKeyDown: onMainTabKeyDown,
            }, t('boardTab')),
            h('button', {
              id: 'mega-settings-tab',
              ref: settingsTabRef,
              type: 'button',
              className: 'mega-button',
              role: 'tab',
              'aria-controls': 'mega-settings-panel',
              'aria-selected': mainTab === 'settings',
              'data-active': mainTab === 'settings' ? 'true' : 'false',
              tabIndex: mainTab === 'settings' ? 0 : -1,
              onClick: () => selectMainTab('settings'),
              onKeyDown: onMainTabKeyDown,
            }, t('budgetSettingsTab')))
        : null,
      !showSettings ? h('div', {
        id: sessionScoped ? undefined : 'mega-board-panel',
        role: sessionScoped ? undefined : 'tabpanel',
        'aria-labelledby': sessionScoped ? undefined : 'mega-board-tab',
      }, !tree
        ? h('section', { className: 'mega-empty' },
            h('h2', null, board.loading
              ? t('connecting')
              : sessionScoped
                ? t(sessionBinding?.executionMode === 'mega' ? 'sessionPending' : 'sessionNoMega')
                : t('noBossesTitle')),
            board.loading ? null : h('p', null, sessionScoped
              ? t(sessionBinding?.executionMode === 'mega' ? 'sessionPendingBody' : 'sessionNoMegaBody')
              : t('noBossesBody')))
        : h(React.Fragment, null,
            h(TreeList, { snapshot: visibleSnapshot, tree, onSelect: selectTree, t }),
            h('section', { className: 'mega-panel', 'aria-labelledby': 'mega-selected-tree-title' },
              h('div', { className: 'mega-panel-heading' },
                h('div', null,
                  h('h2', { id: 'mega-selected-tree-title' }, tree.title),
                  h('div', { className: 'mega-tree-meta' },
                    h('span', null, `${t('rootTask')}: ${tree.rootTaskId}`),
                    h('span', null, `${t('bossSession')}: ${tree.bossSessionId}`))),
                h('div', { className: 'mega-panel-tools' },
                  h(StatusBadge, { task: root, t }),
                  !sessionScoped && navigation
                    ? h('button', {
                      type: 'button', className: 'mega-button mega-icon-button',
                      title: t('openConversation'), 'aria-label': t('openConversation'),
                      onClick: () => {
                        const target = bossSessionTarget(tree)
                        if (target) navigation.openSession(target)
                      },
                    }, '↗')
                    : null,
                  h('button', { type: 'button', className: 'mega-button', onClick: showDelivery }, t('finalDelivery')),
                  h('button', {
                    type: 'button',
                    className: 'mega-button',
                    'data-active': adminOpen ? 'true' : 'false',
                    disabled: !board.snapshot.capabilities.dynamicOrganization || Boolean(action.pending),
                    onClick: () => { setAdminOpen(value => !value); setDetailTab('task') },
                  }, t('addAdmin')))),
              h('div', { className: 'mega-summary-grid' },
                [
                  [t('taskCount'), summary.total],
                  [t('failedCount'), summary.failed],
                  [t('blockedCount'), summary.blocked],
                  [t('used'), `${summary.used} ${root?.budget?.unit ?? 'tokens'}`],
                  [t('reserved'), summary.reserved],
                  [t('limit'), summary.limit ?? t('unlimited')],
                  [t('budgetSource'), summary.budgetSource === 'override' ? t('sourceOverride') : t('sourceDefault')],
                ].map(([label, value]) => h('div', { className: 'mega-summary-item', key: label },
                  h('div', { className: 'mega-summary-label' }, label),
                  h('div', { className: 'mega-summary-value' }, value)))),
              h('div', { className: 'mega-tree-meta' },
                h('span', null, `${t('created')}: ${formatDate(tree.createdAt, localeSnapshot.active)}`),
                h('span', null, `${t('updated')}: ${formatDate(tree.updatedAt, localeSnapshot.active)}`)),
              h('div', { className: 'mega-panel-tools', style: { marginTop: 12 } },
                h('button', {
                  type: 'button', className: 'mega-button',
                  disabled: Boolean(action.pending) || !canAction(root, 'pause'),
                  onClick: () => executeTree('pause'),
                }, t('pauseTree')),
                h('button', {
                  type: 'button', className: 'mega-button',
                  disabled: Boolean(action.pending) || !canAction(root, 'resume'),
                  onClick: () => executeTree('resume'),
                }, t('resumeTree')),
                h('button', {
                  type: 'button', className: 'mega-button', 'data-variant': 'danger',
                  disabled: Boolean(action.pending) || !canAction(root, 'cancel'),
                  onClick: () => executeTree('cancel'),
                }, t('cancelTree'))),
              adminOpen
                ? h(AdminForm, { key: tree.id, tree, t, run: action.run, pending: action.pending, onClose: () => setAdminOpen(false) })
                : null),
            summary.failed > 0 || summary.blocked > 0
              ? h('div', { className: 'mega-alert', 'data-tone': summary.failed > 0 ? 'error' : 'warning', role: 'alert' },
                  h('p', { className: 'mega-alert-title' }, t('treeFailures')),
                  h('p', { className: 'mega-alert-body' }, t('treeFailuresBody')))
              : null,
            h(BudgetAlerts, { tree, t }),
            h(OrganizationTree, {
              tree,
              selectedTaskId: task?.id,
              onSelect: id => selectTask(id, true),
              t,
            }),
            h(Kanban, { tree, selectedTaskId: task?.id, onSelect: selectTask, t }),
            h('section', { className: 'mega-panel', ref: detailRef, 'aria-label': t('taskDetails') },
              h('div', { className: 'mega-panel-heading' },
                h('div', { className: 'mega-panel-tools', role: 'tablist', 'aria-label': t('taskDetails') },
                  h('button', {
                    id: 'mega-task-tab', type: 'button', className: 'mega-button', role: 'tab',
                    'aria-controls': 'mega-detail-content',
                    'aria-selected': detailTab === 'task',
                    'data-active': detailTab === 'task' ? 'true' : 'false',
                    onClick: () => { setDetailTab('task'); setAdminOpen(false) },
                  }, t('taskDetails')),
                  h('button', {
                    id: 'mega-delivery-tab', type: 'button', className: 'mega-button', role: 'tab',
                    'aria-controls': 'mega-detail-content',
                    'aria-selected': detailTab === 'delivery',
                    'data-active': detailTab === 'delivery' ? 'true' : 'false',
                    onClick: () => { setDetailTab('delivery'); setAdminOpen(false) },
                  }, t('finalDelivery')))),
              h('div', {
                id: 'mega-detail-content', role: 'tabpanel',
                'aria-labelledby': detailTab === 'delivery' ? 'mega-delivery-tab' : 'mega-task-tab',
              }, detailTab === 'delivery'
                ? h(FinalDelivery, { tree, t, locale: localeSnapshot.active })
                : task
                  ? h(TaskDetails, { task, tree, t, locale: localeSnapshot.active, run: action.run, pending: action.pending })
                  : h('div', { className: 'mega-empty' }, h('h2', null, t('noTask')), h('p', null, t('noTaskBody'))))))) : null,
      showSettings
        ? h('div', {
            id: 'mega-settings-panel',
            role: 'tabpanel',
            'aria-labelledby': 'mega-settings-tab',
          }, h(MegaSettings, {
            snapshot: visibleSnapshot,
            t,
            run: action.run,
            pending: action.pending,
            createCommandId: () => globalThis.crypto.randomUUID(),
            formatDate,
            locale: localeSnapshot.active,
          }))
        : null)
  }

  return { MegaBoard, PanelIcon }
}
