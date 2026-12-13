import { errorMessage } from './model.js'

/**
 * The Host caches a package's Typert descriptor for the lifetime of its process,
 * so a Client built against a newer contract can meet an older Host. A scope
 * argument the Host does not declare is rejected as an invalid argument; the
 * board then falls back to the unscoped calls instead of showing an error.
 */
const scopeUnsupported = error => error?.code === 'gateway/arguments-invalid'

/**
 * The latest mode binding per root Session, shared by the switch and the badge
 * so both read one Session once and a remount paints what is already known.
 * One entry is immutable: a change replaces it and notifies the subscribers.
 */
const modeStore = new Map()
const modeListeners = new Set()
const UNKNOWN_MODE = Object.freeze({ view: null, error: null })

function publishMode(sessionId, entry) {
  modeStore.set(sessionId, entry)
  for (const listener of [...modeListeners]) listener()
}

/** React is supplied by the ModuleLoader factory; no second React is bundled. */
export function createBoardHooks(React) {
  /**
   * The last snapshot per scope, so returning to the board paints the known
   * state immediately instead of flashing "connecting" while the first frame
   * of a new stream arrives.
   */
  const lastSnapshot = new Map()

  function useBoardSnapshot(remote, sessionId = undefined) {
    const scope = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : ''
    const [reloadKey, setReloadKey] = React.useState(0)
    const [state, setState] = React.useState({
      loading: !lastSnapshot.has(scope),
      connected: false,
      snapshot: lastSnapshot.get(scope) ?? null,
      error: null,
    })

    React.useEffect(() => {
      let active = true
      const controller = new AbortController()
      let generation = 0
      let stream = null
      let retryTimer = null
      let retryAttempt = 0

      // The mounted descriptor declares one business argument plus the signal,
      // so the global board passes an explicit undefined scope. A Host whose
      // descriptor predates the scope declares only the signal.
      const readSnapshot = async () => {
        const scoped = await remote.snapshot(sessionId, controller.signal)
        if (scoped.ok || scope === '' || !scopeUnsupported(scoped.error)) return scoped
        return remote.snapshot(controller.signal)
      }
      const openStream = () => {
        const current = remote.watch(sessionId, controller.signal)
        if (scope === '') return { iterate: current, dispose: () => current.dispose() }
        let fallback = null
        return {
          iterate: (async function* () {
            try {
              yield * current
            } catch (error) {
              if (!scopeUnsupported(error)) throw error
              fallback = remote.watch(controller.signal)
              yield * fallback
            }
          })(),
          dispose: () => {
            current.dispose()
            fallback?.dispose()
          },
        }
      }
      const disposeStream = () => {
        stream?.dispose()
        stream = null
      }
      const update = updater => {
        if (active) setState(updater)
      }
      const scheduleReconnect = (ownsGeneration, error) => {
        if (!active || ownsGeneration !== generation) return
        disposeStream()
        const message = errorMessage(error) || 'Mega board watch ended'
        update(previous => ({
          ...previous,
          loading: false,
          connected: false,
          error: message,
        }))
        const delay = Math.min(10_000, 1_000 * (2 ** retryAttempt))
        retryAttempt += 1
        retryTimer = globalThis.setTimeout(() => {
          retryTimer = null
          void connect(true)
        }, delay)
      }

      async function connect(reread) {
        if (!active) return
        const ownsGeneration = ++generation
        if (retryTimer !== null) {
          globalThis.clearTimeout(retryTimer)
          retryTimer = null
        }
        disposeStream()
        update(previous => ({
          ...previous,
          loading: !previous.snapshot,
          connected: false,
          error: reread ? previous.error : null,
        }))

        // A direct authoritative reread closes the carrier-loss gap. The new
        // watch still sends its own first frame, so changes after that read
        // cannot be missed.
        if (reread) {
          try {
            const result = await readSnapshot()
            if (!active || ownsGeneration !== generation) return
            if (!result.ok) throw result.error
            if (result.value.revision >= (lastSnapshot.get(scope)?.revision ?? -1)) lastSnapshot.set(scope, result.value)
            update(previous => ({
              ...previous,
              loading: false,
              snapshot: result.value.revision >= (previous.snapshot?.revision ?? -1)
                ? result.value
                : previous.snapshot,
            }))
          } catch (error) {
            scheduleReconnect(ownsGeneration, error)
            return
          }
        }

        try {
          stream = openStream()
          for await (const snapshot of stream.iterate) {
            if (!active || ownsGeneration !== generation) break
            retryAttempt = 0
            if (snapshot.revision >= (lastSnapshot.get(scope)?.revision ?? -1)) lastSnapshot.set(scope, snapshot)
            update(previous => ({
              loading: false,
              connected: true,
              error: null,
              snapshot: snapshot.revision >= (previous.snapshot?.revision ?? -1)
                ? snapshot
                : previous.snapshot,
            }))
          }
          if (active && ownsGeneration === generation) {
            scheduleReconnect(ownsGeneration, new Error('Mega board watch ended before disposal'))
          }
        } catch (error) {
          scheduleReconnect(ownsGeneration, error)
        }
      }

      void connect(false)
      return () => {
        active = false
        controller.abort()
        generation += 1
        if (retryTimer !== null) globalThis.clearTimeout(retryTimer)
        retryTimer = null
        disposeStream()
      }
    }, [remote, scope, reloadKey])

    const reload = React.useCallback(() => setReloadKey(value => value + 1), [])
    return { ...state, reload }
  }

  function useActionRunner(remote) {
    const [state, setState] = React.useState({ pending: null, error: null, accepted: false })
    const mounted = React.useRef(true)
    React.useEffect(() => {
      mounted.current = true
      return () => { mounted.current = false }
    }, [])

    const run = React.useCallback(async request => {
      setState({ pending: request.type, error: null, accepted: false })
      try {
        const result = await remote.action(request)
        if (!mounted.current) return false
        if (!result.ok) {
          setState({ pending: null, error: errorMessage(result.error), accepted: false })
          return false
        }
        if (result.value?.accepted !== true) {
          setState({ pending: null, error: 'Host did not accept the Mega board action', accepted: false })
          return false
        }
        setState({ pending: null, error: null, accepted: true })
        return true
      } catch (error) {
        if (mounted.current) setState({ pending: null, error: errorMessage(error), accepted: false })
        return false
      }
    }, [remote])

    const clear = React.useCallback(() => {
      setState(previous => ({ ...previous, error: null, accepted: false }))
    }, [])
    return { ...state, run, clear }
  }

  /**
   * The model catalog is loaded only while a surface needs it. The Host owns
   * provider grouping and effort metadata; the Client never guesses a route.
   */
  function useModelCatalog(remote, enabled) {
    const [reloadKey, setReloadKey] = React.useState(0)
    const [state, setState] = React.useState({ loading: false, groups: [], failures: [], error: null })

    React.useEffect(() => {
      if (!enabled) return
      let active = true
      const controller = new AbortController()
      setState(previous => ({ ...previous, loading: true, error: null }))
      const load = async () => {
        try {
          const result = await remote.models(controller.signal)
          if (!active) return
          if (!result.ok) throw result.error
          setState({
            loading: false,
            groups: result.value.groups ?? [],
            failures: result.value.failures ?? [],
            error: null,
          })
        } catch (error) {
          if (active) setState(previous => ({ ...previous, loading: false, error: errorMessage(error) }))
        }
      }
      void load()
      return () => {
        active = false
        controller.abort()
      }
    }, [remote, enabled, reloadKey])

    const reload = React.useCallback(() => setReloadKey(value => value + 1), [])
    return { ...state, reload }
  }

  /**
   * One Session's execution-mode binding, read per Session instead of streaming
   * the board. The switch and the badge sit in every conversation, so they must
   * never make a Session switch open a board stream: a board snapshot carries
   * every Mega tree, and the Host builds it synchronously.
   */
  function useSessionMode(remote, sessionId) {
    const valid = typeof sessionId === 'string' && sessionId.length > 0
    const subscribe = React.useCallback(listener => {
      modeListeners.add(listener)
      return () => { modeListeners.delete(listener) }
    }, [])
    const getSnapshot = React.useCallback(
      () => (valid ? modeStore.get(sessionId) ?? UNKNOWN_MODE : UNKNOWN_MODE),
      [sessionId, valid],
    )
    const cached = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    const [pending, setPending] = React.useState(false)
    const [error, setError] = React.useState(null)
    const mutation = React.useRef(0)

    React.useEffect(() => {
      if (!valid) return
      let active = true
      const generation = ++mutation.current
      setError(null)
      const read = async () => {
        try {
          const result = await remote.mode(sessionId)
          if (!active || generation !== mutation.current) return
          if (!result.ok) {
            setError(errorMessage(result.error))
            return
          }
          publishMode(sessionId, { view: result.value, error: null })
        } catch (failure) {
          if (active && generation === mutation.current) setError(errorMessage(failure))
        }
      }
      void read()
      return () => { active = false }
    }, [remote, sessionId, valid])

    const select = React.useCallback(async executionMode => {
      if (!valid) return { ok: false, error: new Error('Mode selection requires a Session') }
      const generation = ++mutation.current
      setPending(true)
      setError(null)
      try {
        const result = await remote.selectMode({
          sessionId, executionMode, commandId: globalThis.crypto.randomUUID(),
        })
        if (generation !== mutation.current) return result
        if (result.ok) {
          publishMode(sessionId, { view: result.value, error: null })
          return result
        }
        setError(errorMessage(result.error))
        // A rejected selection leaves the authoritative binding to be re-read.
        const refreshed = await remote.mode(sessionId)
        if (generation === mutation.current && refreshed.ok) {
          publishMode(sessionId, { view: refreshed.value, error: null })
        }
        return result
      } catch (failure) {
        if (generation === mutation.current) setError(errorMessage(failure))
        return { ok: false, error: failure }
      } finally {
        if (generation === mutation.current) setPending(false)
      }
    }, [remote, sessionId, valid])

    const view = cached.view
    return {
      loading: valid && view === null && error === null,
      saving: pending,
      executionMode: view?.executionMode ?? 'normal',
      locked: view?.locked ?? false,
      canChange: view?.canChange ?? false,
      boundAt: view?.boundAt ?? null,
      error,
      select,
    }
  }

  return { useBoardSnapshot, useActionRunner, useModelCatalog, useSessionMode }
}
