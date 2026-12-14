// Tests of the guard for expired pending entries (scripts/pendientes-check.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { markers } from './lib/markers.mjs'
import './lib/test-git-env.mjs'
import {
  closedRowFindings,
  nextMilestone,
  nonCanonicalEntries,
  staleEntries,
  tokenTouches,
  touchingEntries,
  triggerPhrase,
  triggerText,
} from './pendientes-check.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pendientes-check.mjs')

const closedSet = new Set(['H5', 'H6', 'H7'])
const stale = [
  '- [INFRA, H7; disparador: la primera tarea de INFRA de H7] B1 algo',
  '- [BACKEND] Disparador: como tarde el cierre de H7. Bajo algo',
  '- [FRONTEND] Bajo (algo **disparador: la primera tarea de UI de H7**) resto',
  '- [BACKEND] Bajo (B1 de la revisión de B4, disparador «B5 de H5 o una tarea fix …») resto',
  '- [INFRA, H7] B1 algo sin la palabra clave',
]
const fresh = [
  '- [FRONTEND, H8; disparador: la primera tarea de FRONTEND de H8 (aplazado de H7 por el plazo de 3 h, …)] algo',
  '- [JEFE, **disparador: el primer PR develop → main (G12)**] Cuota y plazos… (R5 de H6, …',
  '- [INFRA, **disparador: el PR develop → main y cada cierre de hito**] algo (decisión del jefe, … H6',
  '- [BACKEND] algo **Disparador:** la próxima actualización del plugin; el punto 11 ya se aplica en la reapertura de H6',
  '- [INFRA] H7, de la revisión de I3 (B5): algo **Disparador:** la próxima tarea que toque `scripts/grants.mjs`.',
  '- [FRONTEND, H8] Disparador: el cierre de H8.',
  '- [BACKEND] Disparador: la próxima tarea de H8. Origen: aplazado de H7',
  '- [FRONTEND] algo **disparador: la primera tarea de H8** y luego H7',
  '## H7 (despliegue)',
]

test('staleEntries marca cabeza de etiqueta y frase del disparador', () => {
  const found = staleEntries(stale.join('\n'), closedSet)
  assert.deepEqual(
    found.map((f) => [f.line, f.milestone]),
    [[1, 'H7'], [2, 'H7'], [3, 'H7'], [4, 'H5'], [5, 'H7']],
  )
  assert.equal(found[0].text, stale[0])
})

test('staleEntries no marca los hitos fuera de etiqueta y disparador', () => {
  assert.deepEqual(staleEntries(fresh.join('\n'), closedSet), [])
})

test('staleEntries con Map da lo mismo', () => {
  const map = new Map([['H5', 'a'], ['H6', 'b'], ['H7', 'c']])
  const text = [...stale, ...fresh].join('\n')
  assert.deepEqual(staleEntries(text, map), staleEntries(text, closedSet))
})

function run(pendientes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-'))
  fs.writeFileSync(path.join(dir, 'estado.md'), 'H7 CERRADO 2026-12-04 15:13 fddd71f\n')
  fs.writeFileSync(path.join(dir, 'pendientes.md'), pendientes)
  try {
    return spawnSync(process.execPath, [script, '--dir', dir], { encoding: 'utf8' })
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
}

test('el programa sale con 1 y la línea si hay una entrada caducada', () => {
  const r = run('# Pendientes\n\n' + stale[0] + '\n')
  assert.equal(r.status, 1)
  assert.equal(r.stderr.split('\n')[0], `pendientes.md:3: H7 closed: ${stale[0].slice(0, 100)}`)
})

test('el programa sale con 0 sin entradas caducadas', () => {
  const r = run('# Pendientes\n\n' + fresh[5] + '\n')
  assert.equal(r.status, 0)
  assert.equal(r.stdout.trim(), 'pendientes-check: ok (1 entries)')
})

const opening = '- [INFRA, H9; disparador: la apertura de H9] x'

test('staleEntries marca la apertura de un hito abierto', () => {
  const found = staleEntries(opening, new Set(), new Set(['H9']))
  assert.deepEqual(
    found.map((f) => [f.line, f.milestone, f.reason]),
    [[1, 'H9', 'open']],
  )
  assert.equal(found[0].text, opening)
})

test('staleEntries: la apertura de otro hito no cuenta', () => {
  assert.deepEqual(staleEntries(opening, new Set(), new Set(['H8'])), [])
})

test('staleEntries: «apertura de H9» fuera de la frase del disparador no cuenta', () => {
  const line = '- [INFRA] decidir en la apertura de H9; disparador: el cierre de H10'
  assert.deepEqual(staleEntries(line, new Set(), new Set(['H9'])), [])
})

test('staleEntries: un hito cerrado y abierto da una sola línea, cerrado', () => {
  const found = staleEntries(opening, new Set(['H9']), new Set(['H9']))
  assert.deepEqual(
    found.map((f) => [f.milestone, f.reason]),
    [['H9', 'closed']],
  )
})

function runWith(estado, pendientes, ...args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-'))
  fs.writeFileSync(path.join(dir, 'estado.md'), estado)
  fs.writeFileSync(path.join(dir, 'pendientes.md'), pendientes)
  try {
    return spawnSync(process.execPath, [script, '--dir', dir, ...args], { encoding: 'utf8' })
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
}

test('--opening marca sin ABIERTO en estado.md', () => {
  const r = runWith('H8 CERRADO 2026-12-04 15:13 fddd71f\n', opening + '\n', '--opening', 'H9')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^pendientes\.md:1: H9 open:/)
  assert.equal(runWith('H8 CERRADO 2026-12-04 15:13 fddd71f\n', opening + '\n').status, 0)
})

test('el hito con ABIERTO en estado.md caduca su apertura sin --opening', () => {
  const r = runWith('H9 ABIERTO 2026-12-08 19:31 0703a79\n', opening + '\n')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /pendientes\.md:1: H9 open:/)
})

test('--closing marca las del hito y las de su apertura', () => {
  const task = '- [FRONTEND, H9; disparador: B3 de H9] y'
  const r = runWith('H9 ABIERTO 2026-12-08 19:31 0703a79\n', task + '\n' + opening + '\n', '--closing', 'H9')
  assert.equal(r.status, 1)
  const lines = r.stderr.trim().split('\n')
  assert.equal(lines.length, 3)
  assert.match(lines[2], /^next: /)
  assert.match(lines[0], /^pendientes\.md:1: H9 closed:/)
  assert.match(lines[1], /^pendientes\.md:2: H9 closed:/)
})

test('hito no válido sale con 2', () => {
  for (const flag of ['--opening', '--closing']) {
    const r = runWith('', '', flag, '9')
    assert.equal(r.status, 2)
    assert.equal(r.stderr.trim(), 'pendientes-check: invalid milestone: 9\nnext: pass an id like H3 or H2C')
  }
})

test('la apertura se reconoce aunque el hito se escriba en minúscula', () => {
  const found = staleEntries('- [INFRA, H9; disparador: la apertura de h9] x', new Map(), new Set(['H9']))
  assert.equal(found.length, 1)
  assert.equal(found[0].reason, 'open')
})

test('triggerPhrase y triggerText', () => {
  assert.equal(triggerPhrase('- [INFRA] sin nada'), null)
  assert.equal(triggerPhrase('- [INFRA, H11; disparador: la apertura de H11] x'), 'la apertura de H11')
  assert.equal(triggerPhrase('- [INFRA] algo **Disparador:** la próxima tarea que toque `a/b.go`. Más'), 'la próxima tarea que toque `a/b.go`')
  assert.equal(triggerText('- [INFRA, sin hito; disparador: la próxima tarea que toque `a/b.go`] x y'), 'disparador: la próxima tarea que toque `a/b.go`')
  assert.equal(triggerText('- [INFRA] algo **Disparador:** la próxima de `a/b.go`. Más'), 'la próxima de `a/b.go`')
  assert.equal(triggerText('- [INFRA] sin nada'), null)
})

test('nonCanonicalEntries: solo los disparadores de apertura mal escritos', () => {
  const e = (t) => `- [INFRA; disparador: ${t}] x`
  const hitos = (t) => nonCanonicalEntries(e(t)).map((f) => f.milestone)
  assert.deepEqual(hitos('la apertura de H10 o de H11'), ['H11'])
  assert.deepEqual(hitos('la apertura del hito H10'), ['H10'])
  assert.deepEqual(hitos('al abrir H10'), ['H10'])
  assert.deepEqual(hitos('cuando se abra H12'), ['H12'])
  assert.deepEqual(hitos('la apertura de H10'), [])
  assert.deepEqual(hitos('antes de abrir el registro a bares reales'), [])
  assert.deepEqual(nonCanonicalEntries('- [INFRA] sin la palabra clave, al abrir H10'), [])
  const f = nonCanonicalEntries(e('al abrir H10'))
  assert.equal(f[0].line, 1)
  assert.equal(f[0].text, e('al abrir H10'))
})

test('nextMilestone', () => {
  assert.equal(nextMilestone('H9B'), 'H10')
  assert.equal(nextMilestone('H10'), 'H11')
})

const estadoH9 = 'H9 ABIERTO 2026-12-08 19:31 0703a79\nH9 CERRADO 2026-12-08 22:53 963a947\n'
const many = (n) => Array.from({ length: n }, (_, i) => `- [INFRA, H11; disparador: la apertura de H11] e${i}`).join('\n') + '\n'

test('--opening: tope de entradas para la apertura del hito siguiente', () => {
  const r = runWith(estadoH9, many(16), '--opening', 'H10')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /16 entries with the trigger "apertura de H11" \(cap 15/)
  assert.equal(runWith(estadoH9, many(15), '--opening', 'H10').status, 0)
  assert.equal(runWith(estadoH9, many(16)).status, 0)
})

test('closedRowFindings: fila de hito cerrado y «en cierre»', () => {
  const closed = 'H6 CERRADO 2026-12-04 00:55 85025e0\n'
  const kinds = (t) => closedRowFindings(closed + t).map((f) => [f.milestone, f.kind])
  assert.deepEqual(kinds('| H6 | x | En cierre. Abierto 2026-12-02 | 2026-12-04 |'), [['H6', 'row']])
  assert.deepEqual(kinds('| H6 | x | **Hecho**. Abierto 2026-12-02 | 2026-12-04 |'), [])
  assert.deepEqual(closedRowFindings('H6 ABIERTO 2026-12-02 18:46 9b4bc68\n| H6 | x | En curso | — |'), [])
  assert.deepEqual(kinds('14. **H6 en cierre** (2026-12-03)'), [['H6', 'closing']])
  assert.equal(closedRowFindings(closed + '| H6 | x | En cierre | — |')[0].line, 2)
})

test('CLI: la fila de un hito cerrado sin «**Hecho**» sale con 1', () => {
  const estado = 'H6 CERRADO 2026-12-04 00:55 85025e0\n| H6 | x | En cierre. Abierto 2026-12-02 | 2026-12-04 |\n'
  const r = runWith(estado, '# P\n')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^estado\.md:\d+: H6 has a CERRADO in force/m)
})

test('CLI: --closing exige la fila «**Hecho**» antes de que exista el CERRADO', () => {
  const abierto = 'H10 ABIERTO 2026-12-09 10:00 abcdef0\n'
  const enCurso = runWith(abierto + '| H10 | x | En curso | — |\n', '# P\n', '--closing', 'H10')
  assert.equal(enCurso.status, 1)
  assert.match(enCurso.stderr, /^estado\.md:2: H10 has a CERRADO in force and its row does not start with/m)
  const enCierre = runWith(abierto + '| H10 | x | **Hecho** | — |\n14. **H10 en cierre** (2026-12-09)\n', '# P\n', '--closing', 'H10')
  assert.equal(enCierre.status, 1)
  assert.match(enCierre.stderr, /says "\*\*H10 en cierre\*\*"/)
  assert.equal(runWith(abierto + '| H10 | x | **Hecho** | — |\n', '# P\n', '--closing', 'H10').status, 0)
  assert.equal(runWith(abierto + '| H10 | x | En curso | — |\n', '# P\n').status, 0)
})

test('CLI: una entrada con disparador de apertura no canónico sale con 1', () => {
  const r = runWith('', '- [INFRA; disparador: al abrir H10] x\n')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^pendientes\.md:1: H10 milestone outside "apertura de H#" in an opening trigger/m)
})

// A project in English (foco 5): the markers come from cuadrilla.json `language`.
const runEn = (estado, pendientes, ...args) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-en-'))
  fs.writeFileSync(path.join(dir, 'cuadrilla.json'), JSON.stringify({ language: 'en', areas: ['APP'] }))
  fs.writeFileSync(path.join(dir, 'estado.md'), estado)
  fs.writeFileSync(path.join(dir, 'pendientes.md'), pendientes)
  try {
    return spawnSync(process.execPath, [script, '--dir', dir, ...args], { encoding: 'utf8' })
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
}

test('language en: --opening finds the entries that wait for the opening of the milestone', () => {
  const entry = '- [APP, H3; trigger: the opening of H3] x\n'
  const r = runEn('H2 CERRADO 2026-12-04 15:13 fddd71f\n', entry, '--opening', 'H3')
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /^pendientes\.md:1: H3 open:/)
  assert.equal(runEn('H2 CERRADO 2026-12-04 15:13 fddd71f\n', entry).status, 0)
})

test('language en: an opening trigger without «opening of» is the B5 finding', () => {
  const r = runEn('', '- [APP; trigger: opens with H3] x\n')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^pendientes\.md:1: H3 milestone outside "opening of H#" in an opening trigger/m)
  assert.equal(runEn('', '- [APP; trigger: the opening of H3] x\n').status, 0)
})

test('language en: the closed row starts with **Done** and nothing says «**H# closing»', () => {
  const closed = 'H6 CERRADO 2026-12-04 00:55 85025e0\n'
  const row = runEn(closed + '| H6 | x | **Hecho** | 2026-12-04 |\n', '# P\n')
  assert.equal(row.status, 1)
  assert.match(row.stderr, /H6 has a CERRADO in force and its row does not start with \*\*Done\*\*/)
  assert.equal(runEn(closed + '| H6 | x | **Done** | 2026-12-04 |\n', '# P\n').status, 0)
  assert.match(runEn(closed + '| H6 | x | **Done** |\n14. **H6 closing** now\n', '# P\n').stderr, /says "\*\*H6 closing\*\*"/)
})

test('an unsupported language exits 2 with a next line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-fr-'))
  fs.writeFileSync(path.join(dir, 'cuadrilla.json'), JSON.stringify({ language: 'fr' }))
  fs.writeFileSync(path.join(dir, 'estado.md'), '')
  fs.writeFileSync(path.join(dir, 'pendientes.md'), '')
  const r = spawnSync(process.execPath, [script, '--dir', dir], { encoding: 'utf8' })
  fs.rmSync(dir, { recursive: true })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /unsupported language[\s\S]*\nnext: /)
})

test('a missing pendientes.md exits 2 with a next line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-none-'))
  const r = spawnSync(process.execPath, [script, '--dir', dir], { encoding: 'utf8' })
  fs.rmSync(dir, { recursive: true })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /\nnext: /)
})

test('the markers module is the source of the Spanish defaults', () => {
  assert.equal(staleEntries('- [INFRA, H9; disparador: la apertura de H9] x', new Set(), new Set(['H9']), markers('es')).length, 1)
})

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

test('--closing escribe las entradas al abrir y al cerrar sin cambiar la salida', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-git-'))
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-plain-'))
  try {
    const dir = path.join(repo, '.coordinacion')
    fs.mkdirSync(dir)
    git(repo, 'init', '-q')
    fs.writeFileSync(path.join(dir, 'pendientes.md'), '- a\n- b\n- c\n')
    fs.writeFileSync(path.join(dir, 'estado.md'), '')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'init')
    const sha = git(repo, 'rev-parse', '--short=7', 'HEAD')
    fs.writeFileSync(path.join(dir, 'estado.md'), `H10 ABIERTO 2026-12-09 10:00 ${sha}\n`)
    fs.writeFileSync(path.join(dir, 'pendientes.md'), '- a\n- b\n')
    const r = spawnSync(process.execPath, [script, '--dir', dir, '--closing', 'H10'], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.ok(r.stdout.includes(`pendientes-check: H10: 3 entries at opening (${sha}) and 2 at closing`), r.stdout)
    fs.writeFileSync(path.join(plain, 'estado.md'), 'H10 ABIERTO 2026-12-09 10:00 abcdef0\n')
    fs.writeFileSync(path.join(plain, 'pendientes.md'), '- a\n')
    const q = spawnSync(process.execPath, [script, '--dir', plain, '--closing', 'H10'], { encoding: 'utf8' })
    assert.equal(q.status, 0, q.stderr)
    assert.ok(q.stdout.includes('count at opening unavailable'), q.stdout)
  } finally {
    fs.rmSync(repo, { recursive: true })
    fs.rmSync(plain, { recursive: true })
  }
})

test('tokenTouches', () => {
  const m = 'apps/api/internal/modules/'
  assert.equal(tokenTouches('scheduling/copy.go', { paths: [m + 'scheduling/copy.go'], lines: [] }), true)
  assert.equal(tokenTouches('copy.go', { paths: [m + 'scheduling/copy.go'], lines: [] }), true)
  assert.equal(tokenTouches('checkPlacement', { paths: [], lines: ['func checkPlacement(ctx context.Context) {'] }), true)
  assert.equal(tokenTouches('identity', { paths: [], lines: ['x := identity.Foo()'] }), false)
  assert.equal(tokenTouches('identity', { paths: [m + 'identity/x.go'], lines: [] }), true)
  assert.equal(tokenTouches('api', { paths: ['apps/api/main.go'], lines: [] }), false)
  assert.equal(tokenTouches('make disk-check', { paths: [], lines: ['disk-check: ## Falla si…'] }), true)
  assert.equal(tokenTouches('…NeverDeadlocks', { paths: [], lines: ['func TestAnonymize_NeverDeadlocks(t *testing.T) {'] }), true)
})

test('touchingEntries: lista las entradas cuyo disparador toca el diff', () => {
  const p = '- [INFRA; disparador: toque `scripts/a.mjs`] uno\n- [INFRA; disparador: toque `b/c.go`] dos\n'
  const found = touchingEntries(p, { paths: ['scripts/a.mjs'], lines: [] })
  assert.deepEqual(found.map((f) => [f.line, f.tokens]), [[1, ['scripts/a.mjs']]])
})

test('--touching: informa de las entradas que toca el diff y excluye .coordinacion y docs', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pendientes-check-touch-'))
  try {
    const dir = path.join(repo, '.coordinacion')
    const pend = path.join(dir, 'pendientes.md')
    fs.mkdirSync(dir)
    fs.mkdirSync(path.join(repo, 'scripts'))
    git(repo, 'init', '-q', '-b', 'develop')
    fs.writeFileSync(path.join(repo, 'scripts', 'clean-check.mjs'), 'a\n')
    fs.writeFileSync(
      pend,
      '- [INFRA, sin hito; disparador: la próxima tarea que toque `scripts/clean-check.mjs`] uno\n' +
        '- [BACKEND, sin hito; disparador: la próxima tarea que toque `scheduling/copy.go`] dos\n',
    )
    fs.writeFileSync(path.join(dir, 'estado.md'), '')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'init')
    git(repo, 'checkout', '-q', '-b', 'feat/x')
    fs.writeFileSync(path.join(repo, 'scripts', 'clean-check.mjs'), 'b\n')
    git(repo, 'commit', '-q', '-am', 'x')
    git(repo, 'checkout', '-q', 'develop')
    git(repo, 'checkout', '-q', '-b', 'feat/y')
    fs.appendFileSync(pend, '- [INFRA, sin hito] nota sobre scripts/clean-check.mjs\n')
    git(repo, 'commit', '-q', '-am', 'y')
    const touch = (range) =>
      spawnSync(process.execPath, [script, '--dir', '.coordinacion', '--touching', range], { cwd: repo, encoding: 'utf8' })
    const r = touch('develop...feat/x')
    assert.equal(r.status, 0, r.stderr)
    assert.ok(r.stdout.includes('pendientes.md:1: touches scripts/clean-check.mjs'), r.stdout)
    assert.ok(r.stdout.includes('1 entries to look at'), r.stdout)
    assert.ok(!r.stdout.includes('pendientes.md:2:'), r.stdout)
    assert.equal(touch('develop..feat/x').status, 2)
    const y = touch('develop...feat/y')
    assert.equal(y.status, 0, y.stderr)
    assert.ok(y.stdout.includes('0 entries to look at'), y.stdout)
  } finally {
    fs.rmSync(repo, { recursive: true })
  }
})
