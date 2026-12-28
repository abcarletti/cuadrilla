// The method block of a project's AGENTS.md: a short section between two markers that points any agent to the
// cuadrilla skill. `install.mjs` adds it when the project has an AGENTS.md, and `installer-commit.mjs` uses this module
// in the project to tell that addition from any other edit (D11), so it is copied there: the two texts live here as
// constants as well as in `templates/agents-md/` (a test keeps them equal).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const METHOD_BEGIN = '<!-- cuadrilla:method -->'
export const METHOD_END = '<!-- /cuadrilla:method -->'

export const METHOD_TEXT = {
  es: [
    '## Método',
    '',
    'Este proyecto trabaja con cuadrilla. Su método es la skill `cuadrilla`: en opencode y Codex,',
    '`~/.agents/skills/cuadrilla/SKILL.md`; en Claude Code, el plugin `cuadrilla`. Léelo antes de trabajar aquí como jefe',
    'o como trabajador.',
  ].join('\n'),
  en: [
    '## Method',
    '',
    'This project works with cuadrilla. Its method is the `cuadrilla` skill: in opencode and Codex,',
    '`~/.agents/skills/cuadrilla/SKILL.md`; in Claude Code, the `cuadrilla` plugin. Read it before working here as the lead',
    'or as a worker.',
  ].join('\n'),
}

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'agents-md')

// The block text of `language` (without markers): the plugin's template file, or the constant where there is none
// (inside a project).
export function methodBlock(language) {
  if (!Object.hasOwn(METHOD_TEXT, language)) throw new Error(`unknown language ${JSON.stringify(language)}: use ${Object.keys(METHOD_TEXT).join(' or ')}`)
  try {
    return fs.readFileSync(path.join(TEMPLATES, `method.${language}.md`), 'utf8').replace(/\n+$/, '')
  } catch {
    return METHOD_TEXT[language]
  }
}

// Inserts `METHOD_BEGIN`, `block` and `METHOD_END` after the first line that starts with "# " (or at the top when there
// is none), with a blank line before and after; the file ends with a newline when the block is its end. With either
// marker already present nothing changes. Returns { text, changed }.
export function ensureMethodBlock(text, block) {
  if (text.includes(METHOD_BEGIN) || text.includes(METHOD_END)) return { text, changed: false }
  const wrapped = [METHOD_BEGIN, ...block.split('\n'), METHOD_END]
  const lines = text.split('\n')
  const title = lines.findIndex(l => l.startsWith('# '))
  let out
  if (title === -1) {
    out = [...wrapped, ...(lines[0] === '' ? [] : ['']), ...lines]
  } else {
    const rest = lines.slice(title + 1)
    out = [...lines.slice(0, title + 1), '', ...wrapped, ...(rest[0] === '' ? [] : ['']), ...rest]
  }
  return { text: out.join('\n'), changed: true }
}

// The reverse: `text` without the block and one of the blank lines around it; null when the block is not exactly one of
// METHOD_TEXT between its two markers.
export function removeMethodBlock(text) {
  for (const block of Object.values(METHOD_TEXT)) {
    const wrapped = [METHOD_BEGIN, block, METHOD_END].join('\n')
    const at = text.indexOf(wrapped)
    if (at === -1) continue
    const before = text.slice(0, at)
    const after = text.slice(at + wrapped.length)
    if (`${before}${after}`.includes(METHOD_BEGIN) || `${before}${after}`.includes(METHOD_END)) return null
    return before.endsWith('\n\n') ? `${before.slice(0, -1)}${after.replace(/^\n/, '')}` : `${before}${after.replace(/^\n{1,2}/, '')}`
  }
  return null
}
