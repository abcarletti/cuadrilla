// Pruebas de evidence.mjs: análisis de la salida de e2e y stress, inserción de líneas en estado.md e instantes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { COMMIT_SUBJECT, ESTADO, MARKER, checkEvidence, citedCheck, commitSubject, coveringEntry, evidencePath, insertStatusLine, instant, isCodePath, isStatusCandidate, milestoneState, openMilestones, openingEntry, mergeNamesTask, parseE2E, parsePorcelain, pendingKeys, porcelainPaths, statusEntries, statusLineRegex, stamp, tasksWithoutDone } from './evidence.mjs'

const config = { areas: ['APP', 'MOBILE'], commands: { check: 'c', e2e: null, stress: null } }
const configured = { areas: ['APP'], commands: { check: 'c', e2e: 'e', stress: 's' } }
const STATUS_LINE = statusLineRegex(config.areas)

test('parseE2E reads passed and skipped and defaults the rest to 0', () => {
  assert.deepEqual(parseE2E('  36 passed (1.9m)\n  4 skipped'), { passed: 36, skipped: 4, failed: 0, flaky: 0 })
})

test('parseE2E reads failed and flaky', () => {
  assert.deepEqual(parseE2E('  1 failed\n  2 flaky\n  10 passed (1m)'), { passed: 10, skipped: 0, failed: 1, flaky: 2 })
})

test('parseE2E reads the summary behind the turbo prefix that make e2e prints', () => {
  const out = '@x/web:e2e: \n@x/web:e2e:   4 skipped\n@x/web:e2e:   36 passed (2.0m)\n'
  assert.deepEqual(parseE2E(out), { passed: 36, skipped: 4, failed: 0, flaky: 0 })
})

test('parseE2E ignores ANSI colours', () => {
  assert.deepEqual(parseE2E('@x/web:e2e:   \u001b[32m12 passed\u001b[39m (1m)\n  \u001b[31m1 failed\u001b[39m'), { passed: 12, skipped: 0, failed: 1, flaky: 0 })
})

test('parseE2E of unrelated output is all zeros', () => {
  assert.deepEqual(parseE2E('nothing here'), { passed: 0, skipped: 0, failed: 0, flaky: 0 })
})

test('instant applies the offset', () => {
  assert.equal(instant('2026-11-11 12:00', '+0100').toISOString(), '2026-11-11T11:00:00.000Z')
  assert.equal(instant('2026-11-11 12:00', '-0530').toISOString(), '2026-11-11T17:30:00.000Z')
})

test('stamp gives a local time and an offset', () => {
  const s = stamp()
  assert.match(s.recordedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.match(s.offset, /^[+-]\d{4}$/)
})

test('insertStatusLine goes after the last non-empty line before the continue heading', () => {
  const md = ['## H2C', 'a', 'b', '', '## Por dónde continuar', '1. x'].join('\n')
  assert.equal(insertStatusLine(md, 'c'), ['## H2C', 'a', 'b', 'c', '', '## Por dónde continuar', '1. x'].join('\n'))
})

test('insertStatusLine throws without the heading', () => {
  assert.throws(() => insertStatusLine('## H2C\na\n', 'c'), /Por dónde continuar/)
})

test('STATUS_LINE parses tasks and milestones and ignores prose', () => {
  const task = STATUS_LINE.exec('APP TASK B9 DONE 2026-11-11 12:00 abcdef1')
  assert.equal(task.groups.label, 'APP TASK B9')
  assert.equal(task.groups.kind, 'DONE')
  assert.equal(task.groups.sha, 'abcdef1')
  assert.ok(STATUS_LINE.test('H2C CERRADO 2026-11-11 12:00 abcdef1'))
  assert.ok(!STATUS_LINE.test('H2C CERRADO 2026-11-11 12:00 abcdef1: texto'))
  assert.ok(!STATUS_LINE.test('Cuando una tarea llega a DONE se escribe aquí'))
})

test('constants', () => {
  assert.equal(MARKER, '<!-- evidencia obligatoria desde aquí -->')
  assert.equal(COMMIT_SUBJECT.task('APP TASK B9'), 'docs: record app task b9 done')
  assert.equal(COMMIT_SUBJECT.milestone('H2C'), 'docs: record h2c close evidence')
})

test('checkEvidence is the single set of rules for a line and its evidence', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const ok = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: false, e2e: null }
  assert.deepEqual(checkEvidence(line, ok, config), [])
  assert.equal(checkEvidence(line, { ...ok, recordedAt: '2026-11-11 12:01' }, config).length, 1)
  assert.equal(checkEvidence(line, { ...ok, screens: true }, config).length, 1)
  const green = { exitCode: 0, seconds: 1, passed: 4, skipped: 0, failed: 0, flaky: 0 }
  assert.deepEqual(checkEvidence(line, { ...ok, screens: true, e2e: green }, config), [])
  assert.equal(checkEvidence(line, { ...ok, screens: true, e2e: { ...green, passed: 0 } }, config).length, 1)
  assert.match(checkEvidence('basura', ok, config)[0], /mal formada/)
})

test('STATUS_LINE accepts any area, not only the Tavertti ones', () => {
  assert.ok(STATUS_LINE.test('MOBILE HOTFIX F2 DONE 2026-11-11 12:00 abcdef1'))
  assert.ok(isStatusCandidate('- MOBILE TASK M1 DONE y algo más', config.areas))
  assert.ok(!isStatusCandidate('Cuando una tarea llega a DONE se escribe aquí', config.areas))
})

test('evidencePath separates tasks from milestones', () => {
  assert.equal(evidencePath('APP TASK B9', 'DONE', 'abcdef1'), '.coordinacion/evidencias/tareas/abcdef1.json')
  assert.equal(evidencePath('H2C', 'CERRADO', 'abcdef1'), '.coordinacion/evidencias/H2C-abcdef1.json')
})

test('checkEvidence accepts a pending e2e (H0) and non-Playwright results without counts', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const ok = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: true }
  assert.deepEqual(checkEvidence(line, { ...ok, e2e: { pending: 'H0' } }, config), [])
  assert.deepEqual(checkEvidence(line, { ...ok, e2e: { exitCode: 0, seconds: 3 } }, config), [])
  assert.equal(checkEvidence(line, { ...ok, e2e: { exitCode: 1, seconds: 3 } }, config).length, 1)
})

test('checkEvidence for a milestone needs check, e2e and stress in green or pending', () => {
  const line = 'H2C CERRADO (pendiente de H0: e2e, stress) 2026-11-11 12:00 aaaaaaa'
  const plain = 'H2C CERRADO 2026-11-11 12:00 aaaaaaa'
  const ok = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0, seconds: 1 }, e2e: { pending: 'H0' }, stress: { pending: 'H0' } }
  assert.deepEqual(checkEvidence(line, ok, config), [])
  assert.deepEqual(checkEvidence(plain, { ...ok, e2e: { exitCode: 0, seconds: 1 }, stress: { exitCode: 0, seconds: 1 } }, config), [])
  assert.equal(checkEvidence(line, { ...ok, check: { exitCode: 1 } }, config).length, 1)
  assert.equal(checkEvidence(plain, { ...ok, e2e: { exitCode: 0 }, stress: { exitCode: 2, seconds: 1 } }, config).length, 1)
  assert.equal(checkEvidence('H2C CERRADO (pendiente de H0: stress) 2026-11-11 12:00 aaaaaaa', { ...ok, e2e: undefined }, config).length, 1)
})

test('a malformed line is a candidate and fails the strict match', () => {
  assert.ok(isStatusCandidate('APP B9 DONE 2026-11-11 12:00 abcdef1', config.areas))
  assert.ok(isStatusCandidate('* H2C DONE mal', config.areas))
  assert.ok(!STATUS_LINE.test('APP B9 DONE 2026-11-11 12:00 abcdef1'))
  assert.match(checkEvidence('APP B9 DONE 2026-11-11 12:00 abcdef1', {}, config)[0], /mal formada/)
})

test('an area outside the config is neither a candidate nor a valid DONE line', () => {
  assert.ok(!isStatusCandidate('BACKEND TASK B9 DONE 2026-11-11 12:00 abcdef1', config.areas))
  assert.ok(!statusLineRegex(config.areas).test('BACKEND TASK B9 DONE 2026-11-11 12:00 abcdef1'))
  assert.match(checkEvidence('BACKEND TASK B9 DONE 2026-11-11 12:00 aaaaaaa', {}, config)[0], /mal formada/)
})

test('pending is accepted only when the command is null in the config', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const ok = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: true, e2e: { pending: 'H0' } }
  assert.deepEqual(checkEvidence(line, ok, config), [])
  assert.equal(checkEvidence(line, ok, configured).length, 1)
  const close = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0 }, e2e: { exitCode: 0 }, stress: { pending: 'H0' } }
  assert.equal(checkEvidence('H2C CERRADO (pendiente de H0: stress) 2026-11-11 12:00 aaaaaaa', close, configured).length, 1)
  assert.deepEqual(checkEvidence('H2C CERRADO (pendiente de H0: stress) 2026-11-11 12:00 aaaaaaa', close, { ...configured, commands: { ...configured.commands, stress: null } }), [])
})

test('pendingConfig decides the pending rule alone, and null accepts any pending result', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const ok = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: true, e2e: { pending: 'H0' } }
  // Escrita cuando el e2e estaba a null: hoy está configurado, pero manda la configuración de entonces.
  assert.deepEqual(checkEvidence(line, ok, configured, { pendingConfig: { ...configured, commands: { ...configured.commands, e2e: null } } }), [])
  assert.equal(checkEvidence(line, ok, config, { pendingConfig: configured }).length, 1)
  // Sin configuración de entonces (commit sin cuadrilla.json o con uno no válido) el pendiente vale.
  assert.deepEqual(checkEvidence(line, ok, configured, { pendingConfig: null }), [])
  // Sin el parámetro, la configuración de hoy.
  assert.equal(checkEvidence(line, ok, configured).length, 1)
  assert.equal(checkEvidence(line, ok, configured, {}).length, 1)
  // El resto de reglas sigue con la configuración de hoy: el área de la línea debe estar en la de hoy.
  assert.match(checkEvidence(line, ok, { ...configured, areas: ['WEB'] }, { pendingConfig: null })[0], /mal formada/)
  // También en un CERRADO, para e2e y stress.
  const close = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0 }, e2e: { pending: 'H0' }, stress: { pending: 'H0' } }
  const closeLine = 'H2C CERRADO (pendiente de H0: e2e, stress) 2026-11-11 12:00 aaaaaaa'
  assert.equal(checkEvidence(closeLine, close, configured).length, 2)
  assert.deepEqual(checkEvidence(closeLine, close, configured, { pendingConfig: config }), [])
  assert.deepEqual(checkEvidence(closeLine, close, configured, { pendingConfig: null }), [])
  assert.equal(checkEvidence(closeLine, close, config, { pendingConfig: { ...config, commands: { ...config.commands, stress: 's' } } }).length, 1)
})

test('a not applicable e2e or stress is valid only when the config of its commit declares it so, and has no note', () => {
  const na = { ...config, commands: { ...config.commands, notApplicable: ['e2e', 'stress'] } }
  const close = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0 }, e2e: { notApplicable: true }, stress: { notApplicable: true } }
  const plain = 'H2C CERRADO 2026-11-11 12:00 aaaaaaa'
  assert.deepEqual(checkEvidence(plain, close, na), [])
  assert.deepEqual(checkEvidence(plain, close, configured, { pendingConfig: na }), [])
  assert.deepEqual(checkEvidence(plain, close, configured, { pendingConfig: null }), [])
  // Null in the config means pending of H0, not «does not apply»; a configured command had to run.
  assert.equal(checkEvidence(plain, close, config).length, 2)
  assert.equal(checkEvidence(plain, close, configured).length, 2)
  // A not applicable result is not pending: the line carries no note for it.
  assert.equal(checkEvidence('H2C CERRADO (pendiente de H0: e2e, stress) 2026-11-11 12:00 aaaaaaa', close, na).length, 1)
  const task = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: true, e2e: { notApplicable: true } }
  assert.deepEqual(checkEvidence('APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa', task, na), [])
  assert.equal(checkEvidence('APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa', task, config).length, 1)
})

test('greenRules 2 asks for the minimum of greens even when stress is pending or does not apply', () => {
  const line = 'H2C CERRADO (pendiente de H0: stress) 2026-11-11 12:00 aaaaaaa'
  const v2 = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', v: 2, code: 'c', branch: 'main', check: { exitCode: 0 }, e2e: { exitCode: 0 }, stress: { pending: 'H0' }, runs: { green: 2, minGreen: 5, explained: [], repeats: [] } }
  const cfg = { ...configured, commands: { ...configured.commands, stress: null }, baseBranch: 'main' }
  // Before greenRules 2, a pending stress waived the minimum: old closes stay valid.
  assert.deepEqual(checkEvidence(line, v2, cfg), [])
  assert.match(checkEvidence(line, { ...v2, greenRules: 2 }, cfg)[0], /runs\.green \(2\).*runs\.minGreen \(5\)/)
  assert.deepEqual(checkEvidence(line, { ...v2, greenRules: 2, runs: { ...v2.runs, green: 5 } }, cfg), [])
})

test('pendingKeys lists the pending results of an evidence in the order e2e, stress', () => {
  assert.deepEqual(pendingKeys({ e2e: { pending: 'H0' }, stress: { pending: 'H0' } }), ['e2e', 'stress'])
  assert.deepEqual(pendingKeys({ stress: { pending: 'H0' }, e2e: { exitCode: 0 } }), ['stress'])
  // Solo cuenta un `pending` de texto, y solo en e2e y stress.
  assert.deepEqual(pendingKeys({ e2e: { pending: true }, stress: null, check: { pending: 'H0' } }), [])
  assert.deepEqual(pendingKeys({ screens: false, e2e: null }), [])
})

test('a CERRADO line may carry the pending-H0 annotation, and only a CERRADO line', () => {
  const re = statusLineRegex(config.areas)
  for (const what of ['e2e', 'stress', 'e2e, stress']) {
    const m = re.exec(`H2C CERRADO (pendiente de H0: ${what}) 2026-11-11 12:00 abcdef1`)
    assert.ok(m, what)
    assert.equal(m.groups.kind, 'CERRADO')
    assert.equal(m.groups.at, '2026-11-11 12:00')
    assert.equal(m.groups.sha, 'abcdef1')
  }
  for (const bad of [
    'H2C CERRADO (pendiente de H0: stress, e2e) 2026-11-11 12:00 abcdef1',
    'H2C CERRADO (pendiente de H0: check) 2026-11-11 12:00 abcdef1',
    'H2C CERRADO (pendiente de H0: ) 2026-11-11 12:00 abcdef1',
    'H2C CERRADO (pendiente de H0: e2e)  2026-11-11 12:00 abcdef1',
    'APP TASK B9 DONE (pendiente de H0: e2e) 2026-11-11 12:00 abcdef1',
  ]) {
    assert.ok(!re.test(bad), bad)
  }
})

test('the pending annotation must match the pending runs of the evidence', () => {
  const ok = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0 }, e2e: { pending: 'H0' }, stress: { pending: 'H0' } }
  const at = 'H2C CERRADO (pendiente de H0: %s) 2026-11-11 12:00 aaaaaaa'
  assert.deepEqual(checkEvidence(at.replace('%s', 'e2e, stress'), ok, config), [])
  assert.match(checkEvidence(at.replace('%s', 'e2e'), ok, config)[0], /pendiente/)
  assert.match(checkEvidence(at.replace('%s', 'e2e, stress'), { ...ok, stress: { exitCode: 0, seconds: 1 } }, config)[0], /pendiente/)
})

test('a CERRADO with pending runs needs the annotation, and without pending runs it must not carry one', () => {
  const ok = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0 }, e2e: { pending: 'H0' }, stress: { pending: 'H0' } }
  assert.match(checkEvidence('H2C CERRADO 2026-11-11 12:00 aaaaaaa', ok, config)[0], /anotación/)
  const green = { ...ok, e2e: { exitCode: 0 }, stress: { exitCode: 0 } }
  assert.match(checkEvidence('H2C CERRADO (pendiente de H0: e2e) 2026-11-11 12:00 aaaaaaa', green, config)[0], /anotación/)
})

test('isCodePath treats .coordinacion and docs as non-code', () => {
  assert.equal(isCodePath('docs/a.md'), false)
  assert.equal(isCodePath('.coordinacion/estado.md'), false)
  for (const p of ['README.md', 'src/a.js', 'docsx/a.md']) assert.equal(isCodePath(p), true, p)
})

test('parsePorcelain skips the old path of renames and copies', () => {
  const out = ' M a.txt\0R  new.txt\0old.txt\0?? b.txt\0C  copy.txt\0src.txt\0'
  assert.deepEqual(parsePorcelain(out), ['a.txt', 'new.txt', 'b.txt', 'copy.txt'])
  assert.deepEqual(parsePorcelain(''), [])
})

test('porcelainPaths keeps both paths of a rename', () => {
  assert.deepEqual(porcelainPaths('R  new.txt\0old.txt\0'), ['new.txt', 'old.txt'])
  assert.deepEqual(porcelainPaths(' M a.txt\0'), ['a.txt'])
})

test('statusLineRegex accepts ABIERTO and REABIERTO for milestones only with CERRADO annotations', () => {
  const re = statusLineRegex(config.areas)
  for (const kind of ['ABIERTO', 'REABIERTO']) {
    const m = re.exec(`H2 ${kind} 2026-11-17 10:00 abcdef1`)
    assert.ok(m, kind)
    assert.equal(m.groups.kind, kind)
    assert.equal(m.groups.label, 'H2')
    assert.ok(!re.test(`H2 ${kind} (pendiente de H0: e2e) 2026-11-17 10:00 abcdef1`), kind)
  }
  assert.ok(isStatusCandidate('H2 ABIERTO 2026-11-17 10:00 abcdef1', config.areas))
  assert.ok(isStatusCandidate('H2 REABIERTO mal', config.areas))
})

test('checkEvidence rejects a DONE with a milestone label and an ABIERTO with a task label', () => {
  const at = '2026-11-17 10:00'
  const sha = 'a'.repeat(40)
  const task = { kind: 'task', task: 'H2', sha, recordedAt: at, offset: '+0100', screens: false, e2e: null }
  assert.match(checkEvidence(`H2 DONE ${at} aaaaaaa`, task, config)[0], /tipo de línea incompatible con la etiqueta/)
  const open = { kind: 'open', milestone: 'APP TASK B9', sha, recordedAt: at, offset: '+0100' }
  assert.match(checkEvidence(`APP TASK B9 ABIERTO ${at} aaaaaaa`, open, config)[0], /tipo de línea incompatible con la etiqueta/)
  assert.match(checkEvidence(`APP TASK B9 REABIERTO ${at} aaaaaaa`, open, config)[0], /tipo de línea incompatible con la etiqueta/)
  assert.match(checkEvidence(`APP TASK B9 CERRADO ${at} aaaaaaa`, open, config)[0], /tipo de línea incompatible con la etiqueta/)
})

test('checkEvidence checks open and reopen evidence', () => {
  const at = '2026-11-17 10:00'
  const sha = 'a'.repeat(40)
  const open = { kind: 'open', milestone: 'H2', sha, recordedAt: at, offset: '+0100' }
  assert.deepEqual(checkEvidence(`H2 ABIERTO ${at} aaaaaaa`, open, config), [])
  assert.equal(checkEvidence(`H2 ABIERTO ${at} aaaaaaa`, { ...open, milestone: 'H3' }, config).length, 1)
  assert.equal(checkEvidence(`H2 ABIERTO ${at} aaaaaaa`, { ...open, kind: 'milestone' }, config).length, 1)
  assert.equal(checkEvidence(`H2 ABIERTO ${at} aaaaaaa`, { ...open, sha: 'b'.repeat(40) }, config).length, 1)
  const reopen = { kind: 'reopen', milestone: 'H2', sha, closedSha: 'c'.repeat(40), recordedAt: at, offset: '+0100', codePaths: ['src/a.js'], redRuns: [] }
  const line = `H2 REABIERTO ${at} aaaaaaa`
  assert.deepEqual(checkEvidence(line, reopen, config), [])
  assert.deepEqual(checkEvidence(line, { ...reopen, codePaths: [], redRuns: [{ id: 'x' }] }, config), [])
  assert.equal(checkEvidence(line, { ...reopen, milestone: 'H3' }, config).length, 1)
  assert.match(checkEvidence(line, { ...reopen, codePaths: [], redRuns: [] }, config)[0], /sin motivo/)
  assert.equal(checkEvidence(line, { ...reopen, closedSha: 'abc' }, config).length, 1)
  assert.equal(checkEvidence(line, { ...reopen, closedSha: undefined }, config).length, 1)
  assert.equal(checkEvidence(line, { ...reopen, codePaths: undefined }, config).length, 1)
  assert.equal(checkEvidence(line, { ...reopen, redRuns: 'no' }, config).length, 1)
})

test('evidencePath names the new kinds', () => {
  assert.equal(evidencePath('H2', 'ABIERTO', 'abcdef1'), '.coordinacion/evidencias/H2-ABIERTO-abcdef1.json')
  assert.equal(evidencePath('H2', 'REABIERTO', 'abcdef1'), '.coordinacion/evidencias/H2-REABIERTO-abcdef1.json')
})

test('commitSubject covers the four kinds', () => {
  assert.equal(commitSubject('APP TASK B9', 'DONE'), 'docs: record app task b9 done')
  assert.equal(commitSubject('H2C', 'CERRADO'), 'docs: record h2c close evidence')
  assert.equal(commitSubject('H2C', 'ABIERTO'), 'docs: record h2c open')
  assert.equal(commitSubject('H2C', 'REABIERTO'), 'docs: record h2c reopen')
  assert.equal(COMMIT_SUBJECT.open('H2C'), 'docs: record h2c open')
  assert.equal(COMMIT_SUBJECT.reopen('H2C'), 'docs: record h2c reopen')
})

test('statusEntries keeps only well-formed lines, in order', () => {
  const lines = ['prosa', 'H1 ABIERTO 2026-11-17 10:00 aaaaaaa', 'H1 CERRADO mal', 'APP TASK B1 DONE 2026-11-17 10:05 bbbbbbb', '']
  assert.deepEqual(statusEntries(lines, config.areas), [
    { index: 1, line: lines[1], label: 'H1', kind: 'ABIERTO', at: '2026-11-17 10:00', sha: 'aaaaaaa' },
    { index: 3, line: lines[3], label: 'APP TASK B1', kind: 'DONE', at: '2026-11-17 10:05', sha: 'bbbbbbb' },
  ])
})

test('milestoneState and openingEntry follow the last line of the milestone', () => {
  const lines = [
    'H1 ABIERTO 2026-11-17 10:00 aaaaaaa',
    'H2 ABIERTO 2026-11-17 10:01 aaaaaaa',
    'APP TASK B1 DONE 2026-11-17 10:02 bbbbbbb',
    'H1 CERRADO 2026-11-17 10:03 ccccccc',
  ]
  const entries = statusEntries(lines, config.areas)
  assert.equal(milestoneState(entries, 'H1'), 'CERRADO')
  assert.equal(milestoneState(entries, 'H2'), 'ABIERTO')
  assert.equal(milestoneState(entries, 'H3'), null)
  assert.equal(openingEntry(entries, 'H1'), null)
  assert.equal(openingEntry(entries, 'H2').line, lines[1])
  assert.equal(openingEntry(entries, 'H3'), null)
  const reopened = statusEntries([...lines, 'H1 REABIERTO 2026-11-17 10:04 ddddddd'], config.areas)
  assert.equal(milestoneState(reopened, 'H1'), 'REABIERTO')
  assert.equal(openingEntry(reopened, 'H1').kind, 'REABIERTO')
  assert.equal(milestoneState(statusEntries([...lines, 'H1 REABIERTO 2026-11-17 10:04 ddddddd', 'H1 CERRADO 2026-11-17 10:05 eeeeeee'], config.areas), 'H1'), 'CERRADO')
})

test('statusEntries drops lines whose kind does not fit their label', () => {
  const lines = [
    'APP TASK B9 CERRADO 2026-11-17 10:00 aaaaaaa',
    'APP TASK B9 ABIERTO 2026-11-17 10:00 aaaaaaa',
    'APP TASK B9 REABIERTO 2026-11-17 10:00 aaaaaaa',
    'H2 DONE 2026-11-17 10:00 aaaaaaa',
    'H2 ABIERTO 2026-11-17 10:00 aaaaaaa',
  ]
  assert.deepEqual(statusEntries(lines, config.areas).map(e => e.line), [lines[4]])
})

test('checkEvidence says the kind of the evidence when only the kind is wrong', () => {
  const open = { kind: 'milestone', milestone: 'H2', sha: 'a'.repeat(40), recordedAt: '2026-11-17 10:00', offset: '+0100' }
  const [problem] = checkEvidence('H2 ABIERTO 2026-11-17 10:00 aaaaaaa', open, config)
  assert.match(problem, /«milestone» de «H2»/)
  assert.match(problem, /«open» de «H2»/)
  assert.doesNotMatch(problem, /«H2», no de «H2»/)
})

test('ESTADO is the status file', () => {
  assert.equal(ESTADO, '.coordinacion/estado.md')
})

test('openMilestones lists the milestones whose last line opens them, in order of appearance', () => {
  const lines = [
    'H1 ABIERTO 2026-11-17 10:00 aaaaaaa',
    'H2 ABIERTO 2026-11-17 10:01 aaaaaaa',
    'H3 ABIERTO 2026-11-17 10:02 aaaaaaa',
    'H1 CERRADO 2026-11-17 10:03 ccccccc',
    'H3 CERRADO 2026-11-17 10:04 ddddddd',
    'H3 REABIERTO 2026-11-17 10:05 eeeeeee',
    'APP TASK B1 DONE 2026-11-17 10:06 bbbbbbb',
  ]
  assert.deepEqual(openMilestones(statusEntries(lines, config.areas)), ['H2', 'H3'])
  assert.deepEqual(openMilestones([]), [])
})

test('checkEvidence applies the v2 rules only to v2 evidence', () => {
  const cfg = { ...configured, baseBranch: 'main' }
  const line = 'H2C CERRADO 2026-11-11 12:00 aaaaaaa'
  const v1 = { kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0, seconds: 1 }, e2e: { exitCode: 0, seconds: 1 }, stress: { exitCode: 0, seconds: 1 } }
  const v2 = { ...v1, v: 2, code: 'c', branch: 'main', runs: { green: 5, minGreen: 5, explained: [], repeats: [] } }
  // v1 sin `runs` ni rama: las reglas de hoy.
  assert.deepEqual(checkEvidence(line, v1, cfg), [])
  assert.deepEqual(checkEvidence(line, v2, cfg), [])
  // v2 con menos verdes que el mínimo.
  const fewer = checkEvidence(line, { ...v2, runs: { ...v2.runs, green: 4 } }, cfg)
  assert.equal(fewer.length, 1)
  assert.match(fewer[0], /runs\.green \(4\).*runs\.minGreen \(5\)/)
  // v2 con una repetición incompleta, o sin pasadas.
  const repeat = { id: 'node:t.test.mjs', runId: 'r1', command: 'x', times: 3, passes: 3 }
  assert.deepEqual(checkEvidence(line, { ...v2, runs: { ...v2.runs, repeats: [repeat] } }, cfg), [])
  const partial = checkEvidence(line, { ...v2, runs: { ...v2.runs, repeats: [{ ...repeat, passes: 2 }] } }, cfg)
  assert.equal(partial.length, 1)
  assert.match(partial[0], /node:t\.test\.mjs/)
  assert.equal(checkEvidence(line, { ...v2, runs: { ...v2.runs, repeats: [{ ...repeat, times: 0, passes: 0 }] } }, cfg).length, 1)
  // La rama del cierre la comprueba strictCloseProblems con el cuadrilla.json del commit del cierre, no checkEvidence con
  // el de hoy: renombrar la rama base no deja los cierres antiguos en rojo.
  assert.deepEqual(checkEvidence(line, v2, { ...cfg, baseBranch: 'trunk' }), [])
  // v2 sin `runs` o con `runs` mal formado.
  assert.equal(checkEvidence(line, { ...v2, runs: undefined }, cfg).length, 1)
  assert.equal(checkEvidence(line, { ...v2, runs: { green: 'x', minGreen: 5, explained: [], repeats: [] } }, cfg).length, 1)
  assert.equal(checkEvidence(line, { ...v2, runs: { ...v2.runs, repeats: 'x' } }, cfg).length, 1)
})

test('checkEvidence does not ask a v2 close with stress pending for the minimum of green runs', () => {
  const cfg = { ...config, baseBranch: 'main' }
  const line = 'H2C CERRADO (pendiente de H0: e2e, stress) 2026-11-11 12:00 aaaaaaa'
  const v2 = { v: 2, kind: 'milestone', milestone: 'H2C', sha: 'a'.repeat(40), code: 'c', branch: 'main', recordedAt: '2026-11-11 12:00', offset: '+0100', check: { exitCode: 0, seconds: 1 }, e2e: { pending: 'H0' }, stress: { pending: 'H0' }, runs: { green: 1, minGreen: 30, explained: [], repeats: [] } }
  assert.deepEqual(checkEvidence(line, v2, cfg), [])
  // Las repeticiones se comprueban también con el stress pendiente.
  assert.equal(checkEvidence(line, { ...v2, runs: { ...v2.runs, repeats: [{ id: 'x', times: 3, passes: 1 }] } }, cfg).length, 1)
})

test('checkEvidence rejects an offset or a time that is not a valid instant, in every kind of line', () => {
  const cfg = { ...configured, baseBranch: 'main' }
  const task = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: false, e2e: null }
  const taskLine = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const open = { kind: 'open', milestone: 'H2C', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100' }
  const openLine = 'H2C ABIERTO 2026-11-11 12:00 aaaaaaa'
  assert.deepEqual(checkEvidence(taskLine, task, cfg), [])
  assert.deepEqual(checkEvidence(openLine, open, cfg), [])
  for (const offset of ['zzzz', '0100', '+01:00', '', undefined, 100, '+9999x']) {
    assert.match(checkEvidence(taskLine, { ...task, offset }, cfg).join('\n'), /offset/, String(offset))
    assert.match(checkEvidence(openLine, { ...open, offset }, cfg).join('\n'), /offset/, String(offset))
  }
  // Un `recordedAt` que no es una fecha (con la línea de acuerdo, para que solo falle la fecha).
  const bad = 'APP TASK B9 DONE 2026-13-45 99:99 aaaaaaa'
  assert.equal(checkEvidence(bad, { ...task, recordedAt: '2026-13-45 99:99' }, cfg).length > 0, true)
})

test('parseE2E adds up the summaries of every package, not only the first', () => {
  const out = '@x/api:e2e:   3 passed (1s)\n@x/web:e2e:   5 passed (2s)\n@x/web:e2e:   1 skipped\n@x/api:e2e:   2 skipped\n'
  assert.deepEqual(parseE2E(out), { passed: 8, skipped: 3, failed: 0, flaky: 0 })
  assert.equal(parseE2E('  3 passed (1s)\n  5 passed (2s)').passed, 8)
  assert.equal(parseE2E('  3 passed\n  1 failed\n  2 failed').failed, 3)
})

test('a covered-by DONE line is well formed and names an area task', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 abcdef1 covered-by MOBILE TASK M2'
  const m = STATUS_LINE.exec(line)
  assert.equal(m.groups.coveredBy, 'MOBILE TASK M2')
  assert.equal(m.groups.sha, 'abcdef1')
  assert.ok(STATUS_LINE.exec('APP TASK B9 DONE 2026-11-11 12:00 abcdef1').groups.coveredBy === undefined)
  assert.ok(isStatusCandidate(line, config.areas))
  assert.ok(STATUS_LINE.test('APP TASK B9 DONE 2026-11-11 12:00 abcdef1 covered-by APP HOTFIX F1'))
  for (const bad of ['covered-by', 'covered-by OTHER TASK X', 'covered-by APP B9', 'covered-by APP TASK B9 more']) {
    assert.ok(!STATUS_LINE.test(`APP TASK B9 DONE 2026-11-11 12:00 abcdef1 ${bad}`), bad)
  }
  assert.equal(statusEntries([line], config.areas)[0].coveredBy, 'MOBILE TASK M2')
})

test('checkEvidence ties a covered-by line to an e2e result that says the same', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa covered-by MOBILE TASK M2'
  const plain = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const ok = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: true }
  const both = { ...configured, areas: ['APP', 'MOBILE'] }
  assert.deepEqual(checkEvidence(line, { ...ok, e2e: { coveredBy: 'MOBILE TASK M2' } }, both), [])
  assert.match(checkEvidence('H2C CERRADO 2026-11-11 12:00 aaaaaaa covered-by APP TASK B9', { kind: 'milestone', milestone: 'H2C' }, both).join('\n'), /only goes on a DONE/)
  assert.match(checkEvidence(line, { ...ok, e2e: { coveredBy: 'MOBILE TASK M3' } }, both).join('\n'), /covered-by/)
  assert.match(checkEvidence(line, { ...ok, e2e: { exitCode: 0, seconds: 1 } }, both).join('\n'), /covered-by/)
  assert.match(checkEvidence(plain, { ...ok, e2e: { coveredBy: 'MOBILE TASK M2' } }, both).join('\n'), /covered-by/)
  const self = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa covered-by APP TASK B9'
  assert.match(checkEvidence(self, { ...ok, e2e: { coveredBy: 'APP TASK B9' } }, both).join('\n'), /itself/)
})

test('mergeNamesTask matches the task right after the milestone, as whole words', () => {
  assert.equal(mergeNamesTask('merge: h1 app task b9 add the side', 'APP TASK B9'), true)
  assert.equal(mergeNamesTask('merge: h2c app task b9 add the side', 'APP TASK B9'), true)
  assert.equal(mergeNamesTask('merge: h1 app task b9-2 a longer id', 'APP TASK B9'), false)
  assert.equal(mergeNamesTask('merge: h1 app hotfix b9 x', 'APP TASK B9'), false)
  // Only the position right after `merge: <milestone> ` counts.
  assert.equal(mergeNamesTask('merge: h1 app task b10 revert app task b9', 'APP TASK B9'), false)
  assert.equal(mergeNamesTask('merge: app task b9 without a milestone', 'APP TASK B9'), false)
  assert.equal(mergeNamesTask('merge: h1 app task b9', 'APP TASK B9'), true)
})

test('tasksWithoutDone lists the merges of the log whose task has no valid DONE line below the marker', () => {
  const areas = ['APP', 'MOBILE']
  const estado = [MARKER, '## H1', 'APP TASK B1 DONE 2026-11-11 12:00 aaaaaaa', 'APP TASK B3 DONE 2026-11-11 12:10 bbbbbbb covered-by APP TASK B4', '', '## Por dónde continuar'].join('\n')
  const log = ['merge: h1 app task b1 first', 'merge: h1 app task b2 second one', 'merge: h1 app task b3 third', 'merge: h1 mobile hotfix f1 fix it', 'feat: not a task merge', 'merge: side']
  assert.deepEqual(tasksWithoutDone(estado, log, areas), ['merge: h1 app task b2', 'merge: h1 mobile hotfix f1'])
  assert.deepEqual(tasksWithoutDone(estado, [], areas), [])
  assert.deepEqual(tasksWithoutDone(estado, ['merge: h1 app task b1 x'], areas), [])
  // Prose, malformed lines and lines above the marker do not count as DONE.
  const loose = ['APP TASK B2 DONE 2026-11-11 12:00 aaaaaaa', MARKER, '* APP TASK B2 DONE (falta)', 'APP TASK B2 DONE sin hora', 'APP TASK B2 DONE 2026-11-11 12:00 xyz'].join('\n')
  assert.deepEqual(tasksWithoutDone(loose, ['merge: h1 app task b2 x'], areas), ['merge: h1 app task b2'])
})

test('a DONE line counts only for the milestone of its merge, and a covering one is the last before its line', () => {
  const areas = ['APP']
  const estado = [MARKER, 'APP TASK B1 DONE 2026-11-11 12:00 aaaaaaa', 'APP TASK B2 DONE 2026-11-11 12:05 bbbbbbb'].join('\n')
  const log = ['merge: h2 app task b1 x', 'merge: h2 app task b2 y']
  const subjects = { aaaaaaa: 'merge: h1 app task b1 x', bbbbbbb: 'merge: h2 app task b2 y' }
  assert.deepEqual(tasksWithoutDone(estado, log, areas, undefined, e => subjects[e.sha]), ['merge: h2 app task b1'])
  assert.deepEqual(tasksWithoutDone(estado, log, areas, undefined, () => null), [])
  const done = (index, label) => ({ index, label, kind: 'DONE' })
  const entries = [done(0, 'APP TASK B1'), done(1, 'APP TASK B9'), done(2, 'APP TASK B1')]
  assert.equal(coveringEntry(entries, 'APP TASK B1', 1).index, 0)
  assert.equal(coveringEntry(entries, 'APP TASK B9', 0).index, 1)
  assert.equal(coveringEntry(entries, 'APP TASK B7', 2), undefined)
})

test('checkEvidence judges a DONE with e2eRules 2 by its scope and leaves the older ones to the old rules', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const base = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: true }
  const full = { ...configured, commands: { ...configured.commands, e2eTask: null } }
  const perTask = { ...configured, commands: { ...configured.commands, e2eTask: 'pw {files}' } }
  // Without e2eRules a scope means nothing: the old rules want a green run.
  assert.match(checkEvidence(line, { ...base, e2e: { scope: 'milestone' } }, full).join('\n'), /no está en verde/)
  assert.deepEqual(checkEvidence(line, { ...base, e2e: { exitCode: 0, seconds: 1 } }, full), [])
  const v2 = e2e => ({ ...base, e2eRules: 2, e2e })
  assert.deepEqual(checkEvidence(line, v2({ scope: 'milestone' }), full), [])
  assert.deepEqual(checkEvidence(line, v2({ scope: 'task', exitCode: 0, seconds: 1, runId: 'r' }), perTask), [])
  assert.match(checkEvidence(line, v2({ scope: 'milestone' }), perTask).join('\n'), /no está en verde/)
  assert.match(checkEvidence(line, v2({ scope: 'task', exitCode: 1, seconds: 1 }), perTask).join('\n'), /no está en verde/)
  assert.match(checkEvidence(line, v2({ exitCode: 0, seconds: 1 }), full).join('\n'), /no está en verde/)
  assert.match(checkEvidence(line, v2({ scope: 'other', exitCode: 0 }), full).join('\n'), /no está en verde/)
  assert.match(checkEvidence(line, { ...v2({ scope: 'milestone' }), e2eRules: 3 }, full).join('\n'), /e2eRules/)
  assert.deepEqual(checkEvidence(line, v2({ pending: 'H0' }), config), [])
})

test('checkEvidence: under e2eRules 2 a pending e2e is not valid when commands.e2eTask is configured', () => {
  const line = 'APP TASK B9 DONE 2026-11-11 12:00 aaaaaaa'
  const base = { kind: 'task', task: 'APP TASK B9', sha: 'a'.repeat(40), recordedAt: '2026-11-11 12:00', offset: '+0100', screens: true, e2e: { pending: 'H0' } }
  const noE2E = { ...config, commands: { ...config.commands, e2eTask: 'pw {files}' } }
  assert.deepEqual(checkEvidence(line, { ...base, e2eRules: 2 }, config), [])
  assert.match(checkEvidence(line, { ...base, e2eRules: 2 }, noE2E).join('\n'), /no está en verde/)
  // Without e2eRules (written before) the pending is judged as ever.
  assert.deepEqual(checkEvidence(line, base, noE2E), [])
})

test('the evidence marker and the continue heading follow the language of the project', async () => {
  const { linesAfterMarker } = await import('./evidence.mjs')
  const { markers } = await import('./markers.mjs')
  assert.equal(markers('es').evidenceMarker, MARKER)
  for (const language of ['es', 'en']) {
    const m = markers(language)
    const text = `# Estado\n\nA\n\n${m.continueHeading}\n1. x\n\n${m.evidenceMarker}\nAPP TASK 1 DONE\n`
    assert.deepEqual(linesAfterMarker(text, language), ['APP TASK 1 DONE', ''])
    assert.deepEqual(linesAfterMarker(text), ['APP TASK 1 DONE', ''])
    const out = insertStatusLine(text, 'LINE', language).split('\n')
    assert.ok(out.indexOf('LINE') < out.indexOf(m.continueHeading))
    assert.equal(insertStatusLine(text, 'LINE').includes('LINE'), true)
  }
  const en = `${markers('en').evidenceMarker}\nx\n`
  assert.throws(() => linesAfterMarker(en, 'es'), /no contiene el marcador/)
  assert.throws(() => insertStatusLine('# x\n', 'L', 'en'), /Where to continue/)
})

test('a DONE cites the full check of its code, or else its check-task with the scope it said', () => {
  const commands = { check: 'c', checkTask: 't {base}' }
  const rec = (id, over) => ({ id, kind: 'check-task', command: 't {base}', ok: true, dirty: false, code: 'x', scope: 'docs', ...over })
  const cite = records => citedCheck(records, { code: 'x', commands })
  assert.deepEqual(cite([rec('a')]), { kind: 'check-task', runId: 'a', scope: 'docs' })
  assert.deepEqual(cite([rec('f', { kind: 'check', command: 'c' }), rec('a')]), { kind: 'check', runId: 'f', scope: 'full' })
  assert.equal(cite([rec('a', { ok: false }), rec('b', { dirty: true }), rec('c', { code: 'y' }), rec('d', { command: 'o' })]), null)
})
