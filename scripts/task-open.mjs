// Creates the worktree and the branch of a task, always in the same place: `.cuadrilla/worktrees/<branch>` inside the
// main tree, with the slashes of the branch as dashes. Runs from any tree of the repository.
//
// Usage: node .coordinacion/scripts/task-open.mjs --branch <branch> [--base <ref>]
//   --base: where a new branch starts (`baseBranch` of cuadrilla.json by default). A branch that already exists is
//   checked out as it is.
//
// `.cuadrilla/` ignores itself (a `.gitignore` with `*` inside), so the main tree stays clean for the guards. Then
// `commands.worktreeSetup` runs in the new worktree, if set: dependencies have to be installed there, because a worktree
// inside the project without its own `node_modules` silently resolves the main tree's. The path is the last line of stdout.
// Exit codes: 0 done; 1 the setup command failed (the worktree stays); 2 usage, configuration or state.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONFIG_FILE, loadConfig } from './lib/config.mjs'
import { WORKTREES_DIR, ensureMachineDir } from './lib/machine-dir.mjs'

const NAME = 'task-open'

class Refusal extends Error {
  constructor(message, next, code = 2) {
    super(message)
    Object.assign(this, { next, code })
  }
}

const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' })

function parse(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 2) {
    const key = { '--branch': 'branch', '--base': 'base' }[argv[i]]
    if (!key || !argv[i + 1]) throw new Refusal(`usage: ${NAME}.mjs --branch <branch> [--base <ref>]`, 'pass --branch <branch>')
    out[key] = argv[i + 1]
  }
  if (!out.branch) throw new Refusal(`usage: ${NAME}.mjs --branch <branch> [--base <ref>]`, 'pass --branch <branch>')
  return out
}

function open(argv) {
  const { branch, base } = parse(argv)
  const list = git(process.cwd(), 'worktree', 'list', '--porcelain')
  if (list.status !== 0) throw new Refusal('not inside a git repository', 'run it from the project')
  const main = list.stdout.split('\n')[0].replace(/^worktree /, '')
  if (branch.startsWith('-') || git(main, 'check-ref-format', '--branch', branch).status !== 0) throw new Refusal(`${branch} is not a valid branch name`, 'use feat|fix|chore|docs/<milestone>-<short-task>')

  // A first setup has no cuadrilla.json yet: then --base is needed.
  let config = null
  if (fs.existsSync(path.join(main, CONFIG_FILE))) {
    try {
      config = loadConfig(main)
    } catch (error) {
      throw new Refusal(error.message, `fix ${CONFIG_FILE} and rerun`)
    }
  }
  const start = base ?? config?.baseBranch
  if (!start) throw new Refusal(`there is no ${CONFIG_FILE} to read the base branch from`, 'pass --base <ref>')

  const dir = path.join(main, WORKTREES_DIR, branch.replaceAll('/', '-'))
  if (fs.existsSync(dir)) throw new Refusal(`${dir} already exists`, 'work in it if it is this task, or remove it with git worktree remove')
  const exists = git(main, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`).status === 0
  if (!exists && git(main, 'rev-parse', '--verify', '--quiet', `${start}^{commit}`).status !== 0) throw new Refusal(`${start} is not a commit of this repository`, 'pass --base <ref> with an existing branch or commit')

  ensureMachineDir(main)
  const added = git(main, 'worktree', 'add', ...(exists ? [dir, branch] : ['-b', branch, dir, start]))
  if (added.status !== 0) throw new Refusal(`git worktree add failed: ${added.stderr.trim()}`, 'fix what git says and rerun')
  console.error(`${NAME}: ${branch} (${exists ? 'existing branch' : `new, from ${start}`})`)

  const setup = config?.commands.worktreeSetup ?? null
  if (setup !== null) {
    console.error(`${NAME}: ${setup}`)
    // Its output goes to stderr, so that stdout is only the path.
    const result = spawnSync('sh', ['-c', setup], { cwd: dir, stdio: ['ignore', 2, 2] })
    if (result.status !== 0) throw new Refusal(`commands.worktreeSetup failed in ${dir}`, `fix the environment and run it again there: ${setup}`, 1)
  } else if (fs.existsSync(path.join(dir, 'package.json')) && !fs.existsSync(path.join(dir, 'node_modules'))) {
    console.error(`${NAME}: no node_modules here, so Node would resolve the ones of the main tree\nnext: install the dependencies in the worktree, or set commands.worktreeSetup in ${CONFIG_FILE}`)
  }
  console.log(dir)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    open(process.argv.slice(2))
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    console.error(`${NAME}: ${error.message}\nnext: ${error.next}`)
    process.exitCode = error.code
  }
}
