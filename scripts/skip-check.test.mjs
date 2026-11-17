// Pruebas de skip-check.mjs: las funciones puras y el script sobre repositorios git temporales. El script se copia
// dentro de `.coordinacion/scripts/` como en un proyecto real.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { compareSkips, retryProblems, scanText, testKind } from './skip-check.mjs'

const scriptsDir = path.dirname(fileURLToPath(import.meta.url))
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
}

const config = {
  version: 1,
  cuadrillaVersion: '0.1.0',
  areas: ['APP'],
  commands: { check: 'echo checked', e2e: null, stress: null },
  e2eTriggers: [],
}

// Copia a `.coordinacion/scripts/` todos los `.mjs` de `scripts/` y `scripts/lib/` salvo los `*.test.mjs`.
function copyScripts(coord) {
  for (const [from, to] of [[scriptsDir, 'scripts'], [path.join(scriptsDir, 'lib'), path.join('scripts', 'lib')]]) {
    fs.mkdirSync(path.join(coord, to), { recursive: true })
    for (const f of fs.readdirSync(from)) {
      if (f.endsWith('.mjs') && !f.endsWith('.test.mjs')) fs.copyFileSync(path.join(from, f), path.join(coord, to, f))
    }
  }
}

function repo(t, files = {}, extra = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-skip-check-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv })
  git('init', '-q', '-b', 'main')
  const coord = path.join(dir, '.coordinacion')
  copyScripts(coord)
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ ...config, ...extra }))
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), text)
  }
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  return { dir, git }
}

const runIn = (dir, ...args) => spawnSync(process.execPath, [path.join(dir, '.coordinacion/scripts/skip-check.mjs'), ...args], { encoding: 'utf8', cwd: dir, env: gitEnv })

test('scanText counts every JS skip form and every only form', () => {
  const text = "it.skip('a')\ntest.fixme(c, 'b')\nxdescribe('c')\ntest('d', { skip: true }, f)\ndescribe.only('e')\nfit('f')\ntest('g', { only: true })"
  assert.deepEqual(scanText(text, 'js'), { skips: 4, only: 3 })
})

test('scanText counts the .each forms of only and skip', () => {
  assert.deepEqual(scanText("it.only.each([1])('a', f)\ndescribe.only.each`x`('a', f)\ntest.only.each([1])('a', f)", 'js'), { skips: 0, only: 3 })
  assert.deepEqual(scanText("it.skip.each([1])('a', f)\ndescribe.skip.each`x`('a', f)", 'js'), { skips: 2, only: 0 })
})

test('scanText ignores look-alike methods and data', () => {
  assert.deepEqual(scanText("map.fit(a)\nobj.xit(b)\nconst d = { only: ['a'] }", 'js'), { skips: 0, only: 0 })
})

test('scanText counts Go skips', () => {
  assert.deepEqual(scanText('t.Skip("x")\nt.Skipf("%s", m)\ntb.SkipNow()', 'go'), { skips: 3, only: 0 })
})

test('testKind classifies test files and ignores the copied guards', () => {
  assert.equal(testKind('apps/web/e2e/a.spec.ts'), 'js')
  assert.equal(testKind('src/__tests__/b.tsx'), 'js')
  assert.equal(testKind('internal/x/helpers.go'), 'go')
  assert.equal(testKind('src/a.ts'), null)
  assert.equal(testKind('.coordinacion/scripts/lib/runs.mjs'), null)
})

test('compareSkips reports new, missing and changed counts', () => {
  assert.equal(compareSkips({ 'a.test.js': 2, 'b.test.js': 1 }, { 'a.test.js': 1, 'c.test.js': 1 }).length, 3)
  assert.deepEqual(compareSkips({ 'a.test.js': 1 }, { 'a.test.js': 1 }), [])
})

test('rejects retries in runner configs', t => {
  assert.equal(retryProblems('apps/web/vite.config.ts', 'test: { retry: 2 }').length, 1)
  assert.equal(retryProblems('playwright.config.ts', 'retries: process.env.CI ? 2 : 0').length, 1)
  assert.deepEqual(retryProblems('playwright.config.ts', 'retries: 0'), [])
  assert.deepEqual(retryProblems('vitest.config.ts', 'test: { retry: 0 }'), [])
  assert.deepEqual(retryProblems('src/a.ts', 'retry: 3'), [])
  const { dir } = repo(t, { 'vitest.config.ts': 'export default { test: { retry: 1 } }\n' })
  const r = runIn(dir)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /reintentos activados/)
})

test('fails on an unexpected skip and passes once it is listed', t => {
  const { dir } = repo(t, { 'a.test.js': "it.skip('x', () => {})\n" })
  const r = runIn(dir)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /a\.test\.js/)
  const listed = repo(t, { 'a.test.js': "it.skip('x', () => {})\n" }, { tests: { expectedSkips: { 'a.test.js': 1 } } })
  const ok = runIn(listed.dir)
  assert.equal(ok.status, 0)
  assert.match(ok.stdout, /saltos: 1 en 1 fichero/)
})

test('fails on any only even if listed', t => {
  const { dir } = repo(t, { 'a.test.js': "describe.only('x', () => {})\n" }, { tests: { expectedSkips: { 'a.test.js': 1 } } })
  const r = runIn(dir)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /\.only/)
})

test('--print prints the current map as JSON', t => {
  const { dir } = repo(t, { 'a.test.js': "it.skip('x', () => {})\n", 'b.test.js': "it('y', () => {})\n" })
  const r = runIn(dir, '--print')
  assert.equal(r.status, 0)
  assert.deepEqual(JSON.parse(r.stdout), { 'a.test.js': 1 })
})

test('counts untracked test files and skips deleted ones', t => {
  const { dir } = repo(t, { 'gone.test.js': "it.skip('x', () => {})\n" })
  fs.writeFileSync(path.join(dir, 'b.test.js'), "it.skip('y', () => {})\n")
  fs.rmSync(path.join(dir, 'gone.test.js'))
  const r = runIn(dir, '--print')
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), { 'b.test.js': 1 })
})

test('--print still prints the map but exits 1 on an only', t => {
  const { dir } = repo(t, { 'a.test.js': "it.skip('x', () => {})\ndescribe.only('y', () => {})\n" })
  const r = runIn(dir, '--print')
  assert.equal(r.status, 1)
  assert.deepEqual(JSON.parse(r.stdout), { 'a.test.js': 1 })
  assert.match(r.stderr, /\.only/)
})

test('rejects an unknown argument with exit code 2', t => {
  const { dir } = repo(t)
  assert.equal(runIn(dir, '--nope').status, 2)
})

test('--print with retries in a runner config prints the map, exits 1 and reports on stderr', t => {
  const { dir } = repo(t, { 'a.test.js': "it.skip('x', () => {})\n", 'vitest.config.ts': 'export default { test: { retry: 1 } }\n' })
  const r = runIn(dir, '--print')
  assert.equal(r.status, 1)
  assert.deepEqual(JSON.parse(r.stdout), { 'a.test.js': 1 })
  assert.match(r.stderr, /reintentos activados/)
})

test('a clean runner config and a test file without skips pass', t => {
  const { dir } = repo(t, { 'playwright.config.ts': 'export default { retries: 0 }\n', 'a.test.js': "it('x', () => {})\n" })
  const r = runIn(dir)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /saltos: 0 en 0 fichero/)
})
