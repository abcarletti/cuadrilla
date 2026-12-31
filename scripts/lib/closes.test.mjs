// Pruebas de closes.mjs: cierres vigentes y código posterior al cierre, sin git (todo entra por parámetro).
import test from 'node:test'
import assert from 'node:assert/strict'
import { codeAfterCloseProblems, withCoveredNotes, milestoneOrderProblems, redRunProblems, strictCloseProblems, vigentCloses } from './closes.mjs'
import { statusEntries } from './evidence.mjs'
import { unexplainedReds } from './runs.mjs'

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

// ---- strictCloseProblems ----
const T0 = '2026-11-17 10:00'
const CLOSE = '2026-11-17 10:30'
const SHA_OF = n => String(n).repeat(40).slice(0, 40)
const instantOf = '2026-11-17T10:30:00.000Z' // con offset +0000

const closeLines = [`H1 ABIERTO ${T0} 1111111`, `H1 CERRADO ${CLOSE} 2222222`]
const run = (id, over = {}) => ({ v: 1, id, at: '2026-11-17T10:10:00.000Z', kind: 'check', command: 'c', sha: SHA_OF(2), code: 'code-2', branch: 'main', dirty: false, ok: true, failures: [], unidentified: [], ...over })
const cfgAt = { baseBranch: 'main', commands: { check: 'c', e2e: null, stress: 's' }, closing: { minGreenRuns: 3, stressSuites: 1, repeatTimes: 3, maxRepeatIds: 10 } }
const v2 = (over = {}) => ({
  v: 2,
  kind: 'milestone',
  milestone: 'H1',
  sha: SHA_OF(2),
  code: 'code-2',
  branch: 'main',
  recordedAt: CLOSE,
  offset: '+0000',
  closedAt: '2026-11-17T10:30:30.000Z',
  check: { exitCode: 0, seconds: 1, runId: 'c1' },
  e2e: { pending: 'H0' },
  stress: { exitCode: 0, seconds: 1, runs: 2, runIds: ['s1', 's2'] },
  runs: { green: 3, minGreen: 3, explained: [], repeats: [] },
  ...over,
})
const goodRecords = () => [run('c1'), run('s1', { kind: 'stress', command: 's' }), run('s2', { kind: 'stress', command: 's' })]
const strict = ({ lines = closeLines, evidence = {}, records = goodRecords(), cfg = cfgAt, openEvidence, closeEvidence, commits = {}, codeOf = sha => `code-${sha[0]}`, isAncestor = () => true, commitExists = () => true, testOnlyDiffOf, repeatAt = () => ({}) } = {}) =>
  strictCloseProblems({
    testOnlyDiffOf,
    repeatAt,
    entries: statusEntries(lines, AREAS),
    readEvidence: entry => {
      if (entry.kind === 'CERRADO') return closeEvidence === undefined ? v2(evidence) : closeEvidence
      return openEvidence === undefined ? { kind: 'open', milestone: entry.label, sha: SHA_OF(1), recordedAt: entry.at, offset: '+0000' } : openEvidence
    },
    lineCommit: line => commits[line] ?? 'commit',
    configAt: () => cfg,
    config: cfgAt,
    codeOf,
    records,
    isAncestor,
    commitExists,
  })

test('strictCloseProblems accepts a close whose evidence matches the memory', () => {
  const { problems, notes } = strict()
  assert.deepEqual(problems, [])
  assert.deepEqual(notes, [])
})

test('rejects a hand-written close after the first opening', () => {
  // Evidencia v1 tras una apertura.
  const v1 = strict({ closeEvidence: { kind: 'milestone', milestone: 'H1', sha: SHA_OF(2) } })
  assert.equal(v1.problems.length, 1)
  assert.match(v1.problems[0], /sin evidencia v2/)
  // Sin ABIERTO del mismo hito antes (hay otro hito abierto, no este).
  const noOpen = strict({ lines: [`H0 ABIERTO ${T0} 0000000`, `H1 CERRADO ${CLOSE} 2222222`] })
  assert.match(noOpen.problems.join('\n'), /sin apertura/)
  // `code` que no es `codeOf(sha)`.
  assert.match(strict({ evidence: { code: 'otro' } }).problems.join('\n'), /code/)
  // Rama que no es la base.
  assert.match(strict({ evidence: { branch: 'feat/x' } }).problems.join('\n'), /main/)
  // Un runId que no está en una memoria con registros anteriores al cierre.
  const missing = strict({ evidence: { check: { exitCode: 0, seconds: 1, runId: 'nope' } } })
  assert.equal(missing.problems.length, 1)
  assert.match(missing.problems[0], /el cierre cita la ejecución nope, que no está en la memoria así/)
  // Un runId con otro tipo, en rojo o sobre otro código.
  assert.match(strict({ records: [run('c1', { kind: 'stress' }), ...goodRecords().slice(1)] }).problems.join('\n'), /c1/)
  assert.match(strict({ records: [run('c1', { ok: false, failures: ['node:x'] }), ...goodRecords().slice(1)] }).problems.join('\n'), /c1/)
  assert.match(strict({ records: [run('c1', { code: 'otro' }), ...goodRecords().slice(1)] }).problems.join('\n'), /c1/)
  // Un runId citado que solo existe después del cierre.
  assert.match(strict({ records: [run('c1', { at: '2026-11-17T10:31:00.000Z' }), ...goodRecords().slice(1)] }).problems.join('\n'), /c1/)
})

test('rejects a close whose evidence claims more than the memory before it gives', () => {
  // Verdes reales citados, pero `runs.green` y `minGreen` dicen más de lo que da la memoria anterior al cierre.
  const records = goodRecords().slice(0, 2) // un check y un stress: 2 verdes
  const claims = strict({ records, evidence: { stress: { exitCode: 0, seconds: 1, runs: 1, runIds: ['s1'] } } })
  assert.equal(claims.problems.length, 1)
  assert.match(claims.problems[0], /lo que afirma la evidencia de H1 CERRADO .* no cuadra con la memoria/)
  // `runs.green` mayor que lo que da la memoria, aunque llegue al mínimo.
  const inflated = strict({ evidence: { runs: { green: 9, minGreen: 3, explained: [], repeats: [] } } })
  assert.match(inflated.problems.join('\n'), /no cuadra con la memoria/)
  // Un rojo pendiente de repetir en esa memoria y `repeats: []`.
  const owed = strict({ records: [run('red', { at: '2026-11-17T10:05:00.000Z', code: 'code-1', sha: SHA_OF(1), ok: false, failures: ['node:t.test.mjs'] }), ...goodRecords()] })
  assert.equal(owed.problems.length, 1)
  assert.match(owed.problems[0], /no cuadra con la memoria/)
  assert.match(owed.problems[0], /node:t\.test\.mjs/)
  // Con su repetición en verde antes del cierre, cuadra.
  const repeat = run('rep', { kind: 'repeat', command: 'true t.test.mjs', target: 'node:t.test.mjs', times: 3, passes: 3 })
  const settled = strict({
    records: [run('red', { at: '2026-11-17T10:05:00.000Z', code: 'code-1', sha: SHA_OF(1), ok: false, failures: ['node:t.test.mjs'] }), ...goodRecords(), repeat],
    evidence: { runs: { green: 3, minGreen: 3, explained: [], repeats: [{ id: 'node:t.test.mjs', runId: 'rep', command: 'true t.test.mjs', times: 3, passes: 3 }] } },
  })
  assert.deepEqual(settled.problems, [])
  // Un rojo sin explicar sobre el código del cierre.
  const red = strict({ records: [...goodRecords(), run('boom', { ok: false, failures: ['node:y'] })] })
  assert.match(red.problems.join('\n'), /no cuadra con la memoria/)
  assert.match(red.problems.join('\n'), /boom/)
  // Explicado antes del cierre, vale; explicado después, no.
  const note = at => ({ v: 1, id: 'n1', at, kind: 'note', run: 'boom', reason: 'entorno' })
  const boom = run('boom', { ok: false, failures: ['node:y'] })
  assert.deepEqual(strict({ records: [...goodRecords(), boom, note('2026-11-17T10:20:00.000Z')], evidence: { runs: { green: 3, minGreen: 3, explained: [{ id: 'boom', kind: 'check', at: boom.at, reason: 'entorno' }], repeats: [] } } }).problems, [])
  assert.match(strict({ records: [...goodRecords(), boom, note('2026-11-17T10:40:00.000Z')] }).problems.join('\n'), /boom/)
})

test('the memory read by the close is cut at closedAt, not at the minute of the line', () => {
  // closedAt 10:30:30: un registro de 10:30:45, aunque sea del mismo minuto que la línea, es posterior y no cuenta.
  const after = [run('c1', { at: '2026-11-17T10:30:10.000Z' }), run('s1', { kind: 'stress', command: 's', at: '2026-11-17T10:30:20.000Z' }), run('s2', { kind: 'stress', command: 's', at: '2026-11-17T10:30:29.999Z' })]
  assert.deepEqual(strict({ records: after }), { problems: [], notes: [] })
  // Un rojo escrito después del cierre, en el mismo minuto, no es cosa del cierre: ni con explicación ni sin ella.
  const late = { ...run('late', { ok: false, failures: ['node:x.test.mjs'], code: 'code-2', at: '2026-11-17T10:30:45.000Z' }) }
  assert.deepEqual(strict({ records: [...after, late] }), { problems: [], notes: [] })
  const lateOther = run('late2', { ok: false, failures: ['node:y.test.mjs'], code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:30:45.000Z' })
  assert.deepEqual(strict({ records: [...after, lateOther] }), { problems: [], notes: [] })
  // Un registro con el mismo instante que closedAt es del propio cierre (comparten el milisegundo): cuenta como anterior.
  const same = { ...late, at: '2026-11-17T10:30:30.000Z' }
  assert.match(strict({ records: [...after, same] }).problems.join('\n'), /late/)
  // Lo anterior a closedAt sí cuenta: el mismo rojo medio segundo antes lo pone en evidencia.
  const early = { ...late, at: '2026-11-17T10:30:29.500Z' }
  assert.match(strict({ records: [...after, early] }).problems.join('\n'), /late/)
  // Con closedAt más tarde, el segundo stress sí es anterior; con closedAt más pronto, no lo es y falta.
  const spread = after.map(r => (r.id === 's2' ? { ...r, at: '2026-11-17T10:30:40.000Z' } : r))
  assert.match(strict({ records: spread }).problems.join('\n'), /s2/)
  assert.deepEqual(strict({ records: spread, evidence: { closedAt: '2026-11-17T10:30:50.000Z' } }), { problems: [], notes: [] })
  // Todo posterior a closedAt, o memoria vacía: sin registros de antes, solo una nota.
  const none = strict({ records: after.map(r => ({ ...r, at: '2026-11-17T10:30:31.000Z' })) })
  assert.deepEqual(none.problems, [])
  assert.equal(none.notes.length, 1)
  const empty = strict({ records: [] })
  assert.deepEqual(empty.problems, [])
  assert.equal(empty.notes.length, 1)
  assert.match(empty.notes[0], /memoria sin registros de antes de H1 CERRADO .*: no se comprueban sus ejecuciones/)
})

test('an invalid offset, recordedAt or closedAt is a problem, never a close without records', () => {
  const messy = [run('c1'), ...goodRecords().slice(1), run('x', { ok: false, failures: ['node:t.test.mjs'], code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z' })]
  for (const [name, over, pattern] of [
    ['offset inválido', { offset: 'zzzz' }, /hora/],
    ['recordedAt inválido', { recordedAt: 'ayer' }, /hora/],
    ['closedAt ausente', { closedAt: undefined }, /closedAt/],
    ['closedAt no es una fecha', { closedAt: 'mañana' }, /closedAt/],
    ['closedAt no es una cadena', { closedAt: 17 }, /closedAt/],
    ['closedAt posterior a la hora de la línea', { closedAt: '2026-11-17T10:31:00.000Z' }, /closedAt/],
  ]) {
    const { problems, notes } = strict({ records: messy, evidence: over })
    assert.ok(problems.length >= 1, name)
    assert.match(problems.join('\n'), pattern, name)
    assert.deepEqual(notes, [], name)
  }
  // closedAt anterior al minuto de la línea es legítimo (el minuto cambió entre la relectura y la hora de la línea).
  assert.deepEqual(strict({ evidence: { closedAt: '2026-11-17T10:29:59.900Z' }, records: [] }).problems, [])
})

test('greenRules 3: minGreenChecks without stress, raised by the first opening of the milestone', () => {
  const cfg = { ...cfgAt, closing: { ...cfgAt.closing, minGreenRuns: 30, minGreenChecks: 2 } }
  const records = [run('c1'), run('c2')]
  const evidence = { greenRules: 3, stress: { notApplicable: true }, checkRuns: ['c2'], runs: { green: 2, minGreen: 2, explained: [], repeats: [] } }
  assert.deepEqual(strict({ cfg, records, evidence }).problems, [])
  assert.match(strict({ cfg, records, evidence: { ...evidence, greenRules: 2 } }).problems.join(), /minGreenRuns/)
  const openEvidence = { kind: 'open', milestone: 'H1', sha: SHA_OF(1), recordedAt: T0, offset: '+0000', minGreen: 5 }
  assert.match(strict({ cfg, records, evidence, openEvidence }).problems.join(), /\(5: /)
})

test('checks minGreen against the config of the close\'s commit', () => {
  // La configuración del commit del cierre pide 30; la evidencia dice minGreen 3.
  const strictCfg = { ...cfgAt, closing: { ...cfgAt.closing, minGreenRuns: 30 } }
  const bad = strict({ cfg: strictCfg })
  assert.equal(bad.problems.length, 1)
  assert.match(bad.problems[0], /minGreen/)
  assert.match(bad.problems[0], /30/)
  // Con la configuración de hoy (3) vale: se usa la del commit de la línea, no la de hoy.
  const seen = []
  const { problems } = strictCloseProblems({
    entries: statusEntries(closeLines, AREAS),
    readEvidence: entry => (entry.kind === 'CERRADO' ? v2() : { kind: 'open', milestone: 'H1', sha: SHA_OF(1), recordedAt: T0, offset: '+0000' }),
    lineCommit: line => (seen.push(line), 'close-commit'),
    configAt: commit => (commit === 'close-commit' ? cfgAt : strictCfg),
    config: strictCfg,
    codeOf: sha => `code-${sha[0]}`,
    records: goodRecords(),
    isAncestor: () => true,
  })
  assert.deepEqual(problems, [])
  // Sin configuración en ese commit (o sin commit) vale la de hoy.
  const fallback = strictCloseProblems({
    entries: statusEntries(closeLines, AREAS),
    readEvidence: entry => (entry.kind === 'CERRADO' ? v2() : { kind: 'open', milestone: 'H1', sha: SHA_OF(1), recordedAt: T0, offset: '+0000' }),
    lineCommit: () => null,
    configAt: () => assert.fail('sin commit no se pide la configuración'),
    config: strictCfg,
    codeOf: sha => `code-${sha[0]}`,
    records: goodRecords(),
    isAncestor: () => true,
  })
  assert.match(fallback.problems.join('\n'), /minGreen/)
})

test('strictCloseProblems leaves alone closes before the first opening and ignores the minimum with stress pending', () => {
  // Cierre anterior a la primera apertura: no se comprueba aunque la evidencia sea v1.
  const old = strict({ lines: [`H0 CERRADO ${CLOSE} 0000000`, `H1 ABIERTO ${T0} 1111111`], closeEvidence: { kind: 'milestone' } })
  assert.deepEqual(old, { problems: [], notes: [] })
  // Stress pendiente: no se pide el mínimo ni se recalculan los verdes por encima del check.
  const pending = strict({ cfg: { ...cfgAt, commands: { check: 'c', e2e: null, stress: null } }, evidence: { stress: { pending: 'H0' }, runs: { green: 1, minGreen: 30, explained: [], repeats: [] } }, records: [run('c1')] })
  assert.deepEqual(pending.problems, [])
})

test('strictCloseProblems checks every strict close, also one that a later reopening made not vigent', () => {
  const lines = [`H1 ABIERTO ${T0} 1111111`, `H1 CERRADO ${CLOSE} 2222222`, `H1 REABIERTO 2026-11-17 11:00 3333333`, `H1 CERRADO 2026-11-17 11:30 4444444`]
  const handWritten = strict({ lines, closeEvidence: { kind: 'milestone' } })
  assert.equal(handWritten.problems.length, 2)
  assert.ok(handWritten.problems.every(p => /sin evidencia v2/.test(p)))
  // Cada cierre necesita su apertura: la del segundo es el REABIERTO.
  const withReopen = strict({ lines: [`H1 ABIERTO ${T0} 1111111`, `H1 CERRADO ${CLOSE} 2222222`, `H1 CERRADO 2026-11-17 11:30 4444444`], records: [] })
  assert.match(withReopen.problems.join('\n'), /sin apertura/)
})

test('strictCloseProblems fails closed on an evidence sha that is not valid, without asking for its code', () => {
  const { problems } = strict({ evidence: { sha: '--output=x' }, codeOf: () => assert.fail('no debe llamarse') })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /sha/)
})

test('the runs a close cites must be clean, with the configured command, and the repeats must match their record', () => {
  const cases = [
    ['check sucio', { records: [run('c1', { dirty: true }), ...goodRecords().slice(1)] }, /c1/],
    ['check con otro comando', { records: [run('c1', { command: 'otro' }), ...goodRecords().slice(1)] }, /c1/],
    ['stress sucio', { records: [goodRecords()[0], run('s1', { kind: 'stress', command: 's', dirty: true }), goodRecords()[2]] }, /s1/],
    ['stress con otro comando', { records: [goodRecords()[0], run('s1', { kind: 'stress', command: 'otro' }), goodRecords()[2]] }, /s1/],
  ]
  for (const [name, input, pattern] of cases) assert.match(strict(input).problems.join('\n'), pattern, name)
  // e2e citado: mismo criterio.
  const cfgE2E = { ...cfgAt, commands: { ...cfgAt.commands, e2e: 'e' } }
  const e2eEvidence = { e2e: { exitCode: 0, seconds: 1, runId: 'e1' }, runs: { green: 3, minGreen: 3, explained: [], repeats: [] } }
  const withE2E = records => strict({ cfg: cfgE2E, evidence: e2eEvidence, records: [...goodRecords(), ...records] })
  assert.deepEqual(withE2E([run('e1', { kind: 'e2e', command: 'e' })]).problems, [])
  assert.match(withE2E([run('e1', { kind: 'e2e', command: 'otro' })]).problems.join('\n'), /e1/)
  assert.match(withE2E([run('e1', { kind: 'e2e', command: 'e', dirty: true })]).problems.join('\n'), /e1/)
  // Repeticiones: la que se cita debe ser de esa prueba, limpia y con las mismas pasadas.
  const repeat = (over = {}) => run('rep', { kind: 'repeat', command: 'true t.test.mjs', target: 'node:t.test.mjs', times: 3, passes: 3, at: '2026-11-17T10:20:00.000Z', ...over })
  const cites = { runs: { green: 3, minGreen: 3, explained: [], repeats: [{ id: 'node:t.test.mjs', runId: 'rep', command: 'true t.test.mjs', times: 3, passes: 3 }] } }
  const withRepeat = over => strict({ evidence: cites, records: [...goodRecords(), repeat(over)] })
  assert.deepEqual(withRepeat().problems, [])
  for (const [name, over] of [['dirty', { dirty: true }], ['otro target', { target: 'node:otra.test.mjs' }], ['otras pasadas', { passes: 2 }], ['otras veces', { times: 5, passes: 5 }], ['otro comando', { command: 'false' }]]) {
    assert.match(withRepeat(over).problems.join('\n'), /rep/, name)
  }
})

test('a close with stress has to cite runs that exist, green and on its code', () => {
  const citing = (runIds, records) => strict({ records, evidence: { stress: { exitCode: 0, seconds: 0, runs: 0, runIds } } }).problems.join('\n')
  assert.equal(citing(['s1', 's2']), '')
  assert.match(citing([]), /cites no stress run/)
  assert.match(citing(['nope']), /nope/)
  for (const over of [{ ok: false }, { code: 'code-9' }]) assert.match(citing(['s9'], [...goodRecords(), run('s9', { kind: 'stress', command: 's', ...over })]), /s9/)
})

test('rules of a close: without redRules a dirty red and a seed-less settle of a seeded stress red stay green', () => {
  const dirty = run('dr', { ok: false, dirty: true, code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z', failures: ['node:b.test.mjs'] })
  const stress = run('sr', { kind: 'stress', command: 's', ok: false, code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z', failures: ['node:a.test.mjs'], seed: '42' })
  const settle = run('rp', { kind: 'repeat', target: 'node:a.test.mjs', times: 3, passes: 3, at: '2026-11-17T10:08:00.000Z' })
  const records = [dirty, stress, settle, ...goodRecords()]
  assert.deepEqual(strict({ records }).problems, [])
  assert.deepEqual(strict({ records, evidence: { redRules: 1 } }).problems, [])
  const rules2 = strict({ records, evidence: { redRules: 2 } }).problems.join('\n')
  assert.match(rules2, /dr/)
  assert.match(rules2, /sr/)
})

test('rules of a close: a js red settled by a repeat without the load stays green under redRules 2 and fails under redRules 3 with repeatLoad', () => {
  const red = run('jr', { ok: false, code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z', failures: ['js:web:a.test.ts'] })
  const settle = (over = {}) => run('rp', { kind: 'repeat', target: 'js:web:a.test.ts', times: 3, passes: 3, at: '2026-11-17T10:08:00.000Z', ...over })
  const check = (evidence, repeatRun) => strict({ records: [red, repeatRun, ...goodRecords()], evidence }).problems.join('\n')
  assert.equal(check({ redRules: 2 }, settle()), '')
  assert.match(check({ redRules: 3, repeatLoad: 'sleep 600' }, settle()), /jr/)
  assert.match(check({ redRules: 3, repeatLoad: 'sleep 600' }, settle({ load: 'sleep 600', loadEnded: true })), /jr/)
  assert.equal(check({ redRules: 3, repeatLoad: 'sleep 600' }, settle({ load: 'sleep 600' })), '')
  assert.equal(check({ redRules: 3, repeatLoad: null }, settle()), '')
})

test('a block failure whose commit no longer exists leaves a note instead of a problem', () => {
  const lines = [`H1 ABIERTO ${T0} 1111111`, `H1 CERRADO ${CLOSE} 2222222`]
  const block = run('blk', { ok: false, code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z', failures: Array.from({ length: 11 }, (_, i) => `node:f${i}.test.mjs`) })
  const records = [block, ...goodRecords()]
  // Con el commit del rojo en el repositorio y sin ser antecesor, es un problema.
  const present = strict({ lines, records, isAncestor: () => false })
  assert.match(present.problems.join('\n'), /blk/)
  // Con el commit del rojo podado, ya no se puede comprobar: una nota.
  const gone = strict({ lines, records, isAncestor: () => false, commitExists: sha => sha !== SHA_OF(1) })
  assert.deepEqual(gone.problems, [])
  assert.equal(gone.notes.length, 1)
  assert.match(gone.notes[0], /blk/)
  assert.match(gone.notes[0], /ya no existe/)
  // Lo mismo si el que falta es el commit del verde que lo saldó.
  const settling = run('green2', { at: '2026-11-17T10:15:00.000Z', code: 'code-3', sha: SHA_OF(3) })
  const goneGreen = strict({ lines, records: [block, settling, ...goodRecords()], isAncestor: () => false, commitExists: sha => sha !== SHA_OF(3) })
  assert.deepEqual(goneGreen.problems, [])
  assert.equal(goneGreen.notes.length, 1)
})

// Memoria con registros anteriores a la apertura (10:00Z) y un rojo por repetir desde ella.
const openingMemory = () => [
  run('old', { at: '2026-11-17T09:00:00.000Z', code: 'code-9' }),
  run('owed', { at: '2026-11-17T10:05:00.000Z', ok: false, code: 'code-1', sha: SHA_OF(1), failures: ['node:t.test.mjs'] }),
  ...goodRecords(),
]

test('a closedAt earlier than the opening is a problem and not a close without records', () => {
  const records = openingMemory()
  // Con el closedAt real, el cierre inventado (cita un run que no existe, rojo por repetir) da errores.
  assert.ok(strict({ records, evidence: { check: { exitCode: 0, seconds: 1, runId: 'inventado' } } }).problems.length >= 1)
  // Con closedAt en el pasado, antes de la apertura: un problema y sin nota.
  const forged = strict({ records, evidence: { closedAt: '2000-01-01T00:00:00.000Z', check: { exitCode: 0, seconds: 1, runId: 'inventado' } } })
  assert.match(forged.problems.join('\n'), /closedAt.*anterior a la apertura/)
  assert.deepEqual(forged.notes, [])
  // Una apertura sin evidencia legible no deja fijar la cota: es un problema.
  assert.match(strict({ records, openEvidence: null }).problems.join('\n'), /falta la evidencia de H1 ABIERTO/)
})

test('a closedAt equal to the opening does not see the runs the close cites', () => {
  const records = openingMemory()
  const atOpening = strict({ records, evidence: { closedAt: '2026-11-17T10:00:00.000Z' } })
  assert.match(atOpening.problems.join('\n'), /el cierre cita la ejecución c1/)
  assert.doesNotMatch(atOpening.problems.join('\n'), /anterior a la apertura/)
  // Un cierre legítimo sigue pasando: closedAt posterior a la apertura aunque la línea vaya truncada al minuto.
  assert.deepEqual(strict({ records }).problems.filter(p => /closedAt/.test(p)), [])
})

test('withCoveredNotes explains the red e2e of a covered task when the covering DONE follows it', () => {
  const entries = statusEntries(['APP TASK B9 DONE 2026-11-17 10:30 aaaaaaa covered-by APP TASK B10', 'APP TASK B10 DONE 2026-11-17 10:20 bbbbbbb'], AREAS)
  const evidences = { 'APP TASK B9': { sha: 'a'.repeat(40) }, 'APP TASK B10': { sha: 'b'.repeat(40), recordedAt: '2026-11-17 10:20', offset: '+0000' } }
  const readEvidence = entry => evidences[entry.label]
  const red = (id, over = {}) => ({ v: 1, id, at: '2026-11-17T10:10:00.000Z', kind: 'e2e', sha: 'a'.repeat(40), code: 'c', ok: false, dirty: false, failures: ['t'], ...over })
  const records = [red('r1'), red('r2', { sha: 'c'.repeat(40) }), red('r3', { kind: 'check' }), red('r4', { at: '2026-11-17T10:21:00.000Z' }), red('r5', { ok: true }), red('r6', { flaky: true })]
  const out = withCoveredNotes({ entries, readEvidence, records })
  assert.equal(out.length, records.length + 1)
  assert.deepEqual(out.slice(records.length).map(n => [n.kind, n.run]), [['note', 'r1']])
  // The helpers that decide what is unexplained then ignore it.
  assert.deepEqual(unexplainedReds(out, 'c').map(r => r.id), ['r2', 'r3', 'r4', 'r6'])
  // With the commit time of the covering DONE, a red in the same minute but after that commit is not explained.
  const sameMinute = [red('s1', { at: '2026-11-17T10:20:10.000Z' }), red('s2', { at: '2026-11-17T10:20:50.000Z' })]
  const timed = withCoveredNotes({ entries, readEvidence, records: sameMinute, commitTime: e => (e.label === 'APP TASK B10' ? Date.parse('2026-11-17T10:20:30.000Z') : null) })
  assert.deepEqual(timed.slice(sameMinute.length).map(n => n.run), ['s1'])
  // Without a covering DONE nothing is explained.
  assert.equal(withCoveredNotes({ entries: entries.slice(0, 1), readEvidence, records }).length, records.length)
})

test('a close that takes the stress of an earlier code needs it green, only tests changed and a green test-only run', () => {
  const cfg = { ...cfgAt, closing: { ...cfgAt.closing, testOnly: { paths: ['x'], times: 1, command: 'o {base} {files} {seed}' } } }
  const earlier = over => run('s0', { kind: 'stress', command: 's', code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z', ...over })
  const only = over => run('t1', { kind: 'test-only', command: `o ${SHA_OF(1)} 'x_test.go' 7`, reusedFrom: 's0', files: ['x_test.go'], deleted: [], seed: 7, ...over })
  const judge = ({ base = {}, test = {}, config = cfg, blockers = [], files = ['x_test.go'], more = [] } = {}) =>
    strict({
      cfg: config,
      records: [run('c1'), run('c2'), earlier(base), only(test), ...more],
      evidence: { stress: { exitCode: 0, seconds: 0, runs: 0, runIds: ['s0'], reusedFrom: 's0', testOnly: { runId: 't1' } } },
      testOnlyDiffOf: () => ({ files, deleted: [], affected: [], blockers }),
    }).problems.join('\n')
  // Two checks and the reused stress make the three greens.
  assert.equal(judge(), '')
  assert.match(judge({ blockers: ['x.go'] }), /not test files: x\.go/)
  assert.match(judge({ test: { ok: false } }), /test-only run t1 is not green/)
  assert.match(judge({ test: { code: 'code-1' } }), /test-only run t1 is not green/)
  assert.match(judge({ base: { ok: false } }), /is not green/)
  assert.match(judge({ base: { suspect: true } }), /is not green/)
  assert.match(judge({ base: { command: 'other' } }), /no earlier stress of this command/)
  const other = /test-only run t1 is not the repetition of this diff/
  assert.match(judge({ files: ['x_test.go', 'y_test.go'] }), other)
  assert.match(judge({ test: { reusedFrom: 's9' } }), other)
  assert.match(judge({ test: { command: 'true' } }), other)
  assert.match(judge({ test: { deleted: ['z_test.go'] } }), other)
  assert.match(judge({ test: { suspect: true } }), /test-only run t1 is not green/)
  const redAfter = run('s9', { kind: 'stress', command: 's', code: 'code-1', sha: SHA_OF(1), ok: false, failures: [], at: '2026-11-17T10:06:00.000Z' })
  assert.match(judge({ more: [redAfter] }), /the last stress \(s9\) is not green/)
  assert.match(judge({ more: [{ ...redAfter, ok: true }] }), /the stress to reuse was s9/)
  assert.match(judge({ config: cfgAt }), /no closing\.testOnly/)
})

// A close that took the stress s0 through the test-only run t1; `cfg.helpers` decides what the diff says.
const AFFECTED_CMD = `o ${SHA_OF(1)} 'x_test.go' 'y_test.go' 7`
function judgeAffected({ redRules, helpers, files = ['x_test.go'], runOver = {}, affected = ['y_test.go'], expected = ['y_test.go'] }) {
  const cfg = { ...cfgAt, closing: { ...cfgAt.closing, testOnly: { paths: ['x'], exclude: [], requires: {}, helpers, times: 1, command: 'o {base} {files} {seed}' } } }
  const only = run('t1', { kind: 'test-only', command: AFFECTED_CMD, reusedFrom: 's0', files, deleted: [], ...(affected === null ? {} : { affected }), seed: 7, ...runOver })
  return strict({
    cfg,
    records: [run('c1'), run('c2'), run('s0', { kind: 'stress', command: 's', code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z' }), only],
    evidence: { redRules, runs: { green: 3, minGreen: 3, explained: [], repeats: [], ...(redRules === 4 ? { reusedRepeats: [] } : {}) }, stress: { exitCode: 0, seconds: 0, runs: 0, runIds: ['s0'], reusedFrom: 's0', testOnly: { runId: 't1' } } },
    // As `testOnlyDiff`: y_test.go imports the changed x_test.go, and h.go is a helper only if the configuration says so.
    // As the real one: users are followed, and may block, unless `follow` is false.
    testOnlyDiffOf: (base, head, c) => ({ files, deleted: [], affected: expected, blockers: files.length === 0 && c.helpers.length === 0 ? ['h.go'] : redRules !== 4 && c.follow !== false ? ['x_test.go (index.go is an index)'] : [] }),
  }).problems.join('\n')
}

test('redRules 4: the test-only run has to bring the affected tests of the diff', () => {
  const other = /test-only run t1 is not the repetition of this diff/
  assert.equal(judgeAffected({ redRules: 4, helpers: ['h'] }), '')
  assert.equal(judgeAffected({ redRules: 4, helpers: ['h'], files: [], runOver: { command: `o ${SHA_OF(1)} 'y_test.go' 7` } }), '', 'only a helper changed')
  assert.match(judgeAffected({ redRules: 4, helpers: ['h'], affected: [] }), other)
  assert.match(judgeAffected({ redRules: 4, helpers: ['h'], affected: null }), other)
  assert.match(judgeAffected({ redRules: 4, helpers: ['h'], runOver: { command: `o ${SHA_OF(1)} 'x_test.go' 7` } }), other)
  const none = { redRules: 4, helpers: ['h'], expected: [], runOver: { command: `o ${SHA_OF(1)} 'x_test.go' 7` } }
  assert.equal(judgeAffected({ ...none, affected: [] }), '')
  assert.match(judgeAffected({ ...none, affected: null }), other, 'an absent list is not an empty one')
})

test('an earlier close is judged by its changed files alone, also when the configuration gains helpers', () => {
  const old = { affected: null, runOver: { command: `o ${SHA_OF(1)} 'x_test.go' 7` } }
  for (const redRules of [undefined, 3]) {
    for (const helpers of [[], ['h']]) assert.equal(judgeAffected({ redRules, helpers, ...old }), '', `${redRules} ${helpers}`)
    assert.match(judgeAffected({ redRules, helpers: ['h'], files: [], ...old }), /not test files: h\.go/, 'a helper blocked then, and still does')
  }
})

test('redRules 4: a red settled by a repeat of an earlier commit, recomputed with the close as the head', () => {
  const testOnly = { paths: ['x'], exclude: [], requires: {}, helpers: [], times: 1, command: 'o {base} {files}' }
  const cfg = { ...cfgAt, closing: { ...cfgAt.closing, testOnly } }
  const id = 'js:web:src/a.test.tsx'
  const red = run('jr', { ok: false, code: 'code-0', sha: SHA_OF(1), at: '2026-11-17T10:05:00.000Z', failures: [id] })
  const earlier = over => run('rp', { kind: 'repeat', target: id, times: 3, passes: 3, code: 'code-1', sha: SHA_OF(1), at: '2026-11-17T10:08:00.000Z', ...over })
  const cited = { id, runId: 'rp', sha: SHA_OF(1) }
  const judge = ({ redRules = 4, reusedRepeats = [cited], repeat = {}, files = ['src/b.test.tsx'], blockers = [], config = cfg, more = [], ...rest } = {}) =>
    strict({
      cfg: config,
      records: [red, earlier(repeat), ...more, ...goodRecords()],
      evidence: { redRules, runs: { green: 3, minGreen: 3, explained: [], repeats: [], reusedRepeats } },
      testOnlyDiffOf: (base, head) => {
        assert.deepEqual([base, head], [SHA_OF(1), SHA_OF(2)])
        return { files, deleted: [], affected: [], blockers }
      },
      ...rest,
    }).problems.join('\n')
  assert.equal(judge(), '')
  assert.match(judge({ redRules: 3 }), /pruebas sin repetir: js:web/)
  const refused = /the close reuses the repeat rp of js:web:src\/a\.test\.tsx/
  for (const [name, options] of Object.entries({
    'product code changed': { blockers: ['x.ts'] },
    'the test changed': { files: ['src/a.test.tsx'] },
    'no closing.testOnly': { config: cfgAt },
    'other templates': { repeatAt: sha => ({ js: sha }) },
    'not an ancestor': { isAncestor: () => false },
  })) {
    assert.match(judge(options), refused, name)
    assert.match(judge(options), /pruebas sin repetir: js:web/, name)
  }
  // The red is settled on the code of the close, but what the evidence cites is not true.
  const more = [run('ok', { kind: 'repeat', target: id, times: 3, passes: 3, at: '2026-11-17T10:09:00.000Z' })]
  assert.equal(judge({ more }), '')
  for (const repeat of [{ ok: false }, { dirty: true }, { times: 2 }, { sha: SHA_OF(3) }, { target: 'js:web:src/z.test.tsx' }, { kind: 'check' }]) {
    assert.match(judge({ more, repeat, testOnlyDiffOf: () => ({ files: [], deleted: [], affected: [], blockers: [] }) }), refused, JSON.stringify(repeat))
  }
  assert.match(judge({ more, reusedRepeats: [{ ...cited, runId: 'nope' }] }), /reuses the repeat nope/)
  assert.match(judge({ more, reusedRepeats: [null] }), /reuses the repeat undefined/)
  assert.match(judge({ more, reusedRepeats: null }), /runs\.reusedRepeats/)
  // And what it leaves out, unless the red is settled without it.
  assert.match(judge({ reusedRepeats: [] }), /the close does not say that it reuses the repeat rp of js:web:src\/a\.test\.tsx/)
  assert.match(judge({ reusedRepeats: [{ ...cited, id: 'js:web:src/z.test.tsx' }] }), /does not say that it reuses the repeat rp/)
  assert.equal(judge({ more, reusedRepeats: [] }), '')
})

test('redRules 4: with an evidence sha that is not valid no diff is asked for a reused repeat', () => {
  const cfg = { ...cfgAt, closing: { ...cfgAt.closing, testOnly: { helpers: [] } } }
  const id = 'js:web:src/a.test.tsx'
  const asked = []
  const { problems } = strict({
    cfg,
    records: [run('rp', { kind: 'repeat', target: id, times: 3, passes: 3, sha: SHA_OF(1) }), ...goodRecords()],
    evidence: { sha: '--output=x', redRules: 4, runs: { green: 3, minGreen: 3, explained: [], repeats: [], reusedRepeats: [{ id, runId: 'rp', sha: SHA_OF(1) }] } },
    testOnlyDiffOf: (...args) => (asked.push(args), { files: [], deleted: [], affected: [], blockers: [] }),
  })
  assert.deepEqual(asked, [])
  assert.match(problems.join('\n'), /the close reuses the repeat rp/)
})
