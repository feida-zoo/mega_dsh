import { errorMessage } from './model.js'
import { createBoardHooks } from './remote.js'
import { NS } from './locale.js'

export function createMegaModeControl(React, remote, locale) {
  const h = React.createElement
  const { useBoardSnapshot } = createBoardHooks(React)

  function MegaModeControl({ sessionId }) {
    const subscribe = React.useCallback(callback => locale.subscribe(callback), [locale])
    const snapshot = React.useCallback(() => locale.getSnapshot(), [locale])
    React.useSyncExternalStore(subscribe, snapshot, snapshot)
    const t = React.useMemo(() => locale.bind(NS), [locale])
    const board = useBoardSnapshot(remote)
    const [state, setState] = React.useState({
      loading: true, saving: false, canChange: false, executionMode: 'normal', error: null,
    })
    const mutation = React.useRef(0)

    React.useEffect(() => {
      let active = true
      setState({ loading: true, saving: false, canChange: false, executionMode: 'normal', error: null })
      void remote.mode(sessionId).then(result => {
        if (!active) return
        if (!result.ok) {
          setState(previous => ({ ...previous, loading: false, error: errorMessage(result.error) }))
          return
        }
        setState({ loading: false, saving: false, ...result.value, error: null })
      })
      return () => { active = false }
    }, [sessionId])

    React.useEffect(() => {
      const binding = board.snapshot?.bindings?.find(item => item.sessionId === sessionId)
      if (!binding) return
      setState(previous => ({
        ...previous,
        loading: false,
        executionMode: binding.executionMode,
        canChange: !binding.locked,
        error: null,
      }))
    }, [board.snapshot, sessionId])

    const toggle = async () => {
      if (state.saving || !state.canChange) return
      const generation = ++mutation.current
      const executionMode = state.executionMode === 'mega' ? 'normal' : 'mega'
      setState(previous => ({ ...previous, saving: true, error: null }))
      const result = await remote.selectMode({
        sessionId, executionMode, commandId: crypto.randomUUID(),
      })
      if (generation !== mutation.current) return
      if (!result.ok) {
        const refreshed = await remote.mode(sessionId)
        setState(previous => ({
          ...previous,
          ...(refreshed.ok ? refreshed.value : {}),
          saving: false,
          error: errorMessage(result.error),
        }))
        return
      }
      setState({ loading: false, saving: false, ...result.value, error: null })
    }

    return h('span', { className: 'mega-mode-control' },
      h('style', null, modeStyles),
      h('button', {
        type: 'button', role: 'switch',
        className: 'mega-mode-switch',
        'aria-checked': state.executionMode === 'mega',
        'aria-label': t('modeMega'),
        'data-enabled': state.executionMode === 'mega' ? 'true' : 'false',
        disabled: state.loading || state.saving || !state.canChange,
        title: !state.canChange && !state.loading ? t('modeLocked') : t('modeDescription'),
        onClick: toggle,
      }, h('span', { className: 'mega-mode-track', 'aria-hidden': true }, h('span', { className: 'mega-mode-thumb' })),
        h('span', { className: 'mega-mode-copy' },
          h('span', { className: 'mega-mode-title' }, t('modeMega')),
          h('span', { className: 'mega-mode-description' }, state.saving ? t('actionPending') : t('modeDescription')))),
      state.error ? h('span', { className: 'mega-mode-error', role: 'alert' }, `${t('modeFailed')}: ${state.error}`) : null)
  }

  return { MegaModeControl }
}

const modeStyles = String.raw`
.mega-mode-control { display: inline-flex; min-width: 0; align-items: center; gap: 8px; }
.mega-mode-switch { display: inline-flex; min-width: 0; align-items: center; gap: 8px; padding: 5px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); cursor: pointer; text-align: left; }
.mega-mode-switch:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); }
.mega-mode-switch:disabled { opacity: .58; cursor: not-allowed; }
.mega-mode-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.mega-mode-track { display: inline-flex; align-items: center; width: 28px; height: 16px; padding: 2px; border-radius: 999px; background: var(--dsw-alias-border-l3); transition: background .15s ease; }
.mega-mode-thumb { width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-bg-layer-1); transition: transform .15s ease; }
.mega-mode-switch[data-enabled="true"] .mega-mode-track { background: var(--dsw-alias-brand-primary); }
.mega-mode-switch[data-enabled="true"] .mega-mode-thumb { transform: translateX(12px); }
.mega-mode-copy { display: grid; min-width: 0; }
.mega-mode-title { font-size: 12px; font-weight: 600; white-space: nowrap; }
.mega-mode-description { max-width: 260px; color: var(--dsw-alias-label-secondary); font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mega-mode-error { max-width: 320px; color: var(--dsw-alias-state-error-primary); font-size: 11px; }
@media (prefers-reduced-motion: reduce) { .mega-mode-track, .mega-mode-thumb { transition: none; } }
`
