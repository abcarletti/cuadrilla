// Tests for task-merge.mjs, now a deprecated alias of task-close.mjs: arguments, what it refuses before touching
// anything and the full close of a task.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { codeHash } from './lib/runs.mjs'
import { mergeTree } from './merge-check-guard.mjs'
import { mergeSubject, parseArgs } from './task-merge.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'task-merge.mjs')

// Mismo entorno que las pruebas de task-done: sin mantenimiento automático de git, que choca con `rmSync`.
const baseEnv = {
  ...process.env,
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
}
const c = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
const ok = ['--task', 'APP TASK B9', '--milestone', 'H1', '--branch', 'feat/h1-side', '--title', 'add the Side']

test('mergeSubject lowercases milestone and task and keeps the title', () => {
  assert.equal(mergeSubject({ task: 'APP TASK B9', milestone: 'H2', title: 'add the Invoice export' }), 'merge: h2 app task b9 add the Invoice export')
  assert.equal(mergeSubject({ task: 'APP HOTFIX F2', milestone: 'H2b', title: ' fix it ' }), 'merge: h2b app hotfix f2 fix it')
})

test('parseArgs accepts the four flags in any order', () => {
  assert.deepEqual(parseArgs(ok), { task: 'APP TASK B9', milestone: 'H1', branch: 'feat/h1-side', title: 'add the Side', dryRun: false })
  assert.equal(parseArgs([...ok, '--dry-run']).dryRun, true)
  assert.equal(parseArgs(['--dry-run', ...ok]).dryRun, true)
  assert.deepEqual(parseArgs([...ok.slice(4), ...ok.slice(0, 4)]), parseArgs(ok))
})

test('parseArgs rejects missing, repeated, unknown or malformed values', () => {
  const bad = [
    [],
    ok.slice(0, 6),
    [...ok, '--task', 'APP TASK B9'],
    [...ok.slice(0, 6), '--name', 'x'],
    ['--task', 'B9', ...ok.slice(2)],
    [...ok.slice(0, 2), '--milestone', 'h1', ...ok.slice(4)],
    [...ok.slice(0, 6), '--title', ''],
    [...ok.slice(0, 6), '--title', 'two\nlines'],
    [...ok.slice(0, 4), '--branch', '--force', ...ok.slice(6)],
    [...ok, '--dry-run', '--dry-run'],
  ]
  for (const args of bad) assert.equal(parseArgs(args), null, JSON.stringify(args))
})

function run(cwd, ...args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd, env: baseEnv })
}

// Repo con la rama base, una rama de tarea en su propio worktree y un commit en ella.
function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-task-merge-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const main = path.join(dir, 'main')
  const wt = path.join(dir, 'wt')
  fs.mkdirSync(path.join(main, '.coordinacion'), { recursive: true })
  const git = (...args) => execFileSync('git', ['-C', main, ...args], { encoding: 'utf8', env: baseEnv }).trim()
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(main, '.coordinacion', 'cuadrilla.json'), JSON.stringify({
    version: 1, cuadrillaVersion: '0.1.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null }, e2eTriggers: [],
  }))
  fs.writeFileSync(path.join(main, '.coordinacion', 'estado.md'), '## H1\nlínea previa\n\n## Por dónde continuar\n1. x\n')
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: first')
  git('worktree', 'add', '-q', '-b', 'feat/h1-side', wt, 'main')
  fs.writeFileSync(path.join(wt, 'side.txt'), 'x')
  execFileSync('git', ['-C', wt, 'add', '-A'], { env: baseEnv })
  execFileSync('git', ['-C', wt, ...c, 'commit', '-q', '-m', 'feat: side'], { env: baseEnv })
  return { main, wt, git }
}

test('rejects bad arguments with exit code 2', t => {
  const { main } = repo(t)
  const result = run(main, '--task', 'APP TASK B9')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /usage:/)
  assert.match(result.stderr, /task-merge\.mjs is deprecated; use task-close\.mjs/)
})

test('refuses an unknown area, a missing branch or the base branch without touching anything', t => {
  const { main, git } = repo(t)
  const head = git('rev-parse', 'HEAD')
  const cases = [
    [['--task', 'WEB TASK B9', ...ok.slice(2)], /area WEB is not in config\.areas/],
    [[...ok.slice(0, 4), '--branch', 'feat/none', ...ok.slice(6)], /branch feat\/none does not exist/],
    [[...ok.slice(0, 4), '--branch', 'main', ...ok.slice(6)], /is the base branch/],
  ]
  for (const [args, message] of cases) {
    const result = run(main, ...args)
    assert.equal(result.status, 2, result.stderr)
    assert.match(result.stderr, message)
  }
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('refuses a dirty main tree or a dirty task worktree with exit code 2', t => {
  const { main, wt, git } = repo(t)
  const head = git('rev-parse', 'HEAD')
  fs.writeFileSync(path.join(wt, 'loose.txt'), 'x')
  let result = run(main, ...ok)
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /worktree .* is not clean/)
  fs.rmSync(path.join(wt, 'loose.txt'))
  fs.writeFileSync(path.join(main, 'loose.txt'), 'x')
  result = run(main, ...ok)
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /main tree is not clean/)
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('refuses to run outside the main tree', t => {
  const { wt } = repo(t)
  const result = run(wt, ...ok)
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /runs in the main tree/)
})

test('refuses a conflicting merge with exit code 1 and leaves the base as it was', t => {
  const { main, git } = repo(t)
  fs.writeFileSync(path.join(main, 'side.txt'), 'conflict')
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'feat: base side')
  const head = git('rev-parse', 'HEAD')
  const result = run(main, ...ok)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /does not merge cleanly/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain'), '')
  assert.match(git('branch', '--list', 'feat/h1-side'), /feat\/h1-side/)
})

test('merges, removes worktree and branch, and records the task', t => {
  const { main, wt, git } = repo(t)
  const runs = path.join(main, '.git', 'cuadrilla', 'runs.jsonl')
  fs.mkdirSync(path.dirname(runs), { recursive: true })
  const code = codeHash(mergeTree('main', 'feat/h1-side', main).tree, main)
  fs.writeFileSync(runs, `${JSON.stringify({ v: 1, id: 'r1', at: '2026-12-13T10:00:00.000Z', kind: 'check', command: 'true', sha: 'a'.repeat(40), code, branch: 'feat/h1-side', dirty: false, ok: true, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [] })}\n`)
  const result = spawnSync(process.execPath, [script, ...ok], {
    encoding: 'utf8', cwd: main, env: { ...baseEnv, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' },
  })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.equal(git('log', '-1', '--format=%s', 'HEAD~1'), 'merge: h1 app task b9 add the Side')
  assert.equal(git('log', '-1', '--format=%s'), 'docs: record app task b9 done')
  assert.equal(fs.existsSync(wt), false)
  assert.equal(git('branch', '--list', 'feat/h1-side'), '')
  assert.match(fs.readFileSync(path.join(main, '.coordinacion/estado.md'), 'utf8'), /^APP TASK B9 DONE /m)
  assert.equal(git('status', '--porcelain'), '')
})
