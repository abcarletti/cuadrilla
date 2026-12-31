// Repite una prueba N veces, o las pruebas que un hito aún debe, y lo registra en la memoria de ejecuciones
// (`<git common dir>/cuadrilla/runs.jsonl`) como una repetición. Una prueba que falló en un rojo de código anterior
// solo se salda con una repetición en verde sobre el código del cierre (decisión 5) or, with `closing.testOnly`, on an
// earlier commit since which only other tests changed (`repeatReuse`, `js` and `playwright` tests only).
//
// Uso: node .coordinacion/scripts/repeat.mjs --id <id> [--times <n>] [--seed <n>] [--command "<orden>"]
//      node .coordinacion/scripts/repeat.mjs --pending --milestone <H#> [--list]
//
// `--id` es un identificador de prueba (`go:<paquete>:<Test>`, `js:<paquete>:<fichero>`, `node:<fichero>`,
// `playwright:<paquete>:<proyecto>:<fichero>`). La orden sale de la plantilla `repeat.<runner>` de cuadrilla.json; con
// `{times}` la orden se lanza una vez (el runner repite) y sin él, N veces, parando en el primer fallo. `--command`
// solo se acepta si el runner no tiene plantilla o la plantilla no puede construir la orden de ese id.
// `--pending` repite las pruebas de los rojos sin saldar desde la apertura del hito; con `--list` solo las lista.
// `--seed <n>` rellena `{seed}` en la plantilla (o en `--command`) y se guarda en el registro. Un rojo de stress con
// semilla (`closing.seedPattern`) solo se salda con una repetición con esa semilla: `--pending` la reutiliza.
//
// Una vuelta falla si el comando sale con otro código que 0, si no ejecutó ninguna prueba, si todas se saltaron o si
// Playwright cuenta una prueba intermitente (`N flaky`: falló y pasó al reintentar).
// Una vuelta interrumpida (o con un código de `closing.notRunExitCodes`) no registra nada y el script sale con ese
// código; una que sale con 126 o 127 es un fallo de entorno: no se registra, no genera deuda y el script sale con 3.
// Corre en cualquier worktree.
// Códigos de salida: 0 bien, 1 la repetición falló, no cuenta (cambió el código mientras corría) o queda algo pendiente, 2 uso, configuración, variables
// prohibidas, árbol sucio o estado incorrecto; 3 fallo de entorno (126/127); el de la señal si se interrumpe.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { instant, openingEntry, parseE2E } from './lib/evidence.mjs'
import { ENV_FAULT_CODES, appendRun, cleanEnv, exitOnEnvFault, forbiddenEnvProblems, isAncestor, newRunId, pendingEntries, readEnvFiles, readRuns, runShell, reusedRepeats, runsDir, runsFile, unresolvedReds, workingState, writeRunLog } from './lib/runs.mjs'
import { readEntries, readEvidenceOf } from './lib/status-commit.mjs'
import { repeatReuse, repeatTemplatesAt, testOnlyDiff } from './lib/tests-only.mjs'

// Sin `-` al principio: un valor así llegaría al runner como una opción.
export const SAFE_VALUE = /^(?!-)[A-Za-z0-9@._\/-]+$/
const ID_PATTERN = /^[A-Za-z0-9@._/:-]+$/
const USAGE = 'uso: repeat.mjs --id <id> [--times <n>] [--seed <n>] [--command "<orden>"] | repeat.mjs --pending --milestone <H#> [--list]'

// Campos de cada runner, en el orden en que aparecen en el identificador.
const FIELDS = {
  go: ['pkg', 'test'],
  js: ['pkg', 'file'],
  node: ['file'],
  playwright: ['pkg', 'project', 'file'],
}

// ¿La salida dice que no se ejecutó ninguna prueba? (una prueba renombrada: Go, Playwright, Vitest, node:test)
export function noTestsRan(output) {
  return /no tests to run|No tests found|No test files found/i.test(output) || /^(?:# |ℹ )tests 0$/m.test(output)
}

// Separa un identificador de prueba en su runner y sus campos; lanza si no es de un runner conocido.
export function parseId(id) {
  const [runner, ...parts] = id.split(':')
  const names = FIELDS[runner]
  if (names === undefined) throw new Error(`el identificador «${id}» no es de un runner conocido (go, js, node, playwright)`)
  if (parts.length !== names.length) throw new Error(`el identificador «${id}» debe tener la forma ${runner}:${names.map(n => `<${n}>`).join(':')}`)
  return { runner, fields: Object.fromEntries(names.map((name, i) => [name, parts[i]])) }
}

// Fills the placeholders of `template` (`{pkg}`, `{test}`, `{file}`, `{project}`, `{times}`, `{seed}`). Used values
// must be safe and non-empty. With `{times}` the runner repeats (one lap); without it, the script loops `times` times.
// Text between `[[` and `]]` is kept (without the brackets) when there is a seed and dropped when there is none, so one
// template serves seeded and unseeded reds. `{seed}` outside `[[…]]` needs a seed, and a seed needs a `{seed}`.
// Errors that the caller maps to a `next:` line carry a `code`.
const coded = (code, message) => Object.assign(new Error(message), { code })
export function repeatCommand(id, template, times, seed = null) {
  const { runner, fields } = parseId(id)
  let loops = times
  if (seed !== null && !SAFE_VALUE.test(seed)) throw new Error(`unsafe seed «${seed}»: only A-Z, a-z, 0-9, @ . _ / - (no leading -)`)
  template = template.replace(/\[\[(.*?)\]\]/gs, (_, inner) => (seed === null ? '' : inner))
  if (seed !== null && !template.includes('{seed}')) throw coded('NO_SEED_MARKER', `this runner template has no {seed}; add [[…{seed}…]] to repeat.${runner}`)
  const command = template.replace(/\{([a-z]+)\}/g, (marker, name) => {
    if (name === 'times') {
      loops = 1
      return String(times)
    }
    if (name === 'seed') {
      if (seed === null) throw coded('SEED_REQUIRED', `the template uses {seed} outside [[…]] but there is no seed for ${id}`)
      return seed
    }
    if (!Object.hasOwn(fields, name)) throw new Error(`el marcador ${marker} no existe para el runner ${runner} (usa ${Object.keys(fields).map(n => `{${n}}`).join(', ')} y {times})`)
    const value = fields[name]
    if (value === '') throw new Error(`el marcador ${marker} está vacío en el identificador «${id}»`)
    if (!SAFE_VALUE.test(value)) throw new Error(`valor no seguro «${value}» en ${marker}: solo A-Z, a-z, 0-9, @ . _ / - (sin - al principio)`)
    return value
  })
  return { command, loops }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const LOAD_SETTLE_MS = 2000
const LOAD_KILL_MS = 5000

// Runs `load` (closing.repeatLoad) in its own process group while `fn` runs. The group is killed on every way out:
// normal end, exception, SIGINT/SIGTERM/SIGHUP (SIGTERM, up to 5 s of grace, then SIGKILL). `fn` gets a handle:
// `ended()` says whether the load stopped by itself. Before `fn` runs the load gets 2 s to settle: an exit with
// 126/127 is an environment fault, any other exit means it does not keep the machine busy.
// Returns `fn`'s value, or `{ exitCode, record: null, envFault?, loadFault? }` when the load or a signal stopped it.
export async function withLoad(load, fn) {
  let signalled = null
  let child
  let exitedWith = null
  const onSignal = signal => {
    signalled ??= signal
    killGroup('SIGTERM')
  }
  const killGroup = signal => {
    if (child?.pid === undefined) return
    try {
      process.kill(-child.pid, signal)
    } catch {
      // ESRCH: the group is already gone.
    }
  }
  const groupAlive = () => {
    try {
      process.kill(-child.pid, 0)
      return true
    } catch {
      return false
    }
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  for (const signal of signals) process.on(signal, onSignal)
  const stopLoad = async () => {
    killGroup('SIGTERM')
    for (const deadline = Date.now() + LOAD_KILL_MS; groupAlive() && Date.now() < deadline;) await sleep(50)
    if (groupAlive()) killGroup('SIGKILL')
  }
  try {
    child = spawn('sh', ['-c', load], { detached: true, stdio: 'ignore' })
    child.on('error', () => {
      exitedWith ??= 127
    })
    child.on('exit', (code, signal) => {
      exitedWith ??= code ?? 128 + (os.constants.signals[signal] ?? 0)
    })
    for (const deadline = Date.now() + LOAD_SETTLE_MS; Date.now() < deadline && signalled === null && exitedWith === null;) await sleep(50)
    if (signalled !== null) return { exitCode: 128 + (os.constants.signals[signalled] ?? 0), record: null }
    if (exitedWith !== null) {
      if (ENV_FAULT_CODES.includes(exitedWith)) return { exitCode: exitedWith, record: null, envFault: true }
      return { exitCode: 2, record: null, loadFault: true }
    }
    return await fn({ ended: () => exitedWith !== null, signalled: () => signalled })
  } finally {
    await stopLoad()
    for (const signal of signals) process.off(signal, onSignal)
  }
}

// Exits 2 with the `next:` line when the load ended at once; returns otherwise.
export function exitOnLoadFault(result, name = 'repeat') {
  if (!result.loadFault) return
  console.error(`${name}: closing.repeatLoad ended at once`)
  console.error('next: closing.repeatLoad ended at once; it must keep the machine busy until it is stopped')
  process.exit(2)
}

// Ejecuta `command` `loops` veces y lo registra como una repetición. Una vuelta falla si el comando no sale con 0, si no
// ejecutó ninguna prueba, si todas se saltaron (`skip` o `fixme`) o si trae un recuento `N flaky`; se para en la primera que falla. Si una vuelta se
// interrumpe o sale con un código de `closing.notRunExitCodes`, no se registra nada y `record` es null.
// With `load` (closing.repeatLoad) and a `js` or `playwright` id, the laps run under that load (see `withLoad`); the
// record carries `load`, and `loadEnded: true` when the load stopped before the last lap (it then settles nothing).
export async function repeatOnce({ id, command, loops, times, cwd, closing, seed = null, load = null }) {
  if (load !== null && /^(?:js|playwright):/.test(id)) return withLoad(load, handle => runLaps({ id, command, loops, times, cwd, closing, seed, load, handle }))
  return runLaps({ id, command, loops, times, cwd, closing, seed, load: null, handle: null })
}

async function runLaps({ id, command, loops, times, cwd, closing, seed, load, handle }) {
  const before = workingState(cwd)
  let laps = 0
  let seconds = 0
  let exitCode = 0
  let failedOutput = null
  for (let lap = 0; lap < loops; lap++) {
    // A signal between two laps (no runShell running) stops the repetition too.
    const caught = handle?.signalled() ?? null
    if (caught !== null) return { exitCode: 128 + (os.constants.signals[caught] ?? 0), record: null }
    const result = await runShell(command, { cwd, env: cleanEnv() })
    // An environment fault (126/127) is not a verdict: nothing is recorded and the caller exits 3.
    if (!result.interrupted && ENV_FAULT_CODES.includes(result.exitCode)) return { exitCode: result.exitCode, record: null, envFault: true }
    if (result.interrupted || closing.notRunExitCodes.includes(result.exitCode)) return { exitCode: result.exitCode, record: null }
    seconds += result.seconds
    const e2e = parseE2E(result.output)
    if (result.exitCode !== 0 || noTestsRan(result.output) || (e2e.skipped > 0 && e2e.passed === 0) || e2e.flaky > 0) {
      exitCode = result.exitCode
      failedOutput = result.output
      break
    }
    laps++
  }
  const ok = failedOutput === null
  const loadEnded = handle?.ended() === true
  const after = workingState(cwd)
  const record = {
    id: newRunId(),
    kind: 'repeat',
    command,
    target: id,
    times,
    passes: loops === 1 ? (ok ? times : 0) : laps,
    ok,
    exitCode,
    seconds,
    failures: ok ? [] : [id],
    unidentified: [],
    sha: before.sha,
    code: before.code,
    branch: before.branch,
    dirty: before.dirty || after.dirty || after.code !== before.code,
    load,
  }
  if (loadEnded) record.loadEnded = true
  if (seed !== null) record.seed = seed
  if (!ok) writeRunLog(cwd, record.id, failedOutput)
  return { exitCode, record: appendRun(runsFile(cwd), record) }
}

// Instante en que se abrió el hito (el de la evidencia de su línea ABIERTO o REABIERTO), o null si no está abierto.
// Lanza si la línea no tiene una evidencia legible.
export function openingInstant(top, config, milestone) {
  const entry = openingEntry(readEntries(top, config), milestone)
  if (entry === null) return null
  const evidence = readEvidenceOf(top, entry)
  const at = evidence && typeof evidence.recordedAt === 'string' && typeof evidence.offset === 'string' ? instant(evidence.recordedAt, evidence.offset) : null
  if (at === null || Number.isNaN(at.getTime())) throw new Error(`falta la evidencia de «${entry.line}» o no tiene hora válida`)
  return at
}

function fail(code, message) {
  console.error(message)
  process.exit(code)
}

function parseArgs(argv) {
  const args = { id: null, times: null, command: null, pending: false, milestone: null, list: false, seed: null }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--pending' || flag === '--list') {
      args[flag.slice(2)] = true
    } else if (['--id', '--times', '--command', '--milestone', '--seed'].includes(flag)) {
      const value = argv[++i]
      if (value === undefined || value === '' || args[flag.slice(2)] !== null) fail(2, USAGE)
      args[flag.slice(2)] = value
    } else {
      fail(2, USAGE)
    }
  }
  if (args.seed !== null && !SAFE_VALUE.test(args.seed)) fail(2, 'repeat: --seed has unsafe characters (only A-Z, a-z, 0-9, @ . _ / -)\nnext: pass a plain seed such as --seed 42')
  if (args.times !== null && !/^[1-9]\d*$/.test(args.times)) fail(2, 'repeat: --times debe ser un entero mayor o igual que 1')
  if (args.pending) {
    if (args.milestone === null || args.id !== null || args.command !== null || args.times !== null || args.seed !== null) fail(2, USAGE)
    if (!/^H\d+[A-Z]?$/.test(args.milestone)) fail(2, `repeat: «${args.milestone}» no es un hito válido (H2C, H3…)`)
  } else if (args.id === null || args.milestone !== null || args.list) {
    fail(2, USAGE)
  }
  return args
}

// Cómo lanzar a mano la repetición de `id` cuando la plantilla no sirve.
export function manualRepeatHint(id) {
  return `lánzala a mano: node .coordinacion/scripts/repeat.mjs --id ${id} --command "<orden>"`
}

// La orden de repetición que sale de la plantilla de cuadrilla.json para `id`, o el motivo por el que no puede
// construirse (sin sugerir `--command`: eso lo añade quien lo cuenta): `{ built }` o `{ error }`.
export function fromTemplate(id, config, top, times, seed = null) {
  let parsed
  try {
    parsed = parseId(id)
  } catch (error) {
    return { error: error.message }
  }
  const template = config.repeat[parsed.runner]
  if (template === null) return { error: `sin plantilla repeat.${parsed.runner} en cuadrilla.json` }
  if (parsed.runner === 'node' && !fs.existsSync(path.join(top, parsed.fields.file))) {
    return { error: `${parsed.fields.file} no existe desde la raíz (si la prueba se borró, explica el rojo con runs.mjs explain; si se lanza desde otro directorio, la orden es otra)` }
  }
  try {
    return { built: repeatCommand(id, template, times, seed) }
  } catch (error) {
    return { error: error.message, code: error.code }
  }
}

// Lo que debe cumplirse antes de ejecutar nada: sin variables prohibidas y sin cambios de código sin commitear.
function requireRunnable(top, config) {
  const problems = forbiddenEnvProblems({ forbidden: config.closing.forbiddenEnv, env: process.env, envFiles: readEnvFiles(top, config) })
  if (problems.length > 0) fail(2, `repeat: no se ejecuta nada:\n  ${problems.join('\n  ')}`)
  if (workingState(top).dirty) fail(2, 'repeat: hay cambios sin commitear: la repetición no contaría con cambios sin commitear')
}

// Ejecuta la repetición e informa; si se interrumpe sale con el código de la señal. `counted` es que sirve para saldar
// algo: en verde y sin cambios de código mientras corría (un verde `dirty` no salda nada).
async function repeatAndReport({ id, command, loops, times, top, config, seed = null }) {
  console.log(`\n== repeat: ${id}: ${command}${loops > 1 ? ` (${loops} veces)` : ''}`)
  const result = await repeatOnce({ id, command, loops, times, cwd: top, closing: config.closing, seed, load: config.closing.repeatLoad })
  exitOnEnvFault(result)
  exitOnLoadFault(result)
  const { exitCode, record } = result
  if (record === null) {
    console.log(`repeat: ${id} interrumpida o con un código de closing.notRunExitCodes (${exitCode}): no se registra`)
    process.exit(exitCode)
  }
  const uncounted = record.dirty ? ' (árbol con cambios de código: no cuenta para el cierre)' : ''
  console.log(`repeat: ${id} ${record.ok ? (record.dirty ? 'en verde pero no cuenta' : 'en verde') : 'en ROJO'}: ${record.passes} de ${record.times} (id ${record.id})${uncounted}`)
  if (!record.ok) console.log(`log: ${path.join(runsDir(top), 'logs', record.id + '.log')}`)
  if (record.loadEnded) console.error('next: the load ended before the repetitions; rerun with a load that lasts')
  return { record, counted: record.ok && !record.dirty && !record.loadEnded }
}

async function repeatId(args, top, config) {
  const times = args.times === null ? config.closing.repeatTimes : Number(args.times)
  const id = args.id
  let plan
  if (args.command === null) {
    const result = fromTemplate(id, config, top, times, args.seed)
    if (result.code === 'NO_SEED_MARKER') fail(2, `repeat: ${result.error}\nnext: ${result.error}`)
    if (result.code === 'SEED_REQUIRED') fail(2, `repeat: ${result.error}\nnext: pass --seed <n>`)
    if (result.error) fail(2, `repeat: ${result.error}: usa --command`)
    plan = result.built
  } else {
    if (!ID_PATTERN.test(id)) fail(2, `repeat: el identificador «${id}» solo puede llevar A-Z, a-z, 0-9, @ . _ / : -`)
    if (fromTemplate(id, config, top, times, args.seed).built) fail(2, `repeat: hay plantilla repeat.${id.split(':')[0]}: no se acepta --command`)
    if (args.seed === null && args.command.includes('{seed}')) fail(2, 'repeat: --command uses {seed} but there is no --seed\nnext: pass --seed <n>, or drop {seed} from --command')
    if (args.seed !== null && !args.command.includes('{seed}')) fail(2, 'repeat: this command has no {seed}\nnext: add {seed} to --command, or drop --seed')
    const command = args.command.replaceAll('{times}', String(times)).replaceAll('{seed}', args.seed ?? '{seed}')
    plan = { command, loops: command === args.command.replaceAll('{seed}', args.seed ?? '{seed}') ? times : 1 }
  }
  requireRunnable(top, config)
  const { counted } = await repeatAndReport({ id, ...plan, times, top, config, seed: args.seed })
  process.exit(counted ? 0 : 1)
}

// Which green repeats of earlier commits still hold at `headSha` (`repeatReuse`), read from the repository at `top`.
export function reuseAt(top, config, headSha) {
  const cfg = config.closing.testOnly
  return repeatReuse({ cfg, headSha, isAncestor: (a, b) => isAncestor(a, b, top), repeatAt: sha => repeatTemplatesAt(sha, top), diff: base => testOnlyDiff({ base, head: headSha, cwd: top, cfg }) })
}

export const reusedLine = (id, runId, sha) => `${id}: reusing the green repeat ${runId} of ${sha.slice(0, 7)}, only other tests changed since`

async function repeatPending(args, top, config) {
  let since
  try {
    since = openingInstant(top, config, args.milestone)
  } catch (error) {
    fail(2, `repeat: ${error.message}`)
  }
  if (since === null) fail(2, `repeat: ${args.milestone} no está abierto`)
  const { repeatTimes, maxRepeatIds } = config.closing
  const { records } = readRuns(runsFile(top))
  const state = workingState(top)
  const ropts = { code: state.code, since, repeatTimes, maxRepeatIds, commands: config.commands, isAncestor: (a, b) => isAncestor(a, b, top), rules: 4, repeatLoad: config.closing.repeatLoad, reusable: reuseAt(top, config, state.sha) }
  const reds = unresolvedReds(records, ropts)
  const ids = pendingEntries(records, ropts)
  const others = reds.filter(r => r.block || r.flaky)
  console.log(`repeat: desde la apertura de ${args.milestone} (${since.toISOString()}), código ${state.sha.slice(0, 7)}:`)
  for (const { id, runId, sha } of reusedRepeats(records, ropts)) console.log(`  ${reusedLine(id, runId, sha)}`)
  if (ids.length === 0 && others.length === 0) console.log('  no queda nada pendiente')
  for (const { id, seed } of ids) console.log(`  ${id}${seed === null ? '' : ` (seed ${seed})`}`)
  for (const { run, block } of others) {
    const what = block
      ? 'rotura en bloque; se salda con un check en verde posterior (run.mjs check)'
      : 'intermitente sin pruebas identificadas; explícalo con runs.mjs explain'
    console.log(`  ${run.id} (${run.kind}, ${run.at}): ${what}`)
  }
  if (args.list) process.exit(0)

  let pending = others.length
  if (ids.length > 0) requireRunnable(top, config)
  for (const { id, seed } of ids) {
    const result = fromTemplate(id, config, top, repeatTimes, seed)
    if (result.error) {
      console.log(`repeat: ${id}: ${result.error}\n  ${manualRepeatHint(id)}${seed === null ? '' : ` --seed ${seed}`}`)
      pending++
      continue
    }
    const { counted } = await repeatAndReport({ id, ...result.built, times: repeatTimes, top, config, seed })
    if (!counted) pending++
  }
  process.exit(pending === 0 ? 0 : 1)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `repeat: ${error.message}`)
  }
  if (args.pending) await repeatPending(args, top, config)
  else await repeatId(args, top, config)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
