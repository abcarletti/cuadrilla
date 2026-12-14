// Pruebas de skip-check.mjs: las funciones puras y el script sobre repositorios git temporales. El script se copia
// dentro de `.coordinacion/scripts/` como en un proyecto real.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { compareSkips, retryProblems, scanText, testKind, testKinds } from './skip-check.mjs'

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

test('scanText counts it.failing and test.failing as skips and test.fail.only as an only', () => {
  assert.deepEqual(scanText("it.failing('a', f)\ntest.failing('b', f)", 'js'), { skips: 2, only: 0 })
  assert.equal(scanText("test.fail.only('a', f)", 'js').only, 1)
})

test('scanText counts it.fails, test.fails and test.fail() as skips, but not assert.fail()', () => {
  assert.deepEqual(scanText("it.fails('a', f)\ntest.fails('b', f)\ntest.fail()\ntest.fail(true, 'why')", 'js'), { skips: 4, only: 0 })
  assert.deepEqual(scanText("assert.fail('x')\nt.fail()\nmyTest.fail()", 'js'), { skips: 0, only: 0 })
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

test('scanText counts Rust ignores, plain, with a reason and behind cfg_attr', () => {
  const text = '#[test]\n#[ignore]\nfn a() {}\n#[ignore = "slow"]\nfn b() {}\n# [ ignore ]\nfn c() {}\n#[cfg_attr(windows, ignore)]\nfn d() {}\nlet ignore = 1;\n'
  assert.deepEqual(scanText(text, 'rust'), { skips: 4, only: 0 })
})

test('testKind finds Rust files and the project\'s own kinds, which come first', () => {
  assert.equal(testKind('crates/core/src/scan.rs'), 'rust')
  const kinds = testKinds([{ files: '_test\\.py$', skip: ['@pytest\\.mark\\.skip'], only: ['@only'] }, { files: '\\.rs$', skip: ['SKIPME'] }])
  assert.equal(testKind('pkg/a_test.py', kinds), 'custom:0')
  assert.equal(testKind('src/lib.rs', kinds), 'custom:1')
  assert.deepEqual(scanText('@pytest.mark.skip\n@only\n', 'custom:0', kinds), { skips: 1, only: 1 })
  assert.deepEqual(scanText('#[ignore]\nSKIPME\n', 'custom:1', kinds), { skips: 1, only: 0 })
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

const PER_TEST = 'reintentos por prueba o por describe'
const perTest = code => retryProblems('src/a.test.ts', code)

test('rejects per-describe retries in Playwright (any key order, one or several lines)', () => {
  for (const code of [
    "test.describe.configure({ retries: 2 })",
    "describe.configure({ retries: 2 })",
    "test.describe.configure({ mode: 'parallel', retries: 2 })",
    "test.describe.configure({ retries: 2, mode: 'serial' })",
    "test.describe.configure({\n  mode: 'serial',\n  retries: process.env.CI ? 2 : 0,\n})",
    "test.describe.configure({ use: { locale: 'es' }, retries: 1 })",
  ]) {
    const problems = perTest(code)
    assert.equal(problems.length, 1, code)
    assert.match(problems[0], new RegExp(`^src/a\\.test\\.ts: ${PER_TEST}: esconden intermitentes \\(quítalos\\)$`), code)
  }
})

test('rejects test.info().retry and testInfo.retry in Playwright', () => {
  assert.equal(perTest("test('x', async ({ page }) => { if (test.info().retry > 0) await page.reload() })").length, 1)
  assert.equal(perTest("test('x', async ({ page }, testInfo) => { if (testInfo.retry) await page.reload() })").length, 1)
})

test('rejects a Vitest retry option as the second or third argument, with modifiers', () => {
  for (const code of [
    "it('x', { retry: 2 }, () => {})",
    "it('x', () => {}, { retry: 2 })",
    "test('x', { retry: 2 }, () => {})",
    "describe('x', { retry: 2 }, () => {})",
    "suite('x', { retry: 2 }, () => {})",
    "it.concurrent('x', { retry: 2 }, () => {})",
    "it.sequential('x', () => {}, { retry: 2 })",
    "it.skip('x', { retry: 2 }, () => {})",
    "describe.concurrent('x', { retry: 3 }, () => {})",
    "it.each([1, 2])('x %i', { retry: 2 }, () => {})",
    "it.each([[1, 2]])('x (%i)', () => {}, { retry: 2 })",
    "it.skipIf(isCI)('x', { retry: 2 }, () => {})",
    "it('x', { timeout: 1000, retry: process.env.CI ? 2 : 0 }, () => {})",
    "it('x', async () => {\n  await foo({ a: 1 }, 'b, c')\n}, {\n  retry: 2,\n})",
    "it('x', () => { const s = `a ${f(')')} b` }, { retry: 2 })",
    "it('x', () => { /* ) */ foo() // )\n}, { retry: 2 })",
    "it.each`a|b\n${1}|${2}`('x', { retry: 2 }, () => {})",
  ]) assert.equal(perTest(code).length, 1, code)
})

test('terminates on unclosed input without throwing', () => {
  assert.equal(perTest("it('x', f, { retry: 2 }").length, 1) // llamada sin cerrar
  assert.deepEqual(perTest("it('x, { retry: 2 }, f)"), []) // cadena sin cerrar
})

test('a test file without the word retry is not scanned and returns []', () => {
  assert.deepEqual(perTest("it('x', () => {})\ntest.describe.configure({ mode: 'serial' })"), [])
  const nasty = '// it (\n'.repeat(20000) + "it('a test (x', () => {})\n".repeat(5000)
  const start = Date.now()
  assert.deepEqual(perTest(nasty), [])
  assert.ok(Date.now() - start < 1000, 'no debe tardar')
})

test('rejects Vitest .retry(N)', () => {
  assert.equal(perTest("it.retry(2)('x', () => {})").length, 1)
  assert.equal(perTest("it('x', () => {}).retry(n)").length, 1)
})

test('one problem per file even with several uses', () => {
  assert.equal(perTest("it('a', { retry: 2 }, f)\ntest.describe.configure({ retries: 1 })\nit.retry(3)('b', f)").length, 1)
})

test('does not flag zero retries or retries that belong to something else', () => {
  for (const code of [
    "test.describe.configure({ retries: 0 })",
    "test.describe.configure({ mode: 'serial', retries: 0 })",
    "test.describe.configure({ mode: 'serial' })",
    "test.describe.configure({ timeout: 5000 })",
    "it('x', { retry: 0 }, () => {})",
    "it('x', () => {}, { retry: 0 })",
    "it.retry(0)('x', () => {})",
    "it('x', () => { const c = createClient({ retry: 3 }); c.get() })",
    "it('x', async () => { await fetchWithRetry(url, { retries: 2 }) })",
    "it('x', () => fetchWithRetry(url, { retries: 2 }))",
    "const c = createClient({ retry: 3 })\nit('x', () => { c.get() })",
    "it('retry: 3 in a title', () => {})",
    "it('x', { meta: { retry: 3 } }, () => {})",
    "test('x', async ({ page }, testInfo) => { console.log(testInfo.retryCount, testInfo.retrying) })",
    "test('x', async () => { const r = test.info().project.retries; log(testInfo.project.retries) })",
  ]) assert.deepEqual(perTest(code), [], code)
})

test('per-test retries are only looked for in JS/TS test files', () => {
  assert.deepEqual(retryProblems('src/a.ts', "it('x', { retry: 2 }, () => {})"), [])
  assert.deepEqual(retryProblems('a_test.go', "it('x', { retry: 2 }, () => {})"), [])
  assert.deepEqual(retryProblems('.coordinacion/scripts/a.test.mjs', "it('x', { retry: 2 }, () => {})"), [])
  assert.equal(retryProblems('e2e/__tests__/a.ts', "it('x', { retry: 2 }, () => {})").length, 1)
})

test('fails the script on per-test retries and names the file', t => {
  const { dir } = repo(t, { 'a.test.ts': "it('x', { retry: 2 }, () => {})\n", 'b.spec.ts': "test.describe.configure({ retries: 1 })\n", 'c.test.ts': "it('x', () => {})\n" })
  const r = runIn(dir)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /a\.test\.ts: reintentos por prueba o por describe/)
  assert.match(r.stdout, /b\.spec\.ts: reintentos por prueba o por describe/)
  assert.doesNotMatch(r.stdout, /c\.test\.ts/)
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

test('a Rust #[ignore] fails until it is listed', t => {
  const { dir } = repo(t, { 'crates/core/src/scan.rs': '#[test]\n#[ignore]\nfn slow() {}\n' })
  const r = runIn(dir)
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stdout, /crates\/core\/src\/scan\.rs/)
})

test('a repository with no test file it recognizes warns on every run, without failing', t => {
  const { dir } = repo(t, { 'main.py': 'print(1)\n' })
  const r = runIn(dir)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stderr, /warning: no test file recognized/)
  assert.match(r.stderr, /tests\.skipPatterns/)
  const printed = runIn(dir, '--print')
  assert.equal(printed.status, 0)
  assert.deepEqual(JSON.parse(printed.stdout), {})
  assert.match(printed.stderr, /no test file recognized/)
  const watched = runIn(repo(t, { 'a.test.js': "it('x', () => {})\n" }).dir)
  assert.doesNotMatch(watched.stderr, /no test file recognized/)
})

test('tests.skipPatterns teaches it another language', t => {
  const skipPatterns = [{ files: '(^|/)test_[^/]*\\.py$', skip: ['@pytest\\.mark\\.skip'] }]
  const { dir } = repo(t, { 'tests/test_a.py': '@pytest.mark.skip\ndef test_a(): pass\n' }, { tests: { skipPatterns } })
  const r = runIn(dir)
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stdout, /tests\/test_a\.py: 1 saltos/)
  const listed = repo(t, { 'tests/test_a.py': '@pytest.mark.skip\ndef test_a(): pass\n' }, { tests: { skipPatterns, expectedSkips: { 'tests/test_a.py': 1 } } })
  assert.equal(runIn(listed.dir).status, 0)
})

test('skip-check fails on an unlisted it.fails', t => {
  const { dir } = repo(t, { 'src/a.test.ts': "it.fails('known bug', () => {})\n" })
  const result = runIn(dir)
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stdout + result.stderr, /src\/a\.test\.ts/)
})
