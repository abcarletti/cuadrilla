// Ejecuta un comando de `.coordinacion/cuadrilla.json` (`check`, `check-task`, `e2e`, `e2e-task` o `stress`) y lo registra en la memoria de
// ejecuciones (`<git common dir>/cuadrilla/runs.jsonl`), con el código sobre el que corrió.
//
// Uso: node .coordinacion/scripts/run.mjs check|check-task|e2e|e2e-task|stress
//   check-task: `commands.checkTask` with `{base}`, the merge base of `baseBranch` and HEAD. Its output must have a
//   `scope: docs|partial|full` line (the last one counts).
//   e2e-task: `commands.e2eTask` expandida para el merge que es HEAD (`{base}` su primer padre, `{files}` sus rutas); sale
//   con 2 si HEAD no es un merge.
//
// Rechaza (código 2, sin ejecutar nada) un tipo desconocido, un comando a null y las variables de
// `closing.forbiddenEnv` presentes en el entorno o en `closing.envFiles`. Una ejecución que recibe SIGINT, SIGTERM
// o SIGHUP, o que sale con un código de `closing.notRunExitCodes` (129, 130 y 143 por defecto), no se registra y sale
// con ese código. Un comando que sale con 126 o 127 (o no se puede lanzar) es un fallo de entorno: no se registra, no
// cuenta contra la tarea y el script sale con 3. Un runner que muere por otra señal (SIGSEGV, SIGKILL…) sí queda registrado en rojo con 128 + señal.
// Un verde con prueba intermitente (Playwright `N flaky`) se registra en rojo.
// Una ejecución verde más de 3 veces más lenta que la mediana de las 5 últimas verdes (mínimo 3) se registra con
// `suspect: true` y avisa por stderr; el código de salida no cambia.
// A `stress` first needs a load per core of at most `closing.maxLoad`, waiting up to 5 minutes for it to go down;
// otherwise it exits 75 and nothing runs. Other work that leaves room is no reason to refuse (`quiet-check` is for the close).
// Códigos de salida: 0 verde; 1 rojo (también intermitente; en un rojo la salida dice el código real del comando); 2 uso,
// configuración o variables prohibidas; 3 fallo de entorno (126/127); 75 máquina ocupada (solo stress); el código de la ejecución si se interrumpió o salió con uno de
// `closing.notRunExitCodes`.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { expandCheckTask, expandE2ETask } from './lib/e2e-task.mjs'
import { existingChangedPaths } from './lib/status-commit.mjs'
import { waitForLoad } from './lib/load.mjs'
import { cleanEnv, exitOnEnvFault, forbiddenEnvProblems, readEnvFiles, runAndRecord, runsDir } from './lib/runs.mjs'

const KINDS = ['check', 'check-task', 'e2e', 'e2e-task', 'stress']
const USAGE = 'uso: run.mjs check|check-task|e2e|e2e-task|stress'
const BUSY = 75

function fail(code, message) {
  console.error(message)
  process.exit(code)
}

// A stress on a busy machine gives reds that say nothing about the code: exits 75, running and recording nothing.
async function requireFreeMachine(config) {
  const load = await waitForLoad(config.closing.maxLoad)
  if (load !== null) fail(BUSY, `run: the machine is still busy (load ${load} per core, closing.maxLoad ${config.closing.maxLoad}); the stress does not run\nnext: find what is using the machine, then rerun`)
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.length !== 1 || !KINDS.includes(argv[0])) fail(2, USAGE)
  const kind = argv[0]
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `run: ${error.message}`)
  }
  const configKey = { 'e2e-task': 'e2eTask', 'check-task': 'checkTask' }[kind] ?? kind
  let command = config.commands[configKey]
  if (command === null) fail(2, `run: commands.${configKey} es null: pendiente de H0, no hay nada que ejecutar`)
  if (kind === 'e2e-task') {
    process.chdir(top)
    const parents = execFileSync('git', ['rev-list', '--parents', '-n', '1', 'HEAD'], { encoding: 'utf8' }).trim().split(' ')
    if (parents.length !== 3) fail(2, 'run: e2e-task runs on the merge of a task, and HEAD is not a merge\nnext: check out the merge commit (git worktree add <dir> <sha>) and rerun there')
    command = expandE2ETask(command, { base: parents[1], paths: existingChangedPaths('HEAD^1', 'HEAD') })
  }
  const template = command
  let base
  if (kind === 'check-task') {
    try {
      base = execFileSync('git', ['merge-base', config.baseBranch, 'HEAD'], { cwd: top, encoding: 'utf8' }).trim()
    } catch {
      fail(2, `run: there is no merge base of ${config.baseBranch} and HEAD`)
    }
    command = expandCheckTask(template, base)
  }
  const problems = forbiddenEnvProblems({ forbidden: config.closing.forbiddenEnv, env: process.env, envFiles: readEnvFiles(top, config) })
  if (problems.length > 0) fail(2, `run: no se ejecuta nada:\n  ${problems.join('\n  ')}`)

  if (kind === 'stress') await requireFreeMachine(config)

  console.log(`\n== run: ${kind}: ${command}`)
  const result = await runAndRecord({ kind, command, cwd: top, env: cleanEnv(), root: top, closing: config.closing, ...(base === undefined ? {} : { recordAs: template, extra: { base } }) })
  const { exitCode, record } = result
  exitOnEnvFault(result)
  if (record === null) {
    console.log(`run: ${kind} interrumpida o con un código de closing.notRunExitCodes (${exitCode}): no se registra`)
    process.exit(exitCode)
  }
  const label = record.ok ? 'en verde' : record.flaky ? 'en ROJO (intermitente: falló y pasó al reintentar)' : 'en ROJO'
  const code = record.ok || record.flaky ? '' : `, código ${exitCode}`
  const uncounted = record.dirty ? ' (árbol con cambios de código: no cuenta para el cierre)' : ''
  console.log(`run: ${kind} ${label} (id ${record.id}${code})${uncounted}`)
  if (kind === 'check-task') console.log(record.scope === undefined ? `run: no "scope: docs|partial|full" line in the output` : `run: scope ${record.scope}`)
  if (!record.ok) console.log(`log: ${path.join(runsDir(top), 'logs', record.id + '.log')}`)
  process.exit(record.ok ? 0 : 1)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
