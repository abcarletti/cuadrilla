// Pruebas de clean-check.mjs: lógica pura (findOrphans) y ejecución real sobre repositorios git temporales.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { findOrphans } from './clean-check.mjs'

const base = { mainPath: '/r', worktrees: [{ path: '/r', branch: 'main' }], branches: ['main'], allow: [] }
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

test('usage errors exit 2', t => {
  const { dir } = repo(t)
  for (const args of [['--allow'], ['--bogus', 'x'], ['--allow-branch', 'x']]) {
    assert.equal(runIn(dir, ...args).status, 2, JSON.stringify(args))
  }
})
