// Dispatcher of the cuadrilla git hooks (decision D6): `.coordinacion/hooks/<name>`, or the marked line added to a
// project's own hook, runs `node .coordinacion/scripts/hook.mjs <name>`.
//
// - pre-merge-commit: the merge lock guard, then the merge check guard on the index.
// - pre-commit: the merge lock guard; with a MERGE_HEAD (a merge finished with `git commit`) or a SQUASH_MSG (a
//   `git merge --squash` being committed), the merge check guard on the index; otherwise, in the main tree and on the
//   base branch, it refuses a commit that changes code (paths outside `.coordinacion/` and `docs/`, the rule of
//   `codeHash`, except markdown at the repository root such as README.md) while no milestone is open (the last
//   milestone line of estado.md is neither ABIERTO nor REABIERTO), unless it is the installer's own commit: it changes
//   `.coordinacion/cuadrilla-lock.json` and, besides, only the installer's lines in `.gitignore` and the own hooks, the
//   method block of `AGENTS.md` and the installer's `opencode.json` (D11, `lib/installer-commit.mjs`).
// Without `.coordinacion/cuadrilla.json` it exits 0. Anything it cannot judge in the milestone rule lets the commit
// through: the hook is a help, not the boundary.
//
// Usage: node .coordinacion/scripts/hook.mjs pre-commit|pre-merge-commit
// Exit codes: 0 the commit goes on, 1 refused, 2 usage or error.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { ESTADO, LOCK_FILE, isCodePath, linesAfterMarker, openMilestones, statusEntries } from './lib/evidence.mjs'
import { hooksDirOf, installerChange } from './lib/installer-commit.mjs'
import { checkIndex } from './merge-check-guard.mjs'
import { lockRefusal } from './merge-lock-guard.mjs'

const USAGE = 'usage: hook.mjs pre-commit|pre-merge-commit'

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return r.status === 0 ? r.stdout : null
}

const result = (code, out = '', err = '') => ({ code, out, err })

// Code for the milestone rule: what `codeHash` counts, minus markdown at the repository root (README.md, AGENTS.md…).
const isMilestoneCode = p => isCodePath(p) && !(!p.includes('/') && p.endsWith('.md'))

// Is a merge being committed: a MERGE_HEAD, or the SQUASH_MSG a `git merge --squash` leaves until its commit?
function mergeInProgress(top) {
  if (git(top, 'rev-parse', '-q', '--verify', 'MERGE_HEAD') !== null) return true
  const squash = git(top, 'rev-parse', '--git-path', 'SQUASH_MSG')?.trim()
  return Boolean(squash) && fs.existsSync(path.resolve(top, squash))
}

// The refusal message of the milestone rule, or null.
export function milestoneRefusal(cwd = process.cwd()) {
  try {
    const top = git(cwd, 'rev-parse', '--show-toplevel')?.trim()
    if (!top) return null
    const gitDir = git(top, 'rev-parse', '--git-dir')?.trim()
    const commonDir = git(top, 'rev-parse', '--git-common-dir')?.trim()
    if (!gitDir || !commonDir || fs.realpathSync(path.resolve(top, gitDir)) !== fs.realpathSync(path.resolve(top, commonDir))) return null
    const config = loadConfig(top)
    if (git(top, 'symbolic-ref', '--short', '-q', 'HEAD')?.trim() !== config.baseBranch) return null
    const staged = git(top, 'diff', '--cached', '--name-only', '-z', '--no-renames')
    if (staged === null) return null
    const paths = staged.split('\0').filter(Boolean)
    const code = paths.filter(isMilestoneCode)
    if (code.length === 0) return null
    // The installer's own commit (D11): the lock, and exactly its lines in `.gitignore` and the own hooks.
    const hooksDir = hooksDirOf(top, git(top, 'config', '--get', 'core.hooksPath')?.trim())
    const diffOf = p => git(top, 'diff', '--cached', '--no-renames', '-U0', '--', p)
    // The content being committed is the index's, not the working tree's.
    const contentOf = p => ({ before: git(top, 'show', `HEAD:${p}`), after: git(top, 'show', `:${p}`) })
    if (paths.includes(LOCK_FILE) && installerChange({ paths, hooksDir, diffOf, contentOf, isCode: isMilestoneCode })) return null
    // estado.md as it will be committed; the working copy if it is not in the index.
    const estado = git(top, 'show', `:${ESTADO}`) ?? fs.readFileSync(path.join(top, ESTADO), 'utf8')
    if (openMilestones(statusEntries(linesAfterMarker(estado, config.language), config.areas)).length > 0) return null
    const shown = code.slice(0, 3).join(', ') + (code.length > 3 ? ` and ${code.length - 3} more` : '')
    return `hook: commit refused: it changes code (${shown}) on ${config.baseBranch} of the main tree and no milestone is open.\nnext: open a milestone with open-milestone.mjs, or commit this on a task branch`
  } catch {
    return null
  }
}

export function runHook(name, cwd = process.cwd()) {
  if (name !== 'pre-commit' && name !== 'pre-merge-commit') return result(2, '', `${USAGE}\nnext: call it from the pre-commit or pre-merge-commit git hook\n`)
  const top = git(cwd, 'rev-parse', '--show-toplevel')?.trim()
  if (!top || !fs.existsSync(path.join(top, '.coordinacion', 'cuadrilla.json'))) return result(0)
  const lock = lockRefusal(top)
  if (lock) return result(1, '', `${lock}\n`)
  if (name === 'pre-merge-commit' || mergeInProgress(top)) return checkIndex(top)
  const milestone = milestoneRefusal(top)
  return milestone ? result(1, '', `${milestone}\n`) : result(0)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = runHook(process.argv[2])
  process.stdout.write(r.out)
  process.stderr.write(r.err)
  process.exit(r.code)
}
