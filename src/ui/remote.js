import { errorMessage } from './model.js'

/**
 * The Host caches a package's Typert descriptor for the lifetime of its process,
 * so a Client built against a newer contract can meet an older Host. A scope or
 * window argument the Host does not declare is rejected as an invalid argument;
 * the board then sends the older wire shape instead of showing an error.
 */
const argumentShapeError = error => error?.code === 'gateway/arguments-invalid'
  || /(?:args fields do not match the descriptor|failed boundary validation|client api: .* expected \d+ business argument)/i.test(error?.message ?? '')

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
   * of a new stream arrives. History expansion shares the same cached
   * snapshot; the board slices the trees it should show from it.
   */
  const lastSnapshot = new Map()

  function useBoardSnapshot(remote, sessionId = undefined, scope = undefined) {
    const scopeId = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : ''
    const history = scope?.history
    const latestPerSession = scope?.latestPerSession === true
    const memberSession = typeof scope?.memberSession === 'string' && scope.memberSession.length > 0
      ? scope.memberSession
      : undefined
    const windowRequest = scope === undefined
      ? undefined
      : {
          ...(latestPerSession ? { latestPerSession: true } : {}),
          ...(Number.isSafeInteger(history) && history >= 0 ? { history } : {}),
          ...(memberSession === undefined ? {} : { memberSession }),
        }
    const windowKey = windowRequest === undefined ? '' : JSON.stringify(windowRequest)
    // Expanding history keeps the cached snapshot; the board slices from it.
    const cacheKey = `${scopeId}\u0000${latestPerSession ? 'latest' : 'window'}\u0000${memberSession ?? ''}`
    const [reloadKey, setReloadKey] = React.useState(0)
    const [state, setState] = React.useState({
      loading: !lastSnapshot.has(cacheKey),
      connected: false,
      snapshot: lastSnapshot.get(cacheKey) ?? null,
      error: null,
    })

    React.useEffect(() => {
      let active = true
      const controller = new AbortController()
      let generation = 0
      let stream = null
      let retryTimer = null
      let retryAttempt = 0

      // A newer Host accepts the tree window; a Host with an older cached
      // descriptor accepts only the Session (or neither). Every attempt keeps
      // the two positional holes the current descriptor declares, so the wire
      // args just omit the fields an older Host does not know. Any other
      // validation error is returned unchanged.
      const requestScopes = [[sessionId, windowRequest]]
      if (windowRequest !== undefined) requestScopes.push([sessionId, undefined])
      if (sessionId !== undefined) requestScopes.push([undefined, undefined])

      const readSnapshot = async () => {
        let lastError
        for (const [scope, windowValue] of requestScopes) {
          let result
          try {
            result = await remote.snapshot(scope, windowValue, controller.signal)
          } catch (error) {
            if (!argumentShapeError(error)) throw error
            lastError = error
            continue
          }
          if (result.ok) return result
          if (!argumentShapeError(result.error)) return result
          lastError = result.error
        }
        return { ok: false, error: lastError ?? new Error('Mega board snapshot failed') }
      }

      const openStream = () => {
        const opens = requestScopes.map(([scope, windowValue]) =>
          () => remote.watch(scope, windowValue, controller.signal))
        const handles = []
        return {
          iterate: (async function* () {
            let lastError
            for (const open of opens) {
              let handle
              try {
                handle = open()
              } catch (error) {
                if (!argumentShapeError(error)) throw error
                lastError = error
                continue
              }
              handles.push(handle)
              let yielded = false
              try {
                for await (const snapshot of handle) {
                  yielded = true
                  yield snapshot
                }
                return
              } catch (error) {
                if (yielded || !argumentShapeError(error)) throw error
                lastError = error
                try { handle?.dispose?.() } catch {}
                const index = handles.indexOf(handle)
                if (index !== -1) handles.splice(index, 1)
                continue
              }
            }
            throw lastError ?? new Error('Mega board watch ended before disposal')
          })(),
          dispose: () => {
            for (const handle of handles) {
              try { handle?.dispose?.() } catch {}
            }
            handles.length = 0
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
            if (result.value.revision >= (lastSnapshot.get(cacheKey)?.revision ?? -1)) lastSnapshot.set(cacheKey, result.value)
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
            if (snapshot.revision >= (lastSnapshot.get(cacheKey)?.revision ?? -1)) lastSnapshot.set(cacheKey, snapshot)
            update(previous => ({
              ...previous,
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
    }, [remote, scopeId, windowKey, reloadKey])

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
