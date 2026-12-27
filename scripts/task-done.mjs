// Registro de una tarea ya mergeada: escribe la evidencia versionada y la línea `<tarea> DONE …` de estado.md
// con el hash y la hora reales, en un commit propio. Si la tarea toca rutas de `e2eTriggers`, antes pasa el comando
// `commands.e2eTask` de `.coordinacion/cuadrilla.json` (D14: `{base}` y `{files}` expandidos; el e2e completo se pasa una
// vez por hito, en close-milestone). Con `e2eTask` a null no corre nada y la evidencia dice `e2e: { scope: 'milestone' }`;
// con `e2e` y `e2eTask` a null queda con e2e pendiente en H0. La evidencia lleva `e2eRules: 2`.
//
// Uso: node .coordinacion/scripts/task-done.mjs --task "BACKEND TASK B9" [--sha <merge>] [--covered-by "<otra tarea>"]
//   (justo después del merge --no-ff, en el árbol principal y en la rama base; en otra rama sale con 2)
//   --sha <merge>: registra un merge anterior a HEAD que se quedó sin DONE (ancestro de HEAD, con el asunto de la
//     tarea). Si hace falta e2e, reutiliza un e2e-task verde y limpio de la memoria sobre el código exacto de ese merge
//     (con el mismo comando); si no lo hay, sale con 1 y dice cómo obtenerlo. La línea lleva el sha de ese merge y su
//     commit cuelga de HEAD.
//   --batch <base>..<tip> (with --sha; `task-batch.mjs` passes it): the merge entered with others of the same batch and
//     its e2e is the one green run of the per-task command, expanded for `base`..`tip`, on the code of `tip`. It never
//     runs anything. The evidence stores `e2e: { scope: 'batch', base, tip, … }`.
//   --covered-by "<otra tarea>": la tarea tuvo un e2e rojo que arregla otra tarea que ya tiene DONE, posterior al
//     merge de esta, y que tiene un e2e verde propio (ni pendiente ni cubierto). Exige en la memoria un e2e rojo, limpio,
//     del mismo comando y sobre el código exacto del merge, anterior a ese DONE. Escribe `<tarea> DONE <hora> <sha>
//     covered-by <otra tarea>` y la evidencia con `e2e: { coveredBy, redRun }` en lugar de lanzar el e2e.
//
// Pasos (se para en el primero que falla y no escribe nada):
//   1. --task cumple /^(<ÁREA>) (TASK|HOTFIX) [A-Za-z0-9-]+$/ con el área en config.areas; la rama actual es
//      `baseBranch` (no vale un HEAD desacoplado).   2. Árbol principal y limpio.
//   3. HEAD (o el merge de --sha) es un merge (tiene HEAD^2) cuyo asunto empieza por `merge:` y contiene la tarea en minúsculas como
//      palabras completas (`merge: <hito> <área> task <id> <título>`), para no registrar el merge de otra tarea.
//   4. Rutas de HEAD^1..HEAD.
//   5. Si tocan e2eTriggers: commands.e2eTask (con `sh -c`; kind `e2e-task`), que queda en la memoria de ejecuciones (un e2e interrumpido
//      o con un código de `closing.notRunExitCodes` para aquí con su código, sin escribir nada; uno intermitente
//      cuenta como rojo).
//   6. Evidencia.   7. Línea de estado.md y commit.
// Nada más cargar la configuración exige la rama base y rechaza las variables de `closing.forbiddenEnv` (en el entorno
// o en `closing.envFiles`).
// Códigos de salida: 0 bien, 1 falló una comprobación, 2 uso, configuración, rama que no es la base, variables
// prohibidas, árbol equivocado o sucio, o HEAD (o --sha) no es el merge; 1 también si falta el e2e que reutilizar o la otra
// tarea de --covered-by no tiene DONE posterior; 3 si el e2e sale con 126 o 127 (fallo de entorno: no se
// registra ni se escribe nada); el código del e2e si se interrumpió.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { expandE2ETask } from './lib/e2e-task.mjs'
import { COMMIT_SUBJECT, batchProblems, checkEvidence, citedCheck, doneOfMilestone, insertStatusLine, mergeNamesTask, parseE2E, stamp, statusEntries, touchesE2E } from './lib/evidence.mjs'
import { changedPaths, existingChangedPaths, lineCommit, readEvidenceOf, requireBaseBranch } from './lib/status-commit.mjs'
import { cleanEnv, codeHash, exitOnEnvFault, forbiddenEnvProblems, isAncestor, readEnvFiles, readRuns, runAndRecord, runsFile } from './lib/runs.mjs'

const USAGE = 'usage: task-done.mjs --task "BACKEND TASK B9" [--sha <merge> [--batch <base>..<tip>]] [--covered-by "<other task>"]\nnext: pass --task and, if needed, --sha, --batch and --covered-by once each with their value'
const TASK_RE = /^([A-Z0-9-]+) (TASK|HOTFIX) [A-Za-z0-9-]+$/

export { mergeNamesTask, touchesE2E } from './lib/evidence.mjs'

// `--task <t>` once, plus optional `--sha <v>`, `--batch <a>..<b>` and `--covered-by <t>` once each, in any order; null
// if anything else. A batch needs its merge and cannot be covered.
export function parseArgs(argv) {
  const keys = ['--task', '--sha', '--batch', '--covered-by']
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!keys.includes(argv[i]) || argv[i + 1] === undefined || argv[i] in args || argv[i + 1].startsWith('-')) return null
    args[argv[i]] = argv[i + 1]
  }
  if (!('--task' in args)) return null
  const parsed = { task: args['--task'], sha: args['--sha'], coveredBy: args['--covered-by'] }
  if (!('--batch' in args)) return parsed
  const m = /^([0-9a-f]{40})\.\.([0-9a-f]{40})$/.exec(args['--batch'])
  return m && parsed.sha !== undefined && parsed.coveredBy === undefined ? { ...parsed, batch: { base: m[1], tip: m[2] } } : null
}

// Refusal with the exit code and the action to take.
const refuse = (code, message, next) => fail(code, `task-done: ${message}\nnext: ${next}`)

function fail(code, message) {
  console.error(message)
  process.exit(code)
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

// The e2e a task of this merge runs (D14): the per-task command `commands.e2eTask`, expanded for the merge, as kind
// `e2e-task`; with none configured, the full `commands.e2e` as kind `e2e` (what only a `--covered-by` can still need).
function taskE2E(config, sha, base = `${sha}^1`) {
  if (config.commands.e2eTask === null) return { kind: 'e2e', command: config.commands.e2e }
  return { kind: 'e2e-task', command: expandE2ETask(config.commands.e2eTask, { base: git('rev-parse', base), paths: existingChangedPaths(base, sha) }) }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args === null) fail(2, USAGE)
  const { task } = args
  const m = TASK_RE.exec(task)
  if (!m) fail(2, `task-done: «${task}» no es una tarea válida (BACKEND TASK B9, FRONTEND HOTFIX F2…)`)

  const top = git('rev-parse', '--show-toplevel')
  process.chdir(top)
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `task-done: ${error.message}`)
  }
  // Solo en la rama base: así la configuración del commit de un DONE (con la que evidence-check juzga un pendiente
  // de H0) es la que tenía la base al registrarlo.
  requireBaseBranch(config, 'task-done')
  const forbidden = forbiddenEnvProblems({ forbidden: config.closing.forbiddenEnv, env: process.env, envFiles: readEnvFiles(top, config) })
  if (forbidden.length > 0) fail(2, `task-done: no se hace nada:\n  ${forbidden.join('\n  ')}`)
  if (!config.areas.includes(m[1])) fail(2, `task-done: el área «${m[1]}» no está en config.areas (${config.areas.join(', ')})`)
  const mainTree = git('worktree', 'list', '--porcelain').split('\n')[0].replace(/^worktree /, '')
  if (fs.realpathSync(top) !== fs.realpathSync(mainTree)) fail(2, `task-done: se ejecuta en el árbol principal (${mainTree}), no en ${top}`)
  if (git('status', '--porcelain') !== '') fail(2, 'task-done: el árbol no está limpio')

  const head = git('rev-parse', 'HEAD')
  let sha = head
  if (args.sha !== undefined) {
    // A hex string only: an option or a revision expression never reaches git.
    const resolved = /^[0-9a-f]{4,40}$/i.test(args.sha) ? spawnSync('git', ['rev-parse', '--verify', '--quiet', `${args.sha}^{commit}`], { encoding: 'utf8' }) : { status: 1 }
    if (resolved.status !== 0) refuse(2, `--sha ${args.sha} is not a commit`, 'pass the full or abbreviated sha of the merge to register')
    sha = resolved.stdout.trim()
    if (!isAncestor(sha, head, top)) refuse(2, `${sha.slice(0, 7)} is not an ancestor of HEAD`, 'pass a merge that is already on the base branch')
  }
  const isMerge = git('rev-list', '--parents', '-n', '1', sha).split(' ').length === 3
  const subject = git('log', '-1', '--format=%s', sha)
  if (args.sha === undefined) {
    if (!isMerge || !subject.startsWith('merge:')) fail(2, 'task-done: HEAD no es el merge de la tarea')
    if (!mergeNamesTask(subject, task)) {
      fail(2, `task-done: HEAD («${subject}») no es el merge de «${task}»: el asunto debe ser «merge: <hito> ${task.toLowerCase()} <título>»\nnext: merge the task with task-close.mjs, which writes that subject, or register the right merge with --sha`)
    }
  } else {
    if (!isMerge) refuse(2, `${sha.slice(0, 7)} is not a merge`, 'pass the merge commit of the task, not one of its commits')
    if (!subject.startsWith('merge:') || !mergeNamesTask(subject, task)) {
      refuse(2, `the subject of ${sha.slice(0, 7)} («${subject}») does not name «${task}» right after «merge: <milestone> »`, `pass the merge whose subject is «merge: <milestone> ${task.toLowerCase()} <title>»`)
    }
  }

  if (args.batch) {
    const { base, tip } = args.batch
    const commitInfo = c => {
      const [title, parents] = git('show', '-s', '--format=%s%n%P', c).split('\n')
      return { subject: title, parents: (parents ?? '').split(' ').filter(Boolean) }
    }
    const wrong = isAncestor(tip, head, top) ? batchProblems({ base, tip, sha, commitInfo }) : [`the batch tip ${tip.slice(0, 7)} is not an ancestor of HEAD`]
    if (wrong.length > 0) refuse(2, wrong[0], 'pass the --batch that task-batch.mjs printed')
  }

  const estado = '.coordinacion/estado.md'
  const entries = statusEntries(fs.readFileSync(estado, 'utf8').split('\n'), config.areas)
  const subjectOf = e => spawnSync('git', ['log', '-1', '--format=%s', e.sha], { encoding: 'utf8' }).stdout.trim() || null
  const milestone = subject.split(' ').slice(0, 2).join(' ')
  if (args.sha !== undefined && doneOfMilestone(entries.filter(e => e.label === task), { task, milestone, subjectOf })) {
    refuse(2, `${task} already has a DONE line in ${milestone.slice('merge: '.length).toUpperCase()}`, 'nothing to register; check estado.md')
  }
  const evidenceFile = `.coordinacion/evidencias/tareas/${sha.slice(0, 7)}.json`
  if (fs.existsSync(evidenceFile) || entries.some(e => e.kind === 'DONE' && sha.startsWith(e.sha))) {
    refuse(1, `the merge ${sha.slice(0, 7)} is already registered (evidence file or a DONE line with its sha)`, 'nothing to register; check estado.md and .coordinacion/evidencias/tareas/')
  }
  let redRun = null
  if (args.coveredBy !== undefined) {
    const other = args.coveredBy
    if (!TASK_RE.test(other) || !config.areas.includes(other.split(' ')[0])) refuse(2, `--covered-by «${other}» is not a task of a configured area`, 'pass a task like "BACKEND TASK B10"')
    if (other === task) refuse(2, 'a task cannot be covered-by itself', 'pass the task whose merge fixed the red e2e')
    const covering = entries.findLast(e => e.kind === 'DONE' && e.label === other)
    if (!covering) refuse(1, `${other} has no DONE line, so it cannot cover ${task}`, `register ${other} first with task-done.mjs, then rerun`)
    const coveringCommit = lineCommit(covering.line)
    if (coveringCommit === null || coveringCommit === sha || !isAncestor(sha, coveringCommit, top)) {
      refuse(1, `the DONE of ${other} is not after the merge of ${task} (${sha.slice(0, 7)})`, 'a task is covered only by a task whose DONE came after its merge; register this one normally')
    }
    // The covering task must have its own real green e2e (no pending, no chain), and this one a clean red on its merge.
    const coveringE2E = readEvidenceOf(top, covering)?.e2e
    if (!(coveringE2E && coveringE2E.exitCode === 0 && coveringE2E.pending === undefined && coveringE2E.coveredBy === undefined)) {
      refuse(1, `${other} has no real green e2e in its evidence, so it cannot cover ${task}`, `cover a task only with one that ran its e2e green; run the e2e for ${task} instead`)
    }
    const coveringTime = Date.parse(git('log', '-1', '--format=%cI', coveringCommit))
    const code = codeHash(sha, top)
    // The red run is of the command the task ran: commands.e2eTask (as expanded for this merge) when one is configured,
    // else the full commands.e2e. A run of one kind never stands for the other.
    const { kind: redKind, command: redCommand } = taskE2E(config, sha)
    redRun = readRuns(runsFile(top)).records.findLast(r => r.kind === redKind && r.ok === false && r.dirty === false && r.flaky !== true && r.command === redCommand && r.code === code && Date.parse(r.at) < coveringTime)
    if (!redRun) {
      refuse(1, `no clean red e2e of «${redCommand}» on the exact code of ${sha.slice(0, 7)}, before the DONE of ${other}, is in the run memory`, `a task is covered only if its e2e was red; ${redKind === 'e2e-task' ? 'run that command' : 'run node .coordinacion/scripts/run.mjs e2e'} on that merge, or register ${task} with its own green e2e`)
    }
  }

  // Las mismas rutas que recalcula evidence-check (`-z --no-renames`): un movimiento cuenta las dos rutas y las tildes no se entrecomillan.
  const paths = changedPaths(`${sha}^1`, sha)
  const screens = touchesE2E(paths, config.e2eTriggers)
  let e2e = null
  if (args.coveredBy !== undefined) {
    e2e = { coveredBy: args.coveredBy, redRun: redRun.id }
  } else if (screens && config.commands.e2eTask === null && config.commands.e2e === null) {
    // Sin comando de e2e configurado la tarea no falla: queda pendiente hasta que H0 lo defina, o no aplica (false).
    e2e = config.commands.notApplicable.includes('e2e') ? { notApplicable: true } : { pending: 'H0' }
  } else if (screens && config.commands.e2eTask === null) {
    // D14: the full e2e runs once per milestone, at the close; with no per-task command nothing runs here.
    e2e = { scope: 'milestone' }
  } else if (screens && args.batch) {
    const { base, tip } = args.batch
    const { kind, command } = taskE2E(config, tip, base)
    const code = codeHash(tip, top)
    const green = readRuns(runsFile(top)).records.findLast(r => r.kind === kind && r.ok === true && r.dirty === false && r.flaky !== true && r.suspect !== true && r.command === command && r.code === code)
    if (!green) refuse(1, `no green clean run of «${command}» on the exact code of the batch tip ${tip.slice(0, 7)} is in the run memory; nothing is written`, `git worktree add --detach <dir> ${sha}, run node .coordinacion/scripts/run.mjs e2e-task there, remove that worktree and rerun with --sha and without --batch`)
    console.log(`\n== task-done: the green ${kind} ${green.id} of the batch covers ${sha.slice(0, 7)}`)
    e2e = { scope: 'batch', base, tip, exitCode: 0, seconds: green.seconds, runId: green.id }
  } else if (screens) {
    const { kind, command } = taskE2E(config, sha)
    // With --sha, a green clean run of the same command on the exact code of that merge is reused.
    const code = args.sha === undefined ? null : codeHash(sha, top)
    const green = args.sha === undefined ? undefined : readRuns(runsFile(top)).records.findLast(r => r.kind === kind && r.ok === true && r.dirty === false && r.flaky !== true && r.suspect !== true && r.command === command && r.code === code)
    if (green) {
      console.log(`\n== task-done: reusing the green ${kind} ${green.id} on the code of ${sha.slice(0, 7)}`)
      e2e = { scope: 'task', exitCode: 0, seconds: green.seconds, runId: green.id }
    } else if (sha !== head) {
      refuse(1, `no green clean run of «${command}» on the exact code of ${sha.slice(0, 7)} is in the run memory, and it cannot run on an older merge from here; nothing is written`, `git worktree add <dir> ${sha}, run that command there with node .coordinacion/scripts/run.mjs e2e-task, remove that worktree and rerun with --sha`)
    } else {
      console.log(`\n== task-done: la tarea toca rutas de e2eTriggers: ${command}`)
      const result = await runAndRecord({ kind, command, cwd: top, env: cleanEnv(), root: top, closing: config.closing })
      exitOnEnvFault(result)
      if (result.record === null) fail(result.exitCode, `task-done: «${command}» interrumpido o con un código de closing.notRunExitCodes (${result.exitCode}); no se escribe nada`)
      if (result.record.flaky) fail(1, `«${command}» pasó solo al reintentar (intermitente, id ${result.record.id}); no se escribe nada`)
      if (result.exitCode !== 0) fail(1, `«${command}» falló; no se escribe nada`)
      const summary = parseE2E(result.output)
      // Solo Playwright da recuentos; otros runners guardan únicamente exitCode y seconds.
      const isPlaywright = Object.values(summary).some(n => n > 0)
      e2e = { scope: 'task', exitCode: result.exitCode, seconds: result.seconds, runId: result.record.id, ...(isPlaywright ? summary : {}) }
    }
  }

  const { recordedAt, offset } = stamp()
  const check = config.commands.checkTask === null ? null : citedCheck(readRuns(runsFile(top)).records, { code: codeHash(args.batch?.tip ?? sha, top), commands: config.commands })
  const evidence = { kind: 'task', task, sha, recordedAt, offset, screens, e2eRules: 2, e2e, ...(check ? { check } : {}) }
  // El e2e no debe haber movido HEAD ni ensuciado el árbol: la evidencia es de `sha` y el commit lleva solo dos ficheros.
  if (git('rev-parse', 'HEAD') !== head) fail(1, 'task-done: HEAD cambió durante el e2e; no se escribe nada')
  if (git('status', '--porcelain') !== '') fail(1, 'task-done: el árbol quedó sucio tras el e2e; no se escribe nada')

  const line = `${task} DONE ${recordedAt} ${sha.slice(0, 7)}${args.coveredBy === undefined ? '' : ` covered-by ${args.coveredBy}`}`
  // Las mismas reglas que aplicará `evidence-check` (checkEvidence); si fallan, no se escribe nada.
  const problems = checkEvidence(line, evidence, config)
  if (problems.length > 0) fail(1, `task-done: la evidencia no cumple las reglas; no se escribe nada:\n  ${problems.join('\n  ')}`)
  const updated = insertStatusLine(fs.readFileSync(estado, 'utf8'), line, config.language)
  fs.mkdirSync('.coordinacion/evidencias/tareas', { recursive: true })
  fs.writeFileSync(evidenceFile, JSON.stringify(evidence) + '\n')
  fs.writeFileSync(estado, updated)
  try {
    git('add', evidenceFile, estado)
    git('commit', '-m', COMMIT_SUBJECT.task(task), '--', estado, evidenceFile)
  } catch (error) {
    // A refused commit (a hook) leaves the tree as it was, so that the same command can run again.
    spawnSync('git', ['restore', '--staged', '--worktree', '--', estado])
    spawnSync('git', ['rm', '-q', '--cached', '--ignore-unmatch', '--', evidenceFile])
    fs.rmSync(evidenceFile, { force: true })
    refuse(1, `the commit of the DONE line failed and is undone: ${String(error.message).split('\n')[0]}`, 'fix what the message above says and rerun the same command')
  }
  console.log(`\ntask-done: ${line} (${evidenceFile})`)
}

// Importado por las pruebas solo expone touchesE2E y mergeNamesTask; ejecutado como script, corre.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
