// Cierre de hito: ejecuta en orden las comprobaciones de cierre y, solo si todas salen bien, versiona la
// evidencia y la línea `<HITO> CERRADO …` de estado.md en un commit propio. Los comandos salen de
// `.coordinacion/cuadrilla.json`; un `e2e` o `stress` a null queda como `{pending: "H0"}` y la línea dice
// `CERRADO (pendiente de H0: e2e, stress)` (solo lo pendiente).
//
// Uso: node .coordinacion/scripts/close-milestone.mjs --milestone <HITO>
//
// Lo lanza el jefe, después de la revisión de diseño de toda la app, la pasada de docs y los merges de sus `fix/`.
//
// Pasos (se para en el primero que falla y no escribe nada):
//   1. HITO cumple /^H\d+[A-Z]?$/.   2. Configuración válida.   3. Corre en el árbol principal.   4. Árbol limpio.
//   5. estado.md no tiene ya una línea `<HITO> CERRADO`.   6. clean-check (respeta baseBranch y keepBranches).
//   7. Guarda sha = HEAD.   8. commands.check.   9. commands.e2e.   10. commands.stress.
// Cada comando se lanza con `sh -c`, hereda la salida y la copia a un búfer para analizarla.
// Códigos de salida: 0 bien, 1 falló una comprobación, 2 uso, configuración, árbol equivocado o sucio, o hito ya cerrado.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { COMMIT_SUBJECT, checkEvidence, insertStatusLine, parseE2E, stamp } from './lib/evidence.mjs'

const USAGE = 'uso: close-milestone.mjs --milestone <HITO>'
const CLEAN_CHECK = fileURLToPath(new URL('./clean-check.mjs', import.meta.url))

function fail(code, message) {
  console.error(message)
  process.exit(code)
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

// Lanza un programa en `cwd` heredando la salida; devuelve código, segundos y la salida copiada.
function spawnCopy(program, args, cwd) {
  return new Promise(resolve => {
    const started = Date.now()
    let output = ''
    const child = spawn(program, args, { cwd, stdio: ['inherit', 'pipe', 'pipe'] })
    for (const [stream, sink] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ]) {
      stream.on('data', chunk => {
        output += chunk
        sink.write(chunk)
      })
    }
    child.on('error', error => resolve({ exitCode: 127, seconds: 0, output: String(error) }))
    child.on('close', code => resolve({ exitCode: code ?? 128, seconds: Math.round((Date.now() - started) / 1000), output }))
  })
}

async function step(name, label, program, args, cwd) {
  console.log(`\n== close-milestone: ${label}`)
  const result = await spawnCopy(program, args, cwd)
  if (result.exitCode !== 0) fail(1, `close-milestone: «${label}» falló (${name}); no se escribe nada`)
  return result
}

// Ejecuta un comando de la configuración; null → pendiente de H0.
async function runCommand(name, command, cwd) {
  if (command === null) {
    console.log(`\n== close-milestone: commands.${name} es null; queda pendiente de H0`)
    return null
  }
  return step(name, command, 'sh', ['-c', command], cwd)
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.length !== 2 || argv[0] !== '--milestone') fail(2, USAGE)
  const milestone = argv[1]
  if (!/^H\d+[A-Z]?$/.test(milestone)) fail(2, `close-milestone: «${milestone}» no es un hito válido (H2C, H3…)`)

  const top = git('rev-parse', '--show-toplevel')
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `close-milestone: ${error.message}`)
  }
  const mainTree = git('worktree', 'list', '--porcelain').split('\n')[0].replace(/^worktree /, '')
  if (fs.realpathSync(top) !== fs.realpathSync(mainTree)) fail(2, `close-milestone: se ejecuta en el árbol principal (${mainTree}), no en ${top}`)
  if (git('status', '--porcelain') !== '') fail(2, 'close-milestone: el árbol no está limpio')
  const estado = '.coordinacion/estado.md'
  const estadoPath = path.join(top, estado)
  if (!fs.existsSync(estadoPath)) fail(2, `close-milestone: falta ${estado}`)
  if (new RegExp(`^${milestone} CERRADO\\b`, 'm').test(fs.readFileSync(estadoPath, 'utf8'))) {
    fail(2, `close-milestone: ${milestone} ya está cerrado en ${estado}; un hito se cierra una sola vez`)
  }

  await step('worktrees y ramas sobrantes', 'clean-check', process.execPath, [CLEAN_CHECK], top)
  const sha = git('rev-parse', 'HEAD')
  const check = await runCommand('check', config.commands.check, top)
  const e2e = await runCommand('e2e', config.commands.e2e, top)
  const stress = await runCommand('stress', config.commands.stress, top)

  const { recordedAt, offset } = stamp()
  const evidenceFile = `.coordinacion/evidencias/${milestone}-${sha.slice(0, 7)}.json`
  // Solo Playwright da recuentos; otros runners guardan únicamente exitCode y seconds.
  const e2eSummary = e2e ? parseE2E(e2e.output) : {}
  const evidence = {
    kind: 'milestone',
    milestone,
    sha,
    recordedAt,
    offset,
    check: { exitCode: check.exitCode, seconds: check.seconds },
    e2e: e2e ? { exitCode: e2e.exitCode, seconds: e2e.seconds, ...(Object.values(e2eSummary).some(n => n > 0) ? e2eSummary : {}) } : { pending: 'H0' },
    stress: stress ? { exitCode: stress.exitCode, seconds: stress.seconds } : { pending: 'H0' },
  }
  process.chdir(top)
  // Nada de lo ejecutado debe haber movido HEAD ni ensuciado el árbol: la evidencia es de `sha` y el commit
  // lleva solo dos ficheros.
  if (git('rev-parse', 'HEAD') !== sha) fail(1, 'close-milestone: HEAD cambió durante el cierre; no se escribe nada')
  if (git('status', '--porcelain') !== '') fail(1, 'close-milestone: el árbol quedó sucio tras las comprobaciones; no se escribe nada')

  const pending = ['e2e', 'stress'].filter(key => evidence[key].pending !== undefined)
  const note = pending.length > 0 ? ` (pendiente de H0: ${pending.join(', ')})` : ''
  const line = `${milestone} CERRADO${note} ${recordedAt} ${sha.slice(0, 7)}`
  // Las mismas reglas que aplicará `evidence-check` (checkEvidence); si fallan, no se escribe nada.
  const problems = checkEvidence(line, evidence, config)
  if (problems.length > 0) fail(1, `close-milestone: la evidencia no cumple las reglas; no se escribe nada:\n  ${problems.join('\n  ')}`)
  const updated = insertStatusLine(fs.readFileSync(estado, 'utf8'), line)
  fs.mkdirSync('.coordinacion/evidencias', { recursive: true })
  fs.writeFileSync(evidenceFile, JSON.stringify(evidence) + '\n')
  fs.writeFileSync(estado, updated)
  git('add', evidenceFile, estado)
  git('commit', '-m', COMMIT_SUBJECT.milestone(milestone), '--', estado, evidenceFile)
  console.log(`\nclose-milestone: ${line} (${evidenceFile})`)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
