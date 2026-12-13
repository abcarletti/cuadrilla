// Per-repository locks shared by every worktree of a repository (and by every process on this machine).
//
// A lock is a directory in os.tmpdir() holding an `owner.json` ({ pid, childPid, cwd, startedAt }). It is taken
// atomically: a complete temporary directory is built and renamed into place, so it appears whole or not at all.
// A lock is only recovered when neither its owner nor the process group of the owner's child is still alive.
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ATTEMPTS = 10

// First 12 hex digits of the sha256 of the absolute git common dir, so locks are per repository and not global.
// `--path-format=absolute` and `realpath` matter: inside a hook GIT_DIR is set and relative.
export function repoKey(cwd = process.cwd()) {
  let base
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    base = fs.realpathSync(path.resolve(cwd, out))
  } catch {
    try {
      base = fs.realpathSync(path.resolve(cwd))
    } catch {
      base = path.resolve(cwd)
    }
  }
  return crypto.createHash('sha256').update(base).digest('hex').slice(0, 12)
}

export function lockDir(name, cwd = process.cwd()) {
  return path.join(os.tmpdir(), `cuadrilla-${repoKey(cwd)}-${name}.lock`)
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code !== 'ESRCH'
  }
}

// Short synchronous pause between retries, so a lock being recovered by another process can settle.
function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function readOwner(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8'))
  } catch {
    return null
  }
}

const ownerAlive = owner => isAlive(owner.pid) || Boolean(owner.childPid && isAlive(-owner.childPid))

function tryTake(dir, owner) {
  const tmp = `${dir}.${process.pid}`
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.mkdirSync(tmp)
  fs.writeFileSync(path.join(tmp, 'owner.json'), JSON.stringify(owner))
  try {
    fs.renameSync(tmp, dir)
    return true
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true })
    if (err.code === 'EEXIST' || err.code === 'ENOTEMPTY') return false
    throw err
  }
}

// Takes the lock: true if this process now owns it, false if a live process holds it (or the attempt hit a transient
// race with another recovery, which the caller can simply retry). A stale lock is recovered. Inside the owner process
// itself (task-close) pass `childPid = pid`.
export function acquire(name, { pid = process.pid, childPid = null, cwd = process.cwd() } = {}) {
  const dir = lockDir(name, cwd)
  const mine = { pid, childPid, cwd: path.resolve(cwd), startedAt: new Date().toISOString() }
  // One more turn than ATTEMPTS so the lock can be taken after recovering an orphan on the last one.
  for (let attempt = 0; attempt <= ATTEMPTS; attempt++) {
    if (tryTake(dir, mine)) return true
    const owner = readOwner(dir)
    // An unreadable owner.json may be another process mid-recovery: look again, and only on the last turns treat it
    // as an orphan.
    if (owner === null && attempt < ATTEMPTS - 1) {
      pause(10)
      continue
    }
    if (owner && ownerAlive(owner)) return false
    // Orphan: only the winner of the rename deletes it; the loser reads the lock again.
    const stale = `${dir}.stale.${process.pid}`
    try {
      fs.renameSync(dir, stale)
    } catch {
      continue
    }
    // Between reading and renaming another process may have recovered and re-taken the lock: if what was renamed is
    // not the one judged dead, give it back and retry.
    const moved = readOwner(stale)
    const same = owner ? moved?.pid === owner.pid && moved?.startedAt === owner.startedAt : moved === null
    if (same) {
      fs.rmSync(stale, { recursive: true, force: true })
      continue
    }
    try {
      fs.renameSync(stale, dir)
    } catch {
      console.error(`warning: could not give back the ${name} lock after a concurrent recovery; retry`)
      return false
    }
  }
  return false
}

// Who holds the lock right now, or null when it is free or its owner is dead.
export function holder(name, cwd = process.cwd()) {
  const owner = readOwner(lockDir(name, cwd))
  if (!owner || !ownerAlive(owner)) return null
  return { pid: owner.pid, childPid: owner.childPid ?? null, cwd: owner.cwd, startedAt: owner.startedAt }
}

// Publishes the child's pid in the owner file (atomic rewrite, nobody reads a half-written owner.json).
export function setChildPid(name, childPid, cwd = process.cwd()) {
  const file = path.join(lockDir(name, cwd), 'owner.json')
  const owner = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ ...owner, childPid }))
  fs.renameSync(`${file}.tmp`, file)
}

export function release(name, cwd = process.cwd()) {
  fs.rmSync(lockDir(name, cwd), { recursive: true, force: true })
}

// Is `pid` one of `ancestors` or a descendant of one? Walks the ppid chain with `ps -o ppid= -p`.
export function isDescendantOf(pid, ancestors) {
  const targets = new Set(ancestors.filter(Boolean).map(Number))
  let current = Number(pid)
  for (let hops = 0; hops < 64 && current > 1; hops++) {
    if (targets.has(current)) return true
    try {
      current = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(current)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())
    } catch {
      return false
    }
    if (!Number.isInteger(current)) return false
  }
  return targets.has(current)
}
