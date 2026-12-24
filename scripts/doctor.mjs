// Checks that this machine and a project are ready for cuadrilla. Reads only; never writes.
//
// Each check is ok, warn or fail, with a `next:` for anything that is not ok: Node >= 22; git; a valid
// `cuadrilla.json`; the installed version against this cuadrilla; the hooks present, linked and executable (git skips
// a hook that is not executable without a word); guards edited by hand (against `cuadrilla-lock.json`); the executor
// registry, present, with no executor marked missing, every opencode executor with this cuadrilla's status and the worker
// prefix (D17) and every claude executor with its denials in its command (D10);
// `hc` on PATH (without it, a single executor); the adapter of opencode and Codex in the home folder, when their binary
// is on PATH (D18); the lead tool's folder trust for the project and for its worktrees
// folder; `--no-ff` in `branch.<base>.mergeoptions`.
//
// Usage: node scripts/doctor.mjs --project <dir> [--json]
// Exit codes: 0 no fail, 1 some fail, 2 usage error.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ADAPTER_SKILLS, adapterPaths, hasMarker } from './adapter-install.mjs'
import { isTrusted } from './lib/claude-code.mjs'
import { CONFIG_FILE, loadConfig } from './lib/config.mjs'
import { binaryOf, commandTokens, isOpencodeExecutor } from './lib/dispatch.mjs'
import { CLAUDE_DISALLOWED, OPENCODE_STATUS, OPENCODE_WORKER_PREFIX } from './lib/executors-known.mjs'
import { HOOK_NAMES, unusedHookFolders } from './lib/hooks.mjs'
import { HOOKS_DIR, LOCK_FILE, SCRIPTS_DIR, compareVersions, installableScripts, sha256 } from './lib/install-plan.mjs'
import { loadRegistry, registryPath } from './lib/registry.mjs'

const PLUGIN = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const USAGE = 'usage: doctor.mjs --project <dir> [--json]'

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

const check = (id, status, message, next) => ({ id, status, message, ...(next ? { next } : {}) })

function onPath(binary) {
  return (process.env.PATH ?? '').split(path.delimiter).some(dir => {
    try {
      fs.accessSync(path.join(dir, binary), fs.constants.X_OK)
      return fs.statSync(path.join(dir, binary)).isFile()
    } catch {
      return false
    }
  })
}

const isExecutable = file => (fs.statSync(file).mode & 0o111) !== 0
const callsHook = text => text.includes('.coordinacion/scripts/hook.mjs')

// Where git looks for the hooks of `top`, and whether a hook manager (husky, lefthook) is in charge.
function hooksCheck(top) {
  const managerFiles = { '.husky': name => path.join(top, '.husky', name), 'lefthook.yml': () => path.join(top, 'lefthook.yml'), '.lefthook.yml': () => path.join(top, '.lefthook.yml') }
  const manager = Object.keys(managerFiles).find(f => fs.existsSync(path.join(top, f)))
  const hooksPath = git(top, 'config', '--get', 'core.hooksPath')
  const dir = hooksPath ? path.resolve(top, hooksPath) : path.resolve(top, git(top, 'rev-parse', '--git-path', 'hooks') ?? '.git/hooks')
  const problems = []
  let linked = 0
  for (const name of HOOK_NAMES) {
    const file = path.join(dir, name)
    if (fs.existsSync(file) && callsHook(fs.readFileSync(file, 'utf8'))) {
      if (!isExecutable(file)) problems.push(`${file} is not executable, so git skips it`)
      else linked++
    }
  }
  if (problems.length) return check('hooks', 'fail', problems.join('; '), `chmod +x ${problems.map(p => p.split(' ')[0]).join(' ')}`)
  if (linked === HOOK_NAMES.length) return check('hooks', 'ok', `pre-commit and pre-merge-commit run the guards (${path.relative(top, dir) || dir})`)
  if (manager) {
    const managed = HOOK_NAMES.every(name => {
      const file = managerFiles[manager](name)
      return fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(`.coordinacion/scripts/hook.mjs ${name}`)
    })
    if (managed) return check('hooks', 'ok', `${manager} runs hook.mjs for pre-commit and pre-merge-commit`)
    return check('hooks', 'warn', `${manager} manages the hooks and cuadrilla cannot see the guards in it`, 'add "node .coordinacion/scripts/hook.mjs <name>" to your hook manager for pre-commit and pre-merge-commit')
  }
  const missing = HOOK_NAMES.filter(name => !fs.existsSync(path.join(top, HOOKS_DIR, name)))
  return check('hooks', 'fail', `the guards are not linked to git (${dir}${missing.length ? `; ${HOOKS_DIR} lacks ${missing.join(', ')}` : ''})`, 'run init --update (install.mjs links the hooks)')
}

function lockCheck(top) {
  const file = path.join(top, LOCK_FILE)
  if (!fs.existsSync(file)) return check('lock', 'warn', `${LOCK_FILE} is missing: edits to the guards cannot be told apart`, 'run init --update')
  let lock
  try {
    lock = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    return check('lock', 'fail', `${LOCK_FILE} is not valid JSON: ${error.message}`, 'run init --update')
  }
  const touched = Object.entries(lock.files ?? {}).filter(([rel, hash]) => {
    const target = path.join(top, rel)
    return !fs.existsSync(target) || sha256(fs.readFileSync(target)) !== hash
  }).map(([rel]) => rel)
  const kept = Object.keys(lock.kept ?? {})
  const problems = [touched.length ? `edited by hand or missing: ${touched.join(', ')}` : null, kept.length ? `kept by the last install (${kept.map(k => `${k}: ${lock.kept[k].reason}`).join('; ')})` : null].filter(Boolean)
  if (problems.length) return check('lock', 'warn', problems.join('; '), 'review those files; init --update will not overwrite them')
  return check('lock', 'ok', `${Object.keys(lock.files ?? {}).length} installed files match ${LOCK_FILE}`)
}

// Installed guards whose content differs from this cuadrilla's (edited, or from another version).
function scriptsCheck(top) {
  const scripts = path.join(PLUGIN, 'scripts')
  const differ = installableScripts(scripts).filter(rel => {
    const target = path.join(top, SCRIPTS_DIR, rel)
    return fs.existsSync(target) && sha256(fs.readFileSync(target)) !== sha256(fs.readFileSync(path.join(scripts, rel)))
  })
  if (differ.length) return check('scripts', 'warn', `differ from this cuadrilla's: ${differ.join(', ')}`, 'run init --update, or review the hand edits it reports')
  return check('scripts', 'ok', `the installed guards match this cuadrilla's`)
}

// The values given to `--disallowedTools` (or `--disallowed-tools`): the words after it up to the next option.
export function disallowedArgs(tokens) {
  const values = []
  for (let i = 0; i < tokens.length; i++) {
    const flag = tokens[i].match(/^--disallowed(?:Tools|-tools)(?:=(.*))?$/)
    if (!flag) continue
    if (flag[1] !== undefined) values.push(flag[1])
    for (i++; i < tokens.length && !tokens[i].startsWith('-'); i++) values.push(tokens[i])
    i--
  }
  return values
}

function registryCheck() {
  const file = registryPath()
  if (!fs.existsSync(file)) return check('registry', 'warn', `no executor registry at ${file}`, 'run node .coordinacion/scripts/executors.mjs detect and show the owner the proposal')
  try {
    const executors = Object.entries(loadRegistry(file).executors)
    const missing = executors.filter(([, e]) => e.missing === true).map(([id]) => id)
    if (missing.length) return check('registry', 'warn', `executors whose binary is gone: ${missing.join(', ')}`, 'reinstall them or remove them from the registry')
    // D12, D17: an opencode executor has the status of this cuadrilla and its command starts with the worker prefix.
    const opencode = executors.filter(([id, e]) => isOpencodeExecutor(id, e))
      .map(([id, e]) => [id, [e.status !== OPENCODE_STATUS ? `status ${e.status ?? 'unset'}, not ${OPENCODE_STATUS}` : null, (e.command ?? '').startsWith(OPENCODE_WORKER_PREFIX) ? null : 'no worker prefix'].filter(Boolean)])
      .filter(([, problems]) => problems.length)
    if (opencode.length) return check('registry', 'warn', `opencode executors out of date: ${opencode.map(([id, problems]) => `${id} (${problems.join('; ')})`).join(', ')}`, 'run node .coordinacion/scripts/executors.mjs detect')
    // D10: a Claude Code executor gets its denials in its own command, as arguments of --disallowedTools.
    const undenied = executors.map(([id, e]) => [id, commandTokens(e.command)])
      .filter(([, tokens]) => binaryOf(tokens) === 'claude')
      .map(([id, tokens]) => [id, CLAUDE_DISALLOWED.filter(rule => !disallowedArgs(tokens).includes(rule))])
      .filter(([, lacking]) => lacking.length)
    if (undenied.length) {
      return check('registry', 'warn', `claude executors whose command lacks --disallowedTools rules: ${undenied.map(([id, lacking]) => `${id} (${lacking.join(' ')})`).join('; ')}`, `run node .coordinacion/scripts/executors.mjs detect, or add --disallowedTools ${CLAUDE_DISALLOWED.map(r => `"${r}"`).join(' ')} to their command in ${file}`)
    }
    return check('registry', 'ok', file)
  } catch (error) {
    return check('registry', 'fail', error.message, `fix ${file}`)
  }
}

// What is wrong with one piece of the adapter, or null: the method skill is a live link, a file carries the marker.
function adapterProblem(file, kind) {
  let stat
  try {
    stat = fs.lstatSync(file)
  } catch {
    return `lacks ${file}`
  }
  if (kind === 'link') {
    if (!stat.isSymbolicLink()) return `${file} is not a link (not written by cuadrilla)`
    return fs.existsSync(file) ? null : `${file} is a broken link`
  }
  return stat.isFile() && hasMarker(fs.readFileSync(file, 'utf8')) ? null : `${file} was not written by cuadrilla`
}

// D18: with opencode on PATH, the method skill linked and the two commands; with codex, its rules file. Null when
// neither binary is on PATH.
function adapterCheck() {
  const where = adapterPaths()
  const needs = {
    opencode: [[path.join(where.skills, 'cuadrilla'), 'link'], ...ADAPTER_SKILLS.map(name => [path.join(where.commands, `${name}.md`), 'file'])],
    codex: [[where.rules, 'file']],
  }
  const tools = Object.keys(needs).filter(onPath)
  if (!tools.length) return null
  const wrong = tools.map(tool => [tool, needs[tool].map(([file, kind]) => adapterProblem(file, kind)).filter(Boolean)]).filter(([, problems]) => problems.length)
  if (!wrong.length) return check('adapter', 'ok', `the ${tools.join(' and ')} adapter is installed`)
  return check('adapter', 'warn', wrong.map(([tool, problems]) => `${tool} adapter: ${problems.join(', ')}`).join('; '), wrong.map(([tool]) => `from your git clone of cuadrilla: node <clone>/scripts/adapter-install.mjs --tool ${tool}`).join('; '))
}

function trustChecks(main) {
  // The trust of a folder covers the ones below it, `.cuadrilla/worktrees/` included.
  return [main].map(folder => {
    const trusted = isTrusted(folder)
    if (trusted === true) return check('trust', 'ok', `${folder} is trusted`)
    return check('trust', 'warn', trusted === null ? `cannot read the folder trust for ${folder}` : `${folder} is not trusted: unattended sessions would stop at the trust dialog`, `open claude once in ${folder} and accept the trust dialog`)
  })
}

// The worktrees live in `.cuadrilla/worktrees/` since 1.5: the old folder next to the project is a leftover, and an image
// built with `COPY . .` would carry the new one.
function worktreesChecks(main) {
  const found = []
  const old = path.join(path.dirname(main), `${path.basename(main)}-worktrees`)
  if (fs.existsSync(old)) found.push(check('worktrees', 'warn', `${old} is where worktrees lived before 1.5`, 'move the live ones with git worktree move <old> .cuadrilla/worktrees/<name>, and ask the owner before deleting the rest'))
  const dockerignore = path.join(main, '.dockerignore')
  if (fs.existsSync(dockerignore) && !/^\/?(\*\*\/)?\.cuadrilla(\/.*)?$|^\/?\.\*$|^\*$/m.test(fs.readFileSync(dockerignore, 'utf8'))) found.push(check('worktrees', 'warn', '.dockerignore does not name .cuadrilla: the task worktrees would enter the build context', 'add .cuadrilla to .dockerignore in the first task of the next milestone'))
  return found.length > 0 ? found : [check('worktrees', 'ok', 'task worktrees go in .cuadrilla/worktrees/')]
}

// The shared files a session reads whole: past this size they cost more context than they give.
const LONG_KB = 100
function sizeCheck(top) {
  const dir = path.join(top, '.coordinacion')
  const long = fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => [f, Math.round(fs.statSync(path.join(dir, f)).size / 1024)]).filter(([, kb]) => kb > LONG_KB)
  if (long.length === 0) return check('size', 'ok', `no file of .coordinacion/ is over ${LONG_KB} KB`)
  return check('size', 'warn', `long files in .coordinacion/: ${long.map(([f, kb]) => `${f} (${kb} KB)`).join(', ')}`, 'archive old decisions (node .coordinacion/scripts/archive.mjs --before <date>) and trim the rest to what is still true')
}

export function diagnose(project) {
  const checks = []
  const major = Number(process.versions.node.split('.')[0])
  checks.push(major >= 22 ? check('node', 'ok', `node ${process.versions.node}`) : check('node', 'fail', `node ${process.versions.node} is older than 22`, 'install Node 22 or newer'))
  const gitVersion = git(project, '--version')
  if (!gitVersion) {
    checks.push(check('git', 'fail', 'git is not available', 'install git'))
    return checks
  }
  checks.push(check('git', 'ok', gitVersion))
  const top = git(project, 'rev-parse', '--show-toplevel')
  if (!top) {
    checks.push(check('config', 'fail', `${project} is not inside a git repository`, 'run it on the project repository'))
    return checks
  }
  const commonDir = git(top, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  const main = commonDir ? path.dirname(fs.realpathSync(commonDir)) : top
  if (!fs.existsSync(path.join(top, CONFIG_FILE))) {
    checks.push(check('config', 'warn', `cuadrilla is not set up here (no ${CONFIG_FILE})`, 'run init to set it up'))
  } else {
    let config = null
    try {
      config = loadConfig(top)
      checks.push(check('config', 'ok', `${CONFIG_FILE} is valid`))
    } catch (error) {
      checks.push(check('config', 'fail', error.message, `fix ${CONFIG_FILE}`))
    }
    const version = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'package.json'), 'utf8')).version
    const installed = config?.cuadrillaVersion
    if (!installed) checks.push(check('version', 'warn', 'the installed version is unknown', 'run init --update'))
    else if (compareVersions(installed, version) < 0) checks.push(check('version', 'warn', `installed ${installed}, cuadrilla is ${version}`, 'propose init --update to the owner'))
    else if (compareVersions(installed, version) > 0) checks.push(check('version', 'warn', `installed ${installed} is newer than this cuadrilla ${version}`, 'update the cuadrilla plugin'))
    else checks.push(check('version', 'ok', `installed ${installed}`))
    checks.push(hooksCheck(top))
    const unused = unusedHookFolders(top, git(top, 'config', '--get', 'core.hooksPath') ?? '')
    if (unused.length) checks.push(check('hooksfolder', 'warn', `${unused.join(', ')} holds git hooks but core.hooksPath does not point to it, so they do not run`, `git config core.hooksPath ${unused[0]}, then init --update to link the guards there, or drop the folder`))
    checks.push(scriptsCheck(top))
    checks.push(lockCheck(top))
    checks.push(sizeCheck(top))
    checks.push(...worktreesChecks(main))
    if (config) {
      const base = config.baseBranch
      const options = git(top, 'config', '--get', `branch.${base}.mergeoptions`) ?? ''
      checks.push(options.split(/\s+/).includes('--no-ff')
        ? check('mergeoptions', 'ok', `branch.${base}.mergeoptions has --no-ff`)
        : check('mergeoptions', 'fail', `branch.${base}.mergeoptions lacks --no-ff: a fast-forward into ${base} runs no hook`, `git config branch.${base}.mergeoptions --no-ff`))
    }
  }
  checks.push(registryCheck())
  const adapter = adapterCheck()
  if (adapter) checks.push(adapter)
  checks.push(onPath('hc') ? check('hc', 'ok', 'hc is on PATH') : check('hc', 'warn', 'hc is not on PATH: single executor mode', 'install Herdr to run several sessions'))
  checks.push(...trustChecks(main))
  return checks
}

function main(argv) {
  let project = null
  let json = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project' && argv[i + 1]) project = argv[++i]
    else if (argv[i] === '--json') json = true
    else {
      process.stderr.write(`doctor: ${USAGE}\nnext: pass --project <dir>\n`)
      return 2
    }
  }
  if (!project || !fs.existsSync(project)) {
    process.stderr.write(`doctor: ${project ? `${project} does not exist` : USAGE}\nnext: pass --project <dir> with an existing folder\n`)
    return 2
  }
  const checks = diagnose(path.resolve(project))
  if (json) process.stdout.write(`${JSON.stringify(checks, null, 2)}\n`)
  else {
    for (const c of checks) process.stdout.write(`${c.status.padEnd(5)}${c.id}: ${c.message}${c.next ? `\n     next: ${c.next}` : ''}\n`)
  }
  return checks.some(c => c.status === 'fail') ? 1 : 0
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
