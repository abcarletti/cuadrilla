// Tests for lib/lock.mjs: per-repository naming, atomic acquire, orphan recovery and the ppid chain.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { acquire, holder, isDescendantOf, lockDir, release, repoKey } from './lock.mjs'

function tmpRepo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-locktest-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', dir])
  return dir
}

const uniq = tag => `${tag}-${process.pid}-${Date.now()}`

test('lockDir is per repository and lives in tmpdir', t => {
  const a = tmpRepo(t)
  const b = tmpRepo(t)
  assert.notEqual(lockDir('x', a), lockDir('x', b))
  assert.equal(lockDir('x', a), lockDir('x', a))
  assert.match(path.basename(lockDir('x', a)), /^cuadrilla-[0-9a-f]{12}-x\.lock$/)
  assert.equal(path.dirname(lockDir('x', a)), os.tmpdir())
})

test('repoKey is the same from a subdirectory', t => {
  const a = tmpRepo(t)
  fs.mkdirSync(path.join(a, 'sub'))
  assert.equal(repoKey(path.join(a, 'sub')), repoKey(a))
})

test('acquire is exclusive, holder reports the owner and release frees it', t => {
  const repo = tmpRepo(t)
  const name = uniq('excl')
  t.after(() => release(name, repo))
  assert.equal(holder(name, repo), null)
  assert.equal(acquire(name, { cwd: repo }), true)
  assert.equal(acquire(name, { cwd: repo }), false)
  const h = holder(name, repo)
  assert.equal(h.pid, process.pid)
  assert.equal(typeof h.startedAt, 'string')
  release(name, repo)
  assert.equal(holder(name, repo), null)
  assert.equal(acquire(name, { cwd: repo }), true)
})

test('a lock of a dead pid is recovered; holder ignores it', t => {
  const repo = tmpRepo(t)
  const name = uniq('dead')
  t.after(() => release(name, repo))
  const dir = lockDir(name, repo)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: 999999, cwd: '/x', startedAt: 'yesterday' }))
  assert.equal(holder(name, repo), null)
  assert.equal(acquire(name, { cwd: repo }), true)
  assert.equal(holder(name, repo).pid, process.pid)
})

test('a lock with an empty owner.json is recovered', t => {
  const repo = tmpRepo(t)
  const name = uniq('empty')
  t.after(() => release(name, repo))
  const dir = lockDir(name, repo)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'owner.json'), '')
  assert.equal(acquire(name, { cwd: repo }), true)
})

test('a lock whose child group is alive is not recovered', t => {
  const repo = tmpRepo(t)
  const name = uniq('group')
  const sleeper = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' })
  sleeper.unref()
  t.after(() => {
    process.kill(-sleeper.pid, 'SIGKILL')
    release(name, repo)
  })
  const dir = lockDir(name, repo)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: 999999, childPid: sleeper.pid, cwd: '/x', startedAt: 'y' }))
  assert.equal(acquire(name, { cwd: repo }), false)
  assert.equal(holder(name, repo).childPid, sleeper.pid)
})

test('two different repositories do not share a lock', t => {
  const a = tmpRepo(t)
  const b = tmpRepo(t)
  const name = uniq('two')
  t.after(() => {
    release(name, a)
    release(name, b)
  })
  assert.equal(acquire(name, { cwd: a }), true)
  assert.equal(acquire(name, { cwd: b }), true)
})

test('isDescendantOf walks the ppid chain', async () => {
  assert.equal(isDescendantOf(process.pid, [process.pid]), true)
  assert.equal(isDescendantOf(process.pid, [process.ppid]), true)
  assert.equal(isDescendantOf(process.pid, [999999]), false)
  const child = spawn('sleep', ['5'], { stdio: 'ignore' })
  try {
    assert.equal(isDescendantOf(child.pid, [process.pid]), true)
    assert.equal(isDescendantOf(process.pid, [child.pid]), false)
  } finally {
    child.kill('SIGKILL')
  }
})
