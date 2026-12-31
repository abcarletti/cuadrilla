// Pruebas de loadConfig: lectura y validación de .coordinacion/cuadrilla.json.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig, validateConfig } from './config.mjs'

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

const closingDefaults = {
  testOnly: null,
  fullCheckEvery: 8,
  minGreenRuns: 30,
  minGreenChecks: 3,
  stressSuites: 1,
  repeatTimes: 50,
  maxRepeatIds: 10,
  notRunExitCodes: [129, 130, 143],
  seedPattern: null,
  forbiddenEnv: [],
  recordEnv: [],
  envFiles: ['.env'],
  versions: { node: 'node --version', git: 'git --version' },
  repeatLoad: null,
  adverseClock: null,
  maxLoad: 2,
}
const repeatDefaults = { go: null, js: null, node: null, playwright: null }
const testsDefaults = { expectedSkips: {}, skipPatterns: [] }
const heartbeatDefaults = { everyMinutes: 10, staleMinutes: 20, repeatMinutes: 30 }
const withQuiet = commands => ({ ...commands, notApplicable: [], quietCheck: null, cleanCheck: null, e2eTask: null, worktreeSetup: null, checkTask: null })
const limitsDefaults = { reviewRounds: 3, attempts: 2 }
const executorsDefaults = { allowed: null, prefer: {} }
const defaults = {
  baseBranch: 'main',
  keepBranches: [],
  closing: { ...closingDefaults, quietPatterns: [] },
  repeat: repeatDefaults,
  tests: testsDefaults,
  heartbeat: heartbeatDefaults,
  language: 'es',
  limits: limitsDefaults,
  executors: executorsDefaults,
}

test('loadConfig reads a valid file and defaults baseBranch to main and keepBranches to []', t => {
  assert.deepEqual(loadConfig(root(t, valid)), { ...valid, commands: withQuiet(valid.commands), ...defaults })
})

test('loadConfig fills closing and repeat defaults', t => {
  const config = loadConfig(root(t, valid))
  assert.deepEqual(config.closing, { ...closingDefaults, quietPatterns: [] })
  assert.deepEqual(config.repeat, repeatDefaults)
})

test('loadConfig merges a partial closing', t => {
  const config = loadConfig(root(t, { ...valid, closing: { minGreenRuns: 5 }, repeat: { go: 'go test -run {test} {pkg}' } }))
  assert.deepEqual(config.closing, { ...closingDefaults, quietPatterns: [], minGreenRuns: 5 })
  assert.deepEqual(config.repeat, { ...repeatDefaults, go: 'go test -run {test} {pkg}' })
})

test('validateConfig validates an object without reading the disk', () => {
  assert.deepEqual(validateConfig(valid), { ...valid, commands: withQuiet(valid.commands), ...defaults })
  assert.throws(() => validateConfig({ ...valid, version: 2 }), /cuadrilla\.json no válido: version debe ser 1/)
})

test('loadConfig rejects invalid closing and repeat values', t => {
  const bad = [
    { minGreenRuns: 0 },
    { minGreenChecks: 0 },
    { maxLoad: 0 },
    { maxLoad: '1' },
    { stressSuites: 0 },
    { repeatTimes: 1.5 },
    { maxRepeatIds: 0 },
    { notRunExitCodes: [300] },
    { notRunExitCodes: [0] },
    { notRunExitCodes: 'x' },
    { seedPattern: '\\d+' },
    { seedPattern: '(' },
    { seedPattern: 3 },
    { forbiddenEnv: ['A-B'] },
    { forbiddenEnv: 'A' },
    { recordEnv: ['1A'] },
    { envFiles: ['../x'] },
    { envFiles: ['/etc/x'] },
    { versions: { Node: 'x' } },
    { versions: { node: '' } },
  ]
  for (const closing of bad) assert.throws(() => loadConfig(root(t, { ...valid, closing })), /no válido/, JSON.stringify(closing))
  for (const repeat of [{ py: 'x' }, { go: '' }, { go: 3 }]) {
    assert.throws(() => loadConfig(root(t, { ...valid, repeat })), /no válido/, JSON.stringify(repeat))
  }
  assert.throws(() => loadConfig(root(t, { ...valid, closing: [] })), /no válido/)
  assert.throws(() => loadConfig(root(t, { ...valid, repeat: 'x' })), /no válido/)
})

test('loadConfig keeps baseBranch and keepBranches when present', t => {
  const config = { ...valid, baseBranch: 'develop', keepBranches: ['release', 'feat/*'] }
  assert.deepEqual(loadConfig(root(t, config)), { ...config, commands: withQuiet(config.commands), ...defaults, baseBranch: 'develop', keepBranches: ['release', 'feat/*'] })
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
  assert.deepEqual(loadConfig(root(t, config)).commands, withQuiet(config.commands))
})

test('loadConfig defaults tests.expectedSkips and rejects a non-positive count', t => {
  assert.deepEqual(loadConfig(root(t, valid)).tests, testsDefaults)
  const kept = { ...valid, tests: { expectedSkips: { 'a.test.js': 2 } } }
  assert.deepEqual(loadConfig(root(t, kept)).tests, { ...testsDefaults, expectedSkips: { 'a.test.js': 2 } })
  assert.deepEqual(loadConfig(root(t, { ...valid, tests: {} })).tests, testsDefaults)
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

test('loadConfig reads false for e2e or stress as «does not apply»: null plus commands.notApplicable', t => {
  assert.deepEqual(loadConfig(root(t, valid)).commands.notApplicable, [])
  const both = loadConfig(root(t, { ...valid, commands: { ...valid.commands, e2e: false, stress: false } })).commands
  assert.equal(both.e2e, null)
  assert.equal(both.stress, null)
  assert.deepEqual(both.notApplicable, ['e2e', 'stress'])
  assert.deepEqual(loadConfig(root(t, { ...valid, commands: { ...valid.commands, stress: false } })).commands.notApplicable, ['stress'])
  assert.throws(() => loadConfig(root(t, { ...valid, commands: { ...valid.commands, e2e: false, e2eTask: 'x {files}' } })), /e2eTask/)
  assert.throws(() => loadConfig(root(t, { ...valid, commands: { ...valid.commands, stress: true } })), /stress/)
  assert.throws(() => loadConfig(root(t, { ...valid, commands: { ...valid.commands, notApplicable: ['e2e'] } })), /notApplicable/)
})

test('loadConfig keeps valid tests.skipPatterns and rejects malformed ones', t => {
  const skipPatterns = [{ files: '_test\\.py$', skip: ['@pytest\\.mark\\.skip'], only: ['@only'] }]
  assert.deepEqual(loadConfig(root(t, { ...valid, tests: { skipPatterns } })).tests, { ...testsDefaults, skipPatterns })
  const bad = [
    {},
    [null],
    [{ skip: ['x'] }],
    [{ files: '', skip: ['x'] }],
    [{ files: '(', skip: ['x'] }],
    [{ files: 'a' }],
    [{ files: 'a', skip: [] }],
    [{ files: 'a', skip: ['['] }],
    [{ files: 'a', skip: ['x'], only: 'y' }],
    [{ files: 'a', skip: ['x'], only: [')'] }],
    [{ files: 'a', skip: ['x'], skips: ['y'] }],
  ]
  for (const p of bad) assert.throws(() => loadConfig(root(t, { ...valid, tests: { skipPatterns: p } })), /tests\.skipPatterns/, JSON.stringify(p))
})

test('loadConfig rejects an unknown closing key instead of silently ignoring a typo', t => {
  assert.throws(() => loadConfig(root(t, { ...valid, closing: { forbidenEnv: ['E2E_ARGS'] } })), /no válido.*forbidenEnv/)
})

test('loadConfig rejects an inherited name as a closing key', t => {
  assert.throws(() => loadConfig(root(t, { ...valid, closing: JSON.parse('{"toString": 1}') })), /no válido.*toString/)
  assert.throws(() => loadConfig(root(t, { ...valid, closing: JSON.parse('{"constructor": 2}') })), /no válido.*constructor/)
})

test('loadConfig rejects a seedPattern that does not compile on its own, even if it does with an alternative appended', t => {
  assert.throws(() => loadConfig(root(t, { ...valid, closing: { seedPattern: '(\\d+)||\\' } })), /no válido/)
  assert.deepEqual(loadConfig(root(t, { ...valid, closing: { seedPattern: '^semilla: (\\d+)$' } })).closing.seedPattern, '^semilla: (\\d+)$')
})

test('loadConfig gives every config its own copy of the closing defaults', t => {
  const first = loadConfig(root(t, valid))
  first.closing.envFiles.push('.env.local')
  first.closing.notRunExitCodes.push(1)
  first.closing.versions.extra = 'x'
  const second = loadConfig(root(t, valid))
  assert.deepEqual(second.closing.envFiles, ['.env'])
  assert.deepEqual(second.closing.notRunExitCodes, [129, 130, 143])
  assert.deepEqual(second.closing.versions, { node: 'node --version', git: 'git --version' })
})

test('loadConfig defaults heartbeat and rejects a zero interval', t => {
  assert.deepEqual(loadConfig(root(t, valid)).heartbeat, heartbeatDefaults)
  assert.deepEqual(loadConfig(root(t, { ...valid, heartbeat: {} })).heartbeat, heartbeatDefaults)
  assert.deepEqual(loadConfig(root(t, { ...valid, heartbeat: { staleMinutes: 5 } })).heartbeat, { ...heartbeatDefaults, staleMinutes: 5 })
  const bad = [
    { everyMinutes: 0 },
    { staleMinutes: 0 },
    { repeatMinutes: 0 },
    { everyMinutes: 1.5 },
    { staleMinutes: '20' },
    { repeatMinutes: -1 },
    { staleMin: 5 },
    JSON.parse('{"toString": 1}'),
  ]
  for (const heartbeat of bad) assert.throws(() => loadConfig(root(t, { ...valid, heartbeat })), /no válido.*heartbeat/, JSON.stringify(heartbeat))
  for (const heartbeat of [[], null, 'x']) assert.throws(() => loadConfig(root(t, { ...valid, heartbeat })), /no válido.*heartbeat/)
})

test('loadConfig gives every config its own copy of the heartbeat defaults', t => {
  loadConfig(root(t, valid)).heartbeat.staleMinutes = 99
  assert.equal(loadConfig(root(t, valid)).heartbeat.staleMinutes, 20)
})

test('loadConfig accepts quietCheck, cleanCheck, language, limits and executors', t => {
  const config = loadConfig(root(t, {
    ...valid,
    commands: { ...valid.commands, quietCheck: 'make quiet', cleanCheck: 'make clean' },
    language: 'en',
    limits: { reviewRounds: 5 },
    executors: { allowed: ['claude-code'], prefer: { diseno: 'a', reviewer: 'b' } },
    closing: { quietPatterns: ['^ok'] },
  }))
  assert.equal(config.commands.quietCheck, 'make quiet')
  assert.equal(config.commands.cleanCheck, 'make clean')
  assert.equal(config.language, 'en')
  assert.deepEqual(config.limits, { reviewRounds: 5, attempts: 2 })
  assert.deepEqual(config.executors, { allowed: ['claude-code'], prefer: { diseno: 'a', reviewer: 'b' } })
  assert.deepEqual(config.closing.quietPatterns, ['^ok'])
})

test('loadConfig rejects bad limits', t => {
  assert.throws(() => loadConfig(root(t, { ...valid, limits: { reviewRounds: 0 } })), /limits\.reviewRounds/)
  assert.throws(() => loadConfig(root(t, { ...valid, limits: { attempts: 1.5 } })), /limits\.attempts/)
  assert.throws(() => loadConfig(root(t, { ...valid, limits: { rounds: 2 } })), /limits\.rounds/)
  assert.throws(() => loadConfig(root(t, { ...valid, limits: [] })), /limits/)
})

test('loadConfig rejects bad executors', t => {
  assert.throws(() => loadConfig(root(t, { ...valid, executors: { prefer: { diseno: 3 } } })), /executors\.prefer\.diseno/)
  assert.throws(() => loadConfig(root(t, { ...valid, executors: { prefer: { nonsense: 'a' } } })), /executors\.prefer\.nonsense/)
  assert.throws(() => loadConfig(root(t, { ...valid, executors: { allowed: 'a' } })), /executors\.allowed/)
  assert.throws(() => loadConfig(root(t, { ...valid, executors: { allowed: [1] } })), /executors\.allowed/)
  assert.throws(() => loadConfig(root(t, { ...valid, executors: { other: 1 } })), /executors\.other/)
})

test('loadConfig rejects a bad language, quiet commands and quietPatterns', t => {
  assert.throws(() => loadConfig(root(t, { ...valid, language: 'fr' })), /language/)
  assert.throws(() => loadConfig(root(t, { ...valid, commands: { ...valid.commands, quietCheck: '' } })), /commands\.quietCheck/)
  assert.throws(() => loadConfig(root(t, { ...valid, commands: { ...valid.commands, cleanCheck: 3 } })), /commands\.cleanCheck/)
  assert.throws(() => loadConfig(root(t, { ...valid, closing: { quietPatterns: [1] } })), /closing\.quietPatterns/)
})

test('closing.repeatLoad defaults to null and must be null or a non-empty command', t => {
  assert.equal(loadConfig(root(t, valid)).closing.repeatLoad, null)
  assert.equal(loadConfig(root(t, { ...valid, closing: { repeatLoad: 'sleep 600' } })).closing.repeatLoad, 'sleep 600')
  for (const bad of ['', 3, '  ']) {
    assert.throws(() => loadConfig(root(t, { ...valid, closing: { repeatLoad: bad } })), /closing\.repeatLoad must be null or a non-empty command/)
  }
})

test('closing.adverseClock defaults to null and validates its clocks', t => {
  assert.equal(loadConfig(root(t, valid)).closing.adverseClock, null)
  const good = { command: 'npm test', clocks: [{ at: '2026-12-14T05:30:00+01:00', tz: 'Europe/Madrid' }, { at: '2026-12-31T23:59Z', tz: 'UTC' }] }
  assert.deepEqual(loadConfig(root(t, { ...valid, closing: { adverseClock: good } })).closing.adverseClock, good)
  const withClocks = clocks => ({ ...valid, closing: { adverseClock: { command: 'npm test', clocks } } })
  const seven = Array.from({ length: 7 }, () => ({ at: '2026-12-14T05:30:00Z', tz: 'UTC' }))
  assert.throws(() => loadConfig(root(t, withClocks(seven))), /closing\.adverseClock\.clocks/)
  assert.throws(() => loadConfig(root(t, withClocks([]))), /closing\.adverseClock\.clocks/)
  assert.throws(() => loadConfig(root(t, withClocks([{ at: '2026-12-14', tz: 'UTC' }]))), /closing\.adverseClock\.clocks\[0\]\.at must be an ISO date with an offset/)
  assert.throws(() => loadConfig(root(t, withClocks([{ at: '2026-13-45T05:30:00Z', tz: 'UTC' }]))), /clocks\[0\]\.at must be an ISO date with an offset/)
  assert.throws(() => loadConfig(root(t, withClocks([{ at: '2026-12-14T05:30:00Z', tz: 'UTC' }, { at: '2026-12-14T05:30:00Z', tz: 'Europe Madrid' }]))), /clocks\[1\]\.tz must be an IANA zone/)
  assert.throws(() => loadConfig(root(t, withClocks([{ at: '2026-12-14T05:30:00Z', tz: 'UTC', extra: 1 }]))), /closing\.adverseClock\.clocks\[0\]/)
  assert.throws(() => loadConfig(root(t, { ...valid, closing: { adverseClock: { command: '', clocks: seven.slice(0, 1) } } })), /closing\.adverseClock\.command/)
  assert.throws(() => loadConfig(root(t, { ...valid, closing: { adverseClock: { command: 'x', clocks: seven.slice(0, 1), more: 1 } } })), /closing\.adverseClock/)
})

test('commands.e2eTask defaults to null and accepts a command with {base} and {files}', t => {
  assert.equal(loadConfig(root(t, valid)).commands.e2eTask, null)
  const command = 'npx playwright test --only-changed={base} {files}'
  assert.equal(loadConfig(root(t, { ...valid, commands: { ...valid.commands, e2eTask: command } })).commands.e2eTask, command)
})

test('commands.e2eTask rejects an empty string, a non-string and ${base} or ${files}', t => {
  for (const bad of ['', '  ', 3, 'pw ${base}', 'pw {base} ${files}']) {
    assert.throws(() => loadConfig(root(t, { ...valid, commands: { ...valid.commands, e2eTask: bad } })), /commands\.e2eTask/, String(bad))
  }
})

test('commands.e2eTask accepts other braces: shell parameters and awk blocks', t => {
  const command = "pw {base} ${CI:+--retries=2} $(echo x | awk '{print}') {files}"
  assert.equal(loadConfig(root(t, { ...valid, commands: { ...valid.commands, e2eTask: command } })).commands.e2eTask, command)
})

test('closing.testOnly is null or a complete object, and a bad one is named', () => {
  const good = { paths: ['_test\\.go$'], exclude: [], requires: { '_test\\.go$': '^func Test' }, times: 2, command: 'run {base} {files} {seed} {times}' }
  const check = testOnly => validateConfig({ ...valid, closing: { testOnly } })
  assert.deepEqual(check(good).closing.testOnly, { ...good, helpers: [] })
  assert.deepEqual(check({ ...good, helpers: ['^src/test/'] }).closing.testOnly.helpers, ['^src/test/'])
  const bad = [
    [{ ...good, paths: [] }, /testOnly\.paths/],
    [{ ...good, paths: ['('] }, /testOnly\.paths\[0\]/],
    [{ ...good, exclude: ['('] }, /testOnly\.exclude\[0\]/],
    [{ ...good, helpers: ['('] }, /testOnly\.helpers\[0\]/],
    [{ ...good, helpers: 'x' }, /testOnly\.helpers must be a list/],
    [{ ...good, helpers: null }, /testOnly\.helpers must be a list/],
    [{ ...good, requires: { '(': 'x' } }, /testOnly\.requires/],
    [{ ...good, requires: { x: '(' } }, /testOnly\.requires\["x"\]/],
    [{ ...good, times: 0 }, /testOnly\.times/],
    [{ ...good, command: 'run {base}' }, /\{files\}/],
    [{ ...good, command: 'run {files}' }, /\{base\}/],
    [{ ...good, command: 'run {base} {files} ${base}' }, /\$\{base\}/],
    [{ ...good, extra: 1 }, /testOnly\.extra/],
    [{ paths: good.paths }, /testOnly\.exclude/],
    ['x', /closing\.testOnly/],
  ]
  for (const [value, message] of bad) assert.throws(() => check(value), message, JSON.stringify(value))
})

test('commands.checkTask needs {base} and closing.fullCheckEvery is at least 1', () => {
  const withTask = checkTask => validateConfig({ ...valid, commands: { ...valid.commands, checkTask } })
  assert.equal(withTask('t {base}').commands.checkTask, 't {base}')
  for (const [value, message] of [['t', /checkTask must have \{base\}/], ['t {base} ${base}', /\$\{base\}/], ['', /checkTask must be/]]) assert.throws(() => withTask(value), message)
  assert.throws(() => validateConfig({ ...valid, closing: { fullCheckEvery: 0 } }), /fullCheckEvery/)
})

test('{files} next to a quote is refused in e2eTask and closing.testOnly.command', () => {
  const testOnly = command => ({ paths: ['x'], exclude: [], requires: {}, times: 1, command })
  for (const quoted of ['"{files}"', "'{files}'", 'a "{files} b"']) {
    assert.throws(() => validateConfig({ ...valid, commands: { ...valid.commands, e2eTask: `t {base} ${quoted}` } }), /e2eTask.*\{files\}.*quote/)
    assert.throws(() => validateConfig({ ...valid, closing: { testOnly: testOnly(`t {base} ${quoted}`) } }), /testOnly\.command.*\{files\}.*quote/)
  }
})
