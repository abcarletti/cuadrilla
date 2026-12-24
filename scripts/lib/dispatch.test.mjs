// Tests of dispatch.mjs: the dispatch policy as a pure function, one test per rule.
import test from 'node:test'
import assert from 'node:assert/strict'
import { binaryOf, commandTokens, effortOf, fillCommand, isOpencodeExecutor, normalizeLevel, pick, providerOf, providerOfModel } from './dispatch.mjs'
import { OPENCODE_WORKER_PREFIX, codexTemplate, opencodeTemplates } from './executors-known.mjs'

const NOW = Date.parse('2026-12-13T12:00:00.000Z')
const hoursAgo = h => new Date(NOW - h * 3600 * 1000).toISOString()

// Three fictitious executors, all verified: `a` free/x, `b` subscription/y, `c` metered/x.
function registry() {
  return {
    version: 1,
    executors: {
      a: { command: 'a --model {model} --effort {effort} "Read and carry out {brief}"', billing: 'free', provider: 'x', levels: { light: 'a-l', medium: 'a-m', strong: 'a-s' }, maxParallel: 2, features: [], status: 'verified' },
      b: { command: 'b --model {model} "Read and carry out {brief}"', billing: 'subscription', provider: 'y', levels: { light: 'b-l', medium: 'b-m', strong: 'b-s', max: 'b-x' }, features: ['design'], status: 'verified' },
      c: { command: 'c --model {model} "Read and carry out {brief}"', billing: 'metered', provider: 'x', levels: { medium: 'c-m', strong: 'c-s', max: 'c-x' }, features: [], status: 'verified' },
    },
  }
}
const noProject = { executors: { allowed: null, prefer: {} } }
const req = extra => ({ role: 'implementer', level: 'medium', type: 'patron', milestone: 'H1', task: 'T1', now: NOW, ...extra })

test('cost order: free before subscription before metered', () => {
  const result = pick(registry(), req(), [], noProject)
  assert.equal(result.executor, 'a')
  assert.equal(result.model, 'a-m')
  assert.equal(result.provider, 'x')
})

test('the reviewer of what a implemented goes to b, another provider', () => {
  const result = pick(registry(), req({ role: 'reviewer', implementedBy: 'a/a-m' }), [], noProject)
  assert.equal(result.executor, 'b')
  assert.match(result.reason, /provider/)
})

test('prefer.reviewer = a does not break the independence', () => {
  const project = { executors: { allowed: null, prefer: { reviewer: 'a' } } }
  assert.equal(pick(registry(), req({ role: 'reviewer', implementedBy: 'a/a-m' }), [], project).executor, 'b')
})

test('reviewer falls back to another model of the same provider, then to the same model in a separate session', () => {
  const reg = registry()
  delete reg.executors.b
  const other = pick(reg, req({ role: 'reviewer', implementedBy: 'a/a-m' }), [], noProject)
  assert.equal(other.executor, 'c')
  assert.equal(other.model, 'c-m')
  delete reg.executors.c
  const same = pick(reg, req({ role: 'reviewer', implementedBy: 'a/a-m' }), [], noProject)
  assert.equal(same.executor, 'a')
  assert.match(same.reason, /same model, separate session/)
})

test('auditor goes to the highest level of a provider other than the majority of the milestone', () => {
  const history = [
    { milestone: 'H1', task: 'T1', role: 'implementer', executor: 'a', model: 'a-m', level: 'medium', type: 'patron', status: 'green', at: hoursAgo(5) },
    { milestone: 'H1', task: 'T2', role: 'implementer', executor: 'c', model: 'c-m', level: 'medium', type: 'patron', status: 'green', at: hoursAgo(4) },
    { milestone: 'H1', task: 'T3', role: 'implementer', executor: 'b', model: 'b-m', level: 'medium', type: 'patron', status: 'green', at: hoursAgo(3) },
    { milestone: 'H0', task: 'T1', role: 'implementer', executor: 'b', model: 'b-m', level: 'medium', type: 'patron', status: 'green', at: hoursAgo(30) },
    { milestone: 'H0', task: 'T2', role: 'implementer', executor: 'b', model: 'b-m', level: 'medium', type: 'patron', status: 'green', at: hoursAgo(30) },
  ]
  const audit = pick(registry(), req({ role: 'auditor', level: undefined, task: undefined }), history, noProject)
  assert.equal(audit.executor, 'b')
  assert.equal(audit.model, 'b-x')
  // Majority y: the auditor is of provider x, at the highest level available there (c max), even if c costs more.
  const yHistory = history.map(line => ({ ...line, executor: 'b', model: 'b-m' }))
  const other = pick(registry(), req({ role: 'auditor', level: undefined, task: undefined }), yHistory, noProject)
  assert.equal(other.executor, 'c')
  assert.equal(other.model, 'c-x')
})

test('auditor without assignments in the milestone uses --implemented-by', () => {
  const audit = pick(registry(), req({ role: 'auditor', level: undefined, implementedBy: 'b/b-m' }), [], noProject)
  assert.equal(audit.executor, 'c')
})

test('seguridad in review asks for strong at least', () => {
  const result = pick(registry(), req({ role: 'reviewer', level: 'light', type: 'seguridad', implementedBy: 'b/b-m' }), [], noProject)
  assert.equal(result.executor, 'a')
  assert.equal(result.model, 'a-s')
  assert.match(result.command, /--effort high/)
})

test('two reviews with high or medium findings against a take a out of patron implementations', () => {
  const impl = (task, h) => ({ milestone: 'H0', task, role: 'implementer', executor: 'a', model: 'a-m', level: 'medium', type: 'patron', status: 'green', at: hoursAgo(h) })
  const review = (task, findings, status = 'green') => ({ milestone: 'H0', task, role: 'reviewer', executor: 'b', model: 'b-m', level: 'medium', type: 'patron', of: 'a', status, findings, at: hoursAgo(20) })
  const history = [impl('T1', 30), impl('T2', 29), review('T1', { high: 1, medium: 0, low: 0 }), review('T2', { high: 0, medium: 2, low: 0 })]
  assert.equal(pick(registry(), req(), history, noProject).executor, 'b')
  // Another type is not affected.
  assert.equal(pick(registry(), req({ type: 'docs' }), history, noProject).executor, 'a')
  // env-fault lines do not count.
  const faulty = [impl('T1', 30), impl('T2', 29), review('T1', { high: 1, medium: 0, low: 0 }), review('T2', { high: 1, medium: 0, low: 0 }, 'env-fault')]
  assert.equal(pick(registry(), req(), faulty, noProject).executor, 'a')
  // Only low findings do not count.
  const low = [impl('T1', 30), impl('T2', 29), review('T1', { high: 0, medium: 0, low: 3 }), review('T2', { high: 0, medium: 0, low: 1 })]
  assert.equal(pick(registry(), req(), low, noProject).executor, 'a')
})

test('the bad reviews only count among the last 5 implementations of that type', () => {
  const lines = []
  for (let i = 1; i <= 7; i++) lines.push({ milestone: 'H0', task: `T${i}`, role: 'implementer', executor: 'a', model: 'a-m', level: 'medium', type: 'patron', status: 'green', at: hoursAgo(100 - i) })
  lines.push({ milestone: 'H0', task: 'T1', role: 'reviewer', executor: 'b', model: 'b-m', level: 'medium', type: 'patron', of: 'a', status: 'green', findings: { high: 1 }, at: hoursAgo(50) })
  lines.push({ milestone: 'H0', task: 'T2', role: 'reviewer', executor: 'b', model: 'b-m', level: 'medium', type: 'patron', of: 'a', status: 'green', findings: { high: 1 }, at: hoursAgo(50) })
  assert.equal(pick(registry(), req(), lines, noProject).executor, 'a')
})

test('a second strong implementation in the milestone fails, and passes with --override', () => {
  const history = [{ milestone: 'H1', task: 'T1', role: 'implementer', executor: 'a', model: 'a-s', level: 'strong', type: 'patron', status: 'green', at: hoursAgo(2) }]
  const refused = pick(registry(), req({ level: 'strong', task: 'T2' }), history, noProject)
  assert.equal(refused.error, 'strong-limit')
  assert.match(refused.next, /only one strong implementation per milestone; pass --override "<reason>" to break it/)
  // The same task again is not a second one.
  assert.equal(pick(registry(), req({ level: 'strong', task: 'T1' }), history, noProject).executor, 'a')
  // Spanish level in the history counts too.
  const es = [{ ...history[0], level: 'fuerte' }]
  assert.equal(pick(registry(), req({ level: 'max', task: 'T2' }), es, noProject).error, 'strong-limit')
  const forced = pick(registry(), req({ level: 'strong', task: 'T2', override: 'pattern split in two' }), history, noProject)
  assert.equal(forced.executor, 'a')
  assert.match(forced.reason, /override: pattern split in two/)
})

test('maxParallel exhausted takes the executor out; an open assignment of 13 h ago is ignored', () => {
  const open = h => ({ milestone: 'H1', task: `T${h}`, role: 'implementer', executor: 'a', model: 'a-m', level: 'medium', type: 'docs', status: 'open', at: hoursAgo(h) })
  assert.equal(pick(registry(), req({ task: 'T9' }), [open(1), open(2)], noProject).executor, 'b')
  assert.equal(pick(registry(), req({ task: 'T9' }), [open(1), open(13)], noProject).executor, 'a')
  // Closed ones do not count.
  assert.equal(pick(registry(), req({ task: 'T9' }), [open(1), { ...open(2), status: 'green' }], noProject).executor, 'a')
})

test('diseno without features design is excluded for implementer and design-reviewer', () => {
  assert.equal(pick(registry(), req({ type: 'diseno' }), [], noProject).executor, 'b')
  assert.equal(pick(registry(), req({ role: 'design-reviewer', type: 'diseno' }), [], noProject).executor, 'b')
  const reg = registry()
  reg.executors.b.features = []
  const none = pick(reg, req({ type: 'diseno' }), [], noProject)
  assert.equal(none.error, 'no-candidates')
})

test('the project prefer rules among the remaining candidates, type before role', () => {
  const byRole = { executors: { allowed: null, prefer: { implementer: 'c' } } }
  assert.equal(pick(registry(), req(), [], byRole).executor, 'c')
  const byType = { executors: { allowed: null, prefer: { implementer: 'c', patron: 'b' } } }
  assert.equal(pick(registry(), req(), [], byType).executor, 'b')
  // A preferred executor without the level does not block the others.
  const lacking = { executors: { allowed: null, prefer: { implementer: 'c' } } }
  assert.equal(pick(registry(), req({ level: 'light' }), [], lacking).executor, 'a')
  // --override skips prefer.
  assert.equal(pick(registry(), req({ override: 'owner said so' }), [], byRole).executor, 'a')
})

test('allowed filters the executors', () => {
  const project = { executors: { allowed: ['b', 'c'], prefer: {} } }
  assert.equal(pick(registry(), req(), [], project).executor, 'b')
})

test('missing executors are never picked', () => {
  const reg = registry()
  reg.executors.a.missing = true
  assert.equal(pick(reg, req(), [], noProject).executor, 'b')
})

test('ties: verified before experimental, then alphabetical id', () => {
  const reg = registry()
  for (const id of ['a', 'b', 'c']) reg.executors[id].billing = 'metered'
  reg.executors.c.status = 'experimental'
  const all = { executors: { allowed: ['a', 'b', 'c', 'zz'], prefer: {} } }
  // a and b verified, c experimental: a by id.
  assert.equal(pick(reg, req(), [], all).executor, 'a')
  reg.executors.a.status = 'experimental'
  assert.equal(pick(reg, req(), [], all).executor, 'b')
  reg.executors.zz = { ...reg.executors.b }
  assert.equal(pick(reg, req(), [], all).executor, 'b')
})

test('experimental executors are left out unless executors.allowed names them (D12)', () => {
  const reg = registry()
  reg.executors.a.status = 'experimental'
  const out = pick(reg, req(), [], noProject)
  assert.equal(out.executor, 'b')
  assert.equal(pick(reg, req(), [], { executors: { allowed: ['a', 'b'], prefer: {} } }).executor, 'a')
  // Not even an override or a preference brings an experimental executor back.
  assert.equal(pick(reg, req({ override: 'x' }), [], { executors: { allowed: null, prefer: { implementer: 'a' } } }).executor, 'b')
  for (const id of ['b', 'c']) reg.executors[id].status = 'experimental'
  const none = pick(reg, req(), [], noProject)
  assert.equal(none.error, 'no-candidates')
  assert.match(none.next, /experimental/)
})

test('no candidates: next asks to detect or relax the level', () => {
  const result = pick(registry(), req({ level: 'max', role: 'implementer', type: 'docs', override: 'x' }), [], { executors: { allowed: ['a'], prefer: {} } })
  assert.equal(result.error, 'no-candidates')
  assert.equal(result.next, 'no executor has level max for implementer/docs; run executors.mjs detect or relax the level')
})

test('Spanish levels are accepted', () => {
  assert.equal(normalizeLevel('ligero'), 'light')
  assert.equal(normalizeLevel('medio'), 'medium')
  assert.equal(normalizeLevel('fuerte'), 'strong')
  assert.equal(normalizeLevel('maximo'), 'max')
  assert.equal(normalizeLevel('strong'), 'strong')
  assert.equal(normalizeLevel('huge'), null)
  assert.equal(pick(registry(), req({ level: 'medio' }), [], noProject).model, 'a-m')
})

test('command and argv: effort from the level, brief filled only when given', () => {
  const without = pick(registry(), req(), [], noProject)
  assert.equal(without.command, 'a --model a-m --effort medium "Read and carry out {brief}"')
  assert.deepEqual(without.argv, ['sh', '-c', without.command])
  const withBrief = pick(registry(), req({ level: 'strong', brief: '/repo/.coordinacion/encargos/T1.md' }), [], noProject)
  assert.equal(withBrief.command, 'a --model a-s --effort high "Read and carry out /repo/.coordinacion/encargos/T1.md"')
  assert.equal(effortOf('max'), 'high')
  assert.equal(effortOf('light'), 'medium')
  assert.throws(() => fillCommand('x {brief}', { model: 'm', effort: 'medium', brief: '/a/"$(rm)"' }), /brief/)
  assert.throws(() => fillCommand('x {brief}', { model: 'm', effort: 'medium', brief: 'relative.md' }), /absolute/)
})

test('provider of a model and of an executor', () => {
  assert.equal(providerOfModel('claude-haiku-4.5'), 'anthropic')
  assert.equal(providerOfModel('anthropic/claude-x'), 'anthropic')
  assert.equal(providerOfModel('~anthropic/claude-x-latest'), 'anthropic')
  assert.equal(providerOfModel('gpt-6-astra'), 'openai')
  assert.equal(providerOfModel('o4-mini'), 'openai')
  assert.equal(providerOfModel('openai/gpt-x'), 'openai')
  assert.equal(providerOfModel('gemini-4-carbon'), 'google')
  assert.equal(providerOfModel('deepseek-v4.1-flash-free'), 'deepseek')
  assert.equal(providerOfModel('moonshotai/kimi'), 'moonshotai')
  assert.equal(providerOfModel('big-pickle'), 'big')
  assert.equal(providerOf({ provider: 'per-model' }, 'gpt-5.4-nano'), 'openai')
  assert.equal(providerOf({ provider: 'x' }, 'gpt-5.4-nano'), 'x')
})

test('per-model providers make a reviewer leave a multi-provider executor for another model', () => {
  const reg = {
    version: 1,
    executors: {
      copilot: { command: 'o --model p/{model} --prompt "Read and carry out {brief}"', billing: 'subscription', provider: 'per-model', levels: { medium: 'gpt-x' }, features: [], status: 'verified' },
      openai: { command: 'z --model {model}', billing: 'metered', provider: 'openai', levels: { medium: 'gpt-y' }, features: [], status: 'verified' },
      claude2: { command: 'k --model {model}', billing: 'metered', provider: 'anthropic', levels: { medium: 'k-m' }, features: [], status: 'verified' },
    },
  }
  const result = pick(reg, req({ role: 'reviewer', implementedBy: 'openai/gpt-y' }), [], noProject)
  assert.equal(result.executor, 'claude2')
})

test('fillCommand fills {main} with the absolute main tree path and refuses a missing, relative or unsafe one (D3b)', () => {
  const template = `${OPENCODE_WORKER_PREFIX}opencode --model opencode/{model} --prompt "Read and carry out {brief}"`
  const filled = fillCommand(template, { model: 'm', effort: 'medium', brief: '/tmp/a b/.coordinacion/encargos/T1.md', main: '/tmp/a b' })
  assert.ok(filled.includes(`cat '/tmp/a b/.coordinacion/encargos/opencode-worker.json'`), filled)
  assert.ok(!filled.includes('{main}'))
  assert.throws(() => fillCommand(template, { model: 'm', effort: 'medium' }), /main/)
  assert.throws(() => fillCommand(template, { model: 'm', effort: 'medium', main: 'rel/tree' }), /absolute/)
  for (const bad of ["/tmp/it's", '/tmp/"q"', '/tmp/$x', '/tmp/`x`', '/tmp/a\\b', '/tmp/a\nb']) {
    assert.throws(() => fillCommand(template, { model: 'm', effort: 'medium', main: bad }), /the main tree path has characters not allowed in a command/, bad)
  }
  assert.equal(fillCommand(codexTemplate().command, { model: 'gpt', effort: 'high', brief: '/m/b.md', main: '/m' }),
    `codex --sandbox workspace-write --ask-for-approval on-request --add-dir '/m/.git' --add-dir '/m/.cuadrilla/reports' --model gpt "Read and carry out /m/b.md"`)
  // A template without {main} does not need it.
  assert.equal(fillCommand('x {model}', { model: 'm', effort: 'medium' }), 'x m')
})

test('commandTokens and binaryOf read the program of a command, past variables and env', () => {
  assert.deepEqual(commandTokens(`a 'b c' "d e" f`), ['a', 'b c', 'd e', 'f'])
  assert.equal(binaryOf(commandTokens('env FOO=1 /usr/local/bin/claude --model x')), 'claude')
  const opencode = opencodeTemplates('opencode/x-free\n')['opencode-opencode'].command
  assert.equal(binaryOf(commandTokens(opencode)), 'opencode')
  assert.equal(binaryOf(commandTokens('')), null)
})

test('isOpencodeExecutor: by id or by an opencode word in the command', () => {
  assert.equal(isOpencodeExecutor('opencode-x', { command: 'whatever' }), true)
  assert.equal(isOpencodeExecutor('mine', { command: 'opencode --model a/{model}' }), true)
  assert.equal(isOpencodeExecutor('mine', { command: `${OPENCODE_WORKER_PREFIX}opencode --model a/{model}` }), true)
  assert.equal(isOpencodeExecutor('mine', { command: 'FOO=1 /usr/bin/env opencode run x' }), true)
  assert.equal(isOpencodeExecutor('mine', { command: 'claude --model {model}' }), false)
  assert.equal(isOpencodeExecutor('mine', { command: 'my-opencode-wrapper --model {model}' }), false)
  assert.equal(isOpencodeExecutor('mine', {}), false)
  // By the program it runs, also through an absolute path.
  assert.equal(isOpencodeExecutor('mine', { command: '/opt/homebrew/bin/opencode --model a/{model}' }), true)
  assert.equal(isOpencodeExecutor('mine', { command: 'env FOO=1 /usr/local/bin/opencode --model a/{model}' }), true)
})

test('pick leaves out an opencode executor whose command lacks the worker prefix, and passes main (D17)', () => {
  const reg = registry()
  const allowedAll = { executors: { allowed: ['a', 'b', 'c', 'opencode-x', 'opencode-y'], prefer: {} } }
  reg.executors['opencode-x'] = { command: 'opencode --model x/{model} --prompt "Read and carry out {brief}"', billing: 'free', provider: 'per-model', levels: { medium: 'm' }, features: [], status: 'experimental' }
  const out = pick(reg, req({ main: '/m' }), [], { executors: { ...allowedAll.executors, prefer: { implementer: 'opencode-x' } } })
  assert.equal(out.executor, 'a', 'the preferred opencode-x without prefix is not picked')
  reg.executors['opencode-y'] = { ...reg.executors['opencode-x'], command: `${OPENCODE_WORKER_PREFIX}opencode --model x/{model} --prompt "Read and carry out {brief}"` }
  const preferred = { executors: { ...allowedAll.executors, prefer: { implementer: 'opencode-y' } } }
  const prefixed = pick(reg, req({ main: '/m', brief: '/m/.coordinacion/encargos/T1.md' }), [], preferred)
  assert.equal(prefixed.executor, 'opencode-y')
  assert.ok(prefixed.command.startsWith(`OPENCODE_DISABLE_PROJECT_CONFIG=1 OPENCODE_CONFIG_CONTENT="$(cat '/m/.coordinacion/encargos/opencode-worker.json'`), prefixed.command)
  delete reg.executors.a
  delete reg.executors.b
  delete reg.executors.c
  delete reg.executors['opencode-y']
  const none = pick(reg, req({ main: '/m' }), [], allowedAll)
  assert.equal(none.error, 'no-candidates')
  assert.match(none.next, /worker prefix/)
})
