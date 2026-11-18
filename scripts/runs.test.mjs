// Pruebas de runs.mjs (`status` y `explain`) sobre repositorios git temporales.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const scriptsDir = path.dirname(fileURLToPath(import.meta.url))
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  // Sin mantenimiento automático: el `git maintenance --detach` de cada commit puede escribir en el repo
  // mientras `rmSync` lo borra (ENOTEMPTY).
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
}

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'echo ok', e2e: 'exit 1', stress: null },
  e2eTriggers: [],
}

// Copia a `.coordinacion/scripts/` todos los .mjs de scripts/ y scripts/lib/ salvo las pruebas.
function copyScripts(dir) {
  for (const sub of ['', 'lib']) {
    const target = path.join(dir, '.coordinacion', 'scripts', sub)
    fs.mkdirSync(target, { recursive: true })
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(target, f))
    }
  }
}

function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-runs-cli-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  fs.mkdirSync(path.join(dir, '.coordinacion'))
  fs.writeFileSync(path.join(dir, '.coordinacion', 'cuadrilla.json'), JSON.stringify(config))
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  copyScripts(dir)
  return { dir, git }
}

const script = (dir, name) => path.join(dir, '.coordinacion/scripts', name)
const sh = (dir, name, args) => spawnSync(process.execPath, [script(dir, name), ...args], { encoding: 'utf8', cwd: dir, env: gitEnv })
const records = dir => fs.readFileSync(path.join(dir, '.git/cuadrilla/runs.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))

test('status prints the green count and the unexplained reds of the current code', t => {
  const { dir } = repo(t)
  sh(dir, 'run.mjs', ['check'])
  sh(dir, 'run.mjs', ['e2e'])
  const red = records(dir).find(r => r.kind === 'e2e')
  const result = sh(dir, 'runs.mjs', ['status'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /verdes sobre este código: 1/)
  assert.match(result.stdout, /rojos sin explicar sobre este código: 1/)
  assert.ok(result.stdout.includes(red.id))
})

test('status warns about corrupted lines on stderr and still exits 0', t => {
  const { dir } = repo(t)
  sh(dir, 'run.mjs', ['check'])
  fs.appendFileSync(path.join(dir, '.git/cuadrilla/runs.jsonl'), '{"v":1,\n')
  const result = sh(dir, 'runs.mjs', ['status'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stderr, /1 línea/)
})

test('status without any run prints zero greens', t => {
  const { dir } = repo(t)
  const result = sh(dir, 'runs.mjs', ['status'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /verdes sobre este código: 0/)
})

test('explain notes a red run and refuses greens, unknown ids, repeated notes and short reasons', t => {
  const { dir } = repo(t)
  sh(dir, 'run.mjs', ['check'])
  sh(dir, 'run.mjs', ['e2e'])
  const all = records(dir)
  const red = all.find(r => r.kind === 'e2e')
  const green = all.find(r => r.kind === 'check')
  const explain = (id, reason) => sh(dir, 'runs.mjs', ['explain', '--run', id, '--reason', reason])
  assert.equal(explain(red.id, 'x').status, 2)
  assert.equal(explain(green.id, 'Docker estaba parado').status, 2)
  assert.equal(explain('no-existe', 'Docker estaba parado').status, 2)
  const done = explain(red.id, 'Docker estaba parado')
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, new RegExp(`explicado: ${red.id}`))
  const note = records(dir).find(r => r.kind === 'note')
  assert.equal(note.run, red.id)
  assert.equal(note.reason, 'Docker estaba parado')
  assert.equal(note.branch, 'main')
  assert.equal(explain(red.id, 'Docker estaba parado otra vez').status, 2)
  assert.match(sh(dir, 'runs.mjs', ['status']).stdout, /rojos sin explicar sobre este código: 0/)
})

test('runs.mjs refuses a missing or unknown subcommand with exit code 2', t => {
  const { dir } = repo(t)
  assert.equal(sh(dir, 'runs.mjs', []).status, 2)
  assert.equal(sh(dir, 'runs.mjs', ['nope']).status, 2)
  assert.equal(sh(dir, 'runs.mjs', ['explain', '--run']).status, 2)
})

test('status survives incomplete and foreign-version records and warns about them', t => {
  const { dir } = repo(t)
  sh(dir, 'run.mjs', ['check'])
  const file = path.join(dir, '.git/cuadrilla/runs.jsonl')
  fs.appendFileSync(file, '{"v":1,"id":"x","at":"2026-11-17T00:00:00Z","kind":"check"}\n{"v":2,"id":"y","at":"2026-11-17T00:00:00Z","kind":"check"}\n')
  const result = sh(dir, 'runs.mjs', ['status'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /verdes sobre este código: 1/)
  assert.match(result.stderr, /2 líneas/)
})
