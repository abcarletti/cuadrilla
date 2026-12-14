// Tests of registry.mjs: where the executor registry lives, how it is read and written, and how `detect` merges.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { configDir, emptyRegistry, loadRegistry, mergeDetected, readHistory, registryPath, saveRegistry, validateRegistry } from './registry.mjs'

test('configDir: CUADRILLA_CONFIG_DIR first, then XDG_CONFIG_HOME, then ~/.config', () => {
  assert.equal(configDir({ CUADRILLA_CONFIG_DIR: '/t/c', XDG_CONFIG_HOME: '/x' }, '/home/u'), '/t/c')
  assert.equal(configDir({ XDG_CONFIG_HOME: '/x' }, '/home/u'), '/x/cuadrilla')
  assert.equal(configDir({}, '/home/u'), '/home/u/.config/cuadrilla')
  assert.equal(registryPath({ CUADRILLA_CONFIG_DIR: '/t/c' }), '/t/c/executors.json')
})

test('loadRegistry gives an empty registry when the file is missing, and saveRegistry round-trips', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-reg-'))
  try {
    const file = path.join(dir, 'nested', 'executors.json')
    assert.deepEqual(loadRegistry(file), emptyRegistry())
    const reg = { version: 1, executors: { a: { command: 'a {brief}', billing: 'free', provider: 'x', levels: { light: 'm' }, status: 'verified' } } }
    saveRegistry(file, reg)
    assert.deepEqual(loadRegistry(file), reg)
    fs.writeFileSync(file, '{oops')
    assert.throws(() => loadRegistry(file), /executors\.json/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('validateRegistry rejects wrong shapes', () => {
  assert.throws(() => validateRegistry({ version: 2, executors: {} }), /version/)
  assert.throws(() => validateRegistry({ version: 1, executors: [] }), /executors/)
  assert.throws(() => validateRegistry({ version: 1, executors: { a: { billing: 'gratis' } } }), /billing/)
  assert.throws(() => validateRegistry({ version: 1, executors: { a: { billing: 'free', levels: { huge: 'm' } } } }), /levels/)
  assert.doesNotThrow(() => validateRegistry({ version: 1, executors: { a: { command: 'a', billing: 'free', provider: 'x', levels: { light: 'm' } } } }))
})

const proposal = () => ({
  a: { command: 'a --model {model} "{brief}"', billing: 'free', provider: 'x', levels: { light: 'a-l', medium: 'a-m' }, features: [], status: 'verified', maxParallel: 3 },
})

test('a first detect creates the entries with their detected copy', () => {
  const { registry, changes } = mergeDetected(emptyRegistry(), proposal(), { exists: () => true })
  const a = registry.executors.a
  assert.deepEqual(a.levels, { light: 'a-l', medium: 'a-m' })
  assert.deepEqual(a.detected.levels, { light: 'a-l', medium: 'a-m' })
  assert.equal(a.detected.command, a.command)
  assert.ok(changes.some(line => line.startsWith('+ a')))
})

test('a key touched by the owner is never overwritten; an untouched one follows detect', () => {
  const first = mergeDetected(emptyRegistry(), proposal(), { exists: () => true }).registry
  first.executors.a.levels = { light: 'mine', medium: 'a-m' }
  const next = proposal()
  next.a.levels = { light: 'a-l2', medium: 'a-m2' }
  next.a.command = 'a2 --model {model} "{brief}"'
  const { registry, changes } = mergeDetected(first, next, { exists: () => true })
  assert.deepEqual(registry.executors.a.levels, { light: 'mine', medium: 'a-m' }, 'touched levels kept')
  assert.equal(registry.executors.a.command, 'a2 --model {model} "{brief}"', 'untouched command follows detect')
  assert.deepEqual(registry.executors.a.detected.levels, { light: 'a-l2', medium: 'a-m2' })
  assert.ok(changes.some(line => /a\.levels/.test(line) && /kept/.test(line)))
  // A third pass still respects the owner value.
  const third = mergeDetected(registry, next, { exists: () => true }).registry
  assert.deepEqual(third.executors.a.levels, { light: 'mine', medium: 'a-m' })
})

test('a top-level key the owner deleted comes back on the next detect', () => {
  const first = mergeDetected(emptyRegistry(), proposal(), { exists: () => true }).registry
  delete first.executors.a.maxParallel
  const next = mergeDetected(first, proposal(), { exists: () => true }).registry
  assert.equal(next.executors.a.maxParallel, 3)
})

test('an executor whose binary is gone is marked missing, not deleted, and comes back when found', () => {
  const first = mergeDetected(emptyRegistry(), proposal(), { exists: () => true }).registry
  const gone = mergeDetected(first, {}, { exists: () => false })
  assert.equal(gone.registry.executors.a.missing, true)
  assert.deepEqual(gone.registry.executors.a.levels, first.executors.a.levels)
  assert.ok(gone.changes.some(line => /a/.test(line) && /missing/.test(line)))
  const back = mergeDetected(gone.registry, proposal(), { exists: () => true }).registry
  assert.equal(back.executors.a.missing, undefined)
})

test('an executor written by hand (no detected) keeps its keys and is missing only if its binary is gone', () => {
  const reg = { version: 1, executors: { mine: { command: 'mybin --x "{brief}"', billing: 'metered', provider: 'z', levels: { medium: 'm' }, status: 'verified' } } }
  const kept = mergeDetected(reg, {}, { exists: bin => bin === 'mybin' }).registry
  assert.equal(kept.executors.mine.missing, undefined)
  assert.deepEqual(kept.executors.mine, reg.executors.mine)
  const gone = mergeDetected(reg, {}, { exists: () => false }).registry
  assert.equal(gone.executors.mine.missing, true)
  // A hand entry with the same id as a proposal keeps every key it has.
  const clash = { version: 1, executors: { a: { command: 'mine', billing: 'metered', provider: 'z', levels: { medium: 'm' } } } }
  const merged = mergeDetected(clash, proposal(), { exists: () => true }).registry.executors.a
  assert.equal(merged.command, 'mine')
  assert.equal(merged.billing, 'metered')
  assert.equal(merged.maxParallel, 3, 'missing keys are filled')
})

test('the binary of a hand entry skips variable assignments and env, as the opencode worker prefix needs', () => {
  const command = `OPENCODE_DISABLE_PROJECT_CONFIG=1 OPENCODE_CONFIG_CONTENT="$(cat '{main}/x.json' 2>/dev/null || echo '{"permission":"deny"}')" opencode --model a/{model}`
  const asked = []
  const reg = { version: 1, executors: { mine: { command }, other: { command: 'env FOO=1 /opt/bin/mybin --x' } } }
  const merged = mergeDetected(reg, {}, { exists: bin => { asked.push(bin); return true } }).registry
  assert.deepEqual(asked.sort(), ['mybin', 'opencode'])
  assert.equal(merged.executors.mine.missing, undefined)
})

test('mergeDetected does not mutate its input', () => {
  const first = mergeDetected(emptyRegistry(), proposal(), { exists: () => true }).registry
  const copy = structuredClone(first)
  mergeDetected(first, {}, { exists: () => false })
  assert.deepEqual(first, copy)
})

test('readHistory reads the JSON lines and skips blank lines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-hist-'))
  try {
    const file = path.join(dir, 'asignaciones.jsonl')
    assert.deepEqual(readHistory(file), [])
    fs.writeFileSync(file, '{"task":"T1"}\n\n{"task":"T2"}\n')
    assert.deepEqual(readHistory(file).map(l => l.task), ['T1', 'T2'])
    fs.writeFileSync(file, '{"task":"T1"}\nnope\n')
    assert.throws(() => readHistory(file), /line 2/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
