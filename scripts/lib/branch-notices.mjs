// What a reviewer should look at in a branch and a green check does not say: rules that got weaker (the configuration of
// linters, types and tests, and new suppressions), documents that name a file the branch removed, and conflicts with the
// base branch. Notices, never refusals: each one
// may be right, and somebody other than the author has to say so.
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const CONFIG_NAMES = [
  /^(eslint|prettier|stylelint|vitest|jest|playwright|cypress)\.(config|workspace)(\.[\w-]+)*\.[cm]?[jt]s$/i,
  /^\.(eslint|prettier|stylelint|oxlint)(rc|ignore)(\.[\w-]+)*$/i,
  /^\.?(biome|oxlintrc)\.jsonc?$/i,
  /^tsconfig(\.[\w-]+)*\.json$/i,
  /^\.golangci\.(ya?ml|toml|json)$/i,
  /^\.?(clippy|rustfmt|ruff|deny)\.toml$/i,
  /^(\.flake8|\.pylintrc|mypy\.ini|pytest\.ini|tox\.ini|\.rubocop\.yml|phpstan\.neon(\.dist)?|\.shellcheckrc|\.editorconfig)$/i,
]
const SUPPRESSIONS = [
  /\b(eslint|stylelint|oxlint)-disable/, /\bbiome-ignore\b/, /@ts-(ignore|expect-error|nocheck)\b/, /\bprettier-ignore\b/,
  /\/\/\s*nolint\b/, /#nosec\b/, /#!?\s*\[\s*(allow|expect)\s*\(/, /#\s*(noqa|type:\s*ignore|pyright:\s*ignore|pylint:\s*disable)/,
  /#\s*rubocop:disable\b/, /@SuppressWarnings\b/, /@phpstan-ignore/, /#\s*shellcheck\s+disable=/, /\bNOSONAR\b/,
]
// Where a suppression is only text.
const PROSE = /\.(md|mdx|txt|rst|adoc)$/i

export const isRuleConfig = file => file === '.coordinacion/cuadrilla.json' || CONFIG_NAMES.some(re => re.test(path.posix.basename(file)))
export const isSuppression = line => SUPPRESSIONS.some(re => re.test(line))

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  return { status: result.status, out: result.stdout ?? '' }
}

// → [{ file, line, text }] of the suppressions that `patch` (`git diff -U0`) adds. One that the same patch removes
// elsewhere only moved, so it does not count.
export function addedSuppressions(patch) {
  const added = []
  const removed = new Map()
  let file = null
  let line = 0
  let inHunk = false
  for (const raw of patch.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      inHunk = false
      file = null
    } else if (!inHunk && /^(---|\+\+\+) /.test(raw)) {
      // The new name, or the old one of a deleted file.
      if (raw.slice(4) !== '/dev/null') file = raw.slice(4).replace(/\t$/, '')
    } else if (raw.startsWith('@@ ')) {
      inHunk = true
      line = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0)
    } else if (inHunk && raw.startsWith('+')) {
      const text = raw.slice(1).trim()
      if (file && !PROSE.test(file) && isSuppression(text)) added.push({ file, line, text })
      line += 1
    } else if (inHunk && raw.startsWith('-')) {
      const text = raw.slice(1).trim()
      if (file && !PROSE.test(file) && isSuppression(text)) removed.set(text, (removed.get(text) ?? 0) + 1)
    }
  }
  return added.filter(({ text }) => {
    const moved = removed.get(text) ?? 0
    if (moved > 0) removed.set(text, moved - 1)
    return moved === 0
  })
}

// Files of `branch` that conflict with `target`, without touching any worktree; [] also when git cannot tell (older than
// 2.38, or a ref that does not exist: the exit code of a conflict, but without the tree on the first line).
export function conflictsWith(cwd, target, branch) {
  const { status, out } = git(cwd, ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', target, branch])
  const [tree, ...files] = out.split('\0')
  return status === 1 && /^[0-9a-f]{40,64}$/.test(tree) ? files.filter(Boolean) : []
}

// Documents that tell the past, where an old path is right.
const HISTORY = [/(^|\/)(changelog|history|releases?)[^/]*$/i, /^\.coordinacion\/(archivo|auditorias|encargos|evidencias|revisiones)\//, /^\.coordinacion\/decisiones\.md$/]

// → [{ file, line, name }] of the Markdown lines of `branch` that name, by its whole path, a file that `range` removes or
// renames.
export function staleReferences(cwd, { branch, range }) {
  const gone = git(cwd, ['diff', '--name-only', '--no-renames', '--diff-filter=D', '-z', range]).out.split('\0').filter(f => f.includes('/')).slice(0, 200)
  if (gone.length === 0) return []
  const { out } = git(cwd, ['grep', '-nzIF', '--no-color', '--no-column', ...gone.flatMap(f => ['-e', f]), branch, '--', '*.md', '*.mdx'])
  const found = []
  const inBranch = new Set(git(cwd, ['ls-tree', '-r', '--name-only', '-z', branch]).out.split('\0'))
  for (const row of out.split('\n', 2000).filter(Boolean)) {
    const [ref, line, text = ''] = row.split('\0')
    const file = ref.slice(branch.length + 1)
    if (HISTORY.some(re => re.test(file))) continue
    // The whole path: not the end or the start of a longer one (`a/b.ts` in `x/a/b.tsx`).
    const name = gone.find(f => text.includes(f) && text.split(f).some((part, i, parts) => i > 0 && !/[\w/-]$/.test(parts[i - 1].replace(/(^|[^\w.])\.?\/$/, '$1')) && !/^([\w-]|[./]\w)/.test(part)))
    // A package's document may name its own file by the same path.
    if (name && !inBranch.has(path.posix.join(path.posix.dirname(file), name))) found.push({ file, line: Number(line), name })
  }
  return found
}

const MAX_LISTED = 20

// Where the branch's own changes start: `base`, or the last commit of the base branch it has merged since, so that what
// others put in the base branch is not reported as this branch's.
function startOf(cwd, { branch, base, baseBranch }) {
  if (baseBranch === null) return base
  const merged = git(cwd, ['merge-base', `refs/heads/${baseBranch}`, `refs/heads/${branch}`]).out.trim()
  return merged !== '' && git(cwd, ['merge-base', '--is-ancestor', base, merged]).status === 0 ? merged : base
}

// The range with the branch's own changes, and the files it changes (a rename counts as both paths).
function ownChanges(cwd, options) {
  const range = `${startOf(cwd, options)}...${options.branch}`
  return { range, files: git(cwd, ['diff', '--name-only', '--no-renames', '-z', range]).out.split('\0').filter(Boolean) }
}
export const changedFiles = (cwd, { branch, base, baseBranch = null }) => ownChanges(cwd, { branch, base, baseBranch }).files

// → lines for the reviewer. `baseBranch` null: the conflicts are not looked at.
export function branchNotices(cwd, { branch, base, baseBranch = null }) {
  const notices = []
  const conflicts = baseBranch === null || baseBranch === branch ? [] : conflictsWith(cwd, `refs/heads/${baseBranch}`, `refs/heads/${branch}`)
  if (conflicts.length > 0) notices.push(`${branch} conflicts with ${baseBranch} in ${conflicts.join(', ')}: merge ${baseBranch} into the branch before the review`)
  const { range, files: changed } = ownChanges(cwd, { branch, base, baseBranch })
  for (const file of changed.filter(isRuleConfig)) notices.push(`${file} changes the rules of a check`)
  const stale = staleReferences(cwd, { branch, range })
  for (const { file, line, name } of stale.slice(0, MAX_LISTED)) notices.push(`${file}:${line} names ${name}, which this branch removes`)
  if (stale.length > MAX_LISTED) notices.push(`${stale.length - MAX_LISTED} more lines name a file this branch removes`)
  const patch = git(cwd, ['-c', 'core.quotePath=false', 'diff', '-U0', '--no-color', '--no-ext-diff', '--no-prefix', range]).out
  const suppressions = addedSuppressions(patch)
  for (const { file, line, text } of suppressions.slice(0, MAX_LISTED)) notices.push(`${file}:${line} silences a rule: ${text.slice(0, 120)}`)
  if (suppressions.length > MAX_LISTED) notices.push(`${suppressions.length - MAX_LISTED} more lines silence a rule`)
  return notices
}
