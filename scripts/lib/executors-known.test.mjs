// Tests of executors-known.mjs: the templates and the level tables that `detect` proposes.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLAUDE_DISALLOWED, KNOWN_BINARIES, claudeTemplate, codexTemplate, genericTemplate, impeccableInstalled, opencodeTemplates, proposalsFor } from './executors-known.mjs'

test('the known binaries are the five of the design', () => {
  assert.deepEqual(KNOWN_BINARIES, ['claude', 'opencode', 'codex', 'gemini', 'cursor-agent'])
})

test('claude template is verified, by subscription, with the four levels and design only when asked', () => {
  const plain = claudeTemplate({ design: false })
  assert.equal(plain.command, 'claude --disallowedTools "Bash(git push:*)" "Bash(rm -rf:*)" "Bash(sudo:*)" "Bash(docker system prune:*)" "Bash(docker volume prune:*)" --model {model} --effort {effort} --permission-mode auto "Read and carry out {brief}"')
  assert.equal(plain.billing, 'subscription')
  assert.equal(plain.provider, 'anthropic')
  assert.equal(plain.status, 'verified')
  assert.deepEqual(Object.keys(plain.levels), ['light', 'medium', 'strong', 'max'])
  assert.ok(!plain.features.includes('design'))
  assert.ok(claudeTemplate({ design: true }).features.includes('design'))
})

test('the claude denials are the five of the handover, denied to the executor and not to the project (D10)', () => {
  assert.deepEqual(CLAUDE_DISALLOWED, ['Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(sudo:*)', 'Bash(docker system prune:*)', 'Bash(docker volume prune:*)'])
})

test('codex template is experimental', () => {
  const codex = codexTemplate()
  assert.equal(codex.command, 'codex --model {model} "Read and carry out {brief}"')
  assert.equal(codex.status, 'experimental')
})

test('generic template has no levels and is experimental', () => {
  const gemini = genericTemplate('gemini')
  assert.deepEqual(gemini.levels, {})
  assert.equal(gemini.status, 'experimental')
  assert.match(gemini.command, /^gemini /)
})

test('opencode models are grouped by provider; known tables propose levels only with listed models', () => {
  const list = [
    'opencode/deepseek-v4.1-flash-free',
    'opencode/big-pickle',
    'github-copilot/gpt-5.4-nano',
    'github-copilot/gemini-4-carbon',
    'openrouter/anthropic/claude-haiku-4.5',
  ].join('\n')
  const templates = opencodeTemplates(list)
  assert.deepEqual(Object.keys(templates).sort(), ['opencode-github-copilot', 'opencode-opencode', 'opencode-openrouter'])
  const free = templates['opencode-opencode']
  assert.equal(free.billing, 'free')
  assert.equal(free.provider, 'per-model')
  assert.equal(free.command, 'opencode --model opencode/{model} --prompt "Read and carry out {brief}"')
  assert.deepEqual(free.levels, { light: 'deepseek-v4.1-flash-free' })
  const copilot = templates['opencode-github-copilot']
  assert.equal(copilot.billing, 'subscription')
  assert.equal(copilot.levels.light, 'gpt-5.4-nano')
  assert.equal(copilot.levels.medium, 'gemini-4-carbon')
  assert.equal(copilot.levels.strong, undefined, 'no strong model listed, no strong level')
  // D12: every opencode executor is experimental in 1.0a, with or without a level table.
  assert.equal(free.status, 'experimental')
  assert.equal(copilot.status, 'experimental')
  const other = templates['opencode-openrouter']
  assert.deepEqual(other.levels, {})
  assert.equal(other.status, 'experimental')
})

test('impeccableInstalled reads the installed plugins of a home folder', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-home-'))
  try {
    assert.equal(impeccableInstalled(home), false)
    const dir = path.join(home, '.claude', 'plugins')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'other@x': [] } }))
    assert.equal(impeccableInstalled(home), false)
    fs.writeFileSync(path.join(dir, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'impeccable@impeccable': [] } }))
    assert.equal(impeccableInstalled(home), true)
    fs.writeFileSync(path.join(dir, 'installed_plugins.json'), '{not json')
    assert.equal(impeccableInstalled(home), false)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('proposalsFor gives the proposals of each binary and throws when opencode models fails', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-home-'))
  try {
    const never = () => { throw new Error('must not run') }
    assert.deepEqual(Object.keys(proposalsFor('claude', { home, run: never })), ['claude'])
    assert.ok(!proposalsFor('claude', { home, run: never }).claude.features.includes('design'))
    assert.equal(proposalsFor('codex', { home, run: never }).codex.status, 'experimental')
    assert.deepEqual(proposalsFor('gemini', { home, run: never }).gemini.levels, {})
    const calls = []
    const ok = args => { calls.push(args); return { status: 0, stdout: 'opencode/deepseek-v4.1-flash-free\n' } }
    assert.deepEqual(Object.keys(proposalsFor('opencode', { home, run: ok })), ['opencode-opencode'])
    assert.deepEqual(calls, [['models']])
    assert.throws(() => proposalsFor('opencode', { home, run: () => ({ status: 1, stdout: '', stderr: 'boom' }) }), /opencode models failed/)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})
