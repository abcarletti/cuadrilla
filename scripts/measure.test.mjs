// Tests of measure.mjs on a temporary git repository with fixture session logs; the real HOME is never touched.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import './lib/test-git-env.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'measure.mjs')
const hasSqlite = await import('node:sqlite').then(() => true, () => false)
const T = iso => Date.parse(iso)

const baseEnv = home => ({
  ...process.env,
  HOME: home, XDG_CONFIG_HOME: path.join(home, 'c'), XDG_DATA_HOME: path.join(home, 'd'), XDG_STATE_HOME: path.join(home, 's'),
  XDG_CACHE_HOME: path.join(home, 'k'), CODEX_HOME: path.join(home, 'x'), CLAUDE_CONFIG_DIR: path.join(home, 'cl'), CUADRILLA_CONFIG_DIR: path.join(home, 'cu'),
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
})

// A repo with H1 opened at 09:00Z, two DONE lines and H1 closed at 18:00Z (commit dates), plus a worktree.
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-measure-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const home = path.join(root, 'home')
  fs.mkdirSync(home)
  const repo = path.join(root, 'repo')
  fs.mkdirSync(path.join(repo, '.coordinacion'), { recursive: true })
  const env = baseEnv(home)
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', env })
  git('init', '-q', '-b', 'main')
  const coord = path.join(repo, '.coordinacion')
  fs.writeFileSync(path.join(coord, 'cuadrilla.json'), JSON.stringify({ version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: 'true', e2e: null, stress: null, quietCheck: 'true' }, e2eTriggers: [] }))
  const head = '## Estado\n<!-- evidencia obligatoria desde aquí -->\n'
  const lines = []
  const commit = (line, iso) => {
    if (line) lines.push(line)
    fs.writeFileSync(path.join(coord, 'estado.md'), head + lines.join('\n') + '\n')
    git('add', '-A')
    execFileSync('git', ['-C', repo, 'commit', '-q', '-m', line ?? 'chore: first'], { env: { ...env, GIT_COMMITTER_DATE: iso, GIT_AUTHOR_DATE: iso } })
  }
  commit(null, '2026-12-01T08:00:00Z')
  commit('H1 ABIERTO 2026-12-01 09:00 abcdef1', '2026-12-01T09:00:00Z')
  commit('APP TASK A1 DONE 2026-12-01 12:00 abcdef1', '2026-12-01T12:00:00Z')
  commit('APP TASK A2 DONE 2026-12-01 13:00 abcdef1', '2026-12-01T13:00:00Z')
  commit('H1 CERRADO 2026-12-01 18:00 abcdef1', '2026-12-01T18:00:00Z')
  const wt = path.join(root, 'repo-worktrees', 'feat', 'h1-a')
  git('worktree', 'add', '-q', '-b', 'feat/h1-a', wt)
  return { root, home, repo, wt, env, git, coord, estado: lines }
}

const million = { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6 }
const claudeLine = (id, at, cwd, sessionId, branch) => JSON.stringify({
  type: 'assistant', sessionId, cwd, gitBranch: branch, timestamp: at,
  message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6 } },
})
function writeClaude(f, extra = []) {
  const dir = path.join(f.home, 'cl', 'projects', 'p')
  fs.mkdirSync(dir, { recursive: true })
  const wtc = path.join(f.root, 'repo-worktrees', 'feat', 'h1-c')
  const lines = {
    lead: [claudeLine('l1', '2026-12-01T09:30:00Z', f.repo, 'lead', 'main')],
    impl: [claudeLine('i1', '2026-12-01T10:30:00Z', f.wt, 'impl', 'feat/h1-a'), claudeLine('i2', '2026-12-01T11:00:00Z', f.wt, 'impl', 'feat/h1-a')],
    rev: [claudeLine('r1', '2026-12-01T11:15:00Z', f.wt, 'rev', 'feat/h1-a')],
    lost: [claudeLine('u1', '2026-12-01T12:00:00Z', path.join(f.root, 'repo-worktrees', 'feat', 'h9-z'), 'lost', 'feat/h9-z')],
    planner: [claudeLine('p1', '2026-12-01T09:45:00Z', wtc, 'planner', 'feat/h1-c')],
    other: [claudeLine('o1', '2026-12-01T10:00:00Z', '/somewhere/else', 'other', 'main')],
    early: [claudeLine('e1', '2026-12-01T07:00:00Z', f.repo, 'early', 'main')],
    ...Object.fromEntries(extra),
  }
  for (const [name, ls] of Object.entries(lines)) fs.writeFileSync(path.join(dir, `${name}.jsonl`), ls.join('\n') + '\n')
}
function writeHistory(f) {
  const rows = [
    { milestone: 'H1', task: 'APP TASK A1', role: 'implementer', executor: 'claude', worktree: f.wt, branch: 'feat/h1-a', openedAt: '2026-12-01T10:00:00.000Z' },
    { milestone: 'H1', task: 'APP TASK A1', role: 'reviewer', executor: 'claude', worktree: f.wt, branch: 'feat/h1-a', openedAt: '2026-12-01T11:00:00.000Z' },
    { milestone: 'H1', task: 'APP TASK A1', role: 'implementer', executor: 'opencode-github-copilot', worktree: f.wt, branch: 'feat/h1-a', openedAt: '2026-12-01T10:00:00.000Z' },
    { milestone: 'H1', task: 'APP TASK A3', role: 'planner', executor: 'claude', branch: 'feat/h1-c', openedAt: '2026-12-01T09:00:00.000Z' },
  ]
  fs.writeFileSync(path.join(f.coord, 'asignaciones.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
}
async function writeOpencode(f) {
  const { DatabaseSync } = await import('node:sqlite')
  const file = path.join(f.home, 'oc.db')
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE message (id text PRIMARY KEY, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL)')
  const ins = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)')
  const asst = (provider, model, cwd) => ({ role: 'assistant', providerID: provider, modelID: model, path: { cwd }, cost: 0, tokens: { input: 1e6, output: 1e6, cache: { read: 1e6, write: 1e6 } } })
  const rows = [
    ['oc1', '2026-12-01T11:30:00Z', asst('github-copilot', 'gpt-x', f.wt)],
    ['oc1', '2026-12-01T11:36:00Z', { role: 'user', model: { providerID: 'github-copilot', modelID: 'gpt-x' } }],
    ['oc1', '2026-12-01T11:42:00Z', { role: 'user', model: { providerID: 'github-copilot', modelID: 'gpt-x' } }],
    ['oc2', '2026-12-01T14:00:00Z', asst('opencode', 'y-free', f.repo)],
  ]
  rows.forEach(([s, at, data], i) => ins.run(`m${i}`, s, T(at), T(at), JSON.stringify(data)))
  db.close()
  return file
}
const writePrices = f => {
  const file = path.join(f.home, 'prices.json')
  fs.writeFileSync(file, JSON.stringify({
    anthropic: { models: { 'claude-opus-5-5': { cost: { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 } } } },
    openai: { models: { 'gpt-x': { cost: { input: 1, output: 1, cache_read: 1, cache_write: 1 } } } },
  }))
  return file
}
const run = (f, args, { cwd = f.repo, env = {} } = {}) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd, env: { ...f.env, ...env } })

test('reviews count with findings or with rounds, and their causes are added up', t => {
  const f = fixture(t)
  const at = '2026-12-01T12:00:00.000Z'
  const review = (task, extra) => ({ milestone: 'H1', task, role: 'reviewer', executor: 'claude', openedAt: at, at, ...extra })
  const rows = [
    review('A1', { findings: { high: 0, medium: 2, low: 0 }, rounds: 2, causes: ['tests', 'docs'] }),
    review('A2', { rounds: 3, causes: ['tests'] }),
    review('A3', { rounds: 1 }),
    review('A4', { findings: { high: 1, medium: 0, low: 0 } }),
    review('A5', { status: 'green' }),
    review('A6', { status: 'open' }),
  ]
  fs.writeFileSync(path.join(f.coord, 'asignaciones.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  const args = ['--milestone', 'H1', '--sources', 'claude', '--claude-dir', path.join(f.home, 'cl', 'projects')]
  fs.mkdirSync(path.join(f.home, 'cl', 'projects'), { recursive: true })
  assert.deepEqual(JSON.parse(run(f, [...args, '--json']).stdout).reviews, { tasks: 4, sentBack: 3, rounds: 6, withRounds: 3, withoutResult: 1, causes: { tests: 2, docs: 1 } })
  assert.match(run(f, args).stdout, /reviews: 4 tasks, 3 sent back, 6 rounds in 3 of them\nreviews not counted: 1 recorded without findings or rounds\nreview causes: tests 2, docs 1/)
})

test('--milestone attributes sessions to roles by worktree path and counts a message once', async t => {
  const f = fixture(t)
  writeClaude(f)
  writeHistory(f)
  const prices = writePrices(f)
  const args = ['--milestone', 'H1', '--json', '--claude-dir', path.join(f.home, 'cl', 'projects'), '--prices', prices]
  if (hasSqlite) args.push('--opencode-db', await writeOpencode(f))
  else args.push('--sources', 'claude')
  const r = run(f, args, { cwd: f.wt })
  assert.equal(r.status, 0, r.stderr)
  const out = JSON.parse(r.stdout)
  assert.equal(out.mergedTasks, 2)
  assert.equal(out.window.from, '2026-12-01T09:00:00.000Z')
  assert.equal(out.window.to, '2026-12-01T18:00:00.000Z')
  const role = name => out.byRole[name]
  assert.equal(role('implementer').usd, hasSqlite ? 2 * 36.75 + 4 : 2 * 36.75)
  assert.equal(role('reviewer').usd, 36.75)
  assert.equal(role('lead').usd, 36.75)
  assert.deepEqual(role('reviewer').peakContext, { median: 3e6, max: 3e6 }, 'input and cache of the largest turn, without the output')
  assert.equal(role('unassigned').usd, 36.75)
  assert.equal(role('planner').usd, 36.75)
  assert.equal(role('implementer').hours, 0.5)
  assert.equal(out.totals.tokens.input, (hasSqlite ? 8 : 6) * 1e6)
  assert.equal(out.sources.claude.status, 'ok')
  assert.ok(out.byExecutorModel.some(e => e.model === 'claude-opus-5-5' && e.messages === 6))
  if (hasSqlite) {
    assert.deepEqual(out.copilotPrompts, { 'gpt-x': 2 })
    assert.deepEqual(out.unpriced, [{ provider: 'opencode', model: 'y-free', messages: 1 }])
    assert.equal(out.totals.usd, 6 * 36.75 + 4)
    assert.equal(out.totals.partial, true)
    assert.equal(role('lead').partial, true)
    assert.equal(role('reviewer').partial, false)
    assert.equal(out.byExecutorModel.find(e => e.model === 'y-free').usd, null)
    assert.equal(out.byExecutorModel.find(e => e.model === 'gpt-x').usd, 4)
  } else {
    assert.equal(out.totals.usd, 6 * 36.75)
  }
})

test('text output has the summary, role and source lines; without prices usd is unknown', t => {
  const f = fixture(t)
  writeClaude(f)
  writeHistory(f)
  const dir = path.join(f.home, 'cl', 'projects')
  const priced = run(f, ['--milestone', 'H1', '--sources', 'claude', '--claude-dir', dir, '--prices', writePrices(f)])
  assert.equal(priced.status, 0, priced.stderr)
  assert.match(priced.stdout, /^measure: H1 2026-12-01T09:00:00\.000Z -> 2026-12-01T18:00:00\.000Z$/m)
  assert.match(priced.stdout, /^merged tasks: 2 {3}api-equivalent: \$220\.50 \(\$110\.25 per merged task\) {3}tokens: in 6000000 out 6000000 cache-read 6000000 cache-write 6000000 {3}hours: 0\.5$/m)
  assert.match(priced.stdout, /^implementer: /m)
  assert.match(priced.stdout, /^sources: claude ok/m)
  const bare = run(f, ['--milestone', 'H1', '--sources', 'claude', '--claude-dir', dir])
  assert.equal(bare.status, 0, bare.stderr)
  assert.match(bare.stdout, /api-equivalent: unknown/)
  assert.match(bare.stdout, /next: pass --prices <models\.dev file> or run opencode models once/)
  const json = JSON.parse(run(f, ['--milestone', 'H1', '--sources', 'claude', '--claude-dir', dir, '--json']).stdout)
  assert.equal(json.totals.usd, null)
})

test('--since and --until use the window and count DONE lines inside it', t => {
  const f = fixture(t)
  writeClaude(f)
  const dir = path.join(f.home, 'cl', 'projects')
  const args = ['--sources', 'claude', '--claude-dir', dir, '--prices', writePrices(f), '--json']
  const all = JSON.parse(run(f, ['--since', '2026-12-01', '--until', '2026-12-02', ...args]).stdout)
  assert.equal(all.mergedTasks, 2)
  assert.equal(all.byRole.unassigned.sessions + all.byRole.lead.sessions, 6)
  const part = JSON.parse(run(f, ['--since', '2026-12-01T12:30:00Z', '--until', '2026-12-01T20:00:00Z', ...args]).stdout)
  assert.equal(part.mergedTasks, 1)
})

test('an unopened milestone, a bad usage or a directory outside git exit 2', t => {
  const f = fixture(t)
  assert.equal(run(f, ['--milestone', 'H7']).status, 2)
  assert.equal(run(f, []).status, 2)
  assert.equal(run(f, ['--milestone', 'H1', '--since', '2026-12-01']).status, 2)
  assert.equal(run(f, ['--since', 'nonsense']).status, 2)
  const r = run(f, ['--milestone', 'H1'], { cwd: f.root })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /next:/)
})

test('without node:sqlite opencode is skipped: exit 3 alone, 0 next to another source', t => {
  const f = fixture(t)
  writeClaude(f)
  const env = { CUADRILLA_NO_SQLITE: '1' }
  const dir = path.join(f.home, 'cl', 'projects')
  const db = path.join(f.home, 'oc.db')
  fs.writeFileSync(db, '')
  const only = run(f, ['--milestone', 'H1', '--sources', 'opencode', '--opencode-db', db], { env })
  assert.equal(only.status, 3)
  assert.match(only.stderr, /next:/)
  const both = run(f, ['--milestone', 'H1', '--sources', 'claude,opencode', '--claude-dir', dir, '--opencode-db', db], { env })
  assert.equal(both.status, 0, both.stderr)
  assert.match(both.stdout, /opencode skipped: opencode: node:sqlite needs Node >= 22\.13/)
})

test('a source that does not exist is reported as missing', t => {
  const f = fixture(t)
  const r = run(f, ['--milestone', 'H1', '--sources', 'claude', '--claude-dir', path.join(f.home, 'nope')])
  assert.equal(r.status, 3)
  assert.match(r.stdout + r.stderr, /claude missing/)
})

test('Claude Code subagent logs record the lead directory and are reported as subagent, not lead', t => {
  const f = fixture(t)
  writeClaude(f)
  const sub = path.join(f.home, 'cl', 'projects', 'p', 'lead', 'subagents')
  fs.mkdirSync(sub, { recursive: true })
  fs.writeFileSync(path.join(sub, 'agent-1.jsonl'), claudeLine('s1', '2026-12-01T09:40:00Z', f.repo, 'lead', 'main') + '\n')
  const r = run(f, ['--milestone', 'H1', '--sources', 'claude', '--claude-dir', path.join(f.home, 'cl', 'projects'), '--prices', writePrices(f), '--json'])
  assert.equal(r.status, 0, r.stderr)
  const out = JSON.parse(r.stdout)
  assert.equal(out.byRole.subagent.usd, 36.75)
  assert.equal(out.byRole.lead.sessions, 1)
})

test('--help states the limits', t => {
  const f = fixture(t)
  const r = run(f, ['--help'])
  assert.equal(r.status, 0)
  assert.match(r.stdout, /subagent/)
})
