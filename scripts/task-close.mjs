// Close of a reviewed task in one command, under the `merge` lock (decision D7):
//   1. takes the `merge` lock; if it is busy, waits up to TASK_CLOSE_LOCK_WAIT_SECONDS (3600) and then exits 75;
//   2. checks, without writing, everything the merge needs (main tree, base branch, clean trees, area, branch);
//   3. merge-check-guard --branch: a green check of the code the merge will leave; if it fails, exits with its code;
//   4. `git merge --no-ff` with the subject task-done expects, then removes the task worktree and branch;
//   5. task-done.mjs --task; while it exits 75 (a lock it needs is busy) it is retried every
//      TASK_CLOSE_RETRY_SECONDS (30) without releasing the lock. Any other non-zero code (130 and 143 included: an
//      interruption is never retried) ends the close with that code and a `next:` line: the merge is in, and the
//      missing DONE is caught later by evidence-check and close-milestone.
// The lock is released on every way out. With --dry-run it prints the steps and what it would check, without taking
// the lock or writing anything.
//
// Usage: node .coordinacion/scripts/task-close.mjs --task "BACKEND TASK B9" --milestone H2 --branch feat/h2-export \
//          --title "add the invoice export" [--dry-run]
// Exit codes: 0 done; 1 no green check, conflict or a task-done check failed; 2 usage or wrong state; 75 the merge
// lock stayed busy; otherwise the code of task-done.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquire, holder, release } from './lib/lock.mjs'
import { USAGE, mergeTask, parseArgs, preflight } from './lib/merge.mjs'
import { checkBranch } from './merge-check-guard.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
export const LOCK = 'merge'
const SIGNAL_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 }

export function seconds(name, fallback, script = 'task-close') {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) {
    console.error(`${script}: ${name} must be a number of seconds, not ${JSON.stringify(raw)}\nnext: unset it or give it a number`)
    process.exit(2)
  }
  return value
}

const sleep = s => new Promise(resolve => setTimeout(resolve, s * 1000))

export async function takeLock(cwd, waitSeconds, script = 'task-close') {
  const deadline = Date.now() + waitSeconds * 1000
  let told = false
  for (;;) {
    if (acquire(LOCK, { childPid: process.pid, cwd })) return true
    if (Date.now() >= deadline) return false
    if (!told) {
      const owner = holder(LOCK, cwd)
      console.error(`${script}: the merge lock is held${owner ? ` by pid ${owner.pid} since ${owner.startedAt}` : ''}; waiting up to ${waitSeconds} s`)
      told = true
    }
    await sleep(Math.min(1, Math.max(0, (deadline - Date.now()) / 1000)))
  }
}

function emit(r) {
  if (r.out) process.stdout.write(r.out)
  if (r.err) process.stderr.write(r.err)
}

function dryRun(args, cwd) {
  const say = line => console.log(`task-close (dry run): ${line}`)
  const owner = holder(LOCK, cwd)
  say(`would take the merge lock (${owner ? `now held by pid ${owner.pid} since ${owner.startedAt}` : 'now free'})`)
  const pre = preflight(args, cwd)
  if (pre.error) {
    console.error(pre.error.message)
    return pre.error.code
  }
  say(`checked: main tree ${pre.top}, base branch ${pre.config.baseBranch}, clean trees, area and branch`)
  const guard = checkBranch(args.branch, pre.top)
  emit(guard)
  if (guard.code !== 0) return guard.code
  say(`would run: git merge --no-ff ${args.branch} -m "${pre.subject}"`)
  say(`would remove: ${pre.worktree ? `the worktree ${pre.worktree} and ` : ''}the branch ${args.branch}`)
  say(`would run: task-done.mjs --task "${args.task}" (retried while it exits 75, holding the lock)`)
  return 0
}

function taskDone(args, cwd) {
  const r = spawnSync(process.execPath, [path.join(here, 'task-done.mjs'), ...args], { cwd, stdio: 'inherit' })
  if (r.status !== null) return r.status
  return SIGNAL_CODES[r.signal] ?? 1
}

// Runs task-done, again every `retry` seconds while it exits 75, without releasing the merge lock. → its exit code
export async function finishTask(args, cwd, retry, script = 'task-close') {
  let code = taskDone(args, cwd)
  while (code === 75) {
    console.error(`${script}: task-done exited 75 (a lock it needs is busy); retrying in ${retry} s, holding the merge lock`)
    await sleep(retry)
    code = taskDone(args, cwd)
  }
  return code
}

async function close(args, cwd, retry) {
  const pre = preflight(args, cwd)
  if (pre.error) {
    console.error(pre.error.message)
    return pre.error.code
  }
  const guard = checkBranch(args.branch, pre.top)
  emit(guard)
  if (guard.code !== 0) return guard.code
  const merged = mergeTask({ ...args, cwd: pre.top })
  if (merged.code !== 0) {
    console.error(merged.message)
    return merged.code
  }
  for (const line of merged.lines) console.log(line)
  const code = await finishTask(['--task', args.task], pre.top, retry)
  if (code !== 0) {
    console.error(`task-close: task-done exited ${code}; not retried\nnext: the merge is in; run task-done.mjs --task "${args.task}" before any other merge`)
  }
  return code
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args) {
    console.error(`${USAGE}\nnext: pass --task, --milestone, --branch and --title once each`)
    return 2
  }
  // Both settings are read before anything else: an invalid one found after the merge would leave it without task-done.
  const retry = seconds('TASK_CLOSE_RETRY_SECONDS', 30)
  const wait = seconds('TASK_CLOSE_LOCK_WAIT_SECONDS', 3600)
  const cwd = process.cwd()
  if (args.dryRun) return dryRun(args, cwd)
  if (!(await takeLock(cwd, wait))) {
    console.error(`task-close: the merge lock is still busy after ${wait} s\nnext: wait for the other merge to finish (see the lock owner above) and rerun`)
    return 75
  }
  try {
    return await close(args, cwd, retry)
  } finally {
    release(LOCK, cwd)
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main())
