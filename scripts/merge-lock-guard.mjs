// Merge lock guard: refuses a commit on the base branch of the main tree while another process holds the `merge` lock
// (a direct commit there can break the `DONE` of a task being merged).
//
// - It only looks at the main tree and the base branch (`baseBranch` of .coordinacion/cuadrilla.json, `main` when
//   missing): a commit on a task branch or in a linked worktree is never refused.
// - The lock is the one of `lib/lock.mjs`; it is held while its owner or the process group of its child is alive.
// - Whoever merges must be able to commit: the commit passes if this process descends from the owner's `pid` or
//   `childPid` (task-close, task-done, or a `git commit` run under the same lock).
// - It fails open on anything it cannot judge (no git, unreadable owner.json): the hook is a help, the boundary is
//   task-close.
//
// Usage: node .coordinacion/scripts/merge-lock-guard.mjs   (exit 0 lets the commit through, 1 refuses)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { holder, isDescendantOf } from './lib/lock.mjs'

function baseBranch(top) {
  try {
    return JSON.parse(fs.readFileSync(path.join(top, '.coordinacion', 'cuadrilla.json'), 'utf8')).baseBranch || 'main'
  } catch {
    return 'main'
  }
}

// The refusal message (ending with a `next:` line), or null when the commit may go on.
export function lockRefusal(cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  let top, branch
  try {
    top = git('rev-parse', '--show-toplevel')
    const gitDir = fs.realpathSync(path.resolve(top, git('rev-parse', '--git-dir')))
    const commonDir = fs.realpathSync(path.resolve(top, git('rev-parse', '--git-common-dir')))
    if (gitDir !== commonDir) return null
    branch = git('symbolic-ref', '--short', '-q', 'HEAD')
  } catch {
    return null
  }
  if (branch !== baseBranch(top)) return null
  let owner
  try {
    owner = holder('merge', top)
  } catch {
    return null
  }
  if (!owner) return null
  if (isDescendantOf(process.pid, [owner.pid, owner.childPid])) return null
  return (
    `commit refused: the merge lock is held by another process (pid ${owner.pid}, since ${owner.startedAt}, in ${owner.cwd}) ` +
    `and this commit goes to ${branch} of the main tree.\n` +
    'next: wait for the merge to finish, or run your commit under the same lock: node .coordinacion/scripts/run-with-deadline.mjs --lock merge 300 git commit ...'
  )
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const message = lockRefusal()
  if (message) {
    console.error(message)
    process.exit(1)
  }
}
