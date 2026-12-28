// Tests of task-verify.mjs on temporary git repos.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import './lib/test-git-env.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'task-verify.mjs')
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e.x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e.x' }

function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-verify-')))
  const wt = `${dir}-wt`
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(wt, { recursive: true, force: true })
  })
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8' })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'first')
  const base = git(dir, 'rev-parse', 'HEAD').trim()
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/x', wt)
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, env, encoding: 'utf8' })
  return { dir, wt, base, git, run }
}

test('a branch with no commits over the base fails', t => {
  const { base, run } = repo(t)
  const result = run('--branch', 'feat/x', '--base', base)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /no commits/)
})

test('a branch with commits and a clean worktree passes', t => {
  const { wt, base, git, run } = repo(t)
  fs.writeFileSync(path.join(wt, 'a.txt'), 'a')
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: a')
  assert.equal(run('--branch', 'feat/x', '--base', base).status, 0)
})

test('a dirty worktree fails', t => {
  const { wt, base, git, run } = repo(t)
  fs.writeFileSync(path.join(wt, 'a.txt'), 'a')
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: a')
  fs.writeFileSync(path.join(wt, 'b.txt'), 'b')
  const result = run('--branch', 'feat/x', '--base', base)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /not clean/)
})

test('an empty diff (commit that changes nothing net) fails, a missing branch fails, bad usage exits 2', t => {
  const { wt, base, git, run } = repo(t)
  fs.writeFileSync(path.join(wt, 'a.txt'), 'a')
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: a')
  git(wt, 'rm', '-q', 'a.txt')
  git(wt, 'commit', '-q', '-m', 'revert a')
  assert.match(run('--branch', 'feat/x', '--base', base).stderr, /diff .* is empty/)
  assert.equal(run('--branch', 'nope', '--base', base).status, 1)
  assert.equal(run('--branch', 'feat/x').status, 2)
})

test('outside a git repository exits 2; an option value starting with -- exits 2', t => {
  const { base, run } = repo(t)
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-verify-nogit-'))
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }))
  const result = spawnSync(process.execPath, [script, '--branch', 'x', '--base', base], { cwd: empty, env: { ...env, GIT_CEILING_DIRECTORIES: path.dirname(empty) }, encoding: 'utf8' })
  assert.equal(result.status, 2)
  assert.equal(run('--branch', '--base', base).status, 2)
})

test('notices name a conflict with the base branch, changed rules and new suppressions, and do not fail', t => {
  const { dir, wt, git, run } = repo(t)
  fs.mkdirSync(path.join(dir, '.coordinacion'))
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: 'true', e2e: false, stress: false }, e2eTriggers: [] }))
  fs.writeFileSync(path.join(dir, 'a.ts'), 'one\n// eslint-disable-next-line no-var\n')
  fs.writeFileSync(path.join(dir, 'eslint.config.mjs'), 'export default []\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'files')
  const base = git(dir, 'rev-parse', 'HEAD').trim()
  git(wt, 'merge', '-q', '--ff-only', base)
  const commit = (cwd, files) => {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(cwd, name), text)
    git(cwd, 'add', '-A')
    git(cwd, 'commit', '-q', '-m', 'change')
  }
  // The suppression of a.ts only moves to another file; the one in the document is text.
  commit(wt, { 'a.ts': 'two\n', 'b c.ts': 'x\n// eslint-disable-next-line no-var\ny // @ts-ignore\n', 'ñ.go': 'f() //nolint:errcheck\n', 'notes.md': '// @ts-ignore\n', 'eslint.config.mjs': 'export default [1]\n' })
  const clean = run('--branch', 'feat/x', '--base', base)
  assert.equal(clean.status, 0, clean.stderr)
  assert.deepEqual(clean.stdout.trim().split('\n').sort(), [
    'notice: b c.ts:3 silences a rule: y // @ts-ignore',
    'notice: eslint.config.mjs changes the rules of a check',
    'notice: ñ.go:1 silences a rule: f() //nolint:errcheck',
  ])
  commit(dir, { 'a.ts': 'three\n' })
  const conflict = run('--branch', 'feat/x', '--base', base)
  assert.equal(conflict.status, 0)
  assert.match(conflict.stdout, /notice: feat\/x conflicts with main in a\.ts: merge main into the branch/)
  assert.equal(git(wt, 'status', '--porcelain'), '')
  // Once the branch merges the base, what others changed there is not reported as its own.
  commit(dir, { 'a.ts': 'two\n', 'tsconfig.json': '{}\n', 'other.ts': '// @ts-nocheck\n' })
  git(wt, 'merge', '-q', '-m', 'merge main', 'main')
  const merged = run('--branch', 'feat/x', '--base', base).stdout
  assert.match(merged, /eslint\.config\.mjs[\s\S]*ñ\.go:1/)
  assert.doesNotMatch(merged, /tsconfig|other\.ts|conflicts/)
  assert.equal(run('--branch', 'feat/x', '--base', 'main').stdout, merged)
})

test('--quick fails when the branch touches something sensitive, and only then', t => {
  const { wt, base, git, run } = repo(t)
  const commit = name => {
    fs.writeFileSync(path.join(wt, name), 'x')
    git(wt, 'add', '-A')
    git(wt, 'commit', '-q', '-m', 'change')
  }
  commit('list.ts')
  assert.equal(run('--quick', '--branch', 'feat/x', '--base', base).status, 0)
  commit('login.ts')
  const result = run('--branch', 'feat/x', '--base', base, '--quick')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /login\.ts touches login and sessions[\s\S]*next: leave the quick lane/)
  assert.doesNotMatch(result.stderr, /list\.ts/)
  assert.equal(run('--branch', 'feat/x', '--base', base).status, 0)
  assert.equal(run('--branch', '--quick', '--base', base).status, 2)
})

test('--quick sees a rename out of a sensitive path and the whole branch, but not what others put in the base', t => {
  const { dir, wt, git, run } = repo(t)
  const commit = (cwd, name) => {
    fs.writeFileSync(path.join(cwd, name), `${name}\n`)
    git(cwd, 'add', '-A')
    git(cwd, 'commit', '-q', '-m', 'change')
  }
  fs.mkdirSync(path.join(dir, '.coordinacion'))
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: 'true', e2e: false, stress: false }, e2eTriggers: [] }))
  commit(dir, 'login.ts')
  const base = git(dir, 'rev-parse', 'HEAD').trim()
  git(wt, 'merge', '-q', '--ff-only', base)
  commit(wt, 'list.ts')
  commit(dir, 'billing.ts')
  git(wt, 'merge', '-q', '-m', 'merge main', 'main')
  const clean = run('--branch', 'feat/x', '--base', base, '--quick')
  assert.equal(clean.status, 0, clean.stderr)
  git(wt, 'mv', 'login.ts', 'form.ts')
  git(wt, 'commit', '-q', '-m', 'rename')
  const renamed = git(wt, 'rev-parse', 'HEAD').trim()
  commit(wt, 'more.ts')
  for (const from of [base, renamed]) {
    const result = run('--branch', 'feat/x', '--base', from, '--quick')
    assert.equal(result.status, 1, from)
    assert.match(result.stderr, /login\.ts touches login and sessions/)
    assert.doesNotMatch(result.stderr, /billing/)
  }
})
