// Pruebas de loadConfig: lectura y validación de .coordinacion/cuadrilla.json.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from './config.mjs'

const valid = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['BACKEND', 'FRONTEND'],
  commands: { check: 'make check', e2e: null, stress: null },
  e2eTriggers: ['apps/web/'],
}

function root(t, config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-config-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  if (config !== undefined) {
    fs.mkdirSync(path.join(dir, '.coordinacion'))
    fs.writeFileSync(path.join(dir, '.coordinacion', 'cuadrilla.json'), typeof config === 'string' ? config : JSON.stringify(config))
  }
  return dir
}

test('loadConfig reads a valid file and defaults baseBranch to main and keepBranches to []', t => {
  assert.deepEqual(loadConfig(root(t, valid)), { ...valid, baseBranch: 'main', keepBranches: [], tests: { expectedSkips: {} } })
})

test('loadConfig keeps baseBranch and keepBranches when present', t => {
  const config = { ...valid, baseBranch: 'develop', keepBranches: ['release', 'feat/*'] }
  assert.deepEqual(loadConfig(root(t, config)), { ...config, tests: { expectedSkips: {} } })
})

test('loadConfig without the file tells to run /cuadrilla:init', t => {
  assert.throws(() => loadConfig(root(t)), /falta \.coordinacion\/cuadrilla\.json: ejecuta \/cuadrilla:init/)
})

test('loadConfig rejects invalid JSON', t => {
  assert.throws(() => loadConfig(root(t, '{no')), /no es JSON válido/)
})

test('loadConfig rejects every invalid shape', t => {
  const bad = [
    { ...valid, version: 2 },
    { ...valid, cuadrillaVersion: 1 },
    { ...valid, areas: [] },
    { ...valid, areas: ['backend'] },
    { ...valid, areas: ['2D'] },
    { ...valid, areas: 'APP' },
    { ...valid, commands: { ...valid.commands, check: '' } },
    { ...valid, commands: { ...valid.commands, e2e: 3 } },
    { ...valid, commands: { check: 'x', e2e: null } },
    { ...valid, commands: undefined },
    { ...valid, e2eTriggers: 'apps/' },
    { ...valid, e2eTriggers: [1] },
    { ...valid, baseBranch: '' },
    { ...valid, baseBranch: 3 },
    { ...valid, baseBranch: 'dev elop' },
    { ...valid, baseBranch: 'feat/*' },
    { ...valid, keepBranches: 'feat/*' },
    { ...valid, keepBranches: [''] },
    { ...valid, keepBranches: [1] },
    { ...valid, keepBranches: ['*'] },
    { ...valid, keepBranches: ['feat/*/x'] },
    { ...valid, keepBranches: ['a b'] },
  ]
  for (const config of bad) assert.throws(() => loadConfig(root(t, config)), /cuadrilla\.json/, JSON.stringify(config))
})

test('loadConfig accepts string commands for e2e and stress', t => {
  const config = { ...valid, commands: { check: 'a', e2e: 'b', stress: 'c' } }
  assert.deepEqual(loadConfig(root(t, config)).commands, config.commands)
})

test('loadConfig defaults tests.expectedSkips and rejects a non-positive count', t => {
  assert.deepEqual(loadConfig(root(t, valid)).tests, { expectedSkips: {} })
  const kept = { ...valid, tests: { expectedSkips: { 'a.test.js': 2 } } }
  assert.deepEqual(loadConfig(root(t, kept)).tests, { expectedSkips: { 'a.test.js': 2 } })
  assert.deepEqual(loadConfig(root(t, { ...valid, tests: {} })).tests, { expectedSkips: {} })
  const bad = [
    { ...valid, tests: [] },
    { ...valid, tests: null },
    { ...valid, tests: { expectedSkips: [] } },
    { ...valid, tests: { expectedSkips: null } },
    { ...valid, tests: { expectedSkips: { 'a.test.js': 0 } } },
    { ...valid, tests: { expectedSkips: { 'a.test.js': -1 } } },
    { ...valid, tests: { expectedSkips: { 'a.test.js': 1.5 } } },
    { ...valid, tests: { expectedSkips: { 'a.test.js': '1' } } },
  ]
  for (const config of bad) assert.throws(() => loadConfig(root(t, config)), /tests/, JSON.stringify(config))
})
