import { Service } from '@deepseek-ai/cordis'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import { markRemote } from './remote.js'

const record = z.record(z.string(), z.unknown())
const domainSpec = {
  name: 'mega_dsh',
  version: 1,
  layout: 'per-record',
  global: {
    schema: z.object({ revision: z.number().int().nonnegative() }),
    initial: { revision: 0 },
  },
  tables: {
    trees: { valueSchema: record },
    tasks: { valueSchema: record },
    agents: { valueSchema: record },
    events: { valueSchema: record },
    idempotency: { valueSchema: record },
  },
}

/** Host-owned application service. The UI and model tools share this service. */
export class MegaService extends TypertRemoteService {
  static inject = ['storageDomain']

  constructor(ctx, config = {}) {
    super(ctx, 'megaBoard')
    this.config = config
    this.domain = undefined
    this.listeners = new Set()
    markRemote(this, 'snapshot')
    markRemote(this, 'action')
    markRemote(this, 'watch', { name: 'watch', mode: 'stream' })
  }

  async [Service.init]() {
    this.domain = await this.ctx.storageDomain.open(domainSpec)
    this.ctx.effect(() => () => this.domain?.close())
  }

  currentSnapshot() {
    return {
      revision: this.domain?.global.get().revision ?? 0,
      trees: this.domain ? [...this.domain.table('trees').entries()].map(([, value]) => value) : [],
      capabilities: {
        dynamicOrganization: false,
        nativeSubagents: Boolean(this.ctx.get('subagents')),
      },
    }
  }

  snapshot(signal) {
    signal?.throwIfAborted()
    return this.currentSnapshot()
  }

  async action(request, signal) {
    signal?.throwIfAborted()
    if (request.type !== 'ping') throw new Error(`Unsupported Mega action: ${request.type}`)
    const next = { revision: this.domain.global.get().revision + 1 }
    await this.domain.global.set(next)
    const snapshot = this.currentSnapshot()
    this.publish(snapshot)
    return { accepted: true, revision: next.revision }
  }

  async *watch(signal) {
    const queue = new SnapshotQueue(this, signal)
    try {
      yield this.currentSnapshot()
      yield *queue
    } finally {
      queue.close()
    }
  }

  publish(snapshot) {
    for (const listener of this.listeners) listener(snapshot)
  }
}

class SnapshotQueue {
  constructor(service, signal) {
    this.service = service
    this.values = []
    this.waiter = undefined
    this.closed = false
    this.listener = value => {
      if (this.closed) return
      this.values.push(value)
      this.waiter?.()
    }
    service.listeners.add(this.listener)
    this.abort = () => this.close()
    signal?.addEventListener('abort', this.abort, { once: true })
    this.signal = signal
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.service.listeners.delete(this.listener)
    this.signal?.removeEventListener('abort', this.abort)
    this.waiter?.()
  }

  async next() {
    while (!this.closed) {
      if (this.values.length > 0) return { done: false, value: this.values.shift() }
      await new Promise(resolve => { this.waiter = resolve })
      this.waiter = undefined
    }
    return { done: true, value: undefined }
  }

  [Symbol.asyncIterator]() { return this }
}
