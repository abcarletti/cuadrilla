// Pruebas de evidence-check.mjs: validate recibe todo lo que lee de git y del disco, así que se prueba sin git.
import test from 'node:test'
import assert from 'node:assert/strict'
import { linesAfterMarker, validate } from './evidence-check.mjs'
import { COMMIT_SUBJECT, MARKER } from './lib/evidence.mjs'

const SHA = 'a'.repeat(40)
const COMMIT = 'b'.repeat(40)
const TASK = 'BACKEND TASK B9'
const AT = '2026-11-11 12:00'
const TASK_JSON = '.coordinacion/evidencias/tareas/aaaaaaa.json'
const MILESTONE_JSON = '.coordinacion/evidencias/H2C-aaaaaaa.json'
const ESTADO = '.coordinacion/estado.md'

const config = { areas: ['BACKEND', 'FRONTEND'], commands: { check: 'c', e2e: 'e', stress: 's' } }
const nullConfig = { ...config, commands: { check: 'c', e2e: null, stress: null } }

const taskLine = `${TASK} DONE ${AT} aaaaaaa`
const milestoneLine = `H2C CERRADO ${AT} aaaaaaa`
const pendingLine = `H2C CERRADO (pendiente de H0: e2e, stress) ${AT} aaaaaaa`

const taskEvidence = (over = {}) => ({ kind: 'task', task: TASK, sha: SHA, recordedAt: AT, offset: '+0100', screens: false, e2e: null, ...over })
const milestoneEvidence = (over = {}) => ({
  kind: 'milestone',
  milestone: 'H2C',
  sha: SHA,
  recordedAt: AT,
  offset: '+0100',
  check: { exitCode: 0, seconds: 1 },
  e2e: { exitCode: 0, seconds: 1, passed: 3, skipped: 0, failed: 0, flaky: 0 },
  stress: { exitCode: 0, seconds: 1 },
  ...over,
})

// Entorno por defecto: una línea DONE correcta. Cada prueba cambia lo que necesita.
function run({ lines, evidence = {}, info, changed = ['.coordinacion/estado.md'], dirty = [], commit = COMMIT, cfg = config } = {}) {
  const files = { [TASK_JSON]: taskEvidence(), [MILESTONE_JSON]: milestoneEvidence(), ...evidence }
  return validate({
    config: cfg,
    lines: lines ?? [taskLine],
    readEvidence: p => files[p] ?? null,
    lineCommit: () => commit,
    commitInfo: () => ({
      subject: COMMIT_SUBJECT.task(TASK),
      files: [ESTADO, TASK_JSON],
      parents: [SHA],
      time: '2026-11-11T12:30:00+01:00',
      ...info,
    }),
    changedPaths: () => changed,
    isAncestor: () => true,
    dirtyPaths: dirty,
  })
}

const milestoneInfo = { subject: COMMIT_SUBJECT.milestone('H2C'), files: [ESTADO, MILESTONE_JSON] }

test('ignores lines before the marker', () => {
  const md = ['BACKEND TASK B1 DONE 2026-11-11 09:00 1234567', MARKER, taskLine].join('\n')
  assert.deepEqual(linesAfterMarker(md), [taskLine])
})

test('a status file without the marker is an error', () => {
  assert.throws(() => linesAfterMarker('nada'), /marcador/)
})

test('ignores prose that mentions DONE or CERRADO', () => {
  assert.deepEqual(run({ lines: ['Cuando una tarea llega a DONE se escribe aquí', 'el hito queda CERRADO tras el cierre'] }), [])
})

test('rejects a DONE line without task evidence', () => {
  const errors = run({ evidence: { [TASK_JSON]: null } })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /sin evidencia/)
})

test('rejects evidence whose task or milestone label differs from the line', () => {
  assert.match(run({ evidence: { [TASK_JSON]: taskEvidence({ task: 'BACKEND TASK B10' }) } })[0], /BACKEND TASK B10/)
  const errors = run({ lines: [milestoneLine], evidence: { [MILESTONE_JSON]: milestoneEvidence({ milestone: 'H3' }) }, info: milestoneInfo })
  assert.match(errors[0], /H3/)
})

test('rejects a CERRADO whose evidence has a failed check, e2e or stress', () => {
  const bad = [
    { check: { exitCode: 1, seconds: 1 } },
    { e2e: { exitCode: 0, seconds: 1, passed: 3, skipped: 0, failed: 1, flaky: 0 } },
    { e2e: { exitCode: 1, seconds: 1, passed: 3, skipped: 0, failed: 0, flaky: 0 } },
    { stress: { exitCode: 1, seconds: 1 } },
  ]
  for (const over of bad) {
    const errors = run({ lines: [milestoneLine], evidence: { [MILESTONE_JSON]: milestoneEvidence(over) }, info: milestoneInfo, changed: ['docs/x.md'] })
    assert.equal(errors.length, 1, JSON.stringify(over))
  }
})

test('rejects a CERRADO whose e2e ran no tests', () => {
  const e2e = { exitCode: 0, seconds: 1, passed: 0, skipped: 0, failed: 0, flaky: 0 }
  const errors = run({ lines: [milestoneLine], evidence: { [MILESTONE_JSON]: milestoneEvidence({ e2e }) }, info: milestoneInfo, changed: ['docs/x.md'] })
  assert.equal(errors.length, 1)
})

test('rejects a DONE with screens whose e2e did not pass', () => {
  const e2e = { exitCode: 1, seconds: 1, passed: 0, skipped: 0, failed: 2, flaky: 0 }
  assert.equal(run({ evidence: { [TASK_JSON]: taskEvidence({ screens: true, e2e }) } }).length, 1)
  assert.deepEqual(run({ evidence: { [TASK_JSON]: taskEvidence({ screens: true, e2e: { ...e2e, exitCode: 0, failed: 0, passed: 4 } }) } }), [])
})

test('accepts a CERRADO with e2e and stress pending only when both commands are null', () => {
  const evidence = { [MILESTONE_JSON]: milestoneEvidence({ e2e: { pending: 'H0' }, stress: { pending: 'H0' } }) }
  assert.deepEqual(run({ lines: [pendingLine], evidence, info: milestoneInfo, cfg: nullConfig }), [])
  assert.equal(run({ lines: [pendingLine], evidence, info: milestoneInfo, cfg: config }).length, 1)
})

test('rejects an unannotated CERRADO whose evidence has pending runs', () => {
  const evidence = { [MILESTONE_JSON]: milestoneEvidence({ e2e: { pending: 'H0' }, stress: { pending: 'H0' } }) }
  const errors = run({ lines: [milestoneLine], evidence, info: milestoneInfo, cfg: nullConfig })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /anotación/)
})

test('accepts a DONE with screens and a pending e2e only when the command is null', () => {
  const evidence = { [TASK_JSON]: taskEvidence({ screens: true, e2e: { pending: 'H0' } }) }
  assert.deepEqual(run({ evidence, cfg: nullConfig }), [])
  assert.equal(run({ evidence, cfg: config }).length, 1)
})

test('rejects evidence whose recordedAt differs from the line', () => {
  assert.match(run({ evidence: { [TASK_JSON]: taskEvidence({ recordedAt: '2026-11-11 12:01' }) } })[0], /recordedAt/)
})

test('rejects a line recorded after its commit', () => {
  // 12:00 con +0100 son las 11:00Z; el commit es de las 10:59Z.
  assert.match(run({ info: { time: '2026-11-11T10:59:00Z' } })[0], /posterior/)
  // Mismo instante con otro huso: vale.
  assert.deepEqual(run({ info: { time: '2026-11-11T11:00:00Z' } }), [])
})

test('accepts a well-formed DONE and CERRADO', () => {
  assert.deepEqual(run(), [])
  const errors = run({
    lines: [milestoneLine],
    info: { ...milestoneInfo, parents: ['c'.repeat(40)] },
    changed: ['docs/superpowers/plans/x.md', '.coordinacion/estado.md'],
  })
  assert.deepEqual(errors, [])
})

test('rejects a line whose commit is not the script’s', () => {
  assert.match(run({ info: { subject: 'docs: something else' } })[0], /asunto/)
  assert.match(run({ info: { files: [ESTADO, TASK_JSON, 'README.md'] } })[0], /ficheros/)
  assert.match(run({ info: { files: [ESTADO] } })[0], /ficheros/)
  assert.match(run({ info: { parents: ['c'.repeat(40)] } })[0], /padre/)
  assert.match(run({ info: { parents: [SHA, 'c'.repeat(40)] } })[0], /padre/)
  assert.match(run({ lines: [milestoneLine], info: milestoneInfo, changed: ['apps/api/x.go'] })[0], /fuera de/)
})

test('accepts an uncommitted line only with exactly the two script files dirty', () => {
  assert.deepEqual(run({ commit: null, dirty: [TASK_JSON, ESTADO] }), [])
  assert.match(run({ commit: null, dirty: [ESTADO] })[0], /sin commit propio/)
  assert.match(run({ commit: null, dirty: [ESTADO, TASK_JSON, 'README.md'] })[0], /sin commit propio/)
})

test('rejects malformed status lines that look like DONE or CERRADO', () => {
  const malformed = [
    'H2C CERRADO 2026-11-11 12:00: verificado',
    'BACKEND TASK B9 DONE 2026-11-11 12:00 abc1234: notas',
    taskLine + ' ',
    taskLine + '\r',
    'BACKEND TASK B9 DONE 2026-11-11 12:00 ABCDEF1',
    '- ' + taskLine,
    '  * ' + milestoneLine,
    'BACKEND CERRADO 2026-11-11 12:00 aaaaaaa',
    'BACKEND TASK B9 DONE 2026-11-11 12:00',
  ]
  for (const line of malformed) {
    const errors = run({ lines: [line] })
    assert.equal(errors.length, 1, JSON.stringify(line))
    assert.match(errors[0], /línea de estado mal formada/)
  }
})

test('an area outside the config is ignored, not validated', () => {
  assert.deepEqual(run({ lines: ['ADMIN TASK B9 DONE 2026-11-11 12:00 aaaaaaa'] }), [])
})

test('keeps ignoring prose that does not start like a status line', () => {
  assert.deepEqual(run({ lines: ['Ver la tarea BACKEND TASK B9 DONE en el plan', '- Lo que queda CERRADO: nada', ''] }), [])
})

test('says a line without its own commit may have come in a merge or by hand', () => {
  assert.match(run({ commit: null, dirty: [ESTADO] })[0], /línea sin commit propio \(¿entró en un merge o a mano\?\)/)
})

test('reports one error per bad line', () => {
  const errors = run({ lines: [taskLine, milestoneLine], evidence: { [TASK_JSON]: null, [MILESTONE_JSON]: null } })
  assert.equal(errors.length, 2)
})

// ABIERTO y REABIERTO: cada línea y su evidencia, con el commit que escribió cada una.
const OPEN_JSON = '.coordinacion/evidencias/H2C-ABIERTO-aaaaaaa.json'
const REOPEN_JSON = '.coordinacion/evidencias/H2C-REABIERTO-bbbbbbb.json'
const openLine = `H2C ABIERTO ${AT} aaaaaaa`
const reopenLine = `H2C REABIERTO ${AT} bbbbbbb`
const REOPEN_SHA = 'b'.repeat(40)
const openEvidence = (over = {}) => ({ kind: 'open', milestone: 'H2C', sha: SHA, recordedAt: AT, offset: '+0100', ...over })
const reopenEvidence = (over = {}) => ({ kind: 'reopen', milestone: 'H2C', sha: REOPEN_SHA, closedSha: SHA, recordedAt: AT, offset: '+0100', codePaths: ['src/a.js'], redRuns: [], ...over })

function runOpen({ lines, evidence = {}, commits, infos, isAncestor = () => true }) {
  const files = { [OPEN_JSON]: openEvidence(), [REOPEN_JSON]: reopenEvidence(), [MILESTONE_JSON]: milestoneEvidence(), ...evidence }
  return validate({
    config,
    lines,
    readEvidence: p => files[p] ?? null,
    lineCommit: line => commits[line] ?? null,
    commitInfo: sha => ({ time: '2026-11-11T12:30:00+01:00', ...infos[sha] }),
    changedPaths: () => [],
    isAncestor,
    dirtyPaths: [],
  })
}

test('checks the script commit of ABIERTO and REABIERTO lines', () => {
  const good = { subject: 'docs: record h2c open', files: [ESTADO, OPEN_JSON], parents: [SHA] }
  const goodReopen = { subject: 'docs: record h2c reopen', files: [ESTADO, REOPEN_JSON], parents: [REOPEN_SHA] }
  const closeInfo = { subject: COMMIT_SUBJECT.milestone('H2C'), files: [ESTADO, MILESTONE_JSON], parents: ['c'.repeat(40)] }
  const lines = [openLine, milestoneLine, reopenLine]
  const commits = { [openLine]: 'o1', [milestoneLine]: 'o2', [reopenLine]: 'o3' }
  assert.deepEqual(runOpen({ lines, commits, infos: { o1: good, o2: closeInfo, o3: goodReopen } }), [])
  for (const [bad, pattern] of [
    [{ subject: 'docs: record h2c close evidence' }, /asunto/],
    [{ files: [ESTADO] }, /ficheros/],
    [{ files: [ESTADO, OPEN_JSON, 'README.md'] }, /ficheros/],
    [{ parents: ['c'.repeat(40)] }, /padre/],
    [{ parents: [SHA, 'c'.repeat(40)] }, /padre/],
  ]) {
    const errors = runOpen({ lines: [openLine], commits, infos: { o1: { ...good, ...bad } } })
    assert.equal(errors.length, 1, JSON.stringify(bad))
    assert.match(errors[0], pattern)
    const reopenErrors = runOpen({ lines, commits, infos: { o1: good, o2: closeInfo, o3: { ...goodReopen, ...bad, ...(bad.files ? { files: bad.files.map(f => f.replace(OPEN_JSON, REOPEN_JSON)) } : {}) } } })
    assert.equal(reopenErrors.length, 1, JSON.stringify(bad))
    assert.match(reopenErrors[0], pattern)
  }
  assert.match(runOpen({ lines: [openLine], commits, infos: { o1: { ...good, subject: 'docs: record h2c reopen' } } })[0], /asunto/)
})

test('rejects a REABIERTO whose closedSha is not the last close of its milestone', () => {
  const goodReopen = { subject: 'docs: record h2c reopen', files: [ESTADO, REOPEN_JSON], parents: [REOPEN_SHA] }
  const closeInfo = { subject: COMMIT_SUBJECT.milestone('H2C'), files: [ESTADO, MILESTONE_JSON], parents: ['c'.repeat(40)] }
  const commits = { [milestoneLine]: 'o2', [reopenLine]: 'o3' }
  const infos = { o2: closeInfo, o3: goodReopen }
  assert.deepEqual(runOpen({ lines: [milestoneLine, reopenLine], commits, infos }), [])
  // closedSha de otro commit.
  const other = runOpen({ lines: [milestoneLine, reopenLine], commits, infos, evidence: { [REOPEN_JSON]: reopenEvidence({ closedSha: 'd'.repeat(40) }) } })
  assert.equal(other.length, 1)
  assert.match(other[0], /closedSha no es el del último cierre de H2C/)
  // Sin ningún cierre anterior de ese hito.
  const none = runOpen({ lines: [reopenLine], commits, infos })
  assert.equal(none.length, 1)
  assert.match(none[0], /closedSha no es el del último cierre de H2C/)
  // Un cierre posterior a la reapertura no cuenta como «el último anterior a la línea».
  const later = runOpen({ lines: [reopenLine, milestoneLine], commits, infos })
  assert.match(later[0], /closedSha no es el del último cierre de H2C/)
})

test('rejects a state transition that skips a step of the milestone', () => {
  const closeInfo = { subject: COMMIT_SUBJECT.milestone('H2C'), files: [ESTADO, MILESTONE_JSON], parents: ['c'.repeat(40)] }
  const openInfo = { subject: 'docs: record h2c open', files: [ESTADO, OPEN_JSON], parents: [SHA] }
  const reopenInfo = { subject: 'docs: record h2c reopen', files: [ESTADO, REOPEN_JSON], parents: [REOPEN_SHA] }
  const commits = { [openLine]: 'o1', [milestoneLine]: 'o2', [reopenLine]: 'o3' }
  const infos = { o1: openInfo, o2: closeInfo, o3: reopenInfo }
  const valid = [[openLine, milestoneLine, reopenLine], [milestoneLine, reopenLine], [openLine], [openLine, milestoneLine]]
  for (const lines of valid) assert.deepEqual(runOpen({ lines, commits, infos }), [], JSON.stringify(lines))
  // Un ABIERTO a mano detrás de un CERRADO, o dos ABIERTO seguidos.
  for (const lines of [[openLine, milestoneLine, openLine], [openLine, openLine]]) {
    const errors = runOpen({ lines, commits, infos })
    assert.equal(errors.length, 1, JSON.stringify(lines))
    assert.match(errors[0], /transición no válida: H2C ABIERTO después de /)
  }
  // Un REABIERTO que no sigue a un CERRADO: detrás de otro REABIERTO, de un ABIERTO o sin nada.
  for (const lines of [[milestoneLine, reopenLine, reopenLine], [openLine, reopenLine]]) {
    const errors = runOpen({ lines, commits, infos })
    assert.equal(errors.length, 1, JSON.stringify(lines))
    assert.match(errors[0], /transición no válida: H2C REABIERTO después de /)
  }
  assert.match(runOpen({ lines: [reopenLine], commits, infos })[0], /transición no válida: H2C REABIERTO después de ninguna línea/)
})

test('rejects milestone lines whose commits are out of order', () => {
  const closeInfo = { subject: COMMIT_SUBJECT.milestone('H2C'), files: [ESTADO, MILESTONE_JSON], parents: ['c'.repeat(40)] }
  const openInfo = { subject: 'docs: record h2c open', files: [ESTADO, OPEN_JSON], parents: [SHA] }
  const commits = { [openLine]: 'o1', [milestoneLine]: 'o2' }
  const infos = { o1: openInfo, o2: closeInfo }
  assert.deepEqual(runOpen({ lines: [openLine, milestoneLine], commits, infos }), [])
  const asked = []
  const errors = runOpen({ lines: [openLine, milestoneLine], commits, infos, isAncestor: (a, b) => (asked.push([a, b]), false) })
  assert.deepEqual(asked, [['o1', 'o2']])
  assert.equal(errors.length, 1)
  assert.match(errors[0], /línea de hito fuera de orden/)
  assert.match(errors[0], /H2C CERRADO/)
})
