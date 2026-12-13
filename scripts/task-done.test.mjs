// Pruebas de task-done.mjs: qué rutas obligan a pasar el e2e y qué rechaza antes de tocar nada.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { touchesE2E } from './task-done.mjs'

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
  fs.writeFileSync(path.join(dir, '.coordinacion', 'cuadrilla.json'), JSON.stringify({ ...config, ...override }))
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
  ]
  for (const subject of subjects) {
    const { dir, git } = repo(t)
    mergeTouching(git, dir, 'apps/api/x.go', subject)
    const head = git('rev-parse', 'HEAD')
    const result = runIn(dir, '--task', 'APP TASK B9')
    assert.equal(result.status, 2, `${subject}: ${result.stderr}`)
    assert.match(result.stderr, /no es el merge de «APP TASK B9»/, subject)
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
  assert.deepEqual(Object.keys(evidence.e2e).sort(), ['exitCode', 'seconds'])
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
  assert.equal(record.kind, 'e2e')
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
