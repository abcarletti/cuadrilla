// Rechaza un DONE, CERRADO, ABIERTO o REABIERTO de estado.md que no venga con evidencia versionada y con el commit del
// script (task-done, close-milestone, open-milestone o reopen-milestone), según `.coordinacion/cuadrilla.json`, y vigila
// que el código y las ejecuciones en rojo no contradigan un cierre.
//
// Qué comprueba:
//   - Cada línea de debajo del marcador de estado.md: evidencia, commit propio del script, transiciones y orden de los
//     hitos. Las líneas de encima del marcador son histórico (proyecto adoptado), con dos límites: ninguna línea
//     ABIERTO o REABIERTO puede estar encima (solo las escriben los scripts, debajo), y desde la primera apertura no
//     entran líneas de estado nuevas encima.
//   - Todas las evidencias de `.coordinacion/evidencias/`, también las de líneas de encima del marcador: cada una es la
//     de una línea de estado.md, ninguna se borra y cada una es idéntica a la que escribió el commit de su línea.
//   - `screens` de cada DONE que entró en la rama después de la primera apertura (su commit no es ancestro del de la
//     apertura, venga de la rama que venga) se recalcula con el cuadrilla.json de su commit (los anteriores a la
//     apertura los escribió un task-done de otra versión). Un DONE escrito fuera de la rama base y mergeado tras la
//     apertura se recalcula aunque lo escribiera un task-done antiguo (desde 0.3.1, task-done solo corre en la base).
//   - Un resultado pendiente de H0 (`{ pending }`) de un DONE o CERRADO vale si el comando estaba a null en el
//     cuadrilla.json del commit de su línea (o ese commit no tiene uno válido): configurarlo después no lo invalida.
//   - Un DONE puede ir de un merge anterior a su commit (`task-done --sha`) y puede terminar en `covered-by <tarea>`: la
//     otra tarea debe tener DONE posterior al merge, y el e2e rojo de la cubierta queda explicado.
//   - Cada merge `merge: <hito> <área> task <id>` de un hito abierto (desde su apertura) necesita su línea DONE.
//   - Para cada CERRADO vigente y estricto (posterior a la primera apertura): sin código nuevo entre su commit y el
//     final de su tramo, y sin ejecuciones en rojo con pruebas identificadas sobre su código que nadie haya
//     explicado. La memoria de ejecuciones está en `<git common dir>/cuadrilla/runs.jsonl`. La salida es
//     `reopen-milestone.mjs` o `runs.mjs explain`.
//   - Cada CERRADO estricto lo escribió close-milestone: evidencia v2, apertura previa del hito, `code` y rama correctos,
//     mínimo de verdes del cuadrilla.json de su commit y, si la memoria tiene registros de antes del cierre, que las
//     ejecuciones que cita existen y que lo que afirma (verdes, rojos sin explicar, pruebas sin repetir) cuadra con ella.
//     Sin registros de antes del cierre solo imprime una nota en stdout.
//
// It needs the whole history: in a shallow clone it exits 2 (in CI, check out with `fetch-depth: 0`).
//
// Uso: node .coordinacion/scripts/evidence-check.mjs
// Salida: «evidencias: N líneas comprobadas» y código 0, o un error por línea y código 1 (también si falta o es
// inválida la configuración, o si el marcador falta o aparece más de una vez: la guarda no puede quedar apagada).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig, validateConfig } from './lib/config.mjs'
import { expandE2ETask } from './lib/e2e-task.mjs'
import { ESTADO, batchProblems, checkEvidence, commitSubject, coveringEntry, evidencePath, instant, isCodePath, isMarkerLine, isStatusCandidate, linesAfterMarker, mergeNamesTask, milestoneState, notApplicableKeys, openMilestones, openingEntry, parsePorcelain, pendingKeys, statusEntries, statusLineRegex, tasksWithoutDone, touchesE2E } from './lib/evidence.mjs'
import { codeAfterCloseProblems, milestoneOrderProblems, redRunProblems, strictCloseProblems, withCoveredNotes } from './lib/closes.mjs'
import { ancestry, blobs, commitInfos, firstParentPaths, lineCommits } from './lib/git-batch.mjs'
import { codeHash, isAncestor, readRuns, runsFile } from './lib/runs.mjs'
import { repeatTemplatesAt, testOnlyDiff } from './lib/tests-only.mjs'
import { changedPaths, codePathsBetween, existingChangedPaths, lineCommit } from './lib/status-commit.mjs'

const OPENING = ['ABIERTO', 'REABIERTO']

export { linesAfterMarker } from './lib/evidence.mjs'

function sameSet(a, b) {
  return a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i])
}

export { parsePorcelain } from './lib/evidence.mjs'

// Is the evidence anchored to the commit of its line: the merge is its only parent, or (a DONE written later by
// `task-done --sha`) an older merge that names the task and is an ancestor of that parent.
function anchoredAt(kind, label, evidence, info, commitInfo, isAncestor) {
  if (info.parents.length !== 1) return false
  if (info.parents[0] === evidence.sha) return true
  if (kind !== 'DONE' || typeof evidence.sha !== 'string' || !isAncestor(evidence.sha, info.parents[0])) return false
  const merge = commitInfo(evidence.sha)
  return merge.parents.length === 2 && merge.subject.startsWith('merge:') && mergeNamesTask(merge.subject, label)
}

// Problemas del commit que introdujo la línea.
function commitProblems({ label, kind }, evidence, evidenceFile, info, changedPaths, commitInfo, isAncestor) {
  const problems = []
  const subject = commitSubject(label, kind)
  if (info.subject !== subject) problems.push(`el asunto del commit es «${info.subject}», no «${subject}»`)
  if (!sameSet(info.files, [ESTADO, evidenceFile])) problems.push(`el commit toca los ficheros ${info.files.join(', ')}; solo debe tocar ${ESTADO} y ${evidenceFile}`)
  if (kind !== 'CERRADO') {
    if (info.parents.length !== 1 || !anchoredAt(kind, label, evidence, info, commitInfo, isAncestor)) problems.push(`el único padre del commit debe ser ${evidence.sha}`)
  } else {
    const outside = changedPaths(evidence.sha, info.commit).filter(isCodePath)
    if (outside.length > 0) problems.push(`entre la evidencia y su commit cambió código fuera de .coordinacion/ y docs/: ${outside.join(', ')}`)
  }
  if (instant(evidence.recordedAt, evidence.offset) > new Date(info.time)) problems.push('la línea es posterior a su commit')
  return problems
}

// Devuelve un error por cada línea que no cumple (`validateWithNotes` devuelve además las notas informativas). Todo lo
// que lee de git y del disco entra por parámetro.
//   config            configuración validada (áreas y comandos).
//   lineCommit(line)  commit que introdujo la línea, o null si aún no está commiteada.
//   commitInfo(sha)   { subject, files, parents, time }
//   changedPaths(a,b) rutas que cambian entre a y b.
//   codePathsBetween(a,b) code paths changed between a and b, without the installer's own commits (D11); by default
//                     the code paths of changedPaths.
//   isAncestor(a,b)   ¿es el commit a ancestro de b? (el orden de las líneas de hito debe seguir el de sus commits).
//   dirtyPaths        rutas modificadas en el árbol (solo se usa para una línea sin commitear).
//   lines, allLines   las líneas de estado.md de debajo del marcador y todas (para las de encima).
//   evidenceFiles     los .json de evidencias que hay hoy; addedEvidenceFiles, los que alguna vez se añadieron.
//   readRaw(f)        texto de la evidencia en disco, o null.
//   evidenceAt(c, f)  texto de la evidencia en el commit c, o null; estadoAt(c), el de estado.md.
//   configAt(c)       cuadrilla.json de ese commit validado, o null (una línea antigua no deja el check en rojo para siempre).
//   codeOf(sha)       `codeHash` del commit; records, la memoria de ejecuciones.
//   commitExists(sha) ¿sigue el commit en el repositorio? (por defecto sí; una rama podada deja una nota, no un error).
export function validate(args) {
  return validateWithNotes(args).errors
}

export function validateWithNotes({
  config,
  lines,
  allLines,
  readEvidence,
  lineCommit: lineCommitOf,
  commitInfo,
  changedPaths,
  codePathsBetween = (a, b) => changedPaths(a, b).filter(isCodePath),
  isAncestor,
  dirtyPaths = [],
  evidenceFiles,
  addedEvidenceFiles,
  readRaw,
  evidenceAt,
  configAt,
  estadoAt,
  codeOf,
  records,
  commitExists,
  testOnlyDiffOf,
  repeatAt,
  mergesSince = () => [],
}) {
  const errors = []
  const commits = new Map()
  const lineCommit = line => {
    if (!commits.has(line)) commits.set(line, lineCommitOf(line))
    return commits.get(line)
  }
  const statusLine = statusLineRegex(config.areas)
  const entries = statusEntries(lines, config.areas)
  errors.push(...milestoneOrderProblems({ entries, lineCommit, isAncestor }))
  // Cada evidencia de disco es la de una línea bien formada de estado.md (también de las de encima del marcador), y
  // ninguna que alguna vez se añadió ha desaparecido.
  const evidenceOfLines = new Set(statusEntries(allLines, config.areas).map(e => evidencePath(e.label, e.kind, e.sha.slice(0, 7))))
  for (const f of evidenceFiles) if (!evidenceOfLines.has(f)) errors.push(`evidencia sin línea: ${f} (¿es de una línea de un área que ya no está en config.areas, o con otro formato?)`)
  for (const f of addedEvidenceFiles) if (!evidenceFiles.includes(f)) errors.push(`evidencia borrada: ${f}`)
  // Las líneas ABIERTO y REABIERTO solo las escriben los scripts y siempre debajo del marcador: encima solo pueden estar
  // si alguien movió el marcador o la línea, y entonces las reglas estrictas se apagarían.
  const markerAt = Math.max(allLines.findIndex(l => isMarkerLine(l, config.language)), 0)
  const aboveNow = statusEntries(allLines.slice(0, markerAt), config.areas)
  for (const e of aboveNow) {
    if (OPENING.includes(e.kind)) errors.push(`línea ${e.kind} encima del marcador (solo la escriben los scripts, debajo de él): ${e.line}`)
  }
  // Tras la primera apertura (con commit) no entran líneas de estado nuevas encima del marcador (aflorarían cierres sin evidencia).
  const firstOpening = entries.find(e => OPENING.includes(e.kind) && lineCommit(e.line) !== null)
  const openingCommit = firstOpening ? lineCommit(firstOpening.line) : null
  if (firstOpening) {
    const estadoThen = estadoAt(openingCommit)
    if (estadoThen === null) {
      errors.push(`no se puede leer ${ESTADO} en el commit de la primera apertura (${firstOpening.line})`)
    } else {
      const aboveThen = new Set(aboveLines(estadoThen, config.language))
      for (const e of aboveNow) {
        if (!aboveThen.has(e.line)) errors.push(`línea de estado añadida encima del marcador después de la primera apertura: ${e.line}`)
      }
    }
  }
  for (const [position, line] of lines.entries()) {
    if (!isStatusCandidate(line, config.areas)) continue
    const m = statusLine.exec(line)
    if (!m) {
      errors.push(`línea de estado mal formada: ${line}`)
      continue
    }
    const { label, kind, at, sha } = m.groups
    const file = evidencePath(label, kind, sha.slice(0, 7))
    const evidence = readEvidence(file)
    if (!evidence) {
      errors.push(`${line}\n  sin evidencia: falta ${file}`)
      continue
    }
    const commit = lineCommit(line)
    const coveredProblems = m.groups.coveredBy ? coveredByProblems({ label, position, coveredBy: m.groups.coveredBy, evidence, entries, commit, lineCommit, commitInfo, isAncestor, readEvidence, records, codeOf, expected: redRunExpected(evidence, (commit === null ? null : configAt(commit)) ?? config, commitInfo) }) : []
    if (kind === 'DONE') coveredProblems.push(...e2eRunProblems({ evidence, records, codeOf }), ...batchE2EProblems({ evidence, commit, cfg: () => (commit === null ? null : configAt(commit)) ?? config, records, commitInfo, isAncestor }))
    // Un pendiente de H0 se valida con el cuadrilla.json del commit que escribió la línea y su evidencia (null si no lo
    // tiene o no es válido: el pendiente vale): configurar el comando después no deja en rojo un DONE o CERRADO antiguo.
    // Solo esa regla; el resto, con la configuración de hoy. Una línea sin commitear usa la de hoy, que es la que se
    // commiteará. Solo se lee si hay algún pendiente.
    const pendingConfig = commit !== null && (pendingKeys(evidence).length > 0 || notApplicableKeys(evidence).length > 0 || evidence.e2e?.scope === 'milestone') ? configAt(commit) : config
    let problems = [...checkEvidence(line, evidence, config, { pendingConfig }), ...coveredProblems]
    if (kind === 'ABIERTO' || kind === 'REABIERTO') {
      // ABIERTO solo abre un hito sin líneas anteriores; REABIERTO solo reabre un CERRADO.
      const before = milestoneState(entries.filter(e => e.index < position), label)
      if (before !== (kind === 'ABIERTO' ? null : 'CERRADO')) problems.push(`transición no válida: ${label} ${kind} después de ${before ?? 'ninguna línea'}`)
    }
    if (kind === 'REABIERTO') {
      // Debe reabrir el último cierre de su hito anterior a la línea.
      const closed = entries.findLast(e => e.kind === 'CERRADO' && e.label === label && e.index < position)
      if (!closed || typeof evidence.closedSha !== 'string' || !evidence.closedSha.startsWith(closed.sha)) problems.push(`closedSha no es el del último cierre de ${label}`)
    }
    if (commit === null) {
      // El estado del script justo antes de commitear: exactamente la línea y la evidencia sin commitear.
      if (!sameSet(dirtyPaths, [ESTADO, file])) problems.push(`línea sin commit propio (¿entró en un merge o a mano?): el árbol tampoco tiene exactamente ${ESTADO} y ${file} modificados`)
    } else {
      const info = { ...commitInfo(commit), commit }
      if (problems.length === 0) problems = commitProblems(m.groups, evidence, file, info, changedPaths, commitInfo, isAncestor)
      // La evidencia es la que escribió el commit de su línea, no otra editada después.
      if (readRaw(file) !== evidenceAt(commit, file)) problems.push(`evidencia modificada después del commit de su línea: ${file}`)
      // Solo si el commit de la línea cuelga del merge de la evidencia: así `evidence.sha` es un commit real.
      // `screens` se recalcula en todo DONE cuyo commit no es ancestro del de la primera apertura: lo que entró en la
      // rama después de ella, también desde una rama que salió antes y se mergeó después. Los ancestros de la apertura
      // los escribió un task-done de otra versión (decisión 9). Se decide por commits, no por la posición de la línea.
      if (kind === 'DONE' && openingCommit !== null && !isAncestor(commit, openingCommit) && anchoredAt(kind, label, evidence, info, commitInfo, isAncestor)) {
        problems.push(...screensProblems(evidence, configAt(commit), commitInfo, changedPaths))
      }
    }
    if (problems.length > 0) errors.push(`${line}\n  ${problems.join('\n  ')}`)
  }
  const readEvidenceOf = entry => readEvidence(evidencePath(entry.label, entry.kind, entry.sha.slice(0, 7)))
  const subjectOf = entry => {
    try {
      return commitInfo(readEvidenceOf(entry)?.sha ?? entry.sha).subject
    } catch {
      return null
    }
  }
  // A task merged under an open milestone needs its DONE line (a closed milestone is judged by close-milestone).
  for (const label of openMilestones(entries)) {
    const commit = lineCommit(openingEntry(entries, label).line)
    if (commit === null) continue
    const log = mergesSince(commit).filter(subject => subject.startsWith(`merge: ${label.toLowerCase()} `))
    for (const merge of tasksWithoutDone(allLines.join('\n'), log, config.areas, config.language, subjectOf)) {
      const [, , area, , id] = merge.split(' ')
      errors.push(`${merge} has no DONE line in ${ESTADO}\n  next: node .coordinacion/scripts/task-done.mjs --task "${area.toUpperCase()} TASK ${id.toUpperCase()}" --sha <the merge commit> (HOTFIX instead of TASK for a hotfix; if it entered with task-batch.mjs, add --batch <the commit before the first merge of the batch>..<its last merge>, both in full)`)
    }
  }
  errors.push(...codeAfterCloseProblems({ entries, readEvidence: readEvidenceOf, lineCommit, codePathsBetween }))
  // A red e2e of a task registered covered-by another one is explained once the covering DONE follows it.
  const commitTime = entry => {
    const commit = lineCommit(entry.line)
    return commit === null ? null : Date.parse(commitInfo(commit).time)
  }
  records = withCoveredNotes({ entries, readEvidence: readEvidenceOf, records, commitTime })
  errors.push(...redRunProblems({ entries, readEvidence: readEvidenceOf, codeOf, records }))
  const strict = strictCloseProblems({ entries, readEvidence: readEvidenceOf, lineCommit, configAt, config, codeOf, records, isAncestor, commitExists, testOnlyDiffOf, repeatAt })
  errors.push(...strict.problems)
  return { errors, notes: strict.notes }
}

// Problems of a `covered-by` line: the covering task needs a DONE line whose commit comes after the merge of this task and
// a real green e2e in its evidence (no pending, no chain of covered-by); and the red run named by `e2e.redRun`, if the
// runs memory holds it, is a clean red e2e of the configured command on the code of this merge, before the covering DONE.
function coveredByProblems({ label, position, coveredBy, evidence, entries, commit, lineCommit, commitInfo, isAncestor, readEvidence, records, codeOf, expected }) {
  const covering = coveringEntry(entries, coveredBy, position)
  if (!covering) return [`${label} is covered-by ${coveredBy}, which has no DONE line`]
  const problems = []
  const coveringCommit = lineCommit(covering.line)
  if (coveringCommit !== null && commit !== null && typeof evidence.sha === 'string' && !isAncestor(evidence.sha, coveringCommit)) {
    problems.push(`${label} is covered-by ${coveredBy}, whose DONE is not after the merge of ${label} (${evidence.sha.slice(0, 7)})`)
  }
  const coveringEvidence = readEvidence(evidencePath(covering.label, 'DONE', covering.sha.slice(0, 7)))
  const e2e = coveringEvidence?.e2e
  if (!(e2e && e2e.exitCode === 0 && e2e.pending === undefined && e2e.coveredBy === undefined)) {
    problems.push(`${label} is covered-by ${coveredBy}, which has no real green e2e in its evidence (not pending, not covered itself)`)
  }
  const redRun = evidence.e2e?.redRun
  if (typeof redRun !== 'string') {
    problems.push(`${label} is covered-by ${coveredBy} without the id of the red e2e run it had (e2e.redRun in its evidence)`)
    return problems
  }
  const red = records.find(r => r.id === redRun)
  if (red) {
    let code = null
    try {
      code = codeOf(evidence.sha)
    } catch {}
    // The one time reference, as in task-done: the commit time of the covering DONE (unknown while it is uncommitted).
    const coveringAt = coveringCommit === null ? Number.NaN : Date.parse(commitInfo(coveringCommit).time)
    const before = Number.isNaN(coveringAt) || Date.parse(red.at) < coveringAt
    if (red.kind !== expected.kind || red.ok !== false || red.dirty !== false || red.flaky === true || red.command !== expected.command || (code !== null && red.code !== code) || !before) {
      problems.push(`${label}: redRun ${redRun} in the runs memory is not a clean red ${expected.kind} of ${expected.command} on the code of its merge before the DONE of ${coveredBy}`)
    }
  }
  return problems
}

// The run a `covered-by` task must have had red (as task-done looks for it): for a task written under e2eRules 2 with
// `commands.e2eTask` configured, a run of that command expanded for the merge (kind `e2e-task`); otherwise a run of the
// full `commands.e2e`. `cfg` is the configuration of the commit that wrote the line.
function redRunExpected(evidence, cfg, commitInfo) {
  const full = { kind: 'e2e', command: cfg.commands.e2e }
  if (evidence.e2eRules !== 2 || !cfg.commands.e2eTask || typeof evidence.sha !== 'string') return full
  try {
    const base = commitInfo(evidence.sha).parents[0]
    return { kind: 'e2e-task', command: expandE2ETask(cfg.commands.e2eTask, { base, paths: existingChangedPaths(base, evidence.sha) }) }
  } catch {
    return full
  }
}

// The run recorded as `e2e.runId` of a DONE evidence, if the runs memory holds it, ran on the code of the merge and its
// colour agrees with the stored result. A memory without it (an old project, another machine) says nothing.
function e2eRunProblems({ evidence, records, codeOf }) {
  const id = evidence.e2e?.runId
  const run = typeof id === 'string' ? records.find(r => r.id === id) : undefined
  if (!run || typeof evidence.sha !== 'string') return []
  const problems = []
  // A run of the per-task command never stands for the full e2e, nor the other way round.
  const kind = ['task', 'batch'].includes(evidence.e2e.scope) ? 'e2e-task' : 'e2e'
  // The run of a batch is on the code of its last merge, which holds this one.
  const ranOn = evidence.e2e.scope === 'batch' ? evidence.e2e.tip : evidence.sha
  if (run.kind !== kind) problems.push(`the run ${id} in the runs memory is of kind ${run.kind}, and the evidence needs a ${kind} run`)
  let code = null
  try {
    code = codeOf(ranOn)
  } catch {}
  if (run.dirty === true) problems.push(`the e2e run ${id} in the runs memory ran on a dirty tree, so it proves nothing about the merge`)
  if (run.suspect === true) problems.push(`the e2e run ${id} in the runs memory is marked suspect, so it cannot back the stored result`)
  if (code !== null && run.code !== code) problems.push(`the e2e run ${id} in the runs memory ran on other code than the merge ${String(ranOn).slice(0, 7)}`)
  if (run.ok !== (evidence.e2e.exitCode === 0)) problems.push(`the e2e run ${id} in the runs memory was ${run.ok ? 'green' : 'red'}, but the evidence says exitCode ${evidence.e2e.exitCode}`)
  return problems
}

// An `e2e.scope: 'batch'` holds only if the batch is made of task merges, this one among them, it entered the branch before
// the line, and the run (if the memory has it) is the per-task command for the whole batch.
function batchE2EProblems({ evidence, commit, cfg, records, commitInfo, isAncestor }) {
  const { scope, base, tip, runId } = evidence.e2e ?? {}
  if (scope !== 'batch') return []
  if (![base, tip, evidence.sha].every(sha => /^[0-9a-f]{40}$/.test(sha))) return ['a batch e2e needs the full base and tip of its batch']
  const problems = batchProblems({ base, tip, sha: evidence.sha, commitInfo })
  if (problems.length > 0) return problems
  if (commit !== null && !isAncestor(tip, commit)) return [`the batch tip ${tip.slice(0, 7)} did not enter the branch before this line`]
  const run = records.find(r => r.id === runId)
  const template = run ? cfg().commands.e2eTask : null
  if (!template) return []
  const command = expandE2ETask(template, { base, paths: existingChangedPaths(base, tip) })
  return run.command === command ? [] : [`the run ${runId} is not commands.e2eTask for the batch ${base.slice(0, 7)}..${tip.slice(0, 7)}`]
}

// Líneas de estado.md de antes del marcador.
function aboveLines(markdown, language) {
  const lines = markdown.split('\n')
  const marker = lines.findIndex(l => isMarkerLine(l, language))
  return marker === -1 ? [] : lines.slice(0, marker)
}

// `screens` de un DONE se recalcula con el cuadrilla.json de su commit: el merge (primer padre → merge) toca o no e2eTriggers.
// Sin cuadrilla.json válido en ese commit (línea anterior a cuadrilla) no se recalcula.
function screensProblems(evidence, cfg, commitInfo, changedPaths) {
  if (cfg === null) return []
  const parent = commitInfo(evidence.sha).parents[0]
  if (parent === undefined) return []
  const recomputed = touchesE2E(changedPaths(parent, evidence.sha), cfg.e2eTriggers)
  return recomputed === evidence.screens ? [] : [`screens de la evidencia (${evidence.screens}) no coincide con el merge (${recomputed})`]
}

// Sin `stdio` por defecto, git escribiría sus `fatal:` en la terminal incluso cuando el fallo es esperado.
function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

// Texto de `git show <commit>:<ruta>` sin tocar, o null si no existe en ese commit.
function showAt(commit, file) {
  try {
    return git(['show', `${commit}:${file}`])
  } catch {
    return null
  }
}

// Los .json de `.coordinacion/evidencias` que existen en disco y están en el índice o sin seguimiento.
function evidenceFilesNow(root) {
  const listed = git(['ls-files', '-co', '--exclude-standard', '-z', '--', '.coordinacion/evidencias']).split('\0')
  return listed.filter(f => f.endsWith('.json') && fs.existsSync(path.join(root, f)))
}

// Los .json de evidencias que alguna vez se añadieron en el historial.
function evidenceFilesEver() {
  const added = git(['log', '--diff-filter=A', '--name-only', '-z', '--format=', '--', '.coordinacion/evidencias']).split('\0')
  return [...new Set(added.filter(f => f.endsWith('.json')))]
}

const CONFIG = '.coordinacion/cuadrilla.json'

// Subjects of the first-parent merges since `commit` that are already in the base branch: `task-batch.mjs` runs the check on
// merges that have not entered it yet, and their DONE comes after. Without a local base branch (CI) all of them count.
function mergesInBase(commit, baseBranch) {
  const base = `refs/heads/${baseBranch}`
  const known = git(['for-each-ref', '--format=%(refname)', base]).trim() === base
  const outside = new Set(known ? git(['rev-list', `${base}..HEAD`]).split('\n').filter(Boolean) : [])
  const merges = git(['log', '--first-parent', '--merges', '--format=%H %s', `${commit}..HEAD`]).split('\n').filter(Boolean)
  return merges.filter(line => !outside.has(line.slice(0, line.indexOf(' ')))).map(line => line.slice(line.indexOf(' ') + 1))
}

// What validation will read from git for these entries, in a few processes (`lib/git-batch.mjs`).
function prefetch(entries, readEvidence) {
  const commits = lineCommits(entries.map(e => e.line))
  const written = [...commits.values()].filter(Boolean)
  const files = entries.map(e => ({ commit: commits.get(e.line), file: evidencePath(e.label, e.kind, e.sha.slice(0, 7)) }))
  const merges = files.map(({ file }) => readEvidence(file)?.sha).filter(sha => typeof sha === 'string')
  return {
    commits,
    infos: commitInfos([...written, ...merges]),
    paths: firstParentPaths(merges),
    texts: blobs(files.filter(f => f.commit).flatMap(({ commit, file }) => [`${commit}:${file}`, `${commit}:${CONFIG}`])),
  }
}

function main() {
  const root = git(['rev-parse', '--show-toplevel']).trim()
  if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    console.error('evidence-check: this is a shallow clone, and the evidence is checked against the whole history\nnext: git fetch --unshallow (in GitHub Actions, actions/checkout with fetch-depth: 0)')
    process.exit(2)
  }
  const config = loadConfig(root)
  const markdown = fs.readFileSync(path.join(root, ESTADO), 'utf8')
  const lines = linesAfterMarker(markdown, config.language)
  const { records, invalid } = readRuns(runsFile())
  const readEvidence = file => {
    try {
      return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
    } catch {
      return null
    }
  }
  const batch = prefetch(statusEntries(lines, config.areas), readEvidence)
  const showOnce = (commit, file) => batch.texts.has(`${commit}:${file}`) ? batch.texts.get(`${commit}:${file}`) : showAt(commit, file)
  const { errors, notes } = validateWithNotes({
    config,
    lines,
    allLines: markdown.split('\n'),
    readEvidence,
    lineCommit: line => batch.commits.has(line) ? batch.commits.get(line) : lineCommit(line),
    commitInfo: sha => {
      if (batch.infos.has(sha)) return batch.infos.get(sha)
      const [subject, parents, time] = git(['show', '-s', '--format=%s%n%P%n%cI', sha]).split('\n')
      const files = git(['show', '--name-only', '--format=', sha]).split('\n').filter(Boolean)
      return { subject, files, parents: parents.split(' ').filter(Boolean), time }
    },
    changedPaths: (from, to) => batch.infos.get(to)?.parents[0] === from && batch.paths.has(to) ? batch.paths.get(to) : changedPaths(from, to),
    codePathsBetween,
    isAncestor: ancestry((a, b) => isAncestor(a, b)),
    dirtyPaths: parsePorcelain(git(['status', '--porcelain', '-z', '--untracked-files=all'])),
    evidenceFiles: evidenceFilesNow(root),
    addedEvidenceFiles: evidenceFilesEver(),
    readRaw: file => {
      try {
        return fs.readFileSync(path.join(root, file), 'utf8')
      } catch {
        return null
      }
    },
    evidenceAt: showOnce,
    estadoAt: commit => showAt(commit, ESTADO),
    configAt: commit => {
      try {
        return validateConfig(JSON.parse(showOnce(commit, CONFIG)))
      } catch {
        return null
      }
    },
    codeOf: sha => codeHash(sha),
    testOnlyDiffOf: (base, head, cfg) => testOnlyDiff({ base, head, cfg }),
    repeatAt: sha => repeatTemplatesAt(sha),
    records,
    mergesSince: commit => mergesInBase(commit, config.baseBranch),
    commitExists: sha => {
      try {
        git(['cat-file', '-e', `${sha}^{commit}`])
        return true
      } catch {
        return false
      }
    },
  })
  if (invalid > 0) console.error(`aviso: ${invalid} línea${invalid === 1 ? '' : 's'} de runs.jsonl no se pudo leer y se ignora; mira node .coordinacion/scripts/runs.mjs status`)
  if (errors.length > 0) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
  for (const note of notes) console.log(note)
  console.log(`evidencias: ${lines.filter(l => isStatusCandidate(l, config.areas)).length} líneas comprobadas`)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
