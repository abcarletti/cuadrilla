// The merge of a reviewed task, shared by task-close.mjs (and its deprecated alias task-merge.mjs): arguments, the
// checks before touching anything, and `git merge --no-ff` with the subject task-done expects, then the removal of the
// task worktree and branch.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { loadConfig } from './config.mjs'

export const USAGE = 'usage: task-close.mjs --task "BACKEND TASK B9" --milestone H2 --branch <branch> --title "<title>" [--dry-run]'

// Merge subject: `merge: h2 backend task b9 add the invoice export`. The title keeps its case.
export function mergeSubject({ task, milestone, title }) {
  return `merge: ${milestone.toLowerCase()} ${task.toLowerCase()} ${title.trim()}`
}

// The four flags in any order, each once, plus an optional `--dry-run`; null if anything is wrong.
export function parseArgs(argv) {
  const keys = ['--task', '--milestone', '--branch', '--title']
  const args = {}
  let dryRun = false
  for (let i = 0; i < argv.length; ) {
    if (argv[i] === '--dry-run') {
      if (dryRun) return null
      dryRun = true
      i += 1
      continue
    }
    if (!keys.includes(argv[i]) || argv[i + 1] === undefined || argv[i] in args) return null
    args[argv[i]] = argv[i + 1]
    i += 2
  }
  if (keys.some(k => !(k in args))) return null
  const parsed = { task: args['--task'], milestone: args['--milestone'], branch: args['--branch'], title: args['--title'], dryRun }
  if (!/^[A-Z0-9-]+ (TASK|HOTFIX) [A-Za-z0-9-]+$/.test(parsed.task)) return null
  if (!/^H[0-9][A-Za-z0-9-]*$/.test(parsed.milestone)) return null
  if (parsed.title.trim() === '' || /[\r\n]/.test(parsed.title)) return null
  if (parsed.branch.startsWith('-')) return null
  return parsed
}

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr ?? '').trim()}`)
  return r.stdout.trim()
}

const gitOk = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' }).status === 0
const refuse = (code, message, next) => ({ error: { code, message: `task-close: ${message}\nnext: ${next}` } })

// Path of the worktree that has `branch` checked out, or null.
export function worktreeOf(branch, cwd) {
  let current = null
  for (const line of git(cwd, 'worktree', 'list', '--porcelain').split('\n')) {
    if (line.startsWith('worktree ')) current = line.slice('worktree '.length)
    if (line === `branch refs/heads/${branch}`) return current
  }
  return null
}

// Everything that must hold before merging, without writing anything:
// → { top, config, worktree, subject } or { error: { code, message } } (the message ends with a `next:` line).
export function preflight({ task, milestone, branch, title }, cwd = process.cwd()) {
  let top
  try {
    top = git(cwd, 'rev-parse', '--show-toplevel')
  } catch {
    return refuse(2, `not inside a git repository (${cwd})`, 'run it from the main tree of the project')
  }
  const mainTree = git(top, 'worktree', 'list', '--porcelain').split('\n')[0].replace(/^worktree /, '')
  if (fs.realpathSync(top) !== fs.realpathSync(mainTree)) return refuse(2, `runs in the main tree (${mainTree}), not in ${top}`, `cd ${mainTree} and rerun`)
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    return refuse(2, error.message, 'fix .coordinacion/cuadrilla.json and rerun')
  }
  const current = spawnSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: top, encoding: 'utf8' })
  const head = current.status === 0 ? current.stdout.trim() : null
  if (head !== config.baseBranch) return refuse(2, `runs on the base branch ${config.baseBranch}, not on ${head ?? 'a detached HEAD'}`, `git switch ${config.baseBranch} in the main tree and rerun`)
  const area = task.split(' ')[0]
  if (!config.areas.includes(area)) return refuse(2, `area ${area} is not in config.areas (${config.areas.join(', ')})`, 'use one of the configured areas')
  if (git(top, 'status', '--porcelain') !== '') return refuse(2, 'the main tree is not clean', 'commit or remove the changes in the main tree and rerun')
  if (branch === config.baseBranch) return refuse(2, `${branch} is the base branch`, 'pass the task branch with --branch')
  if (!gitOk(top, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`)) return refuse(2, `branch ${branch} does not exist`, 'check the branch name with git branch --list')
  const worktree = worktreeOf(branch, top)
  if (worktree && git(worktree, 'status', '--porcelain') !== '') return refuse(2, `the worktree ${worktree} is not clean`, `commit or remove the changes in ${worktree} and rerun`)
  return { top, config, worktree, subject: mergeSubject({ task, milestone, title }) }
}

// Checks, merges `--no-ff` and removes the task worktree and branch.
// → { code: 0, subject, lines } or { code, message } (nothing merged).
export function mergeTask(opts) {
  const pre = preflight(opts, opts.cwd)
  if (pre.error) return pre.error
  const { top, worktree, subject } = pre
  const merge = spawnSync('git', ['merge', '--no-ff', opts.branch, '-m', subject], { cwd: top, encoding: 'utf8' })
  if (merge.status !== 0) {
    gitOk(top, 'merge', '--abort')
    return {
      code: 1,
      message: `task-close: merging ${opts.branch} failed and was aborted:\n${merge.stdout}${merge.stderr}next: integrate the base branch into the task worktree, run the check again and rerun`,
    }
  }
  return { code: 0, subject, lines: [`task-close: ${subject}`, `task-close: ${removeTask({ top, worktree, branch: opts.branch })}`] }
}

// Removes the worktree and the branch of a merged task (`branch -d` refuses one that is not merged). → what it did
export function removeTask({ top, worktree, branch }) {
  if (worktree) git(top, 'worktree', 'remove', worktree)
  git(top, 'branch', '-d', branch)
  return `removed ${worktree ? `the worktree ${worktree} and ` : ''}the branch ${branch}`
}
