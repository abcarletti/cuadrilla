// Pruebas de task-done.mjs: qué rutas obligan a pasar el e2e y qué rechaza antes de tocar nada.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { touchesE2E } from './task-done.mjs'
import { appendRun, codeHash, runsFile } from './lib/runs.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'task-done.mjs')

// Entorno de los git y los scripts de estas pruebas: el de la sesión más el mantenimiento automático de git desactivado,
// porque el `git maintenance --detach` de cada commit puede escribir en el repo mientras `rmSync` lo borra (ENOTEMPTY).
const baseEnv = {
  ...process.env,
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
}

const triggers = ['apps/web/', 'packages/ui/src/', 'apps/api/api/openapi.yaml']

test('touchesE2E is false without matching paths or triggers', () => {
  assert.equal(touchesE2E(['apps/api/internal/x.go'], triggers), false)
  assert.equal(touchesE2E([], triggers), false)
  assert.equal(touchesE2E(['apps/web/a.tsx'], []), false)
})

test('touchesE2E is true as soon as one path starts with a trigger', () => {
  assert.equal(touchesE2E(['README.md', 'apps/web/src/a.tsx'], triggers), true)
  assert.equal(touchesE2E(['apps/api/api/openapi.yaml'], triggers), true)
})

test('touchesE2E ignores look-alike prefixes', () => {
  assert.equal(touchesE2E(['apps/webhook/x.go', 'packages/ui/package.json'], triggers), false)
})

function run(...args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: baseEnv })
}

test('rejects a missing or malformed --task with exit code 2', () => {
  for (const args of [[], ['--task'], ['--task', 'B9'], ['--task', 'BACKEND TASK'], ['--task', 'APP TASK B9; rm'], ['--task', 'APP TASK B9', 'x']]) {
    const result = run(...args)
    assert.equal(result.status, 2, `args ${JSON.stringify(args)}: ${result.stderr}`)
  }
})

// Repositorio temporal con un commit; todo lo que lanza task-done aquí se queda en el directorio temporal.
const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP', 'MOBILE'],
  commands: { check: 'true', e2e: null, stress: null },
  e2eTriggers: ['apps/web/'],
}

function repo(t, override = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-task-done-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: baseEnv })
  git('init', '-q', '-b', 'main')
  fs.mkdirSync(path.join(dir, '.coordinacion'))
  // D14: a task runs `commands.e2eTask`, not the full e2e. Most tests below exercise that run, so a command given as
  // `e2e` is also the per-task one unless the test sets `e2eTask` itself (the tests of the full e2e do).
  const merged = { ...config, ...override }
  if (merged.commands.e2e && !('e2eTask' in merged.commands)) merged.commands = { ...merged.commands, e2eTask: merged.commands.e2e }
  fs.writeFileSync(path.join(dir, '.coordinacion', 'cuadrilla.json'), JSON.stringify(merged))
  fs.writeFileSync(path.join(dir, '.coordinacion', 'estado.md'), '## H1\nlínea previa\n\n## Por dónde continuar\n1. x\n')
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

function runIn(cwd, ...args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd, env: baseEnv })
}

test('refuses to run in a secondary worktree with exit code 2', t => {
  const { dir, git } = repo(t)
  // El árbol secundario está en la rama base, para que lo que lo rechace sea el árbol y no la rama.
  git('switch', '-q', '-c', 'x')
  const other = path.join(dir, 'wt')
  git('worktree', 'add', '-q', other, 'main')
  const result = runIn(other, '--task', 'APP TASK B9')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /árbol principal/)
})

test('refuses a dirty tree with exit code 2', t => {
  const { dir } = repo(t)
  fs.writeFileSync(path.join(dir, 'loose.txt'), 'x')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /no está limpio/)
})

test('refuses a HEAD that is not the merge of the task with exit code 2', t => {
  const { dir } = repo(t)
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /HEAD no es el merge de la tarea/)
})

test('refuses a two-parent HEAD whose subject does not start with merge:', t => {
  const { dir, git } = repo(t)
  const c = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  git('checkout', '-q', '-b', 'side')
  git(...c, 'commit', '-q', '--allow-empty', '-m', 'feat: side')
  git('checkout', '-q', 'main')
  git(...c, 'merge', '-q', '--no-ff', '-m', 'feat: not a merge subject', 'side')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /HEAD no es el merge de la tarea/)
})

const c = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']

// Deja HEAD (en la rama actual) como un merge `merge:` cuyo lado de la rama toca `file`; por defecto, el merge de
// APP TASK B9.
function mergeTouching(git, dir, file, subject = 'merge: h1 app task b9 add the side') {
  const current = git('rev-parse', '--abbrev-ref', 'HEAD').trim()
  git('checkout', '-q', '-b', 'side')
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), 'x')
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'feat: side')
  git('checkout', '-q', current === 'HEAD' ? '-' : current)
  git(...c, 'merge', '-q', '--no-ff', '-m', subject, 'side')
}

test('refuses a merge: HEAD whose subject is not the merge of this task with exit code 2', t => {
  const subjects = [
    'merge: side',
    'merge: h1 app task b10 another task',
    'merge: h1 mobile task b9 same id in another area',
    'merge: h1 app hotfix b9 a hotfix, not the task',
    'merge: h1 APP TASK B9 uppercase',
    'merge: h1 app task b9-2 a longer id',
    'merge: h1 app task b10 revert app task b9',
    'merge: app task b9 without a milestone',
  ]
  for (const subject of subjects) {
    const { dir, git } = repo(t)
    mergeTouching(git, dir, 'apps/api/x.go', subject)
    const head = git('rev-parse', 'HEAD')
    const result = runIn(dir, '--task', 'APP TASK B9')
    assert.equal(result.status, 2, `${subject}: ${result.stderr}`)
    assert.match(result.stderr, /no es el merge de «APP TASK B9»/, subject)
    assert.match(result.stderr, /next: /, subject)
    assert.equal(git('rev-parse', 'HEAD'), head, subject)
  }
})

test('accepts the merge of a hotfix whose subject names it', t => {
  const { dir, git } = repo(t)
  mergeTouching(git, dir, 'apps/api/x.go', 'merge: h1 app hotfix b9 fix the side')
  const result = runIn(dir, '--task', 'APP HOTFIX B9')
  assert.equal(result.status, 0, result.stderr)
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /^APP HOTFIX B9 DONE /m)
})

test('refuses a branch other than baseBranch or a detached HEAD with exit code 2 and writes nothing', t => {
  const estadoOf = dir => fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8')
  const cases = [
    ['another branch', {}, git => git('switch', '-q', '-c', 'feat/other'), /rama base «main», no en «feat\/other»/],
    ['a detached HEAD', {}, git => git('switch', '-q', '--detach'), /rama base «main», no en un HEAD desacoplado/],
    ['main when baseBranch is develop', { baseBranch: 'develop' }, () => {}, /rama base «develop», no en «main»/],
  ]
  for (const [name, override, move, message] of cases) {
    const { dir, git } = repo(t, override)
    move(git)
    mergeTouching(git, dir, 'apps/web/src/a.tsx')
    const head = git('rev-parse', 'HEAD')
    const before = estadoOf(dir)
    const result = runIn(dir, '--task', 'APP TASK B9')
    assert.equal(result.status, 2, `${name}: ${result.stderr}`)
    assert.match(result.stderr, message, name)
    assert.equal(git('rev-parse', 'HEAD'), head, name)
    assert.equal(estadoOf(dir), before, name)
    assert.equal(fs.existsSync(path.join(dir, '.coordinacion/evidencias')), false, name)
    assert.equal(git('status', '--porcelain').trim(), '', name)
  }
})

test('end to end: a task registered on a branch cut before H0 configured e2e cannot leave a pending e2e', t => {
  // La demostración de la revisión: la rama vieja aún tiene `e2e: null`; si task-done escribiera ahí su DONE con
  // `{ pending: 'H0' }`, al mergearla en la base evidence-check lo juzgaría con la configuración de su commit y lo
  // daría por bueno aunque la base ya exigía el e2e. task-done se niega fuera de la rama base.
  const { dir, git } = repo(t)
  git('branch', 'old')
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ ...config, commands: { ...config.commands, e2e: 'true' } }))
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: configure e2e')
  git('checkout', '-q', 'old')
  mergeTouching(git, dir, 'apps/web/a.tsx', 'merge: h1 app task b1 pantalla')
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--task', 'APP TASK B1')
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.match(result.stderr, /rama base «main», no en «old»/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(fs.existsSync(path.join(dir, '.coordinacion/evidencias')), false)
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /DONE/)
})

test('rejects an area that is not in config.areas with exit code 2', t => {
  const { dir } = repo(t)
  const result = runIn(dir, '--task', 'BACKEND TASK B9')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /área/)
})

test('without cuadrilla.json it exits 2 pointing to /cuadrilla:init', t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-task-done-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { env: baseEnv })
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /ejecuta \/cuadrilla:init/)
})

test('records a task without e2e triggers: evidence and status line in one commit', t => {
  const { dir, git } = repo(t)
  mergeTouching(git, dir, 'apps/api/x.go')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/tareas/${sha}.json`), 'utf8'))
  assert.equal(evidence.screens, false)
  assert.equal(evidence.e2e, null)
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), new RegExp(`^APP TASK B9 DONE \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${sha}$`, 'm'))
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record app task b9 done')
  assert.equal(git('status', '--porcelain').trim(), '')
})

test('e2e null with triggering paths stores pending H0 and does not fail', t => {
  const { dir, git } = repo(t)
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/tareas/${sha}.json`), 'utf8'))
  assert.equal(evidence.screens, true)
  assert.deepEqual(evidence.e2e, { pending: 'H0' })
})

test('runs commands.e2e with sh -c and parses a Playwright summary', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo "  5 passed (1s)"', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/tareas/${sha}.json`), 'utf8'))
  assert.equal(evidence.e2e.exitCode, 0)
  assert.equal(evidence.e2e.passed, 5)
})

test('a non-Playwright e2e runner stores only exitCode and seconds', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo ok', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/tareas/${sha}.json`), 'utf8'))
  assert.deepEqual(Object.keys(evidence.e2e).sort(), ['exitCode', 'runId', 'scope', 'seconds'])
  assert.equal(evidence.e2e.runId, memoryRecords(dir)[0].id)
})

test('a failing e2e exits 1 and writes nothing', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'exit 3', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 1, result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain').trim(), '')
})

const memoryRecords = dir => {
  const file = path.join(dir, '.git', 'cuadrilla', 'runs.jsonl')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
}
const evidenceFiles = dir => (fs.existsSync(path.join(dir, '.coordinacion/evidencias')) ? fs.readdirSync(path.join(dir, '.coordinacion/evidencias'), { recursive: true }) : [])

test('a triggered e2e is recorded in the run memory', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo ok', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const merge = git('rev-parse', 'HEAD').trim()
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  const [record, ...rest] = memoryRecords(dir)
  assert.equal(rest.length, 0)
  assert.equal(record.kind, 'e2e-task')
  assert.equal(record.ok, true)
  assert.equal(record.sha, merge)
  assert.equal(record.command, 'echo ok')
})

test('an interrupted e2e stops task-done without writing anything', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'kill -TERM $$', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 143, result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain').trim(), '')
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /DONE/)
  assert.deepEqual(evidenceFiles(dir), [])
  assert.deepEqual(memoryRecords(dir), [])
})

test('a flaky e2e counts as a red e2e and exits 1 without writing a line', t => {
  const e2e = "printf '  ✘   1 [m] › e2e/x.spec.ts:3:1 › t\\n  ✓   2 [m] › e2e/x.spec.ts:3:1 › t (retry #1)\\n  1 flaky\\n  1 passed\\n'"
  const { dir, git } = repo(t, { commands: { check: 'true', e2e, stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 1, result.stderr)
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /DONE/)
  assert.deepEqual(evidenceFiles(dir), [])
  const [record] = memoryRecords(dir)
  assert.equal(record.flaky, true)
  assert.equal(record.ok, false)
})

test('task-done refuses forbidden variables', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo ok', stress: null }, closing: { forbiddenEnv: ['E2E_ARGS'] } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const result = spawnSync(process.execPath, [script, '--task', 'APP TASK B9'], { encoding: 'utf8', cwd: dir, env: { ...baseEnv, E2E_ARGS: 'x' } })
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /E2E_ARGS/)
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /DONE/)
  assert.deepEqual(evidenceFiles(dir), [])
  assert.deepEqual(memoryRecords(dir), [])
})

test('task-done runs its e2e without the make variables', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'test -z "$MAKEFLAGS$MAKELEVEL"', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const result = spawnSync(process.execPath, [script, '--task', 'APP TASK B9'], { encoding: 'utf8', cwd: dir, env: { ...baseEnv, MAKEFLAGS: 'X=1', MAKELEVEL: '1' } })
  assert.equal(result.status, 0, result.stderr)
})

// Un merge que mueve un fichero fuera de un trigger, o que añade uno con tildes dentro de él, sigue siendo de pantallas:
// task-done y evidence-check calculan las rutas del merge con la misma función (`-z --no-renames`).
const scriptsDir = path.dirname(script)
const withMarker = dir => {
  fs.writeFileSync(path.join(dir, '.coordinacion/estado.md'), '## H1\nprevio\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n')
}
const sideThen = (git, dir, change, subject = 'merge: h1 app task b9 add the side') => {
  git('checkout', '-q', '-b', 'side')
  change()
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'feat: side')
  git('checkout', '-q', 'main')
  git(...c, 'merge', '-q', '--no-ff', '-m', subject, 'side')
}

for (const [name, setup, change] of [
  ['moves a file out of a trigger', dir => { fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true }); fs.writeFileSync(path.join(dir, 'apps/web/a.tsx'), 'contenido de la pantalla\n'.repeat(20)) }, dir => { fs.mkdirSync(path.join(dir, 'apps/other'), { recursive: true }); fs.renameSync(path.join(dir, 'apps/web/a.tsx'), path.join(dir, 'apps/other/a.tsx')) }],
  ['adds a file with accents inside a trigger', () => {}, dir => { fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true }); fs.writeFileSync(path.join(dir, 'apps/web/configuración.tsx'), 'x') }],
]) {
  test(`a merge that ${name} is a screens task and passes evidence-check`, t => {
    const { dir, git } = repo(t)
    git('config', 'core.quotePath', 'true')
    withMarker(dir)
    fs.writeFileSync(path.join(dir, '.coordinacion/pendientes.md'), '# Pendientes\n')
    setup(dir)
    git('add', '-A')
    git(...c, 'commit', '-q', '-m', 'chore: setup')
    const opened = spawnSync(process.execPath, [path.join(scriptsDir, 'open-milestone.mjs'), '--milestone', 'H1'], { encoding: 'utf8', cwd: dir, env: baseEnv })
    assert.equal(opened.status, 0, opened.stderr)
    sideThen(git, dir, () => change(dir))
    const result = runIn(dir, '--task', 'APP TASK B9')
    assert.equal(result.status, 0, result.stderr)
    const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
    const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/tareas/${sha}.json`), 'utf8'))
    assert.equal(evidence.screens, true)
    const check = spawnSync(process.execPath, [path.join(scriptsDir, 'evidence-check.mjs')], { encoding: 'utf8', cwd: dir, env: baseEnv })
    assert.equal(check.status, 0, check.stdout + check.stderr)
  })
}

test('an environment fault (exit 127) in the e2e exits 3 with the next: line and writes nothing', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'exit 127', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 3, result.stderr)
  assert.match(result.stderr, /next: environment fault \(exit 127\): fix the environment and rerun; this does not count against the task/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain').trim(), '')
  assert.deepEqual(evidenceFiles(dir), [])
  assert.deepEqual(memoryRecords(dir), [])
})

// ---- --sha: registering a merge that is not HEAD ----
const OLD = 'merge: h1 app task b9 add the old side'
const NEWER = 'merge: h1 app task b10 add the newer side'

// Merges `branch` (adding `file`) into the current branch with `subject`; returns the merge sha.
function mergeBranch(git, dir, branch, file, subject) {
  const current = git('rev-parse', '--abbrev-ref', 'HEAD').trim()
  git('checkout', '-q', '-b', branch)
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), branch)
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', `feat: ${branch}`)
  git('checkout', '-q', current)
  git(...c, 'merge', '-q', '--no-ff', '-m', subject, branch)
  return git('rev-parse', 'HEAD').trim()
}

// Two merges in a row: B9 (old, the one left without DONE) and B10 (HEAD). Returns the sha of the old one.
function oldAndNewer(git, dir, oldFile = 'apps/api/old.go') {
  const old = mergeBranch(git, dir, 'old-side', oldFile, OLD)
  mergeBranch(git, dir, 'newer-side', 'apps/api/newer.go', NEWER)
  return old
}

const evidenceOf = (dir, sha) => JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/tareas/${sha.slice(0, 7)}.json`), 'utf8'))
const estadoOf = dir => fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8')

test('--sha registers an older merge without DONE under its own sha, in a commit on top of HEAD', t => {
  const { dir, git } = repo(t)
  const old = oldAndNewer(git, dir)
  const head = git('rev-parse', 'HEAD').trim()
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', old)
  assert.equal(result.status, 0, result.stderr)
  assert.match(estadoOf(dir), new RegExp(`^APP TASK B9 DONE \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${old.slice(0, 7)}$`, 'm'))
  assert.equal(evidenceOf(dir, old).sha, old)
  assert.equal(git('rev-parse', 'HEAD~1').trim(), head)
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record app task b9 done')
  assert.equal(git('status', '--porcelain').trim(), '')
})

test('--sha with the sha of HEAD is the same as without it', t => {
  const { dir, git } = repo(t)
  mergeTouching(git, dir, 'apps/api/x.go')
  const head = git('rev-parse', 'HEAD').trim()
  const result = runIn(dir, '--sha', head, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(evidenceOf(dir, head).sha, head)
})

test('--sha refuses what is not an older merge of the task, with 2, a next: line and nothing written', t => {
  const { dir, git } = repo(t)
  const old = oldAndNewer(git, dir)
  const plain = git('rev-parse', `${old}^2`).trim()
  const head = git('rev-parse', 'HEAD').trim()
  const other = git('rev-parse', 'HEAD^1').trim()
  for (const [name, args, pattern] of [
    ['not a merge', ['--task', 'APP TASK B9', '--sha', plain], /not a merge/],
    ['not a commit', ['--task', 'APP TASK B9', '--sha', 'nope'], /not a commit/],
    ['the merge of another task', ['--task', 'APP TASK B9', '--sha', head], /does not name/],
    ['not an ancestor of HEAD', ['--task', 'APP TASK B10', '--sha', old], /does not name/],
    ['an option instead of a sha', ['--task', 'APP TASK B9', '--sha', '--force'], /usage|not a commit/],
  ]) {
    const result = runIn(dir, ...args)
    assert.equal(result.status, 2, `${name}: ${result.stderr}`)
    assert.match(result.stderr, pattern, name)
    assert.match(result.stderr, /next: /, name)
    assert.equal(git('rev-parse', 'HEAD').trim(), head, name)
    assert.doesNotMatch(estadoOf(dir), /DONE/, name)
  }
  assert.equal(other.length, 40)
})

test('--sha refuses a merge that is not an ancestor of HEAD', t => {
  const { dir, git } = repo(t)
  mergeBranch(git, dir, 'a', 'apps/api/a.go', 'merge: h1 app task b1 first')
  git('checkout', '-q', '-b', 'elsewhere', 'HEAD~1')
  const foreign = mergeBranch(git, dir, 'b', 'apps/api/b.go', 'merge: h1 app task b9 on another line')
  git('checkout', '-q', 'main')
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', foreign)
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /not an ancestor of HEAD/)
  assert.match(result.stderr, /next: /)
})

test('--sha refuses a merge whose task already has a DONE line', t => {
  const { dir, git } = repo(t)
  const old = oldAndNewer(git, dir)
  assert.equal(runIn(dir, '--task', 'APP TASK B9', '--sha', old).status, 0)
  const head = git('rev-parse', 'HEAD').trim()
  const again = runIn(dir, '--task', 'APP TASK B9', '--sha', old)
  assert.equal(again.status, 2, again.stderr)
  assert.match(again.stderr, /already has a DONE/)
  assert.match(again.stderr, /next: /)
  assert.equal(git('rev-parse', 'HEAD').trim(), head)
})

const sentinelOf = t => {
  const file = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-sentinel-'))), 'ran')
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }))
  return file
}

test('--sha reuses a green clean e2e of the exact code of that merge and does not launch commands.e2e', t => {
  const sentinel = sentinelOf(t)
  const e2e = `touch ${sentinel}`
  const { dir, git } = repo(t, { commands: { check: 'true', e2e, stress: null } })
  withMarker(dir)
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: marker')
  const old = oldAndNewer(git, dir, 'apps/web/old.tsx')
  const green = { kind: 'e2e-task', command: e2e, sha: old, code: codeHash(old, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 7, failures: [], unidentified: [] }
  const saved = appendRun(runsFile(dir), green)
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', old)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.existsSync(sentinel), false)
  const evidence = evidenceOf(dir, old)
  assert.equal(evidence.screens, true)
  assert.equal(evidence.e2e.exitCode, 0)
  assert.equal(evidence.e2e.runId, saved.id)
  const check = spawnSync(process.execPath, [path.join(scriptsDir, 'evidence-check.mjs')], { encoding: 'utf8', cwd: dir, env: baseEnv })
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('--sha does not reuse an e2e that is red, dirty, of another command or of other code, and cannot run it on an older merge', t => {
  const sentinel = sentinelOf(t)
  const e2e = `touch ${sentinel}`
  const { dir, git } = repo(t, { commands: { check: 'true', e2e, stress: null } })
  const old = oldAndNewer(git, dir, 'apps/web/old.tsx')
  const base = { kind: 'e2e-task', command: e2e, sha: old, code: codeHash(old, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 7, failures: [], unidentified: [] }
  const head = git('rev-parse', 'HEAD').trim()
  for (const over of [{ ok: false }, { dirty: true }, { flaky: true }, { suspect: true }, { command: 'other' }, { code: 'other-code' }, { kind: 'check' }]) {
    fs.rmSync(path.join(dir, '.git', 'cuadrilla'), { recursive: true, force: true })
    appendRun(runsFile(dir), { ...base, ...over })
    const result = runIn(dir, '--task', 'APP TASK B9', '--sha', old)
    assert.equal(result.status, 1, `${JSON.stringify(over)}: ${result.stderr}`)
    assert.match(result.stderr, /next: /)
    assert.equal(fs.existsSync(sentinel), false)
    assert.equal(git('rev-parse', 'HEAD').trim(), head)
    assert.doesNotMatch(estadoOf(dir), /DONE/)
  }
})

test('--sha of HEAD still runs commands.e2e when the memory has no green for it', t => {
  const sentinel = sentinelOf(t)
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: `touch ${sentinel}`, stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const head = git('rev-parse', 'HEAD').trim()
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', head)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.existsSync(sentinel), true)
})

// ---- --covered-by ----
function coveredSetup(t) {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo ok', stress: null }, areas: ['APP', 'MOBILE'] })
  withMarker(dir)
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: marker')
  const covered = mergeBranch(git, dir, 'covered-side', 'apps/web/covered.tsx', 'merge: h1 app task b9 the red one')
  const covering = mergeBranch(git, dir, 'covering-side', 'apps/web/covering.tsx', 'merge: h1 mobile task m1 the one that fixes it')
  return { dir, git, covered, covering }
}

test('--covered-by refuses when the other task has no DONE, or its DONE is not after the merge', t => {
  const { dir, git, covered } = coveredSetup(t)
  const head = git('rev-parse', 'HEAD').trim()
  const without = runIn(dir, '--task', 'APP TASK B9', '--sha', covered, '--covered-by', 'MOBILE TASK M1')
  assert.equal(without.status, 1, without.stderr)
  assert.match(without.stderr, /MOBILE TASK M1 has no DONE/)
  assert.match(without.stderr, /next: /)
  assert.equal(git('rev-parse', 'HEAD').trim(), head)
})

test('--covered-by refuses a DONE of the other task that was written before the merge of this one', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo ok', stress: null }, areas: ['APP', 'MOBILE'] })
  withMarker(dir)
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: marker')
  mergeBranch(git, dir, 'first-side', 'apps/api/first.go', 'merge: h1 mobile task m1 the one registered first')
  assert.equal(runIn(dir, '--task', 'MOBILE TASK M1').status, 0)
  const later = mergeBranch(git, dir, 'later-side', 'apps/web/later.tsx', 'merge: h1 app task b9 merged after that DONE')
  const head = git('rev-parse', 'HEAD').trim()
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', later, '--covered-by', 'MOBILE TASK M1')
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /DONE of MOBILE TASK M1 is not after the merge/)
  assert.match(result.stderr, /next: /)
  assert.equal(git('rev-parse', 'HEAD').trim(), head)
})

test('--covered-by refuses the task itself, a bad task and a --covered-by without a merge it can cover', t => {
  const { dir, covered } = coveredSetup(t)
  for (const args of [['--covered-by', 'APP TASK B9'], ['--covered-by', 'nonsense'], ['--covered-by', 'OTHER TASK X1']]) {
    const result = runIn(dir, '--task', 'APP TASK B9', '--sha', covered, ...args)
    assert.equal(result.status, 2, `${args}: ${result.stderr}`)
    assert.match(result.stderr, /next: /)
  }
})

// A clean red e2e of the configured command on the code of `sha`, recorded long before any DONE of the test.
const redE2E = (dir, sha, over = {}) =>
  appendRun(runsFile(dir), { kind: 'e2e-task', command: 'echo ok', sha, code: codeHash(sha, dir), branch: 'main', ok: false, dirty: false, flaky: false, exitCode: 1, seconds: 3, failures: [], unidentified: [], at: new Date(Date.now() - 3_600_000).toISOString(), ...over })

test('--covered-by writes the exact line and an evidence with e2e.coveredBy and the red run, and evidence-check passes', t => {
  const { dir, git, covered, covering } = coveredSetup(t)
  assert.equal(runIn(dir, '--task', 'MOBILE TASK M1', '--sha', covering).status, 0)
  const red = redE2E(dir, covered)
  const runsBefore = memoryRecords(dir).length
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', covered, '--covered-by', 'MOBILE TASK M1')
  assert.equal(result.status, 0, result.stderr)
  assert.match(estadoOf(dir), new RegExp(`^APP TASK B9 DONE \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${covered.slice(0, 7)} covered-by MOBILE TASK M1$`, 'm'))
  const evidence = evidenceOf(dir, covered)
  assert.deepEqual(evidence.e2e, { coveredBy: 'MOBILE TASK M1', redRun: red.id })
  assert.equal(evidence.screens, true)
  assert.equal(memoryRecords(dir).length, runsBefore, 'no e2e is launched for a covered task')
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record app task b9 done')
  const check = spawnSync(process.execPath, [path.join(scriptsDir, 'evidence-check.mjs')], { encoding: 'utf8', cwd: dir, env: baseEnv })
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('--covered-by refuses without a clean red e2e of the configured command on the merge code before the covering DONE', t => {
  for (const [name, red] of [
    ['no red run at all', null],
    ['a green run', { ok: true, exitCode: 0 }],
    ['a dirty red', { dirty: true }],
    ['another command', { command: 'other' }],
    ['another code', { code: 'other-code' }],
    ['a red kind check', { kind: 'check' }],
    ['a flaky red', { flaky: true }],
    ['a red after the covering DONE', { at: new Date(Date.now() + 3_600_000).toISOString() }],
  ]) {
    const { dir, git, covered, covering } = coveredSetup(t)
    assert.equal(runIn(dir, '--task', 'MOBILE TASK M1', '--sha', covering).status, 0)
    if (red) redE2E(dir, covered, red)
    const head = git('rev-parse', 'HEAD').trim()
    const result = runIn(dir, '--task', 'APP TASK B9', '--sha', covered, '--covered-by', 'MOBILE TASK M1')
    assert.equal(result.status, 1, `${name}: ${result.stderr}`)
    assert.match(result.stderr, /no clean red e2e/, name)
    assert.match(result.stderr, /next: /, name)
    assert.equal(git('rev-parse', 'HEAD').trim(), head, name)
    assert.doesNotMatch(estadoOf(dir), /^APP TASK B9 DONE/m, name)
  }
})

test('--covered-by cannot be forged with a task that has no e2e of its own', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo ok', stress: null }, areas: ['APP', 'MOBILE'] })
  withMarker(dir)
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: marker')
  const screens = mergeBranch(git, dir, 'screens-side', 'apps/web/a.tsx', 'merge: h1 app task b9 touches screens')
  mergeBranch(git, dir, 'docs-side', 'docs/b.md', 'merge: h1 mobile task m1 docs only')
  assert.equal(runIn(dir, '--task', 'MOBILE TASK M1').status, 0)
  assert.equal(evidenceOf(dir, git('rev-parse', 'HEAD~1').trim()).e2e, null)
  redE2E(dir, screens)
  const head = git('rev-parse', 'HEAD').trim()
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', screens, '--covered-by', 'MOBILE TASK M1')
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /MOBILE TASK M1 has no real green e2e/)
  assert.match(result.stderr, /next: /)
  assert.equal(git('rev-parse', 'HEAD').trim(), head)
})

test('a task-done that runs the e2e stores the id of its run, and one that reuses a run stores that one', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo ok', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const head = git('rev-parse', 'HEAD').trim()
  assert.equal(runIn(dir, '--task', 'APP TASK B9').status, 0)
  assert.equal(evidenceOf(dir, head).e2e.runId, memoryRecords(dir)[0].id)
})

test('refuses a merge that already has evidence or a DONE line under its sha, such as the same task with another id case', t => {
  const { dir, git } = repo(t)
  const old = oldAndNewer(git, dir)
  assert.equal(runIn(dir, '--task', 'APP TASK B9', '--sha', old).status, 0)
  const head = git('rev-parse', 'HEAD').trim()
  const again = runIn(dir, '--task', 'APP TASK b9', '--sha', old)
  assert.equal(again.status, 1, again.stderr)
  assert.match(again.stderr, /already registered/)
  assert.match(again.stderr, /next: /)
  assert.equal(git('rev-parse', 'HEAD').trim(), head)
  // Evidence on disk without a line (a leftover) also refuses.
  const { dir: dir2, git: git2 } = repo(t)
  const old2 = oldAndNewer(git2, dir2)
  fs.mkdirSync(path.join(dir2, '.coordinacion/evidencias/tareas'), { recursive: true })
  fs.writeFileSync(path.join(dir2, `.coordinacion/evidencias/tareas/${old2.slice(0, 7)}.json`), '{}\n')
  git2('add', '-A')
  git2(...c, 'commit', '-q', '-m', 'chore: leftover')
  const leftover = runIn(dir2, '--task', 'APP TASK B9', '--sha', old2)
  assert.equal(leftover.status, 1, leftover.stderr)
  assert.match(leftover.stderr, /already registered/)
})

// ---- D14: the full e2e runs once per milestone; a task runs commands.e2eTask ----
const evidenceCheck = dir => spawnSync(process.execPath, [path.join(scriptsDir, 'evidence-check.mjs')], { encoding: 'utf8', cwd: dir, env: baseEnv })
const markerCommit = (git, dir) => {
  withMarker(dir)
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: marker')
}

test('with commands.e2e but no e2eTask a screens task runs nothing: e2eRules 2 and scope milestone', t => {
  const sentinel = sentinelOf(t)
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: `touch ${sentinel}`, e2eTask: null, stress: null } })
  markerCommit(git, dir)
  const merge = mergeBranch(git, dir, 'ui', 'apps/web/a.tsx', 'merge: h1 app task b9 the ui')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.existsSync(sentinel), false)
  assert.equal(memoryRecords(dir).length, 0)
  const evidence = evidenceOf(dir, merge)
  assert.equal(evidence.e2eRules, 2)
  assert.equal(evidence.screens, true)
  assert.deepEqual(evidence.e2e, { scope: 'milestone' })
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('e2eTask runs with {base} and shell-safe {files}, is recorded as e2e-task and stores scope task', t => {
  const out = sentinelOf(t)
  const e2eTask = `printf '%s\\n' {base} {files} > ${out}; echo "  2 passed (1s)"`
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask, stress: null } })
  markerCommit(git, dir)
  const base = git('rev-parse', 'HEAD').trim()
  const merge = mergeBranch(git, dir, 'ui', "apps/web/it's a $(x).tsx", 'merge: h1 app task b9 the ui')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(fs.readFileSync(out, 'utf8').trim().split('\n'), [base, "apps/web/it's a $(x).tsx"])
  const [record, ...rest] = memoryRecords(dir)
  assert.equal(rest.length, 0)
  assert.equal(record.kind, 'e2e-task')
  assert.equal(record.sha, merge)
  assert.match(record.command, /^printf /)
  const evidence = evidenceOf(dir, merge)
  assert.equal(evidence.e2eRules, 2)
  assert.equal(evidence.e2e.scope, 'task')
  assert.equal(evidence.e2e.runId, record.id)
  assert.equal(evidence.e2e.passed, 2)
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('e2eTask runs even when the full e2e is null, and a task outside e2eTriggers runs nothing', t => {
  const sentinel = sentinelOf(t)
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: null, e2eTask: `touch ${sentinel}`, stress: null } })
  markerCommit(git, dir)
  mergeBranch(git, dir, 'api', 'apps/api/a.go', 'merge: h1 app task b8 the api')
  assert.equal(runIn(dir, '--task', 'APP TASK B8').status, 0)
  assert.equal(fs.existsSync(sentinel), false)
  const merge = mergeBranch(git, dir, 'ui', 'apps/web/a.tsx', 'merge: h1 app task b9 the ui')
  assert.equal(runIn(dir, '--task', 'APP TASK B9').status, 0)
  assert.equal(fs.existsSync(sentinel), true)
  assert.equal(evidenceOf(dir, merge).e2e.scope, 'task')
})

test('a failing e2eTask exits 1 and writes nothing', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask: 'exit 3', stress: null } })
  mergeTouching(git, dir, 'apps/web/src/a.tsx')
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 1, result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(memoryRecords(dir)[0].kind, 'e2e-task')
})

test('--sha reuses a green e2e-task of the merge code, but never a full e2e run', t => {
  const sentinel = sentinelOf(t)
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask: `touch ${sentinel}`, stress: null } })
  markerCommit(git, dir)
  const old = oldAndNewer(git, dir, 'apps/web/old.tsx')
  const run = kind => ({ kind, command: kind === 'e2e' ? 'echo full' : `touch ${sentinel}`, sha: old, code: codeHash(old, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 7, failures: [], unidentified: [] })
  appendRun(runsFile(dir), run('e2e'))
  const refused = runIn(dir, '--task', 'APP TASK B9', '--sha', old)
  assert.equal(refused.status, 1, refused.stderr)
  assert.match(refused.stderr, /no green clean run of/)
  assert.match(refused.stderr, /next: /)
  assert.doesNotMatch(estadoOf(dir), /DONE/)
  const saved = appendRun(runsFile(dir), run('e2e-task'))
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', old)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.existsSync(sentinel), false)
  assert.deepEqual(evidenceOf(dir, old).e2e, { scope: 'task', exitCode: 0, seconds: 7, runId: saved.id })
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('--covered-by with e2eTask needs a red e2e-task of the expanded command, not a red full e2e', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask: 'echo task {files}', stress: null }, areas: ['APP', 'MOBILE'] })
  markerCommit(git, dir)
  const covered = mergeBranch(git, dir, 'covered-side', 'apps/web/covered.tsx', 'merge: h1 app task b9 the red one')
  const covering = mergeBranch(git, dir, 'covering-side', 'apps/web/covering.tsx', 'merge: h1 mobile task m1 the one that fixes it')
  assert.equal(runIn(dir, '--task', 'MOBILE TASK M1', '--sha', covering).status, 0)
  const red = over => appendRun(runsFile(dir), { kind: 'e2e-task', command: "echo task 'apps/web/covered.tsx'", sha: covered, code: codeHash(covered, dir), branch: 'main', ok: false, dirty: false, flaky: false, exitCode: 1, seconds: 3, failures: [], unidentified: [], at: new Date(Date.now() - 3_600_000).toISOString(), ...over })
  red({ kind: 'e2e', command: 'echo full' })
  const refused = runIn(dir, '--task', 'APP TASK B9', '--sha', covered, '--covered-by', 'MOBILE TASK M1')
  assert.equal(refused.status, 1, refused.stderr)
  assert.match(refused.stderr, /no clean red e2e of «echo task 'apps\/web\/covered.tsx'»/)
  const run = red({})
  const result = runIn(dir, '--task', 'APP TASK B9', '--sha', covered, '--covered-by', 'MOBILE TASK M1')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(evidenceOf(dir, covered).e2e, { coveredBy: 'MOBILE TASK M1', redRun: run.id })
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('evidence-check rejects a scope task whose run in the memory is a full e2e run', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask: 'echo task', stress: null } })
  markerCommit(git, dir)
  mergeBranch(git, dir, 'ui', 'apps/web/a.tsx', 'merge: h1 app task b9 the ui')
  assert.equal(runIn(dir, '--task', 'APP TASK B9').status, 0)
  const file = path.join(dir, '.git', 'cuadrilla', 'runs.jsonl')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"kind":"e2e-task"', '"kind":"e2e"'))
  const check = evidenceCheck(dir)
  assert.equal(check.status, 1, check.stdout + check.stderr)
  assert.match(check.stdout + check.stderr, /needs a e2e-task run/)
})

test('evidence-check judges scope milestone by the e2eTask of the commit that wrote the line, not today', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask: null, stress: null } })
  markerCommit(git, dir)
  mergeBranch(git, dir, 'ui', 'apps/web/a.tsx', 'merge: h1 app task b9 the ui')
  assert.equal(runIn(dir, '--task', 'APP TASK B9').status, 0)
  // Configuring e2eTask later does not turn the old line red.
  const file = path.join(dir, '.coordinacion/cuadrilla.json')
  const json = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...json, commands: { ...json.commands, e2eTask: 'echo task' } }))
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'chore: configure e2eTask')
  const later = evidenceCheck(dir)
  assert.equal(later.status, 0, later.stdout + later.stderr)
})

test('evidence-check rejects a forged scope milestone when the config of that commit had e2eTask', t => {
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask: 'echo task', stress: null } })
  markerCommit(git, dir)
  const merge = mergeBranch(git, dir, 'ui', 'apps/web/a.tsx', 'merge: h1 app task b9 the ui')
  assert.equal(runIn(dir, '--task', 'APP TASK B9').status, 0)
  const file = path.join(dir, `.coordinacion/evidencias/tareas/${merge.slice(0, 7)}.json`)
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), e2e: { scope: 'milestone' } }) + '\n')
  git('add', '-A')
  git(...c, 'commit', '-q', '--amend', '--no-edit')
  const check = evidenceCheck(dir)
  assert.equal(check.status, 1, check.stdout + check.stderr)
  assert.match(check.stdout + check.stderr, /no está en verde/)
})

test('{files} leaves out the paths the merge deleted', t => {
  const out = sentinelOf(t)
  const { dir, git } = repo(t, { commands: { check: 'true', e2e: 'echo full', e2eTask: `printf '%s\\n' {files} > ${out}`, stress: null } })
  fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'apps/web/old.tsx'), 'old')
  markerCommit(git, dir)
  git('checkout', '-q', '-b', 'side')
  git('rm', '-q', 'apps/web/old.tsx')
  fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'apps/web/new.tsx'), 'new')
  git('add', '-A')
  git(...c, 'commit', '-q', '-m', 'feat: swap')
  git('checkout', '-q', 'main')
  git(...c, 'merge', '-q', '--no-ff', '-m', 'merge: h1 app task b9 swap', 'side')
  const result = runIn(dir, '--task', 'APP TASK B9')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.readFileSync(out, 'utf8').trim(), 'apps/web/new.tsx')
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})
