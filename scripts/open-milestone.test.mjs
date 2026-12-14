// Pruebas de open-milestone.mjs sobre repositorios git temporales: los scripts se copian dentro de
// `.coordinacion/scripts/` como en un proyecto real.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { COMMIT_SUBJECT, insertStatusLine } from './lib/evidence.mjs'
import { HOOK_LINE } from './lib/hooks.mjs'
import { GITIGNORE_ENTRIES } from './lib/install-plan.mjs'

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

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'true', e2e: null, stress: null, quietCheck: 'true' },
  e2eTriggers: [],
}

// Copia a `.coordinacion/scripts/` todos los `.mjs` de `scripts/` y `scripts/lib/` salvo los `*.test.mjs`.
function copyScripts(coord) {
  for (const sub of ['', 'lib']) {
    fs.mkdirSync(path.join(coord, 'scripts', sub), { recursive: true })
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(coord, 'scripts', sub, f))
    }
  }
}

function repo(t, extra = {}, branch = 'main') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-open-milestone-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', branch)
  const coord = path.join(dir, '.coordinacion')
  copyScripts(coord)
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra }))
  fs.writeFileSync(path.join(coord, 'pendientes.md'), '# Pendientes\n')
  const estadoText = '## H1\nprevio\n| H1 | x | **Hecho** | — |\n| H1B | x | **Hecho** | — |\n| H2 | x | **Hecho** | — |\n| H3 | x | **Hecho** | — |\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n'
  fs.writeFileSync(path.join(coord, 'estado.md'), extra.language === 'en' ? estadoText.replace('<!-- evidencia obligatoria desde aquí -->', '<!-- evidence required from here -->').replace('## Por dónde continuar', '## Where to continue') : estadoText)
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

const script = name => `.coordinacion/scripts/${name}.mjs`
const run = (dir, name, ...args) => spawnSync(process.execPath, [path.join(dir, script(name)), ...args], { encoding: 'utf8', cwd: dir, env: gitEnv })
const openIn = (dir, ...args) => run(dir, 'open-milestone', ...args)
const evidenceCheck = dir => run(dir, 'evidence-check')
const estado = dir => fs.readFileSync(path.join(dir, '.coordinacion/estado.md'), 'utf8')
const commitFile = (dir, git, file, text, message) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
  git('add', '-A')
  git('commit', '-q', '-m', message)
}

test('rejects a bad milestone, a secondary worktree, a dirty tree and a branch other than baseBranch with exit code 2', t => {
  const { dir, git } = repo(t)
  for (const args of [[], ['--milestone'], ['--milestone', 'h2'], ['--milestone', 'H2; rm'], ['--milestone', 'H2', 'x']]) {
    assert.equal(openIn(dir, ...args).status, 2, JSON.stringify(args))
  }
  const wt = path.join(dir, 'wt')
  git('worktree', 'add', '-q', '-b', 'x', wt)
  const second = spawnSync(process.execPath, [path.join(wt, script('open-milestone')), '--milestone', 'H1'], { encoding: 'utf8', cwd: wt, env: gitEnv })
  assert.equal(second.status, 2, second.stderr)
  assert.match(second.stderr, /árbol principal/)
  fs.rmSync(wt, { recursive: true, force: true })
  git('worktree', 'prune')
  git('branch', '-D', 'x')
  git('switch', '-q', '-c', 'feat/other')
  const other = openIn(dir, '--milestone', 'H1')
  assert.equal(other.status, 2, other.stderr)
  assert.match(other.stderr, /rama base/)
  git('switch', '-q', 'main')
  fs.writeFileSync(path.join(dir, 'loose.txt'), 'x')
  const dirty = openIn(dir, '--milestone', 'H1')
  assert.equal(dirty.status, 2, dirty.stderr)
  assert.match(dirty.stderr, /limpio/)
})

test('opens a milestone with its line, evidence and commit', t => {
  const { dir, git } = repo(t)
  const result = openIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  assert.match(estado(dir), new RegExp(`^H1 ABIERTO \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ${sha}$`, 'm'))
  const file = `.coordinacion/evidencias/H1-ABIERTO-${sha}.json`
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
  assert.equal(evidence.kind, 'open')
  assert.equal(evidence.milestone, 'H1')
  assert.equal(evidence.sha, git('rev-parse', 'HEAD~1').trim())
  assert.match(result.stdout, new RegExp(`open-milestone: H1 ABIERTO .* \\(${file.replaceAll('.', '\\.')}\\)`))
  assert.equal(git('log', '-1', '--format=%s').trim(), 'docs: record h1 open')
  assert.equal(git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').length, 2)
  assert.equal(git('status', '--porcelain').trim(), '')
  const check = evidenceCheck(dir)
  assert.equal(check.status, 0, check.stderr)
})

test('refuses an open milestone and a closed one with exit code 2', t => {
  const { dir, git } = repo(t)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  const head = git('rev-parse', 'HEAD')
  const again = openIn(dir, '--milestone', 'H1')
  assert.equal(again.status, 2, again.stderr)
  assert.match(again.stderr, /ya está abierto/)
  assert.equal(run(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  const closed = openIn(dir, '--milestone', 'H1')
  assert.equal(closed.status, 2, closed.stderr)
  assert.match(closed.stderr, /reopen-milestone/)
  assert.notEqual(git('rev-parse', 'HEAD'), head)
  assert.equal(git('log', '--format=%s', '-1').trim(), 'docs: record h1 close evidence')
})

test('refuses with 1 when a strict close has code after it', t => {
  const { dir, git } = repo(t)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  const closed = run(dir, 'close-milestone', '--milestone', 'H1')
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  commitFile(dir, git, 'src/a.js', 'x', 'feat: code after the close')
  const head = git('rev-parse', 'HEAD')
  const refused = openIn(dir, '--milestone', 'H2')
  assert.equal(refused.status, 1, refused.stdout + refused.stderr)
  assert.match(refused.stderr, /reopen-milestone\.mjs --milestone H1/)
  assert.match(refused.stderr, /src\/a\.js/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.doesNotMatch(estado(dir), /H2 ABIERTO/)

  // Con solo documentación después del cierre, abre.
  const docs = repo(t)
  assert.equal(openIn(docs.dir, '--milestone', 'H1').status, 0)
  assert.equal(run(docs.dir, 'close-milestone', '--milestone', 'H1').status, 0)
  commitFile(docs.dir, docs.git, 'docs/x.md', 'x', 'docs: only docs')
  const opened = openIn(docs.dir, '--milestone', 'H2')
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)
  assert.equal(evidenceCheck(docs.dir).status, 0)
})

test('a close written before the first opening line does not block', t => {
  const { dir, git } = repo(t)
  // Un cierre como los de 0.2.1: sin ninguna línea ABIERTO antes y con evidencia sin `v`.
  const sha = git('rev-parse', 'HEAD').trim()
  const line = `H1 CERRADO (pendiente de H0: e2e, stress) 2026-11-10 10:00 ${sha.slice(0, 7)}`
  const evidence = { kind: 'milestone', milestone: 'H1', sha, recordedAt: '2026-11-10 10:00', offset: '+0000', check: { exitCode: 0, seconds: 1 }, e2e: { pending: 'H0' }, stress: { pending: 'H0' } }
  fs.mkdirSync(path.join(dir, '.coordinacion/evidencias'), { recursive: true })
  fs.writeFileSync(path.join(dir, `.coordinacion/evidencias/H1-${sha.slice(0, 7)}.json`), JSON.stringify(evidence) + '\n')
  fs.writeFileSync(path.join(dir, '.coordinacion/estado.md'), insertStatusLine(estado(dir), line))
  git('add', '-A')
  git('commit', '-q', '-m', COMMIT_SUBJECT.milestone('H1'))
  commitFile(dir, git, 'src/a.js', 'x', 'feat: code after an old close')
  const opened = openIn(dir, '--milestone', 'H2')
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)
  assert.match(estado(dir), /^H2 ABIERTO /m)
})

test('code moved out of the code tree after a close still counts as code after it', t => {
  const { dir, git } = repo(t)
  commitFile(dir, git, 'src/a.js', 'export const a = 1\n'.repeat(20), 'feat: code')
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(run(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  fs.mkdirSync(path.join(dir, 'docs'))
  git('mv', 'src/a.js', 'docs/a.js')
  git('commit', '-q', '-m', 'refactor: move the code to docs')
  const refused = openIn(dir, '--milestone', 'H2')
  assert.equal(refused.status, 1, refused.stdout + refused.stderr)
  assert.match(refused.stderr, /src\/a\.js/)
})

test('a non-ASCII documentation file after a close does not block, and non-ASCII code is listed unquoted', t => {
  const { dir, git } = repo(t)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(run(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  commitFile(dir, git, 'docs/decisión.md', 'x', 'docs: a decision')
  assert.equal(openIn(dir, '--milestone', 'H2').status, 0)
  const second = repo(t)
  assert.equal(openIn(second.dir, '--milestone', 'H1').status, 0)
  assert.equal(run(second.dir, 'close-milestone', '--milestone', 'H1').status, 0)
  commitFile(second.dir, second.git, 'src/canción.ts', 'x', 'feat: code with an accent')
  const refused = openIn(second.dir, '--milestone', 'H2')
  assert.equal(refused.status, 1, refused.stderr)
  assert.match(refused.stderr, /src\/canción\.ts/)
  assert.doesNotMatch(refused.stderr, /\\303/)
})

test('a close whose evidence was deleted or has an invalid sha blocks the next opening with exit code 1', t => {
  const { dir, git } = repo(t)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(run(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  const sha = git('rev-parse', 'HEAD~1').trim().slice(0, 7)
  const file = path.join(dir, `.coordinacion/evidencias/H1-${sha}.json`)
  const evidence = JSON.parse(fs.readFileSync(file, 'utf8'))
  const head = git('rev-parse', 'HEAD').trim()
  const outside = path.join(os.tmpdir(), path.basename(dir) + '-outside.txt')
  t.after(() => fs.rmSync(outside, { force: true }))
  for (const tampered of [null, { ...evidence, sha: `--output=${outside}` }, { ...evidence, sha: 'zzz' }]) {
    if (tampered === null) git('rm', '-q', file)
    else fs.writeFileSync(file, JSON.stringify(tampered) + '\n')
    git('add', '-A')
    git('commit', '-q', '-m', 'chore: tamper with the evidence')
    const refused = openIn(dir, '--milestone', 'H2')
    assert.equal(refused.status, 1, refused.stdout + refused.stderr)
    assert.match(refused.stderr, /falta su evidencia o su sha no es válido/)
    assert.doesNotMatch(refused.stderr, /at .*\.mjs/)
    assert.equal(fs.existsSync(outside), false)
    git('reset', '-q', '--hard', head)
  }
})

test('when the commit fails it leaves the tree as it was and exits 1', t => {
  const { dir, git } = repo(t)
  fs.writeFileSync(path.join(dir, '.git/hooks/pre-commit'), '#!/bin/sh\necho rejected by hook >&2\nexit 1\n', { mode: 0o755 })
  const before = estado(dir)
  const head = git('rev-parse', 'HEAD')
  const result = openIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /no se pudo crear el commit/)
  assert.doesNotMatch(result.stderr, /at .*\.mjs/)
  assert.equal(git('status', '--porcelain').trim(), '')
  assert.equal(estado(dir), before)
  assert.equal(fs.existsSync(path.join(dir, '.coordinacion/evidencias')) && fs.readdirSync(path.join(dir, '.coordinacion/evidencias')).length > 0, false)
  assert.equal(git('rev-parse', 'HEAD'), head)
  // Quitado el obstáculo, se puede abrir.
  fs.rmSync(path.join(dir, '.git/hooks/pre-commit'))
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
})

test('with another milestone open when a close is written, its work does not count as code after that close', t => {
  const { dir, git } = repo(t)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(openIn(dir, '--milestone', 'H2').status, 0)
  const closed = run(dir, 'close-milestone', '--milestone', 'H1')
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  commitFile(dir, git, 'src/h2.js', 'x', 'feat: work of h2')
  const opened = openIn(dir, '--milestone', 'H3')
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('reopening an old milestone while the next one is open gives no false red', t => {
  const { dir, git } = repo(t)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(run(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  assert.equal(openIn(dir, '--milestone', 'H2').status, 0)
  commitFile(dir, git, 'src/x.js', 'x', 'feat: work of h2')
  const reopened = run(dir, 'reopen-milestone', '--milestone', 'H1')
  assert.equal(reopened.status, 0, reopened.stdout + reopened.stderr)
  commitFile(dir, git, 'src/y.js', 'x', 'fix: correction of h1')
  const opened = openIn(dir, '--milestone', 'H3')
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)
  assert.equal(evidenceCheck(dir).status, 0)
})

test('a close with code after it up to the next opening of another milestone still blocks', t => {
  const { dir, git } = repo(t)
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
  assert.equal(run(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  commitFile(dir, git, 'src/a.js', 'x', 'feat: code after the close')
  assert.equal(openIn(dir, '--milestone', 'H2').status, 1)
})

test('moving a milestone line in the status file does not hide code after a close', t => {
  const { dir, git } = repo(t)
  const ok = (name, ...args) => {
    const r = run(dir, name, ...args)
    assert.equal(r.status, 0, `${name} ${args.join(' ')}: ${r.stdout}${r.stderr}`)
  }
  ok('open-milestone', '--milestone', 'H1')
  ok('close-milestone', '--milestone', 'H1')
  ok('open-milestone', '--milestone', 'H2')
  ok('close-milestone', '--milestone', 'H2')
  commitFile(dir, git, 'src/x.js', 'x', 'feat: code with no milestone open')
  assert.equal(openIn(dir, '--milestone', 'H3').status, 1)
  ok('reopen-milestone', '--milestone', 'H1')
  const still = openIn(dir, '--milestone', 'H3')
  assert.equal(still.status, 1, still.stdout + still.stderr)
  assert.match(still.stderr, /src\/x\.js/)

  // Un commit solo de documentación que sube la línea REABIERTO por encima del cierre de H2.
  const lines = estado(dir).split('\n')
  const reopen = lines.findIndex(l => l.startsWith('H1 REABIERTO'))
  const [moved] = lines.splice(reopen, 1)
  lines.splice(lines.findIndex(l => l.startsWith('H2 CERRADO')), 0, moved)
  commitFile(dir, git, '.coordinacion/estado.md', lines.join('\n'), 'docs: tidy the status file')

  const check = evidenceCheck(dir)
  assert.equal(check.status, 1, check.stdout + check.stderr)
  assert.match(check.stderr, /fuera de orden/)
  const refused = openIn(dir, '--milestone', 'H3')
  assert.equal(refused.status, 1, refused.stdout + refused.stderr)
  assert.match(refused.stderr, /fuera de orden/)
  assert.doesNotMatch(estado(dir), /H3 ABIERTO/)
  const reopened = run(dir, 'reopen-milestone', '--milestone', 'H2')
  assert.equal(reopened.status, 1, reopened.stdout + reopened.stderr)
  assert.match(reopened.stderr, /fuera de orden/)
})

test('prints the other milestones that are still open', t => {
  const { dir } = repo(t)
  const first = openIn(dir, '--milestone', 'H1')
  assert.equal(first.status, 0, first.stderr)
  assert.doesNotMatch(first.stdout, /otros hitos abiertos/)
  const second = openIn(dir, '--milestone', 'H2')
  assert.equal(second.status, 0, second.stderr)
  assert.equal(second.stdout.split('\n').filter(l => l.includes('otros hitos abiertos')).length, 1)
  assert.match(second.stdout, /open-milestone: otros hitos abiertos: H1\b/)
  assert.equal(run(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  const third = openIn(dir, '--milestone', 'H3')
  assert.match(third.stdout, /otros hitos abiertos: H2\n/)
  assert.doesNotMatch(third.stdout, /otros hitos abiertos: .*H1/)
})

test('refuses with 1, writing nothing, when pendientes-check --opening finds an entry that waits for this opening', t => {
  const { dir, git } = repo(t)
  commitFile(dir, git, '.coordinacion/pendientes.md', '- [APP, H1; disparador: la apertura de H1] x\n', 'docs: pending')
  const head = git('rev-parse', 'HEAD')
  const result = openIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /pendientes\.md:1: H1 open:/)
  assert.match(result.stderr, /\nnext: /)
  assert.equal(git('rev-parse', 'HEAD'), head)
  commitFile(dir, git, '.coordinacion/pendientes.md', '- [APP, H2; disparador: la apertura de H2] x\n', 'docs: pending')
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
})

test('a project in English reads the English markers when opening (focus 5)', t => {
  const { dir, git } = repo(t, { language: 'en' })
  commitFile(dir, git, '.coordinacion/pendientes.md', '- [APP, H1; trigger: the opening of H1] x\n', 'docs: pending')
  const result = openIn(dir, '--milestone', 'H1')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /pendientes\.md:1: H1 open:/)
  // Spanish wording does not trigger it in an English project.
  commitFile(dir, git, '.coordinacion/pendientes.md', '- [APP, H1; disparador: la apertura de H1] x\n', 'docs: pending')
  assert.equal(openIn(dir, '--milestone', 'H1').status, 0)
})

test('after a strict close, only the installer commit is not code: fixed paths with exactly its lines, whatever the lock says (D11)', t => {
  let n = 0
  const closedRepo = () => {
    const r = repo(t)
    commitFile(r.dir, r.git, '.githooks/pre-commit', '#!/bin/sh\nexit 0\n', 'chore: own hooks')
    fs.chmodSync(path.join(r.dir, '.githooks/pre-commit'), 0o755)
    r.git('commit', '-q', '-am', 'chore: own hooks executable')
    r.git('config', 'core.hooksPath', '.githooks')
    assert.equal(openIn(r.dir, '--milestone', 'H1').status, 0)
    const closed = run(r.dir, 'close-milestone', '--milestone', 'H1')
    assert.equal(closed.status, 0, closed.stdout + closed.stderr)
    return r
  }
  // A commit of the lock with these files, without hooks (the tests judge evidence-check and open-milestone).
  const lockCommit = (dir, git, files, managed) => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
      fs.writeFileSync(path.join(dir, file), text, { mode: 0o755 })
    }
    fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla-lock.json'), `${JSON.stringify({ version: '1.0.0', files: {}, managed, n: n++ })}\n`)
    git('add', '-A')
    git('commit', '-q', '--no-verify', '-m', 'chore: update cuadrilla')
  }
  const real = {
    '.githooks/pre-commit': `#!/bin/sh\n${HOOK_LINE('pre-commit')}\nexit 0\n`,
    '.githooks/pre-merge-commit': `#!/bin/sh\n${HOOK_LINE('pre-merge-commit')}\n`,
    '.gitignore': `${GITIGNORE_ENTRIES.join('\n')}\n`,
  }
  const managed = ['.githooks/pre-commit', '.githooks/pre-merge-commit', '.gitignore']
  const refused = (dir, pattern) => {
    assert.notEqual(evidenceCheck(dir).status, 0)
    const r = openIn(dir, '--milestone', 'H2')
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stderr, pattern)
  }

  // The edits of the update branch under `.coordinacion/` and `docs/` (cuadrilla.json, a plan): not code.
  const guideEdits = dir => {
    const file = path.join(dir, '.coordinacion/cuadrilla.json')
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), tests: { expectedSkips: {} }, commands: { ...config.commands, e2eTask: null } }))
    fs.mkdirSync(path.join(dir, 'docs/planes'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'docs/planes/h2.md'), '# H2\n\nLevel: medium.\n')
  }

  // The real installer commit on a branch, with the guide's `.coordinacion/` and `docs/` edits in the same commit,
  // merged with --no-ff: neither the commit nor the merge is code.
  const ok = closedRepo()
  ok.git('switch', '-q', '-c', 'chore/cuadrilla-update')
  guideEdits(ok.dir)
  lockCommit(ok.dir, ok.git, real, managed)
  ok.git('switch', '-q', 'main')
  ok.git('merge', '-q', '--no-ff', '--no-verify', '-m', 'merge: chore/cuadrilla-update', 'chore/cuadrilla-update')
  assert.equal(evidenceCheck(ok.dir).status, 0, evidenceCheck(ok.dir).stderr)
  const opened = openIn(ok.dir, '--milestone', 'H2')
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)

  // The same commit with a project test file adapted in it: that is code after the close, named; it goes in the first
  // task of the next milestone (reported on 1.0.0-alpha.2).
  const withTest = closedRepo()
  guideEdits(withTest.dir)
  lockCommit(withTest.dir, withTest.git, { ...real, 'scripts/e2e-lock.test.mjs': 'export {}\n' }, managed)
  const checked = evidenceCheck(withTest.dir)
  assert.equal(checked.status, 1, checked.stdout + checked.stderr)
  assert.match(checked.stderr, /hay código posterior al cierre: .*scripts\/e2e-lock\.test\.mjs$/m)
  refused(withTest.dir, /scripts\/e2e-lock\.test\.mjs/)

  // Attack 1: code the lock claims to manage.
  const evil = closedRepo()
  lockCommit(evil.dir, evil.git, { ...real, 'apps/api/evil.go': 'package evil\n' }, [...managed, 'apps/api/evil.go'])
  refused(evil.dir, /apps\/api\/evil\.go/)
  // Attack 2: after the installer commit, a hook gutted (its line and its own body replaced) in another commit of the
  // lock. (Restoring the hook exactly as it was at the close would leave no code after it: the diff is empty.)
  const gutted = closedRepo()
  lockCommit(gutted.dir, gutted.git, real, managed)
  lockCommit(gutted.dir, gutted.git, { '.githooks/pre-commit': '#!/bin/sh\ntrue\n' }, managed)
  refused(gutted.dir, /\.githooks\/pre-commit/)
  // A managed path changed without the lock counts as well.
  const later = closedRepo()
  lockCommit(later.dir, later.git, real, managed)
  fs.writeFileSync(path.join(later.dir, '.gitignore'), 'y\n')
  later.git('commit', '-q', '--no-verify', '-am', 'chore: ignore more')
  refused(later.dir, /\.gitignore/)
})
