// Utilidades compartidas por close-milestone, task-done, open-milestone, reopen-milestone y evidence-check: análisis de la salida de Playwright, hora real de la máquina, formato de las líneas de estado.md (DONE, CERRADO, ABIERTO y REABIERTO) y asunto de los commits del script.
import { execFileSync } from 'node:child_process'
import { LANGUAGES, markers } from './markers.mjs'

// Rutas de primer nivel que no son código: la frontera que comparten evidence-check y la memoria de ejecuciones.
export const CODE_EXEMPT = ['.coordinacion/', 'docs/']

// ¿Es `p` código (todo lo que no cuelga de CODE_EXEMPT)? Los ficheros de la raíz (README.md, AGENTS.md…) cuentan.
export function isCodePath(p) {
  return !CODE_EXEMPT.some(prefix => p.startsWith(prefix))
}
// Code for the milestone rule and for a `scope: docs`: `isCodePath` minus markdown at the repository root.
export const isMilestoneCode = p => isCodePath(p) && !(!p.includes('/') && p.endsWith('.md'))

// The lock `install.mjs` writes; a commit that changes it may be the installer's own (`installer-commit.mjs`, D11).
export const LOCK_FILE = '.coordinacion/cuadrilla-lock.json'

// Rutas de `git status --porcelain -z`: «XY ruta\0»; en renombrados y copias sigue un campo aparte con la ruta antigua.
// Por defecto esa ruta antigua también se devuelve; con `{ old: false }` se salta (es `parsePorcelain`).
export function porcelainPaths(output, { old = true } = {}) {
  const fields = output.split('\0')
  const paths = []
  for (let i = 0; i < fields.length; i++) {
    if (fields[i] === '') continue
    paths.push(fields[i].slice(3))
    if (/[RC]/.test(fields[i].slice(0, 2))) {
      i++
      if (old && fields[i]) paths.push(fields[i])
    }
  }
  return paths
}

// Como porcelainPaths, pero sin la ruta antigua de renombrados y copias.
export const parsePorcelain = output => porcelainPaths(output, { old: false })

export const ESTADO = '.coordinacion/estado.md'

// Marcador de estado.md: las líneas DONE/CERRADO/ABIERTO/REABIERTO de debajo exigen evidencia versionada. Su texto
// depende del idioma del proyecto (`lib/markers.mjs`); sin `language` vale el de cualquier idioma conocido.
export const MARKER = markers('es').evidenceMarker
const evidenceMarkers = language => (language ? [markers(language).evidenceMarker] : LANGUAGES.map(l => markers(l).evidenceMarker))

// ¿Es esta línea el marcador de estado.md?
export const isMarkerLine = (line, language) => evidenceMarkers(language).includes(line.trim())

// Líneas de estado.md que hay debajo del marcador. Sin marcador, o con el marcador más de una vez, es un error: la
// guarda no puede quedar apagada ni dejar líneas de estado fuera de su vista.
export function linesAfterMarker(markdown, language) {
  const lines = markdown.split('\n')
  const found = lines.flatMap((l, i) => (isMarkerLine(l, language) ? [i] : []))
  const shown = evidenceMarkers(language).join(' o ')
  if (found.length === 0) throw new Error(`${ESTADO} no contiene el marcador ${shown}`)
  if (found.length > 1) throw new Error(`${ESTADO}: el marcador ${shown} aparece ${found.length} veces; debe aparecer una sola`)
  return lines.slice(found[0] + 1)
}

// ¿Alguna ruta cambiada empieza por un prefijo de e2eTriggers?
export function touchesE2E(paths, triggers) {
  return paths.some(p => triggers.some(prefix => p.startsWith(prefix)))
}

const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const areaPattern = areas => areas.map(escapeRegex).join('|')

// Expresión estricta de una línea de estado para las áreas de la configuración. Solo se analizan las líneas
// que EMPIEZAN así; la prosa que menciona DONE o CERRADO no cuenta, y un área que no está en `areas` no vale.
// ABIERTO y REABIERTO (sin anotación) y CERRADO solo valen con etiqueta de hito (lo comprueba checkEvidence y filtra
// statusEntries), y DONE solo con etiqueta de tarea. Un CERRADO puede llevar la anotación ` (pendiente de H0: e2e, stress)` (solo lo pendiente, en ese orden):
// close-milestone la escribe cuando un comando está a null en la configuración. Un DONE no la admite.
// A DONE (only a DONE, see checkEvidence) may end with ` covered-by <AREA> (TASK|HOTFIX) <id>`: the task had a red e2e that
// another task, already DONE, fixed.
export function statusLineRegex(areas) {
  return new RegExp(
    `^(?<label>(?:${areaPattern(areas)}) (?:TASK|HOTFIX) [A-Za-z0-9-]+|H\\d+[A-Z]?) (?<kind>DONE|CERRADO|ABIERTO|REABIERTO)(?<pending>(?<=CERRADO) \\(pendiente de H0: (?:e2e, stress|e2e|stress)\\))? (?<at>\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}) (?<sha>[0-9a-f]{7,40})(?: covered-by (?<coveredBy>(?:${areaPattern(areas)}) (?:TASK|HOTFIX) [A-Za-z0-9-]+))?$`,
  )
}

// Una línea «candidata»: tras quitar espacios y viñetas empieza por un área de la configuración o por un hito
// (`H2C`) y habla de DONE, CERRADO, ABIERTO o REABIERTO. Toda candidata debe encajar EXACTA con statusLineRegex; así una línea mal
// formada (`APP B9 DONE …`) se detecta y se rechaza, y la prosa que no empieza así se ignora.
export function isStatusCandidate(line, areas) {
  const start = new RegExp(`^(?:(?:${areaPattern(areas)})|H\\d+[A-Z]?)\\s`)
  return start.test(line.replace(/^[\s*-]+/, '')) && /\b(?:DONE|CERRADO|ABIERTO|REABIERTO)\b/.test(line)
}

// Ruta de la evidencia de una línea.
export function evidencePath(label, kind, sha7) {
  if (kind === 'DONE') return `.coordinacion/evidencias/tareas/${sha7}.json`
  if (kind === 'ABIERTO' || kind === 'REABIERTO') return `.coordinacion/evidencias/${label}-${kind}-${sha7}.json`
  return `.coordinacion/evidencias/${label}-${sha7}.json`
}

// Un resultado de comando está en verde si salió con 0 y, cuando trae recuentos de Playwright, no hay fallos
// y se ejecutó alguna prueba. Para otros runners el único dato fiable es exitCode (no hay recuentos que exigir).
function runPassed(result) {
  if (!result || result.exitCode !== 0) return false
  if (typeof result.passed === 'number' && !(result.passed > 0)) return false
  return !(typeof result.failed === 'number' && result.failed > 0)
}

// Los resultados de una evidencia que quedaron pendientes de H0 (`{ pending: '<texto>' }`), en el orden e2e, stress.
// Es la única definición de «pendiente»: la usan checkEvidence (también v2Problems) y evidence-check; `lib/closes.mjs`
// mira solo si hay `pending`.
export function pendingKeys(evidence) {
  return ['e2e', 'stress'].filter(key => typeof evidence[key]?.pending === 'string')
}

// The results of an evidence the project declared not applicable (`{ notApplicable: true }`): not pending, so the line
// carries no note for them, but they are judged with the config of their commit, like a pending one.
export function notApplicableKeys(evidence) {
  return ['e2e', 'stress'].filter(key => evidence[key]?.notApplicable === true)
}

// El resultado `key` de la evidencia: «pending» solo vale si el comando está a null en la configuración (se salda en
// H0); con un comando configurado hace falta una ejecución real en verde. Con `config` a null (no se sabe cuál regía)
// el pendiente vale.
function runOrPending(evidence, config, key) {
  if (notApplicableKeys(evidence).includes(key)) return config === null || (config.commands[key] === null && config.commands.notApplicable?.includes(key) === true)
  // A DONE under e2eRules 2 with a per-task command configured cannot be pending: that command had to run.
  if (pendingKeys(evidence).includes(key)) {
    const perTask = key === 'e2e' && evidence.kind === 'task' && evidence.e2eRules === 2 && Boolean(config?.commands.e2eTask)
    return config === null || (config.commands[key] === null && !perTask)
  }
  // A task whose red e2e was fixed by another one (`covered-by`); checkEvidence ties it to the line and evidence-check
  // to the covering DONE.
  if (key === 'e2e' && typeof evidence.e2e?.coveredBy === 'string') return true
  // e2eRules 2 (a DONE written since the full e2e runs once per milestone): `scope: 'task'` is a green run of
  // commands.e2eTask; `scope: 'milestone'` defers to the full e2e of the close, which is only allowed while no
  // commands.e2eTask was configured (with `config` null, nothing says which one ruled: it is allowed). `scope: 'batch'`
  // is one green run of it for several tasks merged together (`task-batch.mjs`), on the code of the last merge (`tip`).
  if (key === 'e2e' && evidence.kind === 'task' && evidence.e2eRules === 2) {
    if (evidence.e2e?.scope === 'milestone') return config === null || !config.commands.e2eTask
    if (evidence.e2e?.scope === 'batch' && ![evidence.e2e.base, evidence.e2e.tip].every(sha => /^[0-9a-f]{40}$/.test(sha))) return false
    if (!['task', 'batch'].includes(evidence.e2e?.scope)) return false
  }
  return runPassed(evidence[key])
}

// The check a `DONE` cites when the project has `commands.checkTask`: the last clean green one of `code`, the full check
// before a `check-task`; null if there is none.
export function citedCheck(records, { code, commands }) {
  const last = (kind, command) => records.findLast(r => r.kind === kind && r.command === command && r.ok === true && r.dirty === false && r.code === code)
  const run = last('check', commands.check) ?? last('check-task', commands.checkTask)
  return run ? { kind: run.kind, runId: run.id, scope: run.kind === 'check' ? 'full' : run.scope } : null
}

const MILESTONE_LABEL = /^H\d+[A-Z]?$/
// DONE solo con etiqueta de tarea; CERRADO, ABIERTO y REABIERTO solo con etiqueta de hito.
const kindFitsLabel = (kind, label) => (kind === 'DONE') !== MILESTONE_LABEL.test(label)
// Tipo de evidencia de cada tipo de línea y el campo que lleva la etiqueta.
const EVIDENCE_OF = { DONE: ['task', 'task'], CERRADO: ['milestone', 'milestone'], ABIERTO: ['open', 'milestone'], REABIERTO: ['reopen', 'milestone'] }

// Reglas de la evidencia v2 de un CERRADO (la que escribe close-milestone desde 0.3.0): con el stress en marcha, los
// verdes llegan al mínimo y cada repetición se completó. La rama base y la memoria las comprueba `strictCloseProblems`,
// con el cuadrilla.json del commit del cierre (renombrar la rama base no debe dejar los cierres antiguos en rojo).
function v2Problems(evidence) {
  const problems = []
  const { runs } = evidence
  if (runs === null || typeof runs !== 'object' || typeof runs.green !== 'number' || typeof runs.minGreen !== 'number' || !Array.isArray(runs.repeats)) {
    problems.push('la evidencia v2 necesita runs con green, minGreen y repeats')
  } else {
    // Since greenRules 2 (cuadrilla 1.3.0; 3, with its own minimum without stress, since 1.5.0) the minimum holds without stress too; before, a pending stress waived it.
    if ((evidence.greenRules >= 2 || !pendingKeys(evidence).includes('stress')) && runs.green < runs.minGreen) problems.push(`runs.green (${runs.green}) es menor que runs.minGreen (${runs.minGreen})`)
    for (const r of runs.repeats) {
      if (!Number.isInteger(r?.times) || r.times < 1 || r.passes !== r.times) problems.push(`la repetición de ${r?.id} no se completó (${r?.passes} de ${r?.times})`)
    }
  }
  return problems
}

// Reglas de una línea y su evidencia, sin mirar git. Las usan evidence-check y los scripts que escriben
// la línea (close-milestone, task-done), para que escribir y comprobar no puedan discrepar.
//   config          configuración de hoy: la de todas las reglas.
//   pendingConfig   la que decide si un `{ pending }` de e2e o stress vale (solo esa regla): por defecto `config`.
//                   evidence-check pasa el cuadrilla.json del commit que escribió la línea, para que configurar el
//                   comando después no deje en rojo un DONE o CERRADO antiguo; null (sin cuadrilla.json válido en ese
//                   commit) acepta el pendiente.
export function checkEvidence(line, evidence, config, { pendingConfig = config } = {}) {
  const m = statusLineRegex(config.areas).exec(line)
  if (!m) return [`línea de estado mal formada: ${line}`]
  const { label, kind, at, sha, pending, coveredBy } = m.groups
  if (!kindFitsLabel(kind, label)) return [`tipo de línea incompatible con la etiqueta: ${line}`]
  const problems = []
  const [evidenceKind, field] = EVIDENCE_OF[kind]
  if (evidence.kind !== evidenceKind || evidence[field] !== label) problems.push(`la evidencia es «${evidence.kind}» de «${evidence.task ?? evidence.milestone}», no «${evidenceKind}» de «${label}»`)
  // La hora de la evidencia debe ser un instante real: con un `offset` roto la guarda de memoria quedaría sin corte.
  if (typeof evidence.offset !== 'string' || !/^[+-](?:[01]\d|2[0-3])[0-5]\d$/.test(evidence.offset)) problems.push(`offset de la evidencia no válido («${evidence.offset}»): debe ser +HHMM o -HHMM`)
  else if (Number.isNaN(instant(at, evidence.offset).getTime())) problems.push(`la hora de la línea (${at}) no es una fecha válida`)
  if (typeof evidence.sha !== 'string' || !evidence.sha.startsWith(sha)) problems.push(`el sha de la evidencia (${evidence.sha}) no empieza por ${sha}`)
  if (evidence.recordedAt !== at) problems.push(`recordedAt de la evidencia (${evidence.recordedAt}) difiere de la línea (${at})`)
  if (kind === 'DONE' && evidence.screens === true && !runOrPending(evidence, pendingConfig, 'e2e')) {
    problems.push('la tarea toca pantallas y su e2e no está en verde ni pendiente (H0)')
  }
  if (kind === 'DONE' && evidence.e2eRules !== undefined && evidence.e2eRules !== 2) problems.push(`e2eRules of the evidence must be 2 or absent, not ${JSON.stringify(evidence.e2eRules)}`)
  // A covered-by line and the e2e result of its evidence say the same task, and only a DONE can be covered.
  const evidenceCover = evidence.e2e?.coveredBy
  if (coveredBy !== undefined && kind !== 'DONE') problems.push(`covered-by only goes on a DONE line: ${line}`)
  if (coveredBy === label) problems.push('a task cannot be covered-by itself')
  if (kind === 'DONE' && (coveredBy ?? null) !== (evidenceCover ?? null)) {
    problems.push(`covered-by of the line (${coveredBy ?? 'none'}) differs from e2e.coveredBy of the evidence (${evidenceCover ?? 'none'})`)
  }
  if (kind === 'ABIERTO' && evidence.minGreen !== undefined && !(Number.isInteger(evidence.minGreen) && evidence.minGreen >= 1)) problems.push('minGreen of the opening must be a whole number of at least 1')
  if (kind === 'REABIERTO') {
    if (typeof evidence.closedSha !== 'string' || !/^[0-9a-f]{40}$/.test(evidence.closedSha)) problems.push('closedSha de la evidencia debe ser un sha de 40 caracteres hexadecimales')
    if (!Array.isArray(evidence.codePaths) || !Array.isArray(evidence.redRuns)) problems.push('codePaths y redRuns de la evidencia deben ser listas')
    else if (evidence.codePaths.length === 0 && evidence.redRuns.length === 0) problems.push('reapertura sin motivo: ni código posterior al cierre ni rojos sin explicar')
  }
  if (kind === 'CERRADO') {
    if (evidence.check?.exitCode !== 0) problems.push('el comando check no salió con 0')
    if (!runOrPending(evidence, pendingConfig, 'e2e')) problems.push('el e2e no está en verde ni pendiente (H0)')
    if (!runOrPending(evidence, pendingConfig, 'stress')) problems.push('el stress no está en verde ni pendiente (H0)')
    // La anotación va si y solo si hay pendientes, y lista exactamente esos en el orden e2e, stress:
    // un cierre con pendientes nunca puede leerse como verde.
    const real = pendingKeys(evidence)
    const expected = real.length > 0 ? ` (pendiente de H0: ${real.join(', ')})` : ''
    if (evidence.v === 2) problems.push(...v2Problems(evidence))
    if ((pending ?? '') !== expected) problems.push(`la anotación de pendientes de la línea (${pending?.trim() ?? 'ninguna'}) no coincide con la evidencia (pendientes reales: ${real.join(', ') || 'ninguno'})`)
  }
  return problems
}

// Asunto exacto del commit que crean los scripts; evidence-check lo exige.
export const COMMIT_SUBJECT = {
  task: label => 'docs: record ' + label.toLowerCase() + ' done',
  milestone: id => 'docs: record ' + id.toLowerCase() + ' close evidence',
  open: id => 'docs: record ' + id.toLowerCase() + ' open',
  reopen: id => 'docs: record ' + id.toLowerCase() + ' reopen',
}

// Asunto del commit de una línea de estado según su tipo.
export function commitSubject(label, kind) {
  if (kind === 'DONE') return COMMIT_SUBJECT.task(label)
  if (kind === 'ABIERTO') return COMMIT_SUBJECT.open(label)
  if (kind === 'REABIERTO') return COMMIT_SUBJECT.reopen(label)
  return COMMIT_SUBJECT.milestone(label)
}

// Un runner como turbo antepone «<paquete>:<tarea>: » a cada línea (p. ej.
// «@x/web:e2e:   36 passed (2.0m)»); además se quitan los colores ANSI por si la salida los trae.
const ANSI = /\u001b\[[0-9;]*m/g

function count(output, word) {
  // Every summary counts (one per package under turbo, for example), not only the first.
  const matches = output.replace(ANSI, '').matchAll(new RegExp(`^(?:[^\\s:]+:[^\\s:]+:)?\\s*(\\d+) ${word}\\b`, 'gm'))
  return [...matches].reduce((sum, m) => sum + Number(m[1]), 0)
}

// Resumen de la salida de Playwright, sumando todos los resúmenes que haya; lo que no aparece vale 0.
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

// Inserta `line` justo después de la última línea no vacía anterior al título «Por dónde continuar» (o «Where to continue»).
export function insertStatusLine(markdown, line, language) {
  const lines = markdown.split('\n')
  const headings = (language ? [language] : LANGUAGES).map(l => markers(l).continueHeading)
  const heading = lines.findIndex(l => headings.some(h => l.startsWith(h)))
  if (heading === -1) throw new Error(`estado.md no tiene el título «${headings.join('» o «')}»`)
  let last = heading - 1
  while (last >= 0 && lines[last].trim() === '') last--
  lines.splice(last + 1, 0, line)
  return lines.join('\n')
}

// Las líneas de estado bien formadas, en orden (también con el tipo acorde a la etiqueta): `index` es la posición en `lines`.
export function statusEntries(lines, areas) {
  const re = statusLineRegex(areas)
  const entries = []
  lines.forEach((line, index) => {
    const m = re.exec(line)
    if (m && kindFitsLabel(m.groups.kind, m.groups.label)) entries.push({ index, line, label: m.groups.label, kind: m.groups.kind, at: m.groups.at, sha: m.groups.sha, ...(m.groups.coveredBy === undefined ? {} : { coveredBy: m.groups.coveredBy }) })
  })
  return entries
}

// The start of a task merge subject: `merge: <milestone> `, in lowercase as `mergeSubject` writes it.
const MERGE_PREFIX = 'merge: h\\d+[a-z]? '

// Does the merge subject name this task? `APP TASK B9` must come right after `merge: <milestone> `, as a whole word:
// `merge: h1 app task b10 revert app task b9` is the merge of B10. `task` already fits
// /^[A-Z0-9-]+ (TASK|HOTFIX) [A-Za-z0-9-]+$/: it has no RegExp special characters.
export function mergeNamesTask(subject, task) {
  return new RegExp(`^${MERGE_PREFIX}${task.toLowerCase()}(?:\\s|$)`).test(subject)
}

// Problems of a batch `base`..`tip` that claims to hold the merge `sha`: going back from `tip` by first parents, every
// commit is a task merge until `base`, and `sha` is one of them. `commitInfo(sha)` gives { subject, parents } or throws.
export function batchProblems({ base, tip, sha, commitInfo }) {
  let found = false
  let at = tip
  while (at !== base) {
    let info
    try {
      info = commitInfo(at)
    } catch {
      return [`the batch ${base.slice(0, 7)}..${tip.slice(0, 7)} names a commit that does not exist (${at.slice(0, 7)})`]
    }
    if (info.parents.length !== 2 || !new RegExp(`^${MERGE_PREFIX}[a-z0-9-]+ (?:task|hotfix) [a-z0-9-]+(?:\\s|$)`).test(info.subject)) {
      return [`the batch ${base.slice(0, 7)}..${tip.slice(0, 7)} holds ${at.slice(0, 7)}, which is not the merge of a task`]
    }
    if (at === sha) found = true
    at = info.parents[0]
  }
  return found ? [] : [`the merge ${sha.slice(0, 7)} is not in the batch ${base.slice(0, 7)}..${tip.slice(0, 7)}`]
}

// The DONE line of `task` in a milestone (`merge: h2`, the start of its merge subjects), or undefined. A task id may repeat
// in another milestone, and the line does not say which one it is of: the subject of its merge does. `subjectOf(entry)`
// gives that subject, or null when it cannot be read; then the line counts, as it did before.
export function doneOfMilestone(entries, { task, milestone, subjectOf }) {
  return entries.find(e => {
    if (e.kind !== 'DONE' || e.label.toLowerCase() !== task.toLowerCase()) return false
    const subject = subjectOf(e)
    return !subject || !new RegExp(`^${MERGE_PREFIX}`).test(subject) || subject.startsWith(`${milestone} `)
  })
}

// The DONE line of the task that covers the `covered-by` line at `index`: the last one before it, since the covering task is
// registered first and its id may repeat later in another milestone.
export function coveringEntry(entries, coveredBy, index) {
  const dones = entries.filter(e => e.kind === 'DONE' && e.label === coveredBy)
  return dones.findLast(e => e.index < index) ?? dones.at(-1)
}

// The task merges of `log` (subjects shaped `merge: <h> <area> task|hotfix <id> <title>`) whose task has no DONE line
// among the valid status lines below the marker of `estado` (covered-by lines count): each as
// `merge: <h> <area> task <id>`. Prose and malformed lines never count. The caller scopes `log` to the milestone.
// `subjectOf(entry)`: as in `doneOfMilestone`.
export function tasksWithoutDone(estado, log, areas, language, subjectOf = () => null) {
  const entries = statusEntries(linesAfterMarker(estado, language), areas)
  const missing = []
  for (const subject of log) {
    const m = new RegExp(`^(merge: h\\d+[a-z]?) ([a-z0-9-]+ (?:task|hotfix) [a-z0-9-]+)(?:\\s|$)`).exec(subject)
    if (m && !doneOfMilestone(entries, { task: m[2], milestone: m[1], subjectOf })) missing.push(`${m[1]} ${m[2]}`)
  }
  return missing
}

const MILESTONE_KINDS = ['ABIERTO', 'REABIERTO', 'CERRADO']

// Estado de un hito: el tipo de su última línea ABIERTO, REABIERTO o CERRADO, o null si no tiene ninguna.
export function milestoneState(entries, milestone) {
  const last = entries.findLast(e => e.label === milestone && MILESTONE_KINDS.includes(e.kind))
  return last ? last.kind : null
}

// La línea ABIERTO o REABIERTO que tiene abierto el hito, o null si no está abierto.
export function openingEntry(entries, milestone) {
  const last = entries.findLast(e => e.label === milestone && MILESTONE_KINDS.includes(e.kind))
  return last && last.kind !== 'CERRADO' ? last : null
}

// Los hitos que tienen abiertos su última línea (ABIERTO o REABIERTO), en el orden en que aparecen por primera vez.
export function openMilestones(entries) {
  const labels = [...new Set(entries.filter(e => MILESTONE_KINDS.includes(e.kind)).map(e => e.label))]
  return labels.filter(label => openingEntry(entries, label) !== null)
}
