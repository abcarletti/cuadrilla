// Tests for task-close.mjs on temporary repositories: the scripts are copied into `.coordinacion/scripts` with a
// task-done double that exits with the codes it is given, and the template hooks are installed. Own TMPDIR, so the
// merge lock of this machine is never touched.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { codeHash } from './lib/runs.mjs'
import { mergeTree } from './merge-check-guard.mjs'
import './lib/test-git-env.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const CHECK = 'npm run check'
const TASK = 'APP TASK B9'
const args = ['--task', TASK, '--milestone', 'H1', '--branch', 'feat/h1-side', '--title', 'add the Side']

const DOUBLE = `import fs from 'node:fs'
const file = process.env.DONE_CODES
const codes = fs.readFileSync(file, 'utf8').split('\\n').filter(Boolean)
const code = Number(codes.shift() ?? 0)
fs.writeFileSync(file, codes.map(c => c + '\\n').join(''))
fs.appendFileSync(process.env.DONE_CALLS, process.argv.slice(2).join(' ') + '\\n')
process.exit(code)
`

function sandbox(t, { doneCodes = [0], green = true, hooks = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-task-close-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const tmp = path.join(dir, 'tmp')
  const main = path.join(dir, 'main')
  const wt = path.join(dir, 'wt')
  fs.mkdirSync(tmp)
  fs.mkdirSync(path.join(main, '.coordinacion'), { recursive: true })
  const calls = path.join(dir, 'done-calls')
  const codesFile = path.join(dir, 'done-codes')
  fs.writeFileSync(codesFile, doneCodes.map(c => `${c}\n`).join(''))
  const env = {
    ...process.env, TMPDIR: tmp, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t.invalid',
    DONE_CODES: codesFile, DONE_CALLS: calls, TASK_CLOSE_RETRY_SECONDS: '0',
  }
  for (const name of Object.keys(env)) if (name.startsWith('GIT_') && !/^GIT_(CONFIG_|AUTHOR_|COMMITTER_)/.test(name)) delete env[name]
  const git = (cwd, ...a) => {
    const r = spawnSync('git', ['-c', 'commit.gpgsign=false', ...a], { cwd, env, encoding: 'utf8' })
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  git(main, 'init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(main, '.coordinacion', 'cuadrilla.json'), JSON.stringify({
    version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: CHECK, e2e: null, stress: null }, e2eTriggers: [],
  }))
  const scripts = path.join(main, '.coordinacion', 'scripts')
  fs.cpSync(here, scripts, { recursive: true, filter: src => !src.endsWith('.test.mjs') })
  fs.writeFileSync(path.join(scripts, 'task-done.mjs'), DOUBLE)
  fs.cpSync(path.join(here, '..', 'templates', 'hooks'), path.join(main, '.coordinacion', 'hooks'), { recursive: true })
  fs.writeFileSync(path.join(main, 'base.txt'), 'base\n')
  git(main, 'add', '-A')
  git(main, 'commit', '-q', '-m', 'chore: first')
  git(main, 'config', 'core.hooksPath', hooks ? '.coordinacion/hooks' : '/dev/null')
  git(main, 'worktree', 'add', '-q', '-b', 'feat/h1-side', wt, 'main')
  fs.writeFileSync(path.join(wt, 'side.txt'), 'x\n')
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: side')
  if (green) {
    const file = path.join(main, '.git', 'cuadrilla', 'runs.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const code = codeHash(mergeTree('main', 'feat/h1-side', main).tree, main)
    fs.writeFileSync(file, `${JSON.stringify({ v: 1, id: 'r1', at: '2026-12-13T10:00:00.000Z', kind: 'check', command: CHECK, sha: 'a'.repeat(40), code, branch: 'feat/h1-side', dirty: false, ok: true, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [] })}\n`)
  }
  const run = (extra = [], over = {}) =>
    spawnSync(process.execPath, [path.join(scripts, 'task-close.mjs'), ...args, ...extra], { cwd: main, env: { ...env, ...over }, encoding: 'utf8' })
  const doneCalls = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter(Boolean) : [])
  const merges = () => git(main, 'rev-list', '--merges', '--count', 'HEAD')
  const lockDir = () =>
    spawnSync(process.execPath, ['--input-type=module', '-e', `import { lockDir } from '${pathToFileURL(path.join(scripts, 'lib', 'lock.mjs')).href}'; console.log(lockDir('merge'))`], {
      cwd: main, env, encoding: 'utf8',
    }).stdout.trim()
  return { dir, main, wt, env, git, run, doneCalls, merges, lockDir }
}

test('merges through the real hooks, removes worktree and branch, runs task-done once and frees the lock', t => {
  const s = sandbox(t)
  const r = s.run()
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.equal(s.git(s.main, 'log', '-1', '--format=%s'), 'merge: h1 app task b9 add the Side')
  assert.equal(s.merges(), '1')
  assert.deepEqual(s.doneCalls(), [`--task ${TASK}`])
  assert.equal(fs.existsSync(s.wt), false)
  assert.equal(s.git(s.main, 'branch', '--list', 'feat/h1-side'), '')
  assert.equal(fs.existsSync(s.lockDir()), false)
})

test('retries task-done while it exits 75, holding the lock, and merges once', t => {
  const s = sandbox(t, { doneCodes: [75, 75, 0] })
  const r = s.run()
  assert.equal(r.status, 0, r.stderr)
  assert.equal(s.doneCalls().length, 3)
  assert.equal(s.merges(), '1')
  assert.equal(fs.existsSync(s.lockDir()), false)
})

test('a task-done interrupted with 130 is not retried and leaves the next: line', t => {
  const s = sandbox(t, { doneCodes: [130] })
  const r = s.run()
  assert.equal(r.status, 130)
  assert.equal(s.doneCalls().length, 1)
  assert.equal(s.merges(), '1')
  assert.match(r.stderr, /\nnext: the merge is in; run task-done\.mjs --task "APP TASK B9" before any other merge\n$/)
  assert.equal(fs.existsSync(s.lockDir()), false)
})

test('a task-done that exits with another code after a 75 exits with it', t => {
  const s = sandbox(t, { doneCodes: [75, 1] })
  const r = s.run()
  assert.equal(r.status, 1)
  assert.equal(s.doneCalls().length, 2)
  assert.match(r.stderr, /next: the merge is in/)
})

test('without a green check of the merged code it neither merges nor holds the lock', t => {
  const s = sandbox(t, { green: false })
  const head = s.git(s.main, 'rev-parse', 'HEAD')
  const r = s.run()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no green check/)
  assert.match(r.stderr, /\nnext: /)
  assert.equal(s.git(s.main, 'rev-parse', 'HEAD'), head)
  assert.equal(s.doneCalls().length, 0)
  assert.equal(fs.existsSync(s.lockDir()), false)
})

test('--dry-run prints the steps and changes nothing', t => {
  const s = sandbox(t)
  const head = s.git(s.main, 'rev-parse', 'HEAD')
  const r = s.run(['--dry-run'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /merge lock/)
  assert.match(r.stdout, /merge-check-guard: ok/)
  assert.match(r.stdout, /git merge --no-ff feat\/h1-side -m "merge: h1 app task b9 add the Side"/)
  assert.match(r.stdout, /task-done\.mjs --task "APP TASK B9"/)
  assert.equal(s.git(s.main, 'rev-parse', 'HEAD'), head)
  assert.equal(s.git(s.main, 'rev-parse', '--verify', '-q', 'refs/heads/feat/h1-side').length, 40)
  assert.equal(fs.existsSync(s.wt), true)
  assert.equal(s.doneCalls().length, 0)
  assert.equal(fs.existsSync(s.lockDir()), false)
})

test('gives up with 75 and a next: line when the merge lock stays busy', t => {
  const s = sandbox(t)
  const owner = spawn('sleep', ['60'], { stdio: 'ignore' })
  t.after(() => owner.kill('SIGKILL'))
  const dir = s.lockDir()
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: owner.pid, childPid: null, cwd: '/x', startedAt: 'now' }))
  const head = s.git(s.main, 'rev-parse', 'HEAD')
  const r = s.run([], { TASK_CLOSE_LOCK_WAIT_SECONDS: '1' })
  assert.equal(r.status, 75)
  assert.match(r.stderr, /\nnext: .*\n$/)
  assert.equal(s.git(s.main, 'rev-parse', 'HEAD'), head)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')).pid, owner.pid)
})

test('a usage error exits 2 with a next: line', t => {
  const s = sandbox(t)
  const r = spawnSync(process.execPath, [path.join(s.main, '.coordinacion', 'scripts', 'task-close.mjs'), '--task', TASK], { cwd: s.main, env: s.env, encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: task-close\.mjs/)
  assert.match(r.stderr, /\nnext: /)
})

test('without hooks, the guard alone refuses a merge with no green check and frees the lock', t => {
  const s = sandbox(t, { green: false, hooks: false })
  const head = s.git(s.main, 'rev-parse', 'HEAD')
  const r = s.run()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /merge-check-guard: no green check/)
  assert.equal(s.git(s.main, 'rev-parse', 'HEAD'), head)
  assert.equal(s.merges(), '0')
  assert.equal(s.doneCalls().length, 0)
  assert.equal(fs.existsSync(s.lockDir()), false)
})

test('an invalid wait or retry setting exits 2 before taking the lock or merging', t => {
  const s = sandbox(t)
  const head = s.git(s.main, 'rev-parse', 'HEAD')
  for (const over of [{ TASK_CLOSE_RETRY_SECONDS: 'abc' }, { TASK_CLOSE_LOCK_WAIT_SECONDS: '-1' }]) {
    const r = s.run([], over)
    assert.equal(r.status, 2, r.stderr)
    assert.match(r.stderr, /must be a number of seconds/)
    assert.match(r.stderr, /\nnext: /)
    assert.equal(s.git(s.main, 'rev-parse', 'HEAD'), head)
    assert.equal(s.doneCalls().length, 0)
    assert.equal(fs.existsSync(s.lockDir()), false)
  }
})

// Reported on 1.0.0-alpha.1: the first task of the next milestone points `commands.check` at run-with-deadline. Its
// check is recorded by run.mjs with the new command; the main tree still has the old one, which may no longer run.
// Reported on 1.0.0-alpha.2: the project test that checks those commands changes in the same task (it cannot go in the
// update branch, where it would be code after the close).
test('a task that changes commands.check and a project test closes with a green check of the new command, not of the old one', t => {
  const NEW_CHECK = 'node .coordinacion/scripts/run-with-deadline.mjs 600 -- npm run check'
  const s = sandbox(t, { green: false })
  const file = path.join(s.wt, '.coordinacion', 'cuadrilla.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), commands: { check: NEW_CHECK, e2e: null, stress: null } }))
  fs.mkdirSync(path.join(s.wt, 'scripts'), { recursive: true })
  fs.writeFileSync(path.join(s.wt, 'scripts', 'e2e-lock.test.mjs'), "// checks commands.check runs through run-with-deadline\nexport {}\n")
  s.git(s.wt, 'add', '-A')
  s.git(s.wt, 'commit', '-q', '-m', 'chore: point the check at run-with-deadline')
  const code = codeHash(mergeTree('main', 'feat/h1-side', s.main).tree, s.main)
  const runs = path.join(s.main, '.git', 'cuadrilla', 'runs.jsonl')
  fs.mkdirSync(path.dirname(runs), { recursive: true })
  const green = (id, command) =>
    fs.appendFileSync(runs, `${JSON.stringify({ v: 1, id, at: '2026-12-13T10:00:00.000Z', kind: 'check', command, sha: 'a'.repeat(40), code, branch: 'feat/h1-side', dirty: false, ok: true, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [] })}\n`)
  const head = s.git(s.main, 'rev-parse', 'HEAD')
  green('old', CHECK)
  const refused = s.run()
  assert.equal(refused.status, 1, refused.stdout)
  assert.match(refused.stderr, /merge-check-guard: no green check on the code that merging feat\/h1-side into main/)
  assert.equal(s.git(s.main, 'rev-parse', 'HEAD'), head)
  green('new', NEW_CHECK)
  const r = s.run()
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.match(r.stdout, /merge-check-guard: ok \(check new /)
  assert.match(r.stderr, /changes commands\.check from "npm run check" to "node \.coordinacion\/scripts\/run-with-deadline\.mjs 600 -- npm run check"/)
  assert.equal(s.git(s.main, 'show', 'HEAD:scripts/e2e-lock.test.mjs').length > 0, true)
  assert.equal(s.merges(), '1')
  assert.deepEqual(s.doneCalls(), [`--task ${TASK}`])
})
