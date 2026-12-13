// Pruebas de reopen-milestone.mjs sobre repositorios git temporales: los scripts se copian dentro de
// `.coordinacion/scripts/` como en un proyecto real.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { appendRun, codeHash } from './lib/runs.mjs'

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
  commands: { check: 'true', e2e: null, stress: null, quietCheck: 'true' },
  e2eTriggers: [],
}

// Copia a `.coordinacion/scripts/` todos los `.mjs` de `scripts/` y `scripts/lib/` salvo los `*.test.mjs`.
function copyScripts(coord) {
  for (const sub of ['', 'lib']) {
    fs.mkdirSync(path.join(coord, 'scripts', sub), { recursive: true })
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(coord, 'scripts', sub, f))
    }
  }
}

function repo(t, extra = {}, branch = 'main') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-reopen-milestone-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', branch)
  const coord = path.join(dir, '.coordinacion')
  copyScripts(coord)
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra }))
  fs.writeFileSync(path.join(coord, 'pendientes.md'), '# Pendientes\n')
  fs.writeFileSync(path.join(coord, 'estado.md'), '## H1\nprevio\n| H1 | x | **Hecho** | — |\n| H1B | x | **Hecho** | — |\n| H2 | x | **Hecho** | — |\n| H3 | x | **Hecho** | — |\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

const script = name => `.coordinacion/scripts/${name}.mjs`
const run = (dir, name, ...args) => spawnSync(process.execPath, [path.join(dir, script(name)), ...args], { encoding: 'utf8', cwd: dir, env: gitEnv })
const openIn = (dir, ...args) => run(dir, 'open-milestone', ...args)
const reopenIn = (dir, ...args) => run(dir, 'reopen-milestone', ...args)
const evidenceCheck = dir => run(dir, 'evidence-check')
const estado = dir => fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8')
const commitFile = (dir, git, file, text, message) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
  git('add', '-A')
  git('commit', '-q', '-m', message)
}

// Abre y cierra H1 (como un proyecto 0.3.0) y devuelve el sha del cierre.
function openAndClose(dir, git) {
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  const closed = run(dir, 'close-milestone', '--milestone', 'H1')
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  return git('rev-parse', 'HEAD~1').trim()
}

const redRun = (dir, git, closeSha, failures = ['node:t.test.mjs']) =>
  appendRun(path.join(dir, '.git/cuadrilla/runs.jsonl'), {
    kind: 'check',
    command: 'true',
    sha: closeSha,
    code: codeHash(closeSha, dir),
    branch: 'main',
    dirty: false,
    ok: false,
    flaky: false,
    exitCode: 1,
    seconds: 1,
    failures,
    unidentified: [],
  })

test('refuses a milestone that is not closed with exit code 2', t => {
  const { dir } = repo(t)
  for (const args of [[], ['--milestone', 'h2'], ['--milestone', 'H1', 'x']]) assert.equal(reopenIn(dir, ...args).status, 2, JSON.stringify(args))
  const never = reopenIn(dir, '--milestone', 'H1')
  assert.equal(never.status, 2, never.stderr)
  assert.match(never.stderr, /no está cerrado/)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  const open = reopenIn(dir, '--milestone', 'H1')
  assert.equal(open.status, 2, open.stderr)
  assert.match(open.stderr, /no está cerrado/)
})

test('refuses a secondary worktree, a dirty tree and a branch other than baseBranch with exit code 2', t => {
  const { dir, git } = repo(t)
  openAndClose(dir, git)
  commitFile(dir, git, 'src/a.js', 'x', 'feat: code after the close')
  const wt = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'x', wt)
  const second = spawnSync(process.execPath, [path.join(wt, script('reopen-milestone')), '--milestone', 'H1'], { encoding: 'utf8', cwd: wt, env: gitEnv })
  assert.equal(second.status, 2, second.stderr)
  assert.match(second.stderr, /árbol principal/)
  fs.rmSync(wt, { recursive: true, force: true })
  git('worktree', 'prune')
  git('branch', '-D', 'x')
  git('switch', '-q', '-c', 'feat/other')
  assert.equal(reopenIn(dir, '--milestone', 'H1').status, 2)
  git('switch', '-q', 'main')
  fs.writeFileSync(path.join(dir, 'loose.txt'), 'x')
  assert.equal(reopenIn(dir, '--milestone', 'H1').status, 2)
})

test('reopens a close with code after it', t => {
  const { dir, git } = repo(t)
  const closeSha = openAndClose(dir, git)
  commitFile(dir, git, 'src/a.js', 'x', 'feat: code after the close')
  const head = git('rev-parse', 'HEAD').trim()
  const result = reopenIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(estado(dir), new RegExp(`^H1 REABIERTO \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${head.slice(0, 7)}$`, 'm'))
  const file = `.coordinacion/evidencias/H1-REABIERTO-${head.slice(0, 7)}.json`
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
  assert.equal(evidence.kind, 'reopen')
  assert.equal(evidence.milestone, 'H1')
  assert.equal(evidence.sha, head)
  assert.equal(evidence.closedSha, closeSha)
  assert.deepEqual(evidence.codePaths, ['src/a.js'])
  assert.deepEqual(evidence.redRuns, [])
  assert.match(result.stdout, /reopen-milestone: H1 REABIERTO /)
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record h1 reopen')
  assert.equal(git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').length, 2)
  assert.equal(git('status', '--porcelain').trim(), '')
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stderr)
})

test('reopens a close with an unexplained red on its code', t => {
  const { dir, git } = repo(t)
  const closeSha = openAndClose(dir, git)
  const red = redRun(dir, git, closeSha)
  const result = reopenIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/H1-REABIERTO-${sha}.json`), 'utf8'))
  assert.deepEqual(evidence.codePaths, [])
  assert.equal(evidence.redRuns.length, 1)
  assert.equal(evidence.redRuns[0].id, red.id)
  assert.deepEqual(evidence.redRuns[0].failures, ['node:t.test.mjs'])
  assert.equal(evidenceCheck(dir).status, 0)
})

test('refuses with 1 when there is nothing to reopen', t => {
  const { dir, git } = repo(t)
  const closeSha = openAndClose(dir, git)
  const head = git('rev-parse', 'HEAD')
  const nothing = reopenIn(dir, '--milestone', 'H1')
  assert.equal(nothing.status, 1, nothing.stdout + nothing.stderr)
  assert.match(nothing.stderr, /nada que reabrir/)
  const red = redRun(dir, git, closeSha)
  appendRun(path.join(dir, '.git/cuadrilla/runs.jsonl'), { kind: 'note', run: red.id, reason: 'fallo del entorno, explicado', sha: closeSha, code: red.code, branch: 'main' })
  const explained = reopenIn(dir, '--milestone', 'H1')
  assert.equal(explained.status, 1, explained.stdout + explained.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('codePaths keeps the deleted side of a move out of the code tree and non-ASCII names unquoted', t => {
  const { dir, git } = repo(t)
  commitFile(dir, git, 'src/a.js', 'export const a = 1\n'.repeat(20), 'feat: code')
  openAndClose(dir, git)
  fs.mkdirSync(path.join(dir, 'docs'))
  git('mv', 'src/a.js', 'docs/a.js')
  fs.writeFileSync(path.join(dir, 'src/canción.ts'), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', 'refactor: move the code to docs')
  const result = reopenIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/H1-REABIERTO-${sha}.json`), 'utf8'))
  assert.deepEqual([...evidence.codePaths].sort(), ['src/a.js', 'src/canción.ts'])
})

test('refuses with 2 when the evidence of the close has an invalid sha', t => {
  const { dir, git } = repo(t)
  const closeSha = openAndClose(dir, git)
  const file = path.join(dir, `.coordinacion/evidencias/H1-${closeSha.slice(0, 7)}.json`)
  const evidence = JSON.parse(fs.readFileSync(file, 'utf8'))
  const outside = path.join(os.tmpdir(), path.basename(dir) + '-outside.txt')
  t.after(() => fs.rmSync(outside, { force: true }))
  for (const sha of [`--output=${outside}`, 'zzz', 'a'.repeat(40)]) {
    fs.writeFileSync(file, JSON.stringify({ ...evidence, sha }) + '\n')
    git('add', '-A')
    git('commit', '-q', '-m', 'chore: tamper with the evidence')
    const result = reopenIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 2, `${sha}: ${result.stdout}${result.stderr}`)
    assert.match(result.stderr, /sha no es válido/)
    assert.doesNotMatch(result.stderr, /at .*\.mjs/)
    assert.equal(fs.existsSync(outside), false)
  }
})
