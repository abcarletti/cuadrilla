// Pruebas de closes.mjs: cierres vigentes y código posterior al cierre, sin git (todo entra por parámetro).
import test from 'node:test'
import assert from 'node:assert/strict'
import { codeAfterCloseProblems, milestoneOrderProblems, redRunProblems, vigentCloses } from './closes.mjs'
import { statusEntries } from './evidence.mjs'

const AREAS = ['APP']
const at = '2026-11-17 10:00'

test('vigentCloses drops a close reopened later and marks strict only after the first opening line', () => {
  const lines = [
    `H0 CERRADO ${at} 0000000`,
    `H1 ABIERTO ${at} 1111111`,
    `H1 CERRADO ${at} 2222222`,
    `H2 ABIERTO ${at} 3333333`,
    `H2 CERRADO ${at} 4444444`,
    `H2 REABIERTO ${at} 5555555`,
    `H3 ABIERTO ${at} 6666666`,
  ]
  const entries = statusEntries(lines, AREAS)
  const closes = vigentCloses(entries)
  assert.deepEqual(
    closes.map(c => [c.entry.label, c.strict, c.nextOpen?.label ?? null]),
    [
      ['H0', false, 'H1'],
      ['H1', true, 'H2'],
    ],
  )
  assert.equal(closes[1].nextOpen.line, lines[3])
  // Un cierre posterior a un REABIERTO también es vigente, y el último cierre sin ABIERTO después no tiene siguiente.
  const again = vigentCloses(statusEntries([...lines, `H2 CERRADO ${at} 7777777`], AREAS))
  assert.deepEqual(
    again.map(c => [c.entry.sha, c.strict, c.nextOpen?.label ?? null]),
    [
      ['0000000', false, 'H1'],
      ['2222222', true, 'H2'],
      ['7777777', true, null],
    ],
  )
  assert.deepEqual(vigentCloses(statusEntries([`H0 CERRADO ${at} 0000000`], AREAS)).map(c => c.strict), [false])
})

test('codeAfterCloseProblems flags code up to HEAD or up to the next ABIERTO', () => {
  const lines = [`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H2 ABIERTO ${at} 3333333`]
  const entries = statusEntries(lines, AREAS)
  const calls = []
  const run = (paths, ents = entries) =>
    codeAfterCloseProblems({
      entries: ents,
      readEvidence: entry => ({ sha: entry.sha.repeat(6).slice(0, 40) }),
      lineCommit: line => 'commit-of-' + line.slice(0, 2),
      codePathsBetween: (a, b) => {
        calls.push([a, b])
        return paths
      },
    })
  const problems = run(['src/a.js'])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /H1 CERRADO/)
  assert.match(problems[0], /src\/a\.js/)
  assert.match(problems[0], /node \.coordinacion\/scripts\/reopen-milestone\.mjs --milestone H1/)
  assert.deepEqual(calls[0], ['2'.repeat(40), 'commit-of-H2'])
  assert.deepEqual(run([]), [])
  // Sin ABIERTO posterior: hasta HEAD.
  calls.length = 0
  run(['src/a.js'], statusEntries(lines.slice(0, 2), AREAS))
  assert.equal(calls[0][1], 'HEAD')
  // Un cierre anterior a la primera línea ABIERTO no es estricto: no se comprueba.
  calls.length = 0
  assert.deepEqual(run(['src/a.js'], statusEntries([`H0 CERRADO ${at} 0000000`, ...lines.slice(0, 1)], AREAS)), [])
  assert.equal(calls.length, 0)
})

test('codeAfterCloseProblems lists up to 10 paths and counts the rest', () => {
  const entries = statusEntries([`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`], AREAS)
  const paths = Array.from({ length: 13 }, (_, i) => `src/f${i}.js`)
  const [problem] = codeAfterCloseProblems({ entries, readEvidence: () => ({ sha: '2'.repeat(40) }), lineCommit: () => null, codePathsBetween: () => paths })
  assert.match(problem, /src\/f9\.js/)
  assert.doesNotMatch(problem, /src\/f10\.js/)
  assert.match(problem, /y 3 más/)
})

test('codeAfterCloseProblems falls back to HEAD when the next opening has no commit yet', () => {
  const entries = statusEntries([`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H2 ABIERTO ${at} 3333333`], AREAS)
  const seen = []
  codeAfterCloseProblems({ entries, readEvidence: () => ({ sha: '2'.repeat(40) }), lineCommit: () => null, codePathsBetween: (a, b) => (seen.push(b), []) })
  assert.deepEqual(seen, ['HEAD'])
})

test('codeAfterCloseProblems fails closed on missing evidence or a sha that is not valid, without calling git', () => {
  const entries = statusEntries([`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`], AREAS)
  for (const evidence of [null, {}, { sha: 42 }, { sha: '--output=x' }, { sha: 'zzz' }, { sha: '2222222' }, { sha: 'a'.repeat(40) }, { sha: '2'.repeat(39) + 'G' }]) {
    const calls = []
    const problems = codeAfterCloseProblems({ entries, readEvidence: () => evidence, lineCommit: () => null, codePathsBetween: (a, b) => (calls.push([a, b]), []) })
    assert.equal(problems.length, 1, JSON.stringify(evidence))
    assert.match(problems[0], /H1 CERRADO/)
    assert.match(problems[0], /no se puede comprobar el código posterior al cierre: falta su evidencia o su sha no es válido/)
    assert.deepEqual(calls, [], JSON.stringify(evidence))
  }
  // Un cierre que no es estricto no necesita evidencia: no se vigila.
  const old = statusEntries([`H0 CERRADO ${at} 0000000`, `H1 ABIERTO ${at} 1111111`], AREAS)
  assert.deepEqual(codeAfterCloseProblems({ entries: old, readEvidence: () => null, lineCommit: () => null, codePathsBetween: () => ['x'] }), [])
})

test('vigentCloses ends the span at the next opening of ANOTHER milestone, REABIERTO included', () => {
  const lines = [`H0 CERRADO ${at} 0000000`, `H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H0 REABIERTO ${at} 3333333`, `H2 ABIERTO ${at} 4444444`]
  const [h1] = vigentCloses(statusEntries(lines, AREAS))
  assert.equal(h1.entry.label, 'H1')
  assert.equal(h1.nextOpen.line, lines[3])
  assert.equal(h1.overlapped, false)
  // Una línea ABIERTO del propio hito (evidence-check la rechaza) no es la apertura de otro hito.
  assert.equal(vigentCloses(statusEntries([`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H1 ABIERTO ${at} 3333333`], AREAS))[0].nextOpen, null)
  const calls = []
  const problems = codeAfterCloseProblems({
    entries: statusEntries(lines, AREAS),
    readEvidence: entry => ({ sha: entry.sha.repeat(6).slice(0, 40) }),
    lineCommit: line => 'commit-of-' + line.slice(0, 2),
    codePathsBetween: (a, b) => (calls.push(b), b === 'commit-of-H0' ? ['src/a.js'] : []),
  })
  assert.deepEqual(calls, ['commit-of-H0'])
  assert.match(problems[0], /H1 CERRADO/)
})

test('a close written while another milestone is open watches only up to its own commit', () => {
  const entriesOf = lines => statusEntries(lines, AREAS)
  const overlapped = lines => vigentCloses(entriesOf(lines)).map(c => c.overlapped)
  // H2 sigue abierto al cerrar H1 (ABIERTO o REABIERTO).
  assert.deepEqual(overlapped([`H1 ABIERTO ${at} 1111111`, `H2 ABIERTO ${at} 2222222`, `H1 CERRADO ${at} 3333333`]), [true])
  assert.deepEqual(overlapped([`H1 ABIERTO ${at} 1111111`, `H2 ABIERTO ${at} 2222222`, `H2 CERRADO ${at} 3333333`, `H2 REABIERTO ${at} 4444444`, `H1 CERRADO ${at} 5555555`]), [true])
  // Reabrir un hito viejo con otro abierto y volver a cerrarlo.
  assert.deepEqual(overlapped([`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H2 ABIERTO ${at} 3333333`, `H1 REABIERTO ${at} 4444444`, `H1 CERRADO ${at} 5555555`]), [true])
  // Con el otro hito ya cerrado, o sin otro hito, no hay solape.
  assert.deepEqual(overlapped([`H1 ABIERTO ${at} 1111111`, `H2 ABIERTO ${at} 2222222`, `H2 CERRADO ${at} 3333333`, `H1 CERRADO ${at} 4444444`]).slice(1), [false])
  assert.deepEqual(overlapped([`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`]), [false])

  const lines = [`H1 ABIERTO ${at} 1111111`, `H2 ABIERTO ${at} 2222222`, `H1 CERRADO ${at} 3333333`]
  const seen = []
  const run = lineCommit =>
    codeAfterCloseProblems({
      entries: entriesOf(lines),
      readEvidence: entry => ({ sha: entry.sha.repeat(6).slice(0, 40) }),
      lineCommit,
      codePathsBetween: (a, b) => (seen.push([a, b]), []),
    })
  run(line => (line.startsWith('H1 CERRADO') ? 'close-commit' : 'other'))
  assert.deepEqual(seen, [['3'.repeat(40), 'close-commit']])
  seen.length = 0
  run(() => null)
  assert.deepEqual(seen, [['3'.repeat(40), 'HEAD']])
})

// Commits falsos: `c1`, `c2`… en el orden en que se escribieron; c(a) es ancestro de c(b) si a <= b.
const num = commit => Number(commit.slice(1))
const orderOf = commits => ({ lineCommit: line => commits[line] ?? null, isAncestor: (a, b) => num(a) <= num(b) })

test('milestoneOrderProblems requires each milestone line to come after the previous one in the history', () => {
  const lines = [`H1 ABIERTO ${at} 1111111`, `APP TASK B1 DONE ${at} 9999999`, `H1 CERRADO ${at} 2222222`, `H2 ABIERTO ${at} 3333333`]
  const entries = statusEntries(lines, AREAS)
  assert.deepEqual(milestoneOrderProblems({ entries, ...orderOf({ [lines[0]]: 'c1', [lines[1]]: 'c9', [lines[2]]: 'c2', [lines[3]]: 'c3' }) }), [])
  // Las líneas de tarea no cuentan: aunque su commit sea posterior, no se compara.
  const swapped = milestoneOrderProblems({ entries, ...orderOf({ [lines[0]]: 'c1', [lines[2]]: 'c3', [lines[3]]: 'c2' }) })
  assert.equal(swapped.length, 1)
  assert.match(swapped[0], /H2 ABIERTO/)
  assert.match(swapped[0], /línea de hito fuera de orden: su commit no es posterior al de «H1 CERRADO /)
})

test('milestoneOrderProblems skips lines without a commit and compares with the last line that has one', () => {
  const lines = [`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H2 ABIERTO ${at} 3333333`]
  const entries = statusEntries(lines, AREAS)
  // La del medio aún no tiene commit: se salta, y la tercera se compara con la primera.
  assert.deepEqual(milestoneOrderProblems({ entries, ...orderOf({ [lines[0]]: 'c1', [lines[2]]: 'c3' }) }), [])
  const bad = milestoneOrderProblems({ entries, ...orderOf({ [lines[0]]: 'c3', [lines[2]]: 'c1' }) })
  assert.equal(bad.length, 1)
  assert.match(bad[0], /H2 ABIERTO/)
  assert.match(bad[0], /«H1 ABIERTO /)
  assert.deepEqual(milestoneOrderProblems({ entries: [], ...orderOf({}) }), [])
})

test('redRunProblems lists the red runs of each strict vigent close only', () => {
  const lines = [`H0 CERRADO ${at} 0000000`, `H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H2 ABIERTO ${at} 3333333`, `H2 CERRADO ${at} 4444444`, `H2 REABIERTO ${at} 5555555`]
  const entries = statusEntries(lines, AREAS)
  const red = (id, code, over = {}) => ({ v: 1, id, at: '2026-11-17T11:00:00.000Z', kind: 'check', sha: 's', code, ok: false, dirty: false, failures: ['go:a:T'], unidentified: [], ...over })
  const records = [
    red('r0', 'code-0'), // cierre anterior a la primera apertura: no es estricto
    red('r1', 'code-2'),
    red('r1b', 'code-2', { failures: [] }), // sin pruebas identificadas: no cuenta
    red('r1c', 'code-2', { dirty: true }), // árbol sucio: no cuenta
    red('r2', 'code-4'), // cierre reabierto después: no es vigente
    { v: 1, id: 'n1', at: '2026-11-17T11:05:00.000Z', kind: 'note', run: 'r1c', reason: 'x' },
    red('r3', 'code-2'),
    { v: 1, id: 'n2', at: '2026-11-17T11:06:00.000Z', kind: 'note', run: 'r3', reason: 'entorno' }, // explicado
  ]
  const asked = []
  const problems = redRunProblems({
    entries,
    readEvidence: entry => ({ sha: entry.sha.repeat(6).slice(0, 40) }),
    codeOf: sha => (asked.push(sha), `code-${sha[0]}`),
    records,
  })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /H1 CERRADO/)
  assert.match(problems[0], /r1\b/)
  assert.doesNotMatch(problems[0], /r1b|r1c|r3|r0|r2/)
  assert.match(problems[0], /reopen-milestone\.mjs --milestone H1/)
  assert.match(problems[0], /runs\.mjs explain/)
  assert.deepEqual(asked, ['2'.repeat(40)])
  // Sin evidencia válida del cierre no se pregunta por su código (ya lo dice codeAfterCloseProblems).
  assert.deepEqual(redRunProblems({ entries, readEvidence: () => null, codeOf: () => assert.fail('no debe llamarse'), records }), [])
})
