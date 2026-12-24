// Which change is the installer's own (decision D11), so that the commit of an update is neither code after a close
// nor code outside a milestone. It is judged on a set of paths fixed here and on the exact lines of each diff; the
// lock's `managed` list is never trusted, since anyone may write it in the same commit.
//
// An installer change modifies `.coordinacion/cuadrilla-lock.json`, and every other code path it touches is either
// `.gitignore` with only added lines from GITIGNORE_ENTRIES, or a hook of HOOK_NAMES in the project's hooks folder
// (`core.hooksPath` inside the project) with only the added HOOK_LINE of that hook, or created with exactly what the
// installer creates (`#!/bin/sh` and that line, executable), or `AGENTS.md` at the root with only the method block
// added (`agents-md.mjs`, in either language), or `opencode.json` at the root whose content is exactly `projectPatch` of
// what was there (`opencode.mjs`). No deletions, no mode changes, no other lines. The merge guard still treats those
// paths as code.
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { METHOD_TEXT, ensureMethodBlock } from './agents-md.mjs'
import { LOCK_FILE, isCodePath } from './evidence.mjs'
import { projectPatch } from './opencode.mjs'

export { LOCK_FILE }

export const HOOK_NAMES = ['pre-commit', 'pre-merge-commit']
export const HOOK_MARKER = '# cuadrilla-hook'
const HOOK_PATH = '"$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs"'

export function HOOK_LINE(name) {
  if (!HOOK_NAMES.includes(name)) throw new Error(`unknown hook ${JSON.stringify(name)}: use pre-commit or pre-merge-commit`)
  // The if-form returns 0 when it skips (no hook.mjs or no node), so the line may be the last one of the hook.
  return `if [ -f ${HOOK_PATH} ] && command -v node >/dev/null 2>&1; then node ${HOOK_PATH} ${name} || exit 1; fi ${HOOK_MARKER}`
}

// Machine state that is never versioned (D4): what the installer adds to `.gitignore`.
export const GITIGNORE_ENTRIES = ['.coordinacion/asignaciones.jsonl', '.coordinacion/ATENCION.md', '.coordinacion/encargos/', '.cuadrilla/']

// The hooks folder of `core.hooksPath` (`hooksPath` as git config gives it) relative to the project root `top`, in
// POSIX form; null when it is unset or outside the project.
export function hooksDirOf(top, hooksPath) {
  if (!hooksPath) return null
  const rel = path.relative(top, path.resolve(top, hooksPath))
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null
  return rel.split(path.sep).join('/')
}

// Is `p` one of the paths the installer may write outside `.coordinacion/`?
export function isInstallerPath(p, hooksDir) {
  if (p === '.gitignore' || CONTENT_PATHS.includes(p)) return true
  return hooksDir !== null && hooksDir !== undefined && path.posix.dirname(p) === hooksDir && HOOK_NAMES.includes(path.posix.basename(p))
}

// The installer paths judged on their whole content as well: `{ before, after }`, null where the file does not exist.
export const CONTENT_PATHS = ['AGENTS.md', 'opencode.json']

const parseJson = text => {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false }
  }
}

// AGENTS.md: an existing file that gains the method block of one of the languages, and nothing else.
function agentsMdOk(before, after) {
  if (typeof before !== 'string' || typeof after !== 'string') return false
  return Object.values(METHOD_TEXT).some(block => {
    const r = ensureMethodBlock(before, block)
    return r.changed && r.text === after
  })
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

// opencode.json: a JSON object (or no file) before, as install.mjs requires, and after exactly `projectPatch` of it,
// with or without ui.
function opencodeJsonOk(before, after) {
  if (typeof after !== 'string') return false
  const old = before === null ? { ok: true, value: null } : parseJson(before)
  const now = parseJson(after)
  if (!old.ok || !now.ok || (before !== null && !isObject(old.value)) || !isObject(now.value)) return false
  return [true, false].some(ui => isDeepStrictEqual(now.value, projectPatch(old.value, { ui }).config))
}

// Is `diff` (`git diff --no-renames -U0` of the path `p` alone) exactly what the installer writes there? `contents`
// (`{ before, after }`) is required for CONTENT_PATHS; without it they are never the installer's.
export function installerDiffOk(p, diff, contents) {
  const header = []
  const added = []
  const removed = []
  let removedLastWithoutNewline = false
  let previous = null
  let inHunks = false
  for (const line of String(diff ?? '').split('\n')) {
    if (line.startsWith('@@')) inHunks = true
    else if (!inHunks) header.push(line)
    else if (line.startsWith('+')) added.push(line.slice(1))
    else if (line.startsWith('-')) removed.push(line.slice(1))
    else if (line.startsWith('\\')) {
      // "\ No newline at end of file": after a removed line the old file lacked its final newline; after an added one
      // the new file does, which the installer never leaves.
      if (previous?.startsWith('-')) removedLastWithoutNewline = true
      else return false
    }
    previous = line
  }
  // The installer appends after a last line that lacked its newline: git shows that line removed and added again.
  if (removed.length === 1 && removedLastWithoutNewline && added[0] === removed[0]) {
    removed.pop()
    added.shift()
  }
  if (header.some(l => /^(deleted file mode|old mode|new mode|Binary files|similarity|rename|copy)/.test(l))) return false
  const created = header.find(l => l.startsWith('new file mode'))
  // opencode.json is rewritten whole, so its diff may remove lines: only its content counts.
  if (p === 'opencode.json') return !(created && created !== 'new file mode 100644') && opencodeJsonOk(contents?.before ?? null, contents?.after)
  if (removed.length > 0 || added.length === 0) return false
  if (p === 'AGENTS.md') return !created && agentsMdOk(contents?.before, contents?.after)
  if (p === '.gitignore') return added.every(l => GITIGNORE_ENTRIES.includes(l))
  const name = path.posix.basename(p)
  if (!HOOK_NAMES.includes(name)) return false
  if (created) return created === 'new file mode 100755' && added.length === 2 && added[0] === '#!/bin/sh' && added[1] === HOOK_LINE(name)
  return added.length === 1 && added[0] === HOOK_LINE(name)
}

// Is a change with these `paths` the installer's own? `diffOf(p)` gives the diff of one path and `contentOf(p)` its
// `{ before, after }` contents (called only for CONTENT_PATHS); `isCode` says which paths are code (by default
// `isCodePath`).
export function installerChange({ paths, hooksDir, diffOf, contentOf, isCode = isCodePath }) {
  if (!paths.includes(LOCK_FILE)) return false
  return paths.filter(isCode).every(p => isInstallerPath(p, hooksDir) && installerDiffOk(p, diffOf(p), CONTENT_PATHS.includes(p) ? contentOf?.(p) : undefined))
}
