// Batched git reads for evidence-check, which runs inside every project check. One git process per line of estado.md took
// about a minute in a project with 480 lines; here each kind of read is one process for all of them. A cache only: every
// answer is the one of the single-commit command, and whatever was not prefetched still goes through that command.
import { execFileSync } from 'node:child_process'
import { ESTADO } from './evidence.mjs'

const SHA = /^[0-9a-f]{40}$/
const CHUNK = 200

function git(args, options = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: Infinity, ...options })
}

function occurrences(text, needle) {
  let n = 0
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) n++
  return n
}

// Map line -> oldest commit that changes how many times estado.md holds it (as `git log -S <line>`), or null.
export function lineCommits(lines) {
  const found = new Map(lines.map(line => [line, null]))
  const pending = new Set(lines.filter(Boolean))
  const log = git(['log', '-p', '-U0', '--text', '--no-color', '--no-ext-diff', '--no-textconv', '--format=%x01%H', '--', ESTADO])
  for (const block of log.split('\x01').slice(1).reverse()) {
    if (pending.size === 0) break
    const [commit, ...rest] = block.split('\n')
    const added = []
    const removed = []
    let inHunk = false
    for (const text of rest) {
      if (text.startsWith('@@')) inHunk = true
      else if (text.startsWith('diff --git ')) inHunk = false
      else if (inHunk && text[0] === '+') added.push(text.slice(1))
      else if (inHunk && text[0] === '-') removed.push(text.slice(1))
    }
    const plus = added.join('\n')
    const minus = removed.join('\n')
    for (const line of pending) {
      if (occurrences(plus, line) === occurrences(minus, line)) continue
      found.set(line, commit)
      pending.delete(line)
    }
  }
  return found
}

// `git show` of many commits: Map commit -> text after the header. Commits git does not know make their chunk fall out.
function showMany(commits, args) {
  const out = new Map()
  const wanted = [...new Set(commits)].filter(c => SHA.test(c))
  for (let i = 0; i < wanted.length; i += CHUNK) {
    let text
    try {
      text = git(['show', '--no-color', ...args, ...wanted.slice(i, i + CHUNK)])
    } catch {
      continue
    }
    const parts = text.split('\x01').slice(1)
    for (let j = 0; j + 1 < parts.length; j += 2) out.set(parts[j], parts[j + 1])
  }
  return out
}

// Map commit -> { subject, files, parents, time }, with the files `git show --name-only` lists.
export function commitInfos(commits) {
  const infos = new Map()
  for (const [commit, text] of showMany(commits, ['--name-only', '--format=%x01%H%x01%s%n%P%n%cI'])) {
    const [subject, parents, time, ...files] = text.split('\n')
    infos.set(commit, { subject, files: files.filter(Boolean), parents: parents.split(' ').filter(Boolean), time })
  }
  return infos
}

// Map commit -> paths that change against its first parent (as `git diff --name-only --no-renames <parent> <commit>`).
export function firstParentPaths(commits) {
  const paths = new Map()
  for (const [commit, text] of showMany(commits, ['--diff-merges=first-parent', '--name-only', '--no-renames', '-z', '--format=%x01%H%x01'])) {
    paths.set(commit, text.replace(/^[\n\0]+/, '').split('\0').filter(Boolean))
  }
  return paths
}

// Map `<commit>:<path>` -> its text, or null if that commit does not have it.
export function blobs(specs) {
  const out = new Map()
  const wanted = [...new Set(specs)].filter(s => !s.includes('\n'))
  if (wanted.length === 0) return out
  const data = git(['cat-file', '--batch'], { input: wanted.join('\n') + '\n', encoding: null })
  let at = 0
  for (const spec of wanted) {
    const end = data.indexOf(10, at)
    const header = /^[0-9a-f]+ (\w+) (\d+)$/.exec(data.toString('utf8', at, end))
    at = end + 1
    if (!header) {
      out.set(spec, null)
      continue
    }
    const size = Number(header[2])
    if (header[1] === 'blob') out.set(spec, data.toString('utf8', at, at + size))
    at += size + 1
  }
  return out
}

// isAncestor(a, b) that lists the ancestors of `b` once it is asked about twice; `single` answers the rest.
export function ancestry(single) {
  const asked = new Map()
  return (a, b) => {
    if (!SHA.test(a) || !SHA.test(b)) return single(a, b)
    const seen = asked.get(b)
    if (seen instanceof Set) return seen.has(a)
    if (seen === undefined) {
      asked.set(b, 1)
      return single(a, b)
    }
    try {
      const all = new Set(git(['rev-list', b]).split('\n').filter(Boolean))
      asked.set(b, all)
      return all.has(a)
    } catch {
      return single(a, b)
    }
  }
}
