#!/usr/bin/env node
// Runs a command with a hard deadline and, optionally, a lock shared between worktrees of the same repository.
//
// Usage: node run-with-deadline.mjs [--lock <name> [--wait <seconds>]] <seconds> <command> [args...]
//
// - The command runs in its own process group and without stdin: when the deadline expires the whole group is
//   killed (grandchildren too: go test, vitest...) and nothing is left reading from the terminal.
// - On macOS `caffeinate -i -w <pid>` keeps the machine awake while it runs.
// - The lock (see lib/lock.mjs) is per repository and is only recovered when neither this script nor the process
//   group of its child is alive. With `--wait <seconds>` (only with `--lock`) a busy lock is polled every second up to
//   that time instead of exiting 75; the command's deadline starts when the lock is taken, not before.
// - Exit codes: the child's (or 128 + signal), 124 if the deadline expires, 75 if the lock is busy (or the wait runs
//   out), 2 on wrong usage. With 75 or 124 the last stderr line is `next: <what to do>`.
// - Always prints on stderr `duration: <s> s of <deadline> s (margin <m> s)`, green or not.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import { acquire, holder, release, setChildPid } from './lib/lock.mjs'

const KILL_GRACE_MS = 10_000

const POLL_MS = 1000

const USAGE = 'usage: run-with-deadline.mjs [--lock <name> [--wait <seconds>]] <seconds> <command> [args...]'

const args = process.argv.slice(2)
let lockName = null
if (args[0] === '--lock') {
  if (!args[1]) {
    console.error(USAGE)
    process.exit(2)
  }
  lockName = args[1]
  args.splice(0, 2)
}
let waitSeconds = 0
if (args[0] === '--wait') {
  waitSeconds = Number(args[1])
  if (!lockName || !Number.isFinite(waitSeconds) || waitSeconds <= 0) {
    console.error(USAGE)
    process.exit(2)
  }
  args.splice(0, 2)
}
const seconds = Number(args[0])
const [command, ...commandArgs] = args.slice(1)
if (!Number.isFinite(seconds) || seconds <= 0 || !command) {
  console.error(USAGE)
  process.exit(2)
}

let locked = false
// Until the child is launched, a signal (e.g. while waiting for the lock) only has to exit.
let child = null

function releaseLock() {
  if (locked) {
    release(lockName)
    locked = false
  }
}

function busyNext() {
  const h = holder(lockName)
  const who = h ? `pid ${h.pid}, started ${h.startedAt}, in ${h.cwd}` : 'holder unknown'
  return `next: another process holds the ${lockName} lock (${who}); wait for it or rerun with --wait <s>`
}

// Handlers are installed before taking the lock and launching the child: a signal arriving in between (under load,
// spawning `caffeinate` and writing the lock take a while) would kill the script with the default action and leave the
// group and the lock orphaned. Node delivers the signal once the synchronous startup ends, when the child already
// exists, so `stopGroup` always finds it.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => stopGroup(signal))
}

// With `--wait` the lock is polled every second up to `waitSeconds`; without it a busy lock exits 75 at once.
// If the lock is free there is no asynchronous wait: startup stays synchronous until the child is launched.
if (lockName) {
  const askedAt = Date.now()
  let taken = acquire(lockName)
  if (!taken && waitSeconds > 0) {
    console.error(`the ${lockName} lock is busy; waiting up to ${waitSeconds} s`)
    const limit = Date.now() + waitSeconds * 1000
    while (!taken && Date.now() < limit) {
      await new Promise(resolve => setTimeout(resolve, Math.min(POLL_MS, Math.max(limit - Date.now(), 1))))
      taken = acquire(lockName)
    }
  }
  if (!taken) {
    if (waitSeconds > 0) console.error(`the ${waitSeconds} s wait ran out`)
    console.error(busyNext())
    process.exit(75)
  }
  locked = true
  // The run memory wants the time spent waiting apart from the time spent running (lib/runs.mjs).
  const waited = (Date.now() - askedAt) / 1000
  if (process.env.CUADRILLA_WAIT_FILE && waited >= 1) {
    try {
      fs.appendFileSync(process.env.CUADRILLA_WAIT_FILE, `${waited}\n`)
    } catch {
      // Only a measure: it never stops the command.
    }
  }
}
// Safety net: any exit of the process releases the lock.
process.on('exit', releaseLock)

const startedAt = Date.now()
child = spawn(command, commandArgs, { detached: true, stdio: ['ignore', 'inherit', 'inherit'] })
child.on('error', err => {
  console.error(`could not run ${command}: ${err.message}`)
  const elapsed = (Date.now() - startedAt) / 1000
  console.error(`duration: ${elapsed.toFixed(1)} s of ${seconds} s (margin ${(seconds - elapsed).toFixed(1)} s)`)
  process.exit(127)
})

if (locked && child.pid) setChildPid(lockName, child.pid)

// macOS keeps the machine awake while the child runs. The command goes through a variable so that a project's linter
// (knip's "unlisted binaries") does not take this system tool for an undeclared dependency.
const KEEP_AWAKE = 'caffeinate'
if (process.platform === 'darwin' && child.pid) {
  const caffeinate = spawn(KEEP_AWAKE, ['-i', '-w', String(child.pid)], { stdio: 'ignore' })
  caffeinate.on('error', () => {})
  caffeinate.unref()
}

function killGroup(signal) {
  try {
    process.kill(-child.pid, signal)
  } catch {
    // The group is already gone.
  }
}

let killTimer = null
// After asking to stop, if the group is still alive once the grace period ends it gets SIGKILL.
function stopGroup(signal) {
  if (!child) process.exit(128 + (os.constants.signals[signal] ?? 0))
  killGroup(signal)
  killTimer ??= setTimeout(() => killGroup('SIGKILL'), KILL_GRACE_MS)
}

let timedOut = false
const deadline = setTimeout(() => {
  timedOut = true
  console.error(`deadline of ${seconds} s exhausted: stopping ${[command, ...commandArgs].join(' ')}`)
  stopGroup('SIGTERM')
}, seconds * 1000)

child.on('exit', (code, signal) => {
  clearTimeout(deadline)
  clearTimeout(killTimer)
  // Grandchildren that outlive the child (e.g. servers started by a script) die with their group.
  killGroup('SIGKILL')
  releaseLock()
  const elapsed = (Date.now() - startedAt) / 1000
  console.error(`duration: ${elapsed.toFixed(1)} s of ${seconds} s (margin ${(seconds - elapsed).toFixed(1)} s)`)
  if (timedOut) {
    console.error(`next: the command ran out of its ${seconds} s deadline; this is not a test failure, rerun it or raise the deadline`)
    process.exit(124)
  }
  if (signal) process.exit(128 + (os.constants.signals[signal] ?? 0))
  process.exit(code ?? 1)
})
