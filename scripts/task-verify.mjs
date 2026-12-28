// End-of-session check done in git, not on a message: before believing a `DONE` received by message, run
// `node .coordinacion/scripts/task-verify.mjs --branch <branch> --base <sha>`. It checks that the branch exists, has
// commits over <base>, has a non-empty diff against <base> and that its worktree (if any) is clean. When it passes, it
// prints as `notice:` lines what the reviewer must judge: conflicts with the base branch, changed configuration of
// linters, types or tests, new suppressions, and documents that name a removed file. A notice does not change the exit code.
// With `--quick` (a quick change, that the lead wrote without a plan) it also fails when the branch touches login,
// permissions, security, money, the data schema, contracts, environment files, dependencies, CI, the configuration of a check or
// the guards (`lib/quick.mjs`). It looks at the whole branch since `baseBranch`, whatever `--base` says.
// Exit: 0 ok, 1 something is missing (listed on stderr), 2 wrong usage.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { branchNotices, changedFiles } from './lib/branch-notices.mjs'
import { loadConfig } from './lib/config.mjs'
import { quickProblems } from './lib/quick.mjs'

const USAGE = 'usage: task-verify.mjs --branch <branch> --base <sha> [--quick]'

const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

// → list of problems (empty means the session really ended with work in git).
export function verifyBranch(cwd, branch, base) {
  const problems = []
  try {
    git(cwd, ['rev-parse', '--git-dir'])
  } catch {
    throw new Error('not inside a git repository')
  }
  try {
    git(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
  } catch {
    return [`branch ${branch} does not exist`]
  }
  try {
    git(cwd, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`])
  } catch {
    throw new Error(`base ${base} is not a commit`)
  }
  if (Number(git(cwd, ['rev-list', '--count', `${base}..${branch}`]).trim()) === 0) problems.push(`${branch} has no commits over ${base}`)
  if (git(cwd, ['diff', '--name-only', `${base}...${branch}`]).trim() === '') problems.push(`the diff of ${branch} against ${base} is empty`)
  const blocks = git(cwd, ['worktree', 'list', '--porcelain']).split('\n\n')
  for (const block of blocks) {
    const lines = block.split('\n')
    const wtPath = lines.find(l => l.startsWith('worktree '))?.slice(9)
    if (wtPath && lines.includes(`branch refs/heads/${branch}`) && fs.existsSync(wtPath)) {
      if (git(wtPath, ['status', '--porcelain']).trim() !== '') problems.push(`the worktree of ${branch} (${wtPath}) is not clean`)
    }
  }
  return problems
}

// The base branch of the project, or null where there is no valid `cuadrilla.json`.
function baseBranchOf(cwd) {
  try {
    return loadConfig(git(cwd, ['rev-parse', '--show-toplevel']).trim()).baseBranch
  } catch {
    return null
  }
}

// Where the branch leaves the base branch: a later `--base` would hide its first commits. Without one, `--base`.
function branchStart(cwd, { branch, base, baseBranch }) {
  if (baseBranch === null) return base
  try {
    return git(cwd, ['merge-base', `refs/heads/${baseBranch}`, `refs/heads/${branch}`]).trim()
  } catch {
    return base
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter(a => a !== '--quick')
  const quick = args.length < process.argv.length - 2
  const opts = {}
  for (let i = 0; i < args.length; i += 2) {
    if (!['--branch', '--base'].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) {
      console.error(USAGE)
      process.exit(2)
    }
    opts[args[i].slice(2)] = args[i + 1]
  }
  if (!opts.branch || !opts.base) {
    console.error(USAGE)
    process.exit(2)
  }
  try {
    const problems = verifyBranch(process.cwd(), opts.branch, opts.base)
    const options = { branch: opts.branch, base: opts.base, baseBranch: baseBranchOf(process.cwd()) }
    const sensitive = quick && problems.length === 0 ? quickProblems(changedFiles(process.cwd(), { ...options, base: branchStart(process.cwd(), options) })) : []
    problems.push(...sensitive)
    for (const p of problems) console.error(`task-verify: ${p}`)
    if (sensitive.length > 0) console.error('next: leave the quick lane: plan it as an ordinary task of the milestone')
    if (problems.length === 0) {
      const notices = branchNotices(process.cwd(), options)
      for (const n of notices) console.log(`notice: ${n}`)
    }
    process.exitCode = problems.length > 0 ? 1 : 0
  } catch (error) {
    console.error(`task-verify: ${error.message}`)
    process.exitCode = 2
  }
}
