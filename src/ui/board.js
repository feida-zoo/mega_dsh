import { createBoardHooks } from './remote.js'
import { createTaskViews, formatNumber } from './task-views.js'
import { createDetailViews } from './details.js'
import { createSettingsViews } from './settings.js'
import { NS } from './locale.js'
import { findScroller, scrollToTop } from './scroll.js'
import {
  canAction,
  budgetOverrideRequest,
  conversationTarget,
  errorMessage,
  filterArchivedTrees,
  historyScopeKey,
  isTerminalTask,
  isStaleClientError,
  latestTreesPerSession,
  parseBudgetInput,
  resolveTask,
  resolveTree,
  revealHistoryPage,
  revealedHistoryCount,
  sessionTreeWindow,
  rootSessionOf,
  rootTask,
  bossSessionTarget,
  sessionLink,
  targetSessionId,
  taskForSession,
  treesForSession,
  summarizeTree,
  taskActionRequest,
} from './model.js'
import { styles } from './styles.js'

export function createMegaBoard(React, remote, locale, navigation = null, sessions = null) {
  const h = React.createElement
  const { useBoardSnapshot, useActionRunner, useModelCatalog } = createBoardHooks(React)
  const views = createTaskViews(React)
  const { AdminForm, FinalDelivery, TaskDetails } = createDetailViews(React, views)
  const { MegaSettings } = createSettingsViews(React, { budgetOverrideRequest, parseBudgetInput })
  const { BudgetAlerts, Kanban, OrganizationTree, StatusBadge, formatDate } = views

  /**
   * The Boss root Session behind the shown conversation, re-read whenever DSH's
   * Session lineage changes. Mega's scoped contract names a root Session, so a
   * child conversation asks for its Boss root's trees and then verifies that
   * the authoritative tasks really contain it.
   */
  function useRootSession(sessionId) {
    const subscribe = React.useCallback(listener => sessions?.list?.subscribe(listener) ?? (() => {}), [sessions])
    const resolve = React.useCallback(() => rootSessionOf(sessions, sessionId), [sessionId])
    return React.useSyncExternalStore(subscribe, resolve, resolve)
  }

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

  /** One compact row: title on the left, live status and actions on the right. */
  function Header({ t, board, action, sessionScoped }) {
    const capabilities = board.snapshot?.capabilities
    const needsRecovery = (board.snapshot?.recovery?.interrupted?.length ?? 0) > 0
    const capabilityText = capabilities
      ? `${t('dynamicOrganization')}: ${capabilities.dynamicOrganization ? t('available') : t('unavailable')} · ${t('nativeSubagents')}: ${capabilities.nativeSubagents ? t('available') : t('unavailable')}`
      : t('capabilities')
    return h('header', { className: 'mega-header' },
      h('div', { className: 'mega-header-copy' },
        h('h1', null, t(sessionScoped ? 'sessionTitle' : 'title')),
        h('p', { className: 'mega-subtitle' }, t(sessionScoped ? 'sessionSubtitle' : 'subtitle'))),
      h('div', { className: 'mega-header-actions' },
        h('span', { className: 'mega-connection', title: capabilityText },
          h('span', { className: 'mega-live-dot', 'data-connected': board.connected ? 'true' : 'false', 'aria-hidden': true }),
          h('span', { role: 'status' }, board.connected ? t('connected') : board.loading ? t('connecting') : t('disconnected')),
          h('span', null, `${t('revision')} ${board.snapshot?.revision ?? '—'}`)),
        needsRecovery ? h('button', {
          type: 'button',
          className: 'mega-button',
          'data-variant': 'primary',
          'data-small': 'true',
          disabled: Boolean(action.pending),
          onClick: () => void action.run(taskActionRequest({
            type: 'start',
            commandId: globalThis.crypto.randomUUID(),
          })),
        }, action.pending === 'start' ? t('actionPending') : t('resumeScheduler')) : null,
        h('button', {
          type: 'button',
          className: 'mega-button',
          'data-small': 'true',
          onClick: board.reload,
        }, t('refresh'))))
  }

  /**
   * Everything above the selected tree — the board header, any notice, the
   * main tabs and the Boss list — is one docked block. It stays at the top of
   * the scrollport while the panels it switches scroll beneath it, so it is
   * reachable from the bottom of a long execution log. The probe leaves the
   * scrollport exactly when the block docks, and the height a docked block
   * covers is published for the panels that scroll into view below it.
   */
  function Dock({ boardRef, children }) {
    const probeRef = React.useRef(null)
    const dockRef = React.useRef(null)
    const [docked, setDocked] = React.useState(false)

    React.useEffect(() => {
      const probe = probeRef.current
      const dock = dockRef.current
      const board = boardRef.current
      if (!probe || !dock || !board) return
      const observer = typeof globalThis.IntersectionObserver === 'function'
        ? new globalThis.IntersectionObserver(entries => {
            const entry = entries.at(-1)
            setDocked(entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0))
          }, { root: findScroller(probe) })
        : null
      observer?.observe(probe)
      const measure = () => {
        const gap = Number.parseFloat(globalThis.getComputedStyle?.(dock)?.marginBottom ?? '') || 0
        board.style.setProperty('--mega-dock-height', `${dock.offsetHeight + gap}px`)
      }
      measure()
      const resize = typeof globalThis.ResizeObserver === 'function' ? new globalThis.ResizeObserver(measure) : null
      resize?.observe(dock)
      return () => {
        observer?.disconnect()
        resize?.disconnect()
        board.style.removeProperty('--mega-dock-height')
      }
    }, [boardRef])

    return h(React.Fragment, null,
      h('span', { className: 'mega-dock-probe', 'aria-hidden': true, ref: probeRef }),
      h('div', { ref: dockRef, className: 'mega-dock', 'data-docked': docked ? 'true' : 'false' },
        children))
  }

  function TreeList({ snapshot, tree, onSelect, t, history = null }) {
    return h('nav', { className: 'mega-panel mega-bosses', 'aria-labelledby': 'mega-bosses-title' },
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
          h('span', null, `${t('blockedCount')} ${candidate.blocked}`))))),
      history && history.remaining > 0
        ? h('div', { className: 'mega-history' },
            h('button', {
              type: 'button',
              className: 'mega-button mega-history-button',
              'data-small': 'true',
              'aria-expanded': history.expanded ? 'true' : 'false',
              onClick: history.onShowMore,
            }, `${t('viewHistory')} (${history.remaining})`))
        : null)
  }

  /**
   * The selected tree at a glance: what it is, how it is doing, and the only
   * actions that currently apply. A finished tree shows no dead buttons.
   */
  function TreePanel({
    tree, root, summary, t, locale, sessionScoped, action, navigation,
    adminOpen, onToggleAdmin, onShowDelivery, onExecuteTree, canAddAdmin,
  }) {
    const terminal = isTerminalTask(root)
    const unit = root?.budget?.unit ?? 'tokens'
    const pending = Boolean(action.pending)
    const stats = [
      { label: t('taskCount'), value: formatNumber(summary.total, locale) },
      { label: t('failedCount'), value: formatNumber(summary.failed, locale), tone: summary.failed > 0 ? 'error' : null },
      { label: t('blockedCount'), value: formatNumber(summary.blocked, locale), tone: summary.blocked > 0 ? 'warn' : null },
      { label: t('used'), value: formatNumber(summary.used, locale), unit },
      ...summary.reserved > 0
        ? [{ label: t('reserved'), value: formatNumber(summary.reserved, locale), unit }]
        : [],
      {
        label: t('limit'),
        value: summary.limit === null ? t('unlimited') : formatNumber(summary.limit, locale),
        unit: summary.limit === null ? null : unit,
      },
      { label: t('budgetSource'), value: summary.budgetSource === 'override' ? t('sourceOverride') : t('sourceDefault') },
    ]
    return h('section', { className: 'mega-panel mega-tree-card', 'aria-labelledby': 'mega-selected-tree-title' },
      h('div', { className: 'mega-tree-head' },
        h('div', { className: 'mega-tree-head-copy' },
          h('h2', { id: 'mega-selected-tree-title', className: 'mega-tree-title', title: tree.title }, tree.title),
          h('div', { className: 'mega-tree-meta' },
            sessionScoped ? null : h('span', null, `${t('bossSession')} `, h('code', null, tree.bossSessionId)),
            h('span', null, `${t('created')} ${formatDate(tree.createdAt, locale)}`),
            h('span', null, `${t('updated')} ${formatDate(tree.updatedAt, locale)}`))),
        h(StatusBadge, { task: root, t })),
      h('dl', { className: 'mega-stat-strip' }, stats.map(stat => h('div', {
        className: 'mega-stat',
        'data-tone': stat.tone ?? 'default',
        key: stat.label,
      },
        h('dt', { className: 'mega-stat-label' }, stat.label),
        h('dd', { className: 'mega-stat-value' },
          stat.value,
          stat.unit ? h('span', { className: 'mega-stat-unit' }, stat.unit) : null)))),
      h('div', { className: 'mega-tree-actions' },
        h('div', { className: 'mega-tree-actions-group' },
          canAction(root, 'pause')
            ? h('button', { type: 'button', className: 'mega-button', disabled: pending, onClick: () => onExecuteTree('pause') }, t('pauseTree'))
            : null,
          canAction(root, 'resume')
            ? h('button', { type: 'button', className: 'mega-button', disabled: pending, onClick: () => onExecuteTree('resume') }, t('resumeTree'))
            : null,
          canAction(root, 'cancel')
            ? h('button', {
                type: 'button', className: 'mega-button', 'data-variant': 'danger',
                disabled: pending, onClick: () => onExecuteTree('cancel'),
              }, t('cancelTree'))
            : null,
          terminal ? h('span', { className: 'mega-tree-ended' }, t('treeEnded')) : null),
        h('div', { className: 'mega-tree-actions-group' },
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
          h('button', { type: 'button', className: 'mega-button', onClick: onShowDelivery }, t('finalDelivery')),
          terminal
            ? null
            : h('button', {
                type: 'button',
                className: 'mega-button',
                'data-active': adminOpen ? 'true' : 'false',
                disabled: !canAddAdmin || pending,
                onClick: onToggleAdmin,
              }, t('addAdmin')))),
      adminOpen && !terminal
        ? h(AdminForm, { key: tree.id, tree, t, run: action.run, pending: action.pending, onClose: () => onToggleAdmin(false) })
        : null)
  }

  function MegaBoard({ sessionId, useWorkspaces } = {}) {
    const subscribeLocale = React.useCallback(callback => locale.subscribe(callback), [locale])
    const getLocale = React.useCallback(() => locale.getSnapshot(), [locale])
    const localeSnapshot = React.useSyncExternalStore(subscribeLocale, getLocale, getLocale)
    const t = React.useMemo(() => locale.bind(NS), [locale])
    const sessionScoped = typeof sessionId === 'string' && sessionId.length > 0
    const scopeSessionId = useRootSession(sessionScoped ? sessionId : undefined)
    const bossView = sessionScoped && sessionId === scopeSessionId
    const historyScope = sessionScoped ? historyScopeKey(sessionId, scopeSessionId) : ''
    const [historyState, setHistoryState] = React.useState({ scope: historyScope, revealed: 0 })
    const revealedHistory = sessionScoped ? revealedHistoryCount(historyState, historyScope) : 0
    React.useEffect(() => {
      setHistoryState(previous => previous.scope === historyScope
        ? previous
        : { scope: historyScope, revealed: 0 })
    }, [historyScope])
    const boardWindow = !sessionScoped
      ? { latestPerSession: true }
      : bossView ? { history: revealedHistory } : { memberSession: sessionId }
    const board = useBoardSnapshot(remote, sessionScoped ? scopeSessionId : undefined, boardWindow)
    const workspaces = useWorkspaces?.(snapshot => snapshot)
    const archivedSessionIds = workspaces?.archivedSessionIds ?? []
    const view = React.useMemo(() => {
      if (!board.snapshot) return { snapshot: board.snapshot, historyRemaining: 0 }
      if (sessionScoped) {
        const sessionTrees = treesForSession(board.snapshot, sessionId)
        const window = sessionTreeWindow(sessionTrees, bossView ? revealedHistory : 0, bossView ? board.snapshot.treeCount : undefined)
        return {
          snapshot: { ...board.snapshot, trees: window.trees },
          historyRemaining: bossView ? window.remaining : 0,
        }
      }
      return {
        snapshot: filterArchivedTrees({ ...board.snapshot, trees: latestTreesPerSession(board.snapshot.trees ?? []) }, archivedSessionIds),
        historyRemaining: 0,
      }
    }, [board.snapshot, archivedSessionIds, sessionId, sessionScoped, bossView, revealedHistory])
    const visibleSnapshot = view.snapshot
    const historyRemaining = view.historyRemaining
    const revealHistory = () => {
      setHistoryState(previous => revealHistoryPage(previous, historyScope))
    }
    const sessionBinding = sessionScoped
      ? board.snapshot?.bindings?.find(binding => binding.sessionId === scopeSessionId)
      : null
    const action = useActionRunner(remote)
    const [mainTab, setMainTab] = React.useState('settings')
    const boardTabRef = React.useRef(null)
    const settingsTabRef = React.useRef(null)
    const [selectedTreeId, setSelectedTreeId] = React.useState(null)
    const [selectedTaskId, setSelectedTaskId] = React.useState(null)
    const [detailTab, setDetailTab] = React.useState('task')
    const [adminOpen, setAdminOpen] = React.useState(false)
    const [navigationError, setNavigationError] = React.useState(null)
    const boardRef = React.useRef(null)
    const detailRef = React.useRef(null)
    const linkedSession = React.useRef(null)

    const tree = resolveTree(visibleSnapshot, selectedTreeId)
    const task = resolveTask(tree, selectedTaskId)
    const root = rootTask(tree)
    const summary = summarizeTree(tree)
    const currentTask = sessionScoped ? taskForSession(tree, sessionId) : null
    const linked = sessionScoped && Boolean(navigation)
    const recovery = board.snapshot?.recovery
    const showSettings = !sessionScoped && mainTab === 'settings'
    const catalog = useModelCatalog(remote, showSettings)
    const activeLocale = localeSnapshot.active

    // The conversation follows the organization tree in both directions: a
    // conversation change selects the node of the Agent it now shows.
    React.useEffect(() => {
      const link = sessionLink(tree, sessionId, linkedSession.current)
      if (!link) return
      linkedSession.current = sessionId
      setSelectedTreeId(link.treeId)
      setSelectedTaskId(link.taskId)
      setDetailTab('task')
      setAdminOpen(false)
      setNavigationError(null)
    }, [tree, sessionId])

    const selectMainTab = tab => {
      setMainTab(tab)
      action.clear()
    }
    const onMainTabKeyDown = event => {
      let next = null
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = mainTab === 'board' ? 'settings' : 'board'
      if (event.key === 'Home') next = 'settings'
      if (event.key === 'End') next = 'board'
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
      // Picking a Boss task is also the way back from the bottom of a long
      // execution log, so it returns to the top even when the tree is unchanged.
      scrollToTop(boardRef.current)
    }
    const selectTask = (id, reveal = false) => {
      setSelectedTaskId(id)
      setDetailTab('task')
      setAdminOpen(false)
      if (reveal) {
        globalThis.requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: 'nearest' }))
      }
    }
    /**
     * A Session board's organization node switches the main conversation to
     * that Agent. A task without a native child has no conversation to open,
     * and the Agent already shown is left alone.
     */
    const openConversation = id => {
      if (!linked) return
      const target = conversationTarget(tree, tree?.tasks?.find(candidate => candidate.id === id), sessions)
      if (!target || targetSessionId(target) === sessionId) return
      try {
        navigation.openSession(target)
        setNavigationError(null)
      } catch (error) {
        setNavigationError(errorMessage(error))
      }
    }
    const selectOrgTask = id => {
      selectTask(id, true)
      openConversation(id)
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
    const toggleAdmin = value => {
      setAdminOpen(typeof value === 'boolean' ? value : current => !current)
      setDetailTab('task')
    }
    // A Session with a single objective has no Boss list to switch; the dock
    // then keeps only the header and any notice above the tree.
    const showBosses = Boolean(tree) && !showSettings && (!sessionScoped || visibleSnapshot.trees.length >= 2 || historyRemaining > 0)

    return h('main', {
      ref: boardRef,
      className: 'mega-board',
      'data-mega-revision': board.snapshot?.revision,
      'data-mega-session': sessionScoped ? sessionId : undefined,
      'data-mega-tab': sessionScoped ? undefined : mainTab,
    },
      h('style', null, styles),
      h(Dock, { boardRef },
        h(Header, { t, board, action, sessionScoped }),
        board.error
          ? h('div', { className: 'mega-alert', 'data-tone': 'error', role: 'alert' },
              h('p', { className: 'mega-alert-title' }, t('connectionError')),
              h('p', { className: 'mega-alert-body' }, isStaleClientError(board.error)
                ? board.error
                : `${board.error}\n${t('reconnect')}`),
              isStaleClientError(board.error)
                ? h('p', { className: 'mega-alert-body' }, t('staleClient'))
                : null)
          : null,
        action.error
          ? h('div', { className: 'mega-alert', 'data-tone': 'error', role: 'alert' },
              h('p', { className: 'mega-alert-title' }, t('actionFailed')),
              h('p', { className: 'mega-alert-body' }, action.error))
          : null,
        action.accepted
          ? h('div', { className: 'mega-alert', 'data-tone': 'info', role: 'status' }, t('actionSucceeded'))
          : null,
        navigationError
          ? h('div', { className: 'mega-alert', 'data-tone': 'error', role: 'alert' },
              h('p', { className: 'mega-alert-title' }, t('openConversationFailed')),
              h('p', { className: 'mega-alert-body' }, navigationError))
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
              }, t('settingsTab')),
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
              }, t('boardTab')))
          : null,
        showBosses ? h(TreeList, {
          snapshot: visibleSnapshot,
          tree,
          onSelect: selectTree,
          t,
          history: sessionScoped
            ? { remaining: historyRemaining, expanded: revealedHistory > 0, onShowMore: revealHistory }
            : null,
        }) : null),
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
            h(TreePanel, {
              tree,
              root,
              summary,
              t,
              locale: activeLocale,
              sessionScoped,
              action,
              navigation,
              adminOpen,
              onToggleAdmin: toggleAdmin,
              onShowDelivery: showDelivery,
              onExecuteTree: executeTree,
              canAddAdmin: Boolean(board.snapshot.capabilities.dynamicOrganization),
            }),
            summary.failed > 0 || summary.blocked > 0
              // An ended tree keeps its failures as a record; nothing in it can
              // be retried, so it must not ask for action that does not exist.
              ? h('div', {
                  className: 'mega-alert',
                  'data-tone': !isTerminalTask(root) && summary.failed > 0 ? 'error' : 'warning',
                  role: isTerminalTask(root) ? 'status' : 'alert',
                },
                  h('p', { className: 'mega-alert-title' }, t(isTerminalTask(root) ? 'treeFailuresEnded' : 'treeFailures')),
                  h('p', { className: 'mega-alert-body' }, t(isTerminalTask(root) ? 'treeFailuresEndedBody' : 'treeFailuresBody')))
              : null,
            h(BudgetAlerts, { tree, t, locale: activeLocale }),
            h(OrganizationTree, {
              tree,
              selectedTaskId: task?.id,
              currentTaskId: currentTask?.id ?? null,
              linked,
              onSelect: selectOrgTask,
              t,
            }),
            h(Kanban, { tree, selectedTaskId: task?.id, onSelect: selectTask, t, locale: activeLocale }),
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
                ? h(FinalDelivery, { tree, t, locale: activeLocale })
                : task
                  ? h(TaskDetails, { task, tree, t, locale: activeLocale, run: action.run, pending: action.pending })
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
            locale: activeLocale,
            catalog,
          }))
        : null)
  }

  return { MegaBoard, PanelIcon }
}
