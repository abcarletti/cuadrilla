// Pruebas de close-milestone.mjs sobre repositorios git temporales: el script se copia dentro de
// `.coordinacion/scripts/` como en un proyecto real.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { reusableRuns, stressRunsNeeded } from './close-milestone.mjs'
import { appendRun, codeHash, readRuns, runsFile } from './lib/runs.mjs'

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
  // The tests themselves load the machine: the close must not wait for it.
  CUADRILLA_LOAD: '0',
}

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'echo checked', e2e: null, stress: null, quietCheck: 'true' },
  e2eTriggers: [],
}

function repo(t, commands = {}, extra = {}, branch = 'main') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-close-milestone-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', branch)
  const coord = path.join(dir, '.coordinacion')
  fs.mkdirSync(path.join(coord, 'scripts', 'lib'), { recursive: true })
  // Todos los `.mjs` de `scripts/` y `scripts/lib/` salvo los `*.test.mjs`.
  for (const sub of ['', 'lib']) {
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(coord, 'scripts', sub, f))
    }
  }
  // One green unless a test sets it: without stress every green is a run of the check.
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra, closing: { minGreenRuns: 1, minGreenChecks: 1, ...extra.closing }, commands: { ...config.commands, ...commands } }))
  fs.writeFileSync(path.join(coord, 'pendientes.md'), '# Pendientes\n')
  const estadoText = '## H1\nprevio\n| H1 | x | **Hecho** | — |\n| H1B | x | **Hecho** | — |\n| H2 | x | **Hecho** | — |\n| H3 | x | **Hecho** | — |\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n'
  const english = (extra.language ?? config.language) === 'en'
  fs.writeFileSync(path.join(coord, 'estado.md'), english ? estadoText.replace('<!-- evidencia obligatoria desde aquí -->', '<!-- evidence required from here -->').replace('## Por dónde continuar', '## Where to continue') : estadoText)
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

const script = (dir, name, env, ...args) => spawnSync(process.execPath, [path.join(dir, `.coordinacion/scripts/${name}.mjs`), ...args], { encoding: 'utf8', cwd: dir, env: { ...gitEnv, ...env } })
const runIn = (dir, ...args) => script(dir, 'close-milestone', {}, ...args)
const runWith = (dir, env, ...args) => script(dir, 'close-milestone', env, ...args)
const evidenceCheck = dir => script(dir, 'evidence-check', {})
// Abre el hito: las guardas estrictas solo cierran un hito abierto.
const open = (dir, milestone = 'H1') => {
  const result = script(dir, 'open-milestone', {}, '--milestone', milestone)
  assert.equal(result.status, 0, result.stdout + result.stderr)
}
const estado = dir => fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8')
const commitFile = (dir, git, file, text, message) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
  git('add', '-A')
  git('commit', '-q', '-m', message)
}
const records = dir => readRuns(runsFile(dir)).records
const closeEvidenceOf = (dir, git) => JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/H1-${git('rev-parse', 'HEAD~1').trim().slice(0, 7)}.json`), 'utf8'))
// Un rojo escrito a mano en la memoria, sobre el código de `sha`.
const red = (dir, sha, over = {}) =>
  appendRun(runsFile(dir), { kind: 'check', command: 'echo checked', sha, code: codeHash(sha, dir), branch: 'main', ok: false, dirty: false, flaky: false, exitCode: 1, seconds: 0, failures: ['node:t.test.mjs'], unidentified: [], ...over })

test('rejects a missing or malformed --milestone with exit code 2', t => {
  const { dir } = repo(t)
  for (const args of [[], ['--milestone'], ['--milestone', 'h2'], ['--milestone', 'H2; rm'], ['--milestone', 'H2', 'x']]) {
    assert.equal(runIn(dir, ...args).status, 2, JSON.stringify(args))
  }
})

test('refuses a secondary worktree and a dirty tree with exit code 2', t => {
  const { dir, git } = repo(t)
  const wt = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'x', wt)
  const second = spawnSync(process.execPath, [path.join(wt, '.coordinacion/scripts/close-milestone.mjs'), '--milestone', 'H1'], { encoding: 'utf8', cwd: wt, env: gitEnv })
  assert.equal(second.status, 2, second.stderr)
  assert.match(second.stderr, /árbol principal/)
  fs.rmSync(wt, { recursive: true, force: true })
  git('worktree', 'prune')
  git('branch', '-D', 'x')
  fs.writeFileSync(path.join(dir, 'loose.txt'), 'x')
  const dirty = runIn(dir, '--milestone', 'H1')
  assert.equal(dirty.status, 2, dirty.stderr)
  assert.match(dirty.stderr, /limpio/)
})

test('stops at clean-check when an orphan branch remains, writing nothing', t => {
  const { dir, git } = repo(t)
  open(dir)
  git('branch', 'old')
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('respects baseBranch and keepBranches: closes on develop with a kept owner branch and worktree', t => {
  const { dir, git } = repo(t, {}, { baseBranch: 'develop', keepBranches: ['feat/*', 'release'] }, 'develop')
  open(dir)
  git('branch', 'release')
  git('worktree', 'add', '-q', '-b', 'feat/owner', path.join(os.tmpdir(), path.basename(dir) + '-owner-wt'))
  t.after(() => fs.rmSync(path.join(os.tmpdir(), path.basename(dir) + '-owner-wt'), { recursive: true, force: true }))
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record h1 close evidence')
})

test('with e2e and stress null it records pending H0 and the status line says so', t => {
  const { dir, git } = repo(t)
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/H1-${sha}.json`), 'utf8'))
  assert.equal(evidence.kind, 'milestone')
  assert.equal(evidence.check.exitCode, 0)
  assert.deepEqual(evidence.e2e, { pending: 'H0' })
  assert.deepEqual(evidence.stress, { pending: 'H0' })
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), new RegExp(`^H1 CERRADO \\(pendiente de H0: e2e, stress\\) \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${sha}$`, 'm'))
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record h1 close evidence')
  assert.equal(git('status', '--porcelain').trim(), '')
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stderr)
})

test('e2e and stress false do not apply: no note, notApplicable evidence, and the check repeats up to minGreenChecks', t => {
  const { dir, git } = repo(t, { e2e: false, stress: false }, { closing: { minGreenRuns: 30, minGreenChecks: 3 } })
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  assert.match(estado(dir), new RegExp(`^H1 CERRADO \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${sha}$`, 'm'))
  const evidence = closeEvidenceOf(dir, git)
  assert.deepEqual(evidence.e2e, { notApplicable: true })
  assert.deepEqual(evidence.stress, { notApplicable: true })
  assert.equal(evidence.greenRules, 3)
  assert.equal(evidence.runs.green, 3)
  assert.equal(evidence.checkRuns.length, 2)
  assert.equal(records(dir).filter(r => r.kind === 'check' && r.ok).length, 3)
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('with stress pending of H0 the close still reaches minGreenChecks with the check', t => {
  const { dir, git } = repo(t, {}, { closing: { minGreenChecks: 4 } })
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(estado(dir), /^H1 CERRADO \(pendiente de H0: e2e, stress\) /m)
  const evidence = closeEvidenceOf(dir, git)
  assert.equal(evidence.runs.green, 4)
  assert.equal(records(dir).filter(r => r.kind === 'check' && r.ok).length, 4)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('open-milestone --min-green raises the greens of its milestone, with and without stress, and never lowers them', t => {
  const openWith = (dir, n) => assert.equal(script(dir, 'open-milestone', {}, '--milestone', 'H1', '--min-green', n).status, 0)
  const checks = repo(t, {}, { closing: { minGreenChecks: 1 } })
  openWith(checks.dir, '2')
  assert.equal(runIn(checks.dir, '--milestone', 'H1').status, 0)
  assert.equal(closeEvidenceOf(checks.dir, checks.git).runs.minGreen, 2)
  assert.equal(evidenceCheck(checks.dir).status, 0)
  const stress = repo(t, { stress: 'true' }, { closing: { minGreenRuns: 3, stressSuites: 2 } })
  openWith(stress.dir, '5')
  assert.equal(runIn(stress.dir, '--milestone', 'H1').status, 0)
  assert.equal(closeEvidenceOf(stress.dir, stress.git).stress.runs, 2)
  const lower = repo(t, {}, { closing: { minGreenChecks: 2 } })
  openWith(lower.dir, '1')
  assert.equal(runIn(lower.dir, '--milestone', 'H1').status, 0)
  assert.equal(closeEvidenceOf(lower.dir, lower.git).runs.minGreen, 2)
})

test('a busy machine stops the close before the stress and writes nothing', t => {
  const { dir, git } = repo(t, { stress: 'true' })
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runWith(dir, { CUADRILLA_LOAD: '3', CUADRILLA_LOAD_WAIT_MS: '0' }, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /still busy \(load 3 per core[\s\S]*next: /)
  assert.equal(records(dir).filter(r => r.kind === 'stress').length, 0)
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('a red repeated check stops the close and writes nothing', t => {
  const { dir, git } = repo(t, { check: 'node -e "const f=require(\'fs\'),p=\'.git/n\';const n=f.existsSync(p)?+f.readFileSync(p,\'utf8\'):0;f.writeFileSync(p,String(n+1));process.exit(n>=1?1:0)"' }, { closing: { minGreenChecks: 3 } })
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('refuses with exit code 2 a milestone that already has a CERRADO line, writing nothing', t => {
  const { dir, git } = repo(t)
  open(dir)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  const head = git('rev-parse', 'HEAD')
  const again = runIn(dir, '--milestone', 'H1')
  assert.equal(again.status, 2, again.stderr)
  assert.match(again.stderr, /H1 ya está cerrado/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  open(dir, 'H1B')
  const other = runIn(dir, '--milestone', 'H1B')
  assert.equal(other.status, 0, other.stderr)
})

test('lists only the pending command when the other one is configured', t => {
  const { dir, git } = repo(t, { e2e: 'echo "  3 passed (1s)"' })
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, `.coordinacion/evidencias/H1-${sha}.json`), 'utf8'))
  assert.equal(evidence.e2e.passed, 3)
  assert.deepEqual(evidence.stress, { pending: 'H0' })
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /^H1 CERRADO \(pendiente de H0: stress\) /m)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('with every command configured the line has no annotation and stress keeps exitCode and seconds', t => {
  const { dir } = repo(t, { e2e: 'echo ok', stress: 'echo ok' }, { closing: { minGreenRuns: 2 } })
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8'), /^H1 CERRADO \d{4}/m)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('a failing command stops the close and writes nothing', t => {
  for (const key of ['check', 'e2e', 'stress']) {
    const { dir, git } = repo(t, { check: 'true', e2e: 'true', stress: 'true', [key]: 'exit 3' }, { closing: { minGreenRuns: 2 } })
    open(dir)
    const head = git('rev-parse', 'HEAD')
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 1, `${key}: ${result.stderr}`)
    assert.equal(git('rev-parse', 'HEAD'), head)
    assert.equal(fs.readdirSync(path.join(dir, '.coordinacion/evidencias')).some(f => /^H1-[0-9a-f]{7}\.json$/.test(f)), false)
  }
})

test('a check command that dirties the tree exits 1 and writes nothing', t => {
  const { dir, git } = repo(t, { check: 'touch stray.txt' })
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /sucio/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(fs.readdirSync(path.join(dir, '.coordinacion/evidencias')).some(f => /^H1-[0-9a-f]{7}\.json$/.test(f)), false)
})

// ---- Guardas de cierre con memoria (C6) ----

const hasCloseEvidence = dir => fs.readdirSync(path.join(dir, '.coordinacion/evidencias')).some(f => /^H1-[0-9a-f]{7}\.json$/.test(f))

test('stressRunsNeeded asks for the stress runs that are missing, and at least one', () => {
  assert.equal(stressRunsNeeded({ greens: 0, minGreenRuns: 30, stressSuites: 1 }), 30)
  assert.equal(stressRunsNeeded({ greens: 25, minGreenRuns: 30, stressSuites: 1 }), 5)
  assert.equal(stressRunsNeeded({ greens: 1, minGreenRuns: 5, stressSuites: 2 }), 2)
  assert.equal(stressRunsNeeded({ greens: 0, minGreenRuns: 5, stressSuites: 2 }), 3)
  assert.equal(stressRunsNeeded({ greens: 40, minGreenRuns: 30, stressSuites: 1 }), 1)
  assert.equal(stressRunsNeeded({ greens: 40, minGreenRuns: 30, stressSuites: 1, reusable: 1 }), 0)
  assert.equal(stressRunsNeeded({ greens: 30, minGreenRuns: 30, stressSuites: 1, reusable: 2 }), 0)
  assert.equal(stressRunsNeeded({ greens: 25, minGreenRuns: 30, stressSuites: 2, reusable: 1 }), 3)
})

test('reusableRuns keeps only the green clean runs of that kind, command and code since the opening, not cited before', () => {
  const since = new Date('2026-11-17T10:00:00.000Z')
  const good = { id: 'good', kind: 'stress', command: 's', code: 'c', at: '2026-11-17T10:00:00.000Z', ok: true, dirty: false, flaky: false }
  const bad = [{ kind: 'e2e' }, { command: 'o' }, { code: 'd' }, { at: '2026-11-17T09:59:59.999Z' }, { ok: false }, { dirty: true }, { flaky: true }, { suspect: true }, { id: 'cited' }].map((over, i) => ({ ...good, id: `bad${i}`, ...over }))
  const found = reusableRuns([...bad, good, { ...good, id: 'later' }], { kind: 'stress', command: 's', code: 'c', since, citedBefore: new Set(['cited']) })
  assert.deepEqual(found.map(r => r.id), ['good', 'later'])
})

test('refuses a branch other than baseBranch with exit code 2', t => {
  const { dir, git } = repo(t)
  open(dir)
  git('checkout', '-q', '-b', 'other')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.match(result.stderr, /main/)
})

test('refuses a milestone that is not open', t => {
  const { dir, git } = repo(t)
  const head = git('rev-parse', 'HEAD')
  const notOpen = runIn(dir, '--milestone', 'H1')
  assert.equal(notOpen.status, 2, notOpen.stdout + notOpen.stderr)
  assert.match(notOpen.stderr, /open-milestone/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  open(dir)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  const closed = runIn(dir, '--milestone', 'H1')
  assert.equal(closed.status, 2, closed.stderr)
  assert.match(closed.stderr, /ya está cerrado/)
})

test('refuses forbidden variables from the environment and from env files, and drops MAKEFLAGS', t => {
  const { dir, git } = repo(t, {}, { closing: { forbiddenEnv: ['E2E_ARGS'] } })
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: ignore env')
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const fromEnv = runWith(dir, { E2E_ARGS: 'x' }, '--milestone', 'H1')
  assert.equal(fromEnv.status, 2, fromEnv.stdout + fromEnv.stderr)
  assert.match(fromEnv.stderr, /E2E_ARGS/)
  fs.writeFileSync(path.join(dir, '.env'), 'E2E_ARGS=x\n')
  const fromFile = runIn(dir, '--milestone', 'H1')
  assert.equal(fromFile.status, 2, fromFile.stdout + fromFile.stderr)
  assert.match(fromFile.stderr, /\.env/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(records(dir).length, 0)
  fs.writeFileSync(path.join(dir, '.env'), 'E2E_ARGS=\n')
  const empty = runIn(dir, '--milestone', 'H1')
  assert.equal(empty.status, 0, empty.stdout + empty.stderr)
  // MAKEFLAGS no llega a los comandos del cierre.
  const other = repo(t, { check: 'test -z "$MAKEFLAGS"' })
  open(other.dir)
  const flags = runWith(other.dir, { MAKEFLAGS: ' -- X=1' }, '--milestone', 'H1')
  assert.equal(flags.status, 0, flags.stdout + flags.stderr)
})

test('refuses a forbidden variable passed on the make command line', t => {
  if (spawnSync('make', ['--version']).status !== 0) return t.skip('make no está instalado')
  const { dir, git } = repo(t, {}, { closing: { forbiddenEnv: ['E2E_ARGS'] } })
  fs.writeFileSync(path.join(dir, 'Makefile'), 'export\nclose: ; node .coordinacion/scripts/close-milestone.mjs --milestone H1\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: makefile')
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = spawnSync('make', ['close', 'E2E_ARGS=x'], { encoding: 'utf8', cwd: dir, env: gitEnv })
  assert.notEqual(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout + result.stderr, /E2E_ARGS/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(records(dir).length, 0)
  // El código de salida 2 del script llega a make como «Error 2».
  assert.match(result.stderr, /Error 2/)
})

test('refuses with 1 an unexplained red on the closing code before running anything', t => {
  for (const failures of [['node:t.test.mjs'], []]) {
    const { dir, git } = repo(t)
    open(dir)
    const head = git('rev-parse', 'HEAD').trim()
    const bad = red(dir, head, { failures })
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.match(result.stderr, new RegExp(bad.id))
    assert.match(result.stderr, /runs\.mjs explain/)
    assert.equal(records(dir).length, 1)
    assert.equal(git('rev-parse', 'HEAD').trim(), head)
  }
})

test('runs stress until the minimum of green runs', t => {
  const { dir, git } = repo(t, { check: 'true', stress: 'true' }, { closing: { minGreenRuns: 5, stressSuites: 2 } })
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(records(dir).filter(r => r.kind === 'stress').length, 2)
  const evidence = closeEvidenceOf(dir, git)
  assert.equal(evidence.v, 2)
  assert.equal(evidence.stress.runs, 2)
  assert.equal(evidence.stress.runIds.length, 2)
  assert.equal(evidence.runs.green, 5)
  assert.equal(evidence.runs.minGreen, 5)
  assert.equal(evidence.branch, 'main')
  assert.equal(evidence.code, codeHash(evidence.sha, dir))
  assert.equal(evidence.check.runId, records(dir).find(r => r.kind === 'check').id)
  assert.match(estado(dir), /^H1 CERRADO \(pendiente de H0: e2e\) \d{4}-\d{2}-\d{2} \d{2}:\d{2} [0-9a-f]{7}$/m)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('does not count greens recorded with another command', t => {
  const { dir, git } = repo(t, { check: 'true', stress: 'true' }, { closing: { minGreenRuns: 5, stressSuites: 2 } })
  open(dir)
  const head = git('rev-parse', 'HEAD').trim()
  appendRun(runsFile(dir), { kind: 'stress', command: 'otro', sha: head, code: codeHash(head, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 0, failures: [], unidentified: [] })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(closeEvidenceOf(dir, git).stress.runs, 2)
  assert.equal(records(dir).filter(r => r.kind === 'stress' && r.command === 'true').length, 2)
})

test('counts the greens that are already in the memory and still runs stress once', t => {
  const { dir, git } = repo(t, { check: 'true', stress: 'true' }, { closing: { minGreenRuns: 3, stressSuites: 1 } })
  open(dir)
  const head = git('rev-parse', 'HEAD').trim()
  for (let i = 0; i < 3; i++) appendRun(runsFile(dir), { kind: 'check', command: 'true', sha: head, code: codeHash(head, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 0, failures: [], unidentified: [] })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(closeEvidenceOf(dir, git).stress.runs, 1)
  assert.equal(closeEvidenceOf(dir, git).runs.green, 5)
})

test('a red stress run stops the close and writes nothing', t => {
  const { dir, git } = repo(t, { check: 'true', stress: 'echo "--- FAIL: TestX (0.00s)"; echo "FAIL\texample.com/p"; exit 1' }, { closing: { minGreenRuns: 3 } })
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(hasCloseEvidence(dir), false)
  const bad = records(dir).find(r => r.kind === 'stress')
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.failures, ['go:example.com/p:TestX'])
  // Y el siguiente cierre se para antes de ejecutar nada: hay un rojo sin explicar sobre este código.
  const again = runIn(dir, '--milestone', 'H1')
  assert.equal(again.status, 1, again.stdout + again.stderr)
  assert.equal(records(dir).length, 2)
})

function earlierRed(t, extra, failures) {
  const made = repo(t, {}, extra)
  const { dir, git } = made
  commitFile(dir, git, 'src/a.js', 'one\n', 'feat: a')
  commitFile(dir, git, 't.test.mjs', 'x\n', 'test: t')
  const older = git('rev-parse', 'HEAD').trim()
  open(dir)
  commitFile(dir, git, 'src/a.js', 'two\n', 'fix: a')
  return { ...made, older, bad: red(dir, older, { failures }) }
}

test('repeats the failed ids still owed since the opening and records them', t => {
  const { dir, git } = earlierRed(t, { repeat: { node: 'true {file}' }, closing: { repeatTimes: 3 } }, ['node:t.test.mjs'])
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const evidence = closeEvidenceOf(dir, git)
  const repeat = records(dir).find(r => r.kind === 'repeat')
  assert.deepEqual(evidence.runs.repeats, [{ id: 'node:t.test.mjs', runId: repeat.id, command: 'true t.test.mjs', times: 3, passes: 3 }])
  assert.equal(evidenceCheck(dir).status, 0, evidenceCheck(dir).stderr)
})

test('repeats an owed stress red with its seed and writes redRules 4 in the evidence', t => {
  const { dir, git, older } = earlierRed(t, { repeat: { node: 'echo [[seed={seed} ]]{file}' }, closing: { repeatTimes: 3 } }, [])
  red(dir, older, { kind: 'stress', command: 's', failures: ['node:t.test.mjs'], seed: '42' })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /seed=42 t\.test\.mjs/)
  assert.equal(records(dir).find(r => r.kind === 'repeat').seed, '42')
  assert.equal(closeEvidenceOf(dir, git).redRules, 4)
  assert.equal(closeEvidenceOf(dir, git).repeatLoad, null)
})

test('an owed js red is repeated under closing.repeatLoad and the evidence keeps the load', t => {
  const { dir, git, older } = earlierRed(t, { repeat: { js: 'true' }, closing: { repeatTimes: 2, repeatLoad: 'sleep 600' } }, [])
  red(dir, older, { failures: ['js:web:a.test.ts'] })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(records(dir).find(r => r.kind === 'repeat').load, 'sleep 600')
  const evidence = closeEvidenceOf(dir, git)
  assert.equal(evidence.redRules, 4)
  assert.equal(evidence.repeatLoad, 'sleep 600')
  assert.equal(evidenceCheck(dir).status, 0, evidenceCheck(dir).stderr)
})

const clockCommand = `node -e "require('fs').appendFileSync('clocks.txt', process.env.CUADRILLA_CLOCK + ' ' + process.env.TZ + '\\n')"`
const twoClocks = [{ at: '2026-12-14T05:30:00+01:00', tz: 'Europe/Madrid' }, { at: '2026-12-31T23:59:00Z', tz: 'UTC' }]

test('runs the adverse clocks in order, records them as clock and cites them in the evidence', t => {
  const { dir, git } = repo(t, { check: 'true' }, { closing: { adverseClock: { command: clockCommand, clocks: twoClocks } } })
  fs.writeFileSync(path.join(dir, '.gitignore'), 'clocks.txt\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: ignore clocks')
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(fs.readFileSync(path.join(dir, 'clocks.txt'), 'utf8'), '2026-12-14T05:30:00+01:00 Europe/Madrid\n2026-12-31T23:59:00Z UTC\n')
  const runs = records(dir).filter(r => r.kind === 'clock')
  assert.deepEqual(runs.map(r => r.clock), twoClocks)
  const evidence = closeEvidenceOf(dir, git)
  assert.deepEqual(evidence.clocks, twoClocks.map((c, i) => ({ ...c, runId: runs[i].id })))
  assert.equal(evidenceCheck(dir).status, 0, evidenceCheck(dir).stderr)
})

test('a red adverse clock stops the close with a next line and writes nothing', t => {
  const command = `node -e "process.exit(process.env.TZ === 'Pacific/Kiritimati' ? 1 : 0)"`
  const clocks = [twoClocks[0], { at: '2026-12-14T05:30:00+14:00', tz: 'Pacific/Kiritimati' }]
  const { dir, git } = repo(t, { check: 'true' }, { closing: { adverseClock: { command, clocks } } })
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /^next: a test depends on the clock \(2026-12-14T05:30:00\+14:00 Pacific\/Kiritimati\): make each test set its own clock, then close again$/m)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(hasCloseEvidence(dir), false)
})

test('the adverse clocks run right after the check: a red one leaves no e2e, stress nor repeat in the memory', t => {
  const { dir, git } = repo(t, { check: 'true', e2e: 'true', stress: 'true' }, { repeat: { node: 'true {file}' }, closing: { adverseClock: { command: 'exit 1', clocks: [twoClocks[0]] } } })
  commitFile(dir, git, 't.test.mjs', 'x\n', 'test: add t')
  open(dir)
  red(dir, git('rev-parse', 'HEAD').trim(), { command: 'true' })
  commitFile(dir, git, 'x.mjs', 'x\n', 'feat: other code')
  const before = records(dir).length
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.deepEqual(records(dir).slice(before).map(r => r.kind), ['check', 'clock'])
})

test('a clock command that is not found exits 3 and writes nothing', t => {
  const { dir, git } = repo(t, { check: 'true' }, { closing: { adverseClock: { command: 'cuadrilla-no-such-command-xyz', clocks: [twoClocks[0]] } } })
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 3, result.stdout + result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(records(dir).some(r => r.kind === 'clock'), false)
})

test('with adverseClock null there is no clock record and no clocks in the evidence', t => {
  const { dir, git } = repo(t, { check: 'true' })
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(records(dir).some(r => r.kind === 'clock'), false)
  assert.equal('clocks' in closeEvidenceOf(dir, git), false)
})

test('ignores earlier reds without identified tests and settles block failures with its own check', t => {
  const { dir, git, older } = earlierRed(t, { repeat: { node: 'false' } }, [])
  const many = Array.from({ length: 11 }, (_, i) => `node:f${i}.test.mjs`)
  red(dir, older, { failures: many })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.deepEqual(closeEvidenceOf(dir, git).runs.repeats, [])
  assert.equal(records(dir).filter(r => r.kind === 'repeat').length, 0)
})

test('stops with 1 when an owed id has no template, printing the manual command', t => {
  const { dir, git } = earlierRed(t, {}, ['go:example.com/p:TestX'])
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stdout + result.stderr, /repeat\.mjs --id go:example\.com\/p:TestX --command/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(hasCloseEvidence(dir), false)
})

test('stops with 1 when an owed id fails its repetition, and when a block failure or a flaky run is not settled', t => {
  const failing = earlierRed(t, { repeat: { node: 'false {file}' } }, ['node:t.test.mjs'])
  const result = runIn(failing.dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.equal(hasCloseEvidence(failing.dir), false)
  // Un intermitente sin pruebas identificadas solo se salda explicándolo.
  const flaky = earlierRed(t, {}, [])
  red(flaky.dir, flaky.older, { flaky: true, failures: [], exitCode: 0 })
  const flakyResult = runIn(flaky.dir, '--milestone', 'H1')
  assert.equal(flakyResult.status, 1, flakyResult.stdout + flakyResult.stderr)
  assert.match(flakyResult.stdout + flakyResult.stderr, /runs\.mjs explain/)
  // Una rotura en bloque de una rama que no entra en esta: su sha no es antecesor del cierre.
  const block = repo(t)
  open(block.dir)
  block.git('checkout', '-q', '-b', 'abandoned')
  commitFile(block.dir, block.git, 'src/x.js', 'x\n', 'feat: x')
  const abandoned = block.git('rev-parse', 'HEAD').trim()
  block.git('checkout', '-q', 'main')
  block.git('branch', '-D', 'abandoned')
  red(block.dir, abandoned, { failures: Array.from({ length: 11 }, (_, i) => `node:g${i}.test.mjs`) })
  const blockResult = runIn(block.dir, '--milestone', 'H1')
  assert.equal(blockResult.status, 1, blockResult.stdout + blockResult.stderr)
  assert.match(blockResult.stdout + blockResult.stderr, /rama abandonada/)
})

test('stops without writing anything when a step is interrupted', t => {
  const { dir, git } = repo(t, { check: 'kill -TERM $$' })
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 143, result.stdout + result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(hasCloseEvidence(dir), false)
  assert.equal(records(dir).length, 0)
})

test('records env values, env file keys without values and versions', t => {
  const { dir, git } = repo(t, {}, { closing: { recordEnv: ['CHECK_DEADLINE', 'NOT_SET'], versions: { node: 'node --version', missing: 'definitely-not-a-command-zz' } } })
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: ignore env')
  fs.writeFileSync(path.join(dir, '.env'), 'SECRET=hunter2-zz\n')
  open(dir)
  const result = runWith(dir, { CHECK_DEADLINE: '900' }, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const evidence = closeEvidenceOf(dir, git)
  assert.equal(evidence.env.CHECK_DEADLINE, '900')
  assert.equal(evidence.env.NOT_SET, null)
  assert.ok(evidence.envFileKeys['.env'].includes('SECRET'))
  const file = fs.readdirSync(path.join(dir, '.coordinacion/evidencias')).find(f => /^H1-[0-9a-f]{7}\.json$/.test(f))
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.coordinacion/evidencias', file), 'utf8'), /hunter2/)
  assert.match(evidence.versions.node, /^v\d/)
  assert.equal(evidence.versions.missing, 'no disponible')
})

test('closes again a reopened milestone and evidence-check stays green', t => {
  const { dir, git } = repo(t)
  open(dir)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  commitFile(dir, git, 'src/a.js', 'x\n', 'feat: code after the close')
  const reopened = script(dir, 'reopen-milestone', {}, '--milestone', 'H1')
  assert.equal(reopened.status, 0, reopened.stdout + reopened.stderr)
  const again = runIn(dir, '--milestone', 'H1')
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.equal(estado(dir).split('\n').filter(l => /^H1 CERRADO/.test(l)).length, 2)
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('refuses with 1 when the milestone lines do not follow the order of their commits', t => {
  const { dir, git } = repo(t)
  open(dir, 'H1')
  open(dir, 'H2')
  const lines = estado(dir).split('\n')
  const a = lines.findIndex(l => l.startsWith('H1 ABIERTO'))
  const b = lines.findIndex(l => l.startsWith('H2 ABIERTO'))
  ;[lines[a], lines[b]] = [lines[b], lines[a]]
  fs.writeFileSync(path.join(dir, '.coordinacion/estado.md'), lines.join('\n'))
  git('commit', '-q', '-am', 'docs: swap lines')
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /orden de sus commits/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(records(dir).length, 0)
})

test('says which other milestones stay open', t => {
  const { dir } = repo(t)
  open(dir, 'H1')
  open(dir, 'H2')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /otros hitos abiertos: H2/)
  const last = runIn(dir, '--milestone', 'H2')
  assert.equal(last.status, 0, last.stdout + last.stderr)
  assert.doesNotMatch(last.stdout, /otros hitos abiertos/)
})

// ---- Correcciones de la revisión ----

test('writes closedAt, taken before the last read of the memory and not after the time of the line', t => {
  const before = Date.now()
  const { dir, git } = repo(t)
  open(dir)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  const evidence = closeEvidenceOf(dir, git)
  const closedAt = Date.parse(evidence.closedAt)
  assert.ok(!Number.isNaN(closedAt), evidence.closedAt)
  assert.match(evidence.closedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  assert.ok(closedAt >= before)
  assert.ok(closedAt < Date.now() + 1000)
  // Todo lo que registró el cierre es anterior a closedAt.
  for (const r of records(dir)) assert.ok(Date.parse(r.at) <= closedAt, r.id)
})

test('stops at skip-check when a test file has an only, writing nothing', t => {
  const { dir, git } = repo(t)
  commitFile(dir, git, 't.test.mjs', "import test from 'node:test'\ntest.only('x', () => {})\n", 'test: only')
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /skip-check/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(hasCloseEvidence(dir), false)
  assert.equal(records(dir).length, 0)
})

test('stops after the last read of the memory when a command leaves an unexplained red on the closing code', t => {
  const { dir, git } = repo(t, { stress: 'node .coordinacion/inject.mjs' }, { closing: { minGreenRuns: 1 } })
  fs.writeFileSync(
    path.join(dir, '.coordinacion/inject.mjs'),
    `import { appendRun, codeHash, runsFile } from './scripts/lib/runs.mjs'
import { execFileSync } from 'node:child_process'
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
appendRun(runsFile(), { kind: 'check', command: 'otro worktree', sha, code: codeHash(sha), branch: 'main', ok: false, dirty: false, flaky: false, exitCode: 1, seconds: 0, failures: ['node:t.test.mjs'], unidentified: [] })
`,
  )
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: inject')
  open(dir)
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /rojo sin explicar sobre el código del cierre/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(hasCloseEvidence(dir), false)
})

test('lists every flaky run and every id without a way to repeat it before running anything', t => {
  const { dir, git, older } = earlierRed(t, { repeat: { node: 'true {file}' } }, ['go:example.com/p:TestX'])
  red(dir, older, { failures: ['js::missing.test.ts'], command: 'otro' })
  red(dir, older, { flaky: true, failures: [], exitCode: 0 })
  const before = records(dir).length
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  const output = result.stdout + result.stderr
  assert.match(output, /go:example\.com\/p:TestX/)
  assert.match(output, /js::missing\.test\.ts/)
  assert.match(output, /intermitente/)
  assert.equal(output.match(/usa --command/g)?.length ?? 0, 0)
  assert.equal(records(dir).length, before)
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('does not suggest --command twice when a node test file no longer exists', t => {
  const { dir } = earlierRed(t, { repeat: { node: 'true {file}' } }, ['node:gone.test.mjs'])
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  const output = result.stdout + result.stderr
  assert.match(output, /gone\.test\.mjs no existe/)
  assert.equal(output.match(/--command/g).length, 1)
})

test('records the explained reds on the closing code in runs.explained', t => {
  const { dir, git } = repo(t)
  open(dir)
  const head = git('rev-parse', 'HEAD').trim()
  const bad = red(dir, head)
  appendRun(runsFile(dir), { kind: 'note', run: bad.id, reason: 'fallo del entorno, ya explicado', sha: head, code: bad.code, branch: 'main' })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const { explained } = closeEvidenceOf(dir, git).runs
  assert.deepEqual(explained, [{ id: bad.id, kind: 'check', at: bad.at, reason: 'fallo del entorno, ya explicado' }])
  assert.equal(evidenceCheck(dir).status, 0)
})

test('leaves out of runs.repeats the repetitions from before the opening', t => {
  const { dir, git } = repo(t)
  const head = git('rev-parse', 'HEAD').trim()
  const repeat = at => ({ at, kind: 'repeat', command: 'true t.test.mjs', target: 'node:t.test.mjs', times: 3, passes: 3, sha: head, code: codeHash(head, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 0, failures: [], unidentified: [] })
  const old = appendRun(runsFile(dir), repeat(new Date(Date.now() - 3_600_000).toISOString()))
  open(dir)
  const fresh = appendRun(runsFile(dir), repeat(new Date(Date.now() + 1000).toISOString()))
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.deepEqual(closeEvidenceOf(dir, git).runs.repeats.map(r => r.runId), [fresh.id])
  assert.notEqual(old.id, fresh.id)
})

test('stops without writing anything when a repetition is interrupted', t => {
  const { dir, git } = earlierRed(t, { repeat: { node: 'kill -TERM $$; true {file}' } }, ['node:t.test.mjs'])
  const head = git('rev-parse', 'HEAD')
  const before = records(dir).length
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 143, result.stdout + result.stderr)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(hasCloseEvidence(dir), false)
  assert.equal(records(dir).filter(r => r.kind === 'repeat').length, 0)
  assert.equal(records(dir).length, before + 1)
})

test('exits with the code of the signal when clean-check or skip-check die by one', t => {
  const { dir, git } = repo(t)
  fs.writeFileSync(path.join(dir, '.coordinacion/scripts/skip-check.mjs'), "process.kill(process.pid, 'SIGTERM')\nsetTimeout(() => {}, 5000)\n")
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: stub')
  open(dir)
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 143, result.stdout + result.stderr)
  assert.equal(records(dir).length, 0)
})

test('an environment fault (exit 127) in any command exits 3 with the next: line and writes nothing', t => {
  for (const key of ['check', 'e2e', 'stress']) {
    const { dir, git } = repo(t, { check: 'true', e2e: 'true', stress: 'true', [key]: 'exit 127' }, { closing: { minGreenRuns: 2 } })
    open(dir)
    const head = git('rev-parse', 'HEAD')
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 3, `${key}: ${result.stderr}`)
    assert.match(result.stderr, /next: environment fault \(exit 127\): fix the environment and rerun; this does not count against the task/)
    assert.equal(git('rev-parse', 'HEAD'), head)
    assert.equal(hasCloseEvidence(dir), false)
    assert.equal(records(dir).filter(r => r.exitCode === 127).length, 0)
  }
})

// ---- opening and closing gates (task 5) ----
const mergeSide = (dir, git, branch, file, subject) => {
  git('switch', '-q', '-c', branch)
  commitFile(dir, git, file, branch, `feat: ${branch}`)
  git('switch', '-q', 'main')
  git('merge', '--no-ff', '-q', '-m', subject, branch)
  git('branch', '-q', '-D', branch)
  return git('rev-parse', 'HEAD').trim()
}
const refused = (t, dir, git, args, pattern) => {
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, ...args)
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, pattern)
  assert.match(result.stderr, /\nnext: /)
  assert.equal(git('rev-parse', 'HEAD'), head)
}
const withEstado = (dir, git, transform) => commitFile(dir, git, '.coordinacion/estado.md', transform(estado(dir)), 'docs: edit the status')

test('refuses with 1 when the row of the milestone is not marked Hecho or says «en cierre»', t => {
  const { dir, git } = repo(t)
  open(dir)
  withEstado(dir, git, text => `| H1 | x | En curso | — |\n${text}`)
  refused(t, dir, git, ['--milestone', 'H1'], /the row does not start with \*\*Hecho\*\*/)
  withEstado(dir, git, text => text.replace('En curso', '**Hecho**') + '\n14. **H1 en cierre** (hoy)\n')
  refused(t, dir, git, ['--milestone', 'H1'], /says "\*\*H1 en cierre\*\*"/)
  withEstado(dir, git, text => text.replace('\n14. **H1 en cierre** (hoy)\n', '\n'))
  const ok = runIn(dir, '--milestone', 'H1')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
})

test('a project in English closes with **Done** and refuses **Hecho** (focus 5)', t => {
  const { dir, git } = repo(t, {}, { language: 'en' })
  open(dir)
  refused(t, dir, git, ['--milestone', 'H1'], /the row does not start with \*\*Done\*\*/)
  withEstado(dir, git, text => text.replaceAll('**Hecho**', '**Done**'))
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
})

test('refuses a merge without DONE unless decisiones.md carries its exact subject', t => {
  const { dir, git } = repo(t)
  open(dir)
  const subject = 'merge: h1 app task b9 add the side'
  mergeSide(dir, git, 'side-b9', 'src/b9.js', subject)
  mergeSide(dir, git, 'side-old', 'src/old.js', 'merge: h0 app task b1 of another milestone')
  refused(t, dir, git, ['--milestone', 'H1'], /merge: h1 app task b9/)
  commitFile(dir, git, '.coordinacion/decisiones.md', '- accepted without DONE: merge: h1 app task b9 other title\n', 'docs: decision')
  refused(t, dir, git, ['--milestone', 'H1'], /decisiones\.md/)
  commitFile(dir, git, '.coordinacion/decisiones.md', `- accepted without DONE: ${subject} (reason)\n`, 'docs: decision')
  const ok = runIn(dir, '--milestone', 'H1')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
})

test('refuses while a plan of the milestone stays under docs, and h1 does not match h11', t => {
  const { dir, git } = repo(t)
  open(dir)
  commitFile(dir, git, 'docs/planes/h11-other.md', 'x', 'docs: other plan')
  commitFile(dir, git, 'docs/plans/2026-12-13-h1x.md', 'x', 'docs: other plan 2')
  commitFile(dir, git, 'docs/superpowers/plans/H1-plan.md', 'x', 'docs: plan')
  refused(t, dir, git, ['--milestone', 'H1'], /docs\/superpowers\/plans\/H1-plan\.md/)
  git('rm', '-q', 'docs/superpowers/plans/H1-plan.md')
  git('commit', '-q', '-m', 'docs: remove the plan')
  commitFile(dir, git, 'docs/planes/h1-x.md', 'x', 'docs: plan')
  refused(t, dir, git, ['--milestone', 'H1'], /docs\/planes\/h1-x\.md/)
  git('rm', '-q', 'docs/planes/h1-x.md')
  git('commit', '-q', '-m', 'docs: remove the plan')
  // The pattern applies to the whole path: a folder named after the milestone counts, h11 still does not.
  commitFile(dir, git, 'docs/planes/h11/plan.md', 'x', 'docs: other plan 3')
  commitFile(dir, git, 'docs/planes/h1/plan.md', 'x', 'docs: plan in a folder')
  refused(t, dir, git, ['--milestone', 'H1'], /docs\/planes\/h1\/plan\.md/)
  git('rm', '-q', 'docs/planes/h1/plan.md')
  git('commit', '-q', '-m', 'docs: remove the plan')
  const ok = runIn(dir, '--milestone', 'H1')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
})

test('refuses with 1 when pendientes-check --closing finds an expired entry', t => {
  const { dir, git } = repo(t)
  open(dir)
  commitFile(dir, git, '.coordinacion/pendientes.md', '- [APP, H1; disparador: la primera tarea] x\n', 'docs: pending')
  refused(t, dir, git, ['--milestone', 'H1'], /pendientes-check/)
})

test('runs commands.cleanCheck next to the clean-check of cuadrilla', t => {
  const failing = repo(t, { cleanCheck: 'exit 1' })
  open(failing.dir)
  refused(t, failing.dir, failing.git, ['--milestone', 'H1'], /cleanCheck/)
  const passing = repo(t, { cleanCheck: 'true' })
  open(passing.dir)
  const ok = runIn(passing.dir, '--milestone', 'H1')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
})

test('quiet-check runs before the executions and after them, with a foreign test runner alive it exits 1', t => {
  const { dir, git } = repo(t, { quietCheck: null })
  open(dir)
  const psDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-ps-'))
  t.after(() => fs.rmSync(psDir, { recursive: true, force: true }))
  const psFile = path.join(psDir, 'ps.txt')
  fs.writeFileSync(psFile, '  777 1 node /x/vitest/vitest.mjs run\n')
  const before = runWith(dir, { QUIET_CHECK_PS_FILE: psFile }, '--milestone', 'H1')
  assert.equal(before.status, 1, before.stdout + before.stderr)
  assert.match(before.stderr, /777 node/)
  assert.match(before.stderr, /\nnext: /)
  assert.equal(records(dir).length, 0, 'nothing ran')
  // Quiet at the start, a runner appears while the check runs: the second quiet-check catches it.
  fs.writeFileSync(psFile, '')
  git('commit', '--allow-empty', '-q', '-m', 'chore: keep going')
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ ...config, commands: { ...config.commands, quietCheck: null, check: `echo '  778 1 node /x/vitest/vitest.mjs run' > '${psFile}'` } }))
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: config')
  const after = runWith(dir, { QUIET_CHECK_PS_FILE: psFile }, '--milestone', 'H1')
  assert.equal(after.status, 1, after.stdout + after.stderr)
  assert.match(after.stderr, /778 node/)
  assert.doesNotMatch(estado(dir), /^H1 CERRADO/m)
})

test('commands.quietCheck replaces the script: a failing one stops the close', t => {
  const { dir, git } = repo(t, { quietCheck: 'echo busy; exit 1' })
  open(dir)
  refused(t, dir, git, ['--milestone', 'H1'], /quietCheck/)
})

test('the red e2e of a task covered-by another one does not block the close', t => {
  const { dir, git } = repo(t, { e2e: 'echo ok', e2eTask: 'echo ok' }, { areas: ['APP', 'MOBILE'], e2eTriggers: ['apps/web/'] })
  open(dir)
  const covered = mergeSide(dir, git, 'covered-side', 'apps/web/a.tsx', 'merge: h1 app task b9 the red one')
  mergeSide(dir, git, 'covering-side', 'apps/web/b.tsx', 'merge: h1 mobile task m1 the fix')
  // The red e2e of the covered merge is recorded now, after the opening; the covering DONE is committed two minutes later.
  appendRun(runsFile(dir), { kind: 'e2e-task', command: 'echo ok', sha: covered, code: codeHash(covered, dir), branch: 'main', ok: false, dirty: false, flaky: false, exitCode: 1, seconds: 3, failures: ['e2e/a.spec.ts'], unidentified: [], at: new Date().toISOString() })
  const later = new Date(Date.now() + 120_000).toISOString()
  assert.equal(script(dir, 'task-done', { GIT_COMMITTER_DATE: later }, '--task', 'MOBILE TASK M1').status, 0)
  const done = script(dir, 'task-done', {}, '--task', 'APP TASK B9', '--sha', covered, '--covered-by', 'MOBILE TASK M1')
  assert.equal(done.status, 0, done.stdout + done.stderr)
  const closed = runIn(dir, '--milestone', 'H1')
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('refuses with 1 when the milestone has no row in the milestones table of estado.md', t => {
  const { dir, git } = repo(t)
  open(dir)
  withEstado(dir, git, text => text.replace('| H1 | x | **Hecho** | — |\n', ''))
  refused(t, dir, git, ['--milestone', 'H1'], /next: add the row of H1 to the milestones table of estado\.md marked \*\*Hecho\*\*/)
})

test('a missing pendientes.md exits 2 with a next line, in open and in close', t => {
  const { dir, git } = repo(t)
  git('rm', '-q', '.coordinacion/pendientes.md')
  git('commit', '-q', '-m', 'docs: drop pending')
  const opened = script(dir, 'open-milestone', {}, '--milestone', 'H1')
  assert.equal(opened.status, 2, opened.stdout + opened.stderr)
  assert.match(opened.stderr, /next: create \.coordinacion\/pendientes\.md/)
  const { dir: dir2, git: git2 } = repo(t)
  open(dir2)
  git2('rm', '-q', '.coordinacion/pendientes.md')
  git2('commit', '-q', '-m', 'docs: drop pending')
  const closed = runIn(dir2, '--milestone', 'H1')
  assert.equal(closed.status, 2, closed.stdout + closed.stderr)
  assert.match(closed.stderr, /next: create \.coordinacion\/pendientes\.md/)
})

test('D14: a green clean full e2e already recorded on the exact code of the close is the close e2e and is not run again', t => {
  const sentinel = path.join(os.tmpdir(), `cuadrilla-close-sentinel-${process.pid}-${Date.now()}`)
  t.after(() => fs.rmSync(sentinel, { force: true }))
  const e2e = `touch ${sentinel}`
  const { dir, git } = repo(t, { e2e })
  open(dir)
  const sha = git('rev-parse', 'HEAD').trim()
  const earlier = appendRun(runsFile(dir), { kind: 'e2e', command: e2e, sha, code: codeHash(sha, dir), branch: 'feat/h1-integration', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 900, failures: [], unidentified: [] })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(fs.existsSync(sentinel), false, 'the full e2e did not run again')
  assert.equal(records(dir).filter(r => r.kind === 'e2e').length, 1)
  const evidence = closeEvidenceOf(dir, git)
  assert.deepEqual(evidence.e2e, { exitCode: 0, seconds: 900, runId: earlier.id })
  assert.equal(evidenceCheck(dir).status, 0)
})

test('D14: an e2e-task run, a red, dirty or other-code e2e, or one of another command is not the close e2e', t => {
  const sentinel = path.join(os.tmpdir(), `cuadrilla-close-sentinel-${process.pid}-${Date.now()}`)
  t.after(() => fs.rmSync(sentinel, { force: true }))
  const e2e = `touch ${sentinel}`
  const { dir, git } = repo(t, { e2e })
  open(dir)
  const sha = git('rev-parse', 'HEAD').trim()
  const base = { kind: 'e2e', command: e2e, sha, code: codeHash(sha, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [] }
  appendRun(runsFile(dir), { ...base, kind: 'e2e-task' })
  appendRun(runsFile(dir), { ...base, dirty: true })
  appendRun(runsFile(dir), { ...base, code: 'other-code' })
  appendRun(runsFile(dir), { ...base, command: 'other' })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(fs.existsSync(sentinel), true, 'the full e2e ran')
  assert.equal(closeEvidenceOf(dir, git).e2e.runId, records(dir).findLast(r => r.kind === 'e2e').id)
})

test('D14: a reopened milestone does not reuse the e2e of its previous close', t => {
  const sentinel = path.join(os.tmpdir(), `cuadrilla-close-sentinel-${process.pid}-${Date.now()}`)
  t.after(() => fs.rmSync(sentinel, { force: true }))
  const { dir, git } = repo(t, { e2e: `touch ${sentinel}` })
  open(dir)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(fs.existsSync(sentinel), true)
  fs.rmSync(sentinel)
  // Reopened with no code change: a red on the code of the close is the reason.
  const sha = git('rev-parse', 'HEAD~1').trim()
  const redRun = red(dir, sha, { sha })
  const reopened = script(dir, 'reopen-milestone', {}, '--milestone', 'H1')
  assert.equal(reopened.status, 0, reopened.stdout + reopened.stderr)
  assert.equal(script(dir, 'runs', {}, 'explain', '--run', redRun.id, '--reason', 'environment').status, 0)
  const again = runIn(dir, '--milestone', 'H1')
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.equal(fs.existsSync(sentinel), true, 'the full e2e ran again')
  assert.equal(records(dir).filter(r => r.kind === 'e2e').length, 2)
})

test('D14: a suspect or older-than-the-opening e2e is not reused', t => {
  const { dir, git } = repo(t, { e2e: 'echo ok' })
  const sha0 = git('rev-parse', 'HEAD').trim()
  const base = { kind: 'e2e', command: 'echo ok', sha: sha0, branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [] }
  appendRun(runsFile(dir), { ...base, code: codeHash(sha0, dir), at: new Date(Date.now() - 3_600_000).toISOString() })
  open(dir)
  appendRun(runsFile(dir), { ...base, code: codeHash(sha0, dir), suspect: true })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const e2es = records(dir).filter(r => r.kind === 'e2e')
  assert.equal(e2es.length, 3, 'a third run was made')
  assert.equal(closeEvidenceOf(dir, git).e2e.runId, e2es[2].id)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('D14: a reused e2e takes its Playwright counts from its log when there is one', t => {
  const e2e = 'echo never'
  const { dir, git } = repo(t, { e2e })
  open(dir)
  const sha = git('rev-parse', 'HEAD').trim()
  const earlier = appendRun(runsFile(dir), { kind: 'e2e', command: e2e, sha, code: codeHash(sha, dir), branch: 'x', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 5, failures: [], unidentified: [] })
  fs.mkdirSync(path.join(dir, '.git/cuadrilla/logs'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.git/cuadrilla/logs', `${earlier.id}.log`), '  7 passed (1m)\n  1 skipped\n')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.deepEqual(closeEvidenceOf(dir, git).e2e, { exitCode: 0, seconds: 5, runId: earlier.id, passed: 7, skipped: 1, failed: 0, flaky: 0 })
})

test('D14: evidence-check rejects a close whose cited e2e is marked suspect', t => {
  const { dir } = repo(t, { e2e: 'echo ok' })
  open(dir)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(evidenceCheck(dir).status, 0)
  const file = runsFile(dir)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/("kind":"e2e",.*?)"ok":true/, '$1"ok":true,"suspect":true'))
  const check = evidenceCheck(dir)
  assert.equal(check.status, 1, check.stdout + check.stderr)
  assert.match(check.stdout + check.stderr, /el cierre cita la ejecución/)
})

// ---- A recorded stress on the code of the close is not repeated ----

// `commands.stress` leaves one line in a file outside the repository each time it runs.
function markedStress(t, closing = {}) {
  const mark = path.join(os.tmpdir(), `cuadrilla-close-stress-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  t.after(() => fs.rmSync(mark, { force: true }))
  const command = `echo run >> ${mark}`
  const made = repo(t, { check: 'true', stress: command }, { closing })
  const marks = () => (fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').split('\n').filter(Boolean).length : 0)
  const recorded = (over = {}) => {
    const sha = made.git('rev-parse', 'HEAD').trim()
    return appendRun(runsFile(made.dir), { kind: 'stress', command, sha, code: codeHash(sha, made.dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 900, failures: [], unidentified: [], ...over })
  }
  return { ...made, marks, recorded }
}

test('a green stress already recorded on the code of the close covers the minimum: none runs and the evidence cites it', t => {
  const { dir, git, marks, recorded } = markedStress(t)
  open(dir)
  const earlier = recorded()
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(marks(), 0)
  assert.match(result.stdout, new RegExp(`reusing the green stress ${earlier.id}`))
  assert.deepEqual(closeEvidenceOf(dir, git).stress, { exitCode: 0, seconds: 0, runs: 0, runIds: [earlier.id], reused: [earlier.id] })
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('two milestones closed one after the other on the same code run one stress', t => {
  const { dir, git, marks } = markedStress(t)
  open(dir, 'H1')
  open(dir, 'H2')
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  const first = closeEvidenceOf(dir, git).stress.runIds
  const second = runIn(dir, '--milestone', 'H2')
  assert.equal(second.status, 0, second.stdout + second.stderr)
  assert.equal(marks(), 1)
  assert.match(second.stdout, new RegExp(`reusing the green stress ${first[0]}`))
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('a reopened milestone does not reuse the stress its previous close cited', t => {
  const { dir, git, marks } = markedStress(t)
  open(dir)
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  const sha = git('rev-parse', 'HEAD~1').trim()
  const redRun = red(dir, sha, { sha })
  assert.equal(script(dir, 'reopen-milestone', {}, '--milestone', 'H1').status, 0)
  assert.equal(script(dir, 'runs', {}, 'explain', '--run', redRun.id, '--reason', 'environment').status, 0)
  const again = runIn(dir, '--milestone', 'H1')
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.equal(marks(), 2)
})

test('a stress from before the opening, of other code, dirty, suspect or of another command is not reused', t => {
  for (const over of [{ at: new Date(Date.now() - 3_600_000).toISOString() }, { code: 'other-code' }, { dirty: true }, { suspect: true }, { command: 'other' }]) {
    const { dir, git, marks, recorded } = markedStress(t)
    open(dir)
    recorded(over)
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 0, JSON.stringify(over) + result.stdout + result.stderr)
    assert.equal(marks(), 1, JSON.stringify(over))
    assert.equal('reused' in closeEvidenceOf(dir, git).stress, false)
  }
})

test('with a stress to reuse and a higher minimum only the missing runs are launched', t => {
  const { dir, git, marks, recorded } = markedStress(t)
  assert.equal(script(dir, 'open-milestone', {}, '--milestone', 'H1', '--min-green', '5').status, 0)
  const earlier = [recorded(), recorded()]
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  // One green of the check and two of the recorded stresses: two more.
  assert.equal(marks(), 2)
  const { stress, runs } = closeEvidenceOf(dir, git)
  assert.equal(stress.runs, 2)
  assert.deepEqual(stress.reused, earlier.map(r => r.id))
  assert.deepEqual(stress.runIds, records(dir).filter(r => r.kind === 'stress').map(r => r.id))
  assert.equal(runs.green, 5)
  assert.equal(evidenceCheck(dir).status, 0)
})

// ---- closing.testOnly: only test files changed since a green stress ----

const GO_TEST = 'package x\n\nfunc TestX(t *testing.T) {}\n'

// A green stress on A, then `changes` on B. `test-only` leaves its `{files}` in a file outside the repository.
function testOnlyRepo(t, changes, { exit = 0, testOnly = true, closing = {}, before = '' } = {}) {
  const only = path.join(os.tmpdir(), `cuadrilla-close-only-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const mark = `${only}-stress`
  t.after(() => {
    fs.rmSync(only, { force: true })
    fs.rmSync(mark, { force: true })
  })
  const stress = `echo run >> ${mark}`
  const cfg = testOnly ? { paths: ['_test\\.go$'], exclude: ['helpers_test\\.go$'], requires: { '_test\\.go$': '^func Test' }, times: 2, command: `${before}printf '%s\\n' {files} > ${only}; : {base} {seed} {times}; exit ${exit}` } : null
  const made = repo(t, { check: 'true', stress }, { closing: { ...closing, testOnly: cfg } })
  const { dir, git } = made
  for (const file of ['x.go', 'x_test.go', 'y_test.go', 'helpers_test.go']) commitFile(dir, git, file, file.endsWith('_test.go') ? GO_TEST : 'package x\n', `add ${file}`)
  open(dir)
  const base = git('rev-parse', 'HEAD').trim()
  const earlier = appendRun(runsFile(dir), { kind: 'stress', command: stress, sha: base, code: codeHash(base, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 900, failures: [], unidentified: [] })
  for (const [file, text] of Object.entries(changes)) {
    if (text === null) fs.rmSync(path.join(dir, file))
    else fs.writeFileSync(path.join(dir, file), text)
  }
  git('add', '-A')
  git('commit', '-q', '-m', 'test: change')
  const files = () => (fs.existsSync(only) ? fs.readFileSync(only, 'utf8').split('\n').filter(Boolean) : null)
  const stressed = () => fs.existsSync(mark)
  return { ...made, base, earlier, files, stressed }
}
const CHANGED = `${GO_TEST}// changed\n`

test('only a test file changed since a green stress: test-only runs instead and the evidence says so', t => {
  const { dir, git, earlier, files, stressed } = testOnlyRepo(t, { 'x_test.go': CHANGED })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(stressed(), false)
  assert.deepEqual(files(), ['x_test.go'])
  assert.match(result.stdout, /test-only instead of the stress \(seed \d+\)/)
  const run = records(dir).find(r => r.kind === 'test-only')
  assert.equal(run.reusedFrom, earlier.id)
  const { stress, runs } = closeEvidenceOf(dir, git)
  assert.deepEqual(stress, { exitCode: 0, seconds: 0, runs: 0, runIds: [earlier.id], reusedFrom: earlier.id, testOnly: { runId: run.id, files: ['x_test.go'], deleted: [], affected: [], seed: run.seed, seconds: run.seconds } })
  // One green of the check and `stressSuites` of the reused stress.
  assert.equal(runs.green, 2)
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('other code, a test helper, no closing.testOnly or only deleted tests: the stress runs', t => {
  for (const [changes, options] of [
    [{ 'x.go': 'package x // changed\n' }, {}],
    [{ 'helpers_test.go': CHANGED }, {}],
    [{ 'x_test.go': CHANGED }, { testOnly: false }],
    [{ 'y_test.go': null }, {}],
  ]) {
    const { dir, git, files, stressed } = testOnlyRepo(t, changes, options)
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.equal(stressed(), true, JSON.stringify(changes))
    assert.equal(files(), null)
    assert.equal('reusedFrom' in closeEvidenceOf(dir, git).stress, false)
    if (options.testOnly !== false) assert.match(result.stdout, /the stress runs: since the stress/)
  }
})

test('a red test-only run stops the close and writes nothing', t => {
  const { dir, git, stressed } = testOnlyRepo(t, { 'x_test.go': CHANGED }, { exit: 1 })
  const head = git('rev-parse', 'HEAD')
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /the test-only run failed/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(stressed(), false)
})

test('a test-only command that exits with a not-run code leaves the stress to run', t => {
  const { dir, git, stressed } = testOnlyRepo(t, { 'x_test.go': CHANGED }, { exit: 75, closing: { notRunExitCodes: [75] } })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(stressed(), true)
  assert.match(result.stdout, /exited with 75/)
  assert.equal('reusedFrom' in closeEvidenceOf(dir, git).stress, false)
  assert.equal(records(dir).some(r => r.kind === 'test-only'), false)
})

test('a deleted test file is not passed to the test-only command', t => {
  const { dir, git, files, stressed } = testOnlyRepo(t, { 'y_test.go': null, 'x_test.go': CHANGED })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(stressed(), false)
  assert.deepEqual(files(), ['x_test.go'])
  assert.deepEqual(closeEvidenceOf(dir, git).stress.testOnly.deleted, ['y_test.go'])
})

test('a minimum that one reused stress does not reach runs the stress', t => {
  const { dir, git, files, stressed } = testOnlyRepo(t, { 'x_test.go': CHANGED }, { closing: { minGreenRuns: 3 } })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(stressed(), true)
  assert.equal(files(), null)
  assert.match(result.stdout, /does not reach the minimum of 3 greens/)
  assert.equal(closeEvidenceOf(dir, git).stress.runs, 2)
})

test('the test-only run goes under closing.repeatLoad', t => {
  const loaded = path.join(os.tmpdir(), `cuadrilla-close-load-${process.pid}-${Date.now()}`)
  t.after(() => fs.rmSync(loaded, { force: true }))
  const { dir } = testOnlyRepo(t, { 'x_test.go': CHANGED }, { before: `sleep 1; test -f ${loaded} || exit 9; `, closing: { repeatLoad: `touch ${loaded}; sleep 600` } })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test('a reopened milestone closing the same code runs its stress again', t => {
  const { dir, git, stressed } = testOnlyRepo(t, { 'x_test.go': CHANGED })
  assert.equal(runIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(stressed(), false)
  // A red on that code, reopen, and explain it.
  const sha = closeEvidenceOf(dir, git).sha
  const red = appendRun(runsFile(dir), { kind: 'check', command: 'true', sha, code: codeHash(sha, dir), branch: 'main', ok: false, dirty: false, flaky: false, exitCode: 1, seconds: 1, failures: ['node:x'], unidentified: [] })
  const reopened = spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/reopen-milestone.mjs'), '--milestone', 'H1'], { cwd: dir, encoding: 'utf8', env: gitEnv })
  assert.equal(reopened.status, 0, reopened.stdout + reopened.stderr)
  appendRun(runsFile(dir), { kind: 'note', run: red.id, reason: 'environment' })
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /the stress runs: an earlier close of H1 was on this same code/)
  assert.equal(stressed(), true)
})

// ---- closing.testOnly.helpers and the repeats of an earlier commit ----

const WEB_TESTS = { paths: ['\\.test\\.ts$'], exclude: [], helpers: ['^src/test/'], requires: {}, times: 2 }

// A green stress, a red of a.test.ts on earlier code and its green repeat, all before `changes`. `log` gets one line per
// stress, test-only run (with its files) and repeat that the close launches.
function reuseRepo(t, changes, over = {}, files = {}) {
  const log = path.join(os.tmpdir(), `cuadrilla-close-reuse-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  t.after(() => fs.rmSync(log, { force: true }))
  const stress = `echo stress >> ${log}`
  const testOnly = { ...WEB_TESTS, command: `echo test-only {files} >> ${log}; : {base}`, ...over }
  const made = repo(t, { check: 'true', stress }, { repeat: { js: `echo repeat {file} >> ${log}` }, closing: { repeatTimes: 1, testOnly } })
  const { dir, git } = made
  commitFile(dir, git, 'src/app.ts', 'one\n', 'feat: app')
  open(dir)
  const id = 'js:web:src/a.test.ts'
  const old = git('rev-parse', 'HEAD').trim()
  red(dir, old, { command: 'true', failures: [id] })
  commitFile(dir, git, 'src/test/leaving.ts', 'one\n', 'test: helper')
  commitFile(dir, git, 'src/a.test.ts', 'one\n', 'test: a')
  commitFile(dir, git, 'src/b.test.ts', "import './test/leaving'\n", 'test: b')
  for (const [file, text] of Object.entries(files)) commitFile(dir, git, file, text, `test: add ${file}`)
  const sha = git('rev-parse', 'HEAD').trim()
  const green = { sha, code: codeHash(sha, dir), branch: 'main', ok: true, dirty: false, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [] }
  appendRun(runsFile(dir), { ...green, kind: 'stress', command: stress })
  const repeat = appendRun(runsFile(dir), { ...green, kind: 'repeat', command: 'x', target: id, times: 1, passes: 1, load: null })
  for (const [file, text] of Object.entries(changes)) commitFile(dir, git, file, text, `test: change ${file}`)
  const launched = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [])
  return { ...made, id, sha, repeat, launched }
}

test('a diff that only changes a helper runs test-only on its tests, not the stress, and reuses the repeat of the others', t => {
  const { dir, git, id, sha, repeat, launched } = reuseRepo(t, { 'src/test/leaving.ts': 'two\n' })
  const pending = script(dir, 'repeat', {}, '--pending', '--milestone', 'H1', '--list')
  assert.equal(pending.status, 0, pending.stderr)
  assert.match(pending.stdout, new RegExp(`${id}: reusing the green repeat ${repeat.id}[^]*no queda nada pendiente`))
  const result = runIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.deepEqual(launched(), ['test-only src/b.test.ts'])
  assert.match(result.stdout, new RegExp(`reusing the green repeat ${repeat.id} of ${sha.slice(0, 7)}`))
  const { stress, runs, redRules } = closeEvidenceOf(dir, git)
  assert.deepEqual([stress.testOnly.files, stress.testOnly.affected], [[], ['src/b.test.ts']])
  assert.deepEqual(records(dir).find(r => r.kind === 'test-only').affected, ['src/b.test.ts'])
  assert.equal(redRules, 4)
  assert.deepEqual(runs.repeats, [])
  assert.deepEqual(runs.reusedRepeats, [{ id, runId: repeat.id, sha }])
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stdout + check.stderr)
})

test('product code, the test itself or no closing.testOnly.helpers: the owed test repeats at the close', t => {
  for (const [changes, over, expected] of [
    [{ 'src/app.ts': 'two\n' }, {}, ['stress', 'repeat src/a.test.ts']],
    [{ 'src/a.test.ts': 'two\n' }, {}, ['test-only src/a.test.ts', 'repeat src/a.test.ts']],
    [{ 'src/test/leaving.ts': 'two\n' }, { helpers: [] }, ['stress', 'repeat src/a.test.ts']],
  ]) {
    const { dir, git, launched } = reuseRepo(t, changes, over)
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.deepEqual(launched(), expected)
    assert.deepEqual(closeEvidenceOf(dir, git).runs.reusedRepeats, [])
    assert.equal(evidenceCheck(dir).status, 0, evidenceCheck(dir).stderr)
  }
})

test('a test that uses what changed through another file, or by its name in path.join, runs and repeats at the close', t => {
  const cases = [
    [{ 'src/test/board.ts': "import '../b.test'\n", 'src/a.test.ts': "import './test/board'\n" }, { 'src/b.test.ts': 'two\n' }, 'src/b.test.ts src/a.test.ts'],
    [{ 'src/a.test.ts': "import './b.test'\n" }, { 'src/test/leaving.ts': 'two\n' }, 'src/a.test.ts src/b.test.ts'],
    [{ 'src/a.test.ts': "read(path.join(dir, 'test', 'leaving.ts'))\n" }, { 'src/test/leaving.ts': 'two\n' }, 'src/a.test.ts src/b.test.ts'],
  ]
  for (const [files, changes, ran] of cases) {
    const { dir, git, launched } = reuseRepo(t, changes, {}, files)
    const result = runIn(dir, '--milestone', 'H1')
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.deepEqual(launched(), [`test-only ${ran}`, 'repeat src/a.test.ts'])
    assert.deepEqual(closeEvidenceOf(dir, git).runs.reusedRepeats, [])
    assert.equal(evidenceCheck(dir).status, 0, evidenceCheck(dir).stderr)
  }
})
