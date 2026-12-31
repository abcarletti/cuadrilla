// Pruebas de runs.mjs: memoria de ejecuciones, análisis de fallos, variables prohibidas y recuentos de verdes y rojos.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CODE_EXEMPT } from './evidence.mjs'
import {
  appendRun,
  cleanEnv,
  codeHash,
  envFileKeys,
  explanationOf,
  forbiddenEnvProblems,
  greenCount,
  isAncestor,
  newRunId,
  parseFailures,
  pendingEntries,
  pendingIds,
  playwrightRetried,
  readRuns,
  reusedRepeats,
  runAndRecord,
  runShell,
  runsDir,
  runsFile,
  unexplainedReds,
  unresolvedReds,
  workingState,
  writeRunLog,
} from './runs.mjs'
import { repeatReuse, repeatTemplatesAt, testOnlyDiff } from './tests-only.mjs'

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  // Sin mantenimiento automático: el `git maintenance --detach` de cada commit puede escribir en el repo
  // mientras `rmSync` lo borra (ENOTEMPTY).
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
}

// Repositorio temporal con un commit; devuelve el directorio, `git` y `write` (escribe un fichero relativo).
function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-runs-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), text)
  }
  git('init', '-q', '-b', 'main')
  write('src/a.js', 'a\n')
  write('README.md', 'r\n')
  write('docs/x.md', 'x\n')
  write('.coordinacion/estado.md', 'e\n')
  write('.coordinacion/cuadrilla.json', '{}\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  const commit = (file, text, message = 'chore: change') => {
    write(file, text)
    git('add', '-A')
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD').trim()
  }
  return { dir, git, write, commit }
}

const rec = (partial = {}) => ({
  v: 1, id: 'r' + Math.random().toString(36).slice(2, 8), at: '2026-11-10T10:00:00.000Z', kind: 'check', command: 'c', sha: 'S', code: 'C',
  branch: 'main', dirty: false, ok: true, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [], ...partial,
})

const ids = (out, root = '/r') => parseFailures(out, root)
test('parseFailures reads Go failures with their package, ignoring subtests', () => {
  const out = ['@x/api:test: --- FAIL: TestBad (0.00s)', '@x/api:test:     --- FAIL: TestBad/sub (0.00s)',
    '@x/api:test: FAIL', '@x/api:test: FAIL\texample.com/m/a\t0.331s'].join('\n')
  assert.deepEqual(ids(out), { failures: ['go:example.com/m/a:TestBad'], unidentified: [] })
})
test('parseFailures reads the running tests of a Go timeout', () => {
  const out = 'panic: test timed out after 1s\n\trunning tests:\n\t\tTestSlow (1s)\n\ngoroutine 22 [running]:\nFAIL\texample.com/m/b\t1.2s'
  assert.deepEqual(ids(out).failures, ['go:example.com/m/b:TestSlow'])
})
test('parseFailures keeps a Go package without a named test as unidentified', () => {
  assert.deepEqual(ids('FAIL\texample.com/m/c [build failed]'), { failures: [], unidentified: ['go:example.com/m/c'] })
})
test('parseFailures reads Vitest and Jest file failures, with prefix, projects and colours', () => {
  const out = ['@x/web:test:  FAIL  src/a.test.tsx > grupo > caso', 'FAIL src/b.spec.ts', ' FAIL  |ui| src/d.test.ts > x',
    '@x/ui:test: \u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m src/c.test.ts\u001b[2m > \u001b[22mx'].join('\n')
  assert.deepEqual(ids(out).failures, ['js::src/b.spec.ts', 'js::src/d.test.ts', 'js:@x/ui:src/c.test.ts', 'js:@x/web:src/a.test.tsx'])
})
test('parseFailures reads node:test failures in spec and TAP form', () => {
  const out = "test at scripts/x.test.mjs:4:1\n  location: '/r/scripts/y.test.mjs:4:1'"
  assert.deepEqual(ids(out).failures, ['node:scripts/x.test.mjs', 'node:scripts/y.test.mjs'])
})
test('parseFailures reads Playwright failures with and without a project, without the line', () => {
  const out = '@x/web:e2e:   ✘   3 [mobile] › e2e/a11y.spec.ts:84:1 › la marca (3.9s)\n  ✘  1 e2e/b.spec.ts:3:1 › falla (1s)'
  assert.deepEqual(ids(out).failures, ['playwright:::e2e/b.spec.ts', 'playwright:@x/web:mobile:e2e/a11y.spec.ts'])
})
test('parseFailures of passing output is empty', () => {
  assert.deepEqual(ids('ok  \texample.com/m/a\t0.1s\n ✓ src/a.test.ts (3 tests)\n  36 passed (2.0m)'), { failures: [], unidentified: [] })
})
test('parseFailures discards an identifier with a colon inside a field', () => {
  assert.deepEqual(ids('FAIL\texample.com/m/a:b\t0.1s\n--- FAIL: TestX (0s)\n').failures, [])
  assert.deepEqual(ids('  ✘  1 e2e/a:b.spec.ts:3:1 › t').failures, [])
})
test('forbiddenEnvProblems counts a variable only when it has a value', () => {
  const envFiles = [{ file: '.env', text: 'A=\nB=x\nexport C="y"\n' }]
  assert.equal(forbiddenEnvProblems({ forbidden: ['A', 'B', 'C', 'D'], env: { D: '' }, envFiles }).length, 2)
  assert.equal(forbiddenEnvProblems({ forbidden: ['D'], env: { D: '1' }, envFiles: [] }).length, 1)
})

test('envFileKeys reads names and tells which values are empty', () => {
  const keys = envFileKeys('# c\nA=\nB = x\nexport C="y"\nD=""\nE=\'\'\nnot a var\n')
  assert.deepEqual(keys, [
    { name: 'A', empty: true },
    { name: 'B', empty: false },
    { name: 'C', empty: false },
    { name: 'D', empty: true },
    { name: 'E', empty: true },
  ])
})

test('cleanEnv drops the make variables and keeps the rest', () => {
  const env = cleanEnv({ MAKEFLAGS: 'X=1', MFLAGS: 'a', MAKEOVERRIDES: 'X=1', MAKELEVEL: '1', PATH: '/bin', E2E_ARGS: 'y' })
  assert.deepEqual(env, { PATH: '/bin', E2E_ARGS: 'y' })
})

test('playwrightRetried lists the files with a retried pass', () => {
  const out = '@x/web:e2e:   ✓   2 [m] › e2e/x.spec.ts:3:1 › t (retry #1) (1.2s)\n  ✓  3 e2e/y.spec.ts:1:1 › u (retry #2)\n  ✓  4 e2e/z.spec.ts:1:1 › v (1s)'
  assert.deepEqual(playwrightRetried(out).sort(), ['playwright:::e2e/y.spec.ts', 'playwright:@x/web:m:e2e/x.spec.ts'])
})

test('newRunId is unique and sortable text', () => {
  assert.match(newRunId(), /^[0-9a-z]+-[0-9a-f]{6}$/)
  assert.notEqual(newRunId(), newRunId())
})

test('codeHash ignores .coordinacion and docs but not other files', t => {
  const { dir, git, commit } = repo(t)
  const first = git('rev-parse', 'HEAD').trim()
  const hash = codeHash(first, dir)
  assert.match(hash, /^[0-9a-f]{64}$/)
  const docsOnly = commit('docs/x.md', 'changed\n', 'docs: x')
  const state = commit('.coordinacion/estado.md', 'changed\n', 'docs: state')
  assert.equal(codeHash(docsOnly, dir), hash)
  assert.equal(codeHash(state, dir), hash)
  const src = commit('src/a.js', 'changed\n', 'feat: a')
  assert.notEqual(codeHash(src, dir), hash)
  const readme = commit('README.md', 'changed\n', 'docs: readme')
  assert.notEqual(codeHash(readme, dir), codeHash(src, dir))
})

test('workingState marks dirty only for code paths, including untracked files, renames and the config', t => {
  const { dir, git, write } = repo(t)
  const clean = workingState(dir)
  assert.equal(clean.dirty, false)
  assert.equal(clean.branch, 'main')
  assert.equal(clean.sha, git('rev-parse', 'HEAD').trim())
  assert.equal(clean.code, codeHash(clean.sha, dir))
  write('docs/x.md', 'changed\n')
  assert.equal(workingState(dir).dirty, false)
  write('src/new.js', 'n\n')
  assert.equal(workingState(dir).dirty, true)
  fs.rmSync(path.join(dir, 'src/new.js'))
  assert.equal(workingState(dir).dirty, false)
  git('mv', 'src/a.js', 'docs/a.js')
  assert.equal(workingState(dir).dirty, true)
  git('mv', 'docs/a.js', 'src/a.js')
  assert.equal(workingState(dir).dirty, false)
  write('.coordinacion/cuadrilla.json', '{"x":1}\n')
  assert.equal(workingState(dir).dirty, true)
  git('checkout', '-q', '--', '.coordinacion/cuadrilla.json')
  git('checkout', '-q', '--detach')
  assert.equal(workingState(dir).branch, null)
})

test('runsDir and runsFile point inside the git common dir, shared by every worktree', t => {
  const { dir, git } = repo(t)
  const other = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'feat/x', other)
  assert.equal(runsDir(dir), path.join(dir, '.git', 'cuadrilla'))
  assert.equal(runsDir(other), path.join(dir, '.git', 'cuadrilla'))
  assert.equal(runsFile(other), path.join(dir, '.git', 'cuadrilla', 'runs.jsonl'))
})

test('writeRunLog writes the log of a red run under the shared memory directory and returns its path', t => {
  const { dir, git } = repo(t)
  const other = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'feat/x', other)
  const file = writeRunLog(other, 'abc-123', 'la salida\n')
  assert.equal(file, path.join(dir, '.git', 'cuadrilla', 'logs', 'abc-123.log'))
  assert.equal(fs.readFileSync(file, 'utf8'), 'la salida\n')
})

test('appendRun and readRuns round-trip and skip a corrupted line', t => {
  const { dir } = repo(t)
  const file = runsFile(dir)
  assert.deepEqual(readRuns(file), { records: [], invalid: 0 })
  const first = appendRun(file, rec())
  fs.appendFileSync(file, '{"v":1,\n')
  appendRun(file, rec({ kind: 'e2e', ok: false, id: 'fixed', at: '2026-01-01T00:00:00.000Z' }))
  const { records, invalid } = readRuns(file)
  assert.equal(records.length, 2)
  assert.equal(invalid, 1)
  for (const r of records) {
    assert.equal(r.v, 1)
    assert.equal(typeof r.id, 'string')
    assert.equal(typeof r.at, 'string')
  }
  assert.equal(records[0].id, first.id)
  assert.equal(records[1].id, 'fixed')
  assert.equal(records[1].at, '2026-01-01T00:00:00.000Z')
})

test('isAncestor tells ancestors apart and treats an unknown sha as false', t => {
  const { dir, git, commit } = repo(t)
  const first = git('rev-parse', 'HEAD').trim()
  const second = commit('src/a.js', 'b\n')
  assert.equal(isAncestor(first, second, dir), true)
  assert.equal(isAncestor(second, first, dir), false)
  assert.equal(isAncestor('0'.repeat(40), second, dir), false)
})

test('runShell reports the exit code, the output and no interruption', async () => {
  const result = await runShell('echo hola; exit 3', { cwd: os.tmpdir(), echo: false })
  assert.equal(result.exitCode, 3)
  assert.equal(result.signal, null)
  assert.equal(result.interrupted, false)
  assert.match(result.output, /hola/)
})

test('runShell reports a child killed by a signal as 128 + signal', async () => {
  const result = await runShell('kill -TERM $$', { cwd: os.tmpdir(), echo: false })
  assert.equal(result.exitCode, 143)
  assert.equal(result.signal, 'SIGTERM')
})

test('runShell marks an interrupted run and never reports it with exit code 0 even if the runner traps the signal', async () => {
  const pending = runShell("trap '' INT; sleep 0.5; exit 0", { cwd: os.tmpdir(), echo: false })
  setTimeout(() => process.kill(process.pid, 'SIGINT'), 200)
  const result = await pending
  assert.equal(result.interrupted, true)
  assert.equal(result.exitCode, 130)
})


test('greenCount weighs stress, filters by command and ignores dirty runs, other code and reds', () => {
  const commands = { check: 'c', stress: 's' }
  const records = [
    rec({ kind: 'check', command: 'c', code: 'C' }),
    rec({ kind: 'stress', command: 's', code: 'C' }),
    rec({ kind: 'stress', command: 's', code: 'C', dirty: true }),
    rec({ kind: 'stress', command: 'true', code: 'C' }),
    rec({ kind: 'check', command: 'c', code: 'D' }),
    rec({ kind: 'check', command: 'c', code: 'C', ok: false, exitCode: 1 }),
    rec({ kind: 'e2e', command: 'e', code: 'C' }),
  ]
  assert.equal(greenCount(records, { code: 'C', stressSuites: 10, commands }), 11)
})

test('explanationOf returns the reason of the note of a run', () => {
  const red = rec({ id: 'red1', ok: false })
  const records = [red, { v: 1, id: 'n1', at: red.at, kind: 'note', run: 'red1', reason: 'Docker estaba parado', sha: 'S', code: 'C', branch: 'main' }]
  assert.equal(explanationOf(records, 'red1'), 'Docker estaba parado')
  assert.equal(explanationOf(records, 'other'), null)
})

test('unexplainedReds skips explained and dirty runs, and keeps reds without ids', () => {
  const explained = rec({ id: 'e', ok: false, failures: ['a'] })
  const dirty = rec({ id: 'd', ok: false, dirty: true })
  const bare = rec({ id: 'b', ok: false, failures: [] })
  const other = rec({ id: 'o', ok: false, code: 'D' })
  const records = [explained, dirty, bare, other, { v: 1, id: 'n', at: explained.at, kind: 'note', run: 'e', reason: 'Docker estaba parado', sha: 'S', code: 'C', branch: 'main' }]
  assert.deepEqual(unexplainedReds(records, 'C').map(r => r.id), ['b'])
})

const T1 = '2026-11-10T10:00:00.000Z'
const T2 = '2026-11-10T11:00:00.000Z'
const T3 = '2026-11-10T12:00:00.000Z'
const since = new Date('2026-11-01T00:00:00.000Z')
const opts = { code: 'C', since, repeatTimes: 50, maxRepeatIds: 10, commands: { check: 'c', stress: 's' }, isAncestor: () => false }
const repeat = (partial = {}) => rec({ kind: 'repeat', command: 'x', target: 'b', times: 50, passes: 50, code: 'C', at: T3, ...partial })

test('unresolvedReds requires a later green repeat of every failure on the closing code', () => {
  const red = rec({ id: 'R', ok: false, code: 'X', at: T1, failures: ['a', 'b'] })
  const repA = repeat({ target: 'a', at: T2 })
  const missing = records => unresolvedReds(records, opts).map(r => r.missing)
  assert.deepEqual(missing([red, repA]), [['b']])
  assert.deepEqual(missing([red, repA, repeat({ times: 49, passes: 49 })]), [['b']])
  assert.deepEqual(missing([red, repA, repeat({ code: 'X' })]), [['b']])
  assert.deepEqual(missing([red, repA, repeat({ at: '2026-11-10T09:00:00.000Z' })]), [['b']])
  assert.deepEqual(missing([red, repA, repeat({ ok: false, passes: 20 })]), [['b']])
  assert.deepEqual(missing([red, repA, repeat()]), [])
  const result = unresolvedReds([red, repA], opts)
  assert.equal(result[0].run.id, 'R')
  assert.equal(result[0].block, false)
  assert.equal(result[0].flaky, false)
})

test('unresolvedReds with rules 3 and a repeatLoad: js and playwright reds need a repeat made under that load', () => {
  const load = 'sleep 600'
  const o = { ...opts, rules: 3, repeatLoad: load }
  const missing = (records, extra = {}) => unresolvedReds(records, { ...o, ...extra }).map(r => r.missing)
  for (const id of ['js:web:a.test.ts', 'playwright:web:chromium:a.spec.ts']) {
    const red = rec({ id: 'R', ok: false, code: 'X', at: T1, failures: [id] })
    assert.deepEqual(missing([red, repeat({ target: id })]), [[id]], 'a repeat without load settles nothing')
    assert.deepEqual(missing([red, repeat({ target: id, load: 'other' })]), [[id]])
    assert.deepEqual(missing([red, repeat({ target: id, load, loadEnded: true })]), [[id]])
    assert.deepEqual(missing([red, repeat({ target: id, load })]), [])
    assert.deepEqual(missing([red, repeat({ target: id })], { rules: 2 }), [], 'rules below 3 do not change')
    assert.deepEqual(missing([red, repeat({ target: id })], { repeatLoad: null }), [], 'no repeatLoad does not change')
  }
  for (const id of ['go:pkg:TestA', 'node:a.test.mjs']) {
    const red = rec({ id: 'R', ok: false, code: 'X', at: T1, failures: [id] })
    assert.deepEqual(missing([red, repeat({ target: id })]), [], `${id} is settled as before`)
  }
})

test('unresolvedReds skips reds before the opening, explained ones and those on the closing code', () => {
  const before = rec({ id: 'B', ok: false, code: 'X', at: '2026-10-01T00:00:00.000Z', failures: ['a'] })
  const explained = rec({ id: 'E', ok: false, code: 'X', at: T1, failures: ['a'] })
  const own = rec({ id: 'O', ok: false, code: 'C', at: T1, failures: ['a'] })
  const note = { v: 1, id: 'n', at: T2, kind: 'note', run: 'E', reason: 'Docker estaba parado', sha: 'S', code: 'C', branch: 'main' }
  assert.deepEqual(unresolvedReds([before, explained, own, note], opts), [])
})

test('unresolvedReds ignores reds without identified tests on earlier code, except flaky ones', () => {
  const plain = rec({ id: 'P', ok: false, code: 'X', at: T1, failures: [], unidentified: ['go:example.com/m/c'] })
  assert.deepEqual(unresolvedReds([plain], opts), [])
  const flaky = rec({ id: 'F', ok: false, flaky: true, code: 'X', at: T1, failures: [] })
  const result = unresolvedReds([flaky], opts)
  assert.equal(result.length, 1)
  assert.equal(result[0].flaky, true)
  assert.deepEqual(result[0].missing, [])
  const note = { v: 1, id: 'n', at: T2, kind: 'note', run: 'F', reason: 'Docker estaba parado', sha: 'S', code: 'C', branch: 'main' }
  assert.deepEqual(unresolvedReds([flaky, note], opts), [])
})

test('unresolvedReds settles a block failure with a later green check on a descendant commit', () => {
  const many = Array.from({ length: 11 }, (_, i) => `t${i}`)
  const red = rec({ id: 'R', ok: false, code: 'X', sha: 'S1', at: T1, failures: many })
  const alone = unresolvedReds([red], opts)
  assert.equal(alone.length, 1)
  assert.equal(alone[0].block, true)
  assert.deepEqual(alone[0].missing, [])
  const green = rec({ kind: 'check', command: 'c', sha: 'S2', code: 'C', at: T2 })
  assert.deepEqual(unresolvedReds([red, green], { ...opts, isAncestor: (a, b) => a === 'S1' && b === 'S2' }), [])
  assert.equal(unresolvedReds([red, green], { ...opts, isAncestor: () => false }).length, 1)
  assert.equal(unresolvedReds([red, rec({ kind: 'check', command: 'otro', sha: 'S2', at: T2 })], { ...opts, isAncestor: () => true }).length, 1)
})

test('pendingIds returns the unique missing ids, sorted', () => {
  const r1 = rec({ id: 'R1', ok: false, code: 'X', at: T1, failures: ['b', 'a'] })
  const r2 = rec({ id: 'R2', ok: false, code: 'X', at: T2, failures: ['b', 'c'] })
  assert.deepEqual(pendingIds([r1, r2], opts), ['a', 'b', 'c'])
})

test('appendRun does not glue a new record to a line cut without its newline', t => {
  const { dir } = repo(t)
  const file = runsFile(dir)
  appendRun(file, rec({ id: 'verde' }))
  fs.appendFileSync(file, '{"v":1,"id":"cortado"')
  appendRun(file, rec({ kind: 'e2e', ok: false, id: 'rojo' }))
  const { records, invalid } = readRuns(file)
  assert.deepEqual(records.map(r => r.id), ['verde', 'rojo'])
  assert.equal(invalid, 1)
})

test('appendRun keeps a hand-edited last record that lost its final newline', t => {
  const { dir } = repo(t)
  const file = runsFile(dir)
  appendRun(file, rec({ id: 'a' }))
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').trimEnd())
  appendRun(file, rec({ id: 'b' }))
  const { records, invalid } = readRuns(file)
  assert.deepEqual(records.map(r => r.id), ['a', 'b'])
  assert.equal(invalid, 0)
})

test('readRuns counts as invalid every line that is not a well-formed record', t => {
  const { dir } = repo(t)
  const file = runsFile(dir)
  const good = rec({ id: 'good' })
  const lines = [
    JSON.stringify(good),
    '[]',
    '1',
    'null',
    '{"v":1,"id":"x","at":"2026-11-17T00:00:00Z","kind":"check"}',
    JSON.stringify({ ...good, id: 'v2', v: 2 }),
    JSON.stringify({ ...good, id: 'badat', at: 'ayer' }),
    JSON.stringify({ ...good, id: 'badok', ok: 'yes' }),
    JSON.stringify({ ...good, id: 'badfail', failures: [1] }),
    JSON.stringify({ ...good, id: 'nofail', failures: undefined }),
    JSON.stringify({ v: 1, id: 'note-bad', at: good.at, kind: 'note', run: 'good' }),
    JSON.stringify({ v: 1, id: 'note-ok', at: good.at, kind: 'note', run: 'good', reason: 'Docker estaba parado' }),
    JSON.stringify({ v: 1, id: 'other', at: good.at, kind: 'future-kind' }),
  ]
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.join('\n') + '\n')
  const { records, invalid } = readRuns(file)
  assert.deepEqual(records.map(r => r.id), ['good', 'note-ok', 'other'])
  assert.equal(invalid, lines.length - 3)
})

test('codeHash ignores every entry of CODE_EXEMPT, whatever the list holds', t => {
  const { dir, commit } = repo(t)
  const base = codeHash('HEAD', dir)
  for (const prefix of CODE_EXEMPT) {
    const sha = commit(`${prefix}extra-${prefix.replace(/\W/g, '')}.md`, 'x\n', `docs: touch ${prefix}`)
    assert.equal(codeHash(sha, dir), base, prefix)
  }
})

const rules2 = { ...opts, rules: 2 }

test('unresolvedReds keeps a dirty red that identifies a test (rules 2) and ignores it by default (rules 1)', () => {
  const dirty = rec({ id: 'R', ok: false, code: 'X', at: T1, failures: ['a'], dirty: true })
  assert.deepEqual(unresolvedReds([dirty], opts), [])
  assert.deepEqual(unresolvedReds([dirty], rules2).map(r => r.missing), [['a']])
  assert.deepEqual(unresolvedReds([dirty, repeat({ target: 'a', at: T2 })], rules2).map(r => r.missing), [])
  assert.deepEqual(unresolvedReds([rec({ id: 'N', ok: false, code: 'X', at: T1, failures: [], dirty: true })], rules2), [])
  // a dirty red on the closing code is still debt: it was never a verdict on committed code
  assert.equal(unresolvedReds([{ ...dirty, code: 'C' }], rules2).length, 1)
})

test('unresolvedReds asks a stress red for a repeat with its seed (rules 2) and not by default (rules 1)', () => {
  const red = rec({ id: 'S', kind: 'stress', ok: false, code: 'X', at: T1, failures: ['a'], seed: '42' })
  assert.deepEqual(unresolvedReds([red], rules2)[0].seeds, { a: ['42'] })
  const missing = (records, o = rules2) => unresolvedReds(records, o).map(r => r.missing)
  assert.deepEqual(missing([red, repeat({ target: 'a', at: T2 })]), [['a']])
  assert.deepEqual(missing([red, repeat({ target: 'a', at: T2, seed: '7' })]), [['a']])
  assert.deepEqual(missing([red, repeat({ target: 'a', at: T2, seed: '42' })]), [])
  assert.deepEqual(missing([red, repeat({ target: 'a', at: T2 })], opts), [])
  assert.deepEqual(missing([{ ...red, seed: undefined }, repeat({ target: 'a', at: T2 })]), [])
  assert.deepEqual(missing([{ ...red, kind: 'check' }, repeat({ target: 'a', at: T2 })]), [])
})

test('pendingEntries lists each test with each stored seed', () => {
  const r1 = rec({ id: 'R1', kind: 'stress', ok: false, code: 'X', at: T1, failures: ['b', 'a'], seed: '42' })
  const r2 = rec({ id: 'R2', ok: false, code: 'X', at: T2, failures: ['a'] })
  assert.deepEqual(pendingEntries([r1, r2], rules2), [{ id: 'a', seed: null }, { id: 'a', seed: '42' }, { id: 'b', seed: '42' }])
})

test('unresolvedReds settles a dirty block failure with any later clean green check on a descendant commit', () => {
  const many = Array.from({ length: 11 }, (_, i) => `t${i}`)
  const red = rec({ id: 'R', ok: false, code: 'X', sha: 'S1', at: T1, failures: many, dirty: true })
  const same = rec({ kind: 'check', command: 'c', sha: 'S2', code: 'X', at: T2 })
  const o = { ...rules2, isAncestor: () => true }
  assert.equal(unresolvedReds([red], o).length, 1)
  assert.equal(unresolvedReds([red, same], o).length, 0)
  assert.equal(unresolvedReds([red, { ...same, dirty: true }], o).length, 1)
})

test('unresolvedReds does not settle a block failure with a green check on the same code', () => {
  const many = Array.from({ length: 11 }, (_, i) => `t${i}`)
  const red = rec({ id: 'R', ok: false, code: 'X', sha: 'S1', at: T1, failures: many })
  const settle = green => unresolvedReds([red, green], { ...opts, isAncestor: () => true }).length
  assert.equal(settle(rec({ kind: 'check', command: 'c', sha: 'S1', code: 'X', at: T2 })), 1)
  assert.equal(settle(rec({ kind: 'check', command: 'c', sha: 'S2', code: 'X', at: T2 })), 1)
  assert.equal(settle(rec({ kind: 'check', command: 'c', sha: 'S2', code: 'Y', at: T2 })), 0)
})

test('appendRun fills v, id and at when the record has none', t => {
  const { dir } = repo(t)
  const saved = appendRun(runsFile(dir), { kind: 'note', run: 'x', reason: 'Docker estaba parado' })
  assert.equal(saved.v, 1)
  assert.match(saved.id, /^[0-9a-z]+-[0-9a-f]{6}$/)
  assert.equal(Number.isNaN(Date.parse(saved.at)), false)
  assert.equal(readRuns(runsFile(dir)).records.length, 1)
})

test('runAndRecord does not record an environment fault (126/127) and flags it', async t => {
  const { dir } = tmpRepoForRuns(t)
  const closing = { notRunExitCodes: [129, 130, 143], seedPattern: null }
  for (const code of [126, 127]) {
    const result = await runAndRecord({ kind: 'check', command: `exit ${code}`, cwd: dir, env: process.env, root: dir, closing })
    assert.equal(result.record, null)
    assert.equal(result.exitCode, code)
    assert.equal(result.envFault, true)
  }
  assert.deepEqual(readRuns(runsFile(dir)).records, [])
})

test('runAndRecord flags a suspect run against the median of the last greens (minimum three)', async t => {
  const { dir } = tmpRepoForRuns(t)
  const closing = { notRunExitCodes: [129, 130, 143], seedPattern: null }
  const state = workingState(dir)
  const green = durationMs => ({ kind: 'check', command: 'sleep 1', sha: state.sha, code: state.code, ok: true, dirty: false, flaky: false, failures: [], unidentified: [], seconds: 0, durationMs })
  appendRun(runsFile(dir), green(250))
  appendRun(runsFile(dir), green(250))
  const few = await runAndRecord({ kind: 'check', command: 'sleep 1', cwd: dir, env: process.env, root: dir, closing })
  assert.equal(few.record.suspect, undefined, 'two previous greens are not enough')
  appendRun(runsFile(dir), green(250))
  const many = await runAndRecord({ kind: 'check', command: 'sleep 1', cwd: dir, env: process.env, root: dir, closing })
  assert.equal(many.record.suspect, true)
})

function tmpRepoForRuns(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-runs-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { env: gitEnv })
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x')
  execFileSync('git', ['-C', dir, 'add', '-A'], { env: gitEnv })
  execFileSync('git', ['-C', dir, 'commit', '-q', '-m', 'chore: first'], { env: gitEnv })
  return { dir }
}

test('a red without a scope line names no test, so it is never owed a repeat', () => {
  const red = { id: 'r', kind: 'check-task', at: '2026-11-17T10:00:00.000Z', sha: 's', code: 'old', ok: false, dirty: false, flaky: false, failures: ['no scope line'] }
  const owed = unresolvedReds([red], { code: 'new', since: new Date(0), repeatTimes: 1, maxRepeatIds: 10, commands: {}, isAncestor: () => true, rules: 3 })
  assert.deepEqual(owed, [])
})

test('a check-task is only compared with the greens of its own scope', async t => {
  const { dir } = tmpRepoForRuns(t)
  const closing = { notRunExitCodes: [], seedPattern: null }
  const command = 'sleep 1; echo "scope: partial"'
  const state = workingState(dir)
  for (let i = 0; i < 3; i++) appendRun(runsFile(dir), { kind: 'check-task', command, scope: 'docs', sha: state.sha, code: state.code, ok: true, dirty: false, flaky: false, failures: [], unidentified: [], seconds: 0, durationMs: 20 })
  const { record } = await runAndRecord({ kind: 'check-task', command, cwd: dir, env: process.env, root: dir, closing })
  assert.equal(record.suspect, undefined)
})

// ---- rules 4: a repeat of an earlier commit when only other tests changed ----

const REUSE_CFG = {
  paths: ['\\.test\\.tsx?$', '\\.spec\\.ts$'], exclude: [], helpers: ['^src/test/'], requires: {}, times: 2, command: 'run {base} {files}',
}
const REUSE_CONFIG = '.coordinacion/cuadrilla.json'
const REUSE_ID = 'js:web:src/a.test.tsx'

// A stress red on a first commit, its green repeat on `earlier`, and then `changes` up to the head: is the repeat still owed?
function owedAfter(t, changes, { id = REUSE_ID, cfg = REUSE_CFG, over = {}, rules = 4, unrelated = false } = {}) {
  const { dir, git, write } = repo(t)
  const commit = message => {
    git('add', '-A')
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD').trim()
  }
  const files = { 'src/a.test.tsx': "import '@/test/leaving'\n", 'src/b.test.tsx': 'b\n', 'src/c.test.tsx': "import '@/test/other'\n", 'src/test/leaving.ts': 'x\n', 'src/test/other.ts': 'x\n', 'src/app.tsx': 'x\n', 'pnpm-lock.yaml': 'x\n', [REUSE_CONFIG]: '{"repeat":{"js":"one"}}\n' }
  for (const [file, text] of Object.entries(files)) write(file, text)
  const earlier = commit('test: earlier')
  if (unrelated) {
    git('checkout', '-q', '--orphan', 'elsewhere')
    git('commit', '-q', '-m', 'test: unrelated')
  }
  for (const [file, text] of Object.entries(changes)) {
    if (text === null) fs.rmSync(path.join(dir, file))
    else write(file, text)
  }
  const head = commit('test: head')
  const load = 'sleep 600'
  const red = rec({ id: 'R', kind: 'stress', command: 's', ok: false, code: 'older', sha: earlier, at: T1, failures: [id], seed: '7' })
  const green = repeat({ id: 'G', target: id, sha: earlier, code: codeHash(earlier, dir), load, seed: '7', ...over })
  const ancestor = (a, b) => isAncestor(a, b, dir)
  const reusable = repeatReuse({ cfg, headSha: head, isAncestor: ancestor, repeatAt: sha => repeatTemplatesAt(sha, dir), diff: base => testOnlyDiff({ base, head, cwd: dir, cfg }) })
  const o = { ...opts, code: codeHash(head, dir), isAncestor: ancestor, rules, repeatLoad: load, reusable }
  const missing = unresolvedReds([red, green], o).flatMap(r => r.missing)
  assert.deepEqual(reusedRepeats([red, green], o), missing.length > 0 ? [] : [{ id, runId: 'G', sha: earlier }])
  return missing.length > 0
}
const OTHER_TEST = { 'src/b.test.tsx': 'changed\n' }

test('rules 4: a repeat of an ancestor settles the red when only another test, or a helper of others, changed', t => {
  assert.equal(owedAfter(t, OTHER_TEST), false)
  assert.equal(owedAfter(t, { 'src/test/other.ts': 'changed\n' }), false)
  assert.equal(owedAfter(t, { 'src/b.test.tsx': null }), false)
  assert.equal(owedAfter(t, OTHER_TEST, { id: 'playwright:web:mobile:e2e/x.spec.ts' }), false)
})

test('rules 4: of several repeats that settle a red, the most recent one is reused', () => {
  const red = rec({ id: 'R', ok: false, code: 'older', at: T1, failures: [REUSE_ID] })
  const greens = ['G1', 'G2'].map(id => repeat({ id, target: REUSE_ID, code: id, sha: `sha-${id}` }))
  const reused = reusedRepeats([red, ...greens], { ...opts, rules: 4, reusable: () => true })
  assert.deepEqual(reused, [{ id: REUSE_ID, runId: 'G2', sha: 'sha-G2' }])
})

for (const [name, changes, options] of [
  ['product code changed', { 'src/app.tsx': 'changed\n' }],
  ['product code changed besides another test', { ...OTHER_TEST, 'src/app.tsx': 'changed\n' }],
  ['the lockfile changed', { 'pnpm-lock.yaml': 'changed\n' }],
  ['a configuration changed', { 'vitest.config.ts': 'changed\n' }],
  ['the repeat template changed', { ...OTHER_TEST, [REUSE_CONFIG]: '{"repeat":{"js":"two"}}\n' }],
  ['the cuadrilla.json cannot be read', { ...OTHER_TEST, [REUSE_CONFIG]: '{' }],
  ['the commit is not an ancestor', OTHER_TEST, { unrelated: true }],
  ['it ran on a dirty tree', OTHER_TEST, { over: { dirty: true } }],
  ['it has another seed', OTHER_TEST, { over: { seed: '8' } }],
  ['it ran under another load', OTHER_TEST, { over: { load: 'other' } }],
  ['its load ended early', OTHER_TEST, { over: { loadEnded: true } }],
  ['it repeated fewer times', OTHER_TEST, { over: { times: 49, passes: 49 } }],
  ['it was red', OTHER_TEST, { over: { ok: false, passes: 3 } }],
  ['it is earlier than the red', OTHER_TEST, { over: { at: '2026-11-10T09:00:00.000Z' } }],
  ['it is a go test', OTHER_TEST, { id: 'go:pkg:TestA' }],
  ['it is a node test', OTHER_TEST, { id: 'node:scripts/a.test.mjs' }],
  ['closing.testOnly is null', OTHER_TEST, { cfg: null }],
  ['the test itself changed', { 'src/a.test.tsx': 'changed\n' }],
  ['the test itself was deleted', { 'src/a.test.tsx': null }],
  ['its helper changed', { 'src/test/leaving.ts': 'changed\n' }],
  ['the close is under rules 3', OTHER_TEST, { rules: 3 }],
]) {
  test(`rules 4: the test still repeats when ${name}`, t => assert.equal(owedAfter(t, changes, options), true))
}
