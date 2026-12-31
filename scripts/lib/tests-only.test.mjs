import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { expandTestOnly, isTestFile, repeatReuse, repeatTemplatesAt, reusableStress, testOnlyDiff } from './tests-only.mjs'
import { quietGit } from './test-git-env.mjs'

const cfg = {
  paths: ['_test\\.go$', '\\.test\\.tsx?$'],
  exclude: ['(^|/)export_test\\.go$', 'helpers_test\\.go$'],
  requires: { '_test\\.go$': '^func Test' },
  times: 3,
  command: 'run {base} {files}',
}
const GO = 'package x\n\nfunc TestX(t *testing.T) {}\n'

const gitEnv = quietGit({ ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' })

function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-test-only-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  const commit = files => {
    for (const [file, text] of Object.entries(files)) {
      const full = path.join(dir, file)
      if (text === null) fs.rmSync(full)
      else {
        fs.mkdirSync(path.dirname(full), { recursive: true })
        fs.writeFileSync(full, text)
      }
    }
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', 'c')
    return git('rev-parse', 'HEAD').trim()
  }
  const diff = (base, head, over = {}) => testOnlyDiff({ base, head, cwd: dir, cfg: { ...cfg, ...over } })
  return { dir, git, commit, diff }
}

test('isTestFile needs a path, no exclusion and the required content', () => {
  assert.equal(isTestFile('a/x_test.go', GO, cfg), true)
  assert.equal(isTestFile('a/x_test.go', 'package x\n', cfg), false)
  assert.equal(isTestFile('export_test.go', GO, cfg), false)
  assert.equal(isTestFile('db_helpers_test.go', GO, cfg), false)
  assert.equal(isTestFile('a.test.tsx', 'x', cfg), true)
  assert.equal(isTestFile('a.tsx', 'x', cfg), false)
})

test('testOnlyDiff separates tests, deleted tests and blockers, without the exempt folders', t => {
  const { commit, diff } = repo(t)
  const base = commit({ 'x_test.go': GO, 'gone_test.go': GO, 'helper_gone_test.go': 'package x\n' })
  const head = commit({ 'x_test.go': `${GO}// more\n`, 'gone_test.go': null, 'helper_gone_test.go': null, 'a.tsx': 'x', '.coordinacion/a.md': 'x', 'docs/b.md': 'x' })
  assert.deepEqual(diff(base, head), { files: ['x_test.go'], deleted: ['gone_test.go'], affected: [], blockers: ['a.tsx', 'helper_gone_test.go'] })
})

test('a rename is a deletion and an addition', t => {
  const { commit, diff } = repo(t)
  const base = commit({ 'x_test.go': GO })
  const head = commit({ 'x_test.go': null, 'y_test.go': GO })
  assert.deepEqual(diff(base, head), { files: ['y_test.go'], deleted: ['x_test.go'], affected: [], blockers: [] })
})

test('reusableStress takes the most recent stress of the command on an ancestor, only if it is green', () => {
  const record = (id, over = {}) => ({ id, kind: 'stress', command: 's', sha: id, at: `2026-11-17T10:0${id.slice(1)}:00.000Z`, ok: true, dirty: false, flaky: false, ...over })
  const tests = { files: ['x_test.go'], deleted: [], affected: [], blockers: [] }
  const find = (records, over = {}) => reusableStress(records, { headSha: 'head', command: 's', isAncestor: () => true, diff: () => tests, ...over })?.id ?? null
  assert.equal(find([record('r1'), record('r2')]), 'r2')
  assert.equal(find([record('r2'), record('r1')]), 'r2')
  assert.equal(find([record('r1'), record('r2', { ok: false })]), null)
  assert.equal(find([record('r1'), record('r2', { flaky: true })]), null)
  assert.equal(find([record('r1'), record('r2', { suspect: true })]), null)
  assert.equal(find([record('r1'), record('r2', { dirty: true })]), 'r1')
  assert.equal(find([record('r1'), record('r2')], { isAncestor: a => a !== 'r2' }), 'r1')
  assert.equal(find([record('r1', { command: 'other' })]), null)
  assert.equal(find([record('r1', { kind: 'check' })]), null)
  assert.equal(find([record('r1')], { diff: () => ({ ...tests, blockers: ['x.go'] }) }), null)
  assert.equal(find([record('r1')], { diff: () => ({ files: [], deleted: [], affected: [], blockers: [] }) }), null)
  assert.equal(find([record('r1')], { diff: () => ({ files: [], deleted: ['y_test.go'], affected: [], blockers: [] }) }), 'r1')
  assert.equal(find([record('r1')], { diff: () => ({ files: [], deleted: [], affected: ['z_test.go'], blockers: [] }) }), 'r1')
})

test('expandTestOnly fills the placeholders, quotes the files and leaves shell text alone', () => {
  const out = expandTestOnly("t {base} {files} {seed} {times} ${CI:+x} '{print}'", { base: 'abc', files: ["a b_test.go", '-x.test.ts'], seed: 7, times: 3 })
  assert.equal(out, "t abc 'a b_test.go' './-x.test.ts' 7 3 ${CI:+x} '{print}'")
})

test('a submodule that moves is a blocker even when git is told to ignore it', t => {
  const { git, commit, diff } = repo(t)
  const gitlink = sha => {
    git('update-index', '--add', '--cacheinfo', `160000,${sha},sub`)
    git('commit', '-q', '-m', 'sub')
    return git('rev-parse', 'HEAD').trim()
  }
  commit({ 'x_test.go': GO })
  const base = gitlink('1'.repeat(40))
  git('config', 'diff.ignoreSubmodules', 'all')
  assert.deepEqual(diff(base, gitlink('2'.repeat(40))).blockers, ['sub'])
})

// ---- closing.testOnly.helpers ----

const helpers = ['^src/test/(?!.*\\.test\\.)[^/]+\\.tsx?$']
const HELPER = 'export const leave = 1\n'
const uses = name => `import { leave } from '${name}'\n`
const WEB = {
  'src/test/leaving.ts': HELPER,
  'src/a.test.tsx': uses('@/test/leaving'),
  'src/b.test.tsx': uses('./test/leaving.ts').replaceAll("'", '"'),
  'src/c.test.tsx': uses('./test/other'),
}
// `files` on a first commit, `changes` on a second one, and what the diff says with those helpers.
function helperDiff(t, files, changes, over = { helpers }) {
  const { commit, diff } = repo(t)
  const base = commit({ ...WEB, ...files })
  return diff(base, commit(changes), over)
}
const TOUCHED = { 'src/test/leaving.ts': `${HELPER}// more\n` }

test('a changed helper gives the tests that use it, with either quote and with or without extension', t => {
  assert.deepEqual(helperDiff(t, {}, TOUCHED), { files: [], deleted: [], affected: ['src/a.test.tsx', 'src/b.test.tsx'], blockers: [] })
})

test('affected leaves out the tests that changed themselves', t => {
  const { files, affected } = helperDiff(t, {}, { ...TOUCHED, 'src/a.test.tsx': `${uses('@/test/leaving')}// more\n` })
  assert.deepEqual([files, affected], [['src/a.test.tsx'], ['src/b.test.tsx']])
})

test('a helper is followed through another helper, also in a cycle', t => {
  const through = { 'src/test/board.ts': uses('./leaving'), 'src/d.test.tsx': uses('./test/board') }
  assert.deepEqual(helperDiff(t, through, TOUCHED), { files: [], deleted: [], affected: ['src/a.test.tsx', 'src/b.test.tsx', 'src/d.test.tsx'], blockers: [] })
  const cycle = { ...TOUCHED, 'src/test/leaving.ts': uses('./board') }
  assert.deepEqual(helperDiff(t, through, cycle).affected, ['src/a.test.tsx', 'src/b.test.tsx', 'src/d.test.tsx'])
})

test('a helper blocks when other code names it, directly or through a helper, and when it is deleted, an index or unused', t => {
  const blocked = (files, changes) => helperDiff(t, files, changes).blockers.map(b => b.split(' ')[0])
  assert.deepEqual(blocked({ 'src/app.tsx': uses('./test/leaving') }, TOUCHED), ['src/test/leaving.ts'])
  assert.deepEqual(blocked({ 'vitest.config.ts': "setupFiles: ['./src/test/leaving.ts']\n" }, TOUCHED), ['src/test/leaving.ts'])
  assert.deepEqual(blocked({ 'src/test/board.ts': uses('./leaving'), 'src/app.tsx': uses('./test/board') }, TOUCHED), ['src/test/leaving.ts'])
  assert.deepEqual(blocked({}, { 'src/test/leaving.ts': null }), ['src/test/leaving.ts'])
  assert.deepEqual(blocked({ 'src/test/index.ts': HELPER, 'src/d.test.tsx': uses('./test/index') }, { 'src/test/index.ts': `${HELPER}//\n` }), ['src/test/index.ts'])
  assert.deepEqual(blocked({ 'src/test/index.ts': uses('./leaving'), 'src/d.test.tsx': uses('./test/index') }, TOUCHED), ['src/test/leaving.ts'])
  assert.deepEqual(blocked({}, { 'src/test/lonely.ts': HELPER }), ['src/test/lonely.ts'])
  assert.deepEqual(blocked({}, { 'src/test/lonely.ts': uses('./lonely') }), ['src/test/lonely.ts'])
  assert.deepEqual(blocked({ 'src/test/board.ts': uses('./leaving') }, TOUCHED), ['src/test/leaving.ts'], 'tests use it, and a helper that nothing uses')
  assert.deepEqual(blocked({}, { 'src/test/one.ts': uses('./two'), 'src/test/two.ts': uses('./one') }), ['src/test/one.ts', 'src/test/two.ts'])
})

test('the exempt folders, a markdown file and a name that only looks alike are not users of a helper', t => {
  const files = { 'docs/tests.md': "Use '@/test/leaving'.\n", '.coordinacion/x.mjs': "'@/test/leaving'\n", 'README.md': "See `src/test/leaving.ts` and '@/test/leaving'.\n", 'src/labels.ts': "t('leaving.title', 'leaving')\n", 'src/app.tsx': `${uses('./test/leaving-home')}${uses('./early-leaving')}` }
  assert.deepEqual(helperDiff(t, files, TOUCHED).blockers, [])
})

test('the name of a helper is text, not an expression', t => {
  const files = { 'src/test/a.b$c+(d).ts': HELPER, 'src/d.test.tsx': uses('./test/a.b$c+(d)'), 'src/app.tsx': uses('./test/aXb$c+(d)') }
  assert.deepEqual(helperDiff(t, files, { 'src/test/a.b$c+(d).ts': `${HELPER}//\n` }), { files: [], deleted: [], affected: ['src/d.test.tsx'], blockers: [] })
})

test('a test imported by another test puts it in affected, with or without helpers; other users of a test do not block', t => {
  const files = { 'src/d.test.tsx': uses('./c.test'), 'src/app.tsx': uses('./c.test') }
  const changes = { 'src/c.test.tsx': '// more\n' }
  const expected = { files: ['src/c.test.tsx'], deleted: [], affected: ['src/d.test.tsx'], blockers: [] }
  assert.deepEqual(helperDiff(t, files, changes), expected)
  assert.deepEqual(helperDiff(t, files, changes, {}), expected)
})

test('without helpers a changed helper blocks, as before', t => {
  for (const over of [{}, { helpers: [] }]) assert.deepEqual(helperDiff(t, {}, TOUCHED, over), { files: [], deleted: [], affected: [], blockers: ['src/test/leaving.ts'] })
})

test('the users are searched in the whole commit, whatever the folder it runs from', t => {
  const { dir, commit } = repo(t)
  const base = commit(WEB)
  const head = commit(TOUCHED)
  commit({ 'src/a.test.tsx': null })
  assert.deepEqual(testOnlyDiff({ base, head, cwd: path.join(dir, 'src/test'), cfg: { ...cfg, helpers } }).affected, ['src/a.test.tsx', 'src/b.test.tsx'])
})

// ---- the walk goes on to the end, from helpers and from tests ----

const REUSED_ID = 'js:web:src/d.test.tsx'
// What the diff says, and whether a green repeat of `src/d.test.tsx` on the first commit still holds.
function walked(t, files, changes, over = { helpers }) {
  const changed = helperDiff(t, files, changes, over)
  const reusable = repeatReuse({ cfg, headSha: 'head', isAncestor: () => true, repeatAt: () => ({}), diff: () => changed })
  return { ...changed, reused: reusable({ sha: 'base' }, REUSED_ID) }
}
const MORE = '// more\n'

for (const [name, files, changes, expected] of [
  ['a test used through a helper', { 'src/test/board.ts': uses('../t.test'), 'src/d.test.tsx': uses('./test/board'), 'src/t.test.tsx': 'x' }, { 'src/t.test.tsx': MORE }, { files: ['src/t.test.tsx'], deleted: [], affected: ['src/d.test.tsx'] }],
  ['a helper used through a test', { 'src/test/board.ts': HELPER, 'src/t.test.tsx': uses('./test/board'), 'src/d.test.tsx': uses('./t.test') }, { 'src/test/board.ts': MORE }, { files: [], deleted: [], affected: ['src/d.test.tsx', 'src/t.test.tsx'] }],
  ['a test used through another test', { 'src/s.test.tsx': 'x', 'src/t.test.tsx': uses('./s.test'), 'src/d.test.tsx': uses('./t.test') }, { 'src/s.test.tsx': MORE }, { files: ['src/s.test.tsx'], deleted: [], affected: ['src/d.test.tsx', 'src/t.test.tsx'] }],
  ['a deleted test', { 'src/s.test.tsx': 'x', 'src/d.test.tsx': uses('./s.test') }, { 'src/s.test.tsx': null }, { files: [], deleted: ['src/s.test.tsx'], affected: ['src/d.test.tsx'] }],
]) {
  test(`${name} reaches the last test of the chain, which repeats`, t => {
    assert.deepEqual(walked(t, files, changes), { ...expected, blockers: [], reused: false })
  })
}

// A file that is neither a test nor a helper carries the chain on, and does not block.
for (const [name, files, changes, expected, over] of [
  ['other code that uses a test', { 'src/kit.ts': uses('./t.test'), 'src/t.test.tsx': 'x', 'src/d.test.tsx': uses('./kit') }, { 'src/t.test.tsx': MORE }, { files: ['src/t.test.tsx'], affected: ['src/d.test.tsx'] }],
  ['a helper of a project without `helpers`', { 'src/test/board.ts': uses('../t.test'), 'src/t.test.tsx': 'x', 'src/d.test.tsx': uses('./test/board') }, { 'src/t.test.tsx': MORE }, { files: ['src/t.test.tsx'], affected: ['src/d.test.tsx'] }, {}],
  ['other code after a helper and a test', { 'src/test/board.ts': HELPER, 'src/t.test.tsx': uses('./test/board'), 'src/kit.ts': uses('./t.test'), 'src/d.test.tsx': uses('./kit') }, { 'src/test/board.ts': MORE }, { files: [], affected: ['src/d.test.tsx', 'src/t.test.tsx'] }],
]) {
  test(`${name} carries the chain on to the last test, which repeats`, t => {
    assert.deepEqual(walked(t, files, changes, over), { ...expected, deleted: [], blockers: [], reused: false })
  })
}

test('other code that is an index and uses a test blocks: its users cannot be searched', t => {
  const files = { 'src/kit/index.ts': uses('../t.test'), 'src/t.test.tsx': 'x', 'src/d.test.tsx': uses('./kit') }
  assert.deepEqual(helperDiff(t, files, { 'src/t.test.tsx': MORE }).blockers, ['src/t.test.tsx (src/kit/index.ts is an index)'])
})

test('a package that publishes code that uses a test blocks: it is imported by its name', t => {
  const files = { 'packages/kit/main.ts': uses('../../src/t.test'), 'packages/kit/package.json': '{ "name": "@x/kit", "main": "./main.ts" }\n', 'src/t.test.tsx': 'x', 'src/d.test.tsx': uses('@x/kit') }
  assert.deepEqual(helperDiff(t, files, { 'src/t.test.tsx': MORE }).blockers, ['src/t.test.tsx (packages/kit/package.json is a package)'])
})

test('with `follow: false`, for the closes before redRules 4, no user is followed and a changed test never blocks', t => {
  const files = { 'src/kit/index.ts': uses('../t.test'), 'src/t.test.tsx': 'x', 'src/d.test.tsx': uses('./t.test') }
  assert.deepEqual(helperDiff(t, files, { 'src/t.test.tsx': MORE }, { helpers: [], follow: false }), { files: ['src/t.test.tsx'], deleted: [], affected: [], blockers: [] })
  assert.deepEqual(helperDiff(t, files, TOUCHED, { helpers: [], follow: false }).blockers, ['src/test/leaving.ts'])
})

test('the walk ends in a cycle of tests and helpers', t => {
  const files = { 'src/test/board.ts': uses('../d.test'), 'src/t.test.tsx': uses('./test/board'), 'src/d.test.tsx': uses('./t.test') }
  const changes = { 'src/t.test.tsx': `${uses('./test/board')}${MORE}` }
  assert.deepEqual(walked(t, files, changes), { files: ['src/t.test.tsx'], deleted: [], affected: ['src/d.test.tsx'], blockers: [], reused: false })
})

test('a helper reached from a changed test blocks for the same reasons as a changed one', t => {
  const blocked = files => helperDiff(t, { 'src/t.test.tsx': 'x', ...files }, { 'src/t.test.tsx': MORE }).blockers
  assert.deepEqual(blocked({ 'src/test/board.ts': uses('../t.test'), 'src/app.tsx': uses('./test/board') }), ['src/t.test.tsx (src/app.tsx uses src/test/board.ts)'])
  assert.deepEqual(blocked({ 'src/test/index.ts': uses('../t.test'), 'src/d.test.tsx': uses('./test') }), ['src/t.test.tsx (src/test/index.ts is an index)'])
  assert.deepEqual(blocked({ 'src/test/board.ts': uses('../t.test') }), ['src/t.test.tsx (nothing uses src/test/board.ts)'])
  assert.deepEqual(blocked({ 'src/test/board.ts': `${uses('../t.test')}${uses('./pair')}`, 'src/test/pair.ts': uses('./board') }), ['src/t.test.tsx (no test uses src/test/board.ts)'])
})

// ---- the ways of naming a file ----

const DATA = '^src/test/(?!.*\\.test\\.)[^/]+$'
for (const [name, helper, text] of [
  ['its name alone, in path.join', 'people.json', "read(path.join(dir, 'test', 'people.json'))\n"],
  ['a query', 'people.svg', "import people from './test/people.svg?raw'\n"],
  ['a query and no extension', 'people.ts', "import people from './test/people?raw'\n"],
  ['a fragment', 'people.svg', "const icon = './test/people.svg#icon'\n"],
  ['a backtick', 'people.ts', 'await import(`./test/people`)\n'],
  ['its name alone, in backticks', 'people.json', 'read(path.join(dir, `test`, `people.json`))\n'],
  ['a path that does not start in its quotes', 'people.json', 'read(`${dir}/people.json`)\n'],
  ['a name without extension', 'people', "read(path.join(dir, 'test', 'people'))\n"],
  ['a line that is not UTF-8', 'people.ts', Buffer.concat([Buffer.from("import './test/people' // "), Buffer.from([0xe9, 0xff, 0x0a])])],
  ['a line that is not UTF-8 before the name', 'people.ts', Buffer.concat([Buffer.from([0x2f, 0x2a, 0xe9, 0xff, 0x2a, 0x2f]), Buffer.from("import './test/people'\n")])],
]) {
  test(`a user that names the helper with ${name} is seen, besides one that imports it`, t => {
    const files = { [`src/test/${helper}`]: 'x', 'src/t.test.tsx': uses(`./test/${helper}`), 'src/d.test.tsx': text }
    assert.deepEqual(walked(t, files, { [`src/test/${helper}`]: 'y' }, { helpers: [DATA] }), { files: [], deleted: [], affected: ['src/d.test.tsx', 'src/t.test.tsx'], blockers: [], reused: false })
  })
}

test('a user that names the helper through a symbolic link is seen', t => {
  const { dir, commit, diff } = repo(t)
  fs.mkdirSync(path.join(dir, 'src/test'), { recursive: true })
  fs.symlinkSync('leaving.ts', path.join(dir, 'src/test/alias.ts'))
  const base = commit({ ...WEB, 'src/d.test.tsx': uses('./test/alias') })
  assert.deepEqual(diff(base, commit(TOUCHED), { helpers }), { files: [], deleted: [], affected: ['src/a.test.tsx', 'src/b.test.tsx', 'src/d.test.tsx'], blockers: [] })
})

// ---- repeatReuse ----

test('repeatReuse asks for the diff of a commit once, and what cannot be read is not reusable', () => {
  let asked = 0
  const reuse = diff => repeatReuse({ cfg, headSha: 'head', isAncestor: () => true, repeatAt: () => ({ js: 'x' }), diff })
  const once = reuse(() => { asked++; return { files: [], deleted: [], affected: [], blockers: [] } })
  assert.equal(once({ sha: 'a' }, 'js:web:src/a.test.tsx'), true)
  assert.equal(once({ sha: 'a' }, 'js:web:src/b.test.tsx'), true)
  assert.equal(asked, 1)
  const unread = repeatReuse({ cfg, headSha: 'head', isAncestor: () => true, repeatAt: () => null, diff: () => ({ files: [], deleted: [], affected: [], blockers: [] }) })
  assert.equal(unread({ sha: 'a' }, 'js:web:src/a.test.tsx'), false, 'no templates to compare')
  assert.equal(reuse(() => { throw new Error('bad object') })({ sha: 'a' }, 'js:web:src/a.test.tsx'), false)
})

test('repeatTemplatesAt reads the repeat key of a commit, and null when it cannot', t => {
  const { dir, commit } = repo(t)
  const none = commit({ a: 'x' })
  const some = commit({ '.coordinacion/cuadrilla.json': JSON.stringify({ repeat: { js: 'x' } }) })
  const without = commit({ '.coordinacion/cuadrilla.json': '{}' })
  const bad = commit({ '.coordinacion/cuadrilla.json': '{' })
  assert.deepEqual([none, some, without, bad].map(sha => repeatTemplatesAt(sha, dir)), [null, { js: 'x' }, {}, null])
})
