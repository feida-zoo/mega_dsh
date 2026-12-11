import { z } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { remoteSpec } from './typert.js'
import { createMegaBoard } from './ui/board.js'
import { dictionaries, NS } from './ui/locale.js'
import { createMegaModeControl } from './ui/mode.js'

window.__ModuleLoader__.load({
  id: '@mega-dsh/mega',
  factory(require) {
    const React = require('react')

    return {
      inject: ['slots', 'remote', 'layout', 'locale', 'uiWorkspace', 'sessions'],
      async apply(ctx) {
        const contribution = createTypertRemoteInfo(remoteSpec, z)
        const unmount = await ctx.remote.$mount(contribution)
        // Follow DSH's official action-cards pattern: consume the newly mounted
        // namespace in a child that explicitly injects remote.megaBoard.
        const board = ctx.inject(['remote.megaBoard'], inner => {
          inner.effect(() => ctx.locale.register(NS, dictionaries), 'mega: dictionaries')
          const { MegaBoard, PanelIcon } = createMegaBoard(React, inner.remote.megaBoard, inner.locale, inner.uiWorkspace, inner.sessions)
          const { MegaModeControl, MegaSessionBadge } = createMegaModeControl(React, inner.remote.megaBoard, inner.locale)
          const t = inner.locale.bind(NS)
          const disposePanel = inner.slots.inject('main', () => inner.slots.register({
            name: 'main', key: 'mega', locale: NS,
          }, MegaBoard))
          const disposeEntry = inner.slots.inject('sidebar.panellist', () => inner.slots.register({
            name: 'sidebar.panellist', id: 'mega', order: 20,
            label: () => t('panel'), locale: NS,
          }, PanelIcon))
          const disposeMode = inner.slots.inject('conversation.hero.options', () => inner.slots.register({
            name: 'conversation.hero.options', id: 'mega-mode', order: 30,
          }, MegaModeControl))
          const disposeSessionView = inner.slots.inject('conversation.view', () => inner.slots.register({
            name: 'conversation.view', id: 'mega', order: 20, label: () => 'Mega', locale: NS,
          }, MegaBoard))
          // The Mega indicator belongs in the composer tool row, right after the
          // permission and plan controls; the Session header utilities are for
          // interactive controls and are rarely looked at while reading a Session.
          const disposeBadge = inner.slots.inject('conversation.input.left', () => inner.slots.register({
            name: 'conversation.input.left', id: 'mega-mode-badge', order: 5,
          }, MegaSessionBadge))
          inner.effect(() => () => {
            disposeBadge()
            disposeSessionView()
            disposeMode()
            disposeEntry()
            disposePanel()
          }, 'mega: board slots')
        })
        try {
          await board
        } catch (error) {
          await board.dispose()
          await unmount()
          throw error
        }
        ctx.effect(() => async () => {
          await board.dispose()
          await unmount()
        }, 'mega: board resources')
      },
    }
  },
})
