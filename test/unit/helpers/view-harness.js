/**
 * A minimal element-tree harness for view unit tests. It records what a view
 * would render as plain objects; it is not a DOM and proves no visual result.
 */
export function reactStub({ snapshot = null, mainTab = 'settings', boardError = null } = {}) {
  let nextId = 0
  return {
    Fragment: 'fragment',
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity) }
    },
    useState(initial) {
      if (snapshot && initial && typeof initial === 'object' && 'loading' in initial && 'snapshot' in initial) {
        return [{ loading: false, connected: boardError === null, snapshot, error: boardError }, () => {}]
      }
      if (initial === 'board' || initial === 'settings') return [mainTab, () => {}]
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useId() {
      nextId += 1
      return `test-id-${nextId}`
    },
    useRef(initial) {
      return { current: initial }
    },
    useCallback(callback) {
      return callback
    },
    useMemo(factory) {
      return factory()
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      return getSnapshot()
    },
  }
}

/**
 * What an object ref would point at: a stand-in that records what a view asks
 * the browser to do with that element. It is not a DOM and proves no visual
 * result.
 */
function refNode() {
  const calls = []
  return {
    calls,
    focus() { calls.push(['focus']) },
    scrollTo(options) { calls.push(['scrollTo', options]) },
    scrollIntoView(options) { calls.push(['scrollIntoView', options]) },
  }
}

export function materialize(node) {
  if (node === null || node === undefined || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(materialize)
  if (typeof node.type === 'function') {
    return materialize(node.type({ ...node.props, children: node.children }))
  }
  const view = { ...node, children: node.children.map(materialize) }
  const ref = node.props.ref
  if (ref && typeof ref === 'object') ref.current = refNode()
  return view
}

export function collect(node, type, matches = []) {
  if (!node || typeof node !== 'object') return matches
  if (Array.isArray(node)) {
    for (const child of node) collect(child, type, matches)
    return matches
  }
  if (node.type === type) matches.push(node)
  for (const child of node.children ?? []) collect(child, type, matches)
  return matches
}

export function collectWhere(node, predicate, matches = []) {
  if (!node || typeof node !== 'object') return matches
  if (Array.isArray(node)) {
    for (const child of node) collectWhere(child, predicate, matches)
    return matches
  }
  if (predicate(node)) matches.push(node)
  for (const child of node.children ?? []) collectWhere(child, predicate, matches)
  return matches
}

export function text(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join(' ')
  return text(node.children)
}
