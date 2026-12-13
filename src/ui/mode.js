import { createBoardHooks } from './remote.js'
import { NS } from './locale.js'

export function createMegaModeControl(React, remote, locale) {
  const h = React.createElement
  const { useSessionMode } = createBoardHooks(React)

  function MegaModeControl({ sessionId }) {
    const subscribe = React.useCallback(callback => locale.subscribe(callback), [locale])
    const snapshot = React.useCallback(() => locale.getSnapshot(), [locale])
    React.useSyncExternalStore(subscribe, snapshot, snapshot)
    const t = React.useMemo(() => locale.bind(NS), [locale])
    // One Session's binding, never the board: a conversation switch must not
    // make the Host build and send every Mega tree.
    const mode = useSessionMode(remote, sessionId)

    const toggle = () => {
      if (mode.saving || !mode.canChange) return
      void mode.select(mode.executionMode === 'mega' ? 'normal' : 'mega')
    }

    const title = mode.error
      ? `${t('modeFailed')}: ${mode.error}`
      : !mode.canChange && !mode.loading ? t('modeLocked') : t('modeDescription')
    return h('span', { className: 'mega-mode-control' },
      h('style', null, modeStyles),
      h('button', {
        type: 'button', role: 'switch',
        className: 'mega-mode-switch',
        'aria-checked': mode.executionMode === 'mega',
        'aria-label': t('modeMega'),
        'aria-busy': mode.saving,
        'data-enabled': mode.executionMode === 'mega' ? 'true' : 'false',
        'data-error': mode.error ? 'true' : 'false',
        disabled: mode.loading || mode.saving || !mode.canChange,
        title,
        onClick: toggle,
      },
        h('svg', {
          className: 'mega-mode-icon', viewBox: '0 0 16 16', width: 16, height: 16,
          fill: 'none', 'aria-hidden': true,
        },
          h('path', { d: 'M8 5v3m0 0-3 3m3-3 3 3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
          h('circle', { cx: 8, cy: 3.5, r: 1.7, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('circle', { cx: 4, cy: 12.5, r: 1.7, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('circle', { cx: 12, cy: 12.5, r: 1.7, stroke: 'currentColor', strokeWidth: 1.3 })),
        h('span', { className: 'mega-mode-title' }, 'Mega'),
        h('span', { className: 'mega-mode-track', 'aria-hidden': true }, h('span', { className: 'mega-mode-thumb' }))),
      mode.error ? h('span', { className: 'mega-mode-error', role: 'alert', title }, '!') : null)
  }

  function MegaSessionBadge({ sessionId }) {
    const subscribe = React.useCallback(callback => locale.subscribe(callback), [locale])
    const snapshot = React.useCallback(() => locale.getSnapshot(), [locale])
    React.useSyncExternalStore(subscribe, snapshot, snapshot)
    const t = React.useMemo(() => locale.bind(NS), [locale])
    const mode = useSessionMode(remote, sessionId)
    if (mode.executionMode !== 'mega') return null
    return h('span', {
      className: 'mega-session-badge',
      title: t('modeMega'),
      'aria-label': t('modeMega'),
      'data-mega-session': sessionId,
    },
      h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M8 5v3m0 0-3 3m3-3 3 3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
        h('circle', { cx: 8, cy: 3.5, r: 1.7, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('circle', { cx: 4, cy: 12.5, r: 1.7, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('circle', { cx: 12, cy: 12.5, r: 1.7, stroke: 'currentColor', strokeWidth: 1.3 })),
      h('span', null, 'Mega'))
  }

  return { MegaModeControl, MegaSessionBadge }
}

const modeStyles = String.raw`
.mega-mode-control { display: inline-flex; min-width: 0; align-items: center; vertical-align: middle; }
.mega-mode-switch { display: inline-flex; min-width: 0; min-height: 28px; align-items: center; gap: 6px; padding: 3px 6px; border: 0; border-radius: 6px; color: var(--dsw-alias-label-secondary); background: transparent; cursor: pointer; font: inherit; }
.mega-mode-switch:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.mega-mode-switch[data-enabled="true"] { color: var(--dsw-alias-label-primary); }
.mega-mode-switch[data-error="true"] { color: var(--dsw-alias-state-error-primary); }
.mega-mode-switch:disabled { opacity: .5; cursor: not-allowed; }
.mega-mode-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.mega-mode-icon { flex: none; }
.mega-mode-title { font-size: 12px; font-weight: 500; line-height: 1.2; white-space: nowrap; }
.mega-mode-track { display: inline-flex; flex: none; align-items: center; width: 24px; height: 14px; padding: 2px; border-radius: 999px; background: var(--dsw-alias-border-l2); transition: background .15s ease; }
.mega-mode-thumb { width: 10px; height: 10px; border-radius: 50%; background: var(--dsw-alias-bg-layer-1); transition: transform .15s ease; }
.mega-mode-switch[data-enabled="true"] .mega-mode-track { background: var(--dsw-alias-brand-primary); }
.mega-mode-switch[data-enabled="true"] .mega-mode-thumb { transform: translateX(10px); }
.mega-mode-error { display: inline-flex; width: 14px; height: 14px; align-items: center; justify-content: center; margin-left: 3px; border-radius: 50%; color: var(--dsw-alias-bg-base); background: var(--dsw-alias-state-error-primary); font-size: 10px; font-weight: 700; }
.mega-session-badge { display: inline-flex; flex: none; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); border-radius: 999px; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); font-size: 12px; font-weight: 600; line-height: 1; white-space: nowrap; }
.mega-session-badge svg { flex: none; }
@media (prefers-reduced-motion: reduce) { .mega-mode-track, .mega-mode-thumb { transition: none; } }
`
