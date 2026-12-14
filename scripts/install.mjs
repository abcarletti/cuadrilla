// Installs cuadrilla into a project, or updates it (decisions D3, D3b, D4 and D6 of the 1.0a plan).
//
// It writes into `--project` (the main tree or the `chore/cuadrilla-…` worktree of `init`), but its gates look at the
// main tree: with `--update` it refuses if a milestone is open there or the main tree is off its base branch. It also
// refuses if `--project` is dirty. It then:
//   1. copies every script of `scripts/` and `scripts/lib/` except tests and INSTALL_ONLY to `.coordinacion/scripts/`,
//      and deletes the scripts of REMOVED_SINCE;
//   2. copies `templates/hooks/*` to `.coordinacion/hooks/` and links them (D6): into the project's own hooks with one
//      marked line, or through `core.hooksPath`; with `.husky/` or lefthook it stops (`--skip-hooks` skips this step);
//   3. adds the machine-state files to `.gitignore`;
//      (a new setup takes `--language es|en`, default es: it copies `templates/coordinacion/` or `templates/en/coordinacion/`)
//   4. adds only the missing keys to `cuadrilla.json` and sets `cuadrillaVersion` (a new setup copies
//      `templates/coordinacion/` without filling its gaps);
//   5. if the project has an `AGENTS.md`, adds the method block in the language of `cuadrilla.json` (`agents-md.mjs`);
//   6. with `--opencode`, adds `$schema` and, with `--ui`, the Playwright MCP server to the project's `opencode.json`
//      (created if missing; `opencode.jsonc` or an `opencode.json` that is not JSON is left alone, reported, exit 1);
//   7. writes `.coordinacion/cuadrilla-lock.json` with a sha256 per installed file and, under `managed` (for the record
//      only), the versioned paths outside `.coordinacion/` it has touched (`.gitignore`, own hooks, `AGENTS.md`,
//      `opencode.json`);
//   8. sets `branch.<base>.mergeoptions` to `--no-ff`.
// It writes no permissions: what an executor may not do goes in its own command (D10, D17, `executors-known.mjs`).
// A file edited by hand (its hash differs from the previous lock, or from HASHES_0_6_0 without a lock) is kept and
// reported, and the exit code is 1. Nothing is committed. `--dry-run` prints the plan and writes nothing.
//
// Usage: node scripts/install.mjs --project <dir> [--update] [--dry-run] [--json] [--skip-hooks] [--opencode [--ui]] [--language es|en]
// Exit codes: 0 done, 1 done but some files were kept (edited by hand, or an opencode file it cannot edit), 2 refused
// or usage error.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { METHOD_TEXT, ensureMethodBlock, methodBlock } from './lib/agents-md.mjs'
import { CONFIG_FILE, loadConfig } from './lib/config.mjs'
import { ESTADO, isCodePath, linesAfterMarker, openMilestones, statusEntries } from './lib/evidence.mjs'
import { HOOK_MARKER, HOOK_NAMES, ensureHookLine, shebangShell, unusedHookFolders } from './lib/hooks.mjs'
import { hooksDirOf, isInstallerPath } from './lib/installer-commit.mjs'
import { projectPatch } from './lib/opencode.mjs'
import { GUARDED_PATHS } from './merge-check-guard.mjs'
import {
  HASHES_0_6_0,
  HOOKS_DIR,
  LOCK_FILE,
  SCRIPTS_DIR,
  addGitignoreEntries,
  addMissingKeys,
  compareVersions,
  installableScripts,
  isTouched,
  removedSince,
  sha256,
} from './lib/install-plan.mjs'

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN = path.dirname(SCRIPTS)
const TEMPLATES = path.join(PLUGIN, 'templates')
const USAGE = 'usage: install.mjs --project <dir> [--update] [--dry-run] [--json] [--skip-hooks] [--opencode [--ui]] [--language es|en]'
const OWN_GUARDS = /merge-(?:lock|check)-guard/

class Refusal extends Error {
  constructor(message, next) {
    super(`${message}\nnext: ${next}`)
  }
}

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

function gitOrFail(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`)
  return r.stdout.trim()
}

export const pluginVersion = () => JSON.parse(fs.readFileSync(path.join(PLUGIN, 'package.json'), 'utf8')).version

function parseArgs(argv) {
  const opts = { project: null, update: false, dryRun: false, json: false, skipHooks: false, opencode: false, ui: false, language: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--project') {
      opts.project = argv[++i]
      if (!opts.project || opts.project.startsWith('--')) throw new Refusal('--project needs a directory', USAGE)
    } else if (arg === '--update') opts.update = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--json') opts.json = true
    else if (arg === '--skip-hooks') opts.skipHooks = true
    else if (arg === '--opencode') opts.opencode = true
    else if (arg === '--ui') opts.ui = true
    else if (arg === '--language') {
      opts.language = argv[++i]
      if (!Object.hasOwn(METHOD_TEXT, opts.language)) throw new Refusal(`--language must be ${Object.keys(METHOD_TEXT).join(' or ')}`, USAGE)
    }
    else throw new Refusal(`unknown argument ${arg}`, USAGE)
  }
  if (!opts.project) throw new Refusal('--project is required', USAGE)
  if (opts.update && opts.language !== null) throw new Refusal('--language only applies to a new setup', 'the language comes from .coordinacion/cuadrilla.json')
  if (opts.ui && !opts.opencode) throw new Refusal('--ui needs --opencode (it adds the Playwright MCP server to opencode.json)', USAGE)
  return opts
}

const readText = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))

// The base branch for a new setup: the remote's default branch, else the main tree's current branch.
function defaultBranch(main) {
  const remote = git(main, 'symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD')
  if (remote) return remote.replace(/^origin\//, '')
  return git(main, 'symbolic-ref', '--short', '-q', 'HEAD')
}

// The gates. Returns { top, main, config, from, base } or throws a Refusal; reads only.
function gates(opts, version) {
  const project = path.resolve(opts.project)
  if (!fs.existsSync(project)) throw new Refusal(`${project} does not exist`, 'pass the project folder or its setup worktree with --project')
  const top = git(project, 'rev-parse', '--show-toplevel')
  if (!top) throw new Refusal(`${project} is not inside a git repository`, 'run it on a git repository (git init first)')
  const common = gitOrFail(top, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  const main = path.dirname(fs.realpathSync(common))
  const hasConfig = fs.existsSync(path.join(top, CONFIG_FILE))
  let config = null
  let from = null
  let base
  if (opts.update) {
    if (!hasConfig) throw new Refusal(`${CONFIG_FILE} does not exist in ${top}`, 'run it without --update to set cuadrilla up')
    const configRoot = fs.existsSync(path.join(main, CONFIG_FILE)) ? main : top
    try {
      config = loadConfig(configRoot)
    } catch (error) {
      throw new Refusal(error.message, `fix ${CONFIG_FILE} and rerun`)
    }
    from = config.cuadrillaVersion
    if (compareVersions(from, version) > 0) throw new Refusal(`the project has cuadrilla ${from}, newer than this ${version}`, 'update the cuadrilla plugin first')
    let entries
    try {
      entries = statusEntries(linesAfterMarker(fs.readFileSync(path.join(main, ESTADO), 'utf8'), config.language), config.areas)
    } catch (error) {
      throw new Refusal(`cannot read the milestones of ${ESTADO} in the main tree: ${error.message}`, `fix ${ESTADO} and rerun`)
    }
    const open = openMilestones(entries)
    if (open.length > 0) {
      throw new Refusal(`milestone ${open.join(', ')} is open in ${main}; cuadrilla is never updated with a milestone open`, `close ${open[0]} first with the close-milestone.mjs already installed in the project, then rerun`)
    }
    base = config.baseBranch
    const current = git(main, 'symbolic-ref', '--short', '-q', 'HEAD')
    if (current !== base) throw new Refusal(`the main tree ${main} is on ${current ?? 'a detached HEAD'}, not on the base branch ${base}`, `git -C ${main} switch ${base}, then rerun`)
    if (spawnSync('git', ['merge-base', '--is-ancestor', `refs/heads/${base}`, 'HEAD'], { cwd: top }).status !== 0) {
      throw new Refusal(`${top} does not contain the tip of the base branch ${base}`, `create the update worktree from ${base} (git worktree add -b chore/cuadrilla-update <path> ${base}), then rerun there`)
    }
  } else {
    if (hasConfig) throw new Refusal(`${CONFIG_FILE} already exists in ${top}`, 'rerun with --update')
    base = defaultBranch(main)
  }
  if (git(top, 'status', '--porcelain') !== '') throw new Refusal(`${top} has uncommitted changes`, 'commit or set them aside (not with git stash in a shared repository), then rerun')
  return { top, main, config, from, base }
}

// Where the hooks go (D6). Returns { mode: 'skip'|'own'|'path', dir?, files? } or throws a Refusal; reads only.
function hookPlan(top, skipHooks) {
  if (skipHooks) return { mode: 'skip' }
  const manager = ['.husky', 'lefthook.yml', '.lefthook.yml'].find(f => fs.existsSync(path.join(top, f)))
  if (manager) {
    throw new Refusal(
      `${manager} manages this project's git hooks; cuadrilla does not edit it`,
      'add "node .coordinacion/scripts/hook.mjs <name>" to your hook manager for pre-commit and pre-merge-commit, then rerun with --skip-hooks',
    )
  }
  const hooksPath = git(top, 'config', '--get', 'core.hooksPath') ?? ''
  let dir = null
  if (hooksPath !== '' && path.normalize(hooksPath).replace(/\/$/, '') !== HOOKS_DIR) {
    dir = path.resolve(top, hooksPath)
    const inside = path.relative(top, dir)
    if (inside.startsWith('..') || path.isAbsolute(inside)) {
      throw new Refusal(
        `core.hooksPath points outside the project (${dir}); cuadrilla only edits the project's own hooks`,
        `add "node .coordinacion/scripts/hook.mjs <name>" to ${dir}/pre-commit and pre-merge-commit by hand, then rerun with --skip-hooks`,
      )
    }
  } else if (hooksPath === '') {
    const gitHooks = path.resolve(top, gitOrFail(top, 'rev-parse', '--git-path', 'hooks'))
    const own = fs.existsSync(gitHooks) && fs.readdirSync(gitHooks).some(f => !f.endsWith('.sample') && fs.statSync(path.join(gitHooks, f)).isFile())
    if (own) dir = gitHooks
  }
  if (dir === null) return { mode: 'path', set: hooksPath === '' }
  const files = HOOK_NAMES.map(name => {
    const file = path.join(dir, name)
    const text = readText(file)
    if (text === null) return { name, file, action: 'create' }
    if ((fs.statSync(file).mode & 0o111) === 0) {
      throw new Refusal(`${file} exists but is not executable, so git skips it (disabled on purpose?); cuadrilla does not enable it`, `make it executable yourself (chmod +x ${file}) and rerun, or rerun with --skip-hooks and run hook.mjs ${name} another way`)
    }
    if (text.includes(HOOK_MARKER) || text.includes('.coordinacion/scripts/hook.mjs')) return { name, file, action: 'present', ownGuards: false }
    if (shebangShell(text) === false) {
      throw new Refusal(`${file} is not a shell script (${text.split('\n')[0]}); cuadrilla only edits sh, bash, zsh and dash hooks`, `add "node .coordinacion/scripts/hook.mjs ${name}" to it by hand, then rerun with --skip-hooks`)
    }
    return { name, file, action: 'insert', ownGuards: OWN_GUARDS.test(text) }
  })
  return { mode: 'own', dir, files }
}

// Plans the copy of one file: add, same, replace or keep (edited by hand).
function planCopy(top, rel, content, touched) {
  const dest = path.join(top, rel)
  const hash = sha256(content)
  if (!fs.existsSync(dest)) return { kind: 'add', path: rel, hash, content }
  const current = sha256(fs.readFileSync(dest))
  if (current === hash) return { kind: 'same', path: rel, hash }
  if (touched(current)) return { kind: 'keep', path: rel, hash, current }
  return { kind: 'replace', path: rel, hash, content }
}

// The project's opencode.json for the lead's and the owner's sessions (D17): add, update or keep (never edited).
function opencodeActions(top, ui) {
  if (fs.existsSync(path.join(top, 'opencode.jsonc'))) {
    return [{ kind: 'keep', path: 'opencode.jsonc', reason: 'cuadrilla only edits opencode.json; add "$schema"' + (ui ? ' and mcp.playwright' : '') + ' to it by hand' }]
  }
  const text = readText(path.join(top, 'opencode.json'))
  let current = null
  if (text !== null) {
    try {
      current = JSON.parse(text)
    } catch (error) {
      return [{ kind: 'keep', path: 'opencode.json', reason: `not valid JSON (${error.message}); fix it and rerun` }]
    }
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return [{ kind: 'keep', path: 'opencode.json', reason: 'not a JSON object; fix it and rerun' }]
  }
  const patch = projectPatch(current, { ui })
  if (patch.added.length === 0) return []
  return [{ kind: text === null ? 'add' : 'update', path: 'opencode.json', content: `${JSON.stringify(patch.config, null, 2)}\n`, detail: `add ${patch.added.join(', ')}` }]
}

export function plan(opts) {
  const version = pluginVersion()
  const { top, main, config, from, base } = gates(opts, version)
  const hooks = hookPlan(top, opts.skipHooks)
  const lockText = readText(path.join(top, LOCK_FILE))
  let lock = null
  if (lockText !== null) {
    try {
      lock = JSON.parse(lockText)
    } catch (error) {
      throw new Refusal(`${LOCK_FILE} is not valid JSON: ${error.message}`, `fix or delete ${LOCK_FILE} and rerun`)
    }
  }
  const actions = []
  const warnings = []

  // A new setup: `.coordinacion/` from the templates of the chosen language, only the files that are missing.
  const language = opts.language ?? 'es'
  if (!opts.update) {
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
    const source = path.join(TEMPLATES, ...(language === 'en' ? ['en'] : []), 'coordinacion')
    for (const file of walk(source).sort()) {
      const rel = path.join('.coordinacion', path.relative(source, file))
      if (rel === CONFIG_FILE || fs.existsSync(path.join(top, rel))) continue
      actions.push({ kind: 'add', path: rel, content: fs.readFileSync(file), template: true })
    }
  }

  for (const rel of installableScripts(SCRIPTS)) {
    const target = `${SCRIPTS_DIR}/${rel}`
    actions.push(planCopy(top, target, fs.readFileSync(path.join(SCRIPTS, rel)), hash => isTouched(rel, hash, lock)))
  }
  // A script a later version stopped shipping goes only if it is exactly what a published version installed.
  for (const rel of opts.update ? removedSince(from) : []) {
    const target = `${SCRIPTS_DIR}/${rel}`
    if (!fs.existsSync(path.join(top, target))) continue
    const hash = sha256(fs.readFileSync(path.join(top, target)))
    if (hash === HASHES_0_6_0[rel] || hash === lock?.files?.[target]) actions.push({ kind: 'remove', path: target })
    else actions.push({ kind: 'keep', path: target, hash, reason: 'no longer shipped, and its content matches no published version' })
  }
  if (hooks.mode !== 'skip') {
    for (const name of HOOK_NAMES) {
      const target = `${HOOKS_DIR}/${name}`
      actions.push({ ...planCopy(top, target, fs.readFileSync(path.join(TEMPLATES, 'hooks', name)), hash => lock?.files?.[target] !== hash), mode: 0o755 })
    }
  }

  // cuadrilla.json: the existing file (update) or the template (new setup).
  const configFile = path.join(top, CONFIG_FILE)
  const configSource = opts.update ? readJson(configFile) : readJson(path.join(TEMPLATES, ...(language === 'en' ? ['en'] : []), 'coordinacion', 'cuadrilla.json'))
  const keys = addMissingKeys(configSource, version)
  if (keys.changed || !opts.update) {
    actions.push({ kind: opts.update ? 'update' : 'add', path: CONFIG_FILE, content: `${JSON.stringify(keys.config, null, 2)}\n`, detail: [keys.added.length ? `add ${keys.added.join(', ')}` : null, `cuadrillaVersion ${from ?? 'new'} -> ${version}`].filter(Boolean).join('; ') })
  }

  const isIgnored = probe => spawnSync('git', ['check-ignore', '-q', '--no-index', probe], { cwd: top }).status === 0
  const gitignore = addGitignoreEntries(readText(path.join(top, '.gitignore')) ?? '', { isIgnored })
  if (gitignore.added.length) actions.push({ kind: 'update', path: '.gitignore', content: gitignore.text, detail: `add ${gitignore.added.join(', ')}` })

  // AGENTS.md points to the method, in the project's language; the installer never creates it.
  const agentsText = readText(path.join(top, 'AGENTS.md'))
  if (agentsText !== null) {
    const blockLanguage = Object.hasOwn(METHOD_TEXT, keys.config.language) ? keys.config.language : 'es'
    const agents = ensureMethodBlock(agentsText, methodBlock(blockLanguage))
    if (agents.changed) actions.push({ kind: 'update', path: 'AGENTS.md', content: agents.text, detail: `add the method block (${blockLanguage})` })
  }
  if (opts.opencode) actions.push(...opencodeActions(top, opts.ui))

  // The project's own hooks get the cuadrilla line.
  if (hooks.mode === 'own') {
    for (const h of hooks.files) {
      if (h.action !== 'present') actions.push({ kind: 'hook', path: path.relative(top, h.file).startsWith('..') ? h.file : path.relative(top, h.file), name: h.name, file: h.file, detail: h.action === 'create' ? 'create with the cuadrilla line' : 'insert the cuadrilla line after the shebang' })
      if (h.ownGuards) warnings.push(`${h.file} already calls its own merge-lock-guard or merge-check-guard: remove those calls and those scripts in the first task of the next milestone, not in this update: anything that needs a code change outside .coordinacion/ and docs/ goes in that task (docs/migration-0.6-to-1.0.md)`)
    }
  }
  // What this install changes, and among it the versioned paths outside `.coordinacion/`: `managed` in the lock, kept
  // across updates for the record. It is informative only: the exemption of D11 never reads it, and an inherited entry
  // outside the installer's fixed paths is dropped.
  const changed = actions.filter(a => !['same', 'keep'].includes(a.kind) && !path.isAbsolute(a.path) && !a.path.startsWith('.git/')).map(a => a.path)
  const hooksDir = hooksDirOf(top, git(top, 'config', '--get', 'core.hooksPath'))
  const managed = [...new Set([...(Array.isArray(lock?.managed) ? lock.managed : []), ...changed])].filter(p => typeof p === 'string' && isInstallerPath(p, hooksDir)).sort()

  // The lock: what this version installed, and under `kept` each file left as it was, with its hash and the reason.
  const files = {}
  const kept = {}
  for (const a of actions) {
    if (!a.path.startsWith(`${SCRIPTS_DIR}/`) && !a.path.startsWith(`${HOOKS_DIR}/`)) continue
    if (a.kind === 'keep') kept[a.path] = { hash: a.current ?? a.hash, reason: a.reason ?? 'edited by hand: differs from what cuadrilla installed' }
    else if (a.kind !== 'remove') files[a.path] = a.hash
  }
  for (const [p, h] of Object.entries(lock?.files ?? {})) {
    if (!(p in files) && opts.skipHooks && p.startsWith(`${HOOKS_DIR}/`)) files[p] = h
  }
  const sortedFiles = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
  const lockData = { version, files: sortedFiles, ...(Object.keys(kept).length ? { kept: Object.fromEntries(Object.entries(kept).sort(([a], [b]) => a.localeCompare(b))) } : {}), ...(managed.length ? { managed } : {}) }
  const lockContent = `${JSON.stringify(lockData, null, 2)}\n`
  if (lockContent !== lockText) actions.push({ kind: lockText === null ? 'add' : 'update', path: LOCK_FILE, content: lockContent, detail: `${Object.keys(sortedFiles).length} files` })

  // Git configuration (shared by every worktree of the repository).
  const gitConfig = []
  if (hooks.mode === 'path' && hooks.set) {
    gitConfig.push({ key: 'core.hooksPath', value: HOOKS_DIR })
  }
  for (const dir of unusedHookFolders(top, git(top, 'config', '--get', 'core.hooksPath') ?? '')) {
    warnings.push(`${dir}/ holds git hooks but core.hooksPath does not point to it, so they do not run: point core.hooksPath to it before installing, or drop it`)
  }
  if (hooks.mode === 'skip') warnings.push('hooks skipped (--skip-hooks): make sure your hook manager runs node .coordinacion/scripts/hook.mjs pre-commit and pre-merge-commit')
  if (base) {
    const current = git(top, 'config', '--get', `branch.${base}.mergeoptions`) ?? ''
    if (!current.split(/\s+/).includes('--no-ff')) gitConfig.push({ key: `branch.${base}.mergeoptions`, value: `${current} --no-ff`.trim() })
    if (current.split(/\s+/).includes('--ff-only')) warnings.push(`branch.${base}.mergeoptions has --ff-only, which contradicts --no-ff`)
  } else warnings.push('no base branch found: set branch.<base>.mergeoptions to --no-ff by hand')
  // The merge guard counts as code everything outside `.coordinacion/` and `docs/`, and needs a check also when a merge
  // touches GUARDED_PATHS (then the base's green check is enough, the code hash being the same).
  const code = changed.filter(isCodePath)
  const guarded = changed.filter(p => GUARDED_PATHS.some(g => p === g || p.startsWith(`${g}/`)))
  if (code.length) warnings.push(`this changes code for the merge guard (${code.join(', ')}): run node .coordinacion/scripts/run.mjs check in ${top} before merging it`)
  else if (guarded.length) warnings.push(`this changes the guards: the merge needs a green run.mjs check, and one on the base's code counts`)

  return { version, from, mode: opts.update ? 'update' : 'new', dryRun: opts.dryRun, project: top, mainTree: main, baseBranch: base ?? null, actions, gitConfig, warnings }
}

export function apply(p) {
  const top = p.project
  for (const a of p.actions) {
    const dest = path.isAbsolute(a.path) ? a.path : path.join(top, a.path)
    if (a.kind === 'add' || a.kind === 'replace' || a.kind === 'update') {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.writeFileSync(dest, a.content)
      if (a.mode) fs.chmodSync(dest, a.mode)
    } else if (a.kind === 'remove') fs.rmSync(dest)
    else if (a.kind === 'hook') ensureHookLine(a.file, a.name)
  }
  for (const { key, value } of p.gitConfig) gitOrFail(top, 'config', key, value)
}

function summary(p, kept) {
  const lines = [`install: ${p.mode === 'update' ? `update of ${p.project} from ${p.from} to ${p.version}` : `new setup of cuadrilla ${p.version} in ${p.project}`}${p.dryRun ? ' (dry run: nothing written)' : ''}`]
  const shown = p.actions.filter(a => a.kind !== 'same')
  const same = p.actions.length - shown.length
  for (const a of shown) lines.push(`  ${a.kind.padEnd(8)}${a.path}${a.detail ? ` (${a.detail})` : ''}${a.kind === 'keep' ? ` (${a.reason ?? 'edited by hand'}: not overwritten)` : ''}`)
  if (same) lines.push(`  same    ${same} files already up to date`)
  for (const { key, value } of p.gitConfig) lines.push(`  git     config ${key} ${value}`)
  for (const w of p.warnings) lines.push(`  warning ${w}`)
  const opencode = kept.filter(p => p.startsWith('opencode.json'))
  if (kept.length > opencode.length) lines.push(`next: compare each kept file with ${SCRIPTS}/ and either merge your change upstream or delete the file and rerun`)
  if (opencode.length) lines.push(`next: fix ${opencode.join(', ')} as the keep line says, then rerun with --opencode`)
  return `${lines.join('\n')}\n`
}

function main(argv) {
  let opts = { json: argv.includes('--json') }
  try {
    opts = parseArgs(argv)
    const p = plan(opts)
    if (!opts.dryRun) apply(p)
    const kept = p.actions.filter(a => a.kind === 'keep').map(a => a.path)
    const code = kept.length ? 1 : 0
    if (opts.json) {
      const actions = p.actions.map(({ content, file, ...rest }) => rest)
      process.stdout.write(`${JSON.stringify({ ...p, actions, kept, code }, null, 2)}\n`)
    } else process.stdout.write(summary(p, kept))
    return code
  } catch (error) {
    const message = error instanceof Refusal ? error.message : `${error.message}\nnext: fix the error above and rerun`
    if (opts.json) process.stdout.write(`${JSON.stringify({ code: 2, error: message }, null, 2)}\n`)
    process.stderr.write(`install: ${message}\n`)
    return 2
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
