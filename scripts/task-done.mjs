// Registro de una tarea ya mergeada: escribe la evidencia versionada y la línea `<tarea> DONE …` de estado.md
// con el hash y la hora reales, en un commit propio. Si la tarea toca rutas de `e2eTriggers`, antes pasa el
// comando `commands.e2e` de `.coordinacion/cuadrilla.json` (si es null, la evidencia queda con e2e pendiente en H0).
//
// Uso: node .coordinacion/scripts/task-done.mjs --task "BACKEND TASK B9"
//   (justo después del merge --no-ff, en el árbol principal y en la rama base; en otra rama sale con 2)
//
// Pasos (se para en el primero que falla y no escribe nada):
//   1. --task cumple /^(<ÁREA>) (TASK|HOTFIX) [A-Za-z0-9-]+$/ con el área en config.areas; la rama actual es
//      `baseBranch` (no vale un HEAD desacoplado).   2. Árbol principal y limpio.
//   3. HEAD es un merge (tiene HEAD^2) cuyo asunto empieza por `merge:` y contiene la tarea en minúsculas como
//      palabras completas (`merge: <hito> <área> task <id> <título>`), para no registrar el merge de otra tarea.
//   4. Rutas de HEAD^1..HEAD.
//   5. Si tocan e2eTriggers: commands.e2e (con `sh -c`), que queda en la memoria de ejecuciones (un e2e interrumpido
//      o con un código de `closing.notRunExitCodes` para aquí con su código, sin escribir nada; uno intermitente
//      cuenta como rojo).
//   6. Evidencia.   7. Línea de estado.md y commit.
// Nada más cargar la configuración exige la rama base y rechaza las variables de `closing.forbiddenEnv` (en el entorno
// o en `closing.envFiles`).
// Códigos de salida: 0 bien, 1 falló una comprobación, 2 uso, configuración, rama que no es la base, variables
// prohibidas, árbol equivocado o sucio, o HEAD no es el merge; 3 si el e2e sale con 126 o 127 (fallo de entorno: no se
// registra ni se escribe nada); el código del e2e si se interrumpió.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { COMMIT_SUBJECT, checkEvidence, insertStatusLine, parseE2E, stamp, touchesE2E } from './lib/evidence.mjs'
import { changedPaths, requireBaseBranch } from './lib/status-commit.mjs'
import { cleanEnv, exitOnEnvFault, forbiddenEnvProblems, readEnvFiles, runAndRecord } from './lib/runs.mjs'

const USAGE = 'uso: task-done.mjs --task "BACKEND TASK B9"'

// ¿El asunto del merge nombra esta tarea? `APP TASK B9` exige `app task b9` entre espacios o en un extremo.
// `task` ya cumple /^[A-Z0-9-]+ (TASK|HOTFIX) [A-Za-z0-9-]+$/: no trae caracteres especiales de RegExp.
export function mergeNamesTask(subject, task) {
  return new RegExp(`(?:^|\\s)${task.toLowerCase()}(?:\\s|$)`).test(subject)
}

export { touchesE2E } from './lib/evidence.mjs'

function fail(code, message) {
  console.error(message)
  process.exit(code)
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.length !== 2 || argv[0] !== '--task') fail(2, USAGE)
  const task = argv[1]
  const m = /^([A-Z0-9-]+) (TASK|HOTFIX) [A-Za-z0-9-]+$/.exec(task)
  if (!m) fail(2, `task-done: «${task}» no es una tarea válida (BACKEND TASK B9, FRONTEND HOTFIX F2…)`)

  const top = git('rev-parse', '--show-toplevel')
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

  let isMerge = true
  try {
    git('rev-parse', '--verify', '--quiet', 'HEAD^2')
  } catch {
    isMerge = false
  }
  const subject = git('log', '-1', '--format=%s', 'HEAD')
  if (!isMerge || !subject.startsWith('merge:')) fail(2, 'task-done: HEAD no es el merge de la tarea')
  if (!mergeNamesTask(subject, task)) {
    fail(2, `task-done: HEAD («${subject}») no es el merge de «${task}»: el asunto debe ser «merge: <hito> ${task.toLowerCase()} <título>»`)
  }

  const sha = git('rev-parse', 'HEAD')
  // Las mismas rutas que recalcula evidence-check (`-z --no-renames`): un movimiento cuenta las dos rutas y las tildes no se entrecomillan.
  const paths = changedPaths('HEAD^1', 'HEAD')
  const screens = touchesE2E(paths, config.e2eTriggers)
  let e2e = null
  if (screens && config.commands.e2e === null) {
    // Sin comando de e2e configurado la tarea no falla: queda pendiente hasta que H0 lo defina.
    e2e = { pending: 'H0' }
  } else if (screens) {
    console.log(`\n== task-done: la tarea toca rutas de e2eTriggers: ${config.commands.e2e}`)
    const result = await runAndRecord({ kind: 'e2e', command: config.commands.e2e, cwd: top, env: cleanEnv(), root: top, closing: config.closing })
    exitOnEnvFault(result)
    if (result.record === null) fail(result.exitCode, `task-done: «${config.commands.e2e}» interrumpido o con un código de closing.notRunExitCodes (${result.exitCode}); no se escribe nada`)
    if (result.record.flaky) fail(1, `«${config.commands.e2e}» pasó solo al reintentar (intermitente, id ${result.record.id}); no se escribe nada`)
    if (result.exitCode !== 0) fail(1, `«${config.commands.e2e}» falló; no se escribe nada`)
    const summary = parseE2E(result.output)
    // Solo Playwright da recuentos; otros runners guardan únicamente exitCode y seconds.
    const isPlaywright = Object.values(summary).some(n => n > 0)
    e2e = { exitCode: result.exitCode, seconds: result.seconds, ...(isPlaywright ? summary : {}) }
  }

  const { recordedAt, offset } = stamp()
  const evidenceFile = `.coordinacion/evidencias/tareas/${sha.slice(0, 7)}.json`
  const evidence = { kind: 'task', task, sha, recordedAt, offset, screens, e2e }
  process.chdir(top)
  // El e2e no debe haber movido HEAD ni ensuciado el árbol: la evidencia es de `sha` y el commit lleva solo dos ficheros.
  if (git('rev-parse', 'HEAD') !== sha) fail(1, 'task-done: HEAD cambió durante el e2e; no se escribe nada')
  if (git('status', '--porcelain') !== '') fail(1, 'task-done: el árbol quedó sucio tras el e2e; no se escribe nada')

  const estado = '.coordinacion/estado.md'
  const line = `${task} DONE ${recordedAt} ${sha.slice(0, 7)}`
  // Las mismas reglas que aplicará `evidence-check` (checkEvidence); si fallan, no se escribe nada.
  const problems = checkEvidence(line, evidence, config)
  if (problems.length > 0) fail(1, `task-done: la evidencia no cumple las reglas; no se escribe nada:\n  ${problems.join('\n  ')}`)
  const updated = insertStatusLine(fs.readFileSync(estado, 'utf8'), line)
  fs.mkdirSync('.coordinacion/evidencias/tareas', { recursive: true })
  fs.writeFileSync(evidenceFile, JSON.stringify(evidence) + '\n')
  fs.writeFileSync(estado, updated)
  git('add', evidenceFile, estado)
  git('commit', '-m', COMMIT_SUBJECT.task(task), '--', estado, evidenceFile)
  console.log(`\ntask-done: ${line} (${evidenceFile})`)
}

// Importado por las pruebas solo expone touchesE2E y mergeNamesTask; ejecutado como script, corre.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
