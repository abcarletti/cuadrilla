// Utilidades compartidas por close-milestone, task-done y evidence-check: análisis de la salida de Playwright, hora real de la máquina, formato de las líneas de estado.md y asunto de los commits del script.
import { execFileSync } from 'node:child_process'

// Rutas de primer nivel que no son código: la frontera que comparten evidence-check y la memoria de ejecuciones.
export const CODE_EXEMPT = ['.coordinacion/', 'docs/']

// ¿Es `p` código (todo lo que no cuelga de CODE_EXEMPT)? Los ficheros de la raíz (README.md, AGENTS.md…) cuentan.
export function isCodePath(p) {
  return !CODE_EXEMPT.some(prefix => p.startsWith(prefix))
}

// Rutas de `git status --porcelain -z`: «XY ruta\0»; en renombrados y copias sigue un campo aparte con la ruta antigua,
// que aquí se salta.
export function parsePorcelain(output) {
  const fields = output.split('\0')
  const paths = []
  for (let i = 0; i < fields.length; i++) {
    if (fields[i] === '') continue
    paths.push(fields[i].slice(3))
    if (/[RC]/.test(fields[i].slice(0, 2))) i++
  }
  return paths
}

// Como parsePorcelain, pero en renombrados y copias devuelve también la ruta antigua.
export function porcelainPaths(output) {
  const fields = output.split('\0')
  const paths = []
  for (let i = 0; i < fields.length; i++) {
    if (fields[i] === '') continue
    paths.push(fields[i].slice(3))
    if (/[RC]/.test(fields[i].slice(0, 2))) {
      i++
      if (fields[i]) paths.push(fields[i])
    }
  }
  return paths
}

// Marcador de estado.md: las líneas DONE/CERRADO de debajo exigen evidencia versionada.
export const MARKER = '<!-- evidencia obligatoria desde aquí -->'

const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const areaPattern = areas => areas.map(escapeRegex).join('|')

// Expresión estricta de una línea de estado para las áreas de la configuración. Solo se analizan las líneas
// que EMPIEZAN así; la prosa que menciona DONE o CERRADO no cuenta, y un área que no está en `areas` no vale.
// Un CERRADO puede llevar la anotación ` (pendiente de H0: e2e, stress)` (solo lo pendiente, en ese orden):
// close-milestone la escribe cuando un comando está a null en la configuración. Un DONE no la admite.
export function statusLineRegex(areas) {
  return new RegExp(
    `^(?<label>(?:${areaPattern(areas)}) (?:TASK|HOTFIX) [A-Za-z0-9-]+|H\\d+[A-Z]?) (?<kind>DONE|CERRADO)(?<pending>(?<=CERRADO) \\(pendiente de H0: (?:e2e, stress|e2e|stress)\\))? (?<at>\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}) (?<sha>[0-9a-f]{7,40})$`,
  )
}

// Una línea «candidata»: tras quitar espacios y viñetas empieza por un área de la configuración o por un hito
// (`H2C`) y habla de DONE o CERRADO. Toda candidata debe encajar EXACTA con statusLineRegex; así una línea mal
// formada (`APP B9 DONE …`) se detecta y se rechaza, y la prosa que no empieza así se ignora.
export function isStatusCandidate(line, areas) {
  const start = new RegExp(`^(?:(?:${areaPattern(areas)})|H\\d+[A-Z]?)\\s`)
  return start.test(line.replace(/^[\s*-]+/, '')) && /\b(?:DONE|CERRADO)\b/.test(line)
}

// Ruta de la evidencia de una línea.
export function evidencePath(label, kind, sha7) {
  return kind === 'DONE' ? `.coordinacion/evidencias/tareas/${sha7}.json` : `.coordinacion/evidencias/${label}-${sha7}.json`
}

// Un resultado de comando está en verde si salió con 0 y, cuando trae recuentos de Playwright, no hay fallos
// y se ejecutó alguna prueba. Para otros runners el único dato fiable es exitCode (no hay recuentos que exigir).
function runPassed(result) {
  if (!result || result.exitCode !== 0) return false
  if (typeof result.passed === 'number' && !(result.passed > 0)) return false
  return !(typeof result.failed === 'number' && result.failed > 0)
}

// «pending» solo vale si el comando está a null en la configuración (se salda en H0); con un comando
// configurado hace falta una ejecución real en verde.
function runOrPending(result, config, key) {
  if (typeof result?.pending === 'string') return config.commands[key] === null
  return runPassed(result)
}

// Reglas de una línea y su evidencia, sin mirar git. Las usan evidence-check y los scripts que escriben
// la línea (close-milestone, task-done), para que escribir y comprobar no puedan discrepar.
export function checkEvidence(line, evidence, config) {
  const m = statusLineRegex(config.areas).exec(line)
  if (!m) return [`línea de estado mal formada: ${line}`]
  const { label, kind, at, sha, pending } = m.groups
  const problems = []
  if (kind === 'DONE') {
    if (evidence.kind !== 'task' || evidence.task !== label) problems.push(`la evidencia es de «${evidence.task ?? evidence.milestone}», no de «${label}»`)
  } else if (evidence.kind !== 'milestone' || evidence.milestone !== label) {
    problems.push(`la evidencia es de «${evidence.milestone ?? evidence.task}», no de «${label}»`)
  }
  if (typeof evidence.sha !== 'string' || !evidence.sha.startsWith(sha)) problems.push(`el sha de la evidencia (${evidence.sha}) no empieza por ${sha}`)
  if (evidence.recordedAt !== at) problems.push(`recordedAt de la evidencia (${evidence.recordedAt}) difiere de la línea (${at})`)
  if (kind === 'DONE' && evidence.screens === true && !runOrPending(evidence.e2e, config, 'e2e')) {
    problems.push('la tarea toca pantallas y su e2e no está en verde ni pendiente (H0)')
  }
  if (kind === 'CERRADO') {
    if (evidence.check?.exitCode !== 0) problems.push('el comando check no salió con 0')
    if (!runOrPending(evidence.e2e, config, 'e2e')) problems.push('el e2e no está en verde ni pendiente (H0)')
    if (!runOrPending(evidence.stress, config, 'stress')) problems.push('el stress no está en verde ni pendiente (H0)')
    // La anotación va si y solo si hay pendientes, y lista exactamente esos en el orden e2e, stress:
    // un cierre con pendientes nunca puede leerse como verde.
    const real = ['e2e', 'stress'].filter(key => typeof evidence[key]?.pending === 'string')
    const expected = real.length > 0 ? ` (pendiente de H0: ${real.join(', ')})` : ''
    if ((pending ?? '') !== expected) problems.push(`la anotación de pendientes de la línea (${pending?.trim() ?? 'ninguna'}) no coincide con la evidencia (pendientes reales: ${real.join(', ') || 'ninguno'})`)
  }
  return problems
}

// Asunto exacto del commit que crean los scripts; evidence-check lo exige.
export const COMMIT_SUBJECT = {
  task: label => 'docs: record ' + label.toLowerCase() + ' done',
  milestone: id => 'docs: record ' + id.toLowerCase() + ' close evidence',
}

// Un runner como turbo antepone «<paquete>:<tarea>: » a cada línea (p. ej.
// «@x/web:e2e:   36 passed (2.0m)»); además se quitan los colores ANSI por si la salida los trae.
const ANSI = /\u001b\[[0-9;]*m/g

function count(output, word) {
  const m = new RegExp(`^(?:[^\\s:]+:[^\\s:]+:)?\\s*(\\d+) ${word}\\b`, 'm').exec(output.replace(ANSI, ''))
  return m ? Number(m[1]) : 0
}

// Resumen de la salida de Playwright; lo que no aparece vale 0.
export function parseE2E(output) {
  return { passed: count(output, 'passed'), skipped: count(output, 'skipped'), failed: count(output, 'failed'), flaky: count(output, 'flaky') }
}

// Hora local y huso reales de la máquina (nunca de memoria).
export function stamp() {
  const recordedAt = execFileSync('date', ['+%Y-%m-%d %H:%M'], { encoding: 'utf8' }).trim()
  const offset = execFileSync('date', ['+%z'], { encoding: 'utf8' }).trim()
  return { recordedAt, offset }
}

// Instante absoluto de una hora local con su huso (`+0100`).
export function instant(recordedAt, offset) {
  const local = new Date(recordedAt.replace(' ', 'T') + ':00Z')
  const sign = offset.startsWith('-') ? -1 : 1
  const minutes = Number(offset.slice(1, 3)) * 60 + Number(offset.slice(3, 5))
  return new Date(local.getTime() - sign * minutes * 60_000)
}

// Inserta `line` justo después de la última línea no vacía anterior a «## Por dónde continuar».
export function insertStatusLine(markdown, line) {
  const lines = markdown.split('\n')
  const heading = lines.findIndex(l => l.startsWith('## Por dónde continuar'))
  if (heading === -1) throw new Error('estado.md no tiene el título «## Por dónde continuar»')
  let last = heading - 1
  while (last >= 0 && lines[last].trim() === '') last--
  lines.splice(last + 1, 0, line)
  return lines.join('\n')
}
