// Tests of task-open.mjs on temporary repositories, together with the guards that must not see `.cuadrilla/`.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { workingState } from './lib/runs.mjs'
import './lib/test-git-env.mjs'

const scripts = path.dirname(fileURLToPath(import.meta.url))
const run = (cwd, name, ...args) => spawnSync(process.execPath, [path.join(scripts, `${name}.mjs`), ...args], { cwd, encoding: 'utf8' })

function repo(t, { commands = {}, files = {}, config = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-task-open-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  git('init', '-q', '-b', 'main')
  if (config) {
    fs.mkdirSync(path.join(dir, '.coordinacion'))
    fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ version: 1, cuadrillaVersion: '1.5.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null, ...commands }, e2eTriggers: [] }))
  }
  for (const [file, text] of Object.entries({ 'a.txt': 'a\n', ...files })) fs.writeFileSync(path.join(dir, file), text)
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git, wt: name => path.join(dir, '.cuadrilla/worktrees', name) }
}

test('creates the branch and its worktree inside the project, from any tree, and leaves the main tree clean', t => {
  const { dir, git, wt } = repo(t)
  const first = run(dir, 'task-open', '--branch', 'feat/h1-a')
  assert.equal(first.status, 0, first.stderr)
  assert.equal(first.stdout, `${wt('feat-h1-a')}\n`)
  assert.equal(git('-C', wt('feat-h1-a'), 'symbolic-ref', '--short', 'HEAD'), 'feat/h1-a')
  // From a worktree it still opens in the main tree, not nested in that worktree.
  assert.equal(run(wt('feat-h1-a'), 'task-open', '--branch', 'feat/h1-b').stdout, `${wt('feat-h1-b')}\n`)
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '')
  assert.equal(workingState(dir).dirty, false)
})

test('an existing branch is checked out as it is; a taken folder, a bad branch and a bad base are refused', t => {
  const { dir, git, wt } = repo(t)
  git('branch', 'fix/old')
  assert.equal(run(dir, 'task-open', '--branch', 'fix/old').status, 0)
  for (const args of [[], ['--branch'], ['--branch', 'fix/old'], ['--branch', 'a b'], ['--branch', '-x'], ['--branch', 'feat/x', '--base', 'nope']]) {
    const r = run(dir, 'task-open', ...args)
    assert.equal(r.status, 2, JSON.stringify(args))
    assert.match(r.stderr, /\nnext: /)
  }
  assert.equal(fs.existsSync(wt('feat-x')), false)
})

test('without cuadrilla.json it needs --base', t => {
  const { dir } = repo(t, { config: false })
  assert.equal(run(dir, 'task-open', '--branch', 'chore/init').status, 2)
  assert.equal(run(dir, 'task-open', '--branch', 'chore/init', '--base', 'main').status, 0)
})

test('runs commands.worktreeSetup in the worktree with only the path on stdout; its failure exits 1', t => {
  const good = repo(t, { commands: { worktreeSetup: 'echo installing; touch installed' } })
  const r = run(good.dir, 'task-open', '--branch', 'feat/a')
  assert.equal(r.stdout, `${good.wt('feat-a')}\n`)
  assert.ok(fs.existsSync(path.join(good.wt('feat-a'), 'installed')))
  const bad = repo(t, { commands: { worktreeSetup: 'exit 4' } })
  const failed = run(bad.dir, 'task-open', '--branch', 'feat/a')
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /worktreeSetup failed[\s\S]*next: /)
})

test('warns when a Node project has no node_modules in its worktree', t => {
  const { dir } = repo(t, { files: { 'package.json': '{}' } })
  assert.match(run(dir, 'task-open', '--branch', 'feat/a').stderr, /no node_modules here/)
})

test('clean-check reports a folder of .cuadrilla/worktrees that is no worktree', t => {
  const { dir, wt } = repo(t)
  assert.equal(run(dir, 'clean-check').status, 0)
  fs.mkdirSync(wt('left'), { recursive: true })
  const r = run(dir, 'clean-check')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /carpeta huérfana: .*left/)
})
