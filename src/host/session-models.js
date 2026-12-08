/**
 * The model route each native Session actually used, read from the
 * authoritative session log instead of from Mega's own bookkeeping.
 *
 * A live Session folds its own `request/context` and `request/header` events
 * incrementally, so reading it is cheap and always current. A Session that is
 * no longer live (a settled child, a Session from another Host process) is
 * read once through the Host session-query service and then cached, because a
 * finished log cannot change. Reads never resume or attach a cold Session.
 */

/** Errors that will not become readable by trying again later. */
const PERMANENT_CODES = new Set([
  'SESSION_QUERY_SESSION_NOT_FOUND',
  'SESSION_QUERY_CORRUPT_SESSION',
  'SESSION_QUERY_SOURCE_CONFLICT',
])
const PERMANENT_NAMES = new Set(['SessionPersistenceNotFoundError', 'SessionPersistenceCorruptionError'])

const nonEmptyString = value => typeof value === 'string' && value.length > 0

/**
 * One route from the latest resolved request context and the header in force.
 * The context is what actually served a request and wins; the header is the
 * fallback before the first resolved context. A route never mixes fields from
 * the two sources, and the header contributes the reasoning effort only when
 * it describes the same provider/model.
 * @param {{ provider?: unknown, model?: unknown } | null | undefined} context
 * @param {{ provider?: unknown, model?: unknown, reasoningEffort?: unknown } | null | undefined} config
 * @returns {{ provider: string, model: string, reasoningEffort?: string } | null}
 */
export function resolveRoute(context, config) {
  const complete = value => nonEmptyString(value?.provider) && nonEmptyString(value?.model) ? value : null
  const header = complete(config)
  const route = complete(context) ?? header
  if (!route) return null
  const effort = header !== null && header.provider === route.provider && header.model === route.model
    && nonEmptyString(header.reasoningEffort)
    ? header.reasoningEffort
    : undefined
  return { provider: route.provider, model: route.model, ...effort === undefined ? {} : { reasoningEffort: effort } }
}

/** The route one Session actually used, or null before its first model request. */
export function sessionRoute(session) {
  const context = typeof session?.requestContext === 'function' ? session.requestContext() : null
  const config = typeof session?.requestHeader === 'function' ? session.requestHeader()?.config : null
  return resolveRoute(context, config)
}

const sameRoute = (left, right) => left === null || right === null
  ? left === right
  : left.provider === right.provider && left.model === right.model && left.reasoningEffort === right.reasoningEffort

export class SessionModelObserver {
  /**
   * @param {object} options
   * @param {{ get(id: string): unknown }} options.sessions live Session store
   * @param {() => { inspectSession(id: string, read: (session: unknown) => unknown, signal?: AbortSignal): Promise<unknown> } | undefined} options.query
   * @param {() => void} [options.onChanged] called when a previously unknown or changed route becomes known
   * @param {(scope: string, error: unknown) => void} [options.onError]
   * @param {() => number} [options.now]
   * @param {number} [options.maxParallel]
   * @param {number} [options.retryDelayMs]
   */
  constructor({ sessions, query, onChanged, onError, now = () => Date.now(), maxParallel = 4, retryDelayMs = 30000 }) {
    this.sessions = sessions
    this.query = query
    this.onChanged = onChanged
    this.onError = onError
    this.now = now
    this.maxParallel = maxParallel
    this.retryDelayMs = retryDelayMs
    /** sessionId -> { route } once known, or { retryAt } after a retryable failure. */
    this.known = new Map()
    this.active = new Map()
    this.queue = []
    this.closed = false
  }

  /**
   * The latest known actual route of one Session.
   * @returns {object | null | undefined} the route, null when the Session has
   *   no model request, or undefined while a cold read is still outstanding.
   */
  routeOf(sessionId) {
    if (!nonEmptyString(sessionId)) return null
    const live = this.sessions.get(sessionId)
    if (live) {
      const route = sessionRoute(live)
      this.remember(sessionId, route)
      return route
    }
    const entry = this.known.get(sessionId)
    if (entry && 'route' in entry) return entry.route
    this.schedule(sessionId, entry?.retryAt ?? 0)
    return undefined
  }

  /**
   * Re-read one live Session after a route event.
   * @returns {boolean} true only when a Session the board already showed
   *   changed its route, so an unrelated Session never republishes the board.
   */
  refresh(sessionId) {
    if (!this.known.has(sessionId)) return false
    const live = this.sessions.get(sessionId)
    if (!live) return false
    return this.remember(sessionId, sessionRoute(live))
  }

  dispose() {
    this.closed = true
    this.queue = []
    for (const controller of this.active.values()) controller.abort()
    this.active.clear()
  }

  remember(sessionId, route) {
    const previous = this.known.get(sessionId)
    if (previous && 'route' in previous && sameRoute(previous.route, route)) return false
    this.known.set(sessionId, { route })
    return true
  }

  schedule(sessionId, retryAt) {
    if (this.closed || this.active.has(sessionId) || this.queue.includes(sessionId)) return
    if (!this.query()) return
    if (retryAt > this.now()) return
    this.queue.push(sessionId)
    this.pump()
  }

  pump() {
    while (!this.closed && this.active.size < this.maxParallel && this.queue.length > 0) {
      const query = this.query()
      if (!query) {
        this.queue = []
        return
      }
      const sessionId = this.queue.shift()
      const controller = new AbortController()
      this.active.set(sessionId, controller)
      let reading
      try {
        reading = Promise.resolve(query.inspectSession(sessionId, sessionRoute, controller.signal))
      } catch (error) {
        reading = Promise.reject(error)
      }
      reading.then(
        route => {
          if (this.closed) return
          this.known.set(sessionId, { route: route ?? null })
          this.onChanged?.()
        },
        error => {
          if (this.closed || controller.signal.aborted) return
          const permanent = PERMANENT_CODES.has(error?.code) || PERMANENT_NAMES.has(error?.name)
          this.known.set(sessionId, permanent ? { route: null } : { retryAt: this.now() + this.retryDelayMs })
          this.onError?.('session_model', error)
        },
      ).finally(() => {
        this.active.delete(sessionId)
        this.pump()
      })
    }
  }
}
