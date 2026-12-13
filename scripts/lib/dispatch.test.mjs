// Tests of dispatch.mjs: the dispatch policy as a pure function, one test per rule.
import test from 'node:test'
import assert from 'node:assert/strict'
import { effortOf, fillCommand, normalizeLevel, pick, providerOf, providerOfModel } from './dispatch.mjs'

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
