// Rechaza un DONE o un CERRADO de estado.md que no venga con evidencia versionada y con el commit del script
// (task-done o close-milestone), según `.coordinacion/cuadrilla.json`. Solo mira las líneas de debajo del marcador de estado.md; lo escrito antes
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
import { COMMIT_SUBJECT, MARKER, checkEvidence, evidencePath, instant, isStatusCandidate, statusLineRegex } from './lib/evidence.mjs'

const ESTADO = '.coordinacion/estado.md'

// Líneas de estado.md que hay debajo del marcador. Sin marcador es un error: la guarda no puede quedar apagada.
export function linesAfterMarker(markdown) {
  const lines = markdown.split('\n')
  const marker = lines.findIndex(l => l.trim() === MARKER)
  if (marker === -1) throw new Error(`${ESTADO} no contiene el marcador ${MARKER}`)
  return lines.slice(marker + 1)
}

function sameSet(a, b) {
  return a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i])
}

// Rutas de `git status --porcelain -z`: «XY ruta\0»; en renombrados y copias sigue un campo aparte con la ruta antigua.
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

// Problemas del commit que introdujo la línea.
function commitProblems({ label, kind }, evidence, evidenceFile, info, changedPaths) {
  const problems = []
  const subject = kind === 'DONE' ? COMMIT_SUBJECT.task(label) : COMMIT_SUBJECT.milestone(label)
  if (info.subject !== subject) problems.push(`el asunto del commit es «${info.subject}», no «${subject}»`)
  if (!sameSet(info.files, [ESTADO, evidenceFile])) problems.push(`el commit toca los ficheros ${info.files.join(', ')}; solo debe tocar ${ESTADO} y ${evidenceFile}`)
  if (kind === 'DONE') {
    if (info.parents.length !== 1 || info.parents[0] !== evidence.sha) problems.push(`el único padre del commit debe ser ${evidence.sha}`)
  } else {
    const outside = changedPaths(evidence.sha, info.commit).filter(p => !p.startsWith('.coordinacion/') && !p.startsWith('docs/'))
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
//   dirtyPaths        rutas modificadas en el árbol (solo se usa para una línea sin commitear).
export function validate({ config, lines, readEvidence, lineCommit, commitInfo, changedPaths, dirtyPaths = [] }) {
  const errors = []
  const statusLine = statusLineRegex(config.areas)
  for (const line of lines) {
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
    lineCommit: line => {
      const hashes = git(['log', '--format=%H', '-S', line, '--', ESTADO]).split('\n').filter(Boolean)
      return hashes.length === 0 ? null : hashes[hashes.length - 1]
    },
    commitInfo: sha => {
      const [subject, parents, time] = git(['show', '-s', '--format=%s%n%P%n%cI', sha]).split('\n')
      const files = git(['show', '--name-only', '--format=', sha]).split('\n').filter(Boolean)
      return { subject, files, parents: parents.split(' ').filter(Boolean), time }
    },
    changedPaths: (from, to) => git(['diff', '--name-only', from, to]).split('\n').filter(Boolean),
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
