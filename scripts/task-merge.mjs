// Cierre de una tarea revisada en una sola orden: merge `--no-ff` de su rama con el asunto que exige `task-done`,
// borrado del worktree y de la rama, y registro con `task-done`. Ahorra al coordinador cuatro o cinco llamadas por
// tarea, cada una con todo su contexto releído.
//
// Uso: node .coordinacion/scripts/task-merge.mjs --task "BACKEND TASK B9" --milestone H2 --branch feat/h2-export \
//        --title "add the invoice export"
//   (en el árbol principal, limpio y en la rama base; la rama ya revisada, con la base integrada y el check en verde)
//
// Pasos (se para en el primero que falla):
//   1. Argumentos: tarea /^(<ÁREA>) (TASK|HOTFIX) [A-Za-z0-9-]+$/ con el área en config.areas, hito /^H[0-9][A-Za-z0-9-]*$/,
//      rama existente y distinta de la base, título sin saltos de línea.
//   2. Rama base, árbol principal y limpio; el worktree de la rama (si lo hay) también limpio.
//   3. `git merge --no-ff <rama> -m "merge: <hito> <área> task <id> <título>"` (todo en minúsculas salvo el título;
//      `hotfix` para un HOTFIX). Si hay conflicto, `git merge --abort` y sale con 1 sin tocar nada más.
//   4. `git worktree remove <ruta>` y `git branch -d <rama>`.
//   5. `task-done.mjs --task <tarea>`, con su salida y su código de salida.
// Códigos de salida: 0 bien, 1 conflicto en el merge o un fallo de task-done, 2 uso, configuración, rama, árbol
// equivocado o sucio; si task-done sale con otro código, el suyo.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { requireBaseBranch } from './lib/status-commit.mjs'

const USAGE = 'uso: task-merge.mjs --task "BACKEND TASK B9" --milestone H2 --branch <rama> --title "<título>"'

// Asunto del merge: `merge: h2 backend task b9 add the invoice export`. El título conserva sus mayúsculas.
export function mergeSubject({ task, milestone, title }) {
  return `merge: ${milestone.toLowerCase()} ${task.toLowerCase()} ${title.trim()}`
}

export function parseArgs(argv) {
  const keys = ['--task', '--milestone', '--branch', '--title']
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!keys.includes(argv[i]) || argv[i + 1] === undefined || argv[i] in args) return null
    args[argv[i]] = argv[i + 1]
  }
  if (keys.some(k => !(k in args))) return null
  const parsed = { task: args['--task'], milestone: args['--milestone'], branch: args['--branch'], title: args['--title'] }
  if (!/^[A-Z0-9-]+ (TASK|HOTFIX) [A-Za-z0-9-]+$/.test(parsed.task)) return null
  if (!/^H[0-9][A-Za-z0-9-]*$/.test(parsed.milestone)) return null
  if (parsed.title.trim() === '' || /[\r\n]/.test(parsed.title)) return null
  if (parsed.branch.startsWith('-')) return null
  return parsed
}

function fail(code, message) {
  console.error(message)
  process.exit(code)
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

function gitOk(...args) {
  return spawnSync('git', args, { encoding: 'utf8' }).status === 0
}

// Ruta del worktree que tiene la rama sacada, o null.
function worktreeOf(branch) {
  let current = null
  for (const line of git('worktree', 'list', '--porcelain').split('\n')) {
    if (line.startsWith('worktree ')) current = line.slice('worktree '.length)
    if (line === `branch refs/heads/${branch}`) return current
  }
  return null
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args) fail(2, USAGE)
  const { task, milestone, branch, title } = args

  const top = git('rev-parse', '--show-toplevel')
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `task-merge: ${error.message}`)
  }
  requireBaseBranch(config, 'task-merge')
  const area = task.split(' ')[0]
  if (!config.areas.includes(area)) fail(2, `task-merge: el área «${area}» no está en config.areas (${config.areas.join(', ')})`)
  const mainTree = git('worktree', 'list', '--porcelain').split('\n')[0].replace(/^worktree /, '')
  if (fs.realpathSync(top) !== fs.realpathSync(mainTree)) fail(2, `task-merge: se ejecuta en el árbol principal (${mainTree}), no en ${top}`)
  if (git('status', '--porcelain') !== '') fail(2, 'task-merge: el árbol principal no está limpio')
  if (branch === config.baseBranch) fail(2, `task-merge: «${branch}» es la rama base`)
  if (!gitOk('show-ref', '--verify', '--quiet', `refs/heads/${branch}`)) fail(2, `task-merge: no existe la rama «${branch}»`)
  const worktree = worktreeOf(branch)
  if (worktree && git('-C', worktree, 'status', '--porcelain') !== '') fail(2, `task-merge: el worktree ${worktree} no está limpio`)

  const subject = mergeSubject({ task, milestone, title })
  const merge = spawnSync('git', ['merge', '--no-ff', branch, '-m', subject], { encoding: 'utf8' })
  if (merge.status !== 0) {
    gitOk('merge', '--abort')
    fail(1, `task-merge: el merge de «${branch}» falló y se ha abortado; integra la rama base en el worktree y repite el check:\n${merge.stdout}${merge.stderr}`)
  }
  console.log(`task-merge: ${subject}`)

  if (worktree) git('worktree', 'remove', worktree)
  git('branch', '-d', branch)
  console.log(`task-merge: borrados ${worktree ? `el worktree ${worktree} y ` : ''}la rama ${branch}`)

  const taskDone = path.join(path.dirname(fileURLToPath(import.meta.url)), 'task-done.mjs')
  const done = spawnSync(process.execPath, [taskDone, '--task', task], { stdio: 'inherit' })
  process.exit(done.status ?? 1)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
