// Tests of opencode.mjs: the permissions file of an opencode worker (D17).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { OPENCODE_ASK_BASH, OPENCODE_DENIED_BASH, PLAYWRIGHT_MCP, WORKER_CONFIG_FILE, skillDirs, workerConfig, writeWorkerConfig } from './opencode.mjs'

function tmp(t, prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

// A home folder with `.agents/skills/cuadrilla` linked to a copy elsewhere and `stack-x` as a plain folder.
function homeWithSkills(t) {
  const root = tmp(t, 'cuadrilla-opencode-')
  const home = path.join(root, 'home')
  const target = path.join(root, 'x', 'cuadrilla')
  fs.mkdirSync(target, { recursive: true })
  const skills = path.join(home, '.agents', 'skills')
  fs.mkdirSync(path.join(skills, 'stack-x'), { recursive: true })
  fs.symlinkSync(target, path.join(skills, 'cuadrilla'))
  fs.symlinkSync(path.join(root, 'gone'), path.join(skills, 'dangling'))
  return { root, home, target, skills }
}

test('constants of the worker file', () => {
  assert.equal(WORKER_CONFIG_FILE, '.coordinacion/encargos/opencode-worker.json')
  assert.deepEqual(PLAYWRIGHT_MCP, { type: 'local', command: ['npx', '-y', '@playwright/mcp'], enabled: true })
  assert.deepEqual(OPENCODE_DENIED_BASH, ['git push', 'git push *', 'git -* push*', 'git * --no-verify*', 'rm -rf *', 'rm -fr *', 'sudo *', 'docker system prune*', 'docker volume prune*'])
  assert.deepEqual(OPENCODE_ASK_BASH, ['rm -r*', 'rm -R*', 'rm --recursive*', 'rm -f*r*', 'sh -c*', 'bash -c*', 'env *'])
})

test('skillDirs lists the existing skill folders and the real path of each link, sorted and without repeats', t => {
  const { home, target, skills } = homeWithSkills(t)
  assert.deepEqual(skillDirs(home), [path.join(skills, 'cuadrilla'), path.join(skills, 'stack-x'), target].sort())
  assert.deepEqual(skillDirs(path.join(home, 'nobody')), [])
})

test('workerConfig is exactly the D17 file, key by key and in order, with mcp only when the project has playwright', t => {
  const { home } = homeWithSkills(t)
  const B = '/m/.coordinacion/encargos'
  const S = skillDirs(home)
  assert.equal(S.length, 3)
  const expected = {
    $schema: 'https://opencode.ai/config.json',
    permission: {
      edit: { '*': 'allow', [`${B}/*`]: 'deny', ...Object.fromEntries(S.map(s => [`${s}/*`, 'deny'])) },
      // Asks before denials: the last matching rule wins, so a denial is never undone by a wider ask.
      bash: {
        '*': 'allow', 'rm -r*': 'ask', 'rm -R*': 'ask', 'rm --recursive*': 'ask', 'rm -f*r*': 'ask', 'sh -c*': 'ask',
        'bash -c*': 'ask', 'env *': 'ask', 'git push': 'deny', 'git push *': 'deny', 'git -* push*': 'deny', 'git * --no-verify*': 'deny',
        'rm -rf *': 'deny', 'rm -fr *': 'deny', 'sudo *': 'deny', 'docker system prune*': 'deny', 'docker volume prune*': 'deny',
      },
      external_directory: { '*': 'deny', [`${B}/*`]: 'allow', ...Object.fromEntries(S.map(s => [`${s}/*`, 'allow'])), [`${B.replace('.coordinacion/encargos', '.cuadrilla/reports')}/*`]: 'allow' },
      webfetch: 'ask',
      websearch: 'ask',
    },
  }
  const plain = workerConfig({ main: '/m', home, projectConfig: null })
  assert.equal(JSON.stringify(plain), JSON.stringify(expected))
  assert.equal('read' in plain.permission, false, 'no read key: the .env asks stay')
  const mcp = { type: 'local', command: ['npx', '-y', '@playwright/mcp', '--headless'], enabled: true }
  const withUi = workerConfig({ main: '/m', home, projectConfig: { $schema: 'x', mcp: { playwright: mcp, other: { type: 'remote' } } } })
  assert.equal(JSON.stringify(withUi), JSON.stringify({ ...expected, mcp: { playwright: mcp } }))
  assert.equal(JSON.stringify(workerConfig({ main: '/m', home, projectConfig: { mcp: { other: {} } } })), JSON.stringify(expected))
})

test('writeWorkerConfig writes into the main tree, takes playwright from opencode.json and rewrites only on change', t => {
  const { root, home } = homeWithSkills(t)
  const main = path.join(root, 'repo')
  fs.mkdirSync(main)
  const file = writeWorkerConfig(main, { home })
  assert.equal(file, path.join(main, WORKER_CONFIG_FILE))
  const first = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(first.mcp, undefined)
  assert.equal(first.permission.external_directory[`${main}/.coordinacion/encargos/*`], 'allow')
  const { mtimeMs } = fs.statSync(file)
  const before = fs.readFileSync(file, 'utf8')
  writeWorkerConfig(main, { home })
  assert.equal(fs.statSync(file).mtimeMs, mtimeMs)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  fs.writeFileSync(path.join(main, 'opencode.json'), JSON.stringify({ $schema: 'https://opencode.ai/config.json', mcp: { playwright: PLAYWRIGHT_MCP } }))
  writeWorkerConfig(main, { home })
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mcp, { playwright: PLAYWRIGHT_MCP })
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['opencode-worker.json'], 'no temporary file left')
  fs.writeFileSync(path.join(main, 'opencode.json'), '{not json')
  assert.throws(() => writeWorkerConfig(main, { home }), /opencode\.json/)
})

// --- The project's opencode.json (task 5 of 1.0b): `install.mjs --opencode [--ui]`. ---
import { OPENCODE_SCHEMA, projectPatch } from './opencode.mjs'

test('projectPatch creates $schema and, with ui, the Playwright MCP server', () => {
  assert.equal(OPENCODE_SCHEMA, 'https://opencode.ai/config.json')
  assert.deepEqual(projectPatch(null, { ui: true }), { config: { $schema: OPENCODE_SCHEMA, mcp: { playwright: PLAYWRIGHT_MCP } }, added: ['$schema', 'mcp.playwright'] })
  assert.deepEqual(projectPatch(null, { ui: false }), { config: { $schema: OPENCODE_SCHEMA }, added: ['$schema'] })
})

test('projectPatch only adds what is missing and never touches permission or any other key', () => {
  const own = { permission: { bash: { '*': 'ask' } }, mcp: { other: { type: 'remote', url: 'x' } }, model: 'a/b' }
  const r = projectPatch(own, { ui: true })
  assert.deepEqual(r.config, { $schema: OPENCODE_SCHEMA, ...own, mcp: { other: own.mcp.other, playwright: PLAYWRIGHT_MCP } })
  assert.deepEqual(r.added, ['$schema', 'mcp.playwright'])
  assert.deepEqual(own.mcp, { other: { type: 'remote', url: 'x' } }, 'the input is not mutated')
  const mine = { $schema: 'other', mcp: { playwright: { type: 'local', command: ['pw'] } } }
  assert.deepEqual(projectPatch(mine, { ui: true }), { config: mine, added: [] }, 'an own $schema or playwright entry stays')
  const done = projectPatch(r.config, { ui: true })
  assert.deepEqual(done, { config: r.config, added: [] }, 'a second pass adds nothing')
})
