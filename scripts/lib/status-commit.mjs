// Lo que comparten open-milestone, reopen-milestone, close-milestone y evidence-check: el árbol principal, la rama y la
// limpieza, las líneas de estado.md, la evidencia de una línea y el commit propio que escribe línea y evidencia.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from './config.mjs'
import { milestoneOrderProblems } from './closes.mjs'
import { ESTADO, LOCK_FILE, checkEvidence, evidencePath, insertStatusLine, isCodePath, linesAfterMarker, openMilestones, stamp, statusEntries } from './evidence.mjs'
import { hooksDirOf, installerChange } from './installer-commit.mjs'
import { isAncestor } from './runs.mjs'

export function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

export function fail(code, message) {
  console.error(message)
  process.exit(code)
}

// Rutas que cambian entre dos commits. `-z` evita que git entrecomille los nombres con tildes y `--no-renames` lista las
// dos rutas de un movimiento: mover código a `docs/` también es cambiar código.
export function changedPaths(from, to) {
  return git('diff', '--name-only', '-z', '--no-renames', '--ignore-submodules=none', from, to).split('\0').filter(Boolean)
}

// The paths changed between two commits that still exist in `to` (no deletions): what `{files}` of `commands.e2eTask`
// expands to. `changedPaths` keeps the deleted ones, which `screens` needs.
export function existingChangedPaths(from, to) {
  return git('diff', '--name-only', '-z', '--no-renames', '--ignore-submodules=none', '--diff-filter=d', from, to).split('\0').filter(Boolean)
}

// The code paths (everything outside `.coordinacion/` and `docs/`) that change between two commits, leaving out those
// that only the installer's commits change (D11, `installer-commit.mjs`): a commit, merges included (against their
// first parent), whose diff is exactly the installer's.
export function codePathsBetween(from, to) {
  const paths = changedPaths(from, to).filter(isCodePath)
  if (paths.length === 0) return paths
  const touched = new Set()
  const hooksDir = hooksDirOf(git('rev-parse', '--show-toplevel'), gitOrNull('config', '--get', 'core.hooksPath')?.trim())
  for (const commit of git('rev-list', `${from}..${to}`).split('\n').filter(Boolean)) {
    const [, parent] = git('rev-list', '--parents', '-n', '1', commit).split(' ')
    const changed = parent ? changedPaths(parent, commit) : git('ls-tree', '-r', '-z', '--name-only', commit).split('\0').filter(Boolean)
    const code = changed.filter(isCodePath)
    if (code.length === 0) continue
    const diffOf = p => gitOrNull('diff', '--no-renames', '-U0', parent, commit, '--', p)
    const contentOf = p => ({ before: gitOrNull('show', `${parent}:${p}`), after: gitOrNull('show', `${commit}:${p}`) })
    if (parent && changed.includes(LOCK_FILE) && installerChange({ paths: changed, hooksDir, diffOf, contentOf })) continue
    for (const p of code) touched.add(p)
  }
  return paths.filter(p => touched.has(p))
}

function gitOrNull(...args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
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
    return statusEntries(linesAfterMarker(fs.readFileSync(path.join(top, ESTADO), 'utf8'), config.language), config.areas)
  } catch (error) {
    return fail(2, error.code === 'ENOENT' ? `falta ${ESTADO}` : error.message)
  }
}

// Commit que introdujo la línea (el más antiguo que la toca), o null si aún no está commiteada.
export function lineCommit(line) {
  const hashes = git('log', '--format=%H', '-S', line, '--', ESTADO).split('\n').filter(Boolean)
  return hashes.length === 0 ? null : hashes[hashes.length - 1]
}

// Commit time (ms) of the commit that introduced the status line of `entry`, or null if it is not committed yet.
export function lineCommitTime(entry) {
  const commit = lineCommit(entry.line)
  return commit === null ? null : Date.parse(git('show', '-s', '--format=%cI', commit))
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
// si fallan sale con 1 sin escribir nada. Si falla el commit (un hook, por ejemplo) deshace lo escrito y sale con 1.
export function writeStatusCommit({ top, config, line, evidenceFile, evidence, subject }) {
  const problems = checkEvidence(line, evidence, config)
  if (problems.length > 0) fail(1, `la evidencia no cumple las reglas; no se escribe nada:\n  ${problems.join('\n  ')}`)
  process.chdir(top)
  const updated = insertStatusLine(fs.readFileSync(ESTADO, 'utf8'), line, config.language)
  const evidenceExisted = fs.existsSync(evidenceFile)
  try {
    fs.mkdirSync(path.dirname(evidenceFile), { recursive: true })
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence) + '\n')
    fs.writeFileSync(ESTADO, updated)
    git('add', evidenceFile, ESTADO)
    git('commit', '-m', subject, '--', ESTADO, evidenceFile)
  } catch (error) {
    // Deshacer solo lo que escribió el script: estado.md vuelve a HEAD y la evidencia, nueva, se borra.
    for (const args of [
      ['restore', '--staged', '--worktree', '--', ESTADO],
      ...(evidenceExisted ? [['restore', '--staged', '--worktree', '--', evidenceFile]] : [['rm', '-q', '--cached', '--ignore-unmatch', '--', evidenceFile]]),
    ]) {
      try {
        git(...args)
      } catch {}
    }
    if (!evidenceExisted) fs.rmSync(evidenceFile, { force: true })
    const evidenceDir = path.dirname(evidenceFile)
    try {
      fs.rmdirSync(evidenceDir)
    } catch {}
    fail(1, `no se pudo crear el commit «${subject}»; se deshacen estado.md y la evidencia: ${String(error.message).split('\n')[0]}`)
  }
}

// Preámbulo de los scripts de hito (open, reopen y close): `--milestone <HITO>` como único argumento, árbol principal
// (se hace `chdir` a él), configuración válida, árbol limpio, rama base y líneas de estado. Sale con 2 si algo no
// cuadra. Devuelve `{ milestone, top, config, entries }`.
export function startMilestoneScript(name, argv) {
  if (argv.length !== 2 || argv[0] !== '--milestone') fail(2, `uso: ${name}.mjs --milestone <HITO>`)
  const milestone = argv[1]
  if (!/^H\d+[A-Z]?$/.test(milestone)) fail(2, `${name}: «${milestone}» no es un hito válido (H2C, H3…)`)
  const top = mainTreeTop(name)
  process.chdir(top)
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `${name}: ${error.message}`)
  }
  requireClean(name)
  requireBaseBranch(config, name)
  return { milestone, top, config, entries: readEntries(top, config) }
}

// Sale con 1 si las líneas de hito no siguen el orden de sus commits (decisión 13).
export function requireMilestoneOrder(name, entries) {
  const disorder = milestoneOrderProblems({ entries, lineCommit, isAncestor: (a, b) => isAncestor(a, b) })
  if (disorder.length > 0) fail(1, `${name}: las líneas de hito no siguen el orden de sus commits; no se escribe nada:\n${disorder.join('\n')}`)
}

// Final de los scripts de hito: escribe `<HITO> <kind>[ nota] <hora> <sha7>` y su evidencia en un commit propio y lo
// cuenta. `sha` es HEAD si no se da; `evidenceOf({ sha, recordedAt, offset })` construye la evidencia con la hora real.
// Devuelve `{ line, evidenceFile }`.
export function writeMilestoneLine({ name, top, config, milestone, kind, sha = git('rev-parse', 'HEAD'), note = '', evidenceOf, subject }) {
  const { recordedAt, offset } = stamp()
  const line = `${milestone} ${kind}${note} ${recordedAt} ${sha.slice(0, 7)}`
  const evidenceFile = evidencePath(milestone, kind, sha.slice(0, 7))
  writeStatusCommit({ top, config, line, evidenceFile, evidence: evidenceOf({ sha, recordedAt, offset }), subject })
  console.log(`${name}: ${line} (${evidenceFile})`)
  return { line, evidenceFile }
}

// Avisa en una línea de los hitos que siguen abiertos (menos `except`).
export function printOtherOpenMilestones(name, entries, except = null) {
  const others = openMilestones(entries).filter(label => label !== except)
  if (others.length > 0) console.log(`${name}: otros hitos abiertos: ${others.join(', ')}`)
}
