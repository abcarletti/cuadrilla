// Hooking the cuadrilla guards into a project's git hooks (decision D6). Only the installer uses this module.
//
// A hook that already exists (someone else's core.hooksPath, or a non-sample hook in the hooks folder) gets one marked
// line right after its shebang, before any `exit` or `exec` of its own, and without `exec`, so its own commands keep
// running; without node the line lets the commit through. Only shell hooks (sh, bash, zsh, dash, or no shebang) are
// edited; any other language is refused with a `next:` line. A missing hook is created as `#!/bin/sh` plus that same
// line, never as the template's `exec node …`: the hooks folder may be shared by trees that do not have hook.mjs yet
// (`.git/hooks` while the setup branch is unmerged), and the line lets their commits through. The hook ends up
// executable either way (git ignores a hook that is not); the installer refuses beforehand to enable an existing hook
// someone disabled on purpose.
import fs from 'node:fs'
import path from 'node:path'

export const HOOK_NAMES = ['pre-commit', 'pre-merge-commit']
export const HOOK_MARKER = '# cuadrilla-hook'
const SHELLS = ['sh', 'bash', 'zsh', 'dash']
const HOOK_PATH = '"$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs"'

export function HOOK_LINE(name) {
  if (!HOOK_NAMES.includes(name)) throw new Error(`unknown hook ${JSON.stringify(name)}: use pre-commit or pre-merge-commit`)
  return `[ -f ${HOOK_PATH} ] && command -v node >/dev/null 2>&1 && { node ${HOOK_PATH} ${name} || exit 1; } ${HOOK_MARKER}`
}

// Makes `file` run the cuadrilla guard `name`. Returns 'created', 'inserted' or 'present' (idempotent: a file that
// already carries the marker, or calls hook.mjs as the template does, is left as it is).
export function ensureHookLine(file, name) {
  const line = HOOK_LINE(name)
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    // `exit 0`: without hook.mjs the line's `[ -f ]` fails, and as the last command it would refuse the commit.
    fs.writeFileSync(file, `#!/bin/sh\n${line}\nexit 0\n`, { mode: 0o755 })
    fs.chmodSync(file, 0o755)
    return 'created'
  }
  const text = fs.readFileSync(file, 'utf8')
  if (text.includes(HOOK_MARKER) || text.includes('.coordinacion/scripts/hook.mjs')) {
    makeExecutable(file)
    return 'present'
  }
  const shell = shebangShell(text)
  if (shell === false) {
    throw new Error(`${file} is not a shell script (${text.split('\n')[0]}); cuadrilla only edits sh, bash, zsh and dash hooks\nnext: add this line by hand to your hook manager for ${name}: node "$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs" ${name}`)
  }
  const updated = text.startsWith('#!') ? text.replace(/^([^\n]*)(\n|$)/, (_, shebang) => `${shebang}\n${line}\n`) : `${line}\n${text}`
  fs.writeFileSync(file, updated)
  makeExecutable(file)
  return 'inserted'
}

function makeExecutable(file) {
  fs.chmodSync(file, fs.statSync(file).mode | 0o111)
}

// The shell of a `#!` line (also through `env`), null without a shebang, false for anything that is not a known shell.
export function shebangShell(text) {
  if (!text.startsWith('#!')) return null
  const words = text.split('\n')[0].slice(2).trim().split(/\s+/)
  let program = path.basename(words[0] ?? '')
  if (program === 'env') program = path.basename(words.slice(1).find(w => !w.startsWith('-')) ?? '')
  return SHELLS.includes(program) ? program : false
}

// Versioned folders that projects use for their own hooks.
export const VERSIONED_HOOK_DIRS = ['.githooks', 'githooks', '.hooks']

// The versioned hooks folders of `top` that hold a pre-commit or pre-merge-commit but are not `core.hooksPath`
// (`hooksPath` as git config gives it, '' when unset): their hooks do not run.
export function unusedHookFolders(top, hooksPath) {
  const active = hooksPath ? path.resolve(top, hooksPath) : null
  return VERSIONED_HOOK_DIRS.filter(dir => path.resolve(top, dir) !== active && HOOK_NAMES.some(name => fs.existsSync(path.join(top, dir, name))))
}
