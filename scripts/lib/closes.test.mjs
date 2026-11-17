// Pruebas de closes.mjs: cierres vigentes y código posterior al cierre, sin git (todo entra por parámetro).
import test from 'node:test'
import assert from 'node:assert/strict'
import { codeAfterCloseProblems, vigentCloses } from './closes.mjs'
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

test('codeAfterCloseProblems flags code up to HEAD or up to the next ABIERTO, and ignores .coordinacion and docs', () => {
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
  const [problem] = codeAfterCloseProblems({ entries, readEvidence: () => ({ sha: 'a'.repeat(40) }), lineCommit: () => null, codePathsBetween: () => paths })
  assert.match(problem, /src\/f9\.js/)
  assert.doesNotMatch(problem, /src\/f10\.js/)
  assert.match(problem, /y 3 más/)
})

test('codeAfterCloseProblems falls back to HEAD when the next opening has no commit yet', () => {
  const entries = statusEntries([`H1 ABIERTO ${at} 1111111`, `H1 CERRADO ${at} 2222222`, `H2 ABIERTO ${at} 3333333`], AREAS)
  const seen = []
  codeAfterCloseProblems({ entries, readEvidence: () => ({ sha: 'a'.repeat(40) }), lineCommit: () => null, codePathsBetween: (a, b) => (seen.push(b), []) })
  assert.deepEqual(seen, ['HEAD'])
})
