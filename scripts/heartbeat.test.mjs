// Pruebas de heartbeat.mjs: funciones puras y el script sobre repositorios git temporales, con `hc` y `herdr` falsos
// al principio del PATH. El script se copia dentro de `.coordinacion/scripts/` como en un proyecto real.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { classifyTerminal, dueBranches, heartbeatMessage, listBranches, runLoop, staleBranches } from './heartbeat.mjs'

const scriptsDir = path.dirname(fileURLToPath(import.meta.url))
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  // Sin mantenimiento automático: el `git maintenance --detach` de cada commit puede escribir en el repo
  // mientras `rmSync` lo borra (ENOTEMPTY).
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
}

const MIN = 60_000
const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'echo checked', e2e: null, stress: null },
  e2eTriggers: [],
}

// Variables de entorno con la fecha de hace `minutes` minutos.
const ago = minutes => {
  const date = new Date(Date.now() - minutes * MIN).toISOString()
  return { ...gitEnv, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date }
}

// Repo temporal con `main` (un commit de hace 40 min) y las ramas de `branches` (nombre → minutos desde su último
// commit; con `merged: true` apuntan a `main` sin commit propio). `fakeHc` y `fakeHerdr` son el cuerpo de un `sh`.
function repo(t, { extra = {}, branches = {}, fakeHc = 'exit 0', fakeHerdr = 'exit 0' } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-heartbeat-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env })
  git(gitEnv, 'init', '-q', '-b', 'main')
  const coord = path.join(dir, '.coordinacion')
  fs.mkdirSync(path.join(coord, 'scripts', 'lib'), { recursive: true })
  for (const f of fs.readdirSync(scriptsDir)) if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, f), path.join(coord, 'scripts', f))
  for (const f of fs.readdirSync(path.join(scriptsDir, 'lib'))) {
    if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, 'lib', f), path.join(coord, 'scripts', 'lib', f))
  }
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra }))
  git(ago(40), 'add', '-A')
  git(ago(40), 'commit', '-q', '-m', 'chore: first')
  for (const [name, { minutes, merged = false }] of Object.entries(branches)) {
    git(ago(minutes), 'checkout', '-q', '-b', name, 'main')
    if (!merged) {
      fs.writeFileSync(path.join(dir, `${name.replace('/', '-')}.txt`), name)
      git(ago(minutes), 'add', '-A')
      git(ago(minutes), 'commit', '-q', '-m', `feat: ${name}`)
    }
    git(gitEnv, 'checkout', '-q', 'main')
  }
  const bin = path.join(dir, '..', `${path.basename(dir)}-bin`)
  fs.mkdirSync(bin)
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }))
  const log = path.join(bin, 'calls.log')
  for (const [name, body] of [['hc', fakeHc], ['herdr', fakeHerdr]]) {
    const script = typeof body === 'function' ? body(dir) : body
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> "${log}"\n${script}\n`, { mode: 0o755 })
  }
  // Read-only terminal queries (`hc ls|get|read`) are not deliveries: they are left out of the list.
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(l => l && !/^hc (ls|get|read)\b/.test(l)) : [])
  const run = (...args) =>
    spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/heartbeat.mjs'), ...args], {
      encoding: 'utf8',
      cwd: dir,
      env: { ...gitEnv, PATH: `${bin}${path.delimiter}${process.env.PATH}`, CUADRILLA_HC: path.join(bin, 'hc'), CUADRILLA_NO_NOTIFY: '1' },
      timeout: 30_000,
    })
  return { dir, git: (...args) => git(gitEnv, ...args), calls, run }
}

const branch = (name, overrides = {}) => ({ name, sha: 'a'.repeat(40), lastActivity: 0, merged: false, worktree: null, ...overrides })

test('staleBranches keeps unmerged and merged-with-worktree branches past the threshold', () => {
  const now = 100 * MIN
  const staleMs = 20 * MIN
  const branches = [
    branch('old-unmerged', { lastActivity: now - 25 * MIN }),
    branch('fresh-unmerged', { lastActivity: now - 5 * MIN }),
    branch('exactly-stale', { lastActivity: now - 20 * MIN }),
    branch('old-merged', { lastActivity: now - 25 * MIN, merged: true }),
    branch('old-merged-live', { lastActivity: now - 25 * MIN, merged: true, worktree: '/w/x' }),
    branch('fresh-merged-live', { lastActivity: now - 1 * MIN, merged: true, worktree: '/w/y' }),
    branch('old-unmerged-live', { lastActivity: now - 25 * MIN, worktree: '/w/z' }),
  ]
  assert.deepEqual(
    staleBranches(branches, { now, staleMs }).map(b => b.name),
    ['old-unmerged', 'exactly-stale', 'old-merged-live', 'old-unmerged-live'],
  )
})

test('dueBranches skips a branch and commit notified to the same consumer less than repeatMinutes ago, but not to another consumer', () => {
  const now = 100 * MIN
  const repeatMs = 30 * MIN
  const a = branch('a', { sha: '1'.repeat(40) })
  const b = branch('b', { sha: '2'.repeat(40) })
  const notified = {
    [`hc:coord:a@${'1'.repeat(40)}`]: now - 10 * MIN, // reciente: no toca
    [`hc:coord:b@${'0'.repeat(40)}`]: now - 10 * MIN, // otro commit de b: toca
  }
  assert.deepEqual(dueBranches([a, b], { notified, now, repeatMs, consumer: 'hc:coord' }).map(x => x.name), ['b'])
  assert.deepEqual(dueBranches([a, b], { notified, now, repeatMs, consumer: 'herdr:x' }).map(x => x.name), ['a', 'b'])
  assert.deepEqual(dueBranches([a], { notified, now: now + 20 * MIN, repeatMs, consumer: 'hc:coord' }).map(x => x.name), ['a'])
})

test('heartbeatMessage lists every branch with its minutes, state and worktree', () => {
  const now = 100 * MIN
  const message = heartbeatMessage(
    [
      branch('feat/x', { lastActivity: now - 30 * MIN - 59_000 }),
      branch('feat/y', { lastActivity: now - 45 * MIN, merged: true, worktree: '/w/y' }),
    ],
    now,
  )
  assert.equal(
    message,
    'LATIDO: feat/x sin actividad desde hace 30 min (sin merge); LATIDO: feat/y sin actividad desde hace 45 min (mergeada con worktree vivo, worktree /w/y)',
  )
})

test('--once --hc coord sends one message for the stale branch', t => {
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const result = run('--hc', 'coord', '--once')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(calls(), ['hc send coord LATIDO: feat/x sin actividad desde hace 30 min (sin merge)'])
})

test('--once --herdr sends the message with herdr agent prompt', t => {
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const result = run('--herdr', 'jefe', '--once')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(calls(), ['herdr agent prompt jefe LATIDO: feat/x sin actividad desde hace 30 min (sin merge)'])
})

test('does not repeat the same branch and commit before repeatMinutes', t => {
  const { dir, run, calls, git } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  assert.equal(run('--hc', 'coord', '--once').status, 0)
  assert.equal(run('--hc', 'coord', '--once').status, 0)
  assert.equal(calls().length, 1)
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.git', 'cuadrilla', 'heartbeat.json'), 'utf8'))
  const sha = git('rev-parse', 'feat/x').trim()
  assert.deepEqual(Object.keys(state).filter(k => k !== 'terminals'), [`hc:coord:feat/x@${sha}`])
  // Pasado repeatMinutes (30) se vuelve a avisar: el aviso anterior se retrasa a hace 31 min.
  state[`hc:coord:feat/x@${sha}`] = Date.now() - 31 * MIN
  fs.writeFileSync(path.join(dir, '.git', 'cuadrilla', 'heartbeat.json'), JSON.stringify(state))
  assert.equal(run('--hc', 'coord', '--once').status, 0)
  assert.equal(calls().length, 2)
})

test('ignores keepBranches and merged branches without worktree, and reports merged ones with their worktree', t => {
  const { dir, run, calls, git } = repo(t, {
    extra: { keepBranches: ['keep/*'] },
    branches: {
      'keep/a': { minutes: 30 },
      'merged/b': { minutes: 30, merged: true },
      'merged/c': { minutes: 30, merged: true },
    },
  })
  const wt = path.join(path.dirname(dir), `${path.basename(dir)}-wt`)
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }))
  git('worktree', 'add', '-q', wt, 'merged/c')
  const result = run('--hc', 'coord', '--once')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(calls(), [`hc send coord LATIDO: merged/c sin actividad desde hace 30 min (mergeada con worktree vivo, worktree ${fs.realpathSync(wt)})`])
})

test('--exit-on-stale --once exits 1 with the message, and 0 when nothing is stale', t => {
  const stale = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const result = stale.run('--exit-on-stale', '--as', 'sub', '--once')
  assert.equal(result.status, 1, result.stderr)
  assert.equal(result.stdout.trim(), 'LATIDO: feat/x sin actividad desde hace 30 min (sin merge)')
  assert.deepEqual(stale.calls(), [])
  const fresh = repo(t, { branches: { 'feat/x': { minutes: 5 } } })
  const ok = fresh.run('--exit-on-stale', '--as', 'sub', '--once')
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(ok.stdout.trim(), '')
})

test('two consumers are notified independently', t => {
  const { run } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  assert.equal(run('--exit-on-stale', '--as', 'a', '--once').status, 1)
  assert.equal(run('--exit-on-stale', '--as', 'b', '--once').status, 1)
  assert.equal(run('--exit-on-stale', '--as', 'a', '--once').status, 0)
})

test('--branch limits the watch to the given branches', t => {
  const { run } = repo(t, { branches: { 'feat/x': { minutes: 30 }, 'feat/y': { minutes: 30 } } })
  const result = run('--branch', 'feat/y', '--exit-on-stale', '--as', 'c', '--once')
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /feat\/y/)
  assert.doesNotMatch(result.stdout, /feat\/x/)
})

test('keeps going when hc fails', t => {
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } }, fakeHc: 'echo boom >&2; exit 3' })
  const result = run('--hc', 'coord', '--once')
  assert.equal(result.status, 0)
  assert.match(result.stderr, /hc send falló/)
  assert.match(result.stderr, /3/)
  assert.equal(calls().length, 1)
})

test('a failed send is not recorded, so the next pass tries again', t => {
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } }, fakeHc: 'exit 3' })
  run('--hc', 'coord', '--once')
  run('--hc', 'coord', '--once')
  assert.equal(calls().length, 2)
})

test('sends to every transport in one pass', t => {
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const result = run('--hc', 'coord', '--herdr', 'jefe', '--exit-on-stale', '--as', 'sub', '--once')
  assert.equal(result.status, 1, result.stderr)
  assert.equal(calls().length, 2)
})

test('uses staleMinutes and repeatMinutes from cuadrilla.json', t => {
  const { run, calls } = repo(t, { extra: { heartbeat: { staleMinutes: 60 } }, branches: { 'feat/x': { minutes: 30 } } })
  assert.equal(run('--hc', 'coord', '--once').status, 0)
  assert.deepEqual(calls(), [])
})

test('refuses no transport, --exit-on-stale without --as, and unknown options with exit code 2', t => {
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const bad = [
    [],
    ['--once'],
    ['--branch', 'feat/x', '--once'],
    ['--exit-on-stale', '--once'],
    ['--hc', 'coord', '--as', 'a', '--once'],
    ['--exit-on-stale', '--as', 'a:b', '--once'],
    ['--exit-on-stale', '--as', '', '--once'],
    ['--hc', 'coord', '--bogus'],
    ['--hc'],
    ['--hc', ''],
    ['--hc', 'coord', 'extra'],
    ['--exit-on-stale', '--as', 'a', '--as', 'b', '--once'],
  ]
  for (const args of bad) assert.equal(run(...args).status, 2, JSON.stringify(args))
  assert.deepEqual(calls(), [])
})

test('exits 2 outside a repository with cuadrilla.json', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-heartbeat-empty-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const { dir: repoDir } = repo(t)
  const result = spawnSync(process.execPath, [path.join(repoDir, '.coordinacion/scripts/heartbeat.mjs'), '--exit-on-stale', '--as', 'a', '--once'], { encoding: 'utf8', cwd: dir, env: gitEnv })
  assert.equal(result.status, 2)
})

test('listBranches takes the latest of the commit date and the reflog, skips base and kept branches, and honors only', t => {
  const { dir, git } = repo(t, { branches: { 'feat/x': { minutes: 30 }, 'feat/z': { minutes: 30 }, 'keep/a': { minutes: 30 } } })
  // feat/z vuelve a un commit viejo: el commit tiene 40 min, pero el reflog de la rama acaba de moverse.
  git('update-ref', '-m', 'touch', 'refs/heads/feat/z', git('rev-parse', 'main').trim())
  const now = Date.now()
  const list = listBranches(dir, { baseBranch: 'main', keepBranches: ['keep/*'] })
  assert.deepEqual(list.map(b => b.name), ['feat/x', 'feat/z'])
  const [x, z] = list
  assert.ok(Math.abs(now - x.lastActivity - 30 * MIN) < 30_000, String(now - x.lastActivity))
  assert.ok(now - z.lastActivity < 30_000, String(now - z.lastActivity))
  assert.equal(x.merged, false)
  assert.equal(z.merged, true)
  assert.equal(x.worktree, null)
  assert.equal(x.sha, git('rev-parse', 'feat/x').trim())
  assert.deepEqual(listBranches(dir, { baseBranch: 'main', keepBranches: [] }, ['feat/x']).map(b => b.name), ['feat/x'])
})

test('without --once it keeps running after the first pass and SIGTERM exits with 0', async t => {
  const { dir, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const child = spawn(process.execPath, [path.join(dir, '.coordinacion/scripts/heartbeat.mjs'), '--hc', 'coord'], {
    cwd: dir,
    env: { ...gitEnv, PATH: `${path.join(dir, '..', `${path.basename(dir)}-bin`)}${path.delimiter}${process.env.PATH}` },
    stdio: 'ignore',
  })
  t.after(() => child.kill('SIGKILL'))
  const closed = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })))
  const deadline = Date.now() + 20_000
  while (calls().length === 0 && Date.now() < deadline) await new Promise(r => setTimeout(r, 50))
  assert.equal(calls().length, 1)
  assert.equal(child.exitCode, null, 'el proceso debe seguir vivo tras la primera pasada')
  child.kill('SIGTERM')
  assert.deepEqual(await closed, { code: 0, signal: null })
})

test('a merged branch whose worktree directory was deleted by hand is not reported as having a live worktree', t => {
  const { dir, run, calls, git } = repo(t, { branches: { 'merged/c': { minutes: 30, merged: true } } })
  const wt = path.join(path.dirname(dir), `${path.basename(dir)}-wt`)
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }))
  git('worktree', 'add', '-q', wt, 'merged/c')
  fs.rmSync(wt, { recursive: true, force: true })
  const result = run('--hc', 'coord', '--once')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(calls(), [])
  assert.equal(listBranches(dir, { baseBranch: 'main', keepBranches: [] })[0].worktree, null)
})

test('runLoop exits 1 on the first notice, 0 after one pass with --once, and keeps watching after a later pass fails', async () => {
  const outcomes = [false, new Error('git murió'), false, true]
  const errors = []
  let calls = 0
  const pass = () => {
    const outcome = outcomes[calls++]
    if (outcome instanceof Error) throw outcome
    return outcome
  }
  assert.equal(await runLoop(pass, { once: false, everyMs: 5, onError: e => errors.push(e.message) }), 1)
  assert.equal(calls, 4)
  assert.deepEqual(errors, ['git murió'])
  calls = 3
  assert.equal(await runLoop(pass, { once: true, everyMs: 5, onError: () => assert.fail('no debe llamarse') }), 1)
  assert.equal(await runLoop(() => false, { once: true, everyMs: 5, onError: () => {} }), 0)
})

test('runLoop rejects when the first pass fails, even with --once', async () => {
  const boom = () => {
    throw new Error('primera')
  }
  await assert.rejects(runLoop(boom, { once: false, everyMs: 5, onError: () => assert.fail('no debe llamarse') }), /primera/)
  await assert.rejects(runLoop(boom, { once: true, everyMs: 5, onError: () => assert.fail('no debe llamarse') }), /primera/)
})

test('a baseBranch that does not exist is an error, not "everything is unmerged"', t => {
  const { dir, run, calls } = repo(t, { extra: { baseBranch: 'trunk' }, branches: { 'merged/b': { minutes: 30, merged: true } } })
  assert.throws(() => listBranches(dir, { baseBranch: 'trunk', keepBranches: [] }))
  const result = run('--hc', 'coord', '--once')
  assert.equal(result.status, 2)
  assert.match(result.stderr, /heartbeat:/)
  assert.deepEqual(calls(), [])
})

test('--branch with a branch that does not exist says so in stderr and keeps watching the others', t => {
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const result = run('--branch', 'feat/x', '--branch', 'feat/nope', '--hc', 'coord', '--once')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stderr, /--branch feat\/nope no existe/)
  assert.doesNotMatch(result.stderr, /feat\/x no existe/)
  assert.equal(calls().length, 1)
})

test('a pass keeps the notices another process wrote to heartbeat.json meanwhile', t => {
  const { dir, run } = repo(t, {
    branches: { 'feat/x': { minutes: 30 } },
    fakeHc: d => `mkdir -p "${d}/.git/cuadrilla" && printf '{"herdr:otro:feat/y@abc": 99999999999999}' > "${d}/.git/cuadrilla/heartbeat.json"`,
  })
  assert.equal(run('--hc', 'coord', '--once').status, 0)
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.git', 'cuadrilla', 'heartbeat.json'), 'utf8'))
  assert.equal(state['herdr:otro:feat/y@abc'], 99999999999999)
  assert.equal(Object.keys(state).filter(k => k.startsWith('hc:coord:feat/x@')).length, 1)
})

test('a pass drops the notices older than repeatMinutes from heartbeat.json', t => {
  const { dir, run } = repo(t, { branches: { 'feat/x': { minutes: 30 } } })
  const file = path.join(dir, '.git', 'cuadrilla', 'heartbeat.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const now = Date.now()
  fs.writeFileSync(file, JSON.stringify({ 'hc:viejo:a@1': now - 31 * MIN, 'hc:reciente:b@2': now - 5 * MIN }))
  assert.equal(run('--hc', 'coord', '--once').status, 0)
  const keys = Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')))
  assert.ok(!keys.includes('hc:viejo:a@1'), keys.join())
  assert.ok(keys.includes('hc:reciente:b@2'), keys.join())
})

// ---- terminal states ----

// Body of a fake `hc` for `terms`: address -> { detail (hc get --json), screen (hc read), turn (listed by hc ls),
// getFails (hc get exits 1) }.
const fakeTerminals = terms => `case "$1" in
  ls) cat <<'EOF_J'
${JSON.stringify({ terminals: Object.entries(terms).map(([address, t]) => ({ address, state: t.detail.state, turn: t.turn ?? 5 })) })}
EOF_J
  ;;
  get) case "$2" in
${Object.entries(terms).map(([address, t]) => `    ${address}) ${t.getFails ? 'exit 1\n    ;;' : `cat <<'EOF_J'
${JSON.stringify(t.detail)}
EOF_J
    ;;`}`).join('\n')}
  esac ;;
  read) case "$2" in
${Object.entries(terms).map(([address, t]) => `    ${address}) cat <<'EOF_S'
${t.screen ?? ''}
EOF_S
    ;;`).join('\n')}
  esac ;;
esac`

const term = (extra = {}, labels = {}) => ({
  state: 'live',
  status: { app: 'claude-code', state: 'done' },
  labels: { 'cuadrilla.task': 'T1', 'cuadrilla.branch': 'feat/x', ...labels },
  ...extra,
})

const seedState = (dir, terminals) => {
  const file = path.join(dir, '.git', 'cuadrilla', 'heartbeat.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ terminals }))
}

test('classifyTerminal: working, permission prompt, stalled, zombie and ok', () => {
  const base = { screen: '', merged: false, lastChange: 100 * MIN, now: 105 * MIN, staleMs: 20 * MIN }
  const live = status => ({ state: 'live', status: { state: status } })
  assert.equal(classifyTerminal({ ...base, detail: live('working'), screen: 'Allow? [y/n]' }), 'working')
  assert.equal(classifyTerminal({ ...base, detail: live('done'), screen: 'Allow this command? [y/n]' }), 'waiting-permission')
  assert.equal(classifyTerminal({ ...base, detail: live('done'), lastChange: 80 * MIN }), 'stalled')
  assert.equal(classifyTerminal({ ...base, detail: live('done') }), 'ok')
  assert.equal(classifyTerminal({ ...base, detail: { state: 'finished' } }), 'zombie')
  assert.equal(classifyTerminal({ ...base, detail: { state: 'finished' }, merged: true }), 'ok')
})

test('a working terminal does not warn', t => {
  const terms = { t1: { detail: term({ status: { state: 'working' } }) } }
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  const result = run('--hc', 'coord', '--once')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(calls(), [])
})

test('a permission prompt on screen is escalated on the first pass', t => {
  const terms = { t1: { detail: term(), screen: 'Do you want to run this?\nAllow this command? [y/n]' } }
  const { run, calls, dir } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  const result = run('--hc', 'coord', '--once')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(calls(), ['hc send coord LATIDO: T1 (t1, branch feat/x) waiting-permission -> escalate'])
  // Escalating to the coordinator comes first; the owner is only bothered after repeatMinutes.
  assert.equal(fs.existsSync(path.join(dir, '.coordinacion', 'ATENCION.md')), false)
})

test('an exited terminal with an unmerged branch is a zombie; with the branch merged it is quiet', t => {
  const terms = { t1: { detail: term({ state: 'finished' }) } }
  const open = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  open.run('--hc', 'coord', '--once')
  assert.deepEqual(open.calls(), ['hc send coord LATIDO: T1 (t1, branch feat/x) zombie -> escalate'])
  const merged = repo(t, { branches: { 'feat/x': { minutes: 5, merged: true } }, fakeHc: fakeTerminals(terms) })
  merged.run('--hc', 'coord', '--once')
  assert.deepEqual(merged.calls(), [])
})

const seedHistory = (dir, lines) => {
  fs.writeFileSync(path.join(dir, '.coordinacion', 'asignaciones.jsonl'), lines.map(l => `${JSON.stringify(l)}\n`).join(''))
}

test('classifyTerminal: an exited session on an unmerged branch is awaiting-merge when done or reviewed', () => {
  const base = { screen: '', merged: false, lastChange: 0, now: 1, staleMs: 20 * MIN, detail: { state: 'finished' } }
  assert.equal(classifyTerminal({ ...base, done: true }), 'awaiting-merge')
  assert.equal(classifyTerminal({ ...base, reviewerLive: true }), 'awaiting-merge')
  assert.equal(classifyTerminal(base), 'zombie')
})

test('an exited worker with a green record and an unmerged branch is not a zombie', t => {
  const terms = { t1: { detail: term({ state: 'finished' }) } }
  const { run, calls, dir } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  seedHistory(dir, [{ milestone: 'H1', task: 'T1', role: 'implementer', status: 'green' }])
  run('--hc', 'coord', '--once')
  assert.deepEqual(calls(), [])
})

test('an exited worker with a live reviewer on its branch is not a zombie', t => {
  const terms = { t1: { detail: term({ state: 'finished' }) }, t2: { detail: term({}, { 'cuadrilla.task': 'T1-review' }) } }
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  run('--hc', 'coord', '--once')
  assert.deepEqual(calls(), [])
})

test('an exited worker with a red record and no reviewer is still a zombie', t => {
  const terms = { t1: { detail: term({ state: 'finished' }) } }
  const { run, calls, dir } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  seedHistory(dir, [{ milestone: 'H1', task: 'T1', role: 'implementer', status: 'red' }])
  run('--hc', 'coord', '--once')
  assert.deepEqual(calls(), ['hc send coord LATIDO: T1 (t1, branch feat/x) zombie -> escalate'])
})

test('a terminal with no commits and no turn change for staleMinutes is stalled (nudge)', t => {
  const terms = { t1: { detail: term(), turn: 5 } }
  const { run, calls, dir } = repo(t, { branches: { 'feat/x': { minutes: 30 } }, fakeHc: fakeTerminals(terms) })
  seedState(dir, { t1: { task: 'T1', branch: 'feat/x', state: 'ok', since: Date.now() - 30 * MIN, turn: 5, turnAt: Date.now() - 30 * MIN } })
  run('--hc', 'coord', '--once')
  // The branch itself is also stale (30 min), so its own notice comes first.
  assert.deepEqual(calls(), ['hc send coord LATIDO: feat/x sin actividad desde hace 30 min (sin merge)', 'hc send coord LATIDO: T1 (t1, branch feat/x) stalled -> nudge'])
})

test('a turn change resets the stall clock', t => {
  const terms = { t1: { detail: term(), turn: 6 } }
  const { run, calls, dir } = repo(t, { branches: { 'feat/x': { minutes: 30 } }, fakeHc: fakeTerminals(terms) })
  seedState(dir, { t1: { task: 'T1', branch: 'feat/x', state: 'ok', since: Date.now() - 30 * MIN, turn: 5, turnAt: Date.now() - 30 * MIN } })
  run('--hc', 'coord', '--once')
  assert.deepEqual(calls(), ['hc send coord LATIDO: feat/x sin actividad desde hace 30 min (sin merge)'])
})

test('an escalate still unchanged after repeatMinutes writes ATENCION.md once', t => {
  const terms = { t1: { detail: term(), screen: 'Allow? [y/n]' } }
  const { run, dir } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  seedState(dir, { t1: { task: 'T1', branch: 'feat/x', state: 'waiting-permission', since: Date.now() - 40 * MIN, turn: 5, turnAt: Date.now() } })
  run('--hc', 'coord', '--once')
  const file = path.join(dir, '.coordinacion', 'ATENCION.md')
  const entries = () => fs.readFileSync(file, 'utf8').split('\n').filter(l => l.startsWith('- '))
  assert.equal(entries().length, 1)
  assert.match(entries()[0], /blocked from heartbeat:T1: waiting-permission on t1/)
  run('--hc', 'coord', '--once')
  assert.equal(entries().length, 1)
})

test('a terminal without cuadrilla labels is ignored', t => {
  const terms = { t1: { detail: { state: 'finished', turn: 1, labels: {} } } }
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  run('--hc', 'coord', '--once')
  assert.deepEqual(calls(), [])
})

test('two terminals that both answer are both watched', t => {
  const terms = {
    t1: { detail: term({}, { 'cuadrilla.task': 'T1', 'cuadrilla.branch': 'feat/x' }), screen: 'Allow? [y/n]' },
    t2: { detail: term({ state: 'finished' }, { 'cuadrilla.task': 'T2', 'cuadrilla.branch': 'feat/y' }) },
  }
  const { run, calls } = repo(t, { branches: { 'feat/x': { minutes: 5 }, 'feat/y': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  run('--hc', 'coord', '--once')
  assert.deepEqual(calls(), [
    'hc send coord LATIDO: T1 (t1, branch feat/x) waiting-permission -> escalate',
    'hc send coord LATIDO: T2 (t2, branch feat/y) zombie -> escalate',
  ])
})

test('the turn comes from the hc ls listing', t => {
  const terms = { t1: { detail: term(), turn: 9 } }
  const { run, dir } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  run('--hc', 'coord', '--once')
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.git', 'cuadrilla', 'heartbeat.json'), 'utf8'))
  assert.equal(state.terminals.t1.turn, 9)
})

test('a failed or malformed hc ls keeps the previous terminals state', t => {
  const prev = { t1: { task: 'T1', branch: 'feat/x', state: 'stalled', since: 1, turn: 5, turnAt: 1 } }
  const { run, dir } = repo(t, { branches: { 'feat/x': { minutes: 5 } }, fakeHc: 'echo not-json' })
  seedState(dir, prev)
  assert.equal(run('--hc', 'coord', '--once').status, 0)
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.git', 'cuadrilla', 'heartbeat.json'), 'utf8'))
  assert.deepEqual(state.terminals, prev)
})

test('a failed hc get keeps that terminal previous record and does not drop the others', t => {
  const prev = { t1: { task: 'T1', branch: 'feat/x', state: 'stalled', since: 1, turn: 5, turnAt: 1 } }
  const terms = {
    t1: { detail: term(), getFails: true },
    t2: { detail: term({}, { 'cuadrilla.task': 'T2', 'cuadrilla.branch': 'feat/y' }) },
  }
  const { run, dir } = repo(t, { branches: { 'feat/x': { minutes: 5 }, 'feat/y': { minutes: 5 } }, fakeHc: fakeTerminals(terms) })
  seedState(dir, prev)
  run('--hc', 'coord', '--once')
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.git', 'cuadrilla', 'heartbeat.json'), 'utf8'))
  assert.deepEqual(state.terminals.t1, prev.t1)
  assert.equal(state.terminals.t2.state, 'ok')
})
