// Pruebas de evidence-check.mjs: validate recibe todo lo que lee de git y del disco, así que se prueba sin git.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { linesAfterMarker, validate, validateWithNotes } from './evidence-check.mjs'
import { COMMIT_SUBJECT, MARKER, evidencePath, statusEntries } from './lib/evidence.mjs'

const SHA = 'a'.repeat(40)
const COMMIT = 'b'.repeat(40)
const TASK = 'BACKEND TASK B9'
const AT = '2026-11-11 12:00'
const TASK_JSON = '.coordinacion/evidencias/tareas/aaaaaaa.json'
const MILESTONE_JSON = '.coordinacion/evidencias/H2C-aaaaaaa.json'
const ESTADO = '.coordinacion/estado.md'

const config = {
  areas: ['BACKEND', 'FRONTEND'],
  commands: { check: 'c', e2e: 'e', stress: 's' },
  e2eTriggers: ['apps/web/'],
  baseBranch: 'main',
  closing: { minGreenRuns: 3, stressSuites: 1, repeatTimes: 3, maxRepeatIds: 10 },
}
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

// Todo lo que lee `validate`, con valores coherentes por defecto: las evidencias de las líneas existen, están en
// git tal como están en disco y la memoria está vacía. Cada prueba cambia lo que necesita.
function validateWith({ lines, files, commits, infoOf, changedPaths, isAncestor = () => true, dirty = [], cfg = config, withNotes = false, ...over }) {
  const readRaw = p => (files[p] ? JSON.stringify(files[p]) + '\n' : null)
  const evidenceFiles = statusEntries(lines, cfg.areas).map(e => evidencePath(e.label, e.kind, e.sha.slice(0, 7))).filter(f => files[f])
  return (withNotes ? validateWithNotes : validate)({
    config: cfg,
    lines,
    allLines: [MARKER, ...lines],
    readEvidence: p => files[p] ?? null,
    lineCommit: commits,
    commitInfo: infoOf,
    changedPaths,
    isAncestor,
    dirtyPaths: dirty,
    evidenceFiles,
    addedEvidenceFiles: evidenceFiles,
    readRaw,
    evidenceAt: (c, f) => readRaw(f),
    configAt: () => cfg,
    estadoAt: () => MARKER + '\n',
    codeOf: sha => `code-of-${sha}`,
    records: [],
    ...over,
  })
}

// Entorno por defecto: una línea DONE correcta.
function run({ lines, evidence = {}, info, changed = ['.coordinacion/estado.md'], dirty = [], commit = COMMIT, cfg = config, ...over } = {}) {
  const files = { [TASK_JSON]: taskEvidence(), [MILESTONE_JSON]: milestoneEvidence(), ...evidence }
  return validateWith({
    lines: lines ?? [taskLine],
    files,
    commits: () => commit,
    infoOf: () => ({
      subject: COMMIT_SUBJECT.task(TASK),
      files: [ESTADO, TASK_JSON],
      parents: [SHA],
      time: '2026-11-11T12:30:00+01:00',
      ...info,
    }),
    changedPaths: () => changed,
    dirty,
    cfg,
    ...over,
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

// Cierre estricto (decisión 13): lo que cada CERRADO posterior a la primera apertura debe cumplir.
const v2Close = (over = {}) =>
  milestoneEvidence({
    v: 2,
    code: `code-of-${SHA}`,
    branch: 'main',
    closedAt: '2026-11-11T11:00:30.000Z',
    check: { exitCode: 0, seconds: 1, runId: 'c1' },
    e2e: { exitCode: 0, seconds: 1, passed: 3, skipped: 0, failed: 0, flaky: 0, runId: 'e1' },
    stress: { exitCode: 0, seconds: 1, runs: 2, runIds: ['s1', 's2'] },
    runs: { green: 3, minGreen: 3, explained: [], repeats: [] },
    ...over,
  })
// ABIERTO y REABIERTO: cada línea y su evidencia, con el commit que escribió cada una.
const OPEN_JSON = '.coordinacion/evidencias/H2C-ABIERTO-aaaaaaa.json'
const REOPEN_JSON = '.coordinacion/evidencias/H2C-REABIERTO-bbbbbbb.json'
const openLine = `H2C ABIERTO ${AT} aaaaaaa`
const reopenLine = `H2C REABIERTO ${AT} bbbbbbb`
const REOPEN_SHA = 'b'.repeat(40)
const openEvidence = (over = {}) => ({ kind: 'open', milestone: 'H2C', sha: SHA, recordedAt: AT, offset: '+0100', ...over })
const reopenEvidence = (over = {}) => ({ kind: 'reopen', milestone: 'H2C', sha: REOPEN_SHA, closedSha: SHA, recordedAt: AT, offset: '+0100', codePaths: ['src/a.js'], redRuns: [], ...over })

function runOpen({ lines, evidence = {}, commits, infos, isAncestor = () => true, changed = () => [], ...over }) {
  // El CERRADO de debajo de una apertura lo escribe close-milestone: evidencia v2.
  const files = { [OPEN_JSON]: openEvidence(), [REOPEN_JSON]: reopenEvidence(), [MILESTONE_JSON]: v2Close(), [TASK_JSON]: taskEvidence(), ...evidence }
  return validateWith({
    lines,
    files,
    commits: line => commits[line] ?? null,
    infoOf: sha => ({ time: '2026-11-11T12:30:00+01:00', ...infos[sha] }),
    changedPaths: changed,
    isAncestor,
    ...over,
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

// Evidencia huérfana, borrada o editada, y marcador.
test('rejects evidence that names no line of estado.md', () => {
  const extra = '.coordinacion/evidencias/H9-ddddddd.json'
  const errors = run({ evidenceFiles: [TASK_JSON, extra], addedEvidenceFiles: [TASK_JSON, extra] })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /evidencia sin línea/)
  assert.match(errors[0], /H9-ddddddd\.json/)
  // Su línea está encima del marcador (proyecto adoptado): sin error.
  const above = 'H9 CERRADO 2026-11-01 10:00 ddddddd'
  assert.deepEqual(run({ allLines: [above, MARKER, taskLine], evidenceFiles: [TASK_JSON, extra], addedEvidenceFiles: [TASK_JSON, extra] }), [])
})

test('rejects deleted evidence', () => {
  const gone = '.coordinacion/evidencias/H9-ddddddd.json'
  const errors = run({ addedEvidenceFiles: [TASK_JSON, gone] })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /evidencia borrada/)
  assert.match(errors[0], /H9-ddddddd\.json/)
})

test('rejects evidence that differs from the one its line’s commit wrote', () => {
  const asked = []
  const errors = run({
    evidenceAt: (c, f) => (asked.push([c, f]), JSON.stringify(taskEvidence({ screens: true })) + '\n'),
  })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /modificada/)
  assert.deepEqual(asked, [[COMMIT, TASK_JSON]])
  // Borrada y vuelta a añadir editada: el commit de la línea manda, no el último alta.
  const onDisk = JSON.stringify(taskEvidence()) + '\n'
  const readded = run({ addedEvidenceFiles: [TASK_JSON, TASK_JSON], evidenceAt: c => (c === COMMIT ? '{"kind":"task"}\n' : onDisk) })
  assert.equal(readded.length, 1)
  assert.match(readded[0], /modificada/)
  // Una línea sin commit propio no se compara.
  assert.deepEqual(run({ commit: null, dirty: [TASK_JSON, ESTADO], evidenceAt: () => 'otra cosa' }), [])
})

test('rejects a marker that appears twice', () => {
  assert.throws(() => linesAfterMarker([MARKER, taskLine, MARKER].join('\n')), /2 veces/)
  assert.deepEqual(linesAfterMarker(['a', MARKER, taskLine].join('\n')), [taskLine])
})

test('rejects a status line added above the marker after the first opening line', () => {
  const above = 'H3 CERRADO 2026-11-20 10:00 abcdef1'
  const withoutIt = ['previo', MARKER, ''].join('\n')
  const withIt = ['previo', above, MARKER, ''].join('\n')
  const lines = [openLine]
  const base = { lines, allLines: [above, MARKER, ...lines], commits: { [openLine]: 'o1' }, infos: { o1: { subject: 'docs: record h2c open', files: [ESTADO, OPEN_JSON], parents: [SHA] } } }
  const errors = runOpen({ ...base, estadoAt: c => (c === 'o1' ? withoutIt : null) })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /encima del marcador/)
  assert.match(errors[0], /H3 CERRADO 2026-11-20 10:00 abcdef1/)
  // La línea ya estaba encima del marcador cuando se abrió: sin error.
  assert.deepEqual(runOpen({ ...base, estadoAt: () => withIt }), [])
  // Sin ninguna línea ABIERTO/REABIERTO no rige.
  assert.deepEqual(run({ allLines: [above, MARKER, taskLine], estadoAt: () => withoutIt }), [])
  // La prosa que no es una línea bien formada no cuenta.
  const prose = 'FRONTEND CERRADO 2026-11-20 10:00: texto'
  assert.deepEqual(runOpen({ ...base, allLines: [prose, MARKER, ...lines], estadoAt: () => withoutIt }), [])
  // Cuenta la primera apertura, también una REABIERTO.
  const reopenBase = { lines: [reopenLine], allLines: [above, MARKER, reopenLine], commits: { [reopenLine]: 'o3' } }
  assert.match(runOpen({ ...reopenBase, infos: {}, estadoAt: () => withoutIt }).join('\n'), /encima del marcador/)
})

test('recomputes screens with the config of the line’s commit, only after the first opening line', () => {
  const taskInfo = { subject: COMMIT_SUBJECT.task(TASK), files: [ESTADO, TASK_JSON], parents: [SHA] }
  const open1 = { subject: 'docs: record h2c open', files: [ESTADO, OPEN_JSON], parents: [SHA] }
  const commits = { [openLine]: 'o1', [taskLine]: 'o5' }
  const merge = 'd'.repeat(40)
  const infos = { o1: open1, o5: taskInfo, [SHA]: { parents: [merge] } }
  // El commit del DONE (o5) no es ancestro del de la apertura (o1): entró después de ella.
  const after = (a, b) => !(a === 'o5' && b === 'o1')
  const base = { lines: [openLine, taskLine], commits, infos, changed: () => ['apps/web/a.tsx'], isAncestor: after }
  const errors = runOpen(base)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /screens/)
  // El trigger se añadió solo al cuadrilla.json actual: el del commit de la línea manda.
  const asked = []
  const today = { ...config, e2eTriggers: ['apps/web/', 'apps/api/'] }
  assert.deepEqual(runOpen({ ...base, changed: () => ['apps/api/a.go'], cfg: today, configAt: c => (asked.push(c), { ...config }) }), [])
  assert.deepEqual(asked, ['o5'])
  // Sin cuadrilla.json válido en ese commit no se recalcula.
  assert.deepEqual(runOpen({ ...base, configAt: () => null }), [])
  // Se pregunta por el primer padre del merge de la evidencia.
  const pairs = []
  runOpen({ ...base, changed: (a, b) => (pairs.push([a, b]), []) })
  assert.ok(pairs.some(([a, b]) => a === merge && b === SHA))
  // Decide el commit, no la posición: un DONE cuyo commit no es ancestro del de la primera apertura se recalcula aunque
  // su línea esté delante de ella; uno cuyo commit es ancestro de la apertura se escribió con otras reglas y no, esté
  // donde esté.
  const notAncestor = runOpen({ ...base, lines: [taskLine, openLine] })
  assert.equal(notAncestor.length, 1)
  assert.match(notAncestor[0], /screens/)
  const older = (a, b) => a === 'o5' && b === 'o1'
  assert.deepEqual(runOpen({ ...base, lines: [taskLine, openLine], isAncestor: older }), [])
  assert.deepEqual(runOpen({ ...base, isAncestor: older }), [])
  // Ni ancestro ni descendiente (una rama que salió antes de la apertura y se mergeó después): se recalcula.
  const sideways = runOpen({ ...base, isAncestor: () => false })
  assert.equal(sideways.length, 1)
  assert.match(sideways[0], /screens/)
  // Sin ninguna apertura (proyecto 0.2.1) tampoco.
  assert.deepEqual(run({ changed: ['apps/web/a.tsx'] }), [])
  // Solo si el único padre del commit de la línea es el sha de la evidencia: con otro padre no se llama a git con él.
  const odd = runOpen({ ...base, infos: { ...infos, o5: { ...taskInfo, parents: ['c'.repeat(40)] } }, changed: () => assert.fail('no debe llamarse') })
  assert.equal(odd.length, 1)
  assert.match(odd[0], /padre/)
})

// Código y rojos después de un cierre.
const OPEN3_JSON = '.coordinacion/evidencias/H3-ABIERTO-ccccccc.json'
const open3Line = `H3 ABIERTO ${AT} ccccccc`
const closeInfo = { subject: COMMIT_SUBJECT.milestone('H2C'), files: [ESTADO, MILESTONE_JSON], parents: ['c'.repeat(40)] }
const open1Info = { subject: 'docs: record h2c open', files: [ESTADO, OPEN_JSON], parents: [SHA] }
const reopenInfo = { subject: 'docs: record h2c reopen', files: [ESTADO, REOPEN_JSON], parents: [REOPEN_SHA] }
const open3Info = { subject: 'docs: record h3 open', files: [ESTADO, OPEN3_JSON], parents: ['c'.repeat(40)] }
const open3Evidence = { [OPEN3_JSON]: { kind: 'open', milestone: 'H3', sha: 'c'.repeat(40), recordedAt: AT, offset: '+0100' } }
const closeCommits = { [openLine]: 'o1', [milestoneLine]: 'o2', [reopenLine]: 'o3', [open3Line]: 'o4' }
const closeInfos = { o1: open1Info, o2: closeInfo, o3: reopenInfo, o4: open3Info }
const runClose = (lines, over = {}) => runOpen({ lines, commits: closeCommits, infos: closeInfos, evidence: { ...open3Evidence, ...over.evidence }, ...over })

test('rejects code after a strict vigent close and accepts a reopen or the next opening', () => {
  const codeUntil = end => (a, b) => (b === end ? ['src/a.js'] : [])
  // Código hasta HEAD.
  const toHead = runClose([openLine, milestoneLine], { changed: codeUntil('HEAD') })
  assert.equal(toHead.length, 1)
  assert.match(toHead[0], /hay código posterior al cierre/)
  assert.match(toHead[0], /reopen-milestone/)
  // Solo documentación.
  assert.deepEqual(runClose([openLine, milestoneLine], { changed: (a, b) => (b === 'HEAD' ? ['docs/x.md'] : []) }), [])
  // Un REABIERTO posterior: el cierre ya no es vigente.
  assert.deepEqual(runClose([openLine, milestoneLine, reopenLine], { changed: codeUntil('HEAD') }), [])
  // Código antes del siguiente ABIERTO de otro hito: error; después de él, no.
  const before = runClose([openLine, milestoneLine, open3Line], { changed: codeUntil('o4') })
  assert.equal(before.length, 1)
  assert.match(before[0], /hay código posterior al cierre/)
  assert.deepEqual(runClose([openLine, milestoneLine, open3Line], { changed: codeUntil('HEAD') }), [])
  // Un cierre anterior a la primera apertura no se vigila.
  assert.deepEqual(runClose([milestoneLine, open3Line], { changed: codeUntil('HEAD') }), [])
})

test('rejects an unexplained red with failures on a strict vigent close', () => {
  const red = (over = {}) => ({ v: 1, id: 'r1', at: '2026-11-11T13:00:00.000Z', kind: 'check', sha: 'x', code: `code-of-${SHA}`, ok: false, dirty: false, failures: ['go:a:T'], unidentified: [], ...over })
  const note = { v: 1, id: 'n1', at: '2026-11-11T13:05:00.000Z', kind: 'note', run: 'r1', reason: 'entorno' }
  const errors = runClose([openLine, milestoneLine], { records: [red()] })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /H2C CERRADO/)
  assert.match(errors[0], /reopen-milestone/)
  assert.match(errors[0], /runs\.mjs explain/)
  assert.match(errors[0], /r1/)
  // Explicado, sin pruebas identificadas, de otro código o sucio: nada.
  assert.deepEqual(runClose([openLine, milestoneLine], { records: [red(), note] }), [])
  assert.deepEqual(runClose([openLine, milestoneLine], { records: [red({ failures: [], unidentified: ['go:b'] })] }), [])
  assert.deepEqual(runClose([openLine, milestoneLine], { records: [red({ code: 'otro' })] }), [])
  // Cierre reabierto o anterior a la primera apertura: nada.
  assert.deepEqual(runClose([openLine, milestoneLine, reopenLine], { records: [red()] }), [])
  assert.deepEqual(runClose([milestoneLine, open3Line], { records: [red()] }), [])
})

// A DONE written for an older merge (task-done --sha): its commit hangs from HEAD, not from the merge.
test('accepts a DONE whose evidence is an older merge naming the task, and only that', () => {
  const merge = (over = {}) => ({ subject: 'merge: h2c backend task b9 add the side', parents: ['p1'.padEnd(40, '0'), 'p2'.padEnd(40, '0')], files: [], time: '2026-11-11T12:30:00+01:00', ...over })
  const doneInfo = { subject: COMMIT_SUBJECT.task(TASK), files: [ESTADO, TASK_JSON], parents: ['d'.repeat(40)], time: '2026-11-11T12:30:00+01:00' }
  const infoOf = (over = {}) => sha => (sha === COMMIT ? doneInfo : merge(over))
  assert.deepEqual(run({ infoOf: infoOf() }), [])
  assert.match(run({ infoOf: infoOf({ subject: 'merge: h2c backend task b10 other' }) })[0], /padre/)
  assert.match(run({ infoOf: infoOf({ subject: 'feat: not a merge' }) })[0], /padre/)
  assert.match(run({ infoOf: infoOf({ parents: ['p1'.padEnd(40, '0')] }) })[0], /padre/)
  assert.match(run({ infoOf: infoOf(), isAncestor: () => false })[0], /padre/)
})

// covered-by: the covering task must have its DONE after the merge of the covered one.
const COVERED_JSON = '.coordinacion/evidencias/tareas/ddddddd.json'
const COVER_JSON = '.coordinacion/evidencias/tareas/eeeeeee.json'
const COVERED = 'BACKEND TASK B8'
const coveredLine = `${COVERED} DONE ${AT} ddddddd covered-by ${TASK}`
const coverLine = `${TASK} DONE ${AT} eeeeeee`
const coveredFiles = {
  [COVERED_JSON]: taskEvidence({ task: COVERED, sha: 'd'.repeat(40), screens: true, e2e: { coveredBy: TASK, redRun: 'red1' } }),
  [COVER_JSON]: taskEvidence({ sha: 'e'.repeat(40), screens: true, e2e: { exitCode: 0, seconds: 1 } }),
}
const coveredInfos = {
  k1: { subject: COMMIT_SUBJECT.task(COVERED), files: [ESTADO, COVERED_JSON], parents: ['d'.repeat(40)] },
  k2: { subject: COMMIT_SUBJECT.task(TASK), files: [ESTADO, COVER_JSON], parents: ['e'.repeat(40)] },
}
const runCovered = ({ lines = [coveredLine, coverLine], commits = { [coveredLine]: 'k1', [coverLine]: 'k2' }, isAncestor = () => true, evidence = {}, ...over } = {}) =>
  runOpen({ lines, evidence: { ...coveredFiles, ...evidence }, commits, infos: coveredInfos, isAncestor, ...over })

test('a covered-by DONE needs a covering DONE after the merge of the covered task', () => {
  assert.deepEqual(runCovered(), [])
  // The covering task has no DONE line, or it was written before the merge of the covered task.
  assert.match(runCovered({ lines: [coveredLine] }).join('\n'), /covered-by.*no DONE/)
  assert.match(runCovered({ isAncestor: (a, b) => !(a === 'd'.repeat(40) && b === 'k2') }).join('\n'), /covered-by.*not after the merge/)
})

test('a covered-by DONE needs a real green e2e in the covering task, never a pending, covered or missing one', () => {
  for (const e2e of [null, { pending: 'H0' }, { coveredBy: COVERED, redRun: 'x' }, { exitCode: 1, seconds: 1 }, { exitCode: 0, seconds: 1, pending: 'H0' }]) {
    const errors = runCovered({ evidence: { [COVER_JSON]: taskEvidence({ sha: 'e'.repeat(40), e2e }) }, cfg: nullConfig })
    assert.match(errors.join('\n'), /no real green e2e/, JSON.stringify(e2e))
  }
})

test('a covered-by DONE whose redRun is in the runs memory must meet the rules of a red e2e on its merge', () => {
  const red = (over = {}) => ({ v: 1, id: 'red1', at: '2026-11-11T10:50:00.000Z', kind: 'e2e', sha: 'd'.repeat(40), code: `code-of-${'d'.repeat(40)}`, command: 'e', ok: false, dirty: false, failures: [], unidentified: [], ...over })
  assert.deepEqual(runCovered({ records: [red()] }), [])
  // Not in the memory (another machine, an old project): nothing to say.
  assert.deepEqual(runCovered({ records: [] }), [])
  for (const over of [{ ok: true }, { dirty: true }, { kind: 'check' }, { command: 'other' }, { code: 'other-code' }, { flaky: true }, { at: '2026-11-11T11:30:00.000Z' }]) {
    assert.match(runCovered({ records: [red(over)] }).join('\n'), /redRun red1/, JSON.stringify(over))
  }
  // The evidence must name a red run at all.
  assert.match(runCovered({ evidence: { [COVERED_JSON]: taskEvidence({ task: COVERED, sha: 'd'.repeat(40), screens: true, e2e: { coveredBy: TASK } }) } }).join('\n'), /redRun/)
})

test('the run of a DONE e2e (e2e.runId) in the memory must be on the merge code and agree with the result', () => {
  const evidence = (e2e) => ({ [TASK_JSON]: taskEvidence({ screens: true, e2e }) })
  const rec = (over = {}) => ({ v: 1, id: 'run1', at: '2026-11-11T10:50:00.000Z', kind: 'e2e', sha: SHA, code: `code-of-${SHA}`, command: 'e', ok: true, dirty: false, failures: [], unidentified: [], ...over })
  const ok = { exitCode: 0, seconds: 1, runId: 'run1' }
  assert.deepEqual(run({ evidence: evidence(ok), records: [rec()] }), [])
  // Not in the memory: nothing to say.
  assert.deepEqual(run({ evidence: evidence(ok), records: [] }), [])
  assert.match(run({ evidence: evidence(ok), records: [rec({ code: 'other' })] }).join('\n'), /run1.*other code/)
  assert.match(run({ evidence: evidence(ok), records: [rec({ ok: false })] }).join('\n'), /run1.*red/)
  // A dirty or suspect run cannot back a stored result.
  assert.match(run({ evidence: evidence(ok), records: [rec({ dirty: true })] }).join('\n'), /run1.*dirty/)
  assert.match(run({ evidence: evidence(ok), records: [rec({ suspect: true })] }).join('\n'), /run1.*suspect/)
})

test('the red of a covered-by DONE is judged against the commit time of the covering DONE, not its minute', () => {
  // The covering commit is at 12:30:00+01:00 = 11:30:00Z; its line says 12:00 (+0100 offset of the test evidence).
  const red = at => ({ v: 1, id: 'red1', at, kind: 'e2e', sha: 'd'.repeat(40), code: `code-of-${'d'.repeat(40)}`, command: 'e', ok: false, dirty: false, failures: [], unidentified: [] })
  const infoOf = time => sha => ({ time, ...coveredInfos[sha] })
  const go = (at, time) => runCovered({ records: [red(at)], infoOf: infoOf(time) })
  assert.deepEqual(go('2026-11-11T10:59:30.000Z', '2026-11-11T11:00:20.000Z'), [])
  // Same minute as the covering line but after the covering commit: not before it.
  assert.match(go('2026-11-11T11:00:40.000Z', '2026-11-11T11:00:20.000Z').join('\n'), /redRun red1/)
})

test('the red e2e of a covered task does not count as an unexplained red of a strict close', () => {
  const lines = [openLine, coveredLine, coverLine, milestoneLine]
  const commits = { [openLine]: 'o1', [coveredLine]: 'k1', [coverLine]: 'k2', [milestoneLine]: 'o2' }
  const infos = { o1: open1Info, o2: closeInfo, ...coveredInfos }
  const red = (over = {}) => ({ v: 1, id: 'r1', at: '2026-11-11T11:00:50.000Z', kind: 'e2e', sha: 'd'.repeat(40), code: `code-of-${SHA}`, ok: false, dirty: false, failures: ['e2e/a.spec.ts'], unidentified: [], ...over })
  const check = records => validateWith({
    lines,
    files: { [OPEN_JSON]: openEvidence(), [MILESTONE_JSON]: v2Close(), ...coveredFiles },
    commits: line => commits[line] ?? null,
    infoOf: sha => ({ time: '2026-11-11T12:30:00+01:00', ...infos[sha] }),
    changedPaths: () => [],
    records,
  })
  assert.deepEqual(check([red()]), [])
  // Another red e2e (not on the merge of the covered task) still counts.
  assert.match(check([red({ sha: 'f'.repeat(40) })]).join('\n'), /sin explicar/)
})

// M1: a task merge of an open milestone without its DONE line.
test('rejects a merge of an open milestone that has no DONE line', () => {
  const commits = { [openLine]: 'o1', [taskLine]: 'o5' }
  const infos = { o1: open1Info, o5: { subject: COMMIT_SUBJECT.task(TASK), files: [ESTADO, TASK_JSON], parents: [SHA] } }
  const asked = []
  const mergesSince = commit => (asked.push(commit), ['merge: h2c backend task b9 add the side', 'merge: h2c backend task b10 forgotten', 'merge: h1 backend task b7 of another milestone', 'feat: not a merge'])
  const errors = runOpen({ lines: [openLine, taskLine], commits, infos, mergesSince })
  assert.equal(errors.length, 1, errors.join('\n'))
  assert.match(errors[0], /merge: h2c backend task b10/)
  assert.match(errors[0], /no DONE line/)
  assert.doesNotMatch(errors[0], /b9|b7/)
  // A loose line that merely says DONE (prose, malformed) does not silence it.
  asked.length = 0
  const loose = runOpen({ lines: [openLine, taskLine], allLines: [MARKER, openLine, taskLine, '* BACKEND TASK B10 DONE (falta)'], commits, infos, mergesSince })
  assert.ok(loose.some(e => /merge: h2c backend task b10 has no DONE line/.test(e)), loose.join('\n'))
  assert.deepEqual(asked, ['o1'])
  // Without the merge in the log, or with the milestone closed, nothing to say.
  assert.deepEqual(runOpen({ lines: [openLine, taskLine], commits, infos, mergesSince: () => ['merge: h2c backend task b9 x'] }), [])
  assert.deepEqual(runOpen({ lines: [openLine, milestoneLine], commits: { [openLine]: 'o1', [milestoneLine]: 'o2' }, infos: { o1: open1Info, o2: closeInfo }, mergesSince: () => assert.fail('a closed milestone is not asked') }), [])
})

// De punta a punta, sobre un repositorio git temporal con los scripts copiados a `.coordinacion/scripts/`.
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

// Copia a `.coordinacion/scripts/` todos los `.mjs` de `scripts/` y `scripts/lib/` salvo los `*.test.mjs`.
function copyScripts(coord) {
  for (const sub of ['', 'lib']) {
    fs.mkdirSync(path.join(coord, 'scripts', sub), { recursive: true })
    for (const f of fs.readdirSync(path.join(scriptsDir, sub))) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(scriptsDir, sub, f), path.join(coord, 'scripts', sub, f))
    }
  }
}

function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-evidence-check-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  const coord = path.join(dir, '.coordinacion')
  copyScripts(coord)
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ version: 1, cuadrillaVersion: '0.1.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null, quietCheck: 'true' }, e2eTriggers: [] }))
  fs.writeFileSync(path.join(coord, 'pendientes.md'), '# Pendientes\n')
  fs.writeFileSync(path.join(coord, 'estado.md'), `## H1\nprevio\n| H1 | x | **Hecho** | — |\n| H1B | x | **Hecho** | — |\n| H2 | x | **Hecho** | — |\n| H3 | x | **Hecho** | — |\n${MARKER}\n\n## Por dónde continuar\n1. x\n`)
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

const script = (dir, name, ...args) => spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts', `${name}.mjs`), ...args], { encoding: 'utf8', cwd: dir, env: gitEnv })

test('end to end: a code commit after a close turns the check red until the milestone is reopened', t => {
  const { dir, git } = repo(t)
  assert.equal(script(dir, 'open-milestone', '--milestone', 'H1').status, 0)
  const closed = script(dir, 'close-milestone', '--milestone', 'H1')
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  assert.equal(script(dir, 'evidence-check').status, 0)
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', 'feat: code after the close')
  const red = script(dir, 'evidence-check')
  assert.equal(red.status, 1, red.stdout + red.stderr)
  assert.match(red.stderr, /reopen-milestone/)
  const reopened = script(dir, 'reopen-milestone', '--milestone', 'H1')
  assert.equal(reopened.status, 0, reopened.stdout + reopened.stderr)
  const green = script(dir, 'evidence-check')
  assert.equal(green.status, 0, green.stdout + green.stderr)
})

test('a shallow clone is refused with exit 2 and how to get the whole history', t => {
  const { dir, git } = repo(t)
  git('commit', '-q', '--allow-empty', '-m', 'chore: second')
  const shallow = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-evidence-shallow-')))
  t.after(() => fs.rmSync(shallow, { recursive: true, force: true }))
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${dir}`, shallow], { env: gitEnv })
  const r = script(shallow, 'evidence-check')
  assert.equal(r.status, 2, r.stdout + r.stderr)
  assert.match(r.stderr, /shallow/)
  assert.match(r.stderr, /fetch-depth: 0/)
})

// Reglas añadidas en la revisión.
test('rejects an ABIERTO or REABIERTO line above the marker', () => {
  const lines = [milestoneLine]
  const commits = { [openLine]: 'o1', [milestoneLine]: 'o2' }
  const infos = { o1: open1Info, o2: closeInfo }
  // Marcador movido por debajo de la apertura, o de todas las líneas del hito.
  for (const allLines of [[openLine, MARKER, milestoneLine], [openLine, milestoneLine, MARKER]]) {
    const errors = runOpen({ lines: allLines.at(-1) === MARKER ? [] : lines, allLines, commits, infos })
    assert.ok(errors.some(e => /ABIERTO encima del marcador/.test(e) && e.includes(openLine)), errors.join('\n'))
  }
  // Una apertura falsa y commiteada encima del marcador.
  assert.match(runOpen({ lines: [milestoneLine], allLines: [reopenLine, MARKER, milestoneLine], commits, infos }).join('\n'), /REABIERTO encima del marcador/)
  // La prosa que menciona ABIERTO no es una línea de estado.
  assert.deepEqual(run({ allLines: ['H2C ABIERTO 2026-11-11 09:50: alcance', MARKER, taskLine] }), [])
})

test('the base of the above-the-marker rule is the first opening that has a commit', () => {
  const above = 'H3 CERRADO 2026-11-20 10:00 abcdef1'
  const withIt = ['previo', above, MARKER, ''].join('\n')
  const withoutIt = ['previo', MARKER, ''].join('\n')
  const lines = [openLine, open3Line]
  const base = { lines, allLines: [above, MARKER, ...lines], infos: { o1: open1Info, o4: open3Info }, evidence: open3Evidence }
  // Con dos aperturas manda la primera: ahí la línea aún no estaba encima.
  const first = runOpen({ ...base, commits: { [openLine]: 'o1', [open3Line]: 'o4' }, estadoAt: c => (c === 'o1' ? withoutIt : withIt) })
  assert.equal(first.length, 1)
  assert.match(first[0], /encima del marcador/)
  // Una apertura sin commitear puesta la primera no anula la regla.
  const fake = runOpen({ ...base, lines: [open3Line, openLine], allLines: [above, MARKER, open3Line, openLine], commits: { [openLine]: 'o1' }, estadoAt: () => withoutIt })
  assert.ok(fake.some(e => /encima del marcador/.test(e)), fake.join('\n'))
  // Si estado.md no se puede leer en ese commit, falla en cerrado.
  const unreadable = runOpen({ ...base, commits: { [openLine]: 'o1', [open3Line]: 'o4' }, estadoAt: () => null })
  assert.equal(unreadable.length, 1)
  assert.match(unreadable[0], /no se puede leer .*estado\.md/)
})

test('says how to fix evidence whose line is no longer recognised', () => {
  const orphan = '.coordinacion/evidencias/tareas/eeeeeee.json'
  const errors = run({ evidenceFiles: [TASK_JSON, orphan], addedEvidenceFiles: [TASK_JSON, orphan] })
  assert.match(errors[0], /config\.areas/)
})


test('end to end: moving the marker below the opening lines does not switch the strict rules off', t => {
  const { dir, git } = repo(t)
  assert.equal(script(dir, 'open-milestone', '--milestone', 'H1').status, 0)
  assert.equal(script(dir, 'close-milestone', '--milestone', 'H1').status, 0)
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', 'feat: code after the close')
  assert.equal(script(dir, 'evidence-check').status, 1)
  const file = path.join(dir, '.coordinacion/estado.md')
  const moved = fs.readFileSync(file, 'utf8').split('\n').filter(l => l.trim() !== MARKER)
  moved.splice(moved.findIndex(l => l.startsWith('## Por dónde continuar')), 0, MARKER)
  fs.writeFileSync(file, moved.join('\n'))
  git('add', '-A')
  git('commit', '-q', '-m', 'docs: tidy estado')
  const result = script(dir, 'evidence-check')
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /encima del marcador/)
})

test('end to end: a green check prints nothing to stderr, and invalid memory lines only warn', t => {
  const { dir } = repo(t)
  assert.equal(script(dir, 'open-milestone', '--milestone', 'H1').status, 0)
  const clean = script(dir, 'evidence-check')
  assert.equal(clean.status, 0, clean.stderr)
  assert.equal(clean.stderr, '')
  const memory = path.join(dir, '.git/cuadrilla/runs.jsonl')
  fs.mkdirSync(path.dirname(memory), { recursive: true })
  fs.writeFileSync(memory, '{"v":1,"id":"cortado\n')
  const warned = script(dir, 'evidence-check')
  assert.equal(warned.status, 0, warned.stderr)
  assert.match(warned.stderr, /1 línea.*runs\.jsonl/)
  assert.match(warned.stderr, /runs\.mjs status/)
})

test('end to end: moving a forged DONE above the first opening does not skip the screens recomputation', t => {
  const { dir, git } = repo(t)
  const coord = path.join(dir, '.coordinacion')
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ version: 1, cuadrillaVersion: '0.1.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null, quietCheck: 'true' }, e2eTriggers: ['apps/web/'] }))
  git('commit', '-q', '-am', 'chore: triggers')
  assert.equal(script(dir, 'open-milestone', '--milestone', 'H1').status, 0)
  git('checkout', '-q', '-b', 'task')
  fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'apps/web/a.tsx'), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', 'feat: screen')
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge: h1 app task b1 screen', 'task')
  // Un DONE hecho a mano con screens:false (task-done habría puesto true).
  const sha = git('rev-parse', 'HEAD').trim()
  const recordedAt = execFileSync('date', ['+%Y-%m-%d %H:%M'], { encoding: 'utf8' }).trim()
  const offset = execFileSync('date', ['+%z'], { encoding: 'utf8' }).trim()
  const file = `.coordinacion/evidencias/tareas/${sha.slice(0, 7)}.json`
  fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), JSON.stringify({ kind: 'task', task: 'APP TASK B1', sha, recordedAt, offset, screens: false, e2e: null }) + '\n')
  const estado = path.join(coord, 'estado.md')
  const line = `APP TASK B1 DONE ${recordedAt} ${sha.slice(0, 7)}`
  const insertAt = (text, at) => {
    const rows = text.split('\n').filter(l => l !== line)
    rows.splice(at(rows), 0, line)
    return rows.join('\n')
  }
  fs.writeFileSync(estado, insertAt(fs.readFileSync(estado, 'utf8'), rows => rows.findIndex(l => l.startsWith('## Por dónde continuar')) - 1))
  git('add', '-A')
  git('commit', '-q', '-m', 'docs: record app task b1 done')
  const forged = script(dir, 'evidence-check')
  assert.equal(forged.status, 1, forged.stdout + forged.stderr)
  assert.match(forged.stderr, /screens/)
  // La misma línea, justo debajo del marcador y encima de H1 ABIERTO.
  fs.writeFileSync(estado, insertAt(fs.readFileSync(estado, 'utf8'), rows => rows.indexOf(MARKER) + 1))
  git('commit', '-q', '-am', 'docs: tidy estado')
  const moved = script(dir, 'evidence-check')
  assert.equal(moved.status, 1, moved.stdout + moved.stderr)
  assert.match(moved.stderr, /screens/)
})

const memRun = (id, over = {}) => ({ v: 1, id, at: '2026-11-11T11:00:00.000Z', kind: 'check', command: 'c', sha: SHA, code: `code-of-${SHA}`, branch: 'main', dirty: false, ok: true, failures: [], unidentified: [], ...over })
const goodMemory = () => [memRun('c1'), memRun('e1', { kind: 'e2e', command: 'e' }), memRun('s1', { kind: 'stress', command: 's' }), memRun('s2', { kind: 'stress', command: 's' })]
const strictClose = (over = {}) => runClose([openLine, milestoneLine], { evidence: { [MILESTONE_JSON]: v2Close() }, records: goodMemory(), ...over })

test('clocks of a close: each runId must be a green clean clock run of the configured command and clock', () => {
  const clocks = [{ at: '2026-12-14T05:30:00+01:00', tz: 'Europe/Madrid', runId: 'k1' }]
  const withClock = { ...config, closing: { ...config.closing, adverseClock: { command: 'c', clocks: [{ at: clocks[0].at, tz: clocks[0].tz }] } } }
  const close = (records, over = {}) => strictClose({ cfg: withClock, configAt: () => withClock, records, evidence: { [MILESTONE_JSON]: v2Close({ clocks, ...over }) } })
  const clockRun = over => memRun('k1', { kind: 'clock', command: 'c', clock: { at: clocks[0].at, tz: clocks[0].tz }, ...over })
  assert.deepEqual(close([...goodMemory(), clockRun()]), [])
  assert.match(close(goodMemory())[0], /k1/)
  for (const over of [{ ok: false }, { kind: 'check' }, { code: 'otro' }, { dirty: true }, { command: 'other' }, { clock: { at: clocks[0].at, tz: 'UTC' } }, { clock: { at: '2026-01-01T00:00:00Z', tz: clocks[0].tz } }]) {
    assert.match(close([...goodMemory(), clockRun(over)])[0], /k1/, JSON.stringify(over))
  }
  // The config of the close commit has adverseClock but the evidence has no clocks; without it in the config, none is needed.
  assert.match(strictClose({ cfg: withClock, configAt: () => withClock })[0], /adverseClock/)
  assert.deepEqual(strictClose({}), [])
})

test('rejects a hand-written close after the first opening', () => {
  const v1 = runClose([openLine, milestoneLine], { evidence: { [MILESTONE_JSON]: milestoneEvidence() } })
  assert.equal(v1.length, 1)
  assert.match(v1[0], /sin evidencia v2/)
  // v2 sin ABIERTO del mismo hito antes (solo hay otro hito abierto).
  const noOpen = runClose([open3Line, milestoneLine], { evidence: { ...open3Evidence, [MILESTONE_JSON]: v2Close() }, records: goodMemory() })
  assert.equal(noOpen.length, 1)
  assert.match(noOpen[0], /sin apertura/)
  // v2 con un `code` que no es el del commit.
  assert.match(strictClose({ evidence: { [MILESTONE_JSON]: v2Close({ code: 'otro' }) } })[0], /code de la evidencia/)
  // v2 que cita una ejecución que no está en una memoria con registros anteriores al cierre.
  const missing = strictClose({ evidence: { [MILESTONE_JSON]: v2Close({ check: { exitCode: 0, seconds: 1, runId: 'nope' } }) } })
  assert.equal(missing.length, 1)
  assert.match(missing[0], /el cierre cita la ejecución nope, que no está en la memoria así/)
  // v2 que dice más verdes de los que da la memoria, y uno con un rojo por repetir y `repeats: []`.
  const inflated = strictClose({ evidence: { [MILESTONE_JSON]: v2Close({ runs: { green: 9, minGreen: 3, explained: [], repeats: [] } }) } })
  assert.match(inflated[0], /no cuadra con la memoria/)
  const red = memRun('red', { at: '2026-11-11T11:00:10.000Z', code: 'otro', ok: false, failures: ['node:t.test.mjs'] })
  const owed = strictClose({ records: [red, ...goodMemory()] })
  assert.match(owed[0], /no cuadra con la memoria/)
  // El corte es `closedAt` (11:00:30 UTC), no el minuto de la línea: lo anterior cuenta y lo posterior no.
  assert.deepEqual(strictClose({ records: goodMemory().map(r => ({ ...r, at: '2026-11-11T11:00:29.000Z' })) }), [])
  const late = goodMemory().map(r => ({ ...r, at: r.id === 's2' ? '2026-11-11T11:00:31.000Z' : '2026-11-11T11:00:29.000Z' }))
  assert.match(strictClose({ records: late }).join('\n'), /s2/)
  // Un rojo posterior a closedAt, aunque sea del mismo minuto, no es cosa del cierre.
  const afterClose = memRun('after', { at: '2026-11-11T11:00:45.000Z', code: `code-of-${SHA}`, ok: false, failures: ['node:t.test.mjs'] })
  assert.deepEqual(strictClose({ records: [...goodMemory(), afterClose] }).filter(e => /no cuadra con la memoria/.test(e)), [])
  // Un `offset` inválido es un error, no un cierre sin registros.
  const badOffset = strictClose({ evidence: { [MILESTONE_JSON]: v2Close({ offset: 'zzzz' }) } })
  assert.ok(badOffset.length >= 1)
  assert.match(badOffset.join('\n'), /offset/)
})

test('a strict close with an empty memory passes and the note is for stdout', () => {
  const { errors, notes } = strictClose({ records: [], withNotes: true })
  assert.deepEqual(errors, [])
  assert.equal(notes.length, 1)
  assert.match(notes[0], /memoria sin registros de antes de H2C CERRADO/)
  assert.deepEqual(strictClose({ withNotes: true }).notes, [])
})

test('checks minGreen against the config of the close\'s commit', () => {
  const strictConfig = { ...config, closing: { ...config.closing, minGreenRuns: 30 } }
  const asked = []
  const errors = strictClose({ configAt: c => (asked.push(c), strictConfig) })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /minGreen/)
  assert.ok(asked.includes('o2'))
  // El cuadrilla.json de hoy sube el mínimo, pero el del commit del cierre manda.
  assert.deepEqual(strictClose({ cfg: strictConfig, configAt: () => config }), [])
})

test('end to end: a close with a wiped memory only prints a note, and a forged v1 close is rejected', t => {
  const { dir, git } = repo(t)
  assert.equal(script(dir, 'open-milestone', '--milestone', 'H1').status, 0)
  const closed = script(dir, 'close-milestone', '--milestone', 'H1')
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  const checked = script(dir, 'evidence-check')
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  assert.doesNotMatch(checked.stdout, /memoria sin registros/)
  fs.rmSync(path.join(dir, '.git/cuadrilla'), { recursive: true, force: true })
  const wiped = script(dir, 'evidence-check')
  assert.equal(wiped.status, 0, wiped.stdout + wiped.stderr)
  assert.match(wiped.stdout, /memoria sin registros de antes de H1 CERRADO/)
  // Una evidencia v1 de ese cierre, reescrita y commiteada, ya no pasa (además de «modificada después del commit»).
  const file = fs.readdirSync(path.join(dir, '.coordinacion/evidencias')).find(f => /^H1-[0-9a-f]{7}\.json$/.test(f))
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, '.coordinacion/evidencias', file), 'utf8'))
  delete evidence.v
  fs.writeFileSync(path.join(dir, '.coordinacion/evidencias', file), JSON.stringify(evidence) + '\n')
  git('commit', '-q', '-am', 'docs: forge')
  const forged = script(dir, 'evidence-check')
  assert.equal(forged.status, 1, forged.stdout + forged.stderr)
  assert.match(forged.stderr, /modificada después del commit/)
  assert.match(forged.stderr, /sin evidencia v2/)
})

test('end to end: a red written right after a close can be explained and evidence-check goes green', t => {
  const { dir } = repo(t)
  assert.equal(script(dir, 'open-milestone', '--milestone', 'H1').status, 0)
  const closed = script(dir, 'close-milestone', '--milestone', 'H1')
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  assert.equal(script(dir, 'evidence-check').status, 0)
  // Un rojo segundos después, sobre el código del cierre (en el mismo minuto que la línea).
  const memory = path.join(dir, '.git/cuadrilla/runs.jsonl')
  const evidenceFile = fs.readdirSync(path.join(dir, '.coordinacion/evidencias')).find(f => /^H1-[0-9a-f]{7}\.json$/.test(f))
  const evidence = JSON.parse(fs.readFileSync(path.join(dir, '.coordinacion/evidencias', evidenceFile), 'utf8'))
  const red = { v: 1, id: 'late-red', at: new Date().toISOString(), kind: 'check', command: 'true', sha: evidence.sha, code: evidence.code, branch: 'main', dirty: false, ok: false, flaky: false, exitCode: 1, seconds: 0, failures: ['node:t.test.mjs'], unidentified: [] }
  fs.appendFileSync(memory, JSON.stringify(red) + '\n')
  const immediate = script(dir, 'evidence-check')
  assert.equal(immediate.status, 1, immediate.stdout + immediate.stderr)
  assert.match(immediate.stderr, /late-red/)
  assert.doesNotMatch(immediate.stderr, /no cuadra con la memoria/)
  const explained = script(dir, 'runs', 'explain', '--run', 'late-red', '--reason', 'fallo del entorno, ya repetido')
  assert.equal(explained.status, 0, explained.stdout + explained.stderr)
  const green = script(dir, 'evidence-check')
  assert.equal(green.status, 0, green.stdout + green.stderr)
})

// Escribe a mano, sobre el merge de HEAD, una línea DONE y su evidencia en su propio commit con el asunto del script
// (lo que haría task-done, pero con la evidencia que la prueba quiera). `at(rows)` dice dónde va la línea.
function writeDone(dir, git, { task, screens, e2e = null, at = rows => rows.findIndex(l => l.startsWith('## Por dónde continuar')) - 1 }) {
  const sha = git('rev-parse', 'HEAD').trim()
  const recordedAt = execFileSync('date', ['+%Y-%m-%d %H:%M'], { encoding: 'utf8' }).trim()
  const offset = execFileSync('date', ['+%z'], { encoding: 'utf8' }).trim()
  const file = `.coordinacion/evidencias/tareas/${sha.slice(0, 7)}.json`
  fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), JSON.stringify({ kind: 'task', task, sha, recordedAt, offset, screens, e2e }) + '\n')
  const estado = path.join(dir, '.coordinacion/estado.md')
  const rows = fs.readFileSync(estado, 'utf8').split('\n')
  rows.splice(at(rows), 0, `${task} DONE ${recordedAt} ${sha.slice(0, 7)}`)
  fs.writeFileSync(estado, rows.join('\n'))
  git('add', '-A')
  git('commit', '-q', '-m', COMMIT_SUBJECT.task(task))
}

function writeConfig(dir, git, { e2e = null, e2eTriggers = ['apps/web/'] } = {}) {
  fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify({ version: 1, cuadrillaVersion: '0.1.0', areas: ['APP'], commands: { check: 'true', e2e, stress: null, quietCheck: 'true' }, e2eTriggers }))
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: config')
}

// Una rama de tarea con un fichero de pantalla, mergeada con --no-ff en la rama actual.
function mergeScreenTask(dir, git, branch, name) {
  const current = git('symbolic-ref', '--short', 'HEAD').trim()
  git('checkout', '-q', '-b', branch)
  fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'apps/web', name), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', `feat: ${name}`)
  git('checkout', '-q', current)
  git('merge', '-q', '--no-ff', '-m', `merge: ${branch}`, branch)
}

test('end to end: DONE lines of parallel task branches merged before the first opening are not recomputed', t => {
  // La forma de H2C B5 y B1 de Tavertti: dos ramas de tarea paralelas, cada una mergeada con --no-ff y seguida de su
  // DONE; la segunda trae main antes de mergearse. Su screens (false) no coincide con el recálculo (true).
  const { dir, git } = repo(t)
  writeConfig(dir, git)
  git('branch', 'b1')
  mergeScreenTask(dir, git, 'b5', 'a.tsx')
  writeDone(dir, git, { task: 'APP TASK B5', screens: false })
  git('checkout', '-q', 'b1')
  fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'apps/web/b.tsx'), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', 'feat: b.tsx')
  git('merge', '-q', '--no-ff', '-m', 'merge: main into b1', 'main')
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge: b1', 'b1')
  writeDone(dir, git, { task: 'APP TASK B1', screens: false })
  const opened = script(dir, 'open-milestone', '--milestone', 'H1')
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)
  const checked = script(dir, 'evidence-check')
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
})

test('end to end: a forged DONE from a branch cut before the first opening and merged after it is recomputed', t => {
  const { dir, git } = repo(t)
  writeConfig(dir, git)
  git('branch', 'feature')
  assert.equal(script(dir, 'open-milestone', '--milestone', 'H1').status, 0)
  git('checkout', '-q', 'feature')
  mergeScreenTask(dir, git, 'task', 'a.tsx')
  // Al final de estado.md (debajo del marcador) para que el merge con la apertura no tenga conflicto.
  writeDone(dir, git, { task: 'APP TASK B1', screens: false, at: rows => rows.length - 1 })
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge: feature', 'feature')
  const forged = script(dir, 'evidence-check')
  assert.equal(forged.status, 1, forged.stdout + forged.stderr)
  assert.match(forged.stderr, /screens de la evidencia \(false\) no coincide con el merge \(true\)/)
})

// Un pendiente de H0 se valida con el cuadrilla.json del commit de su línea, no con el de hoy.
test('checks an H0 pending result against the config of the line’s commit', () => {
  const evidence = { [MILESTONE_JSON]: milestoneEvidence({ e2e: { pending: 'H0' }, stress: { pending: 'H0' } }) }
  const asked = []
  const thenNull = c => (asked.push(c), nullConfig)
  assert.deepEqual(run({ lines: [pendingLine], evidence, info: milestoneInfo, cfg: config, configAt: thenNull }), [])
  assert.deepEqual(asked, [COMMIT])
  // Sin cuadrilla.json válido en ese commit, el pendiente vale.
  assert.deepEqual(run({ lines: [pendingLine], evidence, info: milestoneInfo, cfg: config, configAt: () => null }), [])
  // Configurado ya en el commit de la línea: en rojo aunque hoy esté a null.
  assert.equal(run({ lines: [pendingLine], evidence, info: milestoneInfo, cfg: nullConfig, configAt: () => config }).length, 1)
  // Una línea sin commitear (la que el script va a commitear) usa la configuración de hoy.
  const dirty = [ESTADO, MILESTONE_JSON]
  assert.equal(run({ lines: [pendingLine], evidence, cfg: config, commit: null, dirty, configAt: () => nullConfig }).length, 1)
  assert.deepEqual(run({ lines: [pendingLine], evidence, cfg: nullConfig, commit: null, dirty, configAt: () => assert.fail('no debe llamarse') }), [])
  // También en un DONE.
  const done = { [TASK_JSON]: taskEvidence({ screens: true, e2e: { pending: 'H0' } }) }
  assert.deepEqual(run({ evidence: done, cfg: config, configAt: () => nullConfig }), [])
  assert.equal(run({ evidence: done, cfg: nullConfig, configAt: () => config }).length, 1)
})

test('end to end: an H0 pending e2e written while the command was null stays valid after it is configured', t => {
  const { dir, git } = repo(t)
  writeConfig(dir, git)
  mergeScreenTask(dir, git, 'task', 'a.tsx')
  writeDone(dir, git, { task: 'APP TASK B1', screens: true, e2e: { pending: 'H0' } })
  assert.equal(script(dir, 'evidence-check').status, 0)
  writeConfig(dir, git, { e2e: 'true' })
  const checked = script(dir, 'evidence-check')
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
})

test('end to end: an H0 pending e2e written while the command was configured is rejected', t => {
  const { dir, git } = repo(t)
  writeConfig(dir, git, { e2e: 'true' })
  mergeScreenTask(dir, git, 'task', 'a.tsx')
  writeDone(dir, git, { task: 'APP TASK B1', screens: true, e2e: { pending: 'H0' } })
  const checked = script(dir, 'evidence-check')
  assert.equal(checked.status, 1, checked.stdout + checked.stderr)
  assert.match(checked.stderr, /su e2e no está en verde ni pendiente/)
})

test('end to end: an H0 pending e2e whose commit has no cuadrilla.json stays valid', t => {
  const { dir, git } = repo(t)
  git('rm', '-q', '.coordinacion/cuadrilla.json')
  git('commit', '-q', '-m', 'chore: no config yet')
  mergeScreenTask(dir, git, 'task', 'a.tsx')
  writeDone(dir, git, { task: 'APP TASK B1', screens: true, e2e: { pending: 'H0' } })
  writeConfig(dir, git, { e2e: 'true' })
  const checked = script(dir, 'evidence-check')
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
})
