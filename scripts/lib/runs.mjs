// Memoria de ejecuciones de cuadrilla: cada `check`, `e2e`, `stress` y repetición queda registrado en
// `<git common dir>/cuadrilla/runs.jsonl` (fuera del árbol versionado, compartido por todos los worktrees), con el
// código sobre el que corrió. Aquí están también el análisis de los fallos de cada runner, las reglas de variables
// prohibidas y los recuentos de verdes y rojos que usan el cierre y `evidence-check`. Es fricción y trazabilidad,
// no una firma: se puede editar a mano, y eso lo vigila la revisión.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CODE_EXEMPT, isCodePath, isMilestoneCode, parseE2E, porcelainPaths } from './evidence.mjs'
import { loadPerCore } from './load.mjs'

// Exit codes that mean the command could not run at all (permission denied, not found): an environment fault, not a
// verdict on the code. Handled like `closing.notRunExitCodes` but not configurable.
export const ENV_FAULT_CODES = [126, 127]
export const RESULT_KINDS = ['check', 'e2e', 'e2e-task', 'stress', 'repeat', 'test-only', 'check-task']
// Variables con las que `make` pasa a sus hijos las variables de la línea de órdenes (`make x X=…`).
export const STRIPPED_ENV = ['MAKEFLAGS', 'MFLAGS', 'MAKEOVERRIDES', 'MAKELEVEL']

const ANSI = /\u001b\[[0-9;]*m/g

// Copia del entorno sin las variables de `make`: los comandos del cierre no heredan variables de la línea de órdenes.
export function cleanEnv(env = process.env) {
  const copy = { ...env }
  for (const name of STRIPPED_ENV) delete copy[name]
  return copy
}

// Variables que define un fichero de entorno (`A=x`, `export A="x"`) y si su valor está vacío.
export function envFileKeys(text) {
  const keys = []
  for (const m of text.matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/gm)) {
    keys.push({ name: m[1], empty: m[2].replace(/["'\s]/g, '') === '' })
  }
  return keys
}

// Problemas de las variables prohibidas: una está «presente» si tiene un valor no vacío en el entorno o en un
// fichero de entorno (decisión 11).
export function forbiddenEnvProblems({ forbidden, env, envFiles }) {
  const problems = []
  for (const name of forbidden) {
    if (env[name] !== undefined && env[name] !== '') problems.push(`la variable prohibida ${name} está en el entorno`)
    for (const { file, text } of envFiles) {
      if (envFileKeys(text).some(key => key.name === name && !key.empty)) problems.push(`la variable prohibida ${name} tiene valor en ${file}`)
    }
  }
  return problems
}

// Los ficheros de `closing.envFiles` que existen en `top`.
export function readEnvFiles(top, config) {
  const found = []
  for (const file of config.closing.envFiles) {
    const full = path.join(top, file)
    if (fs.existsSync(full) && fs.statSync(full).isFile()) found.push({ file, text: fs.readFileSync(full, 'utf8') })
  }
  return found
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} falló: ${result.stderr.trim()}`)
  return result.stdout
}

// Directorio de la memoria: compartido por todos los worktrees del repositorio.
export function runsDir(cwd = process.cwd()) {
  return path.join(path.resolve(cwd, git(cwd, ['rev-parse', '--git-common-dir']).trim()), 'cuadrilla')
}

export function runsFile(cwd) {
  return path.join(runsDir(cwd), 'runs.jsonl')
}

// «El código» de un commit: hash de su árbol sin las entradas de primer nivel `.coordinacion` y `docs`. Un commit
// solo de documentación no lo cambia; los ficheros de la raíz (README.md, AGENTS.md…) sí cuentan.
export function codeHash(sha, cwd) {
  const entries = git(cwd, ['ls-tree', '-z', sha]).split('\0').filter(Boolean)
  const exempt = CODE_EXEMPT.map(prefix => prefix.replace(/\/$/, ''))
  const kept = entries.filter(entry => !exempt.includes(entry.slice(entry.indexOf('\t') + 1)))
  return crypto.createHash('sha256').update(kept.join('\0')).digest('hex')
}

// Estado del árbol: commit, código, rama (null con HEAD desacoplado) y si hay cambios de código sin commitear
// (también sin seguimiento y las dos rutas de un renombrado) o `.coordinacion/cuadrilla.json` distinto de HEAD.
export function workingState(cwd) {
  const sha = git(cwd, ['rev-parse', 'HEAD']).trim()
  const symbolic = spawnSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd, encoding: 'utf8' })
  const branch = symbolic.status === 0 ? symbolic.stdout.trim() : null
  const changed = porcelainPaths(git(cwd, ['status', '--porcelain', '-z', '--untracked-files=all']))
  const config = spawnSync('git', ['diff', '--quiet', 'HEAD', '--', ':/.coordinacion/cuadrilla.json'], { cwd })
  return { sha, code: codeHash(sha, cwd), branch, dirty: changed.some(isCodePath) || config.status === 1 }
}

export function newRunId() {
  return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
}

// ¿El fichero existe, no está vacío y su último byte no es un salto de línea? (una línea cortada a mitad, o una
// edición a mano que quitó el salto final)
function endsWithoutNewline(file) {
  if (!fs.existsSync(file)) return false
  const fd = fs.openSync(file, 'r')
  try {
    const { size } = fs.fstatSync(fd)
    if (size === 0) return false
    const last = Buffer.alloc(1)
    fs.readSync(fd, last, 0, 1, size - 1)
    return last[0] !== 0x0a
  } finally {
    fs.closeSync(fd)
  }
}

// Añade un registro con una sola escritura. Si el fichero acaba en una línea sin salto, la escritura empieza por
// uno: el fragmento queda como una línea inválida aparte y el registro nuevo no se pierde. Con dos escritores a la
// vez lo peor es una línea vacía, que `readRuns` salta.
export function appendRun(file, record) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const saved = { v: 1, id: record.id ?? newRunId(), at: record.at ?? new Date().toISOString(), ...record }
  fs.appendFileSync(file, (endsWithoutNewline(file) ? '\n' : '') + JSON.stringify(saved) + '\n')
  return saved
}

const isString = value => typeof value === 'string'
const isStringList = value => Array.isArray(value) && value.every(isString)

// ¿Es `record` un registro bien formado de esta versión del formato? Lo que no lo es se cuenta como inválido, para
// que ningún consumidor (status, evidence-check, el cierre) se caiga con una línea editada a mano o de otra versión.
function isWellFormed(record) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return false
  if (record.v !== 1 || !isString(record.id) || !isString(record.at) || Number.isNaN(Date.parse(record.at)) || !isString(record.kind)) return false
  if (RESULT_KINDS.includes(record.kind)) {
    return isString(record.sha) && isString(record.code) && typeof record.ok === 'boolean' && typeof record.dirty === 'boolean' && isStringList(record.failures) && isStringList(record.unidentified)
  }
  if (record.kind === 'note') return isString(record.run) && isString(record.reason)
  return true
}

// Lee la memoria; una línea que no es un registro bien formado se ignora y se cuenta en `invalid`.
export function readRuns(file) {
  if (!fs.existsSync(file)) return { records: [], invalid: 0 }
  const records = []
  let invalid = 0
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.trim() === '') continue
    let record
    try {
      record = JSON.parse(line)
    } catch {
      invalid++
      continue
    }
    if (isWellFormed(record)) records.push(record)
    else invalid++
  }
  return { records, invalid }
}

// Un identificador solo vale si ningún campo lleva `:`.
const goodId = (...fields) => fields.every(f => !f.includes(':'))

const PLAYWRIGHT_ID = String.raw`\s+\d+\s+(?:\[([^\]\s]+)\]\s+›\s+)?(\S+?):\d+:\d+\s+›`
// `playwright:<paquete>:<proyecto>:<fichero>`, sin la línea (en el código del cierre la prueba puede haberse movido).
function playwrightIds(output, mark, suffix = '') {
  const found = new Set()
  for (const raw of output.replace(ANSI, '').split('\n')) {
    const { pkg, line } = splitPrefix(raw)
    const m = new RegExp(`${mark}${PLAYWRIGHT_ID}${suffix}`).exec(line)
    if (m && goodId(pkg, m[1] ?? '', m[2])) found.add(`playwright:${pkg}:${m[1] ?? ''}:${m[2]}`)
  }
  return [...found]
}

// Quita el prefijo `<paquete>:<tarea>: ` que antepone turbo (y similares) y devuelve el paquete.
function splitPrefix(raw) {
  const m = /^([^\s:]+):([\w-]+): ?/.exec(raw)
  return m ? { pkg: m[1], line: raw.slice(m[0].length) } : { pkg: '', line: raw }
}

// Ficheros de Playwright con una línea `✓ … (retry #n)`: los que fallaron y pasaron al reintentar.
export function playwrightRetried(output) {
  return playwrightIds(output, '✓', String.raw`.*\(retry #\d+\)(?:\s*\([^)]*\))?\s*$`).sort()
}

// Pruebas que fallaron según la salida de Go, Vitest/Jest, node:test y Playwright (decisión 6). `failures` son
// identificadores de prueba; `unidentified`, paquetes de Go que fallan sin prueba nombrada. Únicos y ordenados.
export function parseFailures(output, root) {
  const failures = new Set()
  const unidentified = new Set()
  let goTests = []
  let running = false
  for (const raw of output.replace(ANSI, '').split('\n')) {
    const { pkg, line } = splitPrefix(raw)
    if (running) {
      const slow = /^\t\t(\w+) \(/.exec(line)
      if (slow) {
        goTests.push(slow[1])
        continue
      }
      running = false
    }
    let m
    if ((m = /^--- FAIL: (\S+) \(/.exec(line))) {
      goTests.push(m[1])
    } else if (/^\s*running tests:\s*$/.test(line)) {
      running = true
    } else if ((m = /^FAIL\t(\S+)/.exec(line))) {
      if (goTests.length === 0) {
        if (goodId(m[1])) unidentified.add(`go:${m[1]}`)
      } else {
        for (const test of goTests) if (goodId(m[1], test)) failures.add(`go:${m[1]}:${test}`)
      }
      goTests = []
    } else if ((m = /^\s*FAIL\s+(?:\|[^|]+\|\s+)?(\S+\.(?:test|spec)\.[cm]?[jt]sx?)(?:\s|$)/.exec(line))) {
      if (goodId(pkg, m[1])) failures.add(`js:${pkg}:${m[1]}`)
    } else if ((m = /^test at (\S+?):\d+:\d+$/.exec(line)) || (m = /^\s*location: '(.+?):\d+:\d+'$/.exec(line))) {
      const file = path.isAbsolute(m[1]) ? path.relative(root, m[1]) : m[1]
      if (goodId(file)) failures.add(`node:${file}`)
    }
  }
  for (const id of playwrightIds(output, '✘')) failures.add(id)
  return { failures: [...failures].sort(), unidentified: [...unidentified].sort() }
}

// Vigía del grupo del comando: un proceso en segundo plano que espera una línea por el fd 3, una tubería con el
// script. Si el script muere sin poder reenviar nada (SIGKILL, SIGQUIT…), llega EOF sin línea y mata el grupo entero;
// cuando el comando ha terminado, el script le manda la línea y el vigía sale sin tocar nada. Ignora SIGINT, SIGTERM y
// SIGHUP para seguir armado mientras un runner que atrapó la señal reenviada termina de cerrarse. Se lanza con doble
// fork (`( (…) & )`: el subshell intermedio sale en el acto) para que no sea hijo de nadie del comando: ni un `wait`
// sin argumentos de la shell ni un programa que recoge a todos sus hijos hasta ECHILD (`Process.waitall` de Ruby,
// `os.wait()` en bucle…) lo esperan, porque si lo esperasen se colgarían: el vigía espera al script, que espera al
// comando. Sigue en el grupo, así que `kill -KILL 0` lo alcanza igual. `exec 3<&-` deja el fd 3 fuera del comando, que
// corre en un `sh` nuevo (`exec sh -c "$1"`, el comando como argumento, sin interpolarlo en el texto del script). El
// espacio de `( (` es necesario: `((` es aritmética en bash.
const WATCH = "( (trap '' INT TERM HUP; read -r _ <&3 || kill -KILL 0) </dev/null >/dev/null 2>&1 & ); exec 3<&-\n"

// Lanza `sh -c <command>`, copiando la salida (a la salida propia si `echo`). Mientras corre escucha SIGINT, SIGTERM
// y SIGHUP: los reenvía al grupo de procesos del comando y marca `interrupted`. El comando corre en su propio grupo
// (`detached`) para que la señal llegue a todo su árbol (`make` y su runner, `cmd; otra`…) y no solo a `sh`.
// `detached` lo pone además en una sesión nueva, sin terminal de control: las señales del terminal (Ctrl-C, Ctrl-\,
// Ctrl-Z, el cuelgue) solo le llegan a través del script (Ctrl-Z para el script, no el comando), y si el script muere
// sin reenviar (SIGKILL) lo mata el vigía (`WATCH`). `stdin` se ignora: heredado, el comando leería del terminal a la
// vez que la shell y un runner lo vería como TTY (Vitest entraría en modo watch). `child.pid` es el `sh` que ejecuta el
// comando (el `exec` no cambia el pid ni el código de salida).
export function runShell(command, { cwd, env = process.env, echo = true }) {
  return new Promise(resolve => {
    const started = Date.now()
    let output = ''
    let interrupted = false
    let received = null
    // Los manejadores se registran antes del `spawn`: el `sh` hijo arranca en cuanto se lanza y puede mandar una señal
    // al script (`kill -INT $PPID`) antes de que vuelva `spawn`; sin manejador, Node moriría con la acción por defecto.
    // El manejador corre después, ya con `child` asignado; si el hijo no llegó a lanzarse, solo marca `interrupted`.
    let child
    const forwarders = ['SIGINT', 'SIGTERM', 'SIGHUP'].map(signal => {
      const forward = () => {
        interrupted = true
        received ??= signal
        if (child?.pid === undefined) return
        try {
          process.kill(-child.pid, signal)
        } catch {
          // ESRCH: el grupo ya no existe.
        }
      }
      process.on(signal, forward)
      return [signal, forward]
    })
    const release = () => {
      for (const [signal, forward] of forwarders) process.off(signal, forward)
    }
    try {
      child = spawn('sh', ['-c', `${WATCH}exec sh -c "$1"`, 'sh', command], {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
        detached: true,
      })
    } catch (error) {
      // Un argumento inválido hace fallar `spawn` en el acto: los manejadores no se quedan escuchando.
      release()
      throw error
    }
    // El vigía se libera cuando el comando ha terminado de verdad: ha salido `sh` y se han cerrado stdout y stderr.
    child.stdio[3]?.on('error', () => {})
    let pending = 3
    const settle = () => {
      if (--pending === 0) child.stdio[3]?.end('\n')
    }
    child.on('exit', settle)
    child.stdout.on('close', settle)
    child.stderr.on('close', settle)
    for (const [stream, sink] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ]) {
      stream.on('data', chunk => {
        output += chunk
        if (echo) sink.write(chunk)
      })
    }
    child.on('error', error => {
      release()
      resolve({ exitCode: 127, signal: null, interrupted, seconds: 0, durationMs: 0, output: String(error) })
    })
    child.on('close', (code, signal) => {
      release()
      // Un runner que atrapa la señal y sale con 0 no ha terminado bien: quien lo lanzó debe parar con 128 + señal.
      let exitCode = code ?? 128 + (os.constants.signals[signal] ?? 0)
      if (interrupted && exitCode === 0) exitCode = 128 + (os.constants.signals[received] ?? 0)
      resolve({
        exitCode,
        signal,
        interrupted,
        seconds: Math.round((Date.now() - started) / 1000),
        durationMs: Date.now() - started,
        output,
      })
    })
  })
}

// Guarda la salida de una ejecución en rojo en `<memoria>/logs/<id>.log` y devuelve la ruta.
export function writeRunLog(cwd, id, output) {
  const logs = path.join(runsDir(cwd), 'logs')
  fs.mkdirSync(logs, { recursive: true })
  const file = path.join(logs, `${id}.log`)
  fs.writeFileSync(file, output)
  return file
}

// What a `check-task` without its `scope:` line records as its failure. It names no test, so it is never owed a repeat.
export const NO_SCOPE = 'no scope line'
export const DOCS_SCOPE = 'docs scope with code'

// The code paths (`isMilestoneCode`) that change from `base` to `sha`.
function codeSince(cwd, base, sha) {
  const out = execFileSync('git', ['diff', '--name-only', '-z', '--no-renames', '--ignore-submodules=none', base, sha], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  return out.split('\0').filter(Boolean).filter(isMilestoneCode)
}

// The scope a `check-task` says it covered: the last `scope:` line of its output, or null.
export function checkScope(output) {
  return [...output.replace(ANSI, '').matchAll(/^scope: (docs|partial|full)\r?$/gm)].at(-1)?.[1] ?? null
}

// Ejecuta `command`, y salvo que se interrumpa o no llegue a ejecutarse (`closing.notRunExitCodes`) lo registra.
// Una muerte por señal (SIGSEGV, SIGKILL…) no es una interrupción: `exitCode` ya vale 128 + señal y, si ese código
// no está en `notRunExitCodes`, es un rojo como cualquier otro. Si el árbol o el código cambian mientras corre, la
// ejecución queda como `dirty`: ya no se puede atribuir al `sha` y `code` de antes.
// Un verde con un recuento `N flaky` de Playwright es un rojo `flaky`: sus `failures` son los ficheros que además
// pasaron al reintentar. Un `✘` sin ese recuento (un `test.fail()`) no deja huella. `record` es null si no se registró.
// Each record also says who asked for it (`by`, the script; `role`, CUADRILLA_ROLE of the session), the load per core
// before and after (`machineLoad`) and the seconds spent waiting for a lock (`waitSeconds`, written by run-with-deadline
// into CUADRILLA_WAIT_FILE), so that a slow milestone can be explained afterwards. Nothing is decided on them.
// `recordAs` is the command the record keeps when `command` is that template already filled in.
export async function runAndRecord({ kind, command: run, recordAs = run, cwd, env, root, closing, extra = {} }) {
  const command = recordAs
  const state = workingState(cwd)
  const waitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-wait-'))
  const waitFile = path.join(waitDir, 'seconds')
  const loadBefore = loadPerCore()
  let result
  let waitSeconds
  try {
    result = await runShell(run, { cwd, env: { ...(env ?? process.env), CUADRILLA_WAIT_FILE: waitFile } })
    waitSeconds = readWaits(waitFile)
  } finally {
    fs.rmSync(waitDir, { recursive: true, force: true })
  }
  const { exitCode, seconds, output, durationMs } = result
  // An environment fault (126/127, or ENOENT launching the shell) is not registered and creates no repeat debt.
  if (!result.interrupted && ENV_FAULT_CODES.includes(exitCode)) {
    return { exitCode, seconds, output, record: null, envFault: true }
  }
  if (result.interrupted || closing.notRunExitCodes.includes(exitCode)) {
    return { exitCode, seconds, output, record: null, interrupted: result.interrupted }
  }
  const flaky = exitCode === 0 && parseE2E(output).flaky > 0
  const scope = kind === 'check-task' ? checkScope(output) : null
  const unscoped = kind === 'check-task' && scope === null
  // `scope: docs` with code since the base: the script skipped what it had to check.
  const undocumented = scope === 'docs' ? codeSince(cwd, extra.base, state.sha) : []
  if (undocumented.length > 0) console.log(`scope docs, but the code changed: ${undocumented.join(', ')}`)
  const ok = exitCode === 0 && !flaky && !unscoped && undocumented.length === 0
  let failures = []
  let unidentified = []
  if (flaky) {
    const retried = new Set(playwrightRetried(output))
    failures = parseFailures(output, root).failures.filter(id => retried.has(id))
  } else if (!ok) {
    ;({ failures, unidentified } = parseFailures(output, root))
  }
  if (unscoped && failures.length === 0) failures = [NO_SCOPE]
  if (undocumented.length > 0 && failures.length === 0) failures = [DOCS_SCOPE]
  const after = workingState(cwd)
  const dirty = state.dirty || after.dirty || after.code !== state.code
  const by = path.basename(process.argv[1] ?? '', '.mjs') || null
  const trace = { by, role: process.env.CUADRILLA_ROLE || null, machineLoad: [loadBefore, loadPerCore()], waitSeconds }
  const record = { ...extra, ...(scope === null ? {} : { scope }), ...trace, id: newRunId(), kind, command, sha: state.sha, code: state.code, branch: state.branch, dirty, ok, flaky, exitCode, seconds, durationMs, failures, unidentified }
  const ratio = ok ? suspectRatio(readRuns(runsFile(cwd)).records, { kind, command, scope: scope ?? undefined, durationMs }) : null
  if (ratio !== null) {
    record.suspect = true
    console.error(`warning: this run took ${ratio.toFixed(1)}× the median of the last greens; check the machine load before trusting it`)
  }
  if (closing.seedPattern !== null) {
    const seed = new RegExp(closing.seedPattern, 'm').exec(output)
    if (seed && seed[1] !== undefined) record.seed = seed[1]
  }
  if (!ok) {
    writeRunLog(cwd, record.id, output)
    if (closing.maxLoad && loadBefore > closing.maxLoad) console.error(`warning: the machine was already busy when this run started (load ${loadBefore} per core); look at the environment before the code`)
  }
  return { exitCode, seconds, output, record: appendRun(runsFile(cwd), record) }
}

// Sum of the lines of the wait file (one number per lock waited for); 0 without it.
function readWaits(file) {
  if (!fs.existsSync(file)) return 0
  return Math.round(fs.readFileSync(file, 'utf8').split('\n').reduce((sum, line) => sum + (Number(line) || 0), 0))
}

// Duration of a record in ms (older records only have whole seconds).
const durationOf = r => (typeof r.durationMs === 'number' ? r.durationMs : (r.seconds ?? 0) * 1000)

// How many times slower than the median of the last 5 greens of the same kind, command and scope this run was, when that is
// more than 3 and there are at least 3 previous greens; null otherwise.
export function suspectRatio(records, { kind, command, scope, durationMs }) {
  const greens = records.filter(r => r.kind === kind && r.command === command && r.scope === scope && r.ok === true && r.flaky !== true).slice(-5)
  if (greens.length < 3) return null
  const sorted = greens.map(durationOf).sort((a, b) => a - b)
  const mid = sorted.length >> 1
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  if (median <= 0) return null
  return durationMs > 3 * median ? durationMs / median : null
}

// Exits 3 with the `next:` line when a result is an environment fault (126/127); returns otherwise. Writes nothing.
export function exitOnEnvFault(result) {
  if (!result.envFault) return
  console.error(`next: environment fault (exit ${result.exitCode}): fix the environment and rerun; this does not count against the task`)
  process.exit(3)
}

const isRun = record => RESULT_KINDS.includes(record.kind)

// Motivo de la nota que explica una ejecución, o null.
export function explanationOf(records, runId) {
  return records.find(r => r.kind === 'note' && r.run === runId)?.reason ?? null
}

// Verdes sobre `code`: cada `check` en verde vale 1 y cada `stress` en verde `stressSuites`, sin `dirty` y con el
// comando configurado hoy para su tipo.
export function greenCount(records, { code, stressSuites, commands }) {
  let count = 0
  for (const r of records) {
    if (!r.ok || r.dirty || r.code !== code || r.command !== commands[r.kind]) continue
    if (r.kind === 'check') count += 1
    else if (r.kind === 'stress') count += stressSuites
  }
  return count
}

// The greens a close needs on its code: `minGreenRuns` when there is a stress, whose job is to repeat, and the lower
// `minGreenChecks` when only the check can give them. `openMinGreen` (`open-milestone --min-green`) raises it for one
// milestone and never lowers it.
export function requiredGreens(closing, { withStress, openMinGreen }) {
  return Math.max(withStress ? closing.minGreenRuns : closing.minGreenChecks, openMinGreen ?? 0)
}

// Rojos sobre `code` que nadie ha explicado (las ejecuciones sobre árbol sucio no cuentan).
export function unexplainedReds(records, code) {
  return records.filter(r => isRun(r) && r.ok === false && !r.dirty && r.code === code && explanationOf(records, r.id) === null)
}

// The seed a repeat of `run` needs, or null.
const seedOwed = (run, rules) => (rules >= 2 && run.kind === 'stress' && run.seed !== undefined ? String(run.seed) : null)

// `(record, id)`: does that record settle the test `id` of the red `run`? See `unresolvedReds`.
function settledBy(run, { code, repeatTimes, rules = 1, repeatLoad = null, reusable = () => false }) {
  const seed = seedOwed(run, rules)
  const needsLoad = id => rules >= 3 && repeatLoad !== null && /^(?:js|playwright):/.test(id)
  return (r, id) =>
    r.kind === 'repeat' && r.target === id && r.ok === true && !r.dirty && new Date(r.at) > new Date(run.at) && r.times >= repeatTimes &&
    (seed === null || String(r.seed) === seed) && (!needsLoad(id) || (r.load === repeatLoad && r.loadEnded !== true)) &&
    (r.code === code || (rules >= 4 && reusable(r, id)))
}

// Rojos de código anterior, posteriores a `since`, que siguen sin saldar (decisión 5):
//   - sin pruebas identificadas: no cuentan (se corrigieron cambiando el código), salvo `flaky` (solo se explica);
//   - con más de `maxRepeatIds`: rotura en bloque, se salda con un `check` en verde posterior sobre un commit
//     descendiente y con otro `code`: un verde sobre el mismo código demuestra que no era determinista, y eso hay
//     que explicarlo;
//   - el resto: cada prueba necesita una repetición en verde de `repeatTimes` veces sobre `code`, posterior al rojo.
// `rules` is the version of the rules a close was written under (it is stored as `redRules` in the evidence):
//   1 (default): the 0.6 rules. Dirty reds are ignored and a seed is not required.
//   2: a red on a dirty tree that identifies tests is debt too (it was never a verdict on committed code), even on the
//      closing code, and a dirty block failure settles with any later clean green `check` on a descendant commit;
//      a stress red with a stored seed is settled only by a repeat with that same seed (`seeds`: id -> seeds).
//   3: as 2, and with a `repeatLoad` (`closing.repeatLoad`) a red of a `js:` or `playwright:` test is settled only by
//      a repeat made under that same load (`load === repeatLoad`) that did not lose it (`loadEnded`); `go:` and
//      `node:` ids are unchanged.
//   4: as 3, and a repeat on other code counts when `reusable(record, id)` says that nothing but other tests changed since
//      (`repeatReuse`); times, seed, load, clean tree and being later than the red are asked of it all the same.
export function unresolvedReds(records, opts) {
  const { code, since, maxRepeatIds, commands, isAncestor, rules = 1 } = opts
  const result = []
  for (const run of records) {
    if (!isRun(run) || run.ok !== false) continue
    const dirtyDebt = rules >= 2 && run.dirty === true
    if (run.dirty && !dirtyDebt) continue
    if (!dirtyDebt && run.code === code) continue
    if (new Date(run.at) < since || explanationOf(records, run.id) !== null) continue
    const failures = (run.failures ?? []).filter(f => f !== NO_SCOPE && f !== DOCS_SCOPE)
    if (failures.length === 0) {
      if (run.flaky && !run.dirty) result.push({ run, missing: [], block: false, flaky: true })
      continue
    }
    const later = r => r.ok === true && !r.dirty && new Date(r.at) > new Date(run.at)
    if (failures.length > maxRepeatIds) {
      const settled = records.some(r => r.kind === 'check' && later(r) && r.command === commands.check && (dirtyDebt || r.code !== run.code) && isAncestor(run.sha, r.sha))
      if (!settled) result.push({ run, missing: [], block: true, flaky: false })
      continue
    }
    const seed = seedOwed(run, rules)
    const settles = settledBy(run, opts)
    const missing = failures.filter(id => !records.some(r => settles(r, id)))
    if (missing.length > 0) result.push({ run, missing, block: false, flaky: false, seeds: Object.fromEntries(missing.map(id => [id, seed === null ? [] : [seed]])) })
  }
  return result
}

// The repeats of earlier code that settle a red on their own (rules 4): `{ id, runId, sha }`, the most recent one for each
// test and seed that no repeat on `code` settles.
export function reusedRepeats(records, opts) {
  const reused = new Map()
  for (const { run, missing } of unresolvedReds(records, { ...opts, reusable: undefined })) {
    const settles = settledBy(run, opts)
    for (const id of missing) {
      const record = records.findLast(r => settles(r, id))
      if (record) reused.set(record.id, { id, runId: record.id, sha: record.sha })
    }
  }
  return [...reused.values()]
}

// Pruebas que aún necesitan su repetición: únicas y ordenadas.
export function pendingIds(records, opts) {
  return [...new Set(unresolvedReds(records, opts).flatMap(r => r.missing))].sort()
}

// One entry per test and stored seed that still needs a repeat: `{ id, seed }` (seed null when the red has none),
// sorted. Shared by `repeat --pending` and `close-milestone`.
export function pendingEntries(records, opts) {
  const entries = new Map()
  for (const r of unresolvedReds(records, opts)) {
    for (const id of r.missing) {
      for (const seed of r.seeds?.[id]?.length ? r.seeds[id] : [null]) entries.set(`${id}\0${seed ?? ''}`, { id, seed })
    }
  }
  return [...entries.values()].sort((a, b) => (a.id + '\0' + (a.seed ?? '')).localeCompare(b.id + '\0' + (b.seed ?? '')))
}

// ¿`a` es ancestro de `b`? Un sha que ya no existe cuenta como que no.
export function isAncestor(a, b, cwd) {
  return spawnSync('git', ['merge-base', '--is-ancestor', a, b], { cwd }).status === 0
}
