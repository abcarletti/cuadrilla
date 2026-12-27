import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { expandTestOnly, isTestFile, reusableStress, testOnlyDiff } from './tests-only.mjs'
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
  const diff = (base, head) => testOnlyDiff({ base, head, cwd: dir, cfg })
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
  assert.deepEqual(diff(base, head), { files: ['x_test.go'], deleted: ['gone_test.go'], blockers: ['a.tsx', 'helper_gone_test.go'] })
})

test('a rename is a deletion and an addition', t => {
  const { commit, diff } = repo(t)
  const base = commit({ 'x_test.go': GO })
  const head = commit({ 'x_test.go': null, 'y_test.go': GO })
  assert.deepEqual(diff(base, head), { files: ['y_test.go'], deleted: ['x_test.go'], blockers: [] })
})

test('reusableStress takes the most recent stress of the command on an ancestor, only if it is green', () => {
  const record = (id, over = {}) => ({ id, kind: 'stress', command: 's', sha: id, at: `2026-11-17T10:0${id.slice(1)}:00.000Z`, ok: true, dirty: false, flaky: false, ...over })
  const tests = { files: ['x_test.go'], deleted: [], blockers: [] }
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
  assert.equal(find([record('r1')], { diff: () => ({ files: [], deleted: [], blockers: [] }) }), null)
  assert.equal(find([record('r1')], { diff: () => ({ files: [], deleted: ['y_test.go'], blockers: [] }) }), 'r1')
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
