// Tests for lib/install-plan.mjs: what the installer copies, removes and adds, and how it spots hand-edited files.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import {
  GITIGNORE_ENTRIES,
  HASHES_0_6_0,
  INSTALL_ONLY,
  REMOVED_SINCE,
  addGitignoreEntries,
  addMissingKeys,
  compareVersions,
  installableScripts,
  isTouched,
  removedSince,
  sha256,
} from './install-plan.mjs'

const scriptsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = path.dirname(scriptsDir)

test('installableScripts lists every script and lib minus tests and INSTALL_ONLY', () => {
  const files = installableScripts(scriptsDir)
  assert.ok(files.includes('run-with-deadline.mjs'))
  assert.ok(files.includes('task-close.mjs'))
  assert.ok(files.includes('executors.mjs'))
  assert.ok(files.includes('lib/lock.mjs'))
  assert.ok(files.includes('lib/executors-known.mjs'))
  // installer-commit.mjs judges AGENTS.md and opencode.json in the project with these two (D11).
  assert.ok(files.includes('lib/agents-md.mjs'))
  assert.ok(files.includes('lib/opencode.mjs'))
  for (const file of INSTALL_ONLY) assert.ok(!files.includes(file), file)
  assert.ok(!files.includes('lib/test-git-env.mjs'))
  assert.ok(files.every(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs')))
  assert.deepEqual(files, [...files].sort())
})

test('INSTALL_ONLY is the list of decision D3, plus the adapter installer (D18) and the uninstaller', () => {
  assert.deepEqual([...INSTALL_ONLY].sort(), ['adapter-install.mjs', 'doctor.mjs', 'install.mjs', 'lib/claude-code.mjs', 'lib/hooks.mjs', 'lib/install-plan.mjs', 'uninstall.mjs', 'version.mjs'])
})

test('every relative import of an installed script resolves to another installed script', () => {
  const files = new Set(installableScripts(scriptsDir))
  for (const file of files) {
    const text = fs.readFileSync(path.join(scriptsDir, file), 'utf8')
    for (const [, spec] of text.matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+)'/g)) {
      const target = path.relative(scriptsDir, path.resolve(scriptsDir, path.dirname(file), spec))
      assert.ok(files.has(target), `${file} imports ${spec}, which is not installed`)
    }
  }
})

test('REMOVED_SINCE removes preflight.mjs when coming from before 1.0.0', () => {
  assert.deepEqual(REMOVED_SINCE, { '1.0.0': ['preflight.mjs'] })
  assert.deepEqual(removedSince('0.6.0'), ['preflight.mjs'])
  assert.deepEqual(removedSince('1.0.0'), [])
  assert.deepEqual(removedSince('1.2.0'), [])
})

test('compareVersions orders semver with prereleases before their release', () => {
  assert.equal(compareVersions('0.6.0', '1.0.0-alpha.1'), -1)
  assert.equal(compareVersions('1.0.0-alpha.1', '1.0.0'), -1)
  assert.equal(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.10'), -1)
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
  assert.equal(compareVersions('1.10.0', '1.9.3'), 1)
})

test('HASHES_0_6_0 is the sha256 of each script 0.6.0 installed (commit 8bb8007)', t => {
  const has = spawnSync('git', ['cat-file', '-e', '8bb8007^{commit}'], { cwd: root }).status === 0
  if (!has) return t.skip('commit 8bb8007 is not in this clone (shallow?)')
  const listed = spawnSync('git', ['ls-tree', '-r', '--name-only', '8bb8007', 'scripts'], { cwd: root, encoding: 'utf8' }).stdout
  const expected = {}
  for (const file of listed.split('\n').filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs') && f !== 'scripts/preflight.mjs')) {
    expected[file.slice('scripts/'.length)] = sha256(spawnSync('git', ['show', `8bb8007:${file}`], { cwd: root }).stdout)
  }
  assert.deepEqual(HASHES_0_6_0, expected)
})

test('isTouched compares with the previous lock, or with HASHES_0_6_0 without a lock', () => {
  const run = HASHES_0_6_0['run.mjs']
  assert.equal(isTouched('run.mjs', run, null), false)
  assert.equal(isTouched('run.mjs', 'f'.repeat(64), null), true)
  assert.equal(isTouched('unknown.mjs', run, null), true)
  const lock = { version: '1.0.0-alpha.1', files: { '.coordinacion/scripts/run.mjs': 'a'.repeat(64) } }
  assert.equal(isTouched('run.mjs', 'a'.repeat(64), lock), false)
  assert.equal(isTouched('run.mjs', run, lock), true)
  assert.equal(isTouched('other.mjs', 'a'.repeat(64), lock), true)
})

test('addMissingKeys adds only the missing keys at the end of their object and sets cuadrillaVersion', () => {
  const config = {
    version: 1,
    cuadrillaVersion: '0.6.0',
    areas: ['APP'],
    commands: { check: 'make check', e2e: null, stress: 'make stress' },
    closing: { minGreenRuns: 21 },
    heartbeat: { everyMinutes: 5 },
  }
  const before = structuredClone(config)
  const { config: out, added, changed } = addMissingKeys(config, '1.0.0-alpha.1')
  assert.deepEqual(config, before, 'the input is not mutated')
  assert.equal(changed, true)
  assert.deepEqual(added, ['language', 'limits', 'executors', 'commands.quietCheck', 'commands.cleanCheck', 'commands.e2eTask', 'commands.worktreeSetup', 'closing.quietPatterns', 'closing.repeatLoad', 'closing.adverseClock', 'closing.minGreenChecks', 'closing.maxLoad'])
  assert.deepEqual(Object.keys(out), ['version', 'cuadrillaVersion', 'areas', 'commands', 'closing', 'heartbeat', 'language', 'limits', 'executors'])
  assert.deepEqual(Object.keys(out.commands), ['check', 'e2e', 'stress', 'quietCheck', 'cleanCheck', 'e2eTask', 'worktreeSetup'])
  assert.equal(out.cuadrillaVersion, '1.0.0-alpha.1')
  assert.equal(out.language, 'es')
  assert.deepEqual(out.limits, { reviewRounds: 3, attempts: 2 })
  assert.deepEqual(out.executors, { allowed: null, prefer: {} })
  assert.equal(out.commands.quietCheck, null)
  assert.deepEqual(out.closing, { minGreenRuns: 21, quietPatterns: [], repeatLoad: null, adverseClock: null, minGreenChecks: 3, maxLoad: 2 })
  assert.deepEqual(out.heartbeat, { everyMinutes: 5 })
})

test('addMissingKeys never changes an existing value and reports no change when nothing is missing', () => {
  const config = {
    version: 1,
    cuadrillaVersion: '1.0.0-alpha.1',
    language: 'en',
    commands: { check: 'x', quietCheck: 'q', cleanCheck: null, e2eTask: null, worktreeSetup: null },
    closing: { quietPatterns: ['vite'], repeatLoad: null, adverseClock: null, minGreenChecks: 5, maxLoad: null },
    limits: { reviewRounds: 5 },
    executors: { allowed: ['a'] },
  }
  const { config: out, added, changed } = addMissingKeys(config, '1.0.0-alpha.1')
  assert.deepEqual(out, config)
  assert.deepEqual(added, [])
  assert.equal(changed, false)
})

test('addMissingKeys leaves closing alone when the project has no closing object', () => {
  const { config: out, added } = addMissingKeys({ version: 1, cuadrillaVersion: '0.6.0', commands: { check: 'x' } }, '1.0.0')
  assert.equal(out.closing, undefined)
  assert.ok(!added.includes('closing.quietPatterns'))
})

test('addGitignoreEntries appends each machine-state entry once', () => {
  assert.deepEqual(GITIGNORE_ENTRIES, ['.coordinacion/asignaciones.jsonl', '.coordinacion/ATENCION.md', '.coordinacion/encargos/', '.cuadrilla/'])
  const first = addGitignoreEntries('node_modules')
  assert.equal(first.text, 'node_modules\n.coordinacion/asignaciones.jsonl\n.coordinacion/ATENCION.md\n.coordinacion/encargos/\n.cuadrilla/\n')
  assert.deepEqual(first.added, GITIGNORE_ENTRIES)
  const again = addGitignoreEntries(first.text)
  assert.equal(again.text, first.text)
  assert.deepEqual(again.added, [])
  const partial = addGitignoreEntries('.coordinacion/ATENCION.md\n')
  assert.deepEqual(partial.added, ['.coordinacion/asignaciones.jsonl', '.coordinacion/encargos/', '.cuadrilla/'])
  assert.equal(addGitignoreEntries('').text, `${GITIGNORE_ENTRIES.join('\n')}\n`)
})

test('addGitignoreEntries treats /x and x alike and skips what isIgnored already covers', () => {
  const slash = addGitignoreEntries('/.coordinacion/asignaciones.jsonl\n')
  assert.deepEqual(slash.added, ['.coordinacion/ATENCION.md', '.coordinacion/encargos/', '.cuadrilla/'])
  const probed = []
  const covered = addGitignoreEntries('.coordinacion/*.md\n', {
    isIgnored: probe => {
      probed.push(probe)
      return probe === '.coordinacion/ATENCION.md'
    },
  })
  assert.deepEqual(covered.added, ['.coordinacion/asignaciones.jsonl', '.coordinacion/encargos/', '.cuadrilla/'])
  assert.ok(probed.includes('.coordinacion/encargos/probe'), 'a folder entry is probed with a path inside it')
})
