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
import { loadConfig } from './lib/config.mjs'
import { ESTADO, checkEvidence, commitSubject, evidencePath, instant, isCodePath, isStatusCandidate, linesAfterMarker, milestoneState, parsePorcelain, statusEntries, statusLineRegex } from './lib/evidence.mjs'
import { milestoneOrderProblems } from './lib/closes.mjs'
import { isAncestor } from './lib/runs.mjs'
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
export function validate({ config, lines, readEvidence, lineCommit: lineCommitOf, commitInfo, changedPaths, isAncestor, dirtyPaths = [] }) {
  const errors = []
  const commits = new Map()
  const lineCommit = line => {
    if (!commits.has(line)) commits.set(line, lineCommitOf(line))
    return commits.get(line)
  }
  const statusLine = statusLineRegex(config.areas)
  const entries = statusEntries(lines, config.areas)
  errors.push(...milestoneOrderProblems({ entries, lineCommit, isAncestor }))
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
    } else if (problems.length === 0) {
      problems = commitProblems(m.groups, evidence, file, { ...commitInfo(commit), commit }, changedPaths)
    }
    if (problems.length > 0) errors.push(`${line}\n  ${problems.join('\n  ')}`)
  }
  return errors
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' })
}

function main() {
  const root = git(['rev-parse', '--show-toplevel']).trim()
  const config = loadConfig(root)
  const lines = linesAfterMarker(fs.readFileSync(path.join(root, ESTADO), 'utf8'))
  const errors = validate({
    config,
    lines,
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
