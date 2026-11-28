import { Remote } from '@deepseek-ai/dsh-typert-protocol'

/**
 * Apply DSH's public standard Remote decorator from plain JavaScript.
 * The callback shape and addInitializer semantics are defined by
 * dsh-typert-protocol/lib/index.js:363-469 in DSH 0.2.2-rc.1.
 */
export function markRemote(service, method, options = { name: method }) {
  Remote(options)(service[method], {
    kind: 'method',
    name: method,
    static: false,
    private: false,
    addInitializer(initializer) {
      initializer.call(service)
    },
  })
}
