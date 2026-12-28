#!/usr/bin/env node
// The executor registry and the computed dispatch.
//   executors.mjs detect [--dry-run]
//   executors.mjs list [--json]
//   executors.mjs pick --role <role> --level <level> --type <type> --milestone <H> [--task <t>]
//                      [--implemented-by <id>/<model>] [--brief <absolute path>] [--override "<reason>"] [--json]
//   executors.mjs record --milestone <H> --task <t> --role <role> --executor <id> --model <m> --level <n> --type <type>
//                        [--of <id>] [--status open|green|red|env-fault] [--first-try true|false]
//                        [--findings high=N,medium=N,low=N] [--causes <c>,<c>] [--rounds N] [--minutes N] [--cost-usd N] [--reason "<text>"]
//                        [--branch <branch>] [--worktree <absolute path>]
//   executors.mjs probe [--executor <id>] [--json]
//   executors.mjs command --executor <id> --level <n> --brief <absolute path>
// The registry is `executors.json` in CUADRILLA_CONFIG_DIR, $XDG_CONFIG_HOME/cuadrilla or ~/.config/cuadrilla. `pick` and
// `record` work on the main tree of the repository (`.coordinacion/asignaciones.jsonl`), even from a worktree. For an
// opencode executor, `pick --brief` and `command` also write the worker's permissions file into the main tree (D17).
// Exit: 0 ok, 1 the policy refuses or nothing fits, 2 usage or state error.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { CONFIG_FILE, EXECUTOR_ROLES, EXECUTOR_TYPES, loadConfig } from './lib/config.mjs'
import { binaryOf, commandTokens, effortOf, fillCommand, isOpencodeExecutor, normalizeLevel, pick } from './lib/dispatch.mjs'
import { KNOWN_BINARIES, OPENCODE_TESTED, OPENCODE_WORKER_PREFIX, proposalsFor } from './lib/executors-known.mjs'
import { rulesetProblems, skillDirs, writeWorkerConfig } from './lib/opencode.mjs'
import { loadRegistry, mergeDetected, readHistory, registryPath, saveRegistry, writeHistory } from './lib/registry.mjs'

export const HISTORY_FILE = '.coordinacion/asignaciones.jsonl'
const STATUSES = ['open', 'green', 'red', 'env-fault']
// What the high and medium findings of a review are about, so `measure` can say which ones repeat.
export const CAUSES = ['logic', 'tests', 'docs', 'plan', 'security', 'ui', 'duplication', 'conventions', 'other']

class UsageError extends Error {}
const usage = message => new UsageError(message)

// Main tree of the repository that contains `cwd`: the parent of the common git dir (D3b).
export function mainTree(cwd = process.cwd()) {
  const result = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw usage('not inside a git repository')
  return path.dirname(fs.realpathSync(result.stdout.trim()))
}

// Absolute path of an executable on PATH, or null.
function which(binary, env = process.env) {
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue
    const file = path.join(dir, binary)
    try {
      if (fs.statSync(file).isFile()) {
        fs.accessSync(file, fs.constants.X_OK)
        return file
      }
    } catch {
      // not here
    }
  }
  return null
}

function parse(args, options) {
  try {
    return parseArgs({ args, options, strict: true, allowPositionals: false }).values
  } catch (error) {
    throw usage(error.message)
  }
}

function required(values, names) {
  for (const name of names) {
    if (values[name] === undefined || values[name] === '') throw usage(`--${name} is required`)
  }
}

function projectSettings(root) {
  if (!fs.existsSync(path.join(root, CONFIG_FILE))) return { executors: { allowed: null, prefer: {} } }
  try {
    return loadConfig(root)
  } catch (error) {
    throw usage(error.message)
  }
}

function history(root) {
  try {
    return readHistory(path.join(root, HISTORY_FILE))
  } catch (error) {
    throw usage(error.message)
  }
}

function registry() {
  try {
    return loadRegistry(registryPath())
  } catch (error) {
    throw usage(error.message)
  }
}

function detect(args) {
  const values = parse(args, { 'dry-run': { type: 'boolean', default: false } })
  const file = registryPath()
  const current = registry()
  const proposals = {}
  for (const binary of KNOWN_BINARIES) {
    const found = which(binary)
    if (!found) continue
    try {
      Object.assign(proposals, proposalsFor(binary, {
        home: os.homedir(),
        run: args => spawnSync(found, args, { encoding: 'utf8', timeout: 60_000 }),
      }))
    } catch (error) {
      process.stderr.write(`${error.message}; nothing written\n`)
      return 1
    }
  }
  const { registry: merged, changes } = mergeDetected(current, proposals, { exists: binary => which(binary) !== null })
  process.stdout.write(changes.length > 0 ? `${changes.join('\n')}\n` : 'no changes\n')
  if (values['dry-run']) {
    process.stdout.write(`dry run: ${file} not written\n`)
  } else {
    saveRegistry(file, merged)
    process.stdout.write(`written: ${file}\n`)
  }
  return 0
}

function list(args) {
  const values = parse(args, { json: { type: 'boolean', default: false } })
  const reg = registry()
  if (values.json) {
    process.stdout.write(`${JSON.stringify(reg, null, 2)}\n`)
    return 0
  }
  const ids = Object.keys(reg.executors).sort()
  if (ids.length === 0) process.stdout.write(`no executors in ${registryPath()}; run executors.mjs detect\n`)
  for (const id of ids) {
    const e = reg.executors[id]
    const levels = Object.entries(e.levels ?? {}).map(([k, v]) => `${k}=${v}`).join(' ') || '(no levels)'
    process.stdout.write(`${id}  ${e.billing ?? '?'}  ${e.provider ?? '?'}  ${e.status ?? '?'}${e.missing ? '  MISSING' : ''}${e.probed ? (e.probed.ok ? '  probed ok' : '  probed FAILED') : ''}  ${levels}\n`)
  }
  return 0
}

const EDIT_LIMIT = 'edit rows are not proven: opencode may match edit paths relative to the worktree; the brief hash check of the real run is the proof'

const firstLine = text => String(text ?? '').split('\n')[0].trim()

// The provider an opencode executor lists models under: `--model <provider>/{model}` in its command, else its id.
function opencodeProvider(id, command) {
  return /--model\s+([^\s/]+)\/\{model\}/.exec(command ?? '')?.[1] ?? id.replace(/^opencode-/, '')
}

// Resolves the worker's rules with `opencode debug agent build`, run through the executor's own command in a scratch
// repository and one of its worktrees (D17); returns { problems } or { problem }.
function probeWorkerRules(id, executor, notes) {
  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-probe-')))
  try {
    const main = path.join(scratch, 'main')
    const worktree = path.join(scratch, 'worktree')
    fs.mkdirSync(main)
    const git = args => spawnSync('git', args, { cwd: main, encoding: 'utf8' })
    git(['init', '-q'])
    git(['-c', 'user.name=probe', '-c', 'user.email=probe@localhost', 'commit', '-q', '--allow-empty', '-m', 'probe'])
    const added = git(['worktree', 'add', '-q', '-b', 'probe', worktree])
    if (added.status !== 0) return { problem: `opencode did not resolve the worker config (could not make a scratch worktree: ${firstLine(added.stderr)})` }
    writeWorkerConfig(main, { home: os.homedir() })
    const model = Object.values(executor.levels ?? {})[0] ?? 'probe'
    const filled = fillCommand(executor.command ?? '', { model, effort: 'medium', brief: path.join(main, '.coordinacion/encargos/probe.md'), main })
    const swapped = filled.replace(/\bopencode\s+--model\s+\S+\s+--prompt\s+"[^"]*"\s*$/, 'opencode debug agent build')
    if (swapped === filled) return { problem: `opencode did not resolve the worker config (the command of ${id} does not end in opencode --model <m> --prompt "<text>")` }
    const result = spawnSync('sh', ['-c', swapped], { cwd: worktree, encoding: 'utf8', timeout: 60_000, env: process.env })
    const lines = (result.stdout ?? '').split('\n')
    const start = lines.findIndex(line => line.startsWith('{'))
    let parsed = null
    if (result.status === 0 && start >= 0) {
      try {
        parsed = JSON.parse(lines.slice(start).join('\n'))
      } catch {
        // reported below
      }
    }
    if (!parsed || !Array.isArray(parsed.permission)) {
      return { problem: `opencode did not resolve the worker config (${firstLine(result.stderr) || 'no JSON from opencode debug agent build'})` }
    }
    const problems = rulesetProblems(parsed.permission, { main, worktree, skillDirs: skillDirs(os.homedir()) })
    notes.push(EDIT_LIMIT)
    return { problems }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}

// Checks one executor without calling a model; returns { version, problems, notes }.
function probeExecutor(id, executor) {
  const problems = []
  const notes = []
  const opencode = isOpencodeExecutor(id, executor)
  const command = executor.command ?? ''
  const binary = opencode ? 'opencode' : binaryOf(commandTokens(command))
  const found = binary ? which(binary) : null
  if (!found) {
    problems.push(`${binary ?? 'binary'} not found on PATH`)
    return { version: null, problems, notes }
  }
  const run = spawnSync(found, ['--version'], { encoding: 'utf8', timeout: 20_000 })
  let version = null
  if (run.status !== 0) problems.push(`${binary} --version failed (${run.error?.code === 'ETIMEDOUT' ? 'timed out after 20 s' : `exit ${run.status}`})`)
  else version = firstLine(run.stdout) || null
  if (!command.includes('{brief}')) problems.push('the command has no {brief}')
  const hasLevels = Object.keys(executor.levels ?? {}).length > 0
  if (hasLevels !== command.includes('{model}')) problems.push(hasLevels ? 'the command has no {model} but the executor has levels' : 'the command has {model} but the executor has no levels')
  if (!opencode) {
    notes.push('models not listed by this tool')
    return { version, problems, notes }
  }
  if (!command.startsWith(OPENCODE_WORKER_PREFIX)) problems.push('the command does not start with the opencode worker prefix (D17)')
  const numbers = text => /(\d+)\.(\d+)/.exec(text ?? '')?.slice(1, 3).map(Number)
  const seen = numbers(version)
  const tested = numbers(OPENCODE_TESTED)
  if (seen) {
    if (seen[0] < tested[0] || (seen[0] === tested[0] && seen[1] < tested[1])) problems.push(`opencode ${version} is older than tested (${OPENCODE_TESTED})`)
    else if (seen[0] > tested[0] || seen[1] > tested[1]) notes.push(`newer than tested (${OPENCODE_TESTED})`)
  }
  if (hasLevels) {
    const provider = opencodeProvider(id, command)
    const listed = spawnSync(found, ['models', provider], { encoding: 'utf8', timeout: 60_000 })
    const names = new Set((listed.stdout ?? '').split('\n').map(l => l.trim()))
    if (listed.status !== 0) problems.push(`opencode models ${provider} failed (${firstLine(listed.stderr)})`)
    else {
      for (const model of Object.values(executor.levels)) {
        if (!names.has(`${provider}/${model}`)) problems.push(`opencode models ${provider} does not list ${provider}/${model}`)
      }
    }
  }
  if (command.startsWith(OPENCODE_WORKER_PREFIX)) {
    try {
      const rules = probeWorkerRules(id, executor, notes)
      problems.push(...(rules.problem ? [rules.problem] : rules.problems))
    } catch (error) {
      problems.push(`opencode did not resolve the worker config (${error.message})`)
    }
  }
  return { version, problems, notes }
}

function probe(args) {
  const values = parse(args, { executor: { type: 'string' }, json: { type: 'boolean', default: false } })
  const reg = registry()
  if (values.executor !== undefined && !reg.executors[values.executor]) throw usage(`unknown executor ${values.executor}; run executors.mjs list`)
  const ids = Object.keys(reg.executors).sort().filter(id => (values.executor ? id === values.executor : !reg.executors[id].missing))
  const results = {}
  for (const id of ids) {
    const { version, problems, notes } = probeExecutor(id, reg.executors[id])
    results[id] = { at: new Date().toISOString(), version, ok: problems.length === 0, problems, notes }
    reg.executors[id].probed = results[id]
  }
  if (ids.length > 0) saveRegistry(registryPath(), reg)
  if (values.json) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
  } else {
    for (const id of ids) {
      const r = results[id]
      process.stdout.write(r.ok ? `${`ok ${id} ${r.version ?? ''}`.trimEnd()}\n` : `fail ${id}: ${r.problems.join('; ')}\n`)
      for (const note of r.notes) process.stdout.write(`note ${id}: ${note}\n`)
    }
    if (ids.length === 0) process.stdout.write(`no executors to probe in ${registryPath()}; run executors.mjs detect\n`)
  }
  return ids.every(id => results[id].ok) ? 0 : 1
}

// Writes the opencode worker's permissions file into the main tree (D17).
function writeWorker(root) {
  try {
    writeWorkerConfig(root, { home: os.homedir() })
  } catch (error) {
    throw usage(`${error.message}\nnext: fix the main tree's opencode.json, then launch again`)
  }
}

function checkRoleType(values) {
  if (!EXECUTOR_ROLES.includes(values.role)) throw usage(`--role must be one of ${EXECUTOR_ROLES.join(', ')}`)
  if (!EXECUTOR_TYPES.includes(values.type)) throw usage(`--type must be one of ${EXECUTOR_TYPES.join(', ')}`)
}

// A passing probe stops counting once its tool reports another version (an update): in memory only, `pick` then leaves
// the executor out until `executors.mjs probe` runs again.
function expireStaleProbes(reg) {
  for (const [id, executor] of Object.entries(reg.executors)) {
    if (executor.probed?.ok !== true || executor.missing) continue
    const binary = isOpencodeExecutor(id, executor) ? 'opencode' : binaryOf(commandTokens(executor.command))
    const found = binary ? which(binary) : null
    if (!found) continue
    const run = spawnSync(found, ['--version'], { encoding: 'utf8', timeout: 20_000 })
    const version = run.status === 0 ? firstLine(run.stdout) || null : null
    if (version !== (executor.probed.version ?? null)) {
      executor.probed = { ...executor.probed, ok: false, problems: [`probed on ${executor.probed.version ?? 'unknown'}, now ${version ?? 'unknown'}`] }
    }
  }
}

function pickCommand(args) {
  const values = parse(args, {
    role: { type: 'string' }, level: { type: 'string' }, type: { type: 'string' }, milestone: { type: 'string' },
    task: { type: 'string' }, 'implemented-by': { type: 'string' }, brief: { type: 'string' }, override: { type: 'string' },
    json: { type: 'boolean', default: false },
  })
  required(values, ['role', 'type', 'milestone'])
  checkRoleType(values)
  if (values.role !== 'auditor') required(values, ['level'])
  const root = mainTree()
  const reg = registry()
  expireStaleProbes(reg)
  let result
  try {
    result = pick(reg, {
      role: values.role, level: values.level, type: values.type, milestone: values.milestone, task: values.task,
      implementedBy: values['implemented-by'], brief: values.brief, main: root, override: values.override,
    }, history(root), projectSettings(root))
  } catch (error) {
    if (error instanceof UsageError) throw error
    throw usage(error.message)
  }
  if (result.error) {
    process.stderr.write(`next: ${result.next}\n`)
    return 1
  }
  if (values.brief && isOpencodeExecutor(result.executor, reg.executors[result.executor])) writeWorker(root)
  if (values.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } else {
    for (const key of ['executor', 'model', 'provider', 'level', 'command', 'reason']) process.stdout.write(`${key}: ${result[key]}\n`)
  }
  return 0
}

function parseFindings(text) {
  const findings = {}
  for (const part of text.split(',')) {
    const match = part.trim().match(/^(high|medium|low)=(\d+)$/)
    if (!match) throw usage(`--findings must be high=N,medium=N,low=N: ${text}`)
    findings[match[1]] = Number(match[2])
  }
  return findings
}

function nonNegative(name, text) {
  const value = Number(text)
  if (text === '' || !Number.isFinite(value) || value < 0) throw usage(`--${name} must be a number >= 0: ${text}`)
  return value
}

// Serialises writers of `asignaciones.jsonl` with an exclusive lock file; a lock older than 30 s is stale.
function withLock(file, fn) {
  const lock = `${file}.lock`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const deadline = Date.now() + 10_000
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'))
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 30_000) fs.rmSync(lock, { force: true })
      } catch {
        // gone meanwhile
      }
      if (Date.now() > deadline) throw usage(`${lock} is held by another writer`)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
  try {
    return fn()
  } finally {
    fs.rmSync(lock, { force: true })
  }
}

const HINTS = {
  findings: '--findings high=N,medium=N,low=N (of the first round)',
  rounds: '--rounds N (times a reviewer looked at it: 1 if nobody but you confirmed the fixes)',
  causes: `--causes <what its high and medium findings are about: ${CAUSES.join(', ')}>`,
}

function record(args) {
  const values = parse(args, {
    milestone: { type: 'string' }, task: { type: 'string' }, role: { type: 'string' }, executor: { type: 'string' },
    model: { type: 'string' }, level: { type: 'string' }, type: { type: 'string' }, of: { type: 'string' },
    status: { type: 'string' }, 'first-try': { type: 'string' }, findings: { type: 'string' }, causes: { type: 'string' }, rounds: { type: 'string' }, minutes: { type: 'string' },
    'cost-usd': { type: 'string' }, reason: { type: 'string' }, branch: { type: 'string' }, worktree: { type: 'string' },
  })
  required(values, ['milestone', 'task', 'role', 'executor', 'model', 'level', 'type'])
  checkRoleType(values)
  const level = normalizeLevel(values.level)
  if (!level) throw usage(`--level must be light|medium|strong|max (or ligero|medio|fuerte|maximo): ${values.level}`)
  if (values.role === 'reviewer') required(values, ['of'])
  if (values.status !== undefined && !STATUSES.includes(values.status)) throw usage(`--status must be one of ${STATUSES.join(', ')}`)
  const fields = { executor: values.executor, model: values.model, level, type: values.type }
  if (values.of !== undefined) fields.of = values.of
  if (values.status !== undefined) fields.status = values.status
  if (values['first-try'] !== undefined) {
    if (!['true', 'false'].includes(values['first-try'])) throw usage('--first-try must be true or false')
    fields.firstTry = values['first-try'] === 'true'
  }
  if (values.findings !== undefined) fields.findings = { high: 0, medium: 0, low: 0, ...parseFindings(values.findings) }
  if (values.causes !== undefined) {
    const causes = [...new Set(values.causes.split(',').map(c => c.trim()).filter(Boolean))]
    if (causes.length === 0 || !causes.every(c => CAUSES.includes(c))) throw usage(`--causes must be a list of ${CAUSES.join(', ')}: ${values.causes}`)
    fields.causes = causes
  }
  if (values.rounds !== undefined) {
    if (!/^[1-9]\d?$/.test(values.rounds)) throw usage(`--rounds must be a whole number of at least 1: ${values.rounds}`)
    fields.rounds = Number(values.rounds)
  }
  if (values.minutes !== undefined) fields.minutes = nonNegative('minutes', values.minutes)
  if (values['cost-usd'] !== undefined) fields.costUsd = nonNegative('cost-usd', values['cost-usd'])
  if (values.reason !== undefined) fields.reason = values.reason
  if (values.branch !== undefined) fields.branch = values.branch
  if (values.worktree !== undefined) {
    if (!path.isAbsolute(values.worktree)) throw usage(`--worktree must be an absolute path: ${values.worktree}`)
    fields.worktree = values.worktree
  }

  const file = path.join(mainTree(), HISTORY_FILE)
  withLock(file, () => {
    let lines
    try {
      lines = readHistory(file)
    } catch (error) {
      throw usage(error.message)
    }
    const key = { milestone: values.milestone, task: values.task, role: values.role }
    const index = lines.findIndex(l => l.milestone === key.milestone && l.task === key.task && l.role === key.role)
    // A finished review without its result leaves `pick` and `measure` blind, and nobody notices.
    if (values.role === 'reviewer' && ['green', 'red'].includes(values.status)) {
      const result = { ...lines[index], ...fields }
      const missing = ['findings', 'rounds'].filter(k => result[k] === undefined)
      if (missing.length === 0 && result.findings.high + result.findings.medium > 0 && result.causes === undefined) missing.push('causes')
      if (missing.length > 0) throw usage(`a finished review needs ${missing.map(k => `--${k}`).join(' and ')}\nnext: add ${missing.map(k => HINTS[k]).join(' ')} and rerun`)
    }
    const at = new Date().toISOString()
    if (index === -1) lines.push({ ...key, ...fields, status: fields.status ?? 'open', openedAt: at, at })
    else lines[index] = { ...lines[index], ...fields, at }
    writeHistory(file, lines)
  })
  process.stdout.write(`recorded: ${values.milestone} ${values.task} ${values.role} -> ${values.executor}/${values.model} in ${file}\n`)
  return 0
}

function commandCommand(args) {
  const values = parse(args, { executor: { type: 'string' }, level: { type: 'string' }, brief: { type: 'string' } })
  required(values, ['executor', 'level', 'brief'])
  const level = normalizeLevel(values.level)
  if (!level) throw usage(`--level must be light|medium|strong|max (or ligero|medio|fuerte|maximo): ${values.level}`)
  const executor = registry().executors[values.executor]
  if (!executor) throw usage(`unknown executor ${values.executor}; run executors.mjs list`)
  const opencode = isOpencodeExecutor(values.executor, executor)
  // D17: without its prefix, an opencode worker would run with the project's permissions.
  if (opencode && !(executor.command ?? '').startsWith(OPENCODE_WORKER_PREFIX)) {
    throw usage(`executors.mjs: the command of ${values.executor} does not start with the opencode worker prefix\nnext: run executors.mjs detect, or start its command with the worker prefix (D17)`)
  }
  // D12: an experimental executor only runs when the project names it, as in `pick`.
  if (executor.status === 'experimental') {
    const allowed = projectSettings(mainTree()).executors?.allowed
    if (!Array.isArray(allowed) || !allowed.includes(values.executor)) {
      throw usage(`executors.mjs: ${values.executor} is experimental and executors.allowed of the project does not name it\nnext: add "${values.executor}" to executors.allowed in .coordinacion/cuadrilla.json, or pick another executor with executors.mjs pick`)
    }
  }
  const model = executor.levels?.[level]
  if (!model) {
    process.stderr.write(`next: ${values.executor} has no level ${level}; pick another level or executor\n`)
    return 1
  }
  // `{main}` and the worker file need the main tree; other commands also run outside a repository.
  const root = opencode || (executor.command ?? '').includes('{main}') ? mainTree() : undefined
  let command
  try {
    command = fillCommand(executor.command ?? '', { model, effort: effortOf(level), brief: values.brief, main: root })
  } catch (error) {
    throw usage(error.message)
  }
  if (opencode) writeWorker(root)
  process.stdout.write(`${command}\n`)
  return 0
}

const COMMANDS = { detect, list, pick: pickCommand, record, command: commandCommand, probe }

export function main(argv) {
  const [name, ...rest] = argv
  try {
    const run = COMMANDS[name]
    if (!run) throw usage(`usage: executors.mjs ${Object.keys(COMMANDS).join('|')} [options]`)
    return run(rest)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    process.stderr.write(`${error.message}\n`)
    return 2
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
