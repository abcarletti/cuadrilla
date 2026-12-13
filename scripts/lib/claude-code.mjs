// What cuadrilla knows about Claude Code as the lead's tool: the project's permission list for unattended sessions
// and the folder trust Claude Code keeps per user. Only the installer and doctor use this module (INSTALL_ONLY).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const SETTINGS_FILE = '.claude/settings.json'

// Denied to every session of the project (the handover's list); the rest is left to `--permission-mode auto`.
export const DENY = ['Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(sudo:*)', 'Bash(docker system prune:*)', 'Bash(docker volume prune:*)']

// The project's settings, or {} if the file does not exist. Throws on a file that is not a JSON object.
export function readSettings(projectDir) {
  const file = path.join(projectDir, SETTINGS_FILE)
  if (!fs.existsSync(file)) return {}
  let settings
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${SETTINGS_FILE} is not valid JSON: ${error.message}`)
  }
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) throw new Error(`${SETTINGS_FILE} must be a JSON object`)
  return settings
}

// Adds the rules of DENY missing from `permissions.deny`, keeping every other key and rule. Does not mutate `settings`.
export function addDenyRules(settings) {
  const out = structuredClone(settings)
  if (out.permissions === undefined) out.permissions = {}
  if (out.permissions === null || typeof out.permissions !== 'object' || Array.isArray(out.permissions)) throw new Error(`${SETTINGS_FILE}: permissions must be an object`)
  const deny = out.permissions.deny ?? []
  if (!Array.isArray(deny)) throw new Error(`${SETTINGS_FILE}: permissions.deny must be a list`)
  const added = DENY.filter(rule => !deny.includes(rule))
  out.permissions.deny = [...deny, ...added]
  return { settings: out, added }
}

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
