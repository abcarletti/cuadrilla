// Closes several reviewed tasks together, with one check and one per-task e2e for all of them, under the `merge` lock:
//   1. takes the lock and makes, for every task, the checks of task-close (main tree, base branch, clean trees, area, branch);
//   2. in a temporary worktree at `baseBranch` (`.cuadrilla/worktrees/task-batch`) runs `commands.worktreeSetup` and
//      merges the branches in the given order, each with its own `--no-ff` merge and subject;
//   3. there, on the code of the last merge, runs `commands.check` (`commands.checkTask` while no full check is due) and, if any task touches `e2eTriggers`,
//      `commands.e2eTask` for the whole batch. A green already recorded on that exact code is reused;
//   4. only with everything green, moves the base branch to the last merge (`git merge --ff-only`): the base never holds
//      a state nobody checked. Then removes the task worktrees and branches and runs task-done for each task. The task-done
//      commands are printed before the base moves, and a signal does not stop the batch between that and the last DONE.
// On a conflict or a red nothing is merged. The temporary worktree is removed on every way out.
//
// Usage: node .coordinacion/scripts/task-batch.mjs --milestone H2 --task "<AREA> TASK <id>" --branch <b> --title "<t>" \
//          --task … --branch … --title … [--dry-run]      (2 to 5 tasks; --task starts each one)
// It waits for the lock as task-close does (TASK_CLOSE_LOCK_WAIT_SECONDS, TASK_CLOSE_RETRY_SECONDS).
// Exit codes: 0 done; 1 conflict, a red, or a task-done check failed; 2 usage or wrong state; 3 environment fault;
// 75 the merge lock stayed busy; otherwise the code of an interrupted run or of task-done.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { expandCheckTask, expandE2ETask } from './lib/e2e-task.mjs'
import { touchesE2E } from './lib/evidence.mjs'
import { release } from './lib/lock.mjs'
import { WORKTREES_DIR, ensureMachineDir } from './lib/machine-dir.mjs'
import { parseArgs as parseTask, preflight, removeTask } from './lib/merge.mjs'
import { DOCS_SCOPE, NO_SCOPE, cleanEnv, codeHash, forbiddenEnvProblems, isAncestor, readEnvFiles, readRuns, runAndRecord, runsFile } from './lib/runs.mjs'
import { changedPaths, existingChangedPaths } from './lib/status-commit.mjs'
import { dueMessage, judgeMergeCode } from './merge-check-guard.mjs'
import { LOCK, finishTask, seconds, takeLock } from './task-close.mjs'

const NAME = 'task-batch'
const MAX = 5
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']
const USAGE = `usage: ${NAME}.mjs --milestone H2 --task "BACKEND TASK B9" --branch <branch> --title "<title>" --task … --branch … --title … [--dry-run]`

class Stop extends Error {
  constructor(code, message, next) {
    super(message)
    Object.assign(this, { code, next })
  }
}

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Stop(2, `git ${args.join(' ')} failed: ${(r.stderr ?? '').trim()}`, 'fix what git says and rerun')
  return r.stdout.trim()
}

// → { dryRun, tasks: [{ task, milestone, branch, title }] }, or null if anything is wrong.
export function parseArgs(argv) {
  const rest = argv.filter(a => a !== '--dry-run')
  const at = rest.indexOf('--milestone')
  if (at === -1 || argv.length - rest.length > 1) return null
  const [, milestone] = rest.splice(at, 2)
  const starts = rest.flatMap((a, i) => (a === '--task' ? [i] : []))
  if (starts[0] !== 0 || starts.length < 2 || starts.length > MAX) return null
  const tasks = starts.map((start, i) => parseTask(['--milestone', milestone ?? '', ...rest.slice(start, starts[i + 1])]))
  if (tasks.includes(null)) return null
  for (const key of ['task', 'branch']) if (new Set(tasks.map(t => t[key].toLowerCase())).size !== tasks.length) return null
  return { dryRun: argv.length !== rest.length + 2, tasks: tasks.map(({ dryRun, ...task }) => task) }
}

// The checks of task-close for every task. → { top, config, tasks with their `worktree` and `subject` }
function preflightAll(tasks, cwd) {
  let last
  const ready = tasks.map(task => {
    last = preflight(task, cwd)
    if (last.error) {
      const [message, next] = last.error.message.replace(/^task-close: /, '').split('\nnext: ')
      throw new Stop(last.error.code, message, next)
    }
    return { ...task, worktree: last.worktree, subject: last.subject, head: git(last.top, 'rev-parse', `refs/heads/${task.branch}`) }
  })
  // A branch already inside the base, or inside one before it, would leave no merge of its own to register.
  ready.forEach(({ branch, head }, i) => {
    const before = [last.config.baseBranch, ...ready.slice(0, i).map(t => t.branch)].find(name => isAncestor(head, `refs/heads/${name}`, last.top))
    if (before) throw new Stop(2, `${branch} brings nothing that is not already in ${before}`, `leave it out, or put it before ${before} if it is stacked under it`)
  })
  if (last.config.commands.worktreeSetup === null) {
    throw new Stop(2, 'commands.worktreeSetup is null, and the check of the batch runs in a new worktree', 'set it in .coordinacion/cuadrilla.json to what installs the dependencies there ("true" if nothing does), or close the tasks one by one with task-close.mjs')
  }
  return { top: last.top, config: last.config, tasks: ready }
}

function removeWorktree(top, dir) {
  // One whose folder is gone stays registered until a prune.
  spawnSync('git', ['worktree', 'prune'], { cwd: top })
  if (!fs.existsSync(dir)) return
  const r = spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: top, encoding: 'utf8' })
  if (r.status !== 0) console.error(`${NAME}: could not remove ${dir}: ${r.stderr.trim()}`)
}

// Merges every task in the temporary worktree, in order. → the sha of each merge
function buildMerges(dir, base, tasks) {
  return tasks.map(({ branch, subject, head }) => {
    const before = git(dir, 'rev-parse', 'HEAD')
    const r = spawnSync('git', ['merge', '--no-ff', '--no-edit', '-m', subject, head], { cwd: dir, encoding: 'utf8' })
    if (r.status !== 0) throw new Stop(1, `${branch} does not merge cleanly after the ones before it; nothing is merged:\n${r.stdout}${r.stderr}`.trimEnd(), `leave ${branch} out of the batch; once the others are in, integrate ${base} into it and close it`)
    const [merge, first, second] = git(dir, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ')
    if (first !== before || second !== head) throw new Stop(2, `${branch} left no merge of its own; nothing is merged`, 'leave it out of the batch')
    return merge
  })
}

async function runGreen({ kind, command, recordAs, extra, dir, config, tasks }) {
  console.log(`\n== ${NAME}: ${kind}: ${command}`)
  const result = await runAndRecord({ kind, command, recordAs, extra, cwd: dir, env: cleanEnv(), root: dir, closing: config.closing })
  if (result.envFault) throw new Stop(3, `«${command}» could not run (exit ${result.exitCode}); nothing is merged`, 'environment fault: fix commands.worktreeSetup or the environment and rerun; this does not count against any task')
  if (result.record === null) throw new Stop(result.exitCode, `«${command}» was interrupted (exit ${result.exitCode}); nothing is merged`, 'rerun the batch')
  if (!result.record.ok || result.record.dirty) {
    const why = result.record.flaky ? 'passed only on a retry' : result.record.failures.includes(NO_SCOPE) ? 'printed no "scope:" line' : result.record.failures.includes(DOCS_SCOPE) ? 'said "scope: docs" with code changed' : result.record.ok ? 'left the code changed' : `failed (exit ${result.exitCode})`
    throw new Stop(1, `«${command}» ${why} on the batch of ${tasks.map(t => t.task).join(', ')} (run ${result.record.id}); nothing is merged`, `find the task at fault in the log, send it back to its worker and rerun with the rest (or close them one by one with task-close.mjs); if the close asks for the red ${result.record.id}, its code was never merged: explain it with runs.mjs explain once fixed`)
  }
}

const greenE2E = (records, { command, code }) => records.some(r => r.kind === 'e2e-task' && r.ok === true && r.dirty === false && r.flaky !== true && r.suspect !== true && r.command === command && r.code === code)

// Check and per-task e2e of the batch, on the code of its last merge.
async function validate({ dir, base, merges, tasks }) {
  const config = loadConfig(dir)
  const forbidden = forbiddenEnvProblems({ forbidden: config.closing.forbiddenEnv, env: process.env, envFiles: readEnvFiles(dir, config) })
  if (forbidden.length > 0) throw new Stop(2, `nothing runs:\n  ${forbidden.join('\n  ')}`, 'unset them and rerun')
  const tip = merges.at(-1)
  const code = codeHash(tip, dir)
  const judge = () => judgeMergeCode({ code, tree: tip, base, top: dir, incoming: merges.length - 1 })
  const { green, due } = judge()
  if (green) console.log(`${NAME}: reusing the green ${green.kind} already recorded on this code`)
  else if (config.commands.checkTask !== null && !due) await runGreen({ kind: 'check-task', command: expandCheckTask(config.commands.checkTask, base), recordAs: config.commands.checkTask, extra: { base }, dir, config, tasks })
  else {
    if (due) console.log(`${NAME}: ${dueMessage(due, config.baseBranch)}`)
    await runGreen({ kind: 'check', command: config.commands.check, dir, config, tasks })
  }
  if (!judge().green) throw new Stop(1, 'no green check on the code of the batch is in the run memory; nothing is merged', 'look at node .coordinacion/scripts/runs.mjs status')

  const screens = merges.some((sha, i) => touchesE2E(changedPaths(i === 0 ? base : merges[i - 1], sha), config.e2eTriggers))
  if (!screens || config.commands.e2eTask === null) return
  const command = expandE2ETask(config.commands.e2eTask, { base, paths: existingChangedPaths(base, tip) })
  if (greenE2E(readRuns(runsFile(dir)).records, { command, code })) console.log(`${NAME}: reusing the green e2e-task already recorded on this code`)
  else await runGreen({ kind: 'e2e-task', command, dir, config, tasks })
}

async function close(args, cwd, retry) {
  const { top, config, tasks } = preflightAll(args.tasks, cwd)
  process.chdir(top)
  const base = git(top, 'rev-parse', 'HEAD')
  const dir = path.join(top, WORKTREES_DIR, NAME)
  let merges
  try {
    ensureMachineDir(top)
    // Only a batch that was killed leaves it, and this one holds the lock.
    removeWorktree(top, dir)
    if (fs.existsSync(dir)) throw new Stop(2, `${dir} exists and is not a worktree`, 'look at what it holds, move it elsewhere and rerun')
    git(top, 'worktree', 'add', '--detach', dir, base)
    merges = buildMerges(dir, config.baseBranch, tasks)
    const setup = loadConfig(dir).commands.worktreeSetup ?? config.commands.worktreeSetup
    console.log(`${NAME}: ${setup}`)
    if (spawnSync('sh', ['-c', setup], { cwd: dir, stdio: 'inherit', env: cleanEnv() }).status !== 0) throw new Stop(3, `commands.worktreeSetup failed: ${setup}; nothing is merged`, 'environment fault: fix it and rerun')
    await validate({ dir, base, merges, tasks })
    // The main tree or a branch may have changed while the checks ran.
    const moved = preflightAll(args.tasks, top).tasks.find((now, i) => now.head !== tasks[i].head)
    if (moved) throw new Stop(1, `${moved.branch} got new commits while the batch was being checked; nothing is merged`, 'have them reviewed and rerun the batch')
  } finally {
    removeWorktree(top, dir)
  }

  const tip = merges.at(-1)
  const registers = tasks.map(({ task }, i) => ['--task', task, '--sha', merges[i], '--batch', `${base}..${tip}`])
  const commandOf = ([, task, ...rest]) => `node .coordinacion/scripts/task-done.mjs --task "${task}" ${rest.join(' ')}`
  console.log(`\n== ${NAME}: moving ${config.baseBranch} to ${tip.slice(0, 7)}. If this stops before the end, run the ones still missing:\n${registers.map(commandOf).join('\n')}`)
  // The merges and their DONE lines go together: having a listener is what keeps the signal from ending the process.
  const ignore = () => {}
  for (const signal of SIGNALS) process.on(signal, ignore)
  try {
    const forward = spawnSync('git', ['merge', '--ff-only', tip], { cwd: top, encoding: 'utf8' })
    if (forward.status !== 0 || git(top, 'rev-parse', 'HEAD') !== tip) throw new Stop(1, `${config.baseBranch} moved while the batch was being checked; nothing is merged:\n${forward.stderr}`.trimEnd(), 'rerun the batch')
    for (const task of tasks) {
      console.log(`${NAME}: ${task.subject}`)
      clean(top, task)
    }
    for (const [i, register] of registers.entries()) {
      const code = await finishTask(register, top, retry, NAME)
      if (code !== 0) throw new Stop(code, `task-done exited ${code} for ${tasks[i].task}; the merges are in`, `before any other merge, run: ${registers.slice(i).map(commandOf).join(' && ')}`)
    }
  } finally {
    for (const signal of SIGNALS) process.off(signal, ignore)
  }
}

// What cannot be removed is only a leftover, which clean-check shows: it never stops the DONE lines.
function clean(top, task) {
  try {
    console.log(`${NAME}: ${removeTask({ top, ...task })}`)
  } catch (error) {
    console.error(`${NAME}: could not remove ${task.branch}: ${error.message}\nnext: look at it, then remove it by hand`)
  }
}

function dryRun(args, cwd) {
  const { tasks, config } = preflightAll(args.tasks, cwd)
  const say = line => console.log(`${NAME} (dry run): ${line}`)
  say(`would merge into ${config.baseBranch}, in this order, after one check of all of them:`)
  for (const { subject, branch } of tasks) say(`  ${branch}: ${subject}`)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args) throw new Stop(2, USAGE, `pass --milestone once and 2 to ${MAX} different tasks, each as --task, --branch and --title`)
  const retry = seconds('TASK_CLOSE_RETRY_SECONDS', 30, NAME)
  const wait = seconds('TASK_CLOSE_LOCK_WAIT_SECONDS', 3600, NAME)
  const cwd = process.cwd()
  if (args.dryRun) return dryRun(args, cwd)
  if (!(await takeLock(cwd, wait, NAME))) throw new Stop(75, `the merge lock is still busy after ${wait} s`, 'wait for the other merge to finish and rerun')
  try {
    await close(args, cwd, retry)
  } finally {
    release(LOCK, cwd)
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main()
  } catch (error) {
    if (!(error instanceof Stop)) throw error
    console.error(`${NAME}: ${error.message}\nnext: ${error.next}`)
    process.exitCode = error.code
  }
}
