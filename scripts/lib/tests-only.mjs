// A diff that changes only test files (`closing.testOnly`): instead of the whole stress, the close repeats the changed
// tests when a green stress of an earlier commit covers everything else.
import { spawnSync } from 'node:child_process'
import { shellQuote } from './e2e-task.mjs'
import { isCodePath } from './evidence.mjs'

const matches = (source, text, flags = '') => new RegExp(source, flags).test(text)

// Is `path` with `content` a test file: some of `paths`, none of `exclude`, and every content that `requires` asks of it.
export function isTestFile(path, content, cfg) {
  if (!cfg.paths.some(source => matches(source, path)) || cfg.exclude.some(source => matches(source, path))) return false
  return Object.entries(cfg.requires).every(([file, required]) => !matches(file, path) || matches(required, content, 'm'))
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout
}

// What changes between two commits, outside `.coordinacion/` and `docs/`: the test files that stay, the deleted ones
// (they cannot be run) and everything else, which blocks. A rename is a deletion and an addition.
export function testOnlyDiff({ base, head, cwd, cfg }) {
  const fields = git(cwd, ['diff', '--name-status', '--no-renames', '--ignore-submodules=none', '-z', base, head]).split('\0')
  const files = []
  const deleted = []
  const blockers = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [status, path] = [fields[i], fields[i + 1]]
    if (!isCodePath(path)) continue
    const gone = status === 'D'
    const shown = spawnSync('git', ['show', `${gone ? base : head}:${path}`], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
    if (shown.status !== 0 || !isTestFile(path, shown.stdout, cfg)) blockers.push(path)
    else if (gone) deleted.push(path)
    else files.push(path)
  }
  return { files, deleted, blockers }
}

// The most recent clean `stress` of `command` on an ancestor of `headSha`, with its diff; `reason` says why it cannot be
// reused, or is null. `diff(sha)` is `testOnlyDiff` from that commit to the head.
export function findReusableStress(records, { headSha, command, isAncestor, diff }) {
  const record = records
    .filter(r => r.kind === 'stress' && r.dirty === false && r.command === command && isAncestor(r.sha, headSha))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .at(-1)
  if (!record) return { record: null, reason: 'there is no earlier stress of this command on an ancestor' }
  if (record.ok !== true || record.flaky === true || record.suspect === true) return { record: null, reason: `the last stress (${record.id}) is not green` }
  const changes = diff(record.sha)
  if (changes.blockers.length > 0) return { record: null, reason: `since the stress ${record.id} these are not test files: ${changes.blockers.join(', ')}` }
  if (changes.files.length === 0 && changes.deleted.length === 0) return { record: null, reason: `no test file changed since the stress ${record.id}` }
  return { record, reason: null, ...changes }
}

export const reusableStress = (records, options) => findReusableStress(records, options).record

const PLACEHOLDER = /(?<!\$)\{(base|files|seed|times)\}/g

// `closing.testOnly.command` with its placeholders filled; each file is one `sh` word.
export function expandTestOnly(template, { base, files, seed, times }) {
  const values = { base, files: files.map(p => shellQuote(p.startsWith('-') ? `./${p}` : p)).join(' '), seed: String(seed), times: String(times) }
  return template.replace(PLACEHOLDER, (whole, name) => values[name])
}
