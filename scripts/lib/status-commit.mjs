// Lo que comparten open-milestone, reopen-milestone y evidence-check: el árbol principal, la rama y la limpieza,
// las líneas de estado.md, la evidencia de una línea y el commit propio que escribe línea y evidencia.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { checkEvidence, evidencePath, insertStatusLine, linesAfterMarker, statusEntries } from './evidence.mjs'

const ESTADO = '.coordinacion/estado.md'

export function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

export function fail(code, message) {
  console.error(message)
  process.exit(code)
}

// Raíz del árbol de trabajo actual; sale con 2 si no es el árbol principal.
export function mainTreeTop(name) {
  const top = git('rev-parse', '--show-toplevel')
  const mainTree = git('worktree', 'list', '--porcelain').split('\n')[0].replace(/^worktree /, '')
  if (fs.realpathSync(top) !== fs.realpathSync(mainTree)) fail(2, `${name}: se ejecuta en el árbol principal (${mainTree}), no en ${top}`)
  return top
}

export function requireClean(name) {
  if (git('status', '--porcelain') !== '') fail(2, `${name}: el árbol no está limpio`)
}

// Sale con 2 si la rama actual no es `baseBranch` (tampoco vale un HEAD desacoplado).
export function requireBaseBranch(config, name) {
  let branch = null
  try {
    branch = git('symbolic-ref', '--quiet', '--short', 'HEAD')
  } catch {}
  if (branch !== config.baseBranch) fail(2, `${name}: se ejecuta en la rama base «${config.baseBranch}», no en ${branch === null ? 'un HEAD desacoplado' : `«${branch}»`}`)
}

// Las líneas de estado bien formadas de debajo del marcador, en orden. Sin marcador sale con 2.
export function readEntries(top, config) {
  try {
    return statusEntries(linesAfterMarker(fs.readFileSync(path.join(top, ESTADO), 'utf8')), config.areas)
  } catch (error) {
    return fail(2, error.code === 'ENOENT' ? `falta ${ESTADO}` : error.message)
  }
}

// Commit que introdujo la línea (el más antiguo que la toca), o null si aún no está commiteada.
export function lineCommit(line) {
  const hashes = git('log', '--format=%H', '-S', line, '--', ESTADO).split('\n').filter(Boolean)
  return hashes.length === 0 ? null : hashes[hashes.length - 1]
}

// La evidencia de una línea de estado, o null si falta o no es JSON.
export function readEvidenceOf(top, entry) {
  try {
    return JSON.parse(fs.readFileSync(path.join(top, evidencePath(entry.label, entry.kind, entry.sha.slice(0, 7))), 'utf8'))
  } catch {
    return null
  }
}

// Escribe la línea en estado.md y su evidencia, y las commitea solas. Antes aplica las reglas de `checkEvidence`:
// si fallan sale con 1 sin escribir nada.
export function writeStatusCommit({ top, config, line, evidenceFile, evidence, subject }) {
  const problems = checkEvidence(line, evidence, config)
  if (problems.length > 0) fail(1, `la evidencia no cumple las reglas; no se escribe nada:\n  ${problems.join('\n  ')}`)
  process.chdir(top)
  const updated = insertStatusLine(fs.readFileSync(ESTADO, 'utf8'), line)
  fs.mkdirSync(path.dirname(evidenceFile), { recursive: true })
  fs.writeFileSync(evidenceFile, JSON.stringify(evidence) + '\n')
  fs.writeFileSync(ESTADO, updated)
  git('add', evidenceFile, ESTADO)
  git('commit', '-m', subject, '--', ESTADO, evidenceFile)
}
