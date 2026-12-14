// Tests of task-verify.mjs on temporary git repos.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import './lib/test-git-env.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'task-verify.mjs')
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e.x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e.x' }

function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-verify-')))
  const wt = `${dir}-wt`
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(wt, { recursive: true, force: true })
  })
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8' })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'first')
  const base = git(dir, 'rev-parse', 'HEAD').trim()
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/x', wt)
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, env, encoding: 'utf8' })
  return { dir, wt, base, git, run }
}

test('a branch with no commits over the base fails', t => {
  const { base, run } = repo(t)
  const result = run('--branch', 'feat/x', '--base', base)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /no commits/)
})

test('a branch with commits and a clean worktree passes', t => {
  const { wt, base, git, run } = repo(t)
  fs.writeFileSync(path.join(wt, 'a.txt'), 'a')
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: a')
  assert.equal(run('--branch', 'feat/x', '--base', base).status, 0)
})

test('a dirty worktree fails', t => {
  const { wt, base, git, run } = repo(t)
  fs.writeFileSync(path.join(wt, 'a.txt'), 'a')
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: a')
  fs.writeFileSync(path.join(wt, 'b.txt'), 'b')
  const result = run('--branch', 'feat/x', '--base', base)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /not clean/)
})

test('an empty diff (commit that changes nothing net) fails, a missing branch fails, bad usage exits 2', t => {
  const { wt, base, git, run } = repo(t)
  fs.writeFileSync(path.join(wt, 'a.txt'), 'a')
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: a')
  git(wt, 'rm', '-q', 'a.txt')
  git(wt, 'commit', '-q', '-m', 'revert a')
  assert.match(run('--branch', 'feat/x', '--base', base).stderr, /diff .* is empty/)
  assert.equal(run('--branch', 'nope', '--base', base).status, 1)
  assert.equal(run('--branch', 'feat/x').status, 2)
})

test('outside a git repository exits 2; an option value starting with -- exits 2', t => {
  const { base, run } = repo(t)
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-verify-nogit-'))
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }))
  const result = spawnSync(process.execPath, [script, '--branch', 'x', '--base', base], { cwd: empty, env: { ...env, GIT_CEILING_DIRECTORIES: path.dirname(empty) }, encoding: 'utf8' })
  assert.equal(result.status, 2)
  assert.equal(run('--branch', '--base', base).status, 2)
})
