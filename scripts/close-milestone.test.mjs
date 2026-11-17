// Pruebas de close-milestone.mjs sobre repositorios git temporales: el script se copia dentro de
// `.coordinacion/scripts/` como en un proyecto real.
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

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'echo checked', e2e: null, stress: null },
  e2eTriggers: [],
}

function repo(t, commands = {}, extra = {}, branch = 'main') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-close-milestone-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', branch)
  const coord = path.join(dir, '.coordinacion')
  fs.mkdirSync(path.join(coord, 'scripts', 'lib'), { recursive: true })
  // Todos los `.mjs` de `scripts/` y `scripts/lib/` salvo los `*.test.mjs`.
  for (const sub of ['', 'lib']) {
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(coord, 'scripts', sub, f))
    }
  }
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra, commands: { ...config.commands, ...commands } }))
  fs.writeFileSync(path.join(coord, 'estado.md'), '## H1\nprevio\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

const runIn = (dir, ...args) => spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/close-milestone.mjs'), ...args], { encoding: 'utf8', cwd: dir, env: gitEnv })
const evidenceCheck = dir => spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/evidence-check.mjs')], { encoding: 'utf8', cwd: dir, env: gitEnv })

test('rejects a missing or malformed --milestone with exit code 2', t => {
  const { dir } = repo(t)
  for (const args of [[], ['--milestone'], ['--milestone', 'h2'], ['--milestone', 'H2; rm'], ['--milestone', 'H2', 'x']]) {
    assert.equal(runIn(dir, ...args).status, 2, JSON.stringify(args))
  }
})

test('refuses a secondary worktree and a dirty tree with exit code 2', t => {
  const { dir, git } = repo(t)
  const wt = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'x', wt)
  const second = spawnSync(process.execPath, [path.join(wt, '.coordinacion/scripts/close-milestone.mjs'), '--milestone', 'H1'], { encoding: 'utf8', cwd: wt, env: gitEnv })
  assert.equal(second.status, 2, second.stderr)
  assert.match(second.stderr, /árbol principal/)
  fs.rmSync(wt, { recursive: true, force: true })
  git('worktree', 'prune')
  git('branch', '-D', 'x')
  fs.writeFileSync(path.join(dir, 'loose.txt'), 'x')
  const dirty = runIn(dir, '--milestone', 'H1')
  assert.equal(dirty.status, 2, dirty.stderr)
  assert.match(dirty.stderr, /limpio/)
})

test('stops at clean-check when an orphan branch remains, writing nothing', t => {
  const { dir, git } = repo(t)
  git('branch', 'old')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stderr)
  assert.equal(git('log', '--format=%s').trim(), 'chore: first')
})

test('respects baseBranch and keepBranches: closes on develop with a kept owner branch and worktree', t => {
  const { dir, git } = repo(t, {}, { baseBranch: 'develop', keepBranches: ['feat/*', 'release'] }, 'develop')
  git('branch', 'release')
  git('worktree', 'add', '-q', '-b', 'feat/owner', path.join(os.tmpdir(), path.basename(dir) + '-owner-wt'))
  t.after(() => fs.rmSync(path.join(os.tmpdir(), path.basename(dir) + '-owner-wt'), { recursive: true, force: true }))
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record h1 close evidence')
})

test('with e2e and stress null it records pending H0 and the status line says so', t => {
  const { dir, git } = repo(t)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/H1-${sha}.json`), 'utf8'))
  assert.equal(evidence.kind, 'milestone')
  assert.equal(evidence.check.exitCode, 0)
  assert.deepEqual(evidence.e2e, { pending: 'H0' })
  assert.deepEqual(evidence.stress, { pending: 'H0' })
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), new RegExp(`^H1 CERRADO \\(pendiente de H0: e2e, stress\\) \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${sha}$`, 'm'))
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record h1 close evidence')
  assert.equal(git('status', '--porcelain').trim(), '')
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stderr)
})

test('refuses with exit code 2 a milestone that already has a CERRADO line, writing nothing', t => {
  const { dir, git } = repo(t)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  const head = git('rev-parse', 'HEAD')
  const again = runIn(dir, '--milestone', 'H1')
  assert.equal(again.status, 2, again.stderr)
  assert.match(again.stderr, /H1 ya está cerrado/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  const other = runIn(dir, '--milestone', 'H1B')
  assert.equal(other.status, 0, other.stderr)
})

test('lists only the pending command when the other one is configured', t => {
  const { dir, git } = repo(t, { e2e: 'echo "  3 passed (1s)"' })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/H1-${sha}.json`), 'utf8'))
  assert.equal(evidence.e2e.passed, 3)
  assert.deepEqual(evidence.stress, { pending: 'H0' })
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /^H1 CERRADO \(pendiente de H0: stress\) /m)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('with every command configured the line has no annotation and stress keeps exitCode and seconds', t => {
  const { dir } = repo(t, { e2e: 'echo ok', stress: 'echo ok' })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /^H1 CERRADO \d{4}/m)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('a failing command stops the close and writes nothing', t => {
  for (const key of ['check', 'e2e', 'stress']) {
    const { dir, git } = repo(t, { check: 'true', e2e: 'true', stress: 'true', [key]: 'exit 3' })
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 1, `${key}: ${result.stderr}`)
    assert.equal(git('log', '--format=%s').trim(), 'chore: first')
    assert.equal(fs.existsSync(path.join(dir, '.coordinacion/evidencias')), false)
  }
})

test('a check command that dirties the tree exits 1 and writes nothing', t => {
  const { dir, git } = repo(t, { check: 'touch stray.txt' })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /sucio/)
  assert.equal(git('log', '--format=%s').trim(), 'chore: first')
  assert.equal(fs.existsSync(path.join(dir, '.coordinacion/evidencias')), false)
})
