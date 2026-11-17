// Pruebas de run.mjs sobre repositorios git temporales: los scripts se copian a `.coordinacion/scripts/` como en un
// proyecto real y la memoria vive en el `.git` del repositorio temporal, nunca en la real.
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
}
delete gitEnv.E2E_ARGS

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'echo ok', e2e: null, stress: null },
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

function repo(t, commands = {}, extra = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-run-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  const coord = path.join(dir, '.coordinacion')
  fs.mkdirSync(coord)
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra, commands: { ...config.commands, ...commands } }))
  fs.writeFileSync(path.join(coord, 'estado.md'), '## H1\nprevio\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n')
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  copyScripts(dir)
  return { dir, git }
}

const runIn = (dir, args, env = {}, cwd = dir) =>
  spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/run.mjs'), ...args], { encoding: 'utf8', cwd, env: { ...gitEnv, ...env } })
const memory = dir => path.join(dir, '.git', 'cuadrilla')
const records = dir => {
  const file = path.join(memory(dir), 'runs.jsonl')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
}

test('records a green check with sha, code, branch and no failures', t => {
  const { dir, git } = repo(t)
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  const [record, ...rest] = records(dir)
  assert.equal(rest.length, 0)
  assert.equal(record.kind, 'check')
  assert.equal(record.ok, true)
  assert.equal(record.flaky, false)
  assert.equal(record.branch, 'main')
  assert.equal(record.dirty, false)
  assert.deepEqual(record.failures, [])
  assert.equal(record.command, 'echo ok')
  assert.equal(record.sha, git('rev-parse', 'HEAD').trim())
  assert.match(result.stdout, /run: check en verde/)
})

test('records a red e2e with its failures, keeps its log and exits with the command\'s code', t => {
  const { dir } = repo(t, { e2e: "printf '  ✘   1 [desktop] › e2e/x.spec.ts:3:1 › t\\n'; exit 3" })
  const result = runIn(dir, ['e2e'])
  assert.equal(result.status, 3, result.stderr)
  const [record] = records(dir)
  assert.equal(record.kind, 'e2e')
  assert.equal(record.ok, false)
  assert.deepEqual(record.failures, ['playwright::desktop:e2e/x.spec.ts'])
  const log = path.join(memory(dir), 'logs', `${record.id}.log`)
  assert.ok(fs.existsSync(log))
  assert.match(fs.readFileSync(log, 'utf8'), /e2e\/x\.spec\.ts/)
  assert.ok(result.stdout.includes(log))
  assert.match(result.stdout, /en ROJO/)
})

test('records a green run with failed attempts as a flaky red', t => {
  const { dir } = repo(t, {
    e2e: "printf '  ✘   1 [m] › e2e/x.spec.ts:3:1 › t\\n  ✓   2 [m] › e2e/x.spec.ts:3:1 › t (retry #1)\\n  1 flaky\\n'; exit 0",
  })
  const result = runIn(dir, ['e2e'])
  assert.equal(result.status, 1, result.stderr)
  const [record] = records(dir)
  assert.equal(record.ok, false)
  assert.equal(record.flaky, true)
  assert.deepEqual(record.failures, ['playwright::m:e2e/x.spec.ts'])
  assert.match(result.stdout, /intermitente/)
})

test('does not take an expected failure (test.fail) for a flaky run', t => {
  const { dir } = repo(t, { e2e: "printf '  ✘  1 [m] › e2e/x.spec.ts:2:1 › t (3ms)\\n  1 passed\\n'; exit 0" })
  const result = runIn(dir, ['e2e'])
  assert.equal(result.status, 0, result.stderr)
  const [record] = records(dir)
  assert.equal(record.ok, true)
  assert.equal(record.flaky, false)
  assert.deepEqual(record.failures, [])
})

test('does not record a run that was interrupted, killed or not run', t => {
  const killed = repo(t, { check: 'kill -TERM $$' })
  const first = runIn(killed.dir, ['check'])
  assert.equal(first.status, 143, first.stderr)
  assert.deepEqual(records(killed.dir), [])
  const notRun = repo(t, { check: 'exit 75' }, { closing: { notRunExitCodes: [75] } })
  const second = runIn(notRun.dir, ['check'])
  assert.equal(second.status, 75, second.stderr)
  assert.deepEqual(records(notRun.dir), [])
  assert.match(second.stdout, /interrumpida o sin ejecutar \(código 75\)/)
})

test('refuses forbidden variables and records nothing', t => {
  const { dir } = repo(t, {}, { closing: { forbiddenEnv: ['E2E_ARGS'] } })
  const fromEnv = runIn(dir, ['check'], { E2E_ARGS: 'x' })
  assert.equal(fromEnv.status, 2, fromEnv.stderr)
  assert.match(fromEnv.stderr, /E2E_ARGS/)
  fs.writeFileSync(path.join(dir, '.env'), 'E2E_ARGS=x\n')
  assert.equal(runIn(dir, ['check']).status, 2)
  assert.deepEqual(records(dir), [])
  fs.writeFileSync(path.join(dir, '.env'), 'E2E_ARGS=\n')
  assert.equal(runIn(dir, ['check'], { E2E_ARGS: '' }).status, 0)
})

test('records the seed when seedPattern matches', t => {
  const { dir } = repo(t, { check: "printf 'otra línea\\nsemilla: 42\\nronda 1/1\\n'" }, { closing: { seedPattern: '^semilla: (\\d+)$' } })
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(records(dir)[0].seed, '42')
})

test('runs its command without the make variables', t => {
  const { dir } = repo(t, { check: 'test -z "$MAKEFLAGS$MAKELEVEL"' })
  assert.equal(runIn(dir, ['check'], { MAKEFLAGS: 'X=1', MAKELEVEL: '1' }).status, 0)
})

test('refuses an unknown kind and a null command with exit code 2', t => {
  const { dir } = repo(t)
  assert.equal(runIn(dir, ['build']).status, 2)
  assert.equal(runIn(dir, []).status, 2)
  const stress = runIn(dir, ['stress'])
  assert.equal(stress.status, 2)
  assert.match(stress.stderr, /pendiente de H0/)
  assert.deepEqual(records(dir), [])
})

test('records runs of a secondary worktree in the shared memory', t => {
  const { dir, git } = repo(t)
  const other = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'feat/x', other, 'main')
  const result = runIn(dir, ['check'], {}, other)
  assert.equal(result.status, 0, result.stderr)
  const [record] = records(dir)
  assert.equal(record.branch, 'feat/x')
  assert.ok(!fs.existsSync(path.join(other, '.git', 'cuadrilla')))
})
