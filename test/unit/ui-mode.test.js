import test from 'node:test'
import assert from 'node:assert/strict'
import { createMegaModeControl } from '../../src/ui/mode.js'

const settle = () => new Promise(resolve => setTimeout(resolve, 10))
const locale = { subscribe: () => () => {}, getSnapshot: () => ({ active: 'en' }), bind: () => key => key }

const binding = (sessionId, executionMode, extra = {}) => ({
  sessionId, executionMode, locked: false, canChange: true, boundAt: 1, ...extra,
})

/** A minimal hook runner: state, effects and external stores re-render on change. */
function createRenderer() {
  let scheduled = false
  let current = null
  const mounts = new Set()
  const schedule = () => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      for (const render of mounts) render()
    })
  }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) {
      const { hooks } = current
      const slot = current.cursor++
      if (hooks.length <= slot) hooks[slot] = typeof initial === 'function' ? initial() : initial
      const setState = value => {
        const next = typeof value === 'function' ? value(hooks[slot]) : value
        if (Object.is(next, hooks[slot])) return
        hooks[slot] = next
        schedule()
      }
      return [hooks[slot], setState]
    },
    useEffect(effect, deps) {
      const { hooks } = current
      const slot = current.cursor++
      const previous = hooks[slot]
      const changed = previous === undefined || deps === undefined
        || deps.length !== previous.deps.length
        || deps.some((dep, index) => !Object.is(dep, previous.deps[index]))
      if (!changed) return
      previous?.cleanup?.()
      const cleanup = effect()
      hooks[slot] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
    },
    useCallback(callback) { return callback },
    useMemo(factory) { return factory() },
    useRef(initial) {
      const { hooks } = current
      const slot = current.cursor++
      if (hooks.length <= slot) hooks[slot] = { current: initial }
      return hooks[slot]
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const { hooks } = current
      const slot = current.cursor++
      hooks[slot]?.unsubscribe?.()
      const entry = { getSnapshot, unsubscribe: subscribe(() => schedule()) }
      hooks[slot] = entry
      return entry.getSnapshot()
    },
  }
  return {
    React,
    mount(Component, props) {
      const hooks = []
      const view = { tree: null, mounted: true }
      const render = () => {
        if (!view.mounted) return
        current = { hooks, cursor: 0 }
        try {
          view.tree = Component(props)
        } finally {
          current = null
        }
      }
      mounts.add(render)
      render()
      return {
        get tree() { return view.tree },
        unmount() {
          view.mounted = false
          mounts.delete(render)
          for (const hook of hooks) {
            hook?.cleanup?.()
            hook?.unsubscribe?.()
          }
        },
      }
    },
  }
}

/** A remote that records calls and fails loudly on any board read or stream. */
function fakeRemote(bindings) {
  const calls = []
  return {
    calls,
    bindings,
    async mode(sessionId) {
      calls.push(['mode', sessionId])
      const value = bindings.get(sessionId)
      return value ? { ok: true, value } : { ok: false, error: { message: 'unknown session' } }
    },
    async selectMode(request) {
      calls.push(['selectMode', request.sessionId, request.executionMode, request.commandId])
      const value = { ...bindings.get(request.sessionId), ...request, executionMode: request.executionMode }
      bindings.set(request.sessionId, value)
      return { ok: true, value }
    },
    snapshot() { throw new Error('the switch and the badge must never read the board') },
    watch() { throw new Error('the switch and the badge must never stream the board') },
  }
}

const buttonOf = tree => tree.children.find(child => child?.type === 'button')

test('the switch and the badge read one Session mode and never open a board stream', async t => {
  const remote = fakeRemote(new Map([['session-one', binding('session-one', 'mega')]]))
  const { React, mount } = createRenderer()
  const { MegaModeControl, MegaSessionBadge } = createMegaModeControl(React, remote, locale)
  const badge = mount(MegaSessionBadge, { sessionId: 'session-one' })
  const control = mount(MegaModeControl, { sessionId: 'session-one' })
  t.after(() => { badge.unmount(); control.unmount() })
  await settle()

  assert.deepEqual(remote.calls, [['mode', 'session-one'], ['mode', 'session-one']])
  assert.equal(badge.tree.props.className, 'mega-session-badge')
  assert.equal(badge.tree.props['data-mega-session'], 'session-one')
  assert.equal(buttonOf(control.tree).props['data-enabled'], 'true')
  assert.equal(buttonOf(control.tree).props.disabled, false)
})

test('a normal Session shows no badge and a started Session keeps its switch locked', async t => {
  const remote = fakeRemote(new Map([[
    'session-two', binding('session-two', 'normal', { locked: true, canChange: false }),
  ]]))
  const { React, mount } = createRenderer()
  const { MegaModeControl, MegaSessionBadge } = createMegaModeControl(React, remote, locale)
  const badge = mount(MegaSessionBadge, { sessionId: 'session-two' })
  const control = mount(MegaModeControl, { sessionId: 'session-two' })
  t.after(() => { badge.unmount(); control.unmount() })
  await settle()

  assert.equal(badge.tree, null)
  assert.equal(buttonOf(control.tree).props.disabled, true)
  assert.equal(buttonOf(control.tree).props['data-enabled'], 'false')
  assert.equal(buttonOf(control.tree).props.title, 'modeLocked')
})

test('toggling selects the mode with a stable command id and both surfaces follow', async t => {
  const remote = fakeRemote(new Map([['session-three', binding('session-three', 'normal')]]))
  const { React, mount } = createRenderer()
  const { MegaModeControl, MegaSessionBadge } = createMegaModeControl(React, remote, locale)
  const control = mount(MegaModeControl, { sessionId: 'session-three' })
  t.after(() => control.unmount())
  await settle()

  buttonOf(control.tree).props.onClick()
  await settle()

  const selection = remote.calls.find(call => call[0] === 'selectMode')
  assert.deepEqual(selection.slice(0, 3), ['selectMode', 'session-three', 'mega'])
  assert.match(selection[3], /^[0-9a-f-]{36}$/)
  assert.equal(buttonOf(control.tree).props['data-enabled'], 'true')

  const badge = mount(MegaSessionBadge, { sessionId: 'session-three' })
  t.after(() => badge.unmount())
  assert.equal(badge.tree.props.className, 'mega-session-badge', 'the badge paints the known binding at once')
})

test('a rejected selection shows the failure and re-reads the authoritative binding', async t => {
  const remote = fakeRemote(new Map([['session-four', binding('session-four', 'normal')]]))
  remote.selectMode = async request => {
    remote.calls.push(['selectMode', request.sessionId, request.executionMode])
    return { ok: false, error: { message: 'Execution mode is locked after the first turn' } }
  }
  const { React, mount } = createRenderer()
  const { MegaModeControl } = createMegaModeControl(React, remote, locale)
  const control = mount(MegaModeControl, { sessionId: 'session-four' })
  t.after(() => control.unmount())
  await settle()

  buttonOf(control.tree).props.onClick()
  await settle()

  assert.deepEqual(remote.calls.map(call => call[0]), ['mode', 'selectMode', 'mode'])
  assert.equal(buttonOf(control.tree).props['data-error'], 'true')
  assert.equal(buttonOf(control.tree).props['data-enabled'], 'false')
  assert.equal(buttonOf(control.tree).props.title, 'modeFailed: Execution mode is locked after the first turn')
  assert.equal(control.tree.children.some(child => child?.props?.className === 'mega-mode-error'), true)
})

test('returning to a Session paints the known binding before the re-read lands', async t => {
  const remote = fakeRemote(new Map([['session-five', binding('session-five', 'mega')]]))
  const { React, mount } = createRenderer()
  const { MegaModeControl } = createMegaModeControl(React, remote, locale)
  const first = mount(MegaModeControl, { sessionId: 'session-five' })
  await settle()
  first.unmount()

  const second = mount(MegaModeControl, { sessionId: 'session-five' })
  t.after(() => second.unmount())
  assert.equal(buttonOf(second.tree).props['data-enabled'], 'true')
  assert.equal(buttonOf(second.tree).props.disabled, false)
  await settle()
  assert.equal(remote.calls.filter(call => call[0] === 'mode').length, 2, 'the binding is still re-read authoritatively')
})
