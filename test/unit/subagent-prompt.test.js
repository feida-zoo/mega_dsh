import test from 'node:test'
import assert from 'node:assert/strict'
import { SubagentExecutor } from '../../src/host/subagent-executor.js'

function executor() {
  return new SubagentExecutor({ agents: { get: () => undefined }, subagents: {} }, { config: { maxDepth: 2 } })
}

function task(overrides = {}) {
  return {
    id: 'task-prompt', sessionId: 'root', role: 'worker', container: false,
    objective: 'Audit the module', input: null, completionCriteria: ['Concrete evidence'], dependsOn: [],
    executions: [], ...overrides,
  }
}

const rejected = {
  executionId: 'execution-1', attempt: 1, outcome: 'failed',
  error: {
    code: 'execution_incomplete', message: 'Subagent explicitly reported an error or unresolved work',
    details: { unresolved: ['Did not run the gate: the task is read-only'], output: 'I finished the audit but could not run anything.' },
  },
}

test('a first attempt is told where verification limits belong instead of unresolved', () => {
  const prompt = executor().taskPrompt(task(), 'execution-1', 1)
  assert.match(prompt, /unresolved means only work you were asked to do and did not finish/)
  assert.match(prompt, /are caveats/)
  assert.match(prompt, /Keep report payloads compact/)
  assert.doesNotMatch(prompt, /was rejected/)
})

test('a retry is told why the previous attempt was rejected', () => {
  const prompt = executor().taskPrompt(task({ executions: [rejected, { executionId: 'execution-2', attempt: 2, outcome: 'running' }] }), 'execution-2', 2)
  assert.match(prompt, /Your previous attempt \(attempt 1\) was rejected: execution_incomplete/)
  assert.match(prompt, /- Did not run the gate: the task is read-only/)
  assert.match(prompt, /Its last message was: I finished the audit but could not run anything\./)
  assert.match(prompt, /Do not repeat that ending/)
})

test('a retry after a native stop carries the diagnostic without inventing unresolved work', () => {
  const prompt = executor().taskPrompt(task({
    executions: [{
      executionId: 'execution-1', attempt: 1, outcome: 'failed',
      error: { code: 'subagent_error', message: 'Subagent stopped: error', details: { stopReason: 'error', output: 'The Worker cannot be recovered.' } },
    }],
  }), 'execution-2', 2)
  assert.match(prompt, /was rejected: subagent_error/)
  assert.doesNotMatch(prompt, /reported unresolved work/)
  assert.match(prompt, /The Worker cannot be recovered\./)
})

test('an Admin is told that the final result is accepted only after every Worker succeeded', () => {
  const prompt = executor().taskPrompt(task({ role: 'admin' }), 'execution-1', 1)
  assert.match(prompt, /Mega accepts structured_output only after every Worker has succeeded/)
  assert.match(prompt, /mega_retry \(while attempts remain\) or a replacement mega_delegate/)
})
