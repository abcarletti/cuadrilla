// What cuadrilla knows about Claude Code as the lead's tool: the folder trust it keeps per user. Only doctor uses this
// module (INSTALL_ONLY). The denials of a Claude Code executor live in its command (`executors-known.mjs`, D10).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const userConfigPath = (home = os.homedir()) => path.join(home, '.claude.json')

// Has the owner accepted Claude Code's trust dialog for `dir` or one of its parents? null when the user config is
// missing or unreadable (nothing can be said).
export function isTrusted(dir, home = os.homedir()) {
  let projects
  try {
    projects = JSON.parse(fs.readFileSync(userConfigPath(home), 'utf8')).projects ?? {}
  } catch {
    return null
  }
  for (let current = path.resolve(dir); ; current = path.dirname(current)) {
    if (projects[current]?.hasTrustDialogAccepted === true) return true
    if (path.dirname(current) === current) return false
  }
}
