// Tests for version.mjs: the three manifests must carry one version.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readVersions } from './version.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'version.mjs')

function fixture(t, versions = ['1.0.0-alpha.1', '1.0.0-alpha.1', '1.0.0-alpha.1']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-version-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, '.claude-plugin'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', version: versions[0] }))
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'x', version: versions[1] }))
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'x', plugins: [{ name: 'x', version: versions[2] }] }))
  return dir
}

const run = (dir, ...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, CUADRILLA_ROOT: dir } })

test('readVersions maps each manifest to its version', t => {
  assert.deepEqual(readVersions(fixture(t)), {
    'package.json': '1.0.0-alpha.1',
    '.claude-plugin/plugin.json': '1.0.0-alpha.1',
    '.claude-plugin/marketplace.json': '1.0.0-alpha.1',
  })
})

test('version prints the common version and exits 0', t => {
  const r = run(fixture(t))
  assert.equal(r.status, 0)
  assert.equal(r.stdout.trim(), '1.0.0-alpha.1')
})

test('version exits 1 naming the file that differs', t => {
  const r = run(fixture(t, ['1.0.0-alpha.1', '1.0.0-alpha.1', '0.6.0']))
  assert.equal(r.status, 1)
  assert.match(r.stderr, /marketplace\.json/)
})

test('version set writes all three manifests', t => {
  const dir = fixture(t, ['0.1.0', '0.2.0', '0.3.0'])
  const r = run(dir, 'set', '1.2.3')
  assert.equal(r.status, 0)
  assert.deepEqual(new Set(Object.values(readVersions(dir))), new Set(['1.2.3']))
})

test('version set rejects a non-semver argument with exit 2', t => {
  const r = run(fixture(t), 'set', 'nope')
  assert.equal(r.status, 2)
})

test('version exits 2 with a clear message when a manifest is missing or broken', t => {
  const dir = fixture(t)
  fs.rmSync(path.join(dir, '.claude-plugin', 'plugin.json'))
  const missing = run(dir)
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /plugin\.json/)
  assert.doesNotMatch(missing.stderr, /at .*\.mjs/)
  const dir2 = fixture(t)
  fs.writeFileSync(path.join(dir2, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'x' }))
  const broken = run(dir2)
  assert.equal(broken.status, 2)
  assert.match(broken.stderr, /marketplace\.json/)
  assert.equal(run(dir2, 'set', '1.2.3').status, 2)
})
