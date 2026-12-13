// The per-task e2e command (`commands.e2eTask`): a template with two placeholders, `{base}` (the first parent of the
// task merge) and `{files}` (the paths the merge changed, each single-quoted for `sh`).

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g
export const PLACEHOLDERS = ['base', 'files']

// The placeholders of `template` that are not `{base}` or `{files}`.
export function unknownPlaceholders(template) {
  return [...template.matchAll(PLACEHOLDER)].map(m => m[1]).filter(name => !PLACEHOLDERS.includes(name))
}

// One path as a single `sh` word: single quotes, with each `'` closed, escaped and reopened.
export const shellQuote = path => `'${path.replaceAll("'", `'\\''`)}'`

// The command to run for a merge: `base` is a commit sha, `paths` the changed paths.
export function expandE2ETask(template, { base, paths }) {
  const values = { base, files: paths.map(shellQuote).join(' ') }
  return template.replace(PLACEHOLDER, (whole, name) => (name in values ? values[name] : whole))
}
