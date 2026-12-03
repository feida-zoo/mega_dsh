import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import * as Jsonl from '@deepseek-ai/dsh-session-persistence-jsonl'

const scenarioArg = process.argv[2] ?? 'all'
const evidenceRoot = path.resolve('artifacts/real-e2e')
await mkdir(evidenceRoot, { recursive: true })
const base = await mkdtemp(path.join(evidenceRoot, 'run-'))
const isolation = path.resolve('scripts/e2e/isolation.patch.yml')
const megaPatch = path.resolve('scripts/e2e/mega.patch.yml')
const modelPatch = path.resolve('scripts/e2e/model.local.patch.yml')
const scenarios = [
  { name: 'simple', prompt: '回复ok', timeoutMs: 120000 },
  {
    name: 'review',
    prompt: '审查当前 mega_dsh 项目：核对调度实现、安装文档和测试证据，运行相关测试，并交付包含文件位置、执行命令和实际结果的报告。根据任务实际需要决定是否拆分和并行。',
    timeoutMs: 1200000,
  },
].filter(scenario => scenarioArg === 'all' || scenario.name === scenarioArg)
if (scenarios.length === 0) throw new Error(`Unknown scenario ${scenarioArg}`)

function run(command, args, env, logPath, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const output = createWriteStream(logPath)
    const child = spawn(command, args, { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    child.stdout.on('data', chunk => { stdout += chunk; output.write(chunk) })
    child.stderr.on('data', chunk => output.write(chunk))
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs)
    child.once('error', error => { clearTimeout(timer); output.end(); reject(error) })
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      output.end()
      resolve({ code, signal, stdout, timedOut: signal === 'SIGTERM' })
    })
  })
}

async function inspect(rootPath, sessionId) {
  const ctx = new Context()
  await Jsonl.apply(ctx, { root: path.join(rootPath, 'sessions'), compression: 'none' })
  try {
    const handle = await ctx.sessionPersistence.open(sessionId, 'read')
    const events = await handle.read(0, 100000)
    await handle.close()
    const taskDir = path.join(rootPath, 'storage', 'mega_dsh', 'tasks')
    const tasks = []
    for (const file of await readdir(taskDir).catch(() => [])) {
      if (file.endsWith('.json')) tasks.push(JSON.parse(await readFile(path.join(taskDir, file), 'utf8')).record)
    }
    const root = tasks.find(task => task.parentId === null)
    const assistantText = events.events.filter(event => event.type === 'assistant/message')
      .flatMap(event => event.data.message.content ?? []).filter(block => block.type === 'text').map(block => block.text).filter(Boolean)
    const request = [...events.events].reverse().find(event => event.type === 'request/header')
    return {
      provider: request?.data.header.config.provider,
      model: request?.data.header.config.model,
      rootStatus: root?.status ?? null,
      rootSummary: root?.result?.summary ?? null,
      tasks: tasks.map(task => ({ id: task.id, role: task.role, status: task.status, attempts: task.attempt, error: task.error?.code ?? null })),
      correctiveNotices: events.events.filter(event => event.type === 'user/message' && event.data.source.kind === 'mega').length,
      assistantText,
      errors: events.events.filter(event => event.type === 'tool/result' && event.data.message?.isError)
        .flatMap(event => event.data.message.content ?? []).filter(block => block.type === 'text').map(block => block.text).slice(-5),
    }
  } finally {
    await ctx.fiber.dispose()
  }
}

const results = []
for (const scenario of scenarios) {
  const rootPath = await mkdtemp(path.join(base, `${scenario.name}-`))
  await mkdir(rootPath, { recursive: true })
  const env = { ...process.env, MEGA_E2E_ROOT: rootPath }
  const prepared = await run(process.execPath, ['scripts/e2e/prepare-session.js', rootPath], env, path.join(base, `${scenario.name}-prepare.log`))
  if (prepared.code !== 0) throw new Error(`Could not prepare ${scenario.name}; see ${base}`)
  const { sessionId } = JSON.parse(prepared.stdout.trim())
  const execution = await run('dsh', [
    '--profile', 'headless', '--patch', isolation, '--patch', modelPatch, '--patch', megaPatch,
    '--json', '--session-id', sessionId,
    '--permission-mode', 'workspace-write', '--approval-policy', 'never', scenario.prompt,
  ], env, path.join(base, `${scenario.name}-events.jsonl`), scenario.timeoutMs)
  const evidence = await inspect(rootPath, sessionId)
  const passed = execution.code === 0 && (evidence.rootStatus === null || evidence.rootStatus === 'succeeded')
    && (scenario.name !== 'simple' || evidence.correctiveNotices === 0 && evidence.assistantText.length === 1 && evidence.assistantText[0] === 'ok')
    && evidence.tasks.every(task => task.status !== 'failed' && task.status !== 'running')
  results.push({
    scenario: scenario.name, sessionId, rootPath,
    execution: { code: execution.code, signal: execution.signal, timedOut: execution.timedOut },
    passed, ...evidence,
    // A review run may legitimately answer without splitting. Report whether a
    // real multi-Agent tree actually formed instead of implying it did.
    dynamicOrganization: evidence.tasks.length > 1,
  })
  await writeFile(path.join(base, `${scenario.name}-summary.json`), JSON.stringify(results.at(-1), null, 2))
}
await writeFile(path.join(base, 'summary.json'), JSON.stringify({ base, results }, null, 2))
console.log(JSON.stringify({ base, results }, null, 2))
if (results.some(result => !result.passed)) process.exitCode = 1
