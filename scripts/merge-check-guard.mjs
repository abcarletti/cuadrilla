// Merge check guard: a task only merges into the base branch if there is a green, clean `check` with the configured
// command on the code that merge will leave, not on the code of the branch.
//
// The merged tree is computed without touching anything with `git merge-tree --write-tree <base> <branch>` and hashed
// with `codeHash` (the tree without `.coordinacion` and `docs`). If another task entered the base after the check, the
// code no longer matches and the guard refuses: integrate the base again, run the check and close again. The record
// rule is the one of `greenCount`: `kind: 'check'`, `ok`, not `dirty`, same `code` and same `command` as
// `commands.check` of the `cuadrilla.json` of the judged tree (the merge result; the main tree's file if that one has
// none or an invalid one), so a task that changes the check command closes with the check it recorded and
// `task-close` and the `pre-merge-commit` hook ask for the same check. If the merged code is the code of the base (the
// merge only brings `.coordinacion/` or `docs/`), no check is needed: there is nothing new to check. Except when it
// changes what decides what a check is (`GUARDED_PATHS`: the guards, the hooks and the check command): that needs a
// green check like code does. A branch that changes them sets its own bar, so its independent review is the defence.
//
// `--branch <branch>`: run by `task-close.mjs` inside the `merge` lock, so the base cannot move between guard and merge.
// `--index`: run by the `pre-merge-commit` hook (`git merge --no-ff`) and by `pre-commit` when there is a `MERGE_HEAD`
// (a refused or conflicting merge finished with `git commit`). Inside `pre-merge-commit` there is no `MERGE_HEAD` yet
// and the index already holds the merge result, so it judges `git write-tree`: the exact code about to be committed.
// It only acts in the main tree, on the base branch and with `.coordinacion/cuadrilla.json` present (otherwise exits 0
// writing nothing). A fast-forward runs no hook and is not covered.
//
// With `commands.checkTask`, a green `check-task` of that command on the merged code also counts, unless a full check
// is due: `closing.fullCheckEvery` merges since the last green one on an ancestor of the base, code that entered the base
// without a merge since then, a red one on the first-parent line that no green containing it has lifted, or an
// unexplained red one of the very code being merged.
//
// Usage: node .coordinacion/scripts/merge-check-guard.mjs --branch <branch> | --index
// Exit codes: 0 ok or not applicable; 1 no green check, or a conflict; 2 usage or error.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONFIG_FILE, loadConfig, validateConfig } from './lib/config.mjs'
import { codeHash, explanationOf, readRuns, runsFile } from './lib/runs.mjs'

const USAGE = 'usage: merge-check-guard.mjs --branch <branch> | --index'
export const GUARDED_PATHS = ['.coordinacion/scripts', '.coordinacion/hooks', '.coordinacion/cuadrilla.json']

// Does the diff (`git diff <diffArgs>`) touch the guards, the hooks or the configuration?
function touchesGuards(cwd, ...diffArgs) {
  const r = spawnSync('git', ['diff', '--name-only', '--no-renames', ...diffArgs, '--', ...GUARDED_PATHS], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr?.trim() || `git diff exited with ${r.status}`)
  return r.stdout.trim() !== ''
}

// Tree that merging `branch` into `base` would leave. `merge-tree` exits 1 both on a conflict (stdout carries the tree
// OID and the conflicts) and on a missing branch (empty stdout): only the first is a conflict.
export function mergeTree(base, branch, cwd) {
  const r = spawnSync('git', ['merge-tree', '--write-tree', base, branch], { cwd, encoding: 'utf8' })
  const first = (r.stdout ?? '').split('\n')[0]
  if (r.status === 0) return { tree: first }
  if (r.status === 1 && /^[0-9a-f]{40,64}$/.test(first)) return { conflict: true }
  throw new Error(r.stderr?.trim() || `git merge-tree exited with ${r.status}`)
}

export function branchExists(name, cwd) {
  return spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${name}^{commit}`], { cwd, encoding: 'utf8' }).status === 0
}

// The last record that counts as a green check of `code`, or null.
export function greenCheckFor({ code, records, checkCommand, kind = 'check' }) {
  const valid = records.filter(r => r.kind === kind && r.ok === true && r.dirty === false && r.code === code && r.command === checkCommand)
  return valid.length === 0 ? null : valid[valid.length - 1]
}

const gitOut = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr?.trim() || `git ${args.join(' ')} exited with ${r.status}`)
  return r.stdout.trim()
}

// The config of the tree being judged: the merge result, whose code is the one checked, and whose command is the one
// `run.mjs` recorded in the task worktree. If that tree has no valid cuadrilla.json, the one of the main tree.
function configOf(tree, top) {
  const r = spawnSync('git', ['show', `${tree}:${CONFIG_FILE}`], { cwd: top, encoding: 'utf8' })
  if (r.status === 0) {
    try {
      return validateConfig(JSON.parse(r.stdout))
    } catch {
      // Invalid in the merged tree: fall back to the main tree.
    }
  }
  return loadConfig(top)
}

export const checkCommandOf = (tree, top) => configOf(tree, top).commands.check

// Is a full check due on `base`? Only clean runs of `command` count. It is due with an unexplained red on the
// first-parent line of `base` that no green containing it has lifted (a later green of the same commit, or a green of a
// descendant); without a green on an ancestor of `base`; with `fullCheckEvery` merges or more on its first parent since
// that green (`incoming`: the merges a batch puts before the one judged); or with code there outside a merge since then.
// `git(...args)` → { status, stdout }.
export function fullCheckState({ records, base, command, fullCheckEvery, git, incoming = 0 }) {
  const out = (...args) => {
    const r = git(...args)
    if (r.status !== 0) throw new Error(`git ${args[0]} exited with ${r.status}`)
    return r.stdout.trim()
  }
  const isAncestor = (a, b) => git('merge-base', '--is-ancestor', a, b).status === 0
  const checks = records.filter(r => r.kind === 'check' && r.dirty === false && r.command === command).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const ancestors = new Set(out('rev-list', base).split('\n'))
  const greens = checks.filter(r => r.ok === true && ancestors.has(r.sha))
  let line
  const onBase = sha => (line ??= new Set(out('rev-list', '--first-parent', base).split('\n'))).has(sha)
  const lifts = (green, red) => (green.sha === red.sha ? Date.parse(green.at) > Date.parse(red.at) : isAncestor(red.sha, green.sha))
  const red = checks.findLast(r => r.ok === false && explanationOf(records, r.id) === null && onBase(r.sha) && !greens.some(green => lifts(green, r)))
  if (red) return { due: true, red, run: null, merges: null }
  const run = greens.at(-1)
  if (!run) return { due: true, run: null, merges: null }
  const merges = Number(out('rev-list', '--first-parent', '--merges', '--count', `${run.sha}..${base}`))
  if (merges + incoming >= fullCheckEvery) return { due: true, run, merges, incoming }
  const direct = Number(out('rev-list', '--first-parent', '--no-merges', '--count', `${run.sha}..${base}`, '--', '.', ':(exclude).coordinacion', ':(exclude)docs'))
  return { due: direct > 0, run, merges, direct }
}

export const fullCheckDue = options => fullCheckState(options).due

export function dueMessage({ red, merged, run, merges, direct, incoming }, base) {
  let why
  if (merged) why = `${red.id} is red on the code being merged`
  else if (red) why = `${red.id} is red on ${base}`
  else if (run === null) why = `no green check on an ancestor of ${base}`
  else if (direct > 0) why = `code entered ${base} without a merge since ${run.id}`
  else why = `${merges} merges since ${run.id}${incoming > 0 ? ` and ${incoming} more in this batch` : ''}`
  return `a full check is due (${why})`
}

// What lets `code`, the merge of `tree` on `base`, in: `green`, the record (a full check, or a `check-task` while no full
// one is due) or null; `due`, the state of the full check when that is why there is none.
export function judgeMergeCode({ code, tree, base, top, incoming = 0 }) {
  const config = configOf(tree, top)
  const records = readRuns(runsFile(top)).records
  const full = greenCheckFor({ code, records, checkCommand: config.commands.check })
  if (full || config.commands.checkTask === null) return { green: full, due: null, config }
  const red = records.findLast(r => r.kind === 'check' && r.ok === false && r.dirty === false && r.code === code && r.command === config.commands.check && explanationOf(records, r.id) === null)
  if (red) return { green: null, due: { due: true, merged: true, red, run: null, merges: null }, config }
  const git = (...args) => spawnSync('git', args, { cwd: top, encoding: 'utf8' })
  const state = fullCheckState({ records, base, command: config.commands.check, fullCheckEvery: config.closing.fullCheckEvery, git, incoming })
  if (state.due) return { green: null, due: state, config }
  return { green: greenCheckFor({ code, records, checkCommand: config.commands.checkTask, kind: 'check-task' }), due: null, config }
}

// Is there a green full check of `code` in the run memory of the repository of `cwd`, with the check command of `tree`?
export function checkGreenFor(code, tree, cwd = process.cwd()) {
  const top = gitOut(cwd, 'rev-parse', '--show-toplevel')
  return greenCheckFor({ code, records: readRuns(runsFile(top)).records, checkCommand: checkCommandOf(tree, top) }) !== null
}

const named = green => `${green.kind} ${green.id}${green.scope === undefined ? '' : ` (scope ${green.scope})`}`

// One stderr line per check command or `closing` key of the bar that the merge changes, so the review sees it; '' otherwise.
function barChange(before, after) {
  if (before === null) return ''
  const changes = [
    ...['check', 'checkTask'].map(key => [`commands.${key}`, before.commands[key], after.commands[key], 'the green must be of the new one and the review must accept it']),
    ...['fullCheckEvery', 'testOnly'].map(key => [`closing.${key}`, before.closing[key], after.closing[key], 'the review must accept it']),
  ]
  return changes
    .filter(([, from, to]) => JSON.stringify(from) !== JSON.stringify(to))
    .map(([name, from, to, then]) => `merge-check-guard: this merge changes ${name} from ${JSON.stringify(from)} to ${JSON.stringify(to)}; ${then}\n`)
    .join('')
}

const result = (code, out = '', err = '') => ({ code, out, err })
const refusal = (code, message, next) => result(code, '', `merge-check-guard: ${message}\nnext: ${next}\n`)
// The note goes first: a refusal still ends with its `next:` line.
const withNote = (note, r) => ({ ...r, err: note + r.err })

// `--branch`: → { code, out, err }.
export function checkBranch(branch, cwd = process.cwd()) {
  try {
    const top = gitOut(cwd, 'rev-parse', '--show-toplevel')
    const base = loadConfig(top).baseBranch
    for (const name of [base, branch]) {
      if (!branchExists(name, top)) return refusal(2, `branch ${name} does not exist`, 'check the branch name with git branch --list')
    }
    const merged = mergeTree(base, branch, top)
    if (merged.conflict) return refusal(1, `${branch} does not merge cleanly into ${base}`, `integrate ${base} into the branch, run the check in its worktree and close again`)
    const code = codeHash(merged.tree, top)
    if (code === codeHash(base, top) && !touchesGuards(top, base, merged.tree)) return result(0, `merge-check-guard: ok (merging ${branch} leaves the same code as ${base}; no check needed)\n`)
    const { green, due, config } = judgeMergeCode({ code, tree: merged.tree, base, top })
    const change = barChange(configOf(base, top), config)
    if (!green) {
      return withNote(change, refusal(
        1,
        `${due ? `${dueMessage(due, base)}: ` : ''}no green check on the code that merging ${branch} into ${base} would leave (code ${code.slice(0, 12)})`,
        `integrate ${base} into the branch, run node .coordinacion/scripts/run.mjs ${due || config.commands.checkTask === null ? 'check' : 'check-task'} in its worktree, then close again`,
      ))
    }
    return result(0, `merge-check-guard: ok (${named(green)} of ${green.at} on the code of merging ${branch} into ${base})\n`, change)
  } catch (error) {
    return refusal(2, error.message, 'fix the error above and rerun')
  }
}

// `--index`: → { code, out, err }.
export function checkIndex(cwd = process.cwd()) {
  try {
    const top = gitOut(cwd, 'rev-parse', '--show-toplevel')
    const gitDir = fs.realpathSync(path.resolve(top, gitOut(top, 'rev-parse', '--git-dir')))
    const commonDir = fs.realpathSync(path.resolve(top, gitOut(top, 'rev-parse', '--git-common-dir')))
    if (gitDir !== commonDir) return result(0)
    if (!fs.existsSync(path.join(top, '.coordinacion', 'cuadrilla.json'))) return result(0)
    const head = spawnSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], { cwd: top, encoding: 'utf8' })
    if (head.status !== 0) return result(0)
    const base = loadConfig(top).baseBranch
    if (head.stdout.trim() !== base) return result(0)
    const tree = gitOut(top, 'write-tree')
    const code = codeHash(tree, top)
    const headCode = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: top }).status === 0 ? codeHash('HEAD', top) : null
    if (code === headCode && !touchesGuards(top, '--cached', 'HEAD')) return result(0, `merge-check-guard: ok (this merge leaves the same code as ${base}; no check needed)\n`)
    const { green, due, config } = judgeMergeCode({ code, tree, base: 'HEAD', top })
    const change = barChange(headCode === null ? null : configOf('HEAD', top), config)
    if (!green) {
      return withNote(change, refusal(
        1,
        `merge refused: ${due ? `${dueMessage(due, base)}: ` : ''}no green check on the code this merge would leave on ${base} (code ${code.slice(0, 12)}); a manual merge into ${base} does not skip it, nor does finishing it with git commit`,
        'git merge --abort (or the main tree stays dirty), then close the task with task-close.mjs, which requires that check',
      ))
    }
    return result(0, `merge-check-guard: ok (${named(green)} of ${green.at} on the code of this merge on ${base})\n`, change)
  } catch (error) {
    return refusal(2, error.message, 'fix the error above and rerun')
  }
}

function main(argv) {
  let r
  if (argv.length === 1 && argv[0] === '--index') r = checkIndex()
  else if (argv.length === 2 && argv[0] === '--branch' && argv[1] && !argv[1].startsWith('-')) r = checkBranch(argv[1])
  else r = refusal(2, USAGE, 'pass --branch <branch> or --index')
  process.stdout.write(r.out)
  process.stderr.write(r.err)
  return r.code
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
