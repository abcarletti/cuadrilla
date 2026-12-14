// Tests for merge-lock-guard.mjs on temporary repositories with their own TMPDIR: neither the real lock of this machine
// nor the global git configuration is touched.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import './lib/test-git-env.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const guard = path.join(here, 'merge-lock-guard.mjs')
const lockModule = pathToFileURL(path.join(here, 'lib', 'lock.mjs')).href

function sandbox(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'merge-lock-guard-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const tmp = path.join(dir, 'tmp')
  const repo = path.join(dir, 'repo')
  fs.mkdirSync(tmp)
  fs.mkdirSync(repo)
  const env = { ...process.env, TMPDIR: tmp, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }
  for (const name of Object.keys(env)) if (name.startsWith('GIT_') && !name.startsWith('GIT_CONFIG_')) delete env[name]
  const git = (cwd, ...args) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, env, encoding: 'utf8' })
  git(repo, 'init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a')
  git(repo, 'add', '.')
  assert.equal(git(repo, 'commit', '-q', '-m', 'init').status, 0)
  const lockDir = spawnSync(process.execPath, ['--input-type=module', '-e', `import { lockDir } from '${lockModule}'; console.log(lockDir('merge'))`], {
    cwd: repo,
    env,
    encoding: 'utf8',
  }).stdout.trim()
  assert.ok(lockDir.startsWith(tmp), lockDir)
  const run = cwd => spawnSync(process.execPath, [guard], { cwd, env, encoding: 'utf8' })
  return { dir, repo, env, git, lockDir, run }
}

function writeOwner(lockDir, owner) {
  fs.mkdirSync(lockDir, { recursive: true })
  fs.writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ cwd: '/elsewhere', startedAt: '2026-11-30T10:00:00Z', childPid: null, ...owner }))
}

// A live foreign process that owns the lock.
function liveOwner(t) {
  const child = spawn('sleep', ['60'], { stdio: 'ignore' })
  t.after(() => child.kill('SIGKILL'))
  return child.pid
}

test('without a lock the guard lets the commit through', t => {
  const s = sandbox(t)
  const r = s.run(s.repo)
  assert.equal(r.status, 0, r.stderr)
})

test('with the lock held by another live process it refuses on the base of the main tree, with a next: line', t => {
  const s = sandbox(t)
  const pid = liveOwner(t)
  writeOwner(s.lockDir, { pid })
  const r = s.run(s.repo)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /commit refused: the merge lock is held by another process \(pid \d+/)
  assert.match(r.stderr, new RegExp(`pid ${pid}`))
  assert.match(r.stderr, /\nnext: .*\n$/)
})

test('a lock whose owner is dead is an orphan and does not refuse', t => {
  const s = sandbox(t)
  writeOwner(s.lockDir, { pid: 2 ** 22 + 12345 })
  assert.equal(s.run(s.repo).status, 0)
})

test('a commit on a task branch of the main tree is never refused', t => {
  const s = sandbox(t)
  writeOwner(s.lockDir, { pid: liveOwner(t) })
  s.git(s.repo, 'switch', '-q', '-c', 'feat/h5-x')
  assert.equal(s.run(s.repo).status, 0)
})

test('a commit in a linked worktree is never refused, not even on the base branch', t => {
  const s = sandbox(t)
  s.git(s.repo, 'switch', '-q', '-c', 'other')
  const wt = path.join(s.dir, 'wt')
  assert.equal(s.git(s.repo, 'worktree', 'add', '-q', wt, 'main').status, 0)
  writeOwner(s.lockDir, { pid: liveOwner(t) })
  assert.equal(s.run(wt).status, 0)
})

test('a descendant of the owner (or of its child) passes, a stranger does not', t => {
  const s = sandbox(t)
  const stranger = liveOwner(t)
  writeOwner(s.lockDir, { pid: process.pid })
  assert.equal(s.run(s.repo).status, 0)
  writeOwner(s.lockDir, { pid: stranger })
  assert.equal(s.run(s.repo).status, 1)
  writeOwner(s.lockDir, { pid: stranger, childPid: process.pid })
  assert.equal(s.run(s.repo).status, 0)
})

test('honours baseBranch from cuadrilla.json', t => {
  const s = sandbox(t)
  fs.mkdirSync(path.join(s.repo, '.coordinacion'))
  fs.writeFileSync(path.join(s.repo, '.coordinacion/cuadrilla.json'), JSON.stringify({ baseBranch: 'trunk' }))
  writeOwner(s.lockDir, { pid: liveOwner(t) })
  assert.equal(s.run(s.repo).status, 0)
  s.git(s.repo, 'switch', '-q', '-c', 'trunk')
  assert.equal(s.run(s.repo).status, 1)
})

test('fails open without owner.json, with a corrupt one and outside a repository', t => {
  const s = sandbox(t)
  fs.mkdirSync(s.lockDir, { recursive: true })
  assert.equal(s.run(s.repo).status, 0)
  fs.writeFileSync(path.join(s.lockDir, 'owner.json'), '{not json')
  assert.equal(s.run(s.repo).status, 0)
  const outside = path.join(s.dir, 'plain')
  fs.mkdirSync(outside)
  assert.equal(s.run(outside).status, 0)
})

test('lockRefusal is importable and answers null when nothing is held', async t => {
  const s = sandbox(t)
  const r = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', `import { lockRefusal } from '${pathToFileURL(guard).href}'; console.log(JSON.stringify(lockRefusal(process.cwd())))`],
    { cwd: s.repo, env: s.env, encoding: 'utf8' },
  )
  assert.equal(r.stdout.trim(), 'null', r.stderr)
})
