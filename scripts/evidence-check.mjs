// Rechaza un DONE, CERRADO, ABIERTO o REABIERTO de estado.md que no venga con evidencia versionada y con el commit del
// script (task-done, close-milestone, open-milestone o reopen-milestone), según `.coordinacion/cuadrilla.json`. Solo mira las líneas de debajo del marcador de estado.md; lo escrito antes
// queda como histórico.
//
// Uso: node .coordinacion/scripts/evidence-check.mjs
// Salida: «evidencias: N líneas comprobadas» y código 0, o un error por línea y código 1 (también si falta o es
// inválida la configuración: la guarda no puede quedar apagada).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig, validateConfig } from './lib/config.mjs'
import { ESTADO, MARKER, checkEvidence, commitSubject, evidencePath, instant, isCodePath, isStatusCandidate, linesAfterMarker, milestoneState, parsePorcelain, statusEntries, statusLineRegex, touchesE2E } from './lib/evidence.mjs'
import { codeAfterCloseProblems, milestoneOrderProblems, redRunProblems } from './lib/closes.mjs'
import { codeHash, isAncestor, readRuns, runsFile } from './lib/runs.mjs'
import { changedPaths, lineCommit } from './lib/status-commit.mjs'

export { linesAfterMarker } from './lib/evidence.mjs'

function sameSet(a, b) {
  return a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i])
}

export { parsePorcelain } from './lib/evidence.mjs'

// Problemas del commit que introdujo la línea.
function commitProblems({ label, kind }, evidence, evidenceFile, info, changedPaths) {
  const problems = []
  const subject = commitSubject(label, kind)
  if (info.subject !== subject) problems.push(`el asunto del commit es «${info.subject}», no «${subject}»`)
  if (!sameSet(info.files, [ESTADO, evidenceFile])) problems.push(`el commit toca los ficheros ${info.files.join(', ')}; solo debe tocar ${ESTADO} y ${evidenceFile}`)
  if (kind !== 'CERRADO') {
    if (info.parents.length !== 1 || info.parents[0] !== evidence.sha) problems.push(`el único padre del commit debe ser ${evidence.sha}`)
  } else {
    const outside = changedPaths(evidence.sha, info.commit).filter(isCodePath)
    if (outside.length > 0) problems.push(`entre la evidencia y su commit cambió código fuera de .coordinacion/ y docs/: ${outside.join(', ')}`)
  }
  if (instant(evidence.recordedAt, evidence.offset) > new Date(info.time)) problems.push('la línea es posterior a su commit')
  return problems
}

// Devuelve un error por cada línea que no cumple. Todo lo que lee de git y del disco entra por parámetro.
//   config            configuración validada (áreas y comandos).
//   lineCommit(line)  commit que introdujo la línea, o null si aún no está commiteada.
//   commitInfo(sha)   { subject, files, parents, time }
//   changedPaths(a,b) rutas que cambian entre a y b.
//   isAncestor(a,b)   ¿es el commit a ancestro de b? (el orden de las líneas de hito debe seguir el de sus commits).
//   dirtyPaths        rutas modificadas en el árbol (solo se usa para una línea sin commitear).
//   lines, allLines   las líneas de estado.md de debajo del marcador y todas (para las de encima).
//   evidenceFiles     los .json de evidencias que hay hoy; addedEvidenceFiles, los que alguna vez se añadieron.
//   readRaw(f)        texto de la evidencia en disco, o null.
//   evidenceAt(c, f)  texto de la evidencia en el commit c, o null; estadoAt(c), el de estado.md.
//   configAt(c)       cuadrilla.json de ese commit validado, o null (una línea antigua no deja el check en rojo para siempre).
//   codeOf(sha)       `codeHash` del commit; records, la memoria de ejecuciones.
export function validate({
  config,
  lines,
  allLines,
  readEvidence,
  lineCommit: lineCommitOf,
  commitInfo,
  changedPaths,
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
  for (const f of evidenceFiles) if (!evidenceOfLines.has(f)) errors.push(`evidencia sin línea: ${f}`)
  for (const f of addedEvidenceFiles) if (!evidenceFiles.includes(f)) errors.push(`evidencia borrada: ${f}`)
  // Tras la primera apertura no entran líneas de estado nuevas encima del marcador (aflorarían cierres sin evidencia).
  const firstOpening = entries.find(e => e.kind === 'ABIERTO' || e.kind === 'REABIERTO')
  const openingCommit = firstOpening ? lineCommit(firstOpening.line) : null
  const estadoThen = openingCommit === null ? null : estadoAt(openingCommit)
  if (estadoThen !== null) {
    const aboveNow = allLines.slice(0, Math.max(allLines.findIndex(l => l.trim() === MARKER), 0))
    const aboveThen = new Set(aboveLines(estadoThen))
    for (const e of statusEntries(aboveNow, config.areas)) {
      if (!aboveThen.has(e.line)) errors.push(`línea de estado añadida encima del marcador después de la primera apertura: ${e.line}`)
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
    let problems = checkEvidence(line, evidence, config)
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
    const commit = lineCommit(line)
    if (commit === null) {
      // El estado del script justo antes de commitear: exactamente la línea y la evidencia sin commitear.
      if (!sameSet(dirtyPaths, [ESTADO, file])) problems.push(`línea sin commit propio (¿entró en un merge o a mano?): el árbol tampoco tiene exactamente ${ESTADO} y ${file} modificados`)
    } else {
      if (problems.length === 0) problems = commitProblems(m.groups, evidence, file, { ...commitInfo(commit), commit }, changedPaths)
      // La evidencia es la que escribió el commit de su línea, no otra editada después.
      if (readRaw(file) !== evidenceAt(commit, file)) problems.push(`evidencia modificada después del commit de su línea: ${file}`)
      if (kind === 'DONE') problems.push(...screensProblems(evidence, configAt(commit), commitInfo, changedPaths))
    }
    if (problems.length > 0) errors.push(`${line}\n  ${problems.join('\n  ')}`)
  }
  const readEvidenceOf = entry => readEvidence(evidencePath(entry.label, entry.kind, entry.sha.slice(0, 7)))
  const codePathsBetween = (a, b) => changedPaths(a, b).filter(isCodePath)
  errors.push(...codeAfterCloseProblems({ entries, readEvidence: readEvidenceOf, lineCommit, codePathsBetween }))
  errors.push(...redRunProblems({ entries, readEvidence: readEvidenceOf, codeOf, records }))
  return errors
}

// Líneas de estado.md de antes del marcador.
function aboveLines(markdown) {
  const lines = markdown.split('\n')
  const marker = lines.findIndex(l => l.trim() === MARKER)
  return marker === -1 ? [] : lines.slice(0, marker)
}

// `screens` de un DONE se recalcula con el cuadrilla.json de su commit: el merge (primer padre → merge) toca o no e2eTriggers.
// Sin cuadrilla.json válido en ese commit (línea anterior a cuadrilla) no se recalcula.
function screensProblems(evidence, cfg, commitInfo, changedPaths) {
  if (cfg === null) return []
  if (typeof evidence.sha !== 'string' || !/^[0-9a-f]{40}$/.test(evidence.sha)) return ['la evidencia no lleva el sha completo del merge; no se puede recalcular screens']
  const parent = commitInfo(evidence.sha).parents[0]
  if (parent === undefined) return []
  const recomputed = touchesE2E(changedPaths(parent, evidence.sha), cfg.e2eTriggers)
  return recomputed === evidence.screens ? [] : [`screens de la evidencia (${evidence.screens}) no coincide con el merge (${recomputed})`]
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' })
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

function main() {
  const root = git(['rev-parse', '--show-toplevel']).trim()
  const config = loadConfig(root)
  const markdown = fs.readFileSync(path.join(root, ESTADO), 'utf8')
  const lines = linesAfterMarker(markdown)
  const errors = validate({
    config,
    lines,
    allLines: markdown.split('\n'),
    readEvidence: file => {
      try {
        return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
      } catch {
        return null
      }
    },
    lineCommit,
    commitInfo: sha => {
      const [subject, parents, time] = git(['show', '-s', '--format=%s%n%P%n%cI', sha]).split('\n')
      const files = git(['show', '--name-only', '--format=', sha]).split('\n').filter(Boolean)
      return { subject, files, parents: parents.split(' ').filter(Boolean), time }
    },
    changedPaths,
    isAncestor: (a, b) => isAncestor(a, b),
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
    evidenceAt: showAt,
    estadoAt: commit => showAt(commit, ESTADO),
    configAt: commit => {
      try {
        return validateConfig(JSON.parse(showAt(commit, '.coordinacion/cuadrilla.json')))
      } catch {
        return null
      }
    },
    codeOf: sha => codeHash(sha),
    records: readRuns(runsFile()).records,
  })
  if (errors.length > 0) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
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
