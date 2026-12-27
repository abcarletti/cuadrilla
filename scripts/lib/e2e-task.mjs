// The per-task e2e command (`commands.e2eTask`): a template with two placeholders, `{base}` (the first parent of the
// task merge) and `{files}` (the paths the merge changed and still exist, each single-quoted for `sh`). A `{` that is
// not one of them (`awk '{print}'`, `${CI:+--retries=2}`) is plain shell text; `${base}` and `${files}` are refused, as
// they look like placeholders but would be shell parameters.

// The one definition of a placeholder, for validating and for expanding.
const PLACEHOLDER = /(?<!\$)\{(base|files)\}/g
const SHELL_LOOKALIKE = /\$\{(base|files)\}/

// Does the template contain `${base}` or `${files}`?
export const hasShellLookalike = template => SHELL_LOOKALIKE.test(template)

// `{files}` next to a quote or inside a quoted string would undo the quoting of each path and let its name run in `sh`.
export function quotesFiles(template) {
  if (/["']\{files\}|\{files\}["']/.test(template)) return true
  // Outside single quotes a backslash escapes the next character; a quote only closes its own kind.
  let open = null
  for (const [token] of template.matchAll(/\$?\{files\}|\\.|["']|[^]/g)) {
    if (token === '{files}' && open !== null) return true
    if (token === open) open = null
    else if (open === null && (token === '"' || token === "'")) open = token
    else if (open === "'" && token === "\\'") open = null
  }
  return false
}

// One path as a single `sh` word: single quotes, with each `'` closed, escaped and reopened.
export const shellQuote = path => `'${path.replaceAll("'", `'\\''`)}'`

// A path that starts with `-` would read as an option: `./` goes before it.
const asArgument = path => (path.startsWith('-') ? `./${path}` : path)

// The command to run for a merge: `base` is a commit sha, `paths` the changed paths.
export function expandE2ETask(template, { base, paths }) {
  const values = { base, files: paths.map(p => shellQuote(asArgument(p))).join(' ') }
  return template.replace(PLACEHOLDER, (whole, name) => values[name])
}

// `commands.checkTask` with `{base}` filled.
export const expandCheckTask = (template, base) => template.replace(/(?<!\$)\{base\}/g, () => base)
