import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { claudeProjectsDir, readClaudeUsage } from './usage-claude.mjs'

const tmp = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-usage-claude-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const line = (id, output, extra = {}) => JSON.stringify({
  type: 'assistant', sessionId: 's1', cwd: '/p/main', gitBranch: 'main', timestamp: '2026-12-01T10:00:00.000Z',
  message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: output, cache_read_input_tokens: 2, cache_creation_input_tokens: 3 } },
  ...extra,
})
const write = (file, lines) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.join('\n') + '\n')
}
const window = { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2026-12-02T00:00:00Z'), inProject: cwd => cwd.startsWith('/p/') }

test('claudeProjectsDir follows CLAUDE_CONFIG_DIR, else the home', () => {
  assert.equal(claudeProjectsDir({ CLAUDE_CONFIG_DIR: '/c' }, '/h'), '/c/projects')
  assert.equal(claudeProjectsDir({}, '/h'), '/h/.claude/projects')
})

test('a message id repeated in three lines counts once, with the largest output', async t => {
  const dir = tmp(t)
  write(path.join(dir, 'proj/s1.jsonl'), [line('m1', 10), line('m1', 20), line('m1', 83), JSON.stringify({ type: 'user', message: { id: 'u' } })])
  const out = await readClaudeUsage(dir, window)
  assert.equal(out.length, 1)
  assert.deepEqual(out[0], {
    source: 'claude', session: 's1', at: Date.parse('2026-12-01T10:00:00.000Z'), model: 'claude-opus-5-5', provider: 'anthropic',
    cwd: '/p/main', branch: 'main', input: 1, output: 83, cacheRead: 2, cacheWrite: 3, cacheWrite1h: 0, subagent: false, roleHint: null, costUsd: null,
  })
})

test('subagent files count, with their own session; the same id across files counts once', async t => {
  const dir = tmp(t)
  write(path.join(dir, 'proj/s1.jsonl'), [line('m1', 5)])
  write(path.join(dir, 'proj/s1/subagents/agent-x.jsonl'), [line('m2', 7, { cwd: '/p/wt' }), line('m1', 9)])
  const out = (await readClaudeUsage(dir, window)).sort((a, b) => a.output - b.output)
  assert.deepEqual(out.map(e => [e.session, e.output]), [['s1/agent-x', 7], ['s1/agent-x', 9]])
})

test('messages outside the window, of another project or synthetic do not count', async t => {
  const dir = tmp(t)
  write(path.join(dir, 'proj/s1.jsonl'), [
    line('old', 1, { timestamp: '2026-11-01T00:00:00Z' }),
    line('late', 1, { timestamp: '2026-12-05T00:00:00Z' }),
    line('other', 1, { cwd: '/elsewhere' }),
    JSON.stringify({ type: 'assistant', cwd: '/p/main', timestamp: '2026-12-01T10:00:00Z', message: { id: 'syn', model: '<synthetic>', usage: { input_tokens: 0, output_tokens: 0 } } }),
    line('ok', 4),
  ])
  const out = await readClaudeUsage(dir, window)
  assert.deepEqual(out.map(e => e.output), [4])
})

test('a bad line is skipped and a missing optional usage field counts 0', async t => {
  const dir = tmp(t)
  write(path.join(dir, 'proj/s1.jsonl'), ['not json', JSON.stringify({ type: 'assistant', cwd: '/p/m', sessionId: 's', timestamp: '2026-12-01T10:00:00Z', message: { id: 'a', model: 'm', usage: { input_tokens: 2, output_tokens: 3 } } })])
  const out = await readClaudeUsage(dir, window)
  assert.equal(out[0].cacheRead, 0)
  assert.equal(out[0].branch, null)
})

test('the 1-hour part of the cache writes is reported apart; without a breakdown it is 0', async t => {
  const dir = tmp(t)
  const withSplit = JSON.stringify({
    type: 'assistant', sessionId: 's', cwd: '/p/m', timestamp: '2026-12-01T10:00:00Z',
    message: { id: 'a', model: 'm', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 100, cache_creation: { ephemeral_5m_input_tokens: 30, ephemeral_1h_input_tokens: 70 } } },
  })
  write(path.join(dir, 'proj/s.jsonl'), [withSplit, line('b', 5)])
  const out = Object.fromEntries((await readClaudeUsage(dir, window)).map(e => [e.output, e]))
  assert.equal(out[1].cacheWrite, 100)
  assert.equal(out[1].cacheWrite1h, 70)
  assert.equal(out[5].cacheWrite1h, 0)
})

test('subagent entries are flagged', async t => {
  const dir = tmp(t)
  write(path.join(dir, 'proj/s1/subagents/agent-x.jsonl'), [line('m2', 7)])
  write(path.join(dir, 'proj/s1.jsonl'), [line('m1', 7)])
  const out = await readClaudeUsage(dir, window)
  assert.deepEqual(out.map(e => e.subagent).sort(), [false, true])
})

test('a file last written before the window is not read', async t => {
  const dir = tmp(t)
  const file = path.join(dir, 'proj/old.jsonl')
  write(file, [line('m1', 7)])
  fs.utimesSync(file, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'))
  write(path.join(dir, 'proj/new.jsonl'), [line('m2', 8)])
  const recent = Date.parse('2026-11-15T00:00:00Z')
  fs.utimesSync(path.join(dir, 'proj/new.jsonl'), new Date('2026-12-01T12:00:00Z'), new Date('2026-12-01T12:00:00Z'))
  const out = await readClaudeUsage(dir, { ...window, from: Math.max(window.from, recent) })
  assert.deepEqual(out.map(e => e.output), [8])
})
