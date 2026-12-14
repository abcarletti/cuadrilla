// Pruebas de repeat.mjs: las funciones puras y el script sobre repositorios git temporales. Los scripts se copian a
// `.coordinacion/scripts/` como en un proyecto real y la memoria vive en el `.git` del repositorio temporal, nunca en
// la real.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { noTestsRan, parseId, repeatCommand } from './repeat.mjs'

const scriptsDir = path.dirname(fileURLToPath(import.meta.url))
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
delete gitEnv.E2E_ARGS

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'true', e2e: null, stress: null, quietCheck: 'true' },
  e2eTriggers: [],
  repeat: { node: 'true {file}' },
  closing: { repeatTimes: 3 },
}

// Copia a `.coordinacion/scripts/` todos los .mjs de scripts/ y scripts/lib/ salvo las pruebas.
function copyScripts(dir) {
  for (const sub of ['', 'lib']) {
    const target = path.join(dir, '.coordinacion', 'scripts', sub)
    fs.mkdirSync(target, { recursive: true })
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(target, f))
    }
  }
}

function repo(t, extra = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-repeat-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  const coord = path.join(dir, '.coordinacion')
  fs.mkdirSync(coord)
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra }))
  fs.writeFileSync(path.join(coord, 'pendientes.md'), '# Pendientes\n')
  fs.writeFileSync(path.join(coord, 'estado.md'), '## H1\nprevio\n| H1 | x | **Hecho** | — |\n| H1B | x | **Hecho** | — |\n| H2 | x | **Hecho** | — |\n| H3 | x | **Hecho** | — |\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n')
  fs.writeFileSync(path.join(dir, 't.test.mjs'), '// una prueba\n')
  copyScripts(dir)
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

const runScript = (dir, name, args, env = {}) =>
  spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts', `${name}.mjs`), ...args], { encoding: 'utf8', cwd: dir, env: { ...gitEnv, ...env } })
const repeatIn = (dir, args, env) => runScript(dir, 'repeat', args, env)
const runsFilePath = dir => path.join(dir, '.git', 'cuadrilla', 'runs.jsonl')
const records = dir => (fs.existsSync(runsFilePath(dir)) ? fs.readFileSync(runsFilePath(dir), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [])

// Escribe a mano un rojo de otro código en la memoria (posterior a la apertura del hito).
function writeRed(dir, git, id, failures, extra = {}) {
  fs.mkdirSync(path.dirname(runsFilePath(dir)), { recursive: true })
  const sha = git('rev-parse', 'HEAD').trim()
  const record = { v: 1, id, at: new Date().toISOString(), kind: 'check', command: 'true', sha, code: 'otro-codigo', branch: 'main', dirty: false, ok: false, flaky: false, exitCode: 1, seconds: 1, failures, unidentified: [], ...extra }
  fs.appendFileSync(runsFilePath(dir), JSON.stringify(record) + '\n')
}

test('repeatCommand lets the runner repeat when the template has {times}', () => {
  assert.deepEqual(repeatCommand('go:example.com/m/a:TestBad', "go test -count={times} -run '^{test}$' {pkg}", 50), {
    command: "go test -count=50 -run '^TestBad$' example.com/m/a",
    loops: 1,
  })
})

test('repeatCommand loops when the template has no {times}', () => {
  assert.deepEqual(repeatCommand('js:@x/web:src/a.test.tsx', 'pnpm --filter {pkg} exec vitest run {file}', 50), {
    command: 'pnpm --filter @x/web exec vitest run src/a.test.tsx',
    loops: 50,
  })
})

test('repeatCommand refuses unsafe values, empty values used by the template and unknown placeholders', () => {
  assert.throws(() => repeatCommand('node:scripts/a b.test.mjs', 'node --test {file}', 3), /no seguro/)
  assert.throws(() => repeatCommand('js::src/a.test.ts', 'pnpm --filter {pkg} exec vitest run {file}', 3), /vacío/)
  assert.throws(() => repeatCommand('playwright:::e2e/a.spec.ts', '--project={project} {file}', 3), /vacío/)
  assert.throws(() => repeatCommand('node:a.test.mjs', 'node --test {fichero}', 3), /marcador/)
  assert.throws(() => repeatCommand('node:--version', 'node --test {file}', 3), /no seguro/)
  assert.throws(() => repeatCommand('go:example.com/m/a:-run', "go test -run '^{test}$' {pkg}", 3), /no seguro/)
})

test('parseId splits each runner and refuses anything else', () => {
  assert.deepEqual(parseId('go:example.com/m/a:TestBad'), { runner: 'go', fields: { pkg: 'example.com/m/a', test: 'TestBad' } })
  assert.deepEqual(parseId('js:@x/web:src/a.test.tsx'), { runner: 'js', fields: { pkg: '@x/web', file: 'src/a.test.tsx' } })
  assert.deepEqual(parseId('node:scripts/a.test.mjs'), { runner: 'node', fields: { file: 'scripts/a.test.mjs' } })
  assert.deepEqual(parseId('playwright:@x/web:mobile:e2e/a.spec.ts'), { runner: 'playwright', fields: { pkg: '@x/web', project: 'mobile', file: 'e2e/a.spec.ts' } })
  assert.throws(() => parseId('custom:flag'))
  assert.throws(() => parseId('node:a:b'))
  assert.throws(() => parseId('go:only-package'))
})

test('noTestsRan detects Go, Playwright, Vitest and node:test runs without tests', () => {
  for (const out of ['ok  \texample.com/m/a\t0.1s [no tests to run]', 'Error: No tests found', 'No test files found, exiting with code 1', '# tests 0', 'ℹ tests 0']) {
    assert.equal(noTestsRan(out), true, out)
  }
  assert.equal(noTestsRan('ℹ tests 10'), false)
})

test('--id with a template passes N times and records a green repeat', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'node:t.test.mjs'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const [record, ...rest] = records(dir)
  assert.equal(rest.length, 0)
  assert.equal(record.kind, 'repeat')
  assert.equal(record.target, 'node:t.test.mjs')
  assert.equal(record.command, 'true t.test.mjs')
  assert.equal(record.times, 3)
  assert.equal(record.passes, 3)
  assert.equal(record.ok, true)
  assert.deepEqual(record.failures, [])
})

test('refuses --command when the runner has a template that builds the id', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'node:t.test.mjs', '--command', 'true'])
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.match(result.stderr, /hay plantilla repeat\.node/)
  assert.deepEqual(records(dir), [])
})

test('accepts --command for a runner without template and records the command', t => {
  const { dir } = repo(t)
  const flag = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-repeat-flag-'))), 'flag')
  t.after(() => fs.rmSync(path.dirname(flag), { recursive: true, force: true }))
  const command = `test ! -f ${flag} && touch ${flag}`
  const result = repeatIn(dir, ['--id', 'custom:flag', '--command', command, '--times', '5'])
  assert.equal(result.status, 1, result.stdout + result.stderr)
  const [record] = records(dir)
  assert.equal(record.passes, 1)
  assert.equal(record.times, 5)
  assert.equal(record.ok, false)
  assert.deepEqual(record.failures, ['custom:flag'])
  assert.equal(record.command, command)
  assert.ok(fs.existsSync(path.join(dir, '.git', 'cuadrilla', 'logs', `${record.id}.log`)))
})

test('a run that executes no tests is a failure', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'custom:none', '--command', "echo 'ok  \texample.com/m/a\t0.1s [no tests to run]'", '--times', '2'])
  assert.equal(result.status, 1, result.stdout + result.stderr)
  const [record] = records(dir)
  assert.equal(record.passes, 0)
  assert.equal(record.ok, false)
})

test('a run where every test was skipped is a failure', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'custom:skip', '--command', "printf '  1 skipped\\n'", '--times', '2'])
  assert.equal(result.status, 1, result.stdout + result.stderr)
  const [record] = records(dir)
  assert.equal(record.passes, 0)
  assert.equal(record.ok, false)
})

test('a run with a flaky test that passed on retry is a failure', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'custom:flaky', '--command', "printf '  2 passed\\n  1 flaky\\n'", '--times', '2'])
  assert.equal(result.status, 1, result.stdout + result.stderr)
  const [record] = records(dir)
  assert.equal(record.passes, 0)
  assert.equal(record.ok, false)
  assert.deepEqual(record.failures, ['custom:flaky'])
})

test('does not record a run that was interrupted or did not run, and exits with its code', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'custom:int', '--command', 'exit 130', '--times', '2'])
  assert.equal(result.status, 130, result.stdout + result.stderr)
  assert.deepEqual(records(dir), [])
})

test('a round exiting 127 is an environment fault: exit 3, next: line, nothing recorded', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'custom:env', '--command', 'exit 127', '--times', '2'])
  assert.equal(result.status, 3, result.stdout + result.stderr)
  assert.match(result.stderr, /next: environment fault \(exit 127\): fix the environment and rerun; this does not count against the task/)
  assert.deepEqual(records(dir), [])
})

// La señal va al proceso de repeat.mjs (el padre del shell): el hijo muriendo solo por una señal es un rojo, no una interrupción.
test('does not record a run interrupted by a signal even when notRunExitCodes is empty', t => {
  const { dir } = repo(t, { closing: { repeatTimes: 3, notRunExitCodes: [] } })
  const result = repeatIn(dir, ['--id', 'custom:sigint', '--command', 'kill -INT $PPID; sleep 5', '--times', '2'])
  assert.equal(result.status, 130, result.stdout + result.stderr)
  assert.deepEqual(records(dir), [])
})

test('refuses a node id whose file does not exist from the root, unless given --command', t => {
  const { dir } = repo(t)
  const missing = repeatIn(dir, ['--id', 'node:sub/x.test.mjs'])
  assert.equal(missing.status, 2, missing.stdout + missing.stderr)
  assert.match(missing.stderr, /no existe/)
  assert.match(missing.stderr, /runs\.mjs explain/)
  const given = repeatIn(dir, ['--id', 'node:sub/x.test.mjs', '--command', 'true'])
  assert.equal(given.status, 0, given.stdout + given.stderr)
  assert.equal(records(dir)[0].command, 'true')
})

test('refuses forbidden variables, a dirty tree, and an id without template or --command, with exit code 2', t => {
  const { dir } = repo(t, { closing: { repeatTimes: 3, forbiddenEnv: ['SKIP_X'] } })
  const noTemplate = repeatIn(dir, ['--id', 'go:example.com/m/a:TestBad'])
  assert.equal(noTemplate.status, 2, noTemplate.stderr)
  assert.match(noTemplate.stderr, /sin plantilla repeat\.go/)
  assert.equal(repeatIn(dir, ['--id', 'custom:x']).status, 2)
  const forbidden = repeatIn(dir, ['--id', 'node:t.test.mjs'], { SKIP_X: '1' })
  assert.equal(forbidden.status, 2, forbidden.stderr)
  assert.match(forbidden.stderr, /SKIP_X/)
  fs.writeFileSync(path.join(dir, 'loose.js'), 'x')
  const dirty = repeatIn(dir, ['--id', 'node:t.test.mjs'])
  assert.equal(dirty.status, 2, dirty.stderr)
  assert.match(dirty.stderr, /sin commitear/)
  assert.deepEqual(records(dir), [])
})

test('refuses malformed arguments with exit code 2', t => {
  const { dir } = repo(t)
  const cases = [
    [],
    ['--id'],
    ['--id', 'node:t.test.mjs', '--times', '0'],
    ['--id', 'node:t.test.mjs', '--times', 'x'],
    ['--list'],
    ['--milestone', 'H1'],
    ['--id', 'node:t.test.mjs', '--pending'],
    ['--pending'],
    ['--pending', '--milestone', 'H1', '--id', 'node:t.test.mjs'],
    ['--pending', '--milestone', 'H1', '--times', '3'],
    ['--pending', '--milestone', 'h1'],
    ['--bogus'],
  ]
  for (const args of cases) {
    const result = repeatIn(dir, args)
    assert.equal(result.status, 2, `${JSON.stringify(args)}: ${result.stdout}${result.stderr}`)
    assert.match(result.stderr, /uso:|--times|no es un hito/, JSON.stringify(args))
  }
  assert.deepEqual(records(dir), [])
})

test('a repeat that changes the code while it runs does not count: exits with 1 and records it as dirty', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'custom:gen', '--command', 'echo x > gen.js', '--times', '3'])
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stdout, /no cuenta/)
  const [record] = records(dir)
  assert.equal(record.ok, true)
  assert.equal(record.dirty, true)
})

test('--pending --milestone repeats the missing ids since the opening and --list only lists them', t => {
  const { dir, git } = repo(t)
  const opened = runScript(dir, 'open-milestone', ['--milestone', 'H1'])
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)
  writeRed(dir, git, 'red-con-prueba', ['node:t.test.mjs'])
  writeRed(dir, git, 'red-vacio', [])
  const before = records(dir).length

  const listed = repeatIn(dir, ['--pending', '--milestone', 'H1', '--list'])
  assert.equal(listed.status, 0, listed.stdout + listed.stderr)
  assert.match(listed.stdout, /node:t\.test\.mjs/)
  assert.doesNotMatch(listed.stdout, /red-vacio/)
  assert.equal(records(dir).length, before)

  const repeated = repeatIn(dir, ['--pending', '--milestone', 'H1'])
  assert.equal(repeated.status, 0, repeated.stdout + repeated.stderr)
  const added = records(dir).slice(before)
  assert.equal(added.length, 1)
  assert.equal(added[0].kind, 'repeat')
  assert.equal(added[0].target, 'node:t.test.mjs')
  assert.equal(added[0].ok, true)
  const again = repeatIn(dir, ['--pending', '--milestone', 'H1', '--list'])
  assert.equal(again.status, 0)
  assert.doesNotMatch(again.stdout, /node:t\.test\.mjs/)
})

test('--pending exits with 1 and prints the command to use when an id has no template', t => {
  const { dir, git } = repo(t)
  assert.equal(runScript(dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  writeRed(dir, git, 'red-go', ['go:example.com/m/a:TestBad'])
  const result = repeatIn(dir, ['--pending', '--milestone', 'H1'])
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stdout, /repeat\.mjs --id go:example\.com\/m\/a:TestBad --command "<orden>"/)
})

test('--pending does not take a repeat that changed the code for settled and exits with 1', t => {
  const { dir, git } = repo(t, { repeat: { node: 'echo x > gen.js && true {file}' } })
  assert.equal(runScript(dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  writeRed(dir, git, 'red-con-prueba', ['node:t.test.mjs'])
  const result = repeatIn(dir, ['--pending', '--milestone', 'H1'])
  assert.equal(result.status, 1, result.stdout + result.stderr)
  const repeats = records(dir).filter(r => r.kind === 'repeat')
  assert.equal(repeats.length, 1)
  assert.equal(repeats[0].dirty, true)
})

test('--pending counts block breakages and unidentified flaky reds as pending', t => {
  const { dir, git } = repo(t)
  assert.equal(runScript(dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  writeRed(dir, git, 'red-en-bloque', Array.from({ length: 11 }, (_, i) => `node:b${i}.test.mjs`))
  writeRed(dir, git, 'red-intermitente', [], { flaky: true })
  const before = records(dir).length
  const listed = repeatIn(dir, ['--pending', '--milestone', 'H1', '--list'])
  assert.equal(listed.status, 0, listed.stdout + listed.stderr)
  assert.match(listed.stdout, /red-en-bloque .*rotura en bloque/)
  assert.match(listed.stdout, /red-intermitente .*intermitente sin pruebas identificadas/)
  const repeated = repeatIn(dir, ['--pending', '--milestone', 'H1'])
  assert.equal(repeated.status, 1, repeated.stdout + repeated.stderr)
  assert.equal(records(dir).length, before)
})

test('--pending refuses a milestone that is not open with exit code 2', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--pending', '--milestone', 'H1'])
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.match(result.stderr, /H1 no está abierto/)
})

test('repeatCommand fills {seed} and refuses an unsafe seed or a missing one', () => {
  assert.equal(repeatCommand('node:a.test.mjs', 'node --test --seed={seed} {file}', 3, '42').command, 'node --test --seed=42 a.test.mjs')
  assert.throws(() => repeatCommand('node:a.test.mjs', 'x {seed}', 3, '4 2'), /seed/)
  assert.throws(() => repeatCommand('node:a.test.mjs', 'x {seed}', 3, null), /seed/)
  assert.equal(repeatCommand('node:a.test.mjs', 'x {file}', 3, null).command, 'x a.test.mjs')
})

test('--seed without {seed} in the template exits 2 with a next: line', t => {
  const { dir } = repo(t)
  const result = repeatIn(dir, ['--id', 'node:t.test.mjs', '--seed', '42'])
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.match(result.stderr, /no \{seed\}/)
  assert.match(result.stderr, /next: this runner template has no \{seed\}; add \[\[…\{seed\}…\]\] to repeat\.node/)
  assert.equal(records(dir).length, 0)
})

test('--id --seed passes the seed to the command and records it', t => {
  const { dir } = repo(t, { repeat: { node: 'echo seed={seed} {file}' } })
  const result = repeatIn(dir, ['--id', 'node:t.test.mjs', '--seed', '42'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /seed=42 t\.test\.mjs/)
  assert.equal(records(dir)[0].seed, '42')
  assert.equal(records(dir)[0].command, 'echo seed=42 t.test.mjs')
})

test('repeatCommand keeps [[…]] only when there is a seed, and {seed} outside it still needs one', () => {
  const template = 'node --test [[--seed={seed} ]]{file}'
  assert.equal(repeatCommand('node:a.test.mjs', template, 3, '42').command, 'node --test --seed=42 a.test.mjs')
  assert.equal(repeatCommand('node:a.test.mjs', template, 3, null).command, 'node --test a.test.mjs')
  assert.throws(() => repeatCommand('node:a.test.mjs', 'x [[{seed}]] {seed}', 3, null), /seed/)
})

test('--pending replays a seeded and an unseeded red with one template; only the same seed settles a stress red', t => {
  const { dir, git } = repo(t, { repeat: { node: 'echo [[seed={seed} ]]{file}' } })
  assert.equal(runScript(dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  writeRed(dir, git, 'stress-rojo', ['node:t.test.mjs'], { kind: 'stress', seed: '42' })
  writeRed(dir, git, 'check-rojo', ['node:t.test.mjs'])
  const listed = repeatIn(dir, ['--pending', '--milestone', 'H1', '--list'])
  assert.match(listed.stdout, /node:t\.test\.mjs \(seed 42\)/)
  // a repeat without a seed settles the check red but not the stress red
  const plain = repeatIn(dir, ['--id', 'node:t.test.mjs'])
  assert.equal(plain.status, 0, plain.stdout + plain.stderr)
  assert.equal(records(dir).at(-1).seed, undefined)
  assert.match(repeatIn(dir, ['--pending', '--milestone', 'H1', '--list']).stdout, /seed 42/)
  const pending = repeatIn(dir, ['--pending', '--milestone', 'H1'])
  assert.equal(pending.status, 0, pending.stdout + pending.stderr)
  assert.match(pending.stdout, /seed=42 t\.test\.mjs/)
  assert.doesNotMatch(repeatIn(dir, ['--pending', '--milestone', 'H1', '--list']).stdout, /node:t\.test\.mjs/)
})

test('--command with {seed} and no --seed exits 2 with a next: line', t => {
  const { dir } = repo(t, { repeat: { node: null } })
  const result = repeatIn(dir, ['--id', 'node:t.test.mjs', '--command', 'echo {seed}'])
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.match(result.stderr, /next: /)
})

test('a template with {seed} outside [[…]] and no --seed says to pass --seed, not to use --command', t => {
  const { dir } = repo(t, { repeat: { node: 'echo {seed} {file}' } })
  const result = repeatIn(dir, ['--id', 'node:t.test.mjs'])
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.match(result.stderr, /next: pass --seed <n>/)
  assert.doesNotMatch(result.stderr, /usa --command/)
})

test('--pending counts a dirty red that identifies a test', t => {
  const { dir, git } = repo(t)
  assert.equal(runScript(dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  writeRed(dir, git, 'sucio', ['node:t.test.mjs'], { dirty: true })
  assert.match(repeatIn(dir, ['--pending', '--milestone', 'H1', '--list']).stdout, /node:t\.test\.mjs/)
})

test('--seed is refused with --pending', t => {
  const { dir } = repo(t)
  assert.equal(repeatIn(dir, ['--pending', '--milestone', 'H1', '--seed', '1']).status, 2)
})

// --- closing.repeatLoad (1.0b task 1) ---
// Is the process group led by `pid` still there? (the group, not just its leader)
const alive = pid => {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    return error.code !== 'ESRCH'
  }
}
const waitFor = async (file, ms = 20000) => {
  for (const deadline = Date.now() + ms; Date.now() < deadline; await new Promise(resolve => setTimeout(resolve, 25))) {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim() !== '') return
  }
  throw new Error(`timed out waiting for ${file}`)
}
const loadRepo = (t, repeatLoad, template = 'true') => {
  const r = repo(t, { repeat: { js: template, go: 'true', node: 'true {file}' }, closing: { repeatTimes: 2, repeatLoad } })
  t.after(() => fs.rmSync(`${r.dir}.load.pid`, { force: true }))
  assert.equal(runScript(r.dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  return r
}
const pidLoad = (dir, tail = 'sleep 600') => `echo $$ > '${`${dir}.load.pid`}'; ${tail}`

test('a repeat under repeatLoad records the load and leaves no load process behind', t => {
  const { dir, git } = repo(t, { repeat: { js: 'true' }, closing: { repeatTimes: 2 } })
  t.after(() => fs.rmSync(`${dir}.load.pid`, { force: true }))
  const load = pidLoad(dir)
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ ...config, repeat: { js: 'true' }, closing: { repeatTimes: 2, repeatLoad: load } }))
  git('commit', '-qam', 'chore: load')
  assert.equal(runScript(dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  const run = repeatIn(dir, ['--id', 'js:web:a.test.ts', '--times', '2'])
  assert.equal(run.status, 0, run.stdout + run.stderr)
  const last = records(dir).at(-1)
  assert.equal(last.load, load)
  assert.notEqual(last.loadEnded, true)
  assert.equal(alive(Number(fs.readFileSync(`${dir}.load.pid`, 'utf8'))), false)
})

test('a red js test is settled only by a repeat made under the load', t => {
  const { dir, git } = repo(t, { repeat: { js: 'true' }, closing: { repeatTimes: 2 } })
  assert.equal(runScript(dir, 'open-milestone', ['--milestone', 'H1']).status, 0)
  writeRed(dir, git, 'js-red', ['js:web:a.test.ts'])
  // a repeat made before the load was configured (no load field)
  assert.equal(repeatIn(dir, ['--id', 'js:web:a.test.ts']).status, 0)
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ ...config, repeat: { js: 'true' }, closing: { repeatTimes: 2, repeatLoad: 'sleep 600' } }))
  git('commit', '-qam', 'chore: load')
  assert.match(repeatIn(dir, ['--pending', '--milestone', 'H1', '--list']).stdout, /js:web:a\.test\.ts/)
  assert.equal(repeatIn(dir, ['--id', 'js:web:a.test.ts']).status, 0)
  assert.doesNotMatch(repeatIn(dir, ['--pending', '--milestone', 'H1', '--list']).stdout, /js:web:a\.test\.ts/)
})

test('a go red is settled as before even with a repeatLoad', t => {
  const { dir, git } = loadRepo(t, 'sleep 600')
  writeRed(dir, git, 'go-red', ['go:pkg:TestA'])
  const run = repeatIn(dir, ['--id', 'go:pkg:TestA'])
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.equal(records(dir).at(-1).load, null)
  assert.doesNotMatch(repeatIn(dir, ['--pending', '--milestone', 'H1', '--list']).stdout, /go:pkg:TestA/)
})

test('a load that exits 127 is an environment fault; one that ends at once exits 2 with a next: line', t => {
  const { dir } = loadRepo(t, 'exit 127')
  const fault = repeatIn(dir, ['--id', 'js:web:a.test.ts'])
  assert.equal(fault.status, 3, fault.stdout + fault.stderr)
  assert.deepEqual(records(dir), [])
  const { dir: dir2 } = loadRepo(t, 'true')
  const ended = repeatIn(dir2, ['--id', 'js:web:a.test.ts'])
  assert.equal(ended.status, 2, ended.stdout + ended.stderr)
  assert.match(ended.stderr, /next: closing\.repeatLoad ended at once; it must keep the machine busy until it is stopped/)
  assert.deepEqual(records(dir2), [])
})

test('a load that ends before the last lap records loadEnded, settles nothing and exits 1', t => {
  const { dir, git } = loadRepo(t, 'sleep 3', 'sleep 1')
  writeRed(dir, git, 'js-red', ['js:web:a.test.ts'])
  const run = repeatIn(dir, ['--id', 'js:web:a.test.ts', '--times', '2'])
  assert.equal(run.status, 1, run.stdout + run.stderr)
  assert.match(run.stderr + run.stdout, /next: the load ended before the repetitions; rerun with a load that lasts/)
  assert.equal(records(dir).at(-1).loadEnded, true)
  assert.match(repeatIn(dir, ['--pending', '--milestone', 'H1', '--list']).stdout, /js:web:a\.test\.ts/)
})

test('SIGINT in the middle of a lap exits 130 and kills the load group', async t => {
  const { dir } = loadRepo(t, 'x', 'sleep 30')
  const marker = `${dir}.lap`
  t.after(() => fs.rmSync(marker, { force: true }))
  const load = pidLoad(dir)
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ ...config, repeat: { js: `touch '${marker}'; echo up >> '${marker}'; sleep 30` }, closing: { repeatTimes: 2, repeatLoad: load } }))
  execFileSync('git', ['-C', dir, 'commit', '-qam', 'chore: load'], { env: gitEnv })
  const { spawn } = await import('node:child_process')
  const child = spawn(process.execPath, [path.join(dir, '.coordinacion/scripts/repeat.mjs'), '--id', 'js:web:a.test.ts'], { cwd: dir, env: gitEnv, stdio: 'ignore' })
  const exited = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })))
  await waitFor(marker)
  child.kill('SIGINT')
  const result = await exited
  assert.equal(result.code, 130)
  assert.equal(alive(Number(fs.readFileSync(`${dir}.load.pid`, 'utf8'))), false)
})

test('SIGINT while waiting for the load to settle also exits 130 and kills it', async t => {
  const { dir } = loadRepo(t, 'x')
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ ...config, repeat: { js: 'true' }, closing: { repeatTimes: 2, repeatLoad: pidLoad(dir) } }))
  execFileSync('git', ['-C', dir, 'commit', '-qam', 'chore: load'], { env: gitEnv })
  const { spawn } = await import('node:child_process')
  const child = spawn(process.execPath, [path.join(dir, '.coordinacion/scripts/repeat.mjs'), '--id', 'js:web:a.test.ts'], { cwd: dir, env: gitEnv, stdio: 'ignore' })
  const exited = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })))
  await waitFor(`${dir}.load.pid`)
  child.kill('SIGINT')
  const result = await exited
  assert.equal(result.code, 130)
  assert.equal(alive(Number(fs.readFileSync(`${dir}.load.pid`, 'utf8'))), false)
})

test('a signal between two laps exits 130 and kills the load', async t => {
  const { dir } = loadRepo(t, 'x')
  const marker = `${dir}.lap`
  t.after(() => fs.rmSync(marker, { force: true }))
  // lap 1 ends at once; lap 2 would only start if the signal were ignored
  const template = `if [ -e '${marker}' ]; then sleep 30; else echo up > '${marker}'; sleep 1; fi`
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ ...config, repeat: { js: template }, closing: { repeatTimes: 2, repeatLoad: pidLoad(dir) } }))
  execFileSync('git', ['-C', dir, 'commit', '-qam', 'chore: load'], { env: gitEnv })
  const { spawn } = await import('node:child_process')
  const child = spawn(process.execPath, [path.join(dir, '.coordinacion/scripts/repeat.mjs'), '--id', 'js:web:a.test.ts'], { cwd: dir, env: gitEnv, stdio: 'ignore' })
  const exited = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })))
  await waitFor(marker)
  child.kill('SIGINT')
  assert.equal((await exited).code, 130)
  assert.equal(alive(Number(fs.readFileSync(`${dir}.load.pid`, 'utf8'))), false)
})
