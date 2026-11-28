import { z } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { remoteSpec } from './typert.js'

window.__ModuleLoader__.load({
  id: '@mega-dsh/mega',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    function MegaPanel() {
      const [state, setState] = React.useState({ loading: true, snapshot: null, error: null })
      React.useEffect(() => {
        let disposed = false
        let stream
        try {
          stream = MegaPanel.remote.watch()
          setState({ loading: false, snapshot: null, error: null })
          void (async () => {
            try {
              for await (const snapshot of stream) if (!disposed) setState({ loading: false, snapshot, error: null })
            } catch (error) {
              if (!disposed) setState(previous => ({ ...previous, error: String(error) }))
            }
          })()
        } catch (error) {
          setState({ loading: false, snapshot: null, error: String(error) })
        }
        return () => { disposed = true; stream?.dispose() }
      }, [])
      const snapshot = state.snapshot
      return h('main', { style: { padding: 24, fontFamily: 'var(--dsw-alias-font-family)', color: 'var(--dsw-alias-color-text)' } },
        h('h1', null, 'Mega tasks'),
        state.error ? h('p', { role: 'alert' }, state.error) : null,
        h('p', null, state.loading ? 'Connecting…' : `Authoritative revision: ${snapshot?.revision ?? '—'}`),
        h('p', null, `Native Subagent service: ${snapshot?.capabilities?.nativeSubagents ? 'available' : 'unavailable'}`),
        h('button', {
          type: 'button',
          onClick: async () => {
            const result = await MegaPanel.remote.action({ type: 'ping' })
            if (!result.ok) setState(previous => ({ ...previous, error: result.error.message }))
          },
        }, 'Verify transport'),
        h('pre', null, JSON.stringify(snapshot, null, 2)))
    }

    return {
      inject: ['slots', 'remote', 'layout'],
      async apply(ctx) {
        const contribution = createTypertRemoteInfo(remoteSpec, z)
        const unmount = await ctx.remote.$mount(contribution)
        MegaPanel.remote = ctx.remote.megaBoard
        const disposePanel = ctx.slots.register({ name: 'main', key: 'mega' }, MegaPanel)
        const disposeEntry = ctx.slots.register({
          name: 'sidebar.panellist', id: 'mega', order: 20, label: 'Mega tasks',
        }, () => h('span', { 'aria-hidden': true }, 'M'))
        ctx.effect(() => async () => {
          disposeEntry()
          disposePanel()
          await unmount()
        })
      },
    }
  },
})
