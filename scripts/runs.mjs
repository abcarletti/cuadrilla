// Consulta y anota la memoria de ejecuciones.
//
// Uso: node .coordinacion/scripts/runs.mjs status
//      node .coordinacion/scripts/runs.mjs explain --run <id> --reason <texto>
//
// `status` muestra el código actual, los verdes que lleva y los rojos sin explicar. `explain` añade una nota a un
// rojo: solo vale para un fallo del entorno, una prueba que ya no existe o una rama abandonada que no entra en la
// rama base, y el motivo queda en la evidencia del cierre.
// Códigos de salida: 0 bien, 2 uso o estado incorrecto.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { RESULT_KINDS, appendRun, explanationOf, greenCount, readRuns, requiredGreens, runsDir, runsFile, unexplainedReds, workingState } from './lib/runs.mjs'

const USAGE = 'uso: runs.mjs status | runs.mjs explain --run <id> --reason <texto>'

function fail(code, message) {
  console.error(message)
  process.exit(code)
}

function status(top, config) {
  const state = workingState(top)
  const { records, invalid } = readRuns(runsFile(top))
  const { stressSuites } = config.closing
  const needed = requiredGreens(config.closing, { withStress: config.commands.stress !== null })
  const n = greenCount(records, { code: state.code, stressSuites, commands: config.commands })
  console.log(`código: ${state.sha.slice(0, 7)} (${state.code.slice(0, 8)})${state.dirty ? ', con cambios sin commitear' : ''}`)
  console.log(`verdes sobre este código: ${n} (check ×1, stress ×${stressSuites}; el cierre pide ${needed}, o más si el hito se abrió con --min-green)`)
  const reds = unexplainedReds(records, state.code)
  console.log(`rojos sin explicar sobre este código: ${reds.length}`)
  for (const r of reds) {
    const log = path.join(runsDir(top), 'logs', `${r.id}.log`)
    console.log(`  - ${r.id} ${r.kind} ${r.at} failures [${(r.failures ?? []).join(', ')}] unidentified [${(r.unidentified ?? []).join(', ')}] log ${log}`)
  }
  console.log('últimas ejecuciones:')
  for (const r of records.filter(x => RESULT_KINDS.includes(x.kind)).slice(-10)) {
    console.log(`  ${r.at} ${r.kind} ${r.ok ? 'verde' : r.flaky ? 'ROJO (intermitente)' : 'ROJO'} ${r.sha.slice(0, 7)}${r.dirty ? ' (sucio)' : ''} ${r.id}`)
  }
  if (invalid > 0) console.error(`aviso: ${invalid} línea${invalid === 1 ? '' : 's'} de runs.jsonl no se pudo leer y se ignora`)
}

function explain(top, argv) {
  if (argv.length !== 4 || argv[0] !== '--run' || argv[2] !== '--reason') fail(2, USAGE)
  const [, id, , reason] = argv
  const { records } = readRuns(runsFile(top))
  const run = records.find(r => r.id === id)
  if (!run || !RESULT_KINDS.includes(run.kind)) fail(2, `runs: no hay ninguna ejecución con id «${id}»`)
  if (run.ok !== false) fail(2, `runs: ${id} no es un rojo: no hay nada que explicar`)
  if (explanationOf(records, id) !== null) fail(2, `runs: ${id} ya tiene una explicación`)
  if (reason.trim().length < 10) fail(2, 'runs: el motivo debe tener al menos 10 caracteres')
  const state = workingState(top)
  appendRun(runsFile(top), { kind: 'note', run: id, reason: reason.trim(), sha: state.sha, code: state.code, branch: state.branch })
  console.log(`explicado: ${id}`)
}

function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command !== 'status' && command !== 'explain') fail(2, USAGE)
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `runs: ${error.message}`)
  }
  if (command === 'status') {
    if (rest.length > 0) fail(2, USAGE)
    status(top, config)
  } else {
    explain(top, rest)
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
