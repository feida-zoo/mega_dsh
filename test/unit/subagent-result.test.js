import test from 'node:test'
import assert from 'node:assert/strict'
import { SubagentExecutor } from '../../src/host/subagent-executor.js'

function task() {
  return {
    id: 'task-result', sessionId: 'root', role: 'worker', container: false,
    objective: 'Validate result semantics', input: null, completionCriteria: [],
    dependsOn: [], metadata: { parentAgentId: 'root' },
  }
}

function fixture(structured) {
  const parent = { id: 'root', session: { header: { origin: undefined } } }
  const activation = {
    childId: 'mega-result',
    result: Promise.resolve({ stopReason: 'completed', output: [], structured }),
    dispose: async () => {},
  }
  const ctx = {
    agents: { get: id => id === 'root' ? parent : undefined },
    subagents: { startActivation: async () => activation },
  }
  const host = {
    config: { maxDepth: 2 },
    resolveParentAgent: async () => ctx.agents.get('root'),
    scheduler: { getTask: async () => null },
    bindExecution() {}, unbindExecution() {}, logError() {},
  }
  return new SubagentExecutor(ctx, host)
}

const valid = {
  summary: 'Concrete result', evidence: ['observed'], artifacts: [], unresolved: [], error: '',
}

test('explicit structured error rejects success at the native result boundary', async () => {
  const executor = fixture({ ...valid, error: 'tool_failed: fixture failure' })
  await assert.rejects(
    executor.execute({ task: task(), executionId: 'execution-error', attempt: 1, signal: new AbortController().signal }),
    error => error.code === 'execution_incomplete' && error.details.error === 'tool_failed: fixture failure',
  )
})

test('non-empty unresolved work rejects success instead of being silently discarded', async () => {
  const executor = fixture({ ...valid, unresolved: ['Need a real test result'] })
  await assert.rejects(
    executor.execute({ task: task(), executionId: 'execution-unresolved', attempt: 1, signal: new AbortController().signal }),
    error => error.code === 'execution_incomplete',
  )
})

test('a complete structured result still preserves evidence and artifacts', async () => {
  const executor = fixture({
    ...valid, findings: ['Project issue discovered'], artifacts: [{ name: 'report', uri: 'https://example.test/report', description: 'Evidence' }],
  })
  const result = await executor.execute({
    task: task(), executionId: 'execution-valid', attempt: 1, signal: new AbortController().signal,
  })
  assert.equal(result.summary, 'Concrete result')
  assert.equal(result.artifacts.length, 1)
  assert.equal(result.data.evidence[0], 'observed')
  assert.deepEqual(result.data.findings, ['Project issue discovered'])
})

test('failed structured results preserve observed native token usage', async () => {
  let resolveResult
  const result = new Promise(resolve => { resolveResult = resolve })
  const parent = { id: 'root', session: { header: { origin: undefined } } }
  let nativeSessionId
  const ctx = {
    agents: { get: () => parent },
    subagents: { startActivation: async spec => {
      nativeSessionId = spec.childId
      return { childId: spec.childId, result, dispose: async () => {} }
    } },
  }
  const host = {
    config: { maxDepth: 2 }, resolveParentAgent: async () => parent,
    scheduler: { getTask: async () => null }, bindExecution() {}, unbindExecution() {}, logError() {},
  }
  const executor = new SubagentExecutor(ctx, host)
  const executing = executor.execute({ task: task(), executionId: 'usage-failure', attempt: 1, signal: new AbortController().signal })
  await new Promise(resolve => setImmediate(resolve))
  executor.observeSessionEvent({ id: nativeSessionId }, {
    type: 'assistant/message', data: { usage: { totalTokens: 123 } },
  })
  resolveResult({
    stopReason: 'completed', output: [],
    structured: { ...valid, unresolved: ['Still unfinished'] },
  })
  await assert.rejects(executing, error => error.code === 'execution_incomplete' && error.usage?.amount === 123)
})
