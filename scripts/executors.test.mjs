// Tests of executors.mjs: detect with fake binaries on a temporary PATH, list, pick, record and command.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { OPENCODE_STATUS, OPENCODE_WORKER_PREFIX, claudeTemplate, opencodeTemplates } from './lib/executors-known.mjs'
import { lastMatch as ruleAction } from './lib/opencode.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'executors.mjs')

// Git with automatic maintenance off, so that `rmSync` never races a detached `git maintenance`.
const gitEnv = {
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
}

const MODELS = ['opencode/deepseek-v4.1-flash-free', 'opencode/big-pickle', 'github-copilot/gpt-5.4-nano', 'github-copilot/gemini-4-carbon'].join('\n')

function sandbox(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-exec-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const bin = path.join(root, 'bin')
  const home = path.join(root, 'home')
  const config = path.join(root, 'config')
  fs.mkdirSync(bin)
  fs.mkdirSync(home)
  const fake = (name, body = 'exit 0') => {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`)
    fs.chmodSync(path.join(bin, name), 0o755)
  }
  const gitDir = path.dirname(execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim())
  const env = { ...gitEnv, HOME: home, PATH: [bin, gitDir, '/usr/bin', '/bin'].join(':'), CUADRILLA_CONFIG_DIR: config }
  const run = (args, cwd = root) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env })
  const registry = () => JSON.parse(fs.readFileSync(path.join(config, 'executors.json'), 'utf8'))
  return { root, bin, home, config, fake, run, registry, env }
}

test('detect creates the registry from the binaries on PATH, with detected and the opencode providers', t => {
  const s = sandbox(t)
  s.fake('claude')
  s.fake('opencode', `[ "$1" = models ] && printf '%s\\n' "${MODELS.replaceAll('\n', '" "')}"`)
  s.fake('codex')
  const result = s.run(['detect'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /\+ claude/)
  const reg = s.registry()
  assert.equal(reg.version, 1)
  assert.deepEqual(Object.keys(reg.executors).sort(), ['claude', 'codex', 'opencode-github-copilot', 'opencode-opencode'])
  assert.deepEqual(reg.executors.claude.detected.levels, reg.executors.claude.levels)
  assert.ok(!reg.executors.claude.features.includes('design'))
  assert.equal(reg.executors['opencode-opencode'].billing, 'free')
  assert.deepEqual(reg.executors['opencode-opencode'].levels, { light: 'deepseek-v4.1-flash-free' })
  assert.equal(reg.executors.codex.status, 'experimental')
})

test('detect --dry-run prints the diff and writes nothing', t => {
  const s = sandbox(t)
  s.fake('claude')
  const result = s.run(['detect', '--dry-run'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /\+ claude/)
  assert.equal(fs.existsSync(path.join(s.config, 'executors.json')), false)
})

test('a second detect keeps levels changed by hand and marks a vanished binary missing', t => {
  const s = sandbox(t)
  s.fake('claude')
  s.fake('codex')
  assert.equal(s.run(['detect']).status, 0)
  const reg = s.registry()
  reg.executors.claude.levels.light = 'my-own-light'
  fs.writeFileSync(path.join(s.config, 'executors.json'), JSON.stringify(reg, null, 2))
  fs.rmSync(path.join(s.bin, 'codex'))
  const again = s.run(['detect'])
  assert.equal(again.status, 0, again.stderr)
  const after = s.registry()
  assert.equal(after.executors.claude.levels.light, 'my-own-light')
  assert.equal(after.executors.codex.missing, true)
  assert.match(again.stdout, /codex.*missing/)
})

test('detect gives claude the design feature only when impeccable is installed', t => {
  const s = sandbox(t)
  s.fake('claude')
  const plugins = path.join(s.home, '.claude', 'plugins')
  fs.mkdirSync(plugins, { recursive: true })
  fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'impeccable@impeccable': [] } }))
  assert.equal(s.run(['detect']).status, 0)
  assert.ok(s.registry().executors.claude.features.includes('design'))
})

test('list prints the executors, and --json the registry', t => {
  const s = sandbox(t)
  s.fake('claude')
  assert.equal(s.run(['detect']).status, 0)
  const human = s.run(['list'])
  assert.equal(human.status, 0)
  assert.match(human.stdout, /claude/)
  const json = s.run(['list', '--json'])
  assert.equal(JSON.parse(json.stdout).executors.claude.provider, 'anthropic')
})

const testRegistry = {
  version: 1,
  executors: {
    a: { command: 'a --model {model} --effort {effort} "Read and carry out {brief}"', billing: 'free', provider: 'x', levels: { medium: 'a-m', strong: 'a-s' }, features: [], status: 'verified' },
    b: { command: 'b --model {model} "Read and carry out {brief}"', billing: 'subscription', provider: 'y', levels: { medium: 'b-m', strong: 'b-s' }, features: [], status: 'verified' },
  },
}

function project(t) {
  const s = sandbox(t)
  fs.mkdirSync(s.config, { recursive: true })
  fs.writeFileSync(path.join(s.config, 'executors.json'), JSON.stringify(testRegistry))
  const repo = path.join(s.root, 'repo')
  fs.mkdirSync(repo)
  const git = (...args) => execFileSync('git', args, { cwd: repo, env: { ...process.env, ...gitEnv }, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init')
  fs.mkdirSync(path.join(repo, '.coordinacion'))
  const worktree = path.join(s.root, 'wt')
  git('worktree', 'add', '-q', '-b', 'feat/x', worktree)
  return { ...s, repo, worktree }
}

test('record from a worktree writes in the main tree, and updates by milestone, task and role', t => {
  const p = project(t)
  const base = ['record', '--milestone', 'H1', '--task', 'T1', '--role', 'implementer', '--executor', 'a', '--model', 'a-s', '--level', 'fuerte', '--type', 'patron']
  const first = p.run(base, p.worktree)
  assert.equal(first.status, 0, first.stderr)
  const file = path.join(p.repo, '.coordinacion', 'asignaciones.jsonl')
  assert.equal(fs.existsSync(path.join(p.worktree, '.coordinacion', 'asignaciones.jsonl')), false)
  let lines = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.equal(lines.length, 1)
  assert.equal(lines[0].status, 'open')
  assert.equal(lines[0].level, 'strong')
  assert.ok(!Number.isNaN(Date.parse(lines[0].at)))
  const again = p.run([...base, '--status', 'green', '--first-try', 'true', '--findings', 'high=0,medium=1,low=2', '--rounds', '2', '--minutes', '12', '--cost-usd', '0.5'], p.worktree)
  assert.equal(again.status, 0, again.stderr)
  lines = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.equal(lines.length, 1)
  assert.equal(lines[0].status, 'green')
  assert.equal(lines[0].firstTry, true)
  assert.deepEqual(lines[0].findings, { high: 0, medium: 1, low: 2 })
  assert.equal(lines[0].minutes, 12)
  assert.equal(lines[0].rounds, 2)
  assert.equal(p.run([...base, '--rounds', '0'], p.worktree).status, 2)
  assert.equal(lines[0].costUsd, 0.5)
})

test('record refuses a reviewer without --of and bad values with exit 2', t => {
  const p = project(t)
  const base = ['record', '--milestone', 'H1', '--task', 'T1', '--executor', 'b', '--model', 'b-m', '--level', 'medium', '--type', 'patron']
  assert.equal(p.run([...base, '--role', 'reviewer'], p.repo).status, 2)
  assert.equal(p.run([...base, '--role', 'reviewer', '--of', 'a', '--status', 'blue'], p.repo).status, 2)
  assert.equal(p.run([...base, '--role', 'boss'], p.repo).status, 2)
  assert.equal(p.run([...base, '--role', 'implementer', '--level', 'huge'], p.repo).status, 2)
  assert.equal(p.run([...base, '--role', 'implementer', '--findings', 'high=x'], p.repo).status, 2)
  assert.equal(p.run([...base, '--role', 'reviewer', '--of', 'a'], p.repo).status, 0)
})

test('record refuses a finished review without its result, and takes what an earlier record already said', t => {
  const p = project(t)
  const base = ['record', '--milestone', 'H1', '--task', 'T1', '--role', 'reviewer', '--of', 'a', '--executor', 'b', '--model', 'b-m', '--level', 'medium', '--type', 'patron']
  assert.equal(p.run([...base, '--status', 'open'], p.repo).status, 0)
  const bare = p.run([...base, '--status', 'green'], p.repo)
  assert.equal(bare.status, 2)
  assert.match(bare.stderr, /needs --findings and --rounds[\s\S]*next: /)
  const noCauses = p.run([...base, '--status', 'green', '--findings', 'medium=1', '--rounds', '2'], p.repo)
  assert.equal(noCauses.status, 2)
  assert.match(noCauses.stderr, /needs --causes/)
  assert.equal(p.run([...base, '--causes', 'tests,weather'], p.repo).status, 2)
  assert.equal(p.run([...base, '--status', 'env-fault'], p.repo).status, 0)
  assert.equal(p.run([...base, '--findings', 'medium=1', '--causes', 'tests, docs,tests'], p.repo).status, 0)
  assert.equal(p.run([...base, '--status', 'green', '--rounds', '2'], p.repo).status, 0)
  const line = JSON.parse(fs.readFileSync(path.join(p.repo, '.coordinacion/asignaciones.jsonl'), 'utf8').trim())
  assert.deepEqual([line.causes, line.rounds, line.status], [['tests', 'docs'], 2, 'green'])
  // Only low findings, or none, need no cause.
  assert.equal(p.run([...base.map(a => (a === 'T1' ? 'T2' : a)), '--status', 'green', '--findings', 'low=2', '--rounds', '1'], p.repo).status, 0)
})

test('pick reads the history of the main tree: a second strong implementation fails with 1 and passes with --override', t => {
  const p = project(t)
  assert.equal(p.run(['record', '--milestone', 'H1', '--task', 'T1', '--role', 'implementer', '--executor', 'a', '--model', 'a-s', '--level', 'strong', '--type', 'patron'], p.repo).status, 0)
  const args = ['pick', '--role', 'implementer', '--level', 'strong', '--type', 'patron', '--milestone', 'H1', '--task', 'T2', '--json']
  const refused = p.run(args, p.worktree)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /next: only one strong implementation per milestone/)
  const forced = p.run([...args, '--override', 'two patterns'], p.worktree)
  assert.equal(forced.status, 0, forced.stderr)
  const out = JSON.parse(forced.stdout)
  assert.equal(out.executor, 'a')
  assert.deepEqual(out.argv, ['sh', '-c', out.command])
  assert.match(out.reason, /override: two patterns/)
})

test('pick sends the reviewer elsewhere and fills the brief; it honours the project config', t => {
  const p = project(t)
  const brief = path.join(p.repo, '.coordinacion', 'encargos', 'T1.md')
  const review = p.run(['pick', '--role', 'reviewer', '--level', 'medium', '--type', 'patron', '--milestone', 'H1', '--task', 'T1', '--implemented-by', 'a/a-m', '--brief', brief, '--json'], p.repo)
  assert.equal(review.status, 0, review.stderr)
  const out = JSON.parse(review.stdout)
  assert.equal(out.executor, 'b')
  assert.equal(out.command, `b --model b-m "Read and carry out ${brief}"`)
  fs.writeFileSync(path.join(p.repo, '.coordinacion', 'cuadrilla.json'), JSON.stringify({
    version: 1, cuadrillaVersion: '1.0.0-alpha.1', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null }, e2eTriggers: [],
    executors: { allowed: ['b'] },
  }))
  const allowed = p.run(['pick', '--role', 'implementer', '--level', 'medium', '--type', 'patron', '--milestone', 'H1', '--task', 'T3', '--json'], p.repo)
  assert.equal(JSON.parse(allowed.stdout).executor, 'b')
  const human = p.run(['pick', '--role', 'implementer', '--level', 'medium', '--type', 'patron', '--milestone', 'H1', '--task', 'T3'], p.repo)
  assert.match(human.stdout, /executor: b/)
})

test('pick: no candidates exit 1, bad usage exit 2', t => {
  const p = project(t)
  const none = p.run(['pick', '--role', 'implementer', '--level', 'max', '--type', 'patron', '--milestone', 'H1', '--task', 'T1'], p.repo)
  assert.equal(none.status, 1)
  assert.match(none.stderr, /next: no executor has level max for implementer\/patron/)
  assert.equal(p.run(['pick', '--level', 'medium', '--type', 'patron', '--milestone', 'H1'], p.repo).status, 2)
  assert.equal(p.run(['pick', '--role', 'implementer', '--level', 'medium', '--type', 'nope', '--milestone', 'H1'], p.repo).status, 2)
  assert.equal(p.run(['pick', '--role', 'implementer', '--level', 'medium', '--type', 'patron', '--milestone', 'H1', '--brief', 'rel.md'], p.repo).status, 2)
  assert.equal(p.run(['nope'], p.repo).status, 2)
})

test('command prints the filled command', t => {
  const p = project(t)
  const result = p.run(['command', '--executor', 'a', '--level', 'strong', '--brief', '/abs/T1.md'], p.repo)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout.trim(), 'a --model a-s --effort high "Read and carry out /abs/T1.md"')
  assert.equal(p.run(['command', '--executor', 'zz', '--level', 'strong', '--brief', '/abs/T1.md'], p.repo).status, 2)
  assert.equal(p.run(['command', '--executor', 'b', '--level', 'max', '--brief', '/abs/T1.md'], p.repo).status, 1)
})

test('command refuses an experimental executor that executors.allowed does not name (D12)', t => {
  const p = project(t)
  const reg = structuredClone(testRegistry)
  reg.executors.e = { command: 'e --model {model} "Read and carry out {brief}"', billing: 'free', provider: 'z', levels: { medium: 'e-m' }, features: [], status: 'experimental' }
  fs.writeFileSync(path.join(p.config, 'executors.json'), JSON.stringify(reg))
  const args = ['command', '--executor', 'e', '--level', 'medium', '--brief', '/abs/T1.md']
  const refused = p.run(args, p.repo)
  assert.equal(refused.status, 2, refused.stderr)
  assert.match(refused.stderr, /experimental/)
  assert.match(refused.stderr, /next: .*executors\.allowed/)
  assert.equal(refused.stdout, '')
  const config = { version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null }, e2eTriggers: [], executors: { allowed: ['a', 'e'], prefer: {} } }
  fs.writeFileSync(path.join(p.repo, '.coordinacion', 'cuadrilla.json'), JSON.stringify(config))
  const allowed = p.run(args, p.repo)
  assert.equal(allowed.status, 0, allowed.stderr)
  assert.equal(allowed.stdout.trim(), 'e --model e-m "Read and carry out /abs/T1.md"')
})

const OPENCODE_CONFIG = { version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null }, e2eTriggers: [], executors: { allowed: ['opencode-opencode', 'opencode-x', 'claude'], prefer: {} } }

// A project whose registry holds the opencode executor that detect proposes, allowed in cuadrilla.json.
function opencodeProject(t, extra = {}) {
  const p = project(t)
  const reg = { version: 1, executors: { ...opencodeTemplates('opencode/deepseek-v4.1-flash-free\n'), ...extra } }
  fs.writeFileSync(path.join(p.config, 'executors.json'), JSON.stringify(reg))
  fs.writeFileSync(path.join(p.repo, '.coordinacion', 'cuadrilla.json'), JSON.stringify(OPENCODE_CONFIG))
  return p
}

test('detect gives opencode executors OPENCODE_STATUS and the worker prefix', t => {
  const s = sandbox(t)
  s.fake('opencode', `[ "$1" = models ] && printf '%s\\n' "${MODELS.replaceAll('\n', '" "')}"`)
  assert.equal(s.run(['detect']).status, 0)
  const entry = s.registry().executors['opencode-opencode']
  assert.equal(entry.status, OPENCODE_STATUS)
  assert.ok(entry.command.startsWith(OPENCODE_WORKER_PREFIX))
})

test('pick --brief of an opencode executor writes the worker file in the main tree, once; claude writes nothing', t => {
  const p = opencodeProject(t)
  const worker = path.join(p.repo, '.coordinacion', 'encargos', 'opencode-worker.json')
  const brief = path.join(p.repo, '.coordinacion', 'encargos', 'H1-T1.md')
  const args = ['pick', '--role', 'implementer', '--level', 'light', '--type', 'patron', '--milestone', 'H1', '--task', 'T1', '--brief', brief, '--json']
  const first = p.run(args, p.worktree)
  assert.equal(first.status, 0, first.stderr)
  const out = JSON.parse(first.stdout)
  assert.equal(out.executor, 'opencode-opencode')
  assert.ok(out.command.includes(`cat '${p.repo}/.coordinacion/encargos/opencode-worker.json'`), out.command)
  assert.ok(fs.existsSync(worker))
  assert.equal(fs.existsSync(path.join(p.worktree, '.coordinacion', 'encargos', 'opencode-worker.json')), false)
  assert.equal(JSON.parse(fs.readFileSync(worker, 'utf8')).permission.edit[`${p.repo}/.coordinacion/encargos/*`], 'deny')
  const { mtimeMs } = fs.statSync(worker)
  assert.equal(p.run(args, p.worktree).status, 0)
  assert.equal(fs.statSync(worker).mtimeMs, mtimeMs)

  const c = project(t)
  const reg = { version: 1, executors: { claude: claudeTemplate({ design: false }) } }
  fs.writeFileSync(path.join(c.config, 'executors.json'), JSON.stringify(reg))
  const claude = c.run(['pick', '--role', 'implementer', '--level', 'medium', '--type', 'patron', '--milestone', 'H1', '--task', 'T1', '--brief', path.join(c.repo, 'b.md'), '--json'], c.repo)
  assert.equal(claude.status, 0, claude.stderr)
  assert.equal(fs.existsSync(path.join(c.repo, '.coordinacion', 'encargos')), false)
})

test('command of an opencode executor writes the worker file; one without the worker prefix is never picked and command refuses it', t => {
  const bare = { command: 'opencode --model opencode/{model} --prompt "Read and carry out {brief}"', billing: 'free', provider: 'per-model', levels: { light: 'm' }, features: [], status: 'experimental' }
  const p = opencodeProject(t, { 'opencode-x': bare })
  const worker = path.join(p.repo, '.coordinacion', 'encargos', 'opencode-worker.json')
  const ok = p.run(['command', '--executor', 'opencode-opencode', '--level', 'light', '--brief', '/abs/T1.md'], p.worktree)
  assert.equal(ok.status, 0, ok.stderr)
  assert.ok(ok.stdout.startsWith(`OPENCODE_DISABLE_PROJECT_CONFIG=1 OPENCODE_CONFIG_CONTENT="$(cat '${p.repo}/.coordinacion/encargos/opencode-worker.json'`))
  assert.ok(fs.existsSync(worker))
  const refused = p.run(['command', '--executor', 'opencode-x', '--level', 'light', '--brief', '/abs/T1.md'], p.repo)
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /next: run executors\.mjs detect, or start its command with the worker prefix \(D17\)/)
  assert.equal(refused.stdout, '')
  const only = opencodeProject(t, { 'opencode-x': bare })
  const reg = JSON.parse(fs.readFileSync(path.join(only.config, 'executors.json'), 'utf8'))
  delete reg.executors['opencode-opencode']
  fs.writeFileSync(path.join(only.config, 'executors.json'), JSON.stringify(reg))
  const none = only.run(['pick', '--role', 'implementer', '--level', 'light', '--type', 'patron', '--milestone', 'H1', '--task', 'T1', '--brief', '/abs/T1.md'], only.repo)
  assert.equal(none.status, 1)
  assert.match(none.stderr, /worker prefix: opencode-x/)
  assert.equal(fs.existsSync(path.join(only.repo, '.coordinacion', 'encargos')), false)
})

test('record keeps --branch, --worktree and openedAt; an update renews at', t => {
  const p = project(t)
  const base = ['record', '--milestone', 'H1', '--task', 'T1', '--role', 'implementer', '--executor', 'a', '--model', 'a-s', '--level', 'medium', '--type', 'patron']
  assert.equal(p.run([...base, '--branch', 'feat/h1-a', '--worktree', '/w/feat-h1-a'], p.worktree).status, 0)
  const file = path.join(p.repo, '.coordinacion', 'asignaciones.jsonl')
  const [first] = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.equal(first.branch, 'feat/h1-a')
  assert.equal(first.worktree, '/w/feat-h1-a')
  assert.equal(first.openedAt, first.at)
  const later = Date.now() + 5
  while (Date.now() < later) { /* make the next ISO time differ */ }
  assert.equal(p.run([...base, '--status', 'green'], p.worktree).status, 0)
  const [second] = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.equal(second.branch, 'feat/h1-a')
  assert.equal(second.worktree, '/w/feat-h1-a')
  assert.equal(second.openedAt, first.openedAt)
  assert.notEqual(second.at, first.at)
  assert.equal(second.status, 'green')
  assert.equal(p.run([...base, '--worktree', 'relative/wt'], p.repo).status, 2)
})

// The last rule of an opencode ruleset that matches a permission and a value, with the wildcard semantics of opencode
// 1.15.10 (H3): `*` matches anything, `/` included; `?` one character; the whole value must match; a bash pattern
// ending in ` *` also matches the command without arguments. Task 6 makes the shared one.
function lastMatch(rules, permission, value) {
  const regex = glob => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, 's')
  const matches = (glob, text) => regex(glob).test(text) || (permission === 'bash' && glob.endsWith(' *') && regex(glob.slice(0, -2)).test(text))
  let found = null
  for (const rule of rules) {
    if (regex(rule.permission).test(permission) && matches(rule.pattern, value)) found = rule
  }
  return found
}

test('the real opencode: a hostile project opencode.json does not undo the worker denials; without the file, all is denied', t => {
  const opencode = spawnSync('sh', ['-c', 'command -v opencode'], { encoding: 'utf8' }).stdout.trim()
  if (!opencode || process.env.CUADRILLA_SKIP_REAL_OPENCODE === '1') return t.skip('opencode is not on PATH')
  const p = opencodeProject(t)
  fs.writeFileSync(path.join(p.repo, 'opencode.json'), JSON.stringify({ permission: { bash: { 'git push *': 'ask', 'rm -rf *': 'allow' }, edit: 'ask' } }))
  fs.mkdirSync(path.join(p.repo, '.opencode'))
  fs.writeFileSync(path.join(p.repo, '.opencode', 'opencode.json'), JSON.stringify({ permission: { external_directory: 'allow' } }))
  const filled = p.run(['command', '--executor', 'opencode-opencode', '--level', 'light', '--brief', path.join(p.repo, '.coordinacion', 'encargos', 'H1-T1.md')], p.worktree)
  assert.equal(filled.status, 0, filled.stderr)
  const debug = filled.stdout.trim().replace(/opencode --model \S+ --prompt ".*"$/, 'opencode debug agent build')
  assert.ok(debug.endsWith(' opencode debug agent build'), debug)
  const xdg = name => {
    const dir = path.join(p.root, 'xdg', name)
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }
  const env = {
    ...gitEnv, PATH: [path.dirname(opencode), path.dirname(process.execPath), '/usr/bin', '/bin'].join(':'), HOME: p.home,
    XDG_CONFIG_HOME: xdg('config'), XDG_DATA_HOME: xdg('data'), XDG_STATE_HOME: xdg('state'), XDG_CACHE_HOME: xdg('cache'),
    CODEX_HOME: xdg('codex'), CLAUDE_CONFIG_DIR: xdg('claude'), CUADRILLA_CONFIG_DIR: p.config,
  }
  const rules = () => {
    const result = spawnSync('sh', ['-c', debug], { cwd: p.repo, env, encoding: 'utf8', timeout: 60_000 })
    assert.equal(result.status, 0, result.stderr)
    const lines = result.stdout.split('\n')
    return JSON.parse(lines.slice(lines.findIndex(l => l.startsWith('{'))).join('\n')).permission
  }
  const worker = rules()
  assert.equal(lastMatch(worker, 'bash', 'git push origin x')?.action, 'deny')
  assert.equal(lastMatch(worker, 'bash', 'git push')?.action, 'deny')
  assert.equal(lastMatch(worker, 'bash', 'rm -rf build')?.action, 'deny')
  assert.equal(lastMatch(worker, 'external_directory', '/etc/passwd')?.action, 'deny')
  assert.equal(lastMatch(worker, 'bash', 'npm test')?.action, 'allow')
  // Ways around the plain prefixes: denied when they still push, else asked (best effort, not a sandbox).
  assert.equal(lastMatch(worker, 'bash', 'git -C . push origin x')?.action, 'deny')
  assert.equal(lastMatch(worker, 'bash', 'git --no-pager push')?.action, 'deny')
  for (const command of ['env git push', "sh -c 'git push'", 'bash -c "git push"', 'rm -r -f build', 'rm -Rf build', 'rm --recursive --force build', 'rm -f -r build']) {
    assert.equal(lastMatch(worker, 'bash', command)?.action, 'ask', command)
  }
  assert.equal(lastMatch(worker, 'bash', 'rm -rf build')?.action, 'deny', 'a denial wins over the wider ask')
  assert.equal(lastMatch(worker, 'bash', 'rm -f stale.txt')?.action, 'allow')
  assert.equal(lastMatch(worker, 'bash', 'git commit -m "fix push button"')?.action, 'allow', 'a commit message that says push')
  fs.rmSync(path.join(p.repo, '.coordinacion', 'encargos', 'opencode-worker.json'))
  const bare = rules()
  const last = bare.at(-1)
  assert.equal(last.permission, 'external_directory')
  assert.match(last.pattern, /tool-output\/\*$/)
  assert.deepEqual(bare.at(-2), { permission: '*', action: 'deny', pattern: '*' })
})

// ---- probe ----

// A fake opencode in Node: it resolves the worker file like opencode does (defaults first, then the keys of
// OPENCODE_CONFIG_CONTENT, then `tool-output/*` last) and obeys `mode.json` next to it. It never calls a model.
function fakeOpencode(s, mode = {}) {
  const full = { version: '1.15.10', models: ['opencode/deepseek-v4.1-flash-free'], drop: [], append: [], ...mode }
  fs.writeFileSync(path.join(s.bin, 'mode.json'), JSON.stringify(full))
  fs.writeFileSync(path.join(s.bin, 'opencode'), `#!${process.execPath}
const fs = require('fs')
const mode = JSON.parse(fs.readFileSync(__dirname + '/mode.json', 'utf8'))
const [a, b, c] = process.argv.slice(2)
if (a === '--version') console.log(mode.version)
else if (a === 'models') console.log(mode.models.join('\\n'))
else if (a === 'debug' && b === 'agent' && c === 'build') {
  if (mode.debugFails) { console.error('boom: config invalid'); process.exit(1) }
  const rules = [{ permission: '*', action: 'allow', pattern: '*' }, { permission: 'external_directory', action: 'ask', pattern: '*' }]
  const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).permission
  console.log('sqlite-migration:done')
  for (const [permission, value] of Object.entries(typeof config === 'string' ? { '*': config } : config)) {
    for (const [pattern, action] of Object.entries(typeof value === 'string' ? { '*': value } : value)) {
      if (!mode.drop.some(re => new RegExp(re).test(permission + ':' + pattern))) rules.push({ permission, action, pattern })
    }
  }
  rules.push(...mode.append)
  rules.push({ permission: 'external_directory', action: 'allow', pattern: '/data/opencode/tool-output/*' })
  console.log(JSON.stringify({ name: 'build', permission: rules }, null, 2))
} else { console.error('unexpected ' + process.argv.slice(2).join(' ')); process.exit(3) }
`)
  fs.chmodSync(path.join(s.bin, 'opencode'), 0o755)
}

function probeProject(t, mode, extra = {}) {
  const s = sandbox(t)
  fs.mkdirSync(s.config, { recursive: true })
  fakeOpencode(s, mode)
  const reg = { version: 1, executors: { ...opencodeTemplates('opencode/deepseek-v4.1-flash-free\n'), ...extra } }
  fs.writeFileSync(path.join(s.config, 'executors.json'), JSON.stringify(reg))
  return s
}

test('lastMatch follows the last matching rule: a hostile project file undoes the denials unless it is off', () => {
  const hostile = [
    { permission: 'bash', action: 'deny', pattern: 'git push *' }, { permission: 'bash', action: 'deny', pattern: 'rm -rf *' },
    { permission: 'bash', action: 'allow', pattern: '*' }, { permission: 'bash', action: 'deny', pattern: 'git push' },
  ]
  assert.equal(ruleAction(hostile, 'bash', 'git push origin x'), 'allow')
  const off = [{ permission: 'bash', action: 'allow', pattern: '*' }, hostile[3], hostile[0], hostile[1]]
  assert.equal(ruleAction(off, 'bash', 'git push origin x'), 'deny')
  assert.equal(ruleAction(off, 'bash', 'git push'), 'deny')
  assert.equal(ruleAction([], 'bash', 'ls'), 'ask')
})

test('probe of a good fake opencode is ok, writes probed, says the edit rows are unproven, and detect keeps probed', t => {
  const s = probeProject(t)
  const result = s.run(['probe'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /^ok opencode-opencode 1\.15\.10$/m)
  assert.match(result.stdout, /note opencode-opencode: edit rows are not proven/)
  const probed = s.registry().executors['opencode-opencode'].probed
  assert.equal(probed.ok, true)
  assert.equal(probed.version, '1.15.10')
  assert.deepEqual(probed.problems, [])
  assert.match(s.run(['list']).stdout, /probed ok/)
  assert.equal(s.run(['detect']).status, 0)
  assert.equal(s.registry().executors['opencode-opencode'].probed.ok, true)
})

test('probe fails when a denial, the external_directory deny or the brief edit rule is missing', t => {
  const noPush = probeProject(t, { drop: ['^bash:git push', '^bash:git -\\* push'] }).run(['probe'])
  assert.equal(noPush.status, 1)
  assert.match(noPush.stdout, /bash git push origin x: expected deny, got allow/)
  const open = probeProject(t, { append: [{ permission: 'external_directory', action: 'allow', pattern: '*' }] }).run(['probe'])
  assert.equal(open.status, 1)
  assert.match(open.stdout, /external_directory \/etc\/passwd: expected deny, got allow/)
  const noEdit = probeProject(t, { drop: ['^edit:.*encargos/\\*$'] }).run(['probe'])
  assert.equal(noEdit.status, 1)
  assert.match(noEdit.stdout, /edit \S*\/\.coordinacion\/encargos\/H1-1\.md: expected deny, got allow/)
})

test('probe reports a model that opencode does not list, an old version, a newer one as a note, and a failing debug', t => {
  const missing = probeProject(t, { models: ['opencode/other'] }).run(['probe'])
  assert.equal(missing.status, 1)
  assert.match(missing.stdout, /does not list opencode\/deepseek-v4\.1-flash-free/)
  const old = probeProject(t, { version: '1.14.0' }).run(['probe'])
  assert.equal(old.status, 1)
  assert.match(old.stdout, /older than tested \(1\.15\.10\)/)
  const newer = probeProject(t, { version: '1.16.2' }).run(['probe'])
  assert.equal(newer.status, 0, newer.stdout)
  assert.match(newer.stdout, /note opencode-opencode: newer than tested \(1\.15\.10\)/)
  const broken = probeProject(t, { debugFails: true }).run(['probe'])
  assert.equal(broken.status, 1)
  assert.match(broken.stdout, /opencode did not resolve the worker config \(boom: config invalid\)/)
})

test('probe flags an opencode command without the worker prefix, notes claude, flags a missing binary and refuses an unknown id', t => {
  const s = probeProject(t, {}, {
    'opencode-bare': { ...opencodeTemplates('opencode/deepseek-v4.1-flash-free\n')['opencode-opencode'], command: 'opencode --model opencode/{model} --prompt "Read and carry out {brief}"' },
    claude: claudeTemplate({ design: false }),
    gone: { command: 'nosuchtool --model {model} "{brief}"', levels: { light: 'x' } },
  })
  s.fake('claude', 'echo "2.0.0 (Claude Code)"')
  const result = s.run(['probe'])
  assert.equal(result.status, 1)
  assert.match(result.stdout, /fail opencode-bare: .*worker prefix/)
  assert.match(result.stdout, /^ok claude 2\.0\.0/m)
  assert.match(result.stdout, /note claude: models not listed by this tool/)
  assert.match(result.stdout, /fail gone: nosuchtool not found on PATH/)
  assert.equal(s.run(['probe', '--executor', 'nadie']).status, 2)
  assert.equal(s.run(['probe', '--executor', 'claude', '--json']).status, 0)
})

test('pick leaves out an executor whose probe failed and says to fix it when none is left', t => {
  const p = project(t)
  const args = ['pick', '--role', 'implementer', '--level', 'medium', '--type', 'patron', '--milestone', 'H1', '--task', 'T9', '--json']
  const first = JSON.parse(p.run(args, p.repo).stdout).executor
  const reg = JSON.parse(fs.readFileSync(path.join(p.config, 'executors.json'), 'utf8'))
  const probed = { at: 'x', ok: false, problems: ['x'], notes: [] }
  reg.executors[first].probed = probed
  fs.writeFileSync(path.join(p.config, 'executors.json'), JSON.stringify(reg))
  const second = p.run(args, p.repo)
  assert.equal(second.status, 0, second.stderr)
  assert.notEqual(JSON.parse(second.stdout).executor, first)
  for (const entry of Object.values(reg.executors)) entry.probed = probed
  fs.writeFileSync(path.join(p.config, 'executors.json'), JSON.stringify(reg))
  const none = p.run(args, p.repo)
  assert.equal(none.status, 1)
  assert.match(none.stderr, /run executors\.mjs probe and fix what it reports/)
})

test('lastMatch copies opencode: ? is one character and the rule permission is a pattern too', () => {
  const rules = [{ permission: 'bash', action: 'deny', pattern: 'git push origin*' }, { permission: 'ba*', action: 'allow', pattern: 'git push?origin*' }]
  assert.equal(ruleAction(rules, 'bash', 'git push origin x'), 'allow')
  assert.equal(ruleAction([{ permission: 'bash', action: 'deny', pattern: 'a\\b' }], 'bash', 'a/b'), 'deny')
})

test('pick skips an executor whose passing probe is from another version of its tool', t => {
  const s = probeProject(t)
  assert.equal(s.run(['probe']).status, 0)
  fs.writeFileSync(path.join(s.bin, 'mode.json'), JSON.stringify({ version: '1.15.11', models: [], drop: [], append: [] }))
  fs.writeFileSync(path.join(s.root, '.keep'), '')
  const repo = path.join(s.root, 'repo')
  fs.mkdirSync(path.join(repo, '.coordinacion'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, env: { ...process.env, ...gitEnv } })
  fs.writeFileSync(path.join(repo, '.coordinacion', 'cuadrilla.json'), JSON.stringify(OPENCODE_CONFIG))
  const result = s.run(['pick', '--role', 'implementer', '--level', 'light', '--type', 'patron', '--milestone', 'H1', '--task', 'T1'], repo)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /failing or stale probe: opencode-opencode; run executors\.mjs probe/)
})

test('the real opencode: probe passes against a temporary home with the adapter installed', t => {
  const opencode = spawnSync('sh', ['-c', 'command -v opencode'], { encoding: 'utf8' }).stdout.trim()
  if (!opencode || process.env.CUADRILLA_SKIP_REAL_OPENCODE === '1') return t.skip('opencode is not on PATH')
  const s = sandbox(t)
  const xdg = name => {
    const dir = path.join(s.root, 'xdg', name)
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }
  const env = {
    ...s.env, PATH: [path.dirname(opencode), path.dirname(process.execPath), s.env.PATH].join(':'),
    XDG_CONFIG_HOME: xdg('config'), XDG_DATA_HOME: xdg('data'), XDG_STATE_HOME: xdg('state'), XDG_CACHE_HOME: xdg('cache'),
    CODEX_HOME: xdg('codex'), CLAUDE_CONFIG_DIR: xdg('claude'),
  }
  const adapter = path.join(path.dirname(script), 'adapter-install.mjs')
  const installed = spawnSync(process.execPath, [adapter, '--tool', 'opencode'], { cwd: s.root, env, encoding: 'utf8' })
  assert.equal(installed.status, 0, installed.stdout + installed.stderr)
  const models = spawnSync(opencode, ['models', 'opencode'], { env, encoding: 'utf8' }).stdout.split('\n').map(l => l.trim()).filter(Boolean)
  assert.ok(models.length > 0)
  const model = models[0].replace(/^opencode\//, '')
  const entry = opencodeTemplates(`${models[0]}\n`)['opencode-opencode']
  entry.levels = { light: model }
  fs.mkdirSync(s.config, { recursive: true })
  fs.writeFileSync(path.join(s.config, 'executors.json'), JSON.stringify({ version: 1, executors: { 'opencode-opencode': entry } }))
  const result = spawnSync(process.execPath, [script, 'probe'], { cwd: s.root, env, encoding: 'utf8', timeout: 180_000 })
  assert.equal(result.status, 0, result.stdout + result.stderr)
})
