// Guarda de limpieza: falla si quedan worktrees o ramas locales que no estén permitidos. Se permiten la rama base
// (`baseBranch` de `.coordinacion/cuadrilla.json`, `main` si falta), las ramas de `keepBranches` (nombre exacto o
// prefijo terminado en `*`) con sus worktrees, y los worktrees de `--allow`. A folder of `.cuadrilla/worktrees/` that is
// no worktree is a leftover too. NUNCA borra nada: solo informa.
//
// Uso: node .coordinacion/scripts/clean-check.mjs [--allow <ruta>]...
// Sin sobrantes imprime `limpio` y sale con 0; si los hay, imprime uno por línea y sale con 1; 2 si el uso o la
// configuración son incorrectos. Una rama con checkout en un worktree permitido también queda permitida.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONFIG_FILE, loadConfig } from './lib/config.mjs'
import { strayWorktreeDirs } from './lib/machine-dir.mjs'

// ¿`branch` está en `keepBranches`? Cada entrada es un nombre exacto o un prefijo terminado en `*`.
export function isKept(branch, keepBranches) {
  return keepBranches.some(k => (k.endsWith('*') ? branch.startsWith(k.slice(0, -1)) : branch === k))
}

// → string[] con una línea por hallazgo; vacío si todo está limpio.
//   worktrees: { path, branch }[] (el primero es el árbol principal); branches: ramas locales; allow: rutas permitidas;
//   baseBranch y keepBranches: los de la configuración.
export function findOrphans({ mainPath, worktrees, branches, allow, baseBranch, keepBranches }) {
  const main = path.resolve(mainPath)
  const allowed = allow.map(p => path.resolve(p))
  const okBranches = new Set([baseBranch])
  const ok = b => okBranches.has(b) || isKept(b, keepBranches)
  const out = []

  for (const w of worktrees) {
    const p = path.resolve(w.path)
    if (p === main) continue
    if (allowed.includes(p)) {
      if (w.branch) okBranches.add(w.branch)
      continue
    }
    if (w.branch && isKept(w.branch, keepBranches)) continue
    out.push(`worktree huérfano: ${w.path}`)
  }

  const orphanBranches = new Set()
  for (const b of [...worktrees.map(w => w.branch), ...branches]) {
    if (b && !ok(b)) orphanBranches.add(b)
  }
  for (const b of orphanBranches) out.push(`rama huérfana: ${b}`)
  return out
}

const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const git = (...args) => gitIn(undefined, ...args)

// Worktrees del repositorio de `cwd` (el directorio actual por defecto): { path, branch }[], el primero es el árbol
// principal. Se omite el que git marca como `prunable` (o cuyo directorio ya no existe): se borró a mano sin
// `git worktree remove` y ya no hay nada vivo que vigilar; su rama, si queda, la sigue listando `for-each-ref`.
export function listWorktrees(cwd = process.cwd()) {
  const list = []
  for (const block of gitIn(cwd, 'worktree', 'list', '--porcelain').split('\n\n')) {
    let wtPath = null
    let branch = null
    let prunable = false
    for (const line of block.split('\n')) {
      if (line.startsWith('worktree ')) wtPath = line.slice('worktree '.length)
      else if (line.startsWith('branch ')) branch = line.slice('branch '.length).replace(/^refs\/heads\//, '')
      else if (line === 'prunable' || line.startsWith('prunable ')) prunable = true
    }
    if (wtPath && !prunable && fs.existsSync(wtPath)) list.push({ path: wtPath, branch })
  }
  return list
}

function parseArgs(argv) {
  const allow = []
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1]
    if (argv[i] !== '--allow') throw new Error(`argumento desconocido: ${argv[i]}`)
    if (value === undefined) throw new Error(`falta el valor de ${argv[i]}`)
    allow.push(value)
  }
  return { allow }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { allow } = parseArgs(process.argv.slice(2))
    const worktrees = listWorktrees()
    const mainPath = worktrees[0].path
    // Sin `cuadrilla.json` (proyecto sin cuadrilla) valen los valores por defecto.
    const { baseBranch, keepBranches } = fs.existsSync(path.join(mainPath, CONFIG_FILE))
      ? loadConfig(mainPath)
      : { baseBranch: 'main', keepBranches: [] }
    const orphans = findOrphans({
      mainPath,
      worktrees,
      branches: git('for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads').split('\n').filter(Boolean),
      allow,
      baseBranch,
      keepBranches,
    })
    orphans.push(...strayWorktreeDirs(mainPath, worktrees.map(w => w.path)).map(dir => `carpeta huérfana: ${dir}`))
    if (orphans.length === 0) {
      console.log('limpio')
    } else {
      console.log(orphans.join('\n'))
      process.exitCode = 1
    }
  } catch (error) {
    console.error(`clean-check: ${error.message}`)
    process.exitCode = 2
  }
}
