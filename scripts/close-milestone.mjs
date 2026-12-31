// Cierre de hito: ejecuta en orden las comprobaciones de cierre, registra cada ejecución en la memoria
// (`<git common dir>/cuadrilla/runs.jsonl`) y, solo si todas salen bien, versiona la evidencia v2 y la línea
// `<HITO> CERRADO …` de estado.md en un commit propio. Los comandos salen de `.coordinacion/cuadrilla.json`; un `e2e` o
// `stress` a null queda como `{pending: "H0"}` y la línea dice `CERRADO (pendiente de H0: e2e, stress)` (solo lo
// pendiente). One set to false in the file does not apply: `{ notApplicable: true }` and no note. Without stress
// (pending or not applicable) the check runs again until `closing.minGreenChecks` greens on the code of the close
// (`greenRules: 3`, `checkRuns`). `open-milestone --min-green` raises either minimum for its milestone. The first
// stress waits for a load per core of at most `closing.maxLoad`; the next ones only follow the load it made.
//
// Uso: node .coordinacion/scripts/close-milestone.mjs --milestone <HITO>
//
// Lo lanza el jefe, después de la revisión de diseño de toda la app, la pasada de docs y los merges de sus `fix/`.
//
// Compuertas nuevas (1.0), antes de las comprobaciones de abajo; cada fallo dice `next:` con la acción:
//   a. la fila del hito en estado.md empieza por `**<done>**` y nada dice `**<H> <closing>`.   b. Cada merge de tarea
//   del hito sin `DONE` tiene una línea en decisiones.md con su asunto exacto.   c. Ningún plan del hito queda en
//   `docs/planes/`, `docs/plans/` ni `docs/superpowers/plans/`.   d. `pendientes-check --closing <H>`.   e. quiet-check
//   (o `commands.quietCheck`) antes de las ejecuciones y otra vez después.   f. `commands.cleanCheck`, junto al
//   clean-check propio. El rojo del e2e de una tarea `covered-by` otra con `DONE` posterior no cuenta como rojo.
//
// Pasos (se para en el primero que falla y no escribe nada):
//   1. HITO cumple /^H\d+[A-Z]?$/.   2. Configuración válida.   3. Corre en el árbol principal, limpio y en `baseBranch`.
//   4. estado.md existe y las líneas de hito siguen el orden de sus commits.   5. El hito está abierto (ABIERTO o
//   REABIERTO): `open-milestone` lo abre.   6. Sin variables de `closing.forbiddenEnv` en el entorno ni en
//   `closing.envFiles`.   7. Guarda sha y código; sin rojos sin explicar sobre ese código.   8. Los comandos corren sin
//   `MAKEFLAGS`, `MFLAGS`, `MAKEOVERRIDES` ni `MAKELEVEL`.   9. clean-check y skip-check.   10. `commands.check`,
//   with `closing.adverseClock` its command once per clock (CUADRILLA_CLOCK and TZ), and then
//   `commands.e2e` (o un e2e verde y limpio ya registrado sobre el código exacto del cierre; uno de `commands.e2eTask` no vale) y `commands.stress`, cada uno registrado.
//       A recorded stress counts by the same rules as that e2e (`reusableRuns`): then only the runs missing for
//       `closing.minGreenRuns` are launched, maybe none; with none to reuse, at least one.
//       Failing that, with `closing.testOnly` and only tests or their helpers changed since the last green stress of an
//       ancestor, its command repeats the changed and the affected tests (`test-only`) and the evidence says `stress.reusedFrom`.
//   11. Rojos de código anterior desde la apertura: un intermitente sin pruebas o una rotura en bloque sin saldar para;
//   cada prueba pendiente se repite con su plantilla `repeat.*`, unless a repeat of an earlier commit still holds (`repeatReuse`).   12. Relee la memoria: verdes, rojos sin explicar y sin
//   saldar.   13. HEAD sin mover y árbol limpio.   14. Evidencia v2 y línea CERRADO en su commit.
// Cada comando se lanza con `sh -c`, hereda la salida y la copia a un búfer para analizarla.
// Códigos de salida: 0 bien; 1 falló una comprobación o queda algo sin saldar; 2 uso, configuración, árbol o rama
// equivocados, hito no abierto o ya cerrado, o variables prohibidas; el de la señal (129, 130, 143…) si una ejecución se
// interrumpe o sale con un código de `closing.notRunExitCodes`: en ese caso no se registra ni se escribe nada; 3 si un
// comando sale con 126 o 127 (fallo de entorno), tampoco se registra ni se escribe nada.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { COMMIT_SUBJECT, ESTADO, milestoneState, openingEntry, parseE2E, tasksWithoutDone } from './lib/evidence.mjs'
import { withCoveredNotes } from './lib/closes.mjs'
import { waitForLoad } from './lib/load.mjs'
import { expandTestOnly, findReusableStress, testOnlyDiff } from './lib/tests-only.mjs'
import { markers } from './lib/markers.mjs'
import { closedRowFindings } from './pendientes-check.mjs'
import {
  RESULT_KINDS,
  cleanEnv,
  envFileKeys,
  explanationOf,
  forbiddenEnvProblems,
  greenCount,
  isAncestor,
  pendingEntries,
  readEnvFiles,
  readRuns,
  requiredGreens,
  reusedRepeats,
  exitOnEnvFault,
  runAndRecord,
  runsDir,
  runsFile,
  unexplainedReds,
  unresolvedReds,
  workingState,
} from './lib/runs.mjs'
import { exitOnLoadFault, fromTemplate, manualRepeatHint, openingInstant, repeatOnce, reuseAt, reusedLine, withLoad } from './repeat.mjs'
import { fail, git, lineCommit, lineCommitTime, printOtherOpenMilestones, readEvidenceOf, requireMilestoneOrder, startMilestoneScript, writeMilestoneLine } from './lib/status-commit.mjs'

const NAME = 'close-milestone'
const CLEAN_CHECK = fileURLToPath(new URL('./clean-check.mjs', import.meta.url))
const SKIP_CHECK = fileURLToPath(new URL('./skip-check.mjs', import.meta.url))
const PENDIENTES_CHECK = fileURLToPath(new URL('./pendientes-check.mjs', import.meta.url))
const QUIET_CHECK = fileURLToPath(new URL('./quiet-check.mjs', import.meta.url))
const PLAN_DIRS = ['docs/planes', 'docs/plans', 'docs/superpowers/plans']

// Files under the plan folders whose relative path holds the milestone as a whole token (`h1` does not match `h11`).
export function plansOfMilestone(top, milestone) {
  const token = new RegExp(`(^|[^a-z0-9])${milestone.toLowerCase()}([^a-z0-9]|$)`)
  const found = []
  const walk = dir => {
    if (!fs.existsSync(path.join(top, dir))) return
    for (const entry of fs.readdirSync(path.join(top, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(rel)
      else if (token.test(rel.toLowerCase())) found.push(rel)
    }
  }
  PLAN_DIRS.forEach(walk)
  return found
}

// The recorded runs that count as the e2e or the stress of a close: green, clean, neither flaky nor suspect, of the
// configured command, on the exact code of the close, not from before the opening and not cited by `citedBefore`, the
// earlier closes of the same milestone (the opening instant has a resolution of a minute). Citing by the close of another
// milestone does not count.
export function reusableRuns(records, { kind, command, code, since, citedBefore }) {
  return records.filter(r => r.kind === kind && r.command === command && r.ok === true && r.dirty === false && r.flaky !== true && r.suspect !== true && r.code === code && Date.parse(r.at) >= since.getTime() && !citedBefore.has(r.id))
}

// The `stress` runs missing to reach `minGreenRuns`: each one is worth `stressSuites` greens. With none to reuse there is
// always at least one.
export function stressRunsNeeded({ greens, minGreenRuns, stressSuites, reusable = 0 }) {
  return Math.max(reusable > 0 ? 0 : 1, Math.ceil(Math.max(0, minGreenRuns - greens) / stressSuites))
}

// Lanza un paso que no se registra (clean-check, skip-check) heredando la salida.
function step(label, program, args, cwd, env) {
  console.log(`\n== ${NAME}: ${label}`)
  const result = spawnSync(program, args, { cwd, env, stdio: 'inherit' })
  // Una señal no es un fallo de la comprobación: se sale con 128 + señal, como una ejecución interrumpida.
  if (result.signal) process.exit(128 + (os.constants.signals[result.signal] ?? 0))
  if (result.status !== 0) fail(1, `${NAME}: «${label}» falló; no se escribe nada`)
}

// Runs a gate that is not recorded (pendientes-check, quiet-check, commands.cleanCheck…) inheriting its output; exits 1
// with the `next:` line if it fails and with 128 + signal if a signal kills it.
function gate(label, program, args, cwd, env, next, exit2 = null) {
  console.log(`\n== ${NAME}: ${label}`)
  const result = spawnSync(program, args, { cwd, env, stdio: 'inherit' })
  if (result.signal) process.exit(128 + (os.constants.signals[result.signal] ?? 0))
  if (result.status === 2 && exit2) fail(2, `${NAME}: "${label}" could not run; nothing is written\nnext: ${exit2}`)
  if (result.status !== 0) fail(1, `${NAME}: "${label}" failed; nothing is written\nnext: ${next}`)
}

// Sale con ese código sin escribir nada si la ejecución se interrumpió o no llegó a ejecutarse.
function stopIfNotRun(label, result) {
  exitOnEnvFault(result)
  exitOnLoadFault(result, NAME)
  const { exitCode, record } = result
  if (record !== null) return
  console.error(`${NAME}: «${label}» interrumpida o con un código de closing.notRunExitCodes (${exitCode}): no se registra ni se escribe nada`)
  process.exit(exitCode)
}

// Ejecuta un comando de la configuración y lo registra; null → pendiente de H0.
async function runCommand(kind, { top, config, env }) {
  const command = config.commands[kind]
  if (command === null && config.commands.notApplicable.includes(kind)) {
    console.log(`\n== ${NAME}: commands.${kind} does not apply to this project (false)`)
    return null
  }
  if (command === null) {
    console.log(`\n== ${NAME}: commands.${kind} es null; queda pendiente de H0`)
    return null
  }
  console.log(`\n== ${NAME}: ${command}`)
  const result = await runAndRecord({ kind, command, cwd: top, env, root: top, closing: config.closing })
  stopIfNotRun(command, result)
  if (!result.record.ok) {
    const flaky = result.record.flaky ? ', intermitente: falló y pasó al reintentar' : ''
    fail(1, `${NAME}: «${command}» falló (${kind}${flaky}; id ${result.record.id}, log ${path.join(runsDir(top), 'logs', `${result.record.id}.log`)}); no se escribe nada`)
  }
  return result
}

// `closing.testOnly`: when since the last green stress of an ancestor only tests and their helpers changed, its command
// repeats the changed tests and the affected ones in place of the stress. Null when the stress has to run, saying why.
async function runTestOnly({ top, config, env, sha, records }) {
  const { closing, commands } = config
  const cfg = closing.testOnly
  const found = findReusableStress(records, { headSha: sha, command: commands.stress, isAncestor: (a, b) => isAncestor(a, b, top), diff: base => testOnlyDiff({ base, head: sha, cwd: top, cfg }) })
  const runsStress = why => {
    console.log(`\n== ${NAME}: the stress runs: ${why}`)
    return null
  }
  if (found.record === null) return runsStress(found.reason)
  const { record: base, files, deleted, affected } = found
  if (files.length === 0 && affected.length === 0) return runsStress(`since the stress ${base.id} test files were only deleted: ${deleted.join(', ')}`)
  const seed = crypto.randomInt(1, 2 ** 31)
  const command = expandTestOnly(cfg.command, { base: base.sha, files: [...files, ...affected], seed, times: cfg.times })
  console.log(`\n== ${NAME}: only tests changed since the green stress ${base.id}: test-only instead of the stress (seed ${seed})\n== ${NAME}: ${command}`)
  const run = async handle => {
    const extra = { reusedFrom: base.id, files, deleted, affected, seed, load: closing.repeatLoad }
    const result = await runAndRecord({ kind: 'test-only', command, cwd: top, env, root: top, closing, extra })
    return { ...result, loadEnded: handle?.ended() === true }
  }
  const result = closing.repeatLoad === null ? await run(null) : await withLoad(closing.repeatLoad, run)
  // The command says it did not run (say, it does not fit): the stress runs as usual. An interruption stops the close.
  if (result.record === null && result.interrupted === false) return runsStress(`closing.testOnly.command exited with ${result.exitCode} (closing.notRunExitCodes): nothing is recorded`)
  stopIfNotRun(command, result)
  const { record } = result
  if (result.loadEnded) fail(1, `${NAME}: closing.repeatLoad ended before the test-only run did (id ${record.id}); nothing is written\nnext: rerun with a load that lasts`)
  if (!record.ok) fail(1, `${NAME}: the test-only run failed (id ${record.id}, log ${path.join(runsDir(top), 'logs', `${record.id}.log`)}); nothing is written`)
  return { reusedFrom: base.id, testOnly: { runId: record.id, files, deleted, affected, seed, seconds: record.seconds } }
}

const explainHint = id => `node .coordinacion/scripts/runs.mjs explain --run ${id} --reason "<motivo>"`

// Primera línea de la salida de cada comando de `closing.versions`; `no disponible` si falla.
function versionsOf(top, config, env) {
  const versions = {}
  for (const [name, command] of Object.entries(config.closing.versions)) {
    const result = spawnSync('sh', ['-c', command], { cwd: top, env, encoding: 'utf8', timeout: 30_000 })
    const first = result.status === 0 ? (result.stdout.trim() || result.stderr.trim()).split('\n')[0].trim() : ''
    versions[name] = first === '' ? 'no disponible' : first
  }
  return versions
}

async function main() {
  const { milestone, top, config, entries } = startMilestoneScript(NAME, process.argv.slice(2))
  requireMilestoneOrder(NAME, entries)
  const state = milestoneState(entries, milestone)
  if (state === 'CERRADO') fail(2, `${NAME}: ${milestone} ya está cerrado en ${ESTADO}; para volver a trabajar en él: reopen-milestone`)
  if (state === null) fail(2, `${NAME}: ${milestone} no está abierto: abre el hito con open-milestone`)
  const forbidden = forbiddenEnvProblems({ forbidden: config.closing.forbiddenEnv, env: process.env, envFiles: readEnvFiles(top, config) })
  if (forbidden.length > 0) fail(2, `${NAME}: no se ejecuta nada:\n  ${forbidden.join('\n  ')}`)

  const { closing, commands } = config
  const m = markers(config.language)
  const estadoText = fs.readFileSync(path.join(top, ESTADO), 'utf8')

  // The status row says it is done, and nothing says «H# closing».
  if (!new RegExp(`^\\|\\s*${milestone}\\s*\\|`, 'm').test(estadoText)) {
    fail(1, `${NAME}: ${milestone} has no row in the milestones table of ${ESTADO}; nothing is written\nnext: add the row of ${milestone} to the milestones table of estado.md marked **${m.done}**, commit, and rerun`)
  }
  const rowFindings = closedRowFindings(estadoText, [milestone], m, config.areas).filter(f => f.milestone === milestone)
  if (rowFindings.length > 0) {
    const lines = rowFindings.map(f => `  ${ESTADO}:${f.line}: ${f.kind === 'row' ? `the row does not start with **${m.done}**` : `says "**${milestone} ${m.closing}**"`}: ${f.text.slice(0, 100)}`)
    fail(1, `${NAME}: the status of ${milestone} is not ready to close; nothing is written:\n${lines.join('\n')}\nnext: mark its row in ${ESTADO} as **${m.done}** and remove "**${milestone} ${m.closing}**" from the text, commit, and rerun`)
  }

  // Every task merge of the milestone has its DONE line, or a decision that accepts it with its exact subject.
  const opening = openingEntry(entries, milestone)
  const openingCommit = opening === null ? null : lineCommit(opening.line)
  const merges = openingCommit === null ? [] : git('log', '--first-parent', '--merges', '--format=%s', `${openingCommit}..HEAD`).split('\n').filter(subject => subject.startsWith(`merge: ${milestone.toLowerCase()} `))
  const decisions = fs.existsSync(path.join(top, '.coordinacion/decisiones.md')) ? fs.readFileSync(path.join(top, '.coordinacion/decisiones.md'), 'utf8').split('\n') : []
  const unaccepted = []
  const subjectOf = e => spawnSync('git', ['log', '-1', '--format=%s', e.sha], { cwd: top, encoding: 'utf8' }).stdout.trim() || null
  for (const prefix of tasksWithoutDone(estadoText, merges, config.areas, config.language, subjectOf)) {
    const subject = merges.find(s => s === prefix || s.startsWith(`${prefix} `)) ?? prefix
    if (!decisions.some(line => line.includes(subject))) unaccepted.push(subject)
  }
  if (unaccepted.length > 0) {
    fail(1, `${NAME}: merges of ${milestone} without a DONE line and without a decision; nothing is written:\n  ${unaccepted.join('\n  ')}\nnext: register each one with task-done.mjs --sha <merge>, or add a line to .coordinacion/decisiones.md that contains its exact merge subject and says why it has no DONE`)
  }

  const plans = plansOfMilestone(top, milestone)
  if (plans.length > 0) {
    fail(1, `${NAME}: plans of ${milestone} are still under docs/; nothing is written:\n  ${plans.join('\n  ')}\nnext: delete them (a plan is working material and its content lives in the code and in decisiones.md), commit, and rerun`)
  }

  const env = cleanEnv()
  gate(`pendientes-check --closing ${milestone}`, process.execPath, [PENDIENTES_CHECK, '--closing', milestone], top, env, 'fix the entries above, commit, and rerun', 'create .coordinacion/pendientes.md (and check .coordinacion/cuadrilla.json), then rerun')
  const quiet = label => {
    if (commands.quietCheck === null) gate('quiet-check', process.execPath, [QUIET_CHECK], top, env, 'wait for the other work to finish, then rerun the close')
    else gate(`commands.quietCheck (${label}): ${commands.quietCheck}`, 'sh', ['-c', commands.quietCheck], top, env, 'wait for the other work to finish, then rerun the close')
  }

  const start = workingState(top)
  const { sha, code } = start
  const readEvidence = entry => readEvidenceOf(top, entry)
  // A red e2e of a task registered covered-by another one is explained once the covering DONE follows it.
  const readMemory = () => withCoveredNotes({ entries, readEvidence, records: readRuns(runsFile(top)).records, commitTime: lineCommitTime })
  const owedRed = unexplainedReds(readMemory(), code)
  if (owedRed.length > 0) {
    const lines = owedRed.map(r => `  ${r.id} (${r.kind}, ${r.at}): ${r.failures.length > 0 ? r.failures.join(', ') : 'sin pruebas identificadas'}\n    log: ${path.join(runsDir(top), 'logs', `${r.id}.log`)}`)
    fail(
      1,
      `${NAME}: hay ejecuciones en rojo sin explicar sobre el código de este cierre; no se ejecuta nada:\n${lines.join('\n')}\n  si fue del entorno: ${explainHint('<id>')}\n  si es una prueba, es un intermitente (gravedad media como mínimo): corrígelo con código nuevo`,
    )
  }

  // Lo que se sabe antes de ejecutar nada: los rojos de código anterior desde la apertura del hito. Los intermitentes
  // sin pruebas identificadas y las pruebas sin orden de repetición posible no dependen de lo que ejecute el cierre.
  let since
  try {
    since = openingInstant(top, config, milestone)
  } catch (error) {
    fail(2, `${NAME}: ${error.message}`)
  }
  const reusable = reuseAt(top, config, sha)
  const opts = () => ({ code, since, repeatTimes: closing.repeatTimes, maxRepeatIds: closing.maxRepeatIds, commands, isAncestor: (a, b) => isAncestor(a, b, top), rules: 4, repeatLoad: closing.repeatLoad, reusable })
  const owed = unresolvedReds(readMemory(), opts())
  const unfit = pendingEntries(readMemory(), opts()).flatMap(({ id, seed }) => {
    const plan = fromTemplate(id, config, top, closing.repeatTimes, seed)
    return plan.error ? [`  ${id}: ${plan.error}\n    ${manualRepeatHint(id)}${seed === null ? '' : ` --seed ${seed}`}`] : []
  })
  const flaky = owed.filter(r => r.flaky).map(({ run }) => `  ${run.id} (${run.kind}, ${run.at}): intermitente sin pruebas identificadas; solo se salda explicándolo: ${explainHint(run.id)}`)
  if (unfit.length > 0 || flaky.length > 0) {
    fail(1, `${NAME}: hay rojos de código anterior que no se pueden saldar solos; no se ejecuta nada:\n${[...flaky, ...unfit].join('\n')}\n  (las pruebas de arriba se repiten a mano con repeat.mjs y se vuelve a cerrar)`)
  }

  quiet('before the executions')
  step('clean-check', process.execPath, [CLEAN_CHECK], top, env)
  if (commands.cleanCheck !== null) gate(`commands.cleanCheck: ${commands.cleanCheck}`, 'sh', ['-c', commands.cleanCheck], top, env, 'clean what it reports (branches, worktrees, files), then rerun')
  step('skip-check', process.execPath, [SKIP_CHECK], top, env)
  const check = await runCommand('check', { top, config, env })

  // The adverse clocks go right after the check: they take minutes, and a red one must not cost a stress and its repeats.
  // The same command, once per clock, with CUADRILLA_CLOCK and TZ set. The project reads them in its test setup. They are
  // recorded as `clock`, which is not a result kind: no greens and no debts.
  const clockRuns = []
  for (const clock of closing.adverseClock?.clocks ?? []) {
    const label = `${clock.at} ${clock.tz}`
    console.log(`\n== ${NAME}: adverse clock ${label}: ${closing.adverseClock.command}`)
    const result = await runAndRecord({ kind: 'clock', command: closing.adverseClock.command, cwd: top, env: { ...env, CUADRILLA_CLOCK: clock.at, TZ: clock.tz }, root: top, closing, extra: { clock: { at: clock.at, tz: clock.tz } } })
    stopIfNotRun(`adverse clock ${label}`, result)
    if (!result.record.ok) fail(1, `${NAME}: the tests failed under the clock ${label} (id ${result.record.id}, log ${path.join(runsDir(top), 'logs', `${result.record.id}.log`)}); nothing is written\nnext: a test depends on the clock (${label}): make each test set its own clock, then close again`)
    clockRuns.push({ at: clock.at, tz: clock.tz, runId: result.record.id })
  }

  // D14: the full e2e runs once per milestone, on the code of the close. A green clean run of `commands.e2e` on exactly
  // that code, recorded since the milestone was opened or reopened (say, on an integration branch of the milestone), is
  // the run of the close; one from before (a previous close of a reopened milestone) is not; a run of
  // `commands.e2eTask` never is, since it is another kind. Otherwise it runs here.
  // The stress follows the same rule (`reusableRuns`).
  const earlierCloses = entries.filter(e => e.kind === 'CERRADO' && e.label === milestone).map(readEvidence)
  const reusableOf = (kind, citedBefore) => (commands[kind] === null ? [] : reusableRuns(readMemory(), { kind, command: commands[kind], code, since, citedBefore }))
  const earlier = reusableOf('e2e', new Set(earlierCloses.map(evidence => evidence?.e2e?.runId))).at(-1)
  let e2e
  if (earlier) {
    console.log(`\n== ${NAME}: reusing the green e2e ${earlier.id} recorded on the exact code of this close`)
    // Only a red run leaves a log, so a reused green one usually has no counts; when its log is there, they are read from it.
    const log = path.join(runsDir(top), 'logs', `${earlier.id}.log`)
    e2e = { exitCode: 0, seconds: earlier.seconds, output: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', record: earlier }
  } else {
    e2e = await runCommand('e2e', { top, config, env })
  }
  const firstOpen = entries.find(e => e.kind === 'ABIERTO' && e.label === milestone)
  const minGreen = requiredGreens(closing, { withStress: commands.stress !== null, openMinGreen: firstOpen ? readEvidence(firstOpen)?.minGreen : undefined })
  let stress = null
  if (commands.stress !== null) {
    const greens = greenCount(readMemory(), { code, stressSuites: closing.stressSuites, commands })
    const reused = reusableOf('stress', new Set(earlierCloses.flatMap(evidence => evidence?.stress?.runIds ?? []))).map(r => r.id)
    const needed = stressRunsNeeded({ greens, minGreenRuns: minGreen, stressSuites: closing.stressSuites, reusable: reused.length })
    if (reused.length > 0) console.log(`\n== ${NAME}: reusing the green stress ${reused.join(', ')} recorded on the exact code of this close`)
    stress = { runs: [], reused, seconds: 0 }
    let substitute = null
    if (needed > 0) {
      const load = await waitForLoad(closing.maxLoad)
      if (load !== null) fail(1, `${NAME}: the machine is still busy (load ${load} per core, closing.maxLoad ${closing.maxLoad}); the stress does not run and nothing is written\nnext: find what is using the machine, then rerun the close (its green e2e is reused)`)
      // A stress of this very code comes first; the test-only run stands for one stress, so the minimum must fit it.
      if (closing.testOnly !== null && reused.length === 0) {
        if (earlierCloses.some(evidence => evidence?.code === code)) console.log(`\n== ${NAME}: the stress runs: an earlier close of ${milestone} was on this same code`)
        else if (greens + closing.stressSuites >= minGreen) substitute = await runTestOnly({ top, config, env, sha, records: readMemory() })
        else console.log(`\n== ${NAME}: the stress runs: one test-only run does not reach the minimum of ${minGreen} greens (${greens} recorded, closing.stressSuites ${closing.stressSuites})`)
      }
    }
    Object.assign(stress, substitute)
    for (let i = 0; i < (substitute ? 0 : needed); i++) {
      const result = await runCommand('stress', { top, config, env })
      stress.runs.push(result.record.id)
      stress.seconds += result.seconds
    }
  } else {
    await runCommand('stress', { top, config, env })
  }
  // Without stress the greens come from the check: it runs again until the minimum, counting the greens already there.
  const checkRuns = []
  if (commands.stress === null) {
    const missingGreens = minGreen - greenCount(readMemory(), { code, stressSuites: closing.stressSuites, commands })
    for (let i = 0; i < missingGreens; i++) {
      console.log(`\n== ${NAME}: check ${i + 1} of ${missingGreens} more, for a minimum of ${minGreen} greens`)
      checkRuns.push((await runCommand('check', { top, config, env })).record.id)
    }
  }

  // Las roturas en bloque se saldan con el `check` de este cierre, así que solo se miran ahora.
  const stuck = unresolvedReds(readMemory(), opts()).filter(r => r.block || r.flaky)
  if (stuck.length > 0) {
    const lines = stuck.map(({ run, block }) =>
      block
        ? `  ${run.id} (${run.kind}, ${run.at}, ${run.failures.length} pruebas): rotura en bloque de un código anterior sin saldar con un check en verde de un commit descendiente; si es de una rama abandonada que no entra en la rama base, explícala: ${explainHint(run.id)}`
        : `  ${run.id} (${run.kind}, ${run.at}): intermitente sin pruebas identificadas; solo se salda explicándolo: ${explainHint(run.id)}`,
    )
    fail(1, `${NAME}: hay rojos de código anterior sin saldar; no se escribe nada:\n${lines.join('\n')}`)
  }
  for (const { id, runId, sha: from } of reusedRepeats(readMemory(), opts())) console.log(`\n== ${NAME}: ${reusedLine(id, runId, from)}`)
  for (const { id, seed } of pendingEntries(readMemory(), opts())) {
    const plan = fromTemplate(id, config, top, closing.repeatTimes, seed)
    if (plan.error) {
      fail(1, `${NAME}: ${id}: ${plan.error}\n  ${manualRepeatHint(id)}${seed === null ? '' : ` --seed ${seed}`}\n  y vuelve a cerrar; no se escribe nada`)
    }
    const { command, loops } = plan.built
    console.log(`\n== ${NAME}: repeat ${id}${seed === null ? '' : ` (seed ${seed})`}: ${command}${loops > 1 ? ` (${loops} veces)` : ''}`)
    const result = await repeatOnce({ id, command, loops, times: closing.repeatTimes, cwd: top, closing, seed, load: closing.repeatLoad })
    stopIfNotRun(`repeat ${id}`, result)
    if (result.record.loadEnded) fail(1, `${NAME}: the load ended before the repetitions of ${id}; no se escribe nada\nnext: the load ended before the repetitions; rerun with a load that lasts`)
    if (!result.record.ok) fail(1, `${NAME}: la repetición de ${id} falló (id ${result.record.id}); no se escribe nada`)
  }

  quiet('after the executions')

  // Releer la memoria: lo que el cierre va a afirmar tiene que cumplirse con lo que hay ahora. `closedAt` es hasta dónde
  // la lee (`appendRun` pone `at` al escribir: lo que tenga `at` menor ya estaba en el fichero); `evidence-check` lo usa de corte.
  // Nada de lo ejecutado debe haber movido HEAD ni ensuciado el árbol: la evidencia es de `sha` y el commit lleva solo
  // dos ficheros. Before counting greens: runs on a dirty tree are not greens, and the dirty tree is the cause.
  if (git('rev-parse', 'HEAD') !== sha) fail(1, `${NAME}: HEAD cambió durante el cierre; no se escribe nada`)
  if (git('status', '--porcelain') !== '') fail(1, `${NAME}: el árbol quedó sucio tras las comprobaciones; no se escribe nada`)

  const closedAt = new Date().toISOString()
  const memory = readMemory()
  const missing = []
  // A reused stress of other code is not counted by `greenCount`: it stands for `stressSuites` greens.
  const greens = greenCount(memory, { code, stressSuites: closing.stressSuites, commands }) + (stress?.reusedFrom ? closing.stressSuites : 0)
  if (greens < minGreen) missing.push(`verdes sobre el código del cierre: ${greens} de ${minGreen}`)
  for (const r of unexplainedReds(memory, code)) missing.push(`rojo sin explicar sobre el código del cierre: ${r.id} (${r.kind})`)
  for (const { run, missing: ids, block, flaky } of unresolvedReds(memory, opts())) {
    missing.push(block ? `rotura en bloque sin saldar: ${run.id}` : flaky ? `intermitente sin explicar: ${run.id}` : `pruebas sin repetir (${run.id}): ${ids.join(', ')}`)
  }
  if (missing.length > 0) fail(1, `${NAME}: no se puede cerrar; no se escribe nada:\n  ${missing.join('\n  ')}`)


  const explained = memory.flatMap(r => {
    if (!RESULT_KINDS.includes(r.kind) || r.ok !== false || r.dirty || r.code !== code) return []
    const reason = explanationOf(memory, r.id)
    return reason === null ? [] : [{ id: r.id, kind: r.kind, at: r.at, reason }]
  })
  const repeats = memory
    .filter(r => r.kind === 'repeat' && r.ok && !r.dirty && r.code === code && new Date(r.at) >= since)
    .map(r => ({ id: r.target, runId: r.id, command: r.command, times: r.times, passes: r.passes }))
  const recorded = Object.fromEntries(closing.recordEnv.map(name => [name, process.env[name] ?? null]))
  const files = Object.fromEntries(readEnvFiles(top, config).map(({ file, text }) => [file, envFileKeys(text).map(key => key.name)]))
  const versions = versionsOf(top, config, env)
  // Solo Playwright da recuentos; otros runners guardan únicamente exitCode y seconds.
  const e2eSummary = e2e ? parseE2E(e2e.output) : {}
  const pending = ['e2e', 'stress'].filter(key => commands[key] === null && !commands.notApplicable.includes(key))
  const skipped = key => (commands.notApplicable.includes(key) ? { notApplicable: true } : { pending: 'H0' })
  writeMilestoneLine({
    name: NAME,
    top,
    config,
    milestone,
    kind: 'CERRADO',
    sha,
    note: pending.length > 0 ? ` (pendiente de H0: ${pending.join(', ')})` : '',
    subject: COMMIT_SUBJECT.milestone(milestone),
    evidenceOf: ({ recordedAt, offset }) => ({
      v: 2,
      redRules: 4,
      greenRules: 3,
      repeatLoad: closing.repeatLoad,
      kind: 'milestone',
      milestone,
      sha,
      code,
      branch: start.branch,
      recordedAt,
      offset,
      closedAt,
      check: { exitCode: check.exitCode, seconds: check.seconds, runId: check.record.id },
      ...(checkRuns.length > 0 ? { checkRuns } : {}),
      e2e: e2e ? { exitCode: e2e.exitCode, seconds: e2e.seconds, runId: e2e.record.id, ...(Object.values(e2eSummary).some(n => n > 0) ? e2eSummary : {}) } : skipped('e2e'),
      stress: stress ? { exitCode: 0, seconds: stress.seconds, runs: stress.runs.length, runIds: [...(stress.reusedFrom ? [stress.reusedFrom] : []), ...stress.reused, ...stress.runs], ...(stress.reused.length > 0 ? { reused: stress.reused } : {}), ...(stress.reusedFrom ? { reusedFrom: stress.reusedFrom, testOnly: stress.testOnly } : {}) } : skipped('stress'),
      ...(closing.adverseClock === null ? {} : { clocks: clockRuns }),
      runs: { green: greens, minGreen, explained, repeats, reusedRepeats: reusedRepeats(memory, opts()) },
      env: recorded,
      envFileKeys: files,
      versions,
    }),
  })
  printOtherOpenMilestones(NAME, entries, milestone)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
