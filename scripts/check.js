import { readdir, readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

async function filesBelow(directory) {
  const result = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) result.push(...await filesBelow(file))
    else if (entry.name.endsWith('.js')) result.push(file)
  }
  return result
}

for (const file of [...await filesBelow('src'), ...await filesBelow('scripts'), ...await filesBelow('test').catch(() => [])]) {
  const checked = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  if (checked.status !== 0) throw new Error(`${file}: ${checked.stderr}`)
}
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
if (manifest.engines?.dsh !== '>=0.2.2-rc.5') throw new Error('Unexpected DSH minimum version')
console.log('Syntax and manifest checks passed')
