// A diff that changes only test files (`closing.testOnly`): instead of the whole stress, the close repeats the changed
// tests when a green stress of an earlier commit covers everything else.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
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

// The text of `file` in a commit, or null if it cannot be read.
function textAt(sha, file, cwd) {
  const shown = spawnSync('git', ['show', `${sha}:${file}`], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  return shown.status === 0 ? shown.stdout : null
}

const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The code files of commit `head`, but markdown, that name `file`: `/<name>`, with or without an extension, or its whole name
// alone in quotes, before a quote, a backtick, `?` or `#`. It finds too much rather than too little: a user too many only
// repeats more. In the C locale, because in another one a line that is not valid text matches nothing.
function namedIn(file, head, cwd) {
  const { base, name } = path.posix.parse(file)
  const pattern = `(/${escaped(name)}(\\.[A-Za-z0-9]+)?|['"\`]${escaped(base)})['"\`?#]`
  const result = spawnSync('git', ['grep', '-lzE', '--full-name', '--no-color', '--no-recurse-submodules', '-e', pattern, head, '--', ':/'], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, LC_ALL: 'C' } })
  // 1 without a message is «no match».
  if (result.status !== 0 && !(result.status === 1 && result.stderr === '')) throw new Error(`git grep ${pattern} failed: ${result.stderr.trim()}`)
  return result.stdout.split('\0').filter(Boolean).map(found => found.slice(head.length + 1)).filter(user => isCodePath(user) && !/\.md$/i.test(user))
}

// The symbolic links of commit `head`, `[link, the path it points to]`: whoever names the link uses that file.
function linksAt(head, cwd) {
  const links = git(cwd, ['ls-tree', '-r', '-z', '--full-tree', head]).split('\0').filter(entry => entry.startsWith('120000 ')).map(entry => entry.slice(entry.indexOf('\t') + 1))
  return links.map(link => [link, path.posix.join(path.posix.dirname(link), textAt(head, link, cwd) ?? '')])
}

// What changes between two commits, outside `.coordinacion/` and `docs/`: the test files that stay (`files`), the deleted
// ones (they cannot be run), the unchanged tests that use what changed (`affected`) and everything else, which blocks. A
// rename is a deletion and an addition. The users of each changed or deleted test and of each changed file of `helpers` are
// followed to the end, through tests, helpers and the other code that uses a test. A helper on the way blocks when other code
// uses it, nothing does or no test is reached, and whatever is not a test blocks when it is an `index.*` or a `package.json`
// (imported by the folder or by the package, so the users cannot be searched by name). A deleted helper blocks too. With
// `cfg.follow` false no user is searched: the closes before `redRules: 4` are judged like that.
export function testOnlyDiff({ base, head, cwd, cfg }) {
  const fields = git(cwd, ['diff', '--name-status', '--no-renames', '--ignore-submodules=none', '-z', base, head]).split('\0')
  const files = []
  const deleted = []
  const blockers = []
  const affected = new Set()
  const memo = read => {
    const known = new Map()
    return file => {
      if (!known.has(file)) known.set(file, read(file))
      return known.get(file)
    }
  }
  const isHelper = file => (cfg.helpers ?? []).some(source => matches(source, file))
  const isTest = memo(file => {
    const text = textAt(head, file, cwd)
    return text !== null && isTestFile(file, text, cfg)
  })
  let links = null
  const usersOf = memo(file => {
    links ??= linksAt(head, cwd)
    return [...namedIn(file, head, cwd), ...links.filter(([, target]) => target === file).map(([link]) => link)]
  })
  // Why what uses `changed`, a test or a helper, blocks; or null once the tests it reaches are in `affected`.
  const follow = (changed, changedIsHelper) => {
    const tests = []
    const seen = new Map([[changed, changedIsHelper ? 'helper' : 'test']])
    // A Map visits what is added while it is walked, and each file once.
    for (const [used, kind] of seen) {
      const helper = kind === 'helper'
      if (kind !== 'test' && path.posix.basename(used).startsWith('index.')) return `${used} is an index`
      if (kind !== 'test' && path.posix.basename(used) === 'package.json') return `${used} is a package`
      const users = usersOf(used)
      if (helper && users.length === 0) return `nothing uses ${used}`
      for (const user of users) {
        if (isTest(user)) {
          tests.push(user)
          seen.set(user, 'test')
        } else if (isHelper(user)) seen.set(user, 'helper')
        else if (helper) return `${user} uses ${used}`
        else seen.set(user, 'other')
      }
    }
    const helper = [...seen].find(([, kind]) => kind === 'helper')
    if (helper !== undefined && tests.length === 0) return `no test uses ${helper[0]}`
    for (const test of tests) affected.add(test)
    return null
  }
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [status, file] = [fields[i], fields[i + 1]]
    if (!isCodePath(file)) continue
    const gone = status === 'D'
    const text = textAt(gone ? base : head, file, cwd)
    const changedTest = text !== null && isTestFile(file, text, cfg)
    if (changedTest) (gone ? deleted : files).push(file)
    else if (text === null || gone || !isHelper(file)) {
      blockers.push(file)
      continue
    }
    if (cfg.follow === false) continue
    const why = follow(file, !changedTest)
    if (why !== null) blockers.push(`${file} (${why})`)
  }
  return { files, deleted, affected: [...affected].filter(file => !files.includes(file)).sort(), blockers }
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
  if (changes.files.length === 0 && changes.affected.length === 0 && changes.deleted.length === 0) return { record: null, reason: `no test file changed since the stress ${record.id}` }
  return { record, reason: null, ...changes }
}

export const reusableStress = (records, options) => findReusableStress(records, options).record

// The `repeat` templates of the cuadrilla.json of a commit, or null if it cannot be read.
export function repeatTemplatesAt(sha, cwd) {
  try {
    return JSON.parse(textAt(sha, '.coordinacion/cuadrilla.json', cwd)).repeat ?? {}
  } catch {
    return null
  }
}

// Does a green repeat of an earlier commit still hold for the test `id` at `headSha`? Returns `reusable(record, id)`: true
// only when nothing but other tests changed since. Whatever is not known makes the test repeat. Only `js` and `playwright`:
// the tests of a Go package share helpers and state, and a `node` test can test the repository itself.
//   cfg            `closing.testOnly`, or null.
//   repeatAt(sha)  the `repeat` templates of that commit, or null; `diff(sha)`, `testOnlyDiff` from it to `headSha`.
export function repeatReuse({ cfg, headSha, isAncestor, repeatAt, diff }) {
  const held = new Map()
  // The files whose tests have to repeat since that commit, or null when all of them do.
  const changedSince = sha => {
    if (!isAncestor(sha, headSha)) return null
    const templates = repeatAt(sha)
    if (templates === null || !isDeepStrictEqual(templates, repeatAt(headSha))) return null
    try {
      const { files, deleted, affected, blockers } = diff(sha)
      return blockers.length > 0 ? null : [...files, ...deleted, ...affected]
    } catch {
      return null
    }
  }
  return (record, id) => {
    if (cfg === null || !/^(?:js|playwright):/.test(id)) return false
    if (!held.has(record.sha)) held.set(record.sha, changedSince(record.sha))
    const changed = held.get(record.sha)
    return changed !== null && !changed.some(file => id.includes(path.posix.basename(file)))
  }
}

const PLACEHOLDER = /(?<!\$)\{(base|files|seed|times)\}/g

// `closing.testOnly.command` with its placeholders filled; each file is one `sh` word.
export function expandTestOnly(template, { base, files, seed, times }) {
  const values = { base, files: files.map(p => shellQuote(p.startsWith('-') ? `./${p}` : p)).join(' '), seed: String(seed), times: String(times) }
  return template.replace(PLACEHOLDER, (whole, name) => values[name])
}
