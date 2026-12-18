/**
 * Pure ordering and windowing for the Boss trees a board shows.
 *
 * The Session board keeps the current objective and loads older objectives
 * only on request. The Host and the Client use the same ordering so the
 * Host can omit the trees the Client would hide anyway.
 */

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled'])

/** Newest first, with the same ID tie-break as the Session history selector. */
const newer = (left, right) =>
  (right.createdAt ?? 0) - (left.createdAt ?? 0)
  || String(right.id).localeCompare(String(left.id))

/** An active objective wins; otherwise the newest tree is the default. */
const preferred = (left, right) =>
  Number(TERMINAL.has(left.status)) - Number(TERMINAL.has(right.status))
  || newer(left, right)

/** The latest objective first, then the remaining history newest first. */
export function orderSessionTrees(trees = []) {
  if (trees.length === 0) return []
  const [latest, ...history] = [...trees].sort(preferred)
  history.sort(newer)
  return [latest, ...history]
}

/**
 * The latest Boss tree of every Session, newest first.
 * @param {object[]} trees
 * @param {(tree: object) => unknown} [sessionOf] tree object or stored root field
 */
export function latestTreesPerSession(trees = [], sessionOf = tree => tree?.bossSessionId) {
  const groups = new Map()
  for (const tree of trees) {
    const key = sessionOf(tree)
    const group = groups.get(key)
    if (group) group.push(tree)
    else groups.set(key, [tree])
  }
  return [...groups.values()].map(group => orderSessionTrees(group)[0]).sort(newer)
}

/**
 * One Session board window: the latest objective plus the revealed history.
 * `total` is the authoritative tree count when the Host sent only a window.
 * @param {object[]} trees loaded trees
 * @param {number} revealed number of historical trees the user expanded
 * @param {number} [total] trees available before windowing
 */
export function sessionTreeWindow(trees = [], revealed = 0, total = undefined) {
  const ordered = orderSessionTrees(trees)
  const limit = Number.isSafeInteger(revealed) && revealed > 0 ? revealed : 0
  const visible = ordered.slice(0, 1 + limit)
  const available = Number.isSafeInteger(total) && total >= 0
    ? Math.max(total, ordered.length)
    : ordered.length
  return {
    trees: visible,
    total: available,
    remaining: Math.max(0, available - visible.length),
  }
}

/**
 * Group stored task records into their parent-root tree in one pass.
 *
 * This replaces the per-root full-session scan a board snapshot used to do.
 * Malformed orphans and cycles stay attached only to the newest Boss root of
 * their own Session, exactly like the previous grouping.
 * @param {object[]} tasks authoritative task records
 * @returns {{ root: object, members: object[], sessionId: string }[]}
 */
export function groupTreeTasks(tasks = []) {
  const sessions = new Map()
  for (const task of tasks) {
    let session = sessions.get(task.sessionId)
    if (!session) {
      session = { tasks: [], byId: new Map() }
      sessions.set(task.sessionId, session)
    }
    session.tasks.push(task)
    session.byId.set(task.id, task)
  }
  const roots = tasks.filter(task => task.parentId === null)
  const members = new Map(roots.map(root => [root.id, []]))
  for (const session of sessions.values()) {
    const { tasks: sessionTasks, byId } = session
    const rootById = new Map()
    const resolve = task => {
      const path = []
      const seen = new Set()
      let current = task
      let result = null
      while (current) {
        if (rootById.has(current.id)) { result = rootById.get(current.id); break }
        if (seen.has(current.id)) { result = null; break }
        seen.add(current.id)
        path.push(current)
        if (current.parentId === null) { result = current; break }
        const parent = byId.get(current.parentId)
        if (!parent) break
        current = parent
      }
      for (const node of path) rootById.set(node.id, result)
      return result
    }
    const latestBoss = sessionTasks
      .filter(task => task.parentId === null && task.role === 'boss')
      .sort(newer)[0] ?? null
    const unassigned = []
    for (const task of sessionTasks) {
      const root = resolve(task)
      if (root === null) unassigned.push(task)
      else members.get(root.id).push(task)
    }
    if (latestBoss !== null) {
      const list = members.get(latestBoss.id)
      for (const task of unassigned) list.push(task)
    }
  }
  return roots.map(root => ({ root, members: members.get(root.id) ?? [], sessionId: root.sessionId }))
}
