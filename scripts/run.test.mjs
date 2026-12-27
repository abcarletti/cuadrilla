// Pruebas de run.mjs sobre repositorios git temporales: los scripts se copian a `.coordinacion/scripts/` como en un
// proyecto real y la memoria vive en el `.git` del repositorio temporal, nunca en la real.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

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
  CUADRILLA_LOAD: '0',
}
delete gitEnv.E2E_ARGS

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'echo ok', e2e: null, stress: null },
  e2eTriggers: [],
}

// Copia a `.coordinacion/scripts/` todos los .mjs de scripts/ y scripts/lib/ salvo las pruebas.
function copyScripts(dir) {
  for (const sub of ['', 'lib']) {
    const target = path.join(dir, '.coordinacion', 'scripts', sub)
    fs.mkdirSync(target, { recursive: true })
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(target, f))
    }
  }
}

function repo(t, commands = {}, extra = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-run-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  const coord = path.join(dir, '.coordinacion')
  fs.mkdirSync(coord)
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra, commands: { ...config.commands, ...commands } }))
  fs.writeFileSync(path.join(coord, 'estado.md'), '## H1\nprevio\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n')
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  copyScripts(dir)
  return { dir, git }
}

const runIn = (dir, args, env = {}, cwd = dir) =>
  spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/run.mjs'), ...args], { encoding: 'utf8', cwd, env: { ...gitEnv, ...env } })
const memory = dir => path.join(dir, '.git', 'cuadrilla')
const records = dir => {
  const file = path.join(memory(dir), 'runs.jsonl')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
}

test('records a green check with sha, code, branch and no failures', t => {
  const { dir, git } = repo(t)
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  const [record, ...rest] = records(dir)
  assert.equal(rest.length, 0)
  assert.equal(record.kind, 'check')
  assert.equal(record.ok, true)
  assert.equal(record.flaky, false)
  assert.equal(record.branch, 'main')
  assert.equal(record.dirty, false)
  assert.deepEqual(record.failures, [])
  assert.equal(record.command, 'echo ok')
  assert.equal(record.sha, git('rev-parse', 'HEAD').trim())
  assert.match(result.stdout, /run: check en verde/)
})

test('records a red e2e with its failures, keeps its log and exits with 1', t => {
  const { dir } = repo(t, { e2e: "printf '  ✘   1 [desktop] › e2e/x.spec.ts:3:1 › t\\n'; exit 3" })
  const result = runIn(dir, ['e2e'])
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /run: e2e en ROJO \(id [^)]+, código 3\)/)
  const [record] = records(dir)
  assert.equal(record.kind, 'e2e')
  assert.equal(record.ok, false)
  assert.deepEqual(record.failures, ['playwright::desktop:e2e/x.spec.ts'])
  const log = path.join(memory(dir), 'logs', `${record.id}.log`)
  assert.ok(fs.existsSync(log))
  assert.match(fs.readFileSync(log, 'utf8'), /e2e\/x\.spec\.ts/)
  assert.ok(result.stdout.includes(log))
  assert.match(result.stdout, /en ROJO/)
})

test('records a green run with failed attempts as a flaky red', t => {
  const { dir } = repo(t, {
    e2e: "printf '  ✘   1 [m] › e2e/x.spec.ts:3:1 › t\\n  ✓   2 [m] › e2e/x.spec.ts:3:1 › t (retry #1)\\n  1 flaky\\n'; exit 0",
  })
  const result = runIn(dir, ['e2e'])
  assert.equal(result.status, 1, result.stderr)
  const [record] = records(dir)
  assert.equal(record.ok, false)
  assert.equal(record.flaky, true)
  assert.deepEqual(record.failures, ['playwright::m:e2e/x.spec.ts'])
  assert.match(result.stdout, /intermitente/)
})

test('does not take an expected failure (test.fail) for a flaky run', t => {
  const { dir } = repo(t, { e2e: "printf '  ✘  1 [m] › e2e/x.spec.ts:2:1 › t (3ms)\\n  1 passed\\n'; exit 0" })
  const result = runIn(dir, ['e2e'])
  assert.equal(result.status, 0, result.stderr)
  const [record] = records(dir)
  assert.equal(record.ok, true)
  assert.equal(record.flaky, false)
  assert.deepEqual(record.failures, [])
})

test('does not record a run that was interrupted, killed or not run', t => {
  const killed = repo(t, { check: 'kill -TERM $$' })
  const first = runIn(killed.dir, ['check'])
  assert.equal(first.status, 143, first.stderr)
  assert.deepEqual(records(killed.dir), [])
  const notRun = repo(t, { check: 'exit 75' }, { closing: { notRunExitCodes: [75] } })
  const second = runIn(notRun.dir, ['check'])
  assert.equal(second.status, 75, second.stderr)
  assert.deepEqual(records(notRun.dir), [])
  assert.match(second.stdout, /código de closing\.notRunExitCodes \(75\): no se registra/)
})

test('refuses forbidden variables and records nothing', t => {
  const { dir } = repo(t, {}, { closing: { forbiddenEnv: ['E2E_ARGS'] } })
  const fromEnv = runIn(dir, ['check'], { E2E_ARGS: 'x' })
  assert.equal(fromEnv.status, 2, fromEnv.stderr)
  assert.match(fromEnv.stderr, /E2E_ARGS/)
  fs.writeFileSync(path.join(dir, '.env'), 'E2E_ARGS=x\n')
  assert.equal(runIn(dir, ['check']).status, 2)
  assert.deepEqual(records(dir), [])
  fs.writeFileSync(path.join(dir, '.env'), 'E2E_ARGS=\n')
  assert.equal(runIn(dir, ['check'], { E2E_ARGS: '' }).status, 0)
})

test('records the seed when seedPattern matches', t => {
  const { dir } = repo(t, { check: "printf 'otra línea\\nsemilla: 42\\nronda 1/1\\n'" }, { closing: { seedPattern: '^semilla: (\\d+)$' } })
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(records(dir)[0].seed, '42')
})

test('runs its command without the make variables', t => {
  const { dir } = repo(t, { check: 'test -z "$MAKEFLAGS$MAKELEVEL"' })
  assert.equal(runIn(dir, ['check'], { MAKEFLAGS: 'X=1', MAKELEVEL: '1' }).status, 0)
})

test('refuses an unknown kind and a null command with exit code 2', t => {
  const { dir } = repo(t)
  assert.equal(runIn(dir, ['build']).status, 2)
  assert.equal(runIn(dir, []).status, 2)
  const stress = runIn(dir, ['stress'])
  assert.equal(stress.status, 2)
  assert.match(stress.stderr, /pendiente de H0/)
  assert.deepEqual(records(dir), [])
})

test('records runs of a secondary worktree in the shared memory', t => {
  const { dir, git } = repo(t)
  const other = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'feat/x', other, 'main')
  const result = runIn(dir, ['check'], {}, other)
  assert.equal(result.status, 0, result.stderr)
  const [record] = records(dir)
  assert.equal(record.branch, 'feat/x')
  assert.ok(!fs.existsSync(path.join(other, '.git', 'cuadrilla')))
})

test('records a runner that crashes with a signal as a red run', t => {
  const { dir } = repo(t, { e2e: "sh -c 'kill -SEGV $$'" })
  const result = runIn(dir, ['e2e'])
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /código 139\)/)
  const [record] = records(dir)
  assert.equal(record.ok, false)
  assert.equal(record.exitCode, 139)
  const compound = repo(t, { e2e: "true; sh -c 'kill -SEGV $$'" })
  assert.equal(runIn(compound.dir, ['e2e']).status, 1)
  assert.equal(records(compound.dir)[0].exitCode, 139)
})

test('does not record a Ctrl-C to a runner that traps SIGINT and exits with another code', { timeout: 10_000 }, async t => {
  const { dir } = repo(t, { check: "trap 'exit 1' INT; echo listo; sleep 2 & wait" })
  const child = spawn(process.execPath, [path.join(dir, '.coordinacion/scripts/run.mjs'), 'check'], { cwd: dir, env: gitEnv, stdio: ['ignore', 'pipe', 'ignore'] })
  const closed = new Promise(resolve => child.on('close', code => resolve(code)))
  // La señal se manda solo cuando el comando avisa de que está listo: a esas alturas run.mjs ya escucha. Si run.mjs
  // sale antes (error de configuración…), la espera acaba igual y fallan los assert de abajo en vez de colgarse.
  await new Promise(resolve => {
    child.on('close', resolve)
    let seen = ''
    child.stdout.on('data', chunk => {
      seen += chunk
      // El banner de run.mjs también nombra el comando: solo vale la línea exacta que imprime el runner.
      if (/^listo$/m.test(seen)) resolve()
    })
  })
  child.kill('SIGINT')
  const code = await closed
  assert.equal(code, 1)
  assert.deepEqual(records(dir), [])
})

// Sondea `check` cada 50 ms hasta que devuelva algo distinto de null o venza el plazo (entonces devuelve null).
async function poll(check, ms = 5000) {
  const deadline = Date.now() + ms
  for (;;) {
    const value = check()
    if (value !== null || Date.now() > deadline) return value
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

const alive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code !== 'ESRCH'
  }
}

for (const [signal, exitCode] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  test(`forwards ${signal} to the whole command tree and kills a grandchild in the foreground`, { timeout: 15_000 }, async t => {
    const pidDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-pid-'))
    t.after(() => fs.rmSync(pidDir, { recursive: true, force: true }))
    const pidFile = path.join(pidDir, 'nieto.pid')
    // El `; true` impide que `sh` haga `exec` del node: así el node es nieto del script, no hijo directo.
    const script = "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)"
    const { dir } = repo(t, { check: `'${process.execPath}' -e "${script}" '${pidFile}'; true` })
    const child = spawn(process.execPath, [path.join(dir, '.coordinacion/scripts/run.mjs'), 'check'], { cwd: dir, env: gitEnv, stdio: 'ignore' })
    const closed = new Promise(resolve => child.on('close', code => resolve(code)))
    let grandchild = null
    try {
      grandchild = await poll(() => {
        const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0
        return pid > 0 ? pid : null
      })
      assert.ok(grandchild, 'el nieto no llegó a escribir su pid')
      child.kill(signal)
      const dead = await poll(() => (alive(grandchild) ? null : true))
      assert.equal(dead, true, `el nieto ${grandchild} sigue vivo tras ${signal}`)
      assert.equal(await closed, exitCode)
      assert.deepEqual(records(dir), [])
    } finally {
      await stop(child, closed, grandchild)
    }
  })
}

// Ningún huérfano aunque la prueba falle: SIGTERM a run.mjs (lo reenvía al grupo del comando), una espera corta a que
// cierre y solo entonces SIGKILL (el vigía de `runShell` mata entonces el grupo); por último, el nieto si sigue vivo.
async function stop(child, closed, grandchild) {
  const running = () => child.exitCode === null && child.signalCode === null
  if (running()) child.kill('SIGTERM')
  if (running()) await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 2000))])
  if (running()) child.kill('SIGKILL')
  await closed
  if (grandchild && alive(grandchild)) process.kill(grandchild, 'SIGKILL')
}

// Procesos vivos cuya línea de órdenes contiene `marker` (el vigía la comparte con el comando que lanza).
const leftovers = marker =>
  spawnSync('pgrep', ['-f', marker], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number)

test('kills the command tree when run.mjs dies without forwarding anything (SIGKILL to its group)', { timeout: 15_000 }, async t => {
  const pidDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-pid-'))
  t.after(() => fs.rmSync(pidDir, { recursive: true, force: true }))
  const pidFile = path.join(pidDir, 'nieto.pid')
  // Un nieto silencioso que atrapa SIGTERM: no le llega SIGPIPE ni muere con la señal amable de un supervisor.
  const script = "require('fs').writeFileSync(process.argv[1], String(process.pid)); process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"
  const { dir } = repo(t, { check: `'${process.execPath}' -e "${script}" '${pidFile}'; true` })
  // run.mjs en su propio grupo, como un trabajo lanzado desde un terminal.
  const child = spawn(process.execPath, [path.join(dir, '.coordinacion/scripts/run.mjs'), 'check'], { cwd: dir, env: gitEnv, stdio: 'ignore', detached: true })
  const closed = new Promise(resolve => child.on('close', code => resolve(code)))
  let grandchild = null
  try {
    grandchild = await poll(() => {
      const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0
      return pid > 0 ? pid : null
    })
    assert.ok(grandchild, 'el nieto no llegó a escribir su pid')
    process.kill(-child.pid, 'SIGKILL')
    await closed
    const dead = await poll(() => (alive(grandchild) ? null : true))
    assert.equal(dead, true, `el nieto ${grandchild} sigue vivo tras matar run.mjs con SIGKILL`)
    assert.deepEqual(await poll(() => (leftovers(path.basename(pidDir)).length ? null : [])), [], 'quedan procesos del comando')
    assert.deepEqual(records(dir), [])
  } finally {
    await stop(child, closed, grandchild)
  }
})

// Lanza run.mjs con un plazo que lo mata con SIGKILL: no puede atraparlo, así que `spawnSync` vuelve seguro. Con
// SIGTERM, run.mjs lo atrapa y lo reenvía al grupo; si lo que no termina es el vigía, que lo ignora, run.mjs seguiría
// esperando y `spawnSync`, síncrono, no volvería nunca (ni el plazo de la prueba podría saltar). Al morir run.mjs, el
// vigía recibe EOF y mata el grupo del comando: no quedan huérfanos. No se mide el tiempo: con la máquina cargada, un
// límite corto daría falsos rojos.
const runWithin = (dir, args, timeout = 10_000) =>
  spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/run.mjs'), ...args], {
    encoding: 'utf8',
    cwd: dir,
    env: gitEnv,
    timeout,
    killSignal: 'SIGKILL',
  })

test('runs a command that waits for its own background jobs without waiting for the watcher', { timeout: 15_000 }, t => {
  const { dir } = repo(t, { check: 'sleep 0.2 & sleep 0.1 & wait' })
  const result = runWithin(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(records(dir)[0].ok, true)
})

test('runs a program that reaps all its children without waiting for the watcher', { timeout: 15_000 }, t => {
  if (spawnSync('perl', ['-e', '1'], { stdio: 'ignore' }).status !== 0) return t.skip('no hay perl')
  // Un programa que recoge hijos hasta ECHILD esperaría al vigía si este fuese hijo suyo: se colgaría hasta el plazo.
  // `exec` para que perl sea el proceso del comando con cualquier shell, no solo con las que hacen `exec` solas.
  const { dir } = repo(t, { check: `exec perl -e '1 while wait() != -1; print "ok\\n"'` })
  const result = runWithin(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /^ok$/m)
  assert.equal(records(dir)[0].ok, true)
})

test('records the exit code of the command itself (3), not that of the shell around it', t => {
  const { dir } = repo(t, { check: 'echo rojo; exit 3' })
  assert.equal(runIn(dir, ['check']).status, 1)
  assert.equal(records(dir)[0].exitCode, 3)
})

// Tras un verde no puede quedar el vigía: `runShell` no resuelve hasta que se cierra su fd 3, es decir, hasta que el
// vigía recibe la línea y sale. Lo que guarda esta prueba es que el script termina (si el vigía no se liberase, run.mjs
// se colgaría y el SIGKILL del plazo lo cortaría) y que no deja nada del comando vivo.
test('finishes a green run and leaves no watcher or other process behind', { timeout: 15_000 }, async t => {
  const marker = `cuadrilla-mark-${process.pid}-${Date.now()}`
  const { dir } = repo(t, { check: `echo ${marker}` })
  const result = runWithin(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(await poll(() => (leftovers(marker).length ? null : []), 2000), [], 'quedan procesos del comando')
})

test('says when a green run does not count because the code changed while it ran', t => {
  const { dir } = repo(t, { check: 'mkdir -p src && echo x > src/new.js' })
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /run: check en verde \(id [^)]+\) \(árbol con cambios de código: no cuenta para el cierre\)/)
  const clean = repo(t)
  assert.doesNotMatch(runIn(clean.dir, ['check']).stdout, /no cuenta/)
})

test('marks a run as dirty when the command changes the code while it runs', t => {
  const write = repo(t, { check: 'mkdir -p src && echo x > src/new.js' })
  assert.equal(runIn(write.dir, ['check']).status, 0)
  assert.equal(records(write.dir)[0].dirty, true)
  const commit = repo(t, { check: 'mkdir -p src && echo x > src/n.js && git add src && git commit -q -m "feat: n"' })
  const before = commit.git('rev-parse', 'HEAD').trim()
  assert.equal(runIn(commit.dir, ['check']).status, 0)
  const [record] = records(commit.dir)
  assert.equal(record.dirty, true)
  assert.equal(record.sha, before)
})

test('keeps a run clean when only documentation is committed while it runs', t => {
  const { dir } = repo(t, { check: 'mkdir -p docs && echo x > docs/a.md && git add docs && git commit -q -m "docs: a"' })
  assert.equal(runIn(dir, ['check']).status, 0)
  assert.equal(records(dir)[0].dirty, false)
})

test('does not store a seed when the matching group did not take part', t => {
  const { dir } = repo(t, { check: "printf 'b\n'" }, { closing: { seedPattern: '(a)|b' } })
  assert.equal(runIn(dir, ['check']).status, 0)
  assert.equal('seed' in records(dir)[0], false)
})

test('keeps only the retried files in a flaky run, not an expected failure elsewhere', t => {
  const e2e = "printf '  ✘   1 [m] › e2e/x.spec.ts:3:1 › t\n  ✓   2 [m] › e2e/x.spec.ts:3:1 › t (retry #1)\n  ✘   3 [m] › e2e/y.spec.ts:2:1 › t (3ms)\n  1 flaky\n  1 passed\n'"
  const { dir } = repo(t, { e2e })
  assert.equal(runIn(dir, ['e2e']).status, 1)
  assert.deepEqual(records(dir)[0].failures, ['playwright::m:e2e/x.spec.ts'])
})

test('exits with 1, not with the command code, on a red run, and says the real code', t => {
  const two = repo(t, { check: 'exit 2' })
  const result = runIn(two.dir, ['check'])
  assert.equal(result.status, 1, result.stderr)
  const [record] = records(two.dir)
  assert.equal(record.ok, false)
  assert.equal(record.exitCode, 2)
  assert.match(result.stdout, /run: check en ROJO \(id [^)]+, código 2\)/)
  const three = repo(t, { check: 'exit 3' })
  assert.equal(runIn(three.dir, ['check']).status, 1)
  assert.equal(records(three.dir)[0].exitCode, 3)
})

test('exits with 1 on a flaky run and keeps 2 for usage and configuration errors', t => {
  const { dir } = repo(t, { e2e: "printf '  1 flaky\n'; exit 0" })
  assert.equal(runIn(dir, ['e2e']).status, 1)
  assert.equal(runIn(dir, ['build']).status, 2)
  fs.writeFileSync(path.join(dir, '.coordinacion', 'cuadrilla.json'), '{')
  assert.equal(runIn(dir, ['check']).status, 2)
})

test('exits with the code of a run that is not recorded (notRunExitCodes 130)', t => {
  const { dir } = repo(t, { check: 'exit 130' })
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 130, result.stderr)
  assert.deepEqual(records(dir), [])
})

test('an environment fault (exit 127) exits 3, records nothing and leaves greenCount alone', t => {
  const { dir } = repo(t, { check: 'echo ok' })
  assert.equal(runIn(dir, ['check']).status, 0)
  const before = records(dir)
  assert.equal(before.length, 1)
  fs.writeFileSync(path.join(dir, '.coordinacion', 'cuadrilla.json'), JSON.stringify({ ...config, commands: { check: 'exit 127', e2e: null, stress: null } }))
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 3, result.stderr)
  assert.match(result.stderr, /next: environment fault \(exit 127\): fix the environment and rerun; this does not count against the task/)
  assert.deepEqual(records(dir), before)
})

test('exit 126 is an environment fault too', t => {
  const { dir } = repo(t, { check: 'exit 126' })
  assert.equal(runIn(dir, ['check']).status, 3)
  assert.deepEqual(records(dir), [])
})

test('a run 4x slower than the median of three previous greens is recorded as suspect and warns', t => {
  const { dir } = repo(t, { check: 'sleep 1' })
  const state = JSON.parse(execFileSync('node', ['-e', `
    import('${path.join(scriptsDir, 'lib/runs.mjs')}').then(m => console.log(JSON.stringify(m.workingState(${JSON.stringify(dir)}))))`], { encoding: 'utf8' }))
  const file = path.join(memory(dir), 'runs.jsonl')
  fs.mkdirSync(memory(dir), { recursive: true })
  for (let i = 0; i < 3; i++) {
    fs.appendFileSync(file, JSON.stringify({ v: 1, id: `old${i}`, at: new Date().toISOString(), kind: 'check', command: 'sleep 1', sha: state.sha, code: state.code, ok: true, dirty: false, flaky: false, failures: [], unidentified: [], seconds: 0, durationMs: 250 }) + '\n')
  }
  const result = runIn(dir, ['check'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stderr, /warning: this run took \d+(\.\d+)?× the median of the last greens; check the machine load before trusting it/)
  const last = records(dir).at(-1)
  assert.equal(last.suspect, true)
})

test('a normal run with fewer than three previous greens is not suspect', t => {
  const { dir } = repo(t, { check: 'echo ok' })
  runIn(dir, ['check'])
  runIn(dir, ['check'])
  assert.ok(records(dir).every(r => r.suspect === undefined))
})

test('run e2e-task expands commands.e2eTask for the merge at HEAD and records it as kind e2e-task', t => {
  const { dir, git } = repo(t, { e2eTask: 'printf "%s|" {base} {files}' })
  const c = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  assert.equal(runIn(dir, ['e2e-task']).status, 2, 'HEAD is not a merge')
  const base = git('rev-parse', 'HEAD').trim()
  git('checkout', '-q', '-b', 'side')
  fs.writeFileSync(path.join(dir, 'a b.txt'), 'x')
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'feat: side')
  git('checkout', '-q', 'main')
  git(...c, 'merge', '-q', '--no-ff', '-m', 'merge: h1 app task b1 x', 'side')
  const result = runIn(dir, ['e2e-task'])
  assert.equal(result.status, 0, result.stderr)
  assert.ok(result.stdout.includes(`${base}|`) && result.stdout.includes('|a b.txt|'), result.stdout.slice(-200))
  assert.ok(result.stdout.includes("'a b.txt'"), 'the command shows each path single-quoted')
  assert.deepEqual(records(dir).map(r => r.kind), ['e2e-task'])
})

test('a stress on a loaded machine exits 75, recording nothing, and other work alone does not stop it', t => {
  const { dir } = repo(t, { stress: 'echo stressed', quietCheck: 'false' })
  const loaded = runIn(dir, ['stress'], { CUADRILLA_LOAD: '2.5', CUADRILLA_LOAD_WAIT_MS: '0' })
  assert.equal(loaded.status, 75, loaded.stderr)
  assert.match(loaded.stderr, /load 2\.5 per core/)
  assert.deepEqual(records(dir), [])
  assert.equal(runIn(dir, ['check'], { CUADRILLA_LOAD: '2.5' }).status, 0)
  assert.equal(runIn(dir, ['stress']).status, 0)
  assert.deepEqual(records(dir).map(r => r.kind), ['check', 'stress'])
})

test('a record says who asked for it, the load and the seconds waiting for a lock', t => {
  const { dir } = repo(t, { check: 'echo 2.6 >> "$CUADRILLA_WAIT_FILE"; echo 1 >> "$CUADRILLA_WAIT_FILE"' })
  assert.equal(runIn(dir, ['check'], { CUADRILLA_ROLE: 'reviewer', CUADRILLA_LOAD: '0.5' }).status, 0)
  const [record] = records(dir)
  assert.equal(record.by, 'run')
  assert.equal(record.role, 'reviewer')
  assert.deepEqual(record.machineLoad, [0.5, 0.5])
  assert.equal(record.waitSeconds, 4)
})

test('check-task records its template, the base and the last scope line', t => {
  const command = 'echo "scope: full"; echo "scope: partial"; : {base}'
  const { dir, git } = repo(t, { checkTask: command })
  const result = runIn(dir, ['check-task'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const [record] = records(dir)
  assert.deepEqual([record.kind, record.command, record.scope, record.base], ['check-task', command, 'partial', git('rev-parse', 'HEAD').trim()])
})

test('a check-task without a scope line is red', t => {
  const { dir } = repo(t, { checkTask: 'echo "scope: most"; : {base}' })
  assert.equal(runIn(dir, ['check-task']).status, 1)
  const [record] = records(dir)
  assert.deepEqual([record.ok, record.failures, 'scope' in record], [false, ['no scope line'], false])
})

test('a check-task that says scope docs with code since the base is red', t => {
  const { dir, git } = repo(t, { checkTask: 'echo "scope: docs"; : {base}' })
  git('checkout', '-q', '-b', 'task')
  const change = file => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), 'x')
    git('add', '-A')
    git('commit', '-q', '-m', file)
    return runIn(dir, ['check-task'])
  }
  for (const file of ['README.md', 'docs/a.md']) { const r = change(file); assert.equal(r.status, 0, file + r.stdout + r.stderr) }
  const result = change('src/a.js')
  assert.equal(result.status, 1, result.stdout)
  assert.match(result.stdout, /scope docs, but the code changed: src\/a\.js/)
  assert.deepEqual(records(dir).at(-1).failures, ['docs scope with code'])
})
