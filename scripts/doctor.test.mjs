// Tests for doctor.mjs on temporary repositories with a temporary HOME: each check gives ok, warn or fail, and any
// fail makes the exit code 1.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { OPENCODE_STATUS, OPENCODE_WORKER_PREFIX, claudeTemplate } from './lib/executors-known.mjs'
import './lib/test-git-env.mjs'

const scriptsDir = path.dirname(fileURLToPath(import.meta.url))
const INSTALL = path.join(scriptsDir, 'install.mjs')
const DOCTOR = path.join(scriptsDir, 'doctor.mjs')

function tmp(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return fs.realpathSync(dir)
}

// A temporary HOME with git identity, a fake `hc` on PATH, and the project and its worktrees folder trusted.
function setup(t, { registry = true, trusted = true, hc = true } = {}) {
  const home = tmp(t, 'cuadrilla-doctor-home-')
  fs.writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = Test\n\temail = test@example.com\n')
  const bin = path.join(home, 'bin')
  fs.mkdirSync(bin)
  if (hc) fs.writeFileSync(path.join(bin, 'hc'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const env = {
    ...process.env,
    HOME: home,
    GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    CUADRILLA_CONFIG_DIR: path.join(home, 'cfg'),
    PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
  }
  const parent = tmp(t, 'cuadrilla-doctor-')
  const dir = path.join(parent, 'app')
  fs.mkdirSync(dir)
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(r.stderr)
    return r.stdout.trim()
  }
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(dir, 'app.js'), '1\n')
  git('add', '-A')
  git('commit', '-q', '--no-verify', '-m', 'init')
  if (registry) {
    fs.mkdirSync(env.CUADRILLA_CONFIG_DIR)
    fs.writeFileSync(path.join(env.CUADRILLA_CONFIG_DIR, 'executors.json'), JSON.stringify({ version: 1, executors: { a: { command: 'a {brief}' } } }))
  }
  if (trusted) fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects: { [parent]: { hasTrustDialogAccepted: true } } }))
  return { env, dir, git, home }
}

function installed(t, opts) {
  const s = setup(t, opts)
  const r = spawnSync(process.execPath, [INSTALL, '--project', s.dir], { env: s.env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return s
}

function doctor(env, dir) {
  const r = spawnSync(process.execPath, [DOCTOR, '--project', dir, '--json'], { env, encoding: 'utf8' })
  const checks = JSON.parse(r.stdout)
  return { code: r.status, checks, by: id => checks.find(c => c.id === id) }
}

test('a fresh install with registry, hc and trust has no warn or fail', t => {
  const { env, dir } = installed(t)
  const r = doctor(env, dir)
  assert.equal(r.code, 0)
  assert.deepEqual(r.checks.filter(c => c.status !== 'ok').map(c => `${c.id}: ${c.message}`), [])
  for (const id of ['node', 'git', 'config', 'version', 'hooks', 'lock', 'registry', 'hc', 'trust', 'mergeoptions']) assert.ok(r.by(id), id)
})

test('the text output names each check and its state', t => {
  const { env, dir } = installed(t)
  const r = spawnSync(process.execPath, [DOCTOR, '--project', dir], { env, encoding: 'utf8' })
  assert.equal(r.status, 0)
  assert.match(r.stdout, /^ok\s+config/m)
})

test('without an executor registry: warn', t => {
  const { env, dir } = installed(t, { registry: false })
  const r = doctor(env, dir)
  assert.equal(r.code, 0)
  assert.equal(r.by('registry').status, 'warn')
  assert.match(r.by('registry').next, /executors\.mjs detect/)
})

test('an executor marked missing: warn', t => {
  const { env, dir } = installed(t)
  fs.writeFileSync(path.join(env.CUADRILLA_CONFIG_DIR, 'executors.json'), JSON.stringify({ version: 1, executors: { a: { command: 'a', missing: true } } }))
  assert.equal(doctor(env, dir).by('registry').status, 'warn')
})

test('a claude executor whose command lacks the denials: warn naming it (D10)', t => {
  const { env, dir } = installed(t)
  const file = path.join(env.CUADRILLA_CONFIG_DIR, 'executors.json')
  const bare = { command: 'claude --model {model} --permission-mode auto "Read and carry out {brief}"', levels: { medium: 'sonnet' } }
  fs.writeFileSync(file, JSON.stringify({ version: 1, executors: { claude: bare, other: { command: 'x {brief}' } } }))
  const r = doctor(env, dir)
  assert.equal(r.by('registry').status, 'warn')
  assert.match(r.by('registry').message, /claude.*--disallowedTools/)
  assert.match(r.by('registry').message, /Bash\(git push:\*\)/)
  assert.match(r.by('registry').next, /executors\.mjs detect/)
  const denied = { ...bare, command: claudeTemplate({ design: false }).command }
  fs.writeFileSync(file, JSON.stringify({ version: 1, executors: { claude: denied } }))
  assert.equal(doctor(env, dir).by('registry').status, 'ok')
})

test('the claude denials must be arguments of --disallowedTools, through env or a path and in either quotes (D10)', t => {
  const { env, dir } = installed(t)
  const file = path.join(env.CUADRILLA_CONFIG_DIR, 'executors.json')
  const rules = ['Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(sudo:*)', 'Bash(docker system prune:*)', 'Bash(docker volume prune:*)']
  const status = command => {
    fs.writeFileSync(file, JSON.stringify({ version: 1, executors: { mine: { command, levels: { medium: 'sonnet' } } } }))
    return doctor(env, dir).by('registry')
  }
  const single = rules.map(r => `'${r}'`).join(' ')
  assert.equal(status(`env FOO=1 /usr/local/bin/claude --disallowedTools ${single} --model {model} "Read and carry out {brief}"`).status, 'ok')
  const inPrompt = status(`env FOO=1 /usr/local/bin/claude --model {model} "Read and carry out {brief}; never ${rules.map(r => `"${r}"`).join(' ')}"`)
  assert.equal(inPrompt.status, 'warn', 'rules outside --disallowedTools do not count')
  assert.match(inPrompt.message, /mine/)
  const afterFlag = status(`claude --disallowedTools "${rules[0]}" --model {model} ${rules.slice(1).map(r => `"${r}"`).join(' ')} "Read and carry out {brief}"`)
  assert.equal(afterFlag.status, 'warn', 'the list ends at the next flag')
  assert.equal(status('/opt/bin/claude-wrapper --model {model}').status, 'ok', 'another binary is not judged')
})

test('an opencode executor with another status than OPENCODE_STATUS, or without the worker prefix: warn (D12, D17)', t => {
  const { env, dir } = installed(t)
  const file = path.join(env.CUADRILLA_CONFIG_DIR, 'executors.json')
  const good = `${OPENCODE_WORKER_PREFIX}opencode --model x/{model} --prompt "Read and carry out {brief}"`
  const entry = (status, command = good) => ({ command, levels: { light: 'm' }, status })
  const other = OPENCODE_STATUS === 'verified' ? 'experimental' : 'verified'
  const write = executors => fs.writeFileSync(file, JSON.stringify({ version: 1, executors }))
  write({ 'opencode-y': entry(OPENCODE_STATUS) })
  assert.equal(doctor(env, dir).by('registry').status, 'ok')
  write({ 'opencode-x': entry(other), 'opencode-y': entry(OPENCODE_STATUS) })
  let r = doctor(env, dir).by('registry')
  assert.equal(r.status, 'warn')
  assert.match(r.message, /opencode-x/)
  assert.doesNotMatch(r.message, /opencode-y/)
  assert.equal(r.next, 'run node .coordinacion/scripts/executors.mjs detect')
  write({ mine: entry(OPENCODE_STATUS, 'opencode --model x/{model} --prompt "Read and carry out {brief}"'), 'opencode-y': entry(OPENCODE_STATUS) })
  r = doctor(env, dir).by('registry')
  assert.equal(r.status, 'warn')
  assert.match(r.message, /mine/)
  assert.doesNotMatch(r.message, /opencode-y/)
  assert.equal(r.next, 'run node .coordinacion/scripts/executors.mjs detect')
})

test('an invalid cuadrilla.json: fail and exit 1', t => {
  const { env, dir } = installed(t)
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ version: 1, areas: [] }))
  const r = doctor(env, dir)
  assert.equal(r.code, 1)
  assert.equal(r.by('config').status, 'fail')
})

test('a project without cuadrilla.json: warn, not set up', t => {
  const { env, dir } = setup(t)
  const r = doctor(env, dir)
  assert.equal(r.code, 0)
  assert.equal(r.by('config').status, 'warn')
  assert.match(r.by('config').next, /init/)
})

test('an older installed version: warn with init --update', t => {
  const { env, dir } = installed(t)
  const file = path.join(dir, '.coordinacion/cuadrilla.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), cuadrillaVersion: '0.6.0' }))
  const r = doctor(env, dir)
  assert.equal(r.by('version').status, 'warn')
  assert.match(r.by('version').next, /--update/)
})

test('a linked hook that is not executable: fail', t => {
  const { env, dir } = installed(t)
  fs.chmodSync(path.join(dir, '.coordinacion/hooks/pre-commit'), 0o644)
  const r = doctor(env, dir)
  assert.equal(r.code, 1)
  assert.equal(r.by('hooks').status, 'fail')
  assert.match(r.by('hooks').message, /executable/)
})

test('hooks not linked: fail; behind husky with the line: ok; husky without it: warn', t => {
  const { env, dir, git } = installed(t)
  git('config', '--unset', 'core.hooksPath')
  assert.equal(doctor(env, dir).by('hooks').status, 'fail')
  fs.mkdirSync(path.join(dir, '.husky'))
  fs.writeFileSync(path.join(dir, '.husky/pre-commit'), 'npm test\n')
  assert.equal(doctor(env, dir).by('hooks').status, 'warn')
  fs.writeFileSync(path.join(dir, '.husky/pre-commit'), 'node .coordinacion/scripts/hook.mjs pre-commit\n')
  fs.writeFileSync(path.join(dir, '.husky/pre-merge-commit'), 'node .coordinacion/scripts/hook.mjs pre-merge-commit\n')
  assert.equal(doctor(env, dir).by('hooks').status, 'ok')
})

test('a guard edited by hand: warn naming the file', t => {
  const { env, dir } = installed(t)
  fs.appendFileSync(path.join(dir, '.coordinacion/scripts/run.mjs'), '// mine\n')
  const r = doctor(env, dir)
  assert.equal(r.by('lock').status, 'warn')
  assert.match(r.by('lock').message, /run\.mjs/)
})

test('without --no-ff in the base branch mergeoptions: fail', t => {
  const { env, dir, git } = installed(t)
  git('config', '--unset', 'branch.main.mergeoptions')
  const r = doctor(env, dir)
  assert.equal(r.code, 1)
  assert.equal(r.by('mergeoptions').status, 'fail')
})

test('without hc: warn, single executor mode', t => {
  const { env, dir } = installed(t, { hc: false })
  const r = doctor(env, dir)
  assert.equal(r.by('hc').status, 'warn')
  assert.match(r.by('hc').message, /single executor/)
})

test('without folder trust: warn with the folder to open', t => {
  const { env, dir, home } = installed(t, { trusted: false })
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects: {} }))
  const r = doctor(env, dir)
  const trust = r.checks.filter(c => c.id === 'trust')
  assert.equal(trust.length, 1)
  assert.equal(trust[0].status, 'warn')
  assert.match(trust[0].next, new RegExp(`open claude once in ${dir}`))
})

test('worktrees and size: warn about the old folder, a .dockerignore without .cuadrilla and long shared files', t => {
  const { env, dir } = installed(t)
  assert.equal(doctor(env, dir).by('worktrees').status, 'ok')
  assert.equal(doctor(env, dir).by('size').status, 'ok')
  fs.writeFileSync(path.join(dir, '.dockerignore'), 'node_modules\n')
  fs.appendFileSync(path.join(dir, '.coordinacion/decisiones.md'), 'x'.repeat(120 * 1024))
  const r = doctor(env, dir)
  assert.match(r.by('worktrees').message, /\.dockerignore/)
  assert.match(r.by('size').message, /decisiones\.md \(12\d KB\)/)
  fs.writeFileSync(path.join(dir, '.dockerignore'), 'node_modules\n.cuadrilla/\n')
  assert.equal(doctor(env, dir).by('worktrees').status, 'ok')
  fs.mkdirSync(`${dir}-worktrees`)
  assert.match(doctor(env, dir).by('worktrees').message, /before 1\.5/)
})

test('usage errors exit 2 with a next: line', () => {
  const r = spawnSync(process.execPath, [DOCTOR, '--bogus'], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /next: /)
})

test('a kept script recorded in the lock: warn naming it', t => {
  const { env, dir } = installed(t)
  const lockFile = path.join(dir, '.coordinacion/cuadrilla-lock.json')
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'))
  lock.kept = { '.coordinacion/scripts/repeat.mjs': { hash: 'a'.repeat(64), reason: 'edited by hand' } }
  fs.writeFileSync(lockFile, JSON.stringify(lock))
  const r = doctor(env, dir)
  assert.equal(r.by('lock').status, 'warn')
  assert.match(r.by('lock').message, /kept.*repeat\.mjs/)
})

test('an installed script that differs from the plugin: warn naming it', t => {
  const { env, dir } = installed(t)
  const file = path.join(dir, '.coordinacion/scripts/run.mjs')
  fs.appendFileSync(file, '// mine\n')
  const r = doctor(env, dir)
  assert.equal(r.by('scripts').status, 'warn')
  assert.match(r.by('scripts').message, /run\.mjs/)
  fs.writeFileSync(file, fs.readFileSync(path.join(scriptsDir, 'run.mjs')))
  assert.equal(doctor(env, dir).by('scripts').status, 'ok')
})

test('a versioned hooks folder that core.hooksPath does not use: warn', t => {
  const { env, dir } = installed(t)
  fs.mkdirSync(path.join(dir, '.githooks'))
  fs.writeFileSync(path.join(dir, '.githooks/pre-commit'), '#!/bin/sh\n', { mode: 0o755 })
  const r = doctor(env, dir)
  assert.equal(r.by('hooksfolder').status, 'warn')
  assert.match(r.by('hooksfolder').message, /\.githooks/)
})

test('adapter: only with opencode or codex on PATH; warn with the adapter-install line until it is installed', t => {
  const { env: base, dir, home } = installed(t)
  const env = { ...base, XDG_CONFIG_HOME: path.join(home, 'xdg-config'), CODEX_HOME: path.join(home, 'codex') }
  assert.equal(doctor(env, dir).by('adapter'), undefined, 'no adapter check without the binaries')
  const ADAPTER = path.join(scriptsDir, 'adapter-install.mjs')
  for (const tool of ['opencode', 'codex']) {
    fs.writeFileSync(path.join(home, 'bin', tool), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const before = doctor(env, dir).by('adapter')
    assert.equal(before.status, 'warn', tool)
    assert.match(before.message, new RegExp(tool))
    assert.equal(before.next, `from your git clone of cuadrilla: node <clone>/scripts/adapter-install.mjs --tool ${tool}`)
    const r = spawnSync(process.execPath, [ADAPTER, '--tool', tool], { env, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(doctor(env, dir).by('adapter').status, 'ok', tool)
  }
  fs.rmSync(path.join(env.XDG_CONFIG_HOME, 'opencode', 'commands', 'cuadrilla-siguiente.md'))
  const missing = doctor(env, dir).by('adapter')
  assert.equal(missing.status, 'warn')
  assert.match(missing.message, /cuadrilla-siguiente\.md/)
  assert.match(missing.next, /--tool opencode$/)
})

test('adapter: a real cuadrilla folder of the owner or a broken link is not the adapter', t => {
  const { env: base, dir, home } = installed(t)
  const env = { ...base, XDG_CONFIG_HOME: path.join(home, 'xdg-config'), CODEX_HOME: path.join(home, 'codex') }
  fs.writeFileSync(path.join(home, 'bin', 'opencode'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const r = spawnSync(process.execPath, [path.join(scriptsDir, 'adapter-install.mjs'), '--tool', 'opencode'], { env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stdout)
  const link = path.join(home, '.agents', 'skills', 'cuadrilla')
  fs.rmSync(link)
  fs.mkdirSync(link)
  fs.writeFileSync(path.join(link, 'SKILL.md'), 'mine\n')
  const own = doctor(env, dir).by('adapter')
  assert.equal(own.status, 'warn')
  assert.match(own.message, /not a link/)
  fs.rmSync(link, { recursive: true })
  fs.symlinkSync(path.join(home, 'gone'), link)
  const broken = doctor(env, dir).by('adapter')
  assert.equal(broken.status, 'warn')
  assert.match(broken.message, /broken/)
  assert.match(broken.next, /<clone>\/scripts\/adapter-install\.mjs --tool opencode$/)
})
