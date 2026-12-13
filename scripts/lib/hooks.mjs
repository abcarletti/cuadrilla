// Hooking the cuadrilla guards into a project's git hooks (decision D6). Only the installer uses this module.
//
// A hook that already exists (someone else's core.hooksPath, or a non-sample hook in the hooks folder) gets one marked
// line right after its shebang, before any `exit` or `exec` of its own, and without `exec`, so its own commands keep
// running. A missing hook is created from `templates/hooks/<name>`.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const HOOK_NAMES = ['pre-commit', 'pre-merge-commit']
export const HOOK_MARKER = '# cuadrilla-hook'
const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'hooks')
const HOOK_PATH = '"$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs"'

export function HOOK_LINE(name) {
  if (!HOOK_NAMES.includes(name)) throw new Error(`unknown hook ${JSON.stringify(name)}: use pre-commit or pre-merge-commit`)
  return `[ -f ${HOOK_PATH} ] && { node ${HOOK_PATH} ${name} || exit 1; } ${HOOK_MARKER}`
}

// Makes `file` run the cuadrilla guard `name`. Returns 'created', 'inserted' or 'present' (idempotent: a file that
// already carries the marker, or calls hook.mjs as the template does, is left as it is).
export function ensureHookLine(file, name) {
  const line = HOOK_LINE(name)
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.copyFileSync(path.join(TEMPLATES, name), file)
    fs.chmodSync(file, 0o755)
    return 'created'
  }
  const text = fs.readFileSync(file, 'utf8')
  if (text.includes(HOOK_MARKER) || text.includes('.coordinacion/scripts/hook.mjs')) return 'present'
  const updated = text.startsWith('#!') ? text.replace(/^([^\n]*)(\n|$)/, (_, shebang) => `${shebang}\n${line}\n`) : `${line}\n${text}`
  fs.writeFileSync(file, updated)
  return 'inserted'
}
