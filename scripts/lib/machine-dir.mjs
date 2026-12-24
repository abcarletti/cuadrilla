// `.cuadrilla/`: what cuadrilla leaves on this machine inside the project, never versioned: the task worktrees, and the
// reports and screenshots of the sessions.
import fs from 'node:fs'
import path from 'node:path'

export const MACHINE_DIR = '.cuadrilla'
export const WORKTREES_DIR = `${MACHINE_DIR}/worktrees`
export const REPORTS_DIR = `${MACHINE_DIR}/reports`

// Creates the folder with a `.gitignore` that ignores everything in it, itself included: the main tree stays clean even
// where the project's own `.gitignore` does not name it yet.
export function ensureMachineDir(main) {
  for (const dir of [WORKTREES_DIR, REPORTS_DIR]) fs.mkdirSync(path.join(main, dir), { recursive: true })
  const ignore = path.join(main, MACHINE_DIR, '.gitignore')
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n')
}

// Folders under `.cuadrilla/worktrees/` that are no worktree of the repository: leftovers of one removed by hand.
export function strayWorktreeDirs(main, worktreePaths) {
  const root = path.join(main, WORKTREES_DIR)
  if (!fs.existsSync(root)) return []
  const known = new Set(worktreePaths.map(p => fs.realpathSync(p)))
  return fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(root, e.name)).filter(dir => !known.has(fs.realpathSync(dir)))
}
