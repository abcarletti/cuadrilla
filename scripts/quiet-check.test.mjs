// Tests of quiet-check: the output of `ps` is simulated; no real process is looked at.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { findBusy } from './quiet-check.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'quiet-check.mjs')
// Format of `ps -axo pid=,ppid=,command=`: pid, ppid and command.
const IDLE = `
    1     0 /sbin/launchd
  200     1 /bin/zsh
  300   200 node scripts/quiet-check.mjs
`
const busy = (extra, self = 300, patterns = []) => findBusy(`${IDLE}${extra}\n`, self, patterns).map(p => p.pid)

test('finds the tools with their subcommand', () => {
  for (const [command, pid] of [
    ['go -C apps/api test ./...', 401],
    ['go test ./...', 402],
    ['go -C apps/api build ./...', 403],
    ['cargo test --release', 404],
    ['turbo run test', 405],
    ['node /x/node_modules/vite/bin/vite.js build', 406],
    ['pnpm test', 407],
    ['npm test', 408],
    ['/usr/local/bin/npm --silent test', 409],
  ]) assert.deepEqual(busy(`  ${pid} 1 ${command}`), [pid], command)
})

test('finds the fixed substrings of an argument', () => {
  for (const [command, pid] of [
    ['node /x/node_modules/vitest/vitest.mjs run', 411],
    ['node /x/node_modules/playwright/cli.js test --project=chromium', 412],
    ['node /x/node_modules/jest/bin/jest.js', 413],
    ['python -m pytest tests', 414],
    ['node scripts/run-with-deadline.mjs --lock e2e 1200 make e2e-run', 415],
    ['node --test scripts/', 416],
  ]) assert.deepEqual(busy(`  ${pid} 1 ${command}`), [pid], command)
})

test('does not flag the same tools with another subcommand', () => {
  for (const command of ['go mod tidy', 'cargo fmt', 'turbo prune', 'npm install', 'pnpm install', 'vite dev', 'go -C test mod tidy', 'node build.mjs']) {
    assert.deepEqual(busy(`  420 1 ${command}`), [], command)
  }
})

test('does not flag processes that only mention a tool or live under a path with its name', () => {
  for (const [command, pid] of [
    ['npm exec @playwright/mcp@latest', 440],
    ['node /Users/x/.npm/_npx/1/node_modules/.bin/playwright-mcp', 441],
    ['/Users/x/Library/Caches/ms-playwright/chromium_headless_shell-1/chrome-headless-shell --headless', 442],
    ['/Applications/Code.app/Contents/MacOS/Electron --ms-vitest-worker /Users/x/.vscode/extensions/vitest.explorer-1.2.0/dist/worker.js', 443],
    ['node /Users/x/majestic/app', 444],
    ['node /Users/x/projects/pytest-notes/server.js', 445],
    ['node server.js --test-reporter=spec', 446],
    ['vim notes-about-jest.md', 447],
  ]) assert.deepEqual(busy(`  ${pid} 1 ${command}`), [], command)
})

test('finds real runs through npx, pnpm exec, node_modules/.bin and node --test', () => {
  for (const [command, pid] of [
    ['npx playwright test', 450],
    ['pnpm exec playwright test --project=x', 451],
    ['node node_modules/.bin/vitest run', 452],
    ['node --test a.test.mjs', 453],
    ['node --experimental-vm-modules node_modules/jest/bin/jest.js', 454],
    ['python3 -m pytest -q', 455],
    ['/usr/bin/python3 /usr/local/bin/pytest', 456],
  ]) assert.deepEqual(busy(`  ${pid} 1 ${command}`), [pid], command)
})

test('closing.quietPatterns add substrings', () => {
  assert.deepEqual(busy('  430 1 node scripts/deploy-smoke.mjs'), [])
  assert.deepEqual(busy('  430 1 node scripts/deploy-smoke.mjs', 300, ['deploy-smoke.mjs']), [430])
})

test('a shell and quiet-check itself do not count', () => {
  assert.deepEqual(findBusy(IDLE, 999), [])
  assert.deepEqual(findBusy(IDLE, 300), [])
})

test('the selfPid and its parent do not count even if they match a pattern', () => {
  const ps = '  300 200 node scripts/run-with-deadline.mjs x\n  200 1 make turbo run test\n'
  assert.deepEqual(findBusy(ps, 300), [])
})

test('a `zsh -c` wrapper that only mentions a pattern in its text does not count', () => {
  assert.deepEqual(busy('  500 1 /bin/zsh -c make quiet-check; : vitest MARKER'), [])
  assert.deepEqual(busy('  501 1 -bash -c grep run-with-deadline.mjs log'), [])
  assert.deepEqual(busy('  502 1 sh -c exec sh -c vitest sh node'), [])
  assert.deepEqual(busy('  503 1 dash -c turbo run test'), [])
})

test('a far ancestor (grandparent) with a pattern in its line does not count', () => {
  const ps = [
    '  150 1 node scripts/run-with-deadline.mjs --lock merge 3600 make quiet-check',
    '  200 150 make quiet-check',
    '  300 200 node scripts/quiet-check.mjs',
    '  400 1 node /x/vitest/vitest.mjs run',
  ].join('\n')
  assert.deepEqual(findBusy(ps, 300).map(p => p.pid), [400])
})

const withPs = (t, text, config) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'quiet-check-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'ps.txt')
  fs.writeFileSync(file, text)
  if (config !== undefined) {
    fs.mkdirSync(path.join(dir, '.coordinacion'))
    fs.writeFileSync(path.join(dir, '.coordinacion/cuadrilla.json'), JSON.stringify(config))
  }
  return spawnSync('node', [script], { encoding: 'utf8', cwd: dir, env: { ...process.env, QUIET_CHECK_PS_FILE: file } })
}

test('as a program with an empty file it exits 0 with the message', t => {
  const r = withPs(t, '')
  assert.equal(r.status, 0)
  assert.match(r.stdout, /quiet-check: nobody else is working/)
})

test('as a program with work going on it exits 1, lists the process and ends with a next line', t => {
  const r = withPs(t, '  777 1 node /x/vitest/vitest.mjs run\n')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /work in progress/)
  assert.match(r.stderr, /777 node/)
  assert.match(r.stderr, /\nnext: /)
})

test('the quietPatterns of cuadrilla.json are read from the project', t => {
  const config = { version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null }, e2eTriggers: [], closing: { quietPatterns: ['deploy-smoke.mjs'] } }
  assert.equal(withPs(t, '  778 1 node scripts/deploy-smoke.mjs\n').status, 0)
  assert.equal(withPs(t, '  778 1 node scripts/deploy-smoke.mjs\n', config).status, 1)
})
