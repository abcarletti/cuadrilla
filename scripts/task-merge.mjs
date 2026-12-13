// Deprecated alias of task-close.mjs, kept for one release cycle (decision D7): same arguments; it warns on stderr
// and delegates, exiting with the code of task-close.
//
// Usage: node .coordinacion/scripts/task-merge.mjs --task "BACKEND TASK B9" --milestone H2 --branch <branch> \
//          --title "<title>" [--dry-run]
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export { mergeSubject, parseArgs } from './lib/merge.mjs'

const SIGNAL_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 }

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.error('task-merge.mjs is deprecated; use task-close.mjs')
  const close = path.join(path.dirname(fileURLToPath(import.meta.url)), 'task-close.mjs')
  const r = spawnSync(process.execPath, [close, ...process.argv.slice(2)], { stdio: 'inherit' })
  process.exit(r.status ?? SIGNAL_CODES[r.signal] ?? 1)
}
