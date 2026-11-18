// Pruebas de clean-check.mjs: lógica pura (findOrphans) y ejecución real sobre repositorios git temporales.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { findOrphans, listWorktrees } from './clean-check.mjs'

const base = { mainPath: '/r', worktrees: [{ path: '/r', branch: 'main' }], branches: ['main'], allow: [], baseBranch: 'main', keepBranches: [] }
const find = over => findOrphans({ ...base, ...over })

test('accepts the main worktree and the main branch', () => {
  assert.deepEqual(find({}), [])
})

test('reports a worktree that is not allowed, with its branch', () => {
  const got = find({ worktrees: [...base.worktrees, { path: '/w/x', branch: 'feat/x' }], branches: ['main', 'feat/x'] })
  assert.deepEqual(got, ['worktree huérfano: /w/x', 'rama huérfana: feat/x'])
})

test('accepts an allowed worktree and the branch checked out in it', () => {
  const got = find({ worktrees: [...base.worktrees, { path: '/w/x', branch: 'feat/x' }], branches: ['main', 'feat/x'], allow: ['/w/x'] })
  assert.deepEqual(got, [])
})

test('reports a local branch other than main', () => {
  assert.deepEqual(find({ branches: ['main', 'feat/y'] }), ['rama huérfana: feat/y'])
})

test('accepts a kept exact branch and its worktree, but not a look-alike', () => {
  const got = find({
    worktrees: [...base.worktrees, { path: '/w/d', branch: 'develop' }],
    branches: ['main', 'develop', 'develop2'],
    keepBranches: ['develop'],
  })
  assert.deepEqual(got, ['rama huérfana: develop2'])
})

test('accepts branches and worktrees under a kept prefix ending in *', () => {
  const got = find({
    worktrees: [...base.worktrees, { path: '/w/f', branch: 'feat/login' }],
    branches: ['main', 'feat/login', 'feat/x', 'feature'],
    keepBranches: ['feat/*'],
  })
  assert.deepEqual(got, ['rama huérfana: feature'])
})

test('with a non-main baseBranch, that branch is accepted and main is not', () => {
  const got = find({ worktrees: [{ path: '/r', branch: 'develop' }], branches: ['develop', 'main'], baseBranch: 'develop' })
  assert.deepEqual(got, ['rama huérfana: main'])
})

test('a detached worktree is reported without a branch', () => {
  assert.deepEqual(find({ worktrees: [...base.worktrees, { path: '/w/d', branch: null }] }), ['worktree huérfano: /w/d'])
})

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'clean-check.mjs')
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

function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-clean-check-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'chore: first')
  return { dir, git }
}

const runIn = (cwd, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd, env: gitEnv })

test('a clean repository exits 0', t => {
  const { dir } = repo(t)
  const result = runIn(dir)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /limpio/)
})

test('an extra worktree and its branch exit 1 and are listed', t => {
  const { dir, git } = repo(t)
  const wt = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'feat/x', wt)
  const result = runIn(dir)
  assert.equal(result.status, 1)
  assert.match(result.stdout, /worktree huérfano: .*wt/)
  assert.match(result.stdout, /rama huérfana: feat\/x/)
})

test('--allow lets a worktree and its branch through', t => {
  const { dir, git } = repo(t)
  const wt = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'feat/x', wt)
  const result = runIn(dir, '--allow', wt)
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test('a leftover local branch without worktree exits 1', t => {
  const { dir, git } = repo(t)
  git('branch', 'old')
  const result = runIn(dir)
  assert.equal(result.status, 1)
  assert.match(result.stdout, /rama huérfana: old/)
})

const writeConfig = (dir, extra) =>
  fs.writeFileSync(
    path.join(dir, '.coordinacion', 'cuadrilla.json'),
    JSON.stringify({ version: 1, cuadrillaVersion: '0.1.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null }, e2eTriggers: [], ...extra }),
  )

function repoWithConfig(t, extra, branch = 'main') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-clean-check-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', branch)
  fs.mkdirSync(path.join(dir, '.coordinacion'))
  writeConfig(dir, extra)
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

test('cuadrilla.json keepBranches lets kept branches and their worktrees through', t => {
  const { dir, git } = repoWithConfig(t, { keepBranches: ['develop', 'feat/*'] })
  git('branch', 'develop')
  git('worktree', 'add', '-q', '-b', 'feat/owner', path.join(dir, 'wt'))
  const result = runIn(dir)
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test('cuadrilla.json baseBranch replaces main as the base branch', t => {
  const { dir, git } = repoWithConfig(t, { baseBranch: 'develop' }, 'develop')
  assert.equal(runIn(dir).status, 0)
  git('branch', 'main')
  const result = runIn(dir)
  assert.equal(result.status, 1)
  assert.match(result.stdout, /rama huérfana: main/)
})

test('an invalid cuadrilla.json exits 2', t => {
  const { dir } = repoWithConfig(t, { keepBranches: ['*'] })
  const result = runIn(dir)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /keepBranches/)
})

test('usage errors exit 2', t => {
  const { dir } = repo(t)
  for (const args of [['--allow'], ['--bogus', 'x'], ['--allow-branch', 'x']]) {
    assert.equal(runIn(dir, ...args).status, 2, JSON.stringify(args))
  }
})

test('listWorktrees lists the worktrees of the given directory and skips one whose directory was deleted by hand', t => {
  const { dir, git } = repo(t)
  const live = path.join(dir, 'live')
  const gone = path.join(dir, 'gone')
  git('worktree', 'add', '-q', '-b', 'feat/live', live)
  git('worktree', 'add', '-q', '-b', 'feat/gone', gone)
  assert.deepEqual(listWorktrees(dir), [
    { path: dir, branch: 'main' },
    { path: gone, branch: 'feat/gone' },
    { path: live, branch: 'feat/live' },
  ])
  fs.rmSync(gone, { recursive: true, force: true })
  assert.deepEqual(listWorktrees(dir), [
    { path: dir, branch: 'main' },
    { path: live, branch: 'feat/live' },
  ])
})

test('a worktree deleted by hand is not reported as an orphan worktree, but its branch still is', t => {
  const { dir, git } = repo(t)
  const gone = path.join(dir, 'gone')
  git('worktree', 'add', '-q', '-b', 'feat/gone', gone)
  fs.rmSync(gone, { recursive: true, force: true })
  const result = runIn(dir)
  assert.equal(result.status, 1)
  assert.doesNotMatch(result.stdout, /worktree huérfano/)
  assert.match(result.stdout, /rama huérfana: feat\/gone/)
})
