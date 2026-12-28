// Takes cuadrilla out of a project: the reverse of install.mjs. It runs on the main tree, on the base branch, clean and
// with no milestone open. Its two rules: a tracked file goes only if it is exactly what the installer wrote (its hash in
// `cuadrilla-lock.json`, or in HASHES_0_6_0 without a lock), so git can bring it back; and what the project wrote stays.
//   1. deletes the scripts and hooks of the lock, the lock and `cuadrilla.json` (with it the method would still apply);
//   2. takes the marked line out of the project's own hooks, and deletes a hook that held nothing else;
//   3. takes the method block out of `AGENTS.md`, and out of `.gitignore` the entries with nothing left on disk;
//   4. unsets `core.hooksPath` if it is cuadrilla's, and `branch.<base>.mergeoptions` if it is just `--no-ff`.
// It keeps and names the records of `.coordinacion/`, the machine state (`.cuadrilla/`, the run memory, the briefs), what
// was edited by hand, and every line outside `.coordinacion/` that still calls a deleted script. Nothing is committed.
//
// Usage: node scripts/uninstall.mjs --project <dir> [--dry-run] [--json]
// Exit codes: 0 done, 1 done but something of cuadrilla was kept because it was edited, 2 refused or usage error.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { METHOD_BEGIN, METHOD_END, removeMethodBlock } from './lib/agents-md.mjs'
import { CONFIG_FILE, loadConfig } from './lib/config.mjs'
import { ESTADO, linesAfterMarker, openMilestones, statusEntries } from './lib/evidence.mjs'
import { HOOK_NAMES, callsScripts, removeHookLine } from './lib/hooks.mjs'
import { GITIGNORE_ENTRIES, HASHES_0_6_0, HOOKS_DIR, LOCK_FILE, SCRIPTS_DIR, sha256 } from './lib/install-plan.mjs'

const USAGE = 'usage: uninstall.mjs --project <dir> [--dry-run] [--json]'

class Refusal extends Error {
  constructor(message, next) {
    super(`${message}\nnext: ${next}`)
  }
}

const run = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
function git(cwd, ...args) {
  const r = run(cwd, ...args)
  return r.status === 0 ? r.stdout.trim() : null
}

function parseArgs(argv) {
  const opts = { project: null, dryRun: false, json: false }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project') {
      opts.project = argv[++i]
      if (!opts.project || opts.project.startsWith('--')) throw new Refusal('--project needs a directory', USAGE)
    } else if (argv[i] === '--dry-run') opts.dryRun = true
    else if (argv[i] === '--json') opts.json = true
    else throw new Refusal(`unknown argument ${argv[i]}`, USAGE)
  }
  if (!opts.project) throw new Refusal('--project is required', USAGE)
  return opts
}

const readText = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)

// The gates. Returns { top, common, base, lock } or throws a Refusal; reads only.
function gates(opts) {
  const project = path.resolve(opts.project)
  if (!fs.existsSync(project)) throw new Refusal(`${project} does not exist`, 'pass the project folder with --project')
  const top = git(project, 'rev-parse', '--show-toplevel')
  if (!top) throw new Refusal(`${project} is not inside a git repository`, 'pass the project folder with --project')
  const common = fs.realpathSync(git(top, 'rev-parse', '--path-format=absolute', '--git-common-dir'))
  if (fs.realpathSync(git(top, 'rev-parse', '--path-format=absolute', '--git-dir')) !== common) {
    throw new Refusal(`${top} is a worktree; the hooks and the git configuration belong to the main tree`, `rerun with --project ${path.dirname(common)}`)
  }
  const hasConfig = fs.existsSync(path.join(top, CONFIG_FILE))
  const lockText = readText(path.join(top, LOCK_FILE))
  if (!hasConfig && lockText === null) throw new Refusal(`cuadrilla is not installed in ${top}`, 'nothing to do')
  let lock = null
  if (lockText !== null) {
    try {
      lock = JSON.parse(lockText)
    } catch (error) {
      throw new Refusal(`${LOCK_FILE} is not valid JSON: ${error.message}`, `restore ${LOCK_FILE} from git and rerun`)
    }
  }
  let base = null
  if (hasConfig) {
    let open
    try {
      const config = loadConfig(top)
      base = config.baseBranch
      open = openMilestones(statusEntries(linesAfterMarker(fs.readFileSync(path.join(top, ESTADO), 'utf8'), config.language), config.areas))
    } catch (error) {
      throw new Refusal(`cannot tell whether a milestone is open: ${error.message}`, `fix ${CONFIG_FILE} or ${ESTADO} and rerun`)
    }
    if (open.length > 0) throw new Refusal(`milestone ${open.join(', ')} is open`, `close ${open[0]} first with close-milestone.mjs, then rerun`)
    const current = git(top, 'symbolic-ref', '--short', '-q', 'HEAD')
    if (current !== base) throw new Refusal(`${top} is on ${current ?? 'a detached HEAD'}, not on the base branch ${base}`, `git -C ${top} switch ${base}, then rerun`)
  }
  if (git(top, 'status', '--porcelain') !== '') throw new Refusal(`${top} has uncommitted changes`, 'commit or set them aside, then rerun')
  return { top, common, base, lock }
}

const hookFiles = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => !f.endsWith('.sample') && fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.isFile()) : [])

// Is the content the installer's, also when git checked it out with CRLF?
const isInstalled = (content, hash) => sha256(content) === hash || sha256(Buffer.from(content.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')) === hash

// What to do and what stays. Reads only.
export function plan(opts) {
  const { top, common, base, lock } = gates(opts)
  const actions = []
  const kept = []
  const tracked = new Set((run(top, 'ls-files', '-z').stdout ?? '').split('\0'))

  const installed = lock?.files ?? Object.fromEntries(Object.entries(HASHES_0_6_0).map(([rel, hash]) => [`${SCRIPTS_DIR}/${rel}`, hash]))
  const ours = p => (p.startsWith(`${SCRIPTS_DIR}/`) || p.startsWith(`${HOOKS_DIR}/`)) && !p.split('/').includes('..')
  for (const [file, hash] of Object.entries(installed).filter(([p]) => ours(p)).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const full = path.join(top, file)
    const stat = fs.lstatSync(full, { throwIfNoEntry: false })
    if (!stat) continue
    if (!stat.isFile() || !isInstalled(fs.readFileSync(full), hash)) kept.push({ path: file, reason: 'edited by hand: differs from what cuadrilla installed; a script no longer works without the rest' })
    else if (!tracked.has(file)) kept.push({ path: file, reason: 'not in git, so it could not be brought back' })
    else actions.push({ kind: 'delete', path: file })
  }
  for (const file of Object.keys(lock?.kept ?? {}).filter(ours)) {
    if (fs.existsSync(path.join(top, file)) && !kept.some(k => k.path === file)) kept.push({ path: file, reason: 'edited by hand before; a script no longer works without the rest' })
  }
  const known = new Set([...actions, ...kept].map(x => x.path))
  const others = [SCRIPTS_DIR, `${SCRIPTS_DIR}/lib`].flatMap(dir => hookFiles(path.join(top, dir)).map(f => `${dir}/${f}`)).filter(f => !known.has(f))

  const hooksPath = git(top, 'config', '--get', 'core.hooksPath') ?? ''
  const cuadrillaHooks = hooksPath !== '' && path.resolve(top, hooksPath) === path.join(top, HOOKS_DIR)
  if (cuadrillaHooks) {
    if (git(top, 'config', '--local', '--get', 'core.hooksPath') === null) throw new Refusal(`core.hooksPath is ${hooksPath} in the git configuration of the user or the machine, not of this repository`, 'unset it there (git config --show-origin --get core.hooksPath says where) and rerun')
    const own = hookFiles(path.join(top, HOOKS_DIR)).filter(name => !HOOK_NAMES.includes(name))
    if (own.length > 0) throw new Refusal(`${HOOKS_DIR} also holds hooks of the project (${own.join(', ')}), which would stop running`, 'move them to a folder of the project, or delete them, commit, and rerun')
  }
  // Every hook that may run afterwards. Read as latin1, which gives back every byte it does not touch.
  const gitHooks = path.join(common, 'hooks')
  const active = cuadrillaHooks ? gitHooks : path.resolve(top, git(top, 'rev-parse', '--git-path', 'hooks'))
  const outside = active !== gitHooks && path.relative(top, active).startsWith('..')
  const files = hookFiles(active).map(name => path.join(active, name))
  files.push(...hookFiles(path.join(top, '.husky')).map(name => path.join(top, '.husky', name)), ...['lefthook', '.lefthook'].flatMap(f => ['yml', 'yaml', 'toml', 'json'].map(e => path.join(top, `${f}.${e}`))).filter(f => fs.existsSync(f)))
  const byHand = []
  for (const file of new Set(files)) {
    const text = fs.readFileSync(file, 'latin1')
    if (!callsScripts(text)) continue
    const shown = path.relative(top, file).startsWith('..') ? file : path.relative(top, file)
    const name = path.basename(file)
    const after = path.dirname(file) === active && !outside && HOOK_NAMES.includes(name) ? removeHookLine(text, name) : null
    if (after === null || callsScripts(after)) byHand.push(shown)
    else if (after === '') actions.push({ kind: 'delete', path: shown })
    else actions.push({ kind: 'edit', path: shown, content: Buffer.from(after, 'latin1'), detail: 'take out the cuadrilla line' })
  }
  // Without the scripts such a hook may fail on every commit, also the one that records this change.
  if (byHand.length > 0) throw new Refusal(`${byHand.join(' and ')} ${byHand.length > 1 ? 'call' : 'calls'} cuadrilla's scripts in a way the installer did not write, and may fail on every commit without them`, 'take the calls to .coordinacion/scripts/ out by hand, commit, and rerun')

  const agents = readText(path.join(top, 'AGENTS.md'))
  if (agents !== null && (agents.includes(METHOD_BEGIN) || agents.includes(METHOD_END))) {
    const after = removeMethodBlock(agents)
    if (after === null) kept.push({ path: 'AGENTS.md', reason: 'the method block was edited: take it out by hand' })
    else actions.push({ kind: 'edit', path: 'AGENTS.md', content: after, detail: 'take out the method block' })
  }
  const ignore = readText(path.join(top, '.gitignore'))
  const left = GITIGNORE_ENTRIES.filter(e => fs.existsSync(path.join(top, e)))
  if (ignore !== null) {
    const gone = ignore.split('\n').filter(l => GITIGNORE_ENTRIES.includes(l) && !left.includes(l))
    if (gone.length > 0) actions.push({ kind: 'edit', path: '.gitignore', content: ignore.split('\n').filter(l => !gone.includes(l)).join('\n'), detail: `take out ${gone.join(', ')}` })
  }

  if (fs.existsSync(path.join(top, CONFIG_FILE))) {
    if (lock === null && kept.length > 0) kept.push({ path: CONFIG_FILE, reason: 'goes last, once nothing else is kept' })
    else if (tracked.has(CONFIG_FILE)) actions.push({ kind: 'delete', path: CONFIG_FILE })
    else kept.push({ path: CONFIG_FILE, reason: 'not in git, so it could not be brought back; the method applies while it exists' })
  }
  // With something kept, the lock stays: it is what a rerun compares with.
  if (lock !== null && kept.length === 0) {
    if (tracked.has(LOCK_FILE)) actions.push({ kind: 'delete', path: LOCK_FILE })
    else kept.push({ path: LOCK_FILE, reason: 'not in git, so it could not be brought back' })
  }

  const gitConfig = []
  if (cuadrillaHooks) gitConfig.push({ key: 'core.hooksPath', value: hooksPath })
  if (base !== null && git(top, 'config', '--local', '--get', `branch.${base}.mergeoptions`) === '--no-ff') gitConfig.push({ key: `branch.${base}.mergeoptions`, value: '--no-ff' })

  // Lines that call a script about to go: the check of the project may be one of them. Prose is the project's to tidy.
  const calls = (run(top, 'grep', '-nI', '-F', '-e', '.coordinacion/scripts', '-e', '.coordinacion/hooks', '--', '.', ':!.coordinacion', ':!docs', ':!AGENTS.md').stdout ?? '').split('\n').filter(Boolean)
    .map(l => /^(.*?):(\d+):/.exec(l)).filter(m => m && !actions.some(a => a.path === m[1])).map(m => [m[1], m[2]])
  const callers = {}
  for (const [file, line] of calls) (callers[file] ??= []).push(Number(line))
  const state = [...left, ...(fs.existsSync(path.join(common, 'cuadrilla')) ? [path.join(common, 'cuadrilla')] : [])]
  const worktrees = (git(top, 'worktree', 'list', '--porcelain') ?? '').split('\n').filter(l => l.startsWith('worktree ')).map(l => l.slice('worktree '.length)).filter(w => w !== top)
  return { project: top, dryRun: opts.dryRun, actions, gitConfig, kept, others, callers, state, worktrees, opencode: Boolean(lock?.managed?.includes?.('opencode.json')) }
}

export function apply(p) {
  for (const { key, value } of p.gitConfig) {
    const r = run(p.project, 'config', '--local', '--unset', key)
    if (r.status !== 0) throw new Error(`git config --unset ${key} (${value}): ${r.stderr.trim() || 'not set in this repository'}`)
  }
  for (const a of p.actions) {
    const file = path.resolve(p.project, a.path)
    if (a.kind === 'delete') fs.unlinkSync(file)
    else fs.writeFileSync(file, a.content)
  }
  // Only folders that ended up empty: rmdir refuses the others.
  for (const dir of [`${SCRIPTS_DIR}/lib`, SCRIPTS_DIR, HOOKS_DIR, '.coordinacion']) {
    try {
      fs.rmdirSync(path.join(p.project, dir))
    } catch {
      // not empty, or already gone
    }
  }
}

function summary(p) {
  const lines = [`uninstall: cuadrilla out of ${p.project}${p.dryRun ? ' (dry run: nothing written)' : ''}`]
  for (const a of p.actions) lines.push(`  ${a.kind.padEnd(8)}${a.path}${a.detail ? ` (${a.detail})` : ''}`)
  for (const { key, value } of p.gitConfig) lines.push(`  git     config --unset ${key} (was ${value})`)
  for (const k of p.kept) lines.push(`  keep    ${k.path} (${k.reason})`)
  for (const f of p.others) lines.push(`  keep    ${f} (not a file this install recorded)`)
  lines.push('  keep    the records of .coordinacion/ (estado.md, decisiones.md, evidence, audits): they are the project\'s')
  for (const s of p.state) lines.push(`  keep    ${s} (state of this machine; delete it yourself if you no longer want it)`)
  for (const w of p.worktrees) lines.push(`  warning the worktree ${w} is still there, and its branch still has cuadrilla`)
  for (const [file, at] of Object.entries(p.callers)) lines.push(`  warning ${file} still names cuadrilla's scripts (line ${at.join(', ')}): change it, or those commands fail`)
  if (p.opencode) lines.push('  warning opencode.json keeps what cuadrilla added ("$schema", maybe mcp.playwright): it works without cuadrilla')
  if (p.kept.length > 0) lines.push('next: delete by hand what you do not want of the kept files, commit, and rerun')
  else if (p.dryRun) lines.push('next: rerun without --dry-run')
  else lines.push('next: fix the warnings, run the project\'s own check, look at git diff and commit')
  return `${lines.join('\n')}\n`
}

function main(argv) {
  const json = argv.includes('--json')
  try {
    const p = plan(parseArgs(argv))
    if (!p.dryRun) apply(p)
    const code = p.kept.length > 0 ? 1 : 0
    if (json) process.stdout.write(`${JSON.stringify({ ...p, actions: p.actions.map(({ content, ...rest }) => rest), code }, null, 2)}\n`)
    else process.stdout.write(summary(p))
    return code
  } catch (error) {
    const message = error instanceof Refusal ? error.message : `${error.message}\nnext: fix the error above, bring back what was already changed with git restore . and rerun`
    if (json) process.stdout.write(`${JSON.stringify({ code: 2, error: message }, null, 2)}\n`)
    process.stderr.write(`uninstall: ${message}\n`)
    return 2
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
