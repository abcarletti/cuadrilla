// Tests for merge-check-guard.mjs, each in a temporary repository with its own run memory (`.git/cuadrilla/runs.jsonl`).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { codeHash } from './lib/runs.mjs'
import { branchExists, checkGreenFor, greenCheckFor, mergeTree, fullCheckState } from './merge-check-guard.mjs'
import './lib/test-git-env.mjs'

const guard = path.join(path.dirname(fileURLToPath(import.meta.url)), 'merge-check-guard.mjs')
const CHECK = 'npm run check'
const CONFIG = {
  version: 1,
  cuadrillaVersion: '1.0.0',
  areas: ['APP'],
  baseBranch: 'develop',
  commands: { check: CHECK, e2e: null, stress: null },
  e2eTriggers: [],
}

// No inherited GIT_* variables (the tests may run from a git hook) and no global or system configuration.
function cleanEnv(extra = {}) {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', ...extra }
  for (const name of Object.keys(env)) if (name.startsWith('GIT_') && !name.startsWith('GIT_CONFIG_')) delete env[name]
  return env
}
const ENV = cleanEnv()

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: ENV })
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

function write(dir, file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
}

function commit(dir, message) {
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', message)
}

// `develop` with a.txt, b.txt, estado.md and cuadrilla.json, and `feat/x` with its own commit on c.txt; back on develop.
function withRepo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'merge-check-guard-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  git(dir, 'init', '-q', '-b', 'develop')
  write(dir, '.coordinacion/cuadrilla.json', JSON.stringify(CONFIG))
  write(dir, '.coordinacion/estado.md', 'estado\n')
  write(dir, 'a.txt', 'one\ntwo\nthree\n')
  write(dir, 'b.txt', 'b\n')
  commit(dir, 'chore: base')
  git(dir, 'checkout', '-q', '-b', 'feat/x')
  write(dir, 'c.txt', 'c\n')
  commit(dir, 'feat: x')
  git(dir, 'checkout', '-q', 'develop')
  return dir
}

let counter = 0
function record(dir, over = {}) {
  counter++
  const file = path.join(dir, '.git', 'cuadrilla', 'runs.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const r = {
    v: 1,
    id: `r${counter}`,
    at: '2026-12-08T10:00:00.000Z',
    kind: 'check',
    command: CHECK,
    sha: 'a'.repeat(40),
    code: 'x',
    branch: 'feat/x',
    dirty: false,
    ok: true,
    flaky: false,
    exitCode: 0,
    seconds: 1,
    failures: [],
    unidentified: [],
    ...over,
  }
  fs.appendFileSync(file, `${JSON.stringify(r)}\n`)
  return r
}

const mergedCode = (dir, branch = 'feat/x') => codeHash(mergeTree('develop', branch, dir).tree, dir)
const guardRun = (dir, ...args) => spawnSync(process.execPath, [guard, ...args], { cwd: dir, encoding: 'utf8', env: ENV })

test('--branch: ok with a clean green check of the merged code', t => {
  const dir = withRepo(t)
  record(dir, { code: mergedCode(dir) })
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /merge-check-guard: ok \(check r\d+ of 2026-12-08T10:00:00\.000Z on the code of merging feat\/x into develop\)/)
})

test('--branch: refuses without any check, ending with a next: line', t => {
  const dir = withRepo(t)
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no green check on the code that merging feat\/x into develop would leave \(code [0-9a-f]{12}\)/)
  assert.match(r.stderr, /\nnext: .*run\.mjs check.*\n$/)
})

test('--branch: a dirty check, one of another command or a red one does not count', t => {
  const dir = withRepo(t)
  const code = mergedCode(dir)
  record(dir, { code, dirty: true })
  record(dir, { code, command: 'make check' })
  record(dir, { code, ok: false, exitCode: 1 })
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no green check/)
})

test('--branch: refuses when the base moved after the check', t => {
  const dir = withRepo(t)
  record(dir, { code: mergedCode(dir) })
  write(dir, 'b.txt', 'another change\n')
  commit(dir, 'feat: another task')
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no green check/)
})

test('--branch: refuses a conflict', t => {
  const dir = withRepo(t)
  git(dir, 'checkout', '-q', 'feat/x')
  write(dir, 'a.txt', 'one\nbranch\nthree\n')
  commit(dir, 'feat: branch edit')
  git(dir, 'checkout', '-q', 'develop')
  write(dir, 'a.txt', 'one\nbase\nthree\n')
  commit(dir, 'feat: base edit')
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /feat\/x does not merge cleanly into develop/)
  assert.match(r.stderr, /\nnext: integrate develop into the branch/)
})

test('--branch: the code counts, not the sha', t => {
  const dir = withRepo(t)
  record(dir, { code: mergedCode(dir), sha: 'b'.repeat(40) })
  assert.equal(guardRun(dir, '--branch', 'feat/x').status, 0)
})

test('--branch: a branch that only touches .coordinacion/ and docs/ needs no check at all (review focus 6)', t => {
  const dir = withRepo(t)
  git(dir, 'checkout', '-q', '-b', 'chore/cuadrilla-update')
  write(dir, '.coordinacion/estado.md', 'new state\n')
  write(dir, '.coordinacion/notes.md', 'notes\n')
  write(dir, 'docs/x.md', 'doc\n')
  commit(dir, 'chore: update cuadrilla')
  git(dir, 'checkout', '-q', 'develop')
  assert.equal(fs.existsSync(path.join(dir, '.git', 'cuadrilla', 'runs.jsonl')), false)
  const r = guardRun(dir, '--branch', 'chore/cuadrilla-update')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /same code as develop; no check needed/)
})

test('usage: without --branch or --index exits 2', t => {
  const dir = withRepo(t)
  const r = guardRun(dir)
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: merge-check-guard\.mjs --branch <branch> \| --index/)
  assert.match(r.stderr, /\nnext: /)
})

test('usage: a branch that does not exist exits 2', t => {
  const dir = withRepo(t)
  const r = guardRun(dir, '--branch', 'nonexist')
  assert.equal(r.status, 2)
  assert.match(r.stderr, /branch nonexist does not exist/)
  assert.doesNotMatch(r.stderr, /merge cleanly/)
})

test('branchExists tells a real branch from a missing one', t => {
  const dir = withRepo(t)
  assert.equal(branchExists('feat/x', dir), true)
  assert.equal(branchExists('nonexist', dir), false)
})

test('mergeTree throws on a missing branch instead of taking it for a conflict', t => {
  const dir = withRepo(t)
  assert.throws(() => mergeTree('develop', 'nonexist', dir), /nonexist/)
})

test('greenCheckFor picks the last valid record', () => {
  const base = { kind: 'check', ok: true, dirty: false, code: 'c', command: 'cmd' }
  const records = [
    { ...base, id: 'old' },
    { ...base, id: 'new' },
    { ...base, id: 'red', ok: false },
    { ...base, id: 'dirty', dirty: true },
    { ...base, id: 'other', command: 'make check' },
    { ...base, id: 'stress', kind: 'stress' },
    { ...base, id: 'elsewhere', code: 'z' },
  ]
  assert.equal(greenCheckFor({ code: 'c', records, checkCommand: 'cmd' }).id, 'new')
  assert.equal(greenCheckFor({ code: 'none', records, checkCommand: 'cmd' }), null)
})

test('checkGreenFor answers from the run memory and the check command of the given tree', t => {
  const dir = withRepo(t)
  assert.equal(checkGreenFor('abc', 'develop', dir), false)
  record(dir, { code: 'abc', command: 'make check' })
  assert.equal(checkGreenFor('abc', 'develop', dir), false)
  record(dir, { code: 'abc' })
  assert.equal(checkGreenFor('abc', 'develop', dir), true)
  git(dir, 'checkout', '-q', '-b', 'chore/check')
  write(dir, '.coordinacion/cuadrilla.json', JSON.stringify({ ...CONFIG, commands: { ...CONFIG.commands, check: 'make check' } }))
  commit(dir, 'chore: check')
  record(dir, { code: 'def' })
  assert.equal(checkGreenFor('def', 'chore/check', dir), false)
  record(dir, { code: 'def', command: 'make check' })
  assert.equal(checkGreenFor('def', 'chore/check', dir), true)
})

// `--index` judges the index: what `git write-tree` would commit.
function stageMerge(dir, branch = 'feat/x') {
  git(dir, 'merge', '--no-ff', '--no-commit', branch)
}

test('--index: ok with a green check of the index code on the base', t => {
  const dir = withRepo(t)
  stageMerge(dir)
  record(dir, { code: codeHash(git(dir, 'write-tree'), dir) })
  const r = guardRun(dir, '--index')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /merge-check-guard: ok/)
})

test('--index: refuses without a check, with git merge --abort in the next: line', t => {
  const dir = withRepo(t)
  stageMerge(dir)
  const r = guardRun(dir, '--index')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /merge refused: no green check/)
  assert.match(r.stderr, /\nnext: git merge --abort/)
})

test('--index: an index with the same code as HEAD needs no check (review focus 6)', t => {
  const dir = withRepo(t)
  git(dir, 'checkout', '-q', '-b', 'docs/y')
  write(dir, 'docs/y.md', 'doc\n')
  commit(dir, 'docs: y')
  git(dir, 'checkout', '-q', 'develop')
  stageMerge(dir, 'docs/y')
  assert.equal(guardRun(dir, '--index').status, 0)
})

test('--index: does not apply outside the base branch', t => {
  const dir = withRepo(t)
  git(dir, 'checkout', '-q', 'feat/x')
  write(dir, 'd.txt', 'd\n')
  git(dir, 'add', '-A')
  assert.equal(guardRun(dir, '--index').status, 0)
})

test('--index: does not apply without .coordinacion/cuadrilla.json', t => {
  const dir = withRepo(t)
  fs.rmSync(path.join(dir, '.coordinacion', 'cuadrilla.json'))
  write(dir, 'd.txt', 'd\n')
  git(dir, 'add', '-A')
  const r = guardRun(dir, '--index')
  assert.equal(r.status, 0)
  assert.equal(r.stdout, '')
  assert.equal(r.stderr, '')
})

test('--index: does not apply in a linked worktree', t => {
  const dir = withRepo(t)
  git(dir, 'checkout', '-q', 'feat/x')
  const wt = path.join(dir, '..', `${path.basename(dir)}-wt`)
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }))
  git(dir, 'worktree', 'add', '-q', wt, 'develop')
  write(wt, 'd.txt', 'd\n')
  git(wt, 'add', '-A')
  assert.equal(guardRun(wt, '--index').status, 0)
})

// The guards, the hooks and the check command live in .coordinacion/ but decide what a check is: changing them needs a
// green check like code does.
for (const file of ['.coordinacion/scripts/x.mjs', '.coordinacion/hooks/pre-commit', '.coordinacion/cuadrilla.json']) {
  test(`--branch: a branch that changes ${file} needs a green check even with the same code`, t => {
    const dir = withRepo(t)
    git(dir, 'checkout', '-q', '-b', 'chore/guards')
    write(dir, file, file.endsWith('.json') ? JSON.stringify({ ...CONFIG, areas: ['APP', 'WEB'] }) : 'changed\n')
    commit(dir, 'chore: guards')
    git(dir, 'checkout', '-q', 'develop')
    const r = guardRun(dir, '--branch', 'chore/guards')
    assert.equal(r.status, 1, r.stdout)
    assert.match(r.stderr, /no green check/)
    record(dir, { code: codeHash('develop', dir) })
    assert.equal(guardRun(dir, '--branch', 'chore/guards').status, 0)
  })

  test(`--index: a merge that changes ${file} needs a green check even with the same code`, t => {
    const dir = withRepo(t)
    git(dir, 'checkout', '-q', '-b', 'chore/guards')
    write(dir, file, file.endsWith('.json') ? JSON.stringify({ ...CONFIG, areas: ['APP', 'WEB'] }) : 'changed\n')
    commit(dir, 'chore: guards')
    git(dir, 'checkout', '-q', 'develop')
    stageMerge(dir, 'chore/guards')
    const r = guardRun(dir, '--index')
    assert.equal(r.status, 1, r.stdout)
    assert.match(r.stderr, /merge refused: no green check/)
  })
}

// A branch that changes `commands.check` (the first task of the next milestone after an update, for example) is judged
// with the check command of the merged tree, the one `run.mjs` recorded in the worktree, not with the old one of the base.
const NEW_CHECK = 'node .coordinacion/scripts/run-with-deadline.mjs 600 -- npm run check'
function withCheckChange(t, config = JSON.stringify({ ...CONFIG, commands: { ...CONFIG.commands, check: NEW_CHECK } })) {
  const dir = withRepo(t)
  git(dir, 'checkout', '-q', 'feat/x')
  write(dir, '.coordinacion/cuadrilla.json', config)
  commit(dir, 'chore: point the check at run-with-deadline')
  git(dir, 'checkout', '-q', 'develop')
  return dir
}

test('--branch: a branch that changes commands.check is judged with the check command of the merged tree', t => {
  const dir = withCheckChange(t)
  const code = mergedCode(dir)
  record(dir, { code })
  const old = guardRun(dir, '--branch', 'feat/x')
  assert.equal(old.status, 1, old.stdout)
  assert.match(old.stderr, /no green check/)
  assert.match(old.stderr, /\nnext: .*\n$/)
  record(dir, { code, command: NEW_CHECK })
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 0, r.stderr)
  const change = `merge-check-guard: this merge changes commands.check from ${JSON.stringify(CHECK)} to ${JSON.stringify(NEW_CHECK)}; the green must be of the new one and the review must accept it\n`
  assert.equal(r.stderr, change)
  assert.ok(old.stderr.startsWith(change))
})

test('--branch: a merge that keeps commands.check prints no command change', t => {
  const dir = withRepo(t)
  record(dir, { code: mergedCode(dir) })
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, '')
})

test('--branch: a merged tree with an invalid cuadrilla.json falls back to the check command of the base', t => {
  const dir = withCheckChange(t, '{ not json')
  const code = mergedCode(dir)
  record(dir, { code, command: NEW_CHECK })
  assert.equal(guardRun(dir, '--branch', 'feat/x').status, 1)
  record(dir, { code })
  assert.equal(guardRun(dir, '--branch', 'feat/x').status, 0)
})

test('--index: a merge that changes commands.check is judged with the check command of the index', t => {
  const dir = withCheckChange(t)
  stageMerge(dir)
  // The working file is put back to the old command: the index, not the working tree, decides.
  write(dir, '.coordinacion/cuadrilla.json', JSON.stringify(CONFIG))
  const code = codeHash(git(dir, 'write-tree'), dir)
  record(dir, { code })
  assert.equal(guardRun(dir, '--index').status, 1)
  record(dir, { code, command: NEW_CHECK })
  const r = guardRun(dir, '--index')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /changes commands\.check from "npm run check" to "node \.coordinacion\/scripts\/run-with-deadline\.mjs 600 -- npm run check"/)
})

// ---- commands.checkTask ----

const TASK = 'npm run check:task -- {base}'
const taskConfig = { ...CONFIG, commands: { ...CONFIG.commands, checkTask: TASK } }

// develop with `checkTask`, a full check recorded on its head, then `merges` merges, each with six plain commits of its
// branch (so that counting commits differs from counting first-parent merges); and a `check-task` of the next merge.
function taskRepo(t, merges, { full = {}, task = {} } = {}) {
  const dir = withRepo(t)
  write(dir, '.coordinacion/cuadrilla.json', JSON.stringify(taskConfig))
  commit(dir, 'chore: checkTask')
  const fullRun = full === null ? null : record(dir, { id: 'full', sha: git(dir, 'rev-parse', 'HEAD'), at: '2026-12-08T09:00:00.000Z', ...full })
  for (let i = 0; i < merges; i++) {
    git(dir, 'checkout', '-q', '-b', `m${i}`)
    for (let j = 0; j < 6; j++) {
      write(dir, `m${i}.txt`, `${j}\n`)
      commit(dir, `feat: ${i}.${j}`)
    }
    git(dir, 'checkout', '-q', 'develop')
    git(dir, 'merge', '-q', '--no-ff', '-m', `merge ${i}`, `m${i}`)
  }
  record(dir, { kind: 'check-task', command: TASK, scope: 'partial', code: mergedCode(dir), ...task })
  return { dir, fullRun }
}

test('a green check-task of the merged code counts while no full check is due', t => {
  const { dir } = taskRepo(t, 3)
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /ok \(check-task r\d+ \(scope partial\)/)
})

test('after fullCheckEvery merges only a full check counts', t => {
  const { dir } = taskRepo(t, 8)
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /a full check is due \(8 merges since full\)/)
  record(dir, { code: mergedCode(dir) })
  assert.equal(guardRun(dir, '--branch', 'feat/x').status, 0)
})

test('a check-task of another command or on a dirty tree does not count, nor any without a full check on an ancestor', t => {
  for (const task of [{ command: 'other {base}' }, { dirty: true }]) {
    const { dir } = taskRepo(t, 1, { task })
    const r = guardRun(dir, '--branch', 'feat/x')
    assert.equal(r.status, 1, JSON.stringify(task))
    assert.match(r.stderr, /no green check/)
  }
  for (const full of [null, { sha: 'b'.repeat(40) }, { dirty: true }, { command: 'other' }]) {
    const { dir } = taskRepo(t, 1, { full })
    const r = guardRun(dir, '--branch', 'feat/x')
    assert.equal(r.status, 1, JSON.stringify(full))
    assert.match(r.stderr, /a full check is due \(no green check on an ancestor of develop\)/)
  }
})

test('--index follows the same rule', t => {
  for (const [merges, status] of [[1, 0], [8, 1]]) {
    const { dir } = taskRepo(t, merges)
    git(dir, 'merge', '-q', '--no-ff', '--no-commit', 'feat/x')
    const r = guardRun(dir, '--index')
    assert.equal(r.status, status, r.stdout + r.stderr)
  }
})

const head = dir => git(dir, 'rev-parse', 'HEAD')
// Records the check-task of merging feat/x now, and runs the guard.
function guardTask(dir) {
  record(dir, { kind: 'check-task', command: TASK, scope: 'partial', code: mergedCode(dir) })
  return guardRun(dir, '--branch', 'feat/x')
}
// A branch from `from` with one commit; → its head.
function sideBranch(dir, name, from = 'develop') {
  git(dir, 'checkout', '-q', '-b', name, from)
  write(dir, `${name}.txt`, 'x\n')
  commit(dir, `feat: ${name}`)
  const sha = head(dir)
  git(dir, 'checkout', '-q', 'develop')
  return sha
}
const mergeIn = (dir, name) => git(dir, 'merge', '-q', '--no-ff', '-m', `merge ${name}`, name)
const red = (dir, over = {}) => record(dir, { id: 'red', ok: false, exitCode: 1, sha: head(dir), at: '2026-12-08T10:00:00.000Z', ...over })
const later = '2026-12-08T11:00:00.000Z'

test('code that entered the base without a merge needs a full check; .coordinacion/ and docs/ do not', t => {
  const { dir } = taskRepo(t, 1)
  write(dir, 'docs/a.md', 'x\n')
  write(dir, '.coordinacion/n.md', 'x\n')
  commit(dir, 'docs: a')
  assert.equal(guardTask(dir).status, 0)
  git(dir, 'revert', '--no-edit', '-m', '1', 'HEAD~1')
  const r = guardTask(dir)
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /a full check is due \(code entered develop without a merge since full\)/)
})

test('a red full check on the first-parent line of the base makes the full one due', t => {
  const { dir } = taskRepo(t, 1)
  red(dir)
  const r = guardTask(dir)
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /a full check is due \(red is red on develop\)/)
  record(dir, { kind: 'note', run: 'red', reason: 'environment' })
  assert.equal(guardTask(dir).status, 0)
})

test('a red full check inside a branch, or on a dirty tree, does not count', t => {
  const { dir } = taskRepo(t, 1)
  red(dir, { sha: git(dir, 'rev-parse', 'm0~1') })
  red(dir, { dirty: true })
  assert.equal(guardTask(dir).status, 0)
})

test('a later green of a branch that left before the break does not lift the red', t => {
  const { dir } = taskRepo(t, 1)
  const old = sideBranch(dir, 'old')
  sideBranch(dir, 'breaks')
  mergeIn(dir, 'breaks')
  red(dir)
  record(dir, { sha: old, at: later })
  mergeIn(dir, 'old')
  const r = guardTask(dir)
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /red is red on develop/)
})

test('a green that contains the red lifts it, and one of the same commit only if it is later', t => {
  const { dir } = taskRepo(t, 1)
  red(dir)
  record(dir, { sha: head(dir), at: '2026-12-08T09:30:00.000Z' })
  assert.equal(guardTask(dir).status, 1)
  record(dir, { sha: head(dir), at: later })
  assert.equal(guardTask(dir).status, 0)
  const other = taskRepo(t, 1).dir
  red(other)
  const fix = sideBranch(other, 'fix')
  record(other, { sha: fix })
  mergeIn(other, 'fix')
  assert.equal(guardTask(other).status, 0)
})

test('a merge that relaxes closing.fullCheckEvery or closing.testOnly says so', t => {
  const dir = withRepo(t)
  git(dir, 'checkout', '-q', 'feat/x')
  const testOnly = { paths: ['_test'], exclude: [], requires: {}, times: 1, command: 'r {base} {files}' }
  write(dir, '.coordinacion/cuadrilla.json', JSON.stringify({ ...CONFIG, closing: { fullCheckEvery: 9999, testOnly } }))
  commit(dir, 'chore: relax')
  git(dir, 'checkout', '-q', 'develop')
  record(dir, { code: mergedCode(dir) })
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /changes closing\.fullCheckEvery from 8 to 9999/)
  assert.match(r.stderr, /changes closing\.testOnly from null to \{/)
})

test('the next: line names check-task while no full check is due', t => {
  const { dir } = taskRepo(t, 1, { task: { code: 'other' } })
  assert.match(guardRun(dir, '--branch', 'feat/x').stderr, /next: .*run\.mjs check-task in its worktree/)
  const due = taskRepo(t, 8).dir
  assert.match(guardRun(due, '--branch', 'feat/x').stderr, /next: .*run\.mjs check in its worktree/)
})

test('a red full check of the very code being merged refuses the check-task of it', t => {
  const { dir } = taskRepo(t, 1)
  record(dir, { id: 'red', ok: false, exitCode: 1, code: mergedCode(dir) })
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /a full check is due \(red is red on the code being merged\)/)
})

test('once that red is explained the check-task of the merged code counts', t => {
  const { dir } = taskRepo(t, 1)
  record(dir, { id: 'red', ok: false, exitCode: 1, code: mergedCode(dir) })
  record(dir, { kind: 'note', run: 'red', reason: 'environment' })
  const r = guardRun(dir, '--branch', 'feat/x')
  assert.equal(r.status, 0, r.stderr)
})

test('the ancestors of the base are listed once, whatever the number of green checks', () => {
  const records = Array.from({ length: 50 }, (_, i) => ({ id: `g${i}`, kind: 'check', command: CHECK, dirty: false, ok: true, sha: `s${i}`, at: '2026-12-08T10:00:00.000Z' }))
  const calls = []
  const git = (...args) => {
    calls.push(args.join(' '))
    if (args.includes('--count')) return { status: 0, stdout: '0\n' }
    return { status: 0, stdout: records.map(r => r.sha).join('\n') }
  }
  assert.equal(fullCheckState({ records, base: 'develop', command: CHECK, fullCheckEvery: 8, git }).run.id, 'g49')
  assert.deepEqual(calls.filter(c => !c.includes('--count')), ['rev-list develop'])
})
