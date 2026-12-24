// Tests for run-with-deadline.mjs: exit codes, deadline, grandchildren, stdin, caffeinate, locks and the next:/duration: lines.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { lockDir } from './lib/lock.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'run-with-deadline.mjs')

function run(args, options = {}) {
  return spawnSync('node', [script, ...args], { encoding: 'utf8', ...options })
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code !== 'ESRCH'
  }
}

function lockPath(name, cwd = process.cwd()) {
  return lockDir(name, cwd)
}

// Sondea cada 50 ms (tope 15 s, holgado porque con dos make check a la vez la máquina va muy cargada) hasta que se cumple la condición.
async function waitFor(condition, what) {
  const limit = Date.now() + 15000
  while (Date.now() < limit) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail(`tiempo agotado esperando ${what}`)
}

function waitExit(child) {
  return new Promise((resolve) => child.on('exit', (code) => resolve(code)))
}

// `childPid` publicado en el bloqueo, o 0 si aún no está.
function readChildPid(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(lockPath(name), 'owner.json'), 'utf8')).childPid ?? 0
  } catch {
    return 0
  }
}

// Si el script murió sin limpiar, que el test no deje procesos ni bloqueo atrás.
function cleanup(name, childPid) {
  if (childPid > 0) {
    try {
      process.kill(-childPid, 'SIGKILL')
    } catch {
      // El grupo ya no existe.
    }
  }
  fs.rmSync(lockPath(name), { recursive: true, force: true })
}

test('propaga el código de salida', () => {
  const r = run(['10', 'node', '-e', 'process.exit(3)'])
  assert.equal(r.status, 3)
})

test('al vencer el plazo mata también a los nietos', async () => {
  // El hijo atrapa SIGTERM y deja una marca antes de salir: la marca prueba que el plazo vencido manda SIGTERM al grupo
  // en el acto y no solo arma el SIGKILL de gracia (10 s), sin medir tiempo. Con el nieto muerto, el 124 cierra el resto.
  const marker = path.join(os.tmpdir(), `cuadrilla-test-testdeadline-term-${process.pid}`)
  try {
    const r = run([
      '1',
      'sh',
      '-c',
      `trap 'echo term > "$1"; exit 0' TERM; sleep 30 & echo $!; wait`,
      'sh',
      marker,
    ])
    assert.equal(r.status, 124)
    assert.match(r.stderr, /deadline of 1 s exhausted/)
    assert.equal(fs.existsSync(marker), true, 'el hijo no recibió SIGTERM al vencer el plazo')
    const grandchild = Number(r.stdout.trim())
    assert.ok(grandchild > 0)
    // El nieto queda zombi hasta que launchd lo recoge y `kill(pid, 0)` no da ESRCH sobre un zombi: se espera.
    await waitFor(() => !isAlive(grandchild), 'la muerte del nieto')
  } finally {
    fs.rmSync(marker, { force: true })
  }
})

// El stdin del propio script se mantiene abierto: con `spawnSync` (stdin cerrado al instante) un hijo que heredara el
// stdin vería EOF igualmente y la prueba no distinguiría nada.
test('no deja el hijo leyendo del terminal', async () => {
  const c = spawn('node', [script, '20', 'node', '-e', "process.stdin.on('end',()=>process.exit(0)).resume()"], {
    stdio: ['pipe', 'ignore', 'inherit'],
  })
  try {
    // Con stdin propio del hijo (`ignore`) llega EOF y sale 0; si heredara el del script, esperaría al plazo: 124.
    assert.equal(await waitExit(c), 0)
  } finally {
    c.stdin.end()
    c.kill('SIGKILL')
  }
})

test('en macOS mantiene despierto el equipo', { skip: process.platform !== 'darwin' }, async () => {
  const child = spawn('node', [script, '5', 'sleep', '2'], { stdio: 'ignore' })
  await waitFor(
    () => /caffeinate -i -w/.test(spawnSync('ps', ['-axo', 'command'], { encoding: 'utf8' }).stdout),
    'caffeinate',
  )
  await waitExit(child)
})

test('el bloqueo impide una segunda ejecución', async () => {
  const name = `testlock-${process.pid}`
  const first = spawn('node', [script, '--lock', name, '10', 'sleep', '2'], { stdio: 'ignore' })
  await waitFor(() => fs.existsSync(path.join(lockPath(name), 'owner.json')), 'el bloqueo')
  const second = run(['--lock', name, '10', 'true'])
  assert.equal(second.status, 75)
  assert.match(second.stderr, /next: another process holds the testlock-\d+ lock \(pid \d+, started \S+, in \S+\); wait for it or rerun with --wait <s>\n$/)
  await waitExit(first)
  const third = run(['--lock', name, '10', 'true'])
  assert.equal(third.status, 0)
})

test('un bloqueo huérfano se recupera', () => {
  const name = `testorphan-${process.pid}`
  const dir = lockPath(name)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: 999999, cwd: '/x', startedAt: 'ayer' }))
  const r = run(['--lock', name, '10', 'true'])
  assert.equal(r.status, 0)
  assert.equal(fs.existsSync(dir), false)
})

test('the seconds waited for a lock go to CUADRILLA_WAIT_FILE', async t => {
  const name = `testwait-${process.pid}`
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-wait-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'seconds')
  const first = spawn('node', [script, '--lock', name, '10', 'sleep', '2'], { stdio: 'ignore' })
  await waitFor(() => fs.existsSync(path.join(lockPath(name), 'owner.json')), 'the lock')
  const second = spawn('node', [script, '--lock', name, '--wait', '8', '5', 'true'], { stdio: 'ignore', env: { ...process.env, CUADRILLA_WAIT_FILE: file } })
  assert.deepEqual(await Promise.all([waitExit(first), waitExit(second)]), [0, 0])
  const waited = Number(fs.readFileSync(file, 'utf8'))
  assert.ok(waited >= 1 && waited < 8, `${waited}`)
})

test('cinco ejecuciones a la vez con el mismo bloqueo: solo una entra', async () => {
  const name = `testrace-${process.pid}`
  const children = Array.from({ length: 5 }, () =>
    spawn('node', [script, '--lock', name, '10', 'sleep', '2'], { stdio: 'ignore' }),
  )
  const codes = await Promise.all(children.map(waitExit))
  assert.equal(codes.filter((c) => c === 0).length, 1, `códigos: ${codes}`)
  assert.equal(codes.filter((c) => c === 75).length, 4, `códigos: ${codes}`)
})

test('un bloqueo con el grupo del hijo aún vivo no se recupera', async () => {
  const name = `testgroup-${process.pid}`
  const dir = lockPath(name)
  const sleeper = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' })
  sleeper.unref()
  try {
    fs.mkdirSync(dir)
    fs.writeFileSync(
      path.join(dir, 'owner.json'),
      JSON.stringify({ pid: 999999, childPid: sleeper.pid, cwd: '/x', startedAt: 'ayer' }),
    )
    const r = run(['--lock', name, '10', 'true'])
    assert.equal(r.status, 75)
    assert.match(r.stderr, /next: another process holds the testgroup-\d+ lock/)
  } finally {
    process.kill(-sleeper.pid, 'SIGKILL')
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('al vencer el plazo con bloqueo, sale 124 y libera el bloqueo', () => {
  const name = `testdeadline-${process.pid}`
  const r = run(['--lock', name, '1', 'sleep', '30'])
  assert.equal(r.status, 124)
  assert.equal(fs.existsSync(lockPath(name)), false)
})

test('SIGTERM al script mata el grupo y libera el bloqueo', async () => {
  const name = `testsigterm-${process.pid}`
  const child = spawn('node', [script, '--lock', name, '30', 'sh', '-c', 'sleep 30 & echo $!; wait'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  const exited = waitExit(child)
  let childPid = 0
  try {
    await waitFor(() => /\d+\n/.test(out), 'el pid del nieto')
    await waitFor(() => (childPid = readChildPid(name)) > 0, 'childPid en el bloqueo')
    const grandchild = Number(out.trim())
    child.kill('SIGTERM')
    await exited
    await waitFor(() => !isAlive(grandchild), 'la muerte del nieto')
    assert.equal(fs.existsSync(lockPath(name)), false)
  } finally {
    cleanup(name, childPid)
  }
})

// Precarga que congela el script justo después de publicar `childPid` en el bloqueo: es la ventana en la que el
// script ya ha lanzado al hijo pero aún no ha terminado de arrancar (bajo carga dura decenas de ms). Avisa de que
// congeló creando `$FREEZE.frozen` y espera, con tope de 15 s, a que el test cree `$FREEZE.go`: la ventana no depende
// del reloj ni de la carga. Un SIGTERM recibido ahí no puede dejar al grupo huérfano ni el bloqueo tomado.
const FREEZE_AFTER_CHILD_PID = `
import fs from 'node:fs'
const rename = fs.renameSync
fs.renameSync = (from, to) => {
  rename(from, to)
  if (!String(to).endsWith('owner.json')) return
  fs.writeFileSync(process.env.FREEZE + '.frozen', '')
  const pause = new Int32Array(new SharedArrayBuffer(4))
  const limit = Date.now() + 15000
  while (!fs.existsSync(process.env.FREEZE + '.go') && Date.now() < limit) Atomics.wait(pause, 0, 0, 20)
}
`

test('un SIGTERM recibido justo tras lanzar al hijo mata el grupo y libera el bloqueo', async () => {
  const name = `testearlysigterm-${process.pid}`
  const freeze = path.join(os.tmpdir(), `cuadrilla-test-${name}`)
  const preload = `data:text/javascript,${encodeURIComponent(FREEZE_AFTER_CHILD_PID)}`
  const child = spawn(
    'node',
    ['--import', preload, script, '--lock', name, '30', 'sh', '-c', 'sleep 30 & echo $!; wait'],
    { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, FREEZE: freeze } },
  )
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  const exited = waitExit(child)
  let childPid = 0
  try {
    // Si la precarga deja de congelar (el script ya no publica `owner.json` con `fs.renameSync`), el test falla aquí.
    await waitFor(() => fs.existsSync(`${freeze}.frozen`), 'que la precarga congele el script tras publicar childPid')
    await waitFor(() => /\d+\n/.test(out), 'el pid del nieto')
    childPid = readChildPid(name)
    assert.ok(childPid > 0, 'childPid sin publicar en el bloqueo al congelar')
    const grandchild = Number(out.trim())
    child.kill('SIGTERM')
    fs.writeFileSync(`${freeze}.go`, '')
    assert.equal(await exited, 143)
    await waitFor(() => !isAlive(grandchild), 'la muerte del nieto')
    assert.equal(fs.existsSync(lockPath(name)), false)
  } finally {
    fs.rmSync(`${freeze}.frozen`, { force: true })
    fs.rmSync(`${freeze}.go`, { force: true })
    cleanup(name, childPid)
  }
})

test('--lock sin nombre es un error de uso', () => {
  const r = run(['--lock'])
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage:/)
})

test('un bloqueo con owner.json vacío se recupera', () => {
  const name = `testempty-${process.pid}`
  const dir = lockPath(name)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'owner.json'), '')
  const r = run(['--lock', name, '10', 'true'])
  assert.equal(r.status, 0)
  assert.equal(fs.existsSync(dir), false)
})

test('--wait espera a que el otro termine y toma el bloqueo', async () => {
  const name = `testwait-${process.pid}`
  const first = spawn('node', [script, '--lock', name, '10', 'sleep', '2'], { stdio: 'ignore' })
  const firstExited = waitExit(first)
  try {
    await waitFor(() => fs.existsSync(path.join(lockPath(name), 'owner.json')), 'el bloqueo')
    const second = spawn('node', [script, '--lock', name, '--wait', '20', '10', 'true'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let err = ''
    second.stderr.on('data', (d) => (err += d))
    assert.equal(await waitExit(second), 0)
    assert.match(err, /waiting up to 20 s/)
    assert.equal(await firstExited, 0)
  } finally {
    first.kill('SIGKILL')
    fs.rmSync(lockPath(name), { recursive: true, force: true })
  }
})

test('--wait vencida sale con 75', async () => {
  const name = `testwaitexpired-${process.pid}`
  const first = spawn('node', [script, '--lock', name, '30', 'sleep', '30'], { stdio: 'ignore' })
  let childPid = 0
  try {
    await waitFor(() => (childPid = readChildPid(name)) > 0, 'childPid en el bloqueo')
    const started = Date.now()
    const second = run(['--lock', name, '--wait', '2', '10', 'true'])
    assert.equal(second.status, 75)
    assert.match(second.stderr, /the 2 s wait ran out/)
    assert.ok(Date.now() - started >= 1900, 'salió antes de agotar la espera')
  } finally {
    first.kill('SIGTERM')
    await waitExit(first)
    cleanup(name, childPid)
  }
})

test('el plazo del comando cuenta desde que se toma el bloqueo', async () => {
  const name = `testwaitdeadline-${process.pid}`
  const first = spawn('node', [script, '--lock', name, '10', 'sleep', '3'], { stdio: 'ignore' })
  try {
    await waitFor(() => fs.existsSync(path.join(lockPath(name), 'owner.json')), 'el bloqueo')
    // Espera ~3 s y su comando dura 1 s con un plazo de 2 s: si el plazo corriera durante la espera, vencería (124).
    const second = run(['--lock', name, '--wait', '20', '2', 'sleep', '1'])
    assert.equal(second.status, 0, second.stderr)
  } finally {
    first.kill('SIGKILL')
    fs.rmSync(lockPath(name), { recursive: true, force: true })
  }
})

test('--wait sin --lock es un error de uso', () => {
  const r = run(['--wait', '5', '10', 'true'])
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage:/)
})

test('SIGTERM durante la espera sale limpio sin tocar el bloqueo ajeno', async () => {
  const name = `testwaitsigterm-${process.pid}`
  const first = spawn('node', [script, '--lock', name, '30', 'sleep', '30'], { stdio: 'ignore' })
  let childPid = 0
  try {
    await waitFor(() => (childPid = readChildPid(name)) > 0, 'childPid en el bloqueo')
    const second = spawn('node', [script, '--lock', name, '--wait', '60', '10', 'true'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let err = ''
    second.stderr.on('data', (d) => (err += d))
    const exited = waitExit(second)
    await waitFor(() => /waiting/.test(err), 'que empiece la espera')
    second.kill('SIGTERM')
    assert.equal(await exited, 143)
    const owner = JSON.parse(fs.readFileSync(path.join(lockPath(name), 'owner.json'), 'utf8'))
    assert.equal(owner.pid, first.pid, 'el bloqueo del primero se tocó')
    const leftovers = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(`${path.basename(lockPath(name))}.`))
    assert.deepEqual(leftovers, [])
  } finally {
    first.kill('SIGTERM')
    await waitExit(first)
    cleanup(name, childPid)
  }
})

// Cerrojos anidados, como `commands.e2e` (I5 de H8): `--lock check --wait N` por fuera y `--lock e2e` por dentro.
function nested(outer, inner, cmd, { wait = 20, outerDeadline = 10, innerDeadline = 10 } = {}) {
  return [
    '--lock', outer, '--wait', String(wait), String(outerDeadline),
    'node', script, '--lock', inner, String(innerDeadline), ...cmd,
  ]
}

test('dos cerrojos anidados: corre el comando interior y se liberan los dos', () => {
  const a = `testnestA-${process.pid}`
  const b = `testnestB-${process.pid}`
  const marker = path.join(os.tmpdir(), `cuadrilla-test-testnest-${process.pid}.txt`)
  try {
    const r = run(nested(a, b, ['node', '-e', `require('fs').writeFileSync(process.argv[1], [require('fs').existsSync(process.argv[2]), require('fs').existsSync(process.argv[3])].join())`, marker, lockPath(a), lockPath(b)]))
    assert.equal(r.status, 0, r.stderr)
    assert.equal(fs.readFileSync(marker, 'utf8'), 'true,true', 'dentro, los dos cerrojos están tomados')
    assert.equal(fs.existsSync(lockPath(a)), false)
    assert.equal(fs.existsSync(lockPath(b)), false)
  } finally {
    fs.rmSync(marker, { force: true })
  }
})

test('cerrojos anidados: con el interior tomado por otro sale 75 y libera el exterior', async () => {
  const a = `testnestA75-${process.pid}`
  const b = `testnestB75-${process.pid}`
  const holder = spawn('node', [script, '--lock', b, '30', 'sleep', '30'], { stdio: 'ignore' })
  let childPid = 0
  try {
    await waitFor(() => (childPid = readChildPid(b)) > 0, 'childPid del cerrojo interior')
    const r = run(nested(a, b, ['true']))
    assert.equal(r.status, 75, r.stderr)
    assert.equal(fs.existsSync(lockPath(a)), false, 'el exterior no se liberó')
  } finally {
    cleanup(b, childPid)
    holder.kill('SIGKILL')
    fs.rmSync(lockPath(a), { recursive: true, force: true })
  }
})

test('cerrojos anidados: con el exterior tomado, --wait espera y entra al liberarse', async () => {
  const a = `testnestAwait-${process.pid}`
  const b = `testnestBwait-${process.pid}`
  const first = spawn('node', [script, '--lock', a, '10', 'sleep', '1'], { stdio: 'ignore' })
  const firstExited = waitExit(first)
  try {
    await waitFor(() => fs.existsSync(path.join(lockPath(a), 'owner.json')), 'el cerrojo exterior')
    const second = spawn('node', [script, ...nested(a, b, ['true'])], { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    second.stderr.on('data', (d) => (err += d))
    assert.equal(await waitExit(second), 0, err)
    assert.match(err, /waiting up to 20 s/)
    assert.equal(await firstExited, 0)
    assert.equal(fs.existsSync(lockPath(b)), false)
  } finally {
    first.kill('SIGKILL')
    fs.rmSync(lockPath(a), { recursive: true, force: true })
    fs.rmSync(lockPath(b), { recursive: true, force: true })
  }
})

test('cerrojos anidados: el plazo del exterior cuenta desde que toma su cerrojo y no mata antes al interior', async () => {
  const a = `testnestAdl-${process.pid}`
  const b = `testnestBdl-${process.pid}`
  const first = spawn('node', [script, '--lock', a, '10', 'sleep', '4'], { stdio: 'ignore' })
  const firstExited = waitExit(first)
  try {
    await waitFor(() => fs.existsSync(path.join(lockPath(a), 'owner.json')), 'el cerrojo exterior')
    // Espera ~4 s al exterior y trabaja 4 s con plazos de 7 s: si el plazo contara desde el arranque (4 + 4 > 7 s),
    // el exterior mataría al interior; contando desde que toma el cerrojo, sobran 3 s para arrancar bajo carga.
    const started = Date.now()
    const second = spawn('node', [script, ...nested(a, b, ['sleep', '4'], { wait: 20, outerDeadline: 7, innerDeadline: 7 })], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let err = ''
    second.stderr.on('data', (d) => (err += d))
    assert.equal(await waitExit(second), 0, err)
    assert.ok(Date.now() - started >= 4000)
    await firstExited
  } finally {
    first.kill('SIGKILL')
    fs.rmSync(lockPath(a), { recursive: true, force: true })
    fs.rmSync(lockPath(b), { recursive: true, force: true })
  }
})

test('a deadline exit ends stderr with a next: line and prints the duration', () => {
  const r = run(['1', 'sleep', '30'])
  assert.equal(r.status, 124)
  assert.match(r.stderr, /duration: [\d.]+ s of 1 s \(margin -?[\d.]+ s\)/)
  assert.match(r.stderr.trimEnd().split('\n').at(-1), /^next: the command ran out of its 1 s deadline; this is not a test failure, rerun it or raise the deadline$/)
})

test('duration: line is printed on green too', () => {
  const r = run(['10', 'true'])
  assert.equal(r.status, 0)
  assert.match(r.stderr, /^duration: [\d.]+ s of 10 s \(margin [\d.]+ s\)$/m)
})

test('a live lock of another process gives 75 with the next: line as the last one', async () => {
  const name = `testnext-${process.pid}`
  const first = spawn('node', [script, '--lock', name, '30', 'sleep', '30'], { stdio: 'ignore' })
  let childPid = 0
  try {
    await waitFor(() => (childPid = readChildPid(name)) > 0, 'childPid in the lock')
    const r = run(['--lock', name, '10', 'true'])
    assert.equal(r.status, 75)
    assert.match(r.stderr.trimEnd().split('\n').at(-1), /^next: another process holds the testnext-\d+ lock \(pid \d+, started \S+, in \S+\); wait for it or rerun with --wait <s>$/)
  } finally {
    first.kill('SIGTERM')
    await waitExit(first)
    cleanup(name, childPid)
  }
})

test('a lock of a dead pid is recovered', () => {
  const name = `testdeadpid-${process.pid}`
  fs.mkdirSync(lockPath(name))
  fs.writeFileSync(path.join(lockPath(name), 'owner.json'), JSON.stringify({ pid: 999999, childPid: null, cwd: '/x', startedAt: 'yesterday' }))
  assert.equal(run(['--lock', name, '10', 'true']).status, 0)
  assert.equal(fs.existsSync(lockPath(name)), false)
})

test('two different repositories do not share a lock', async t => {
  const mk = () => {
    const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-test-repo-')))
    spawnSync('git', ['init', '-q', d])
    t.after(() => fs.rmSync(d, { recursive: true, force: true }))
    return d
  }
  const a = mk()
  const b = mk()
  const name = `testrepos-${process.pid}`
  const first = spawn('node', [script, '--lock', name, '30', 'sleep', '30'], { stdio: 'ignore', cwd: a })
  try {
    await waitFor(() => (readChildPidIn(name, a)) > 0, 'childPid in the lock')
    const other = run(['--lock', name, '10', 'true'], { cwd: b })
    assert.equal(other.status, 0, other.stderr)
    assert.equal(run(['--lock', name, '10', 'true'], { cwd: a }).status, 75)
  } finally {
    first.kill('SIGTERM')
    await waitExit(first)
  }
})

function readChildPidIn(name, cwd) {
  try {
    return JSON.parse(fs.readFileSync(path.join(lockPath(name, cwd), 'owner.json'), 'utf8')).childPid ?? 0
  } catch {
    return 0
  }
}

test('a command that cannot be launched exits 127 and still prints the duration line', () => {
  const r = run(['10', 'cuadrilla-no-such-binary-xyz'])
  assert.equal(r.status, 127)
  assert.match(r.stderr, /^duration: [\d.]+ s of 10 s \(margin [\d.]+ s\)$/m)
})
