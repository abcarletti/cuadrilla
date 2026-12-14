import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { opencodeDb, readOpencodeUsage, sqliteSupported } from './usage-opencode.mjs'

const hasSqlite = await import('node:sqlite').then(() => true, () => false)
const skip = hasSqlite ? false : 'node:sqlite is not available'

const tmp = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-usage-opencode-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const T = iso => Date.parse(iso)
async function makeDb(file, rows) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE message (id text PRIMARY KEY, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL)')
  const insert = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)')
  rows.forEach((r, i) => insert.run(`m${i}`, r.session, r.at, r.at, JSON.stringify(r.data)))
  db.close()
}
const assistant = (providerID, modelID, cwd, tokens = {}) => ({
  role: 'assistant', providerID, modelID, path: { cwd, root: cwd }, cost: 0.5,
  tokens: { input: 10, output: 20, reasoning: 0, cache: { read: 30, write: 40 }, ...tokens },
})
const user = providerID => ({ role: 'user', model: { providerID, modelID: 'gpt-x' } })
const window = { from: T('2026-12-01T00:00:00Z'), to: T('2026-12-02T00:00:00Z'), inProject: cwd => cwd.startsWith('/p/') }

test('opencodeDb follows XDG_DATA_HOME, else the home', () => {
  assert.equal(opencodeDb({ XDG_DATA_HOME: '/d' }, '/h'), '/d/opencode/opencode.db')
  assert.equal(opencodeDb({}, '/h'), '/h/.local/share/opencode/opencode.db')
})

test('reads messages and Copilot prompts without changing the database', { skip }, async t => {
  const file = path.join(tmp(t), 'opencode.db')
  await makeDb(file, [
    { session: 'a', at: T('2026-12-01T10:00:00Z'), data: assistant('github-copilot', 'gpt-x', '/p/wt/feat/h1-a') },
    { session: 'a', at: T('2026-12-01T10:01:00Z'), data: user('github-copilot') },
    { session: 'a', at: T('2026-12-01T10:02:00Z'), data: user('github-copilot') },
    { session: 'a', at: T('2026-12-01T10:03:00Z'), data: user('opencode') },
    { session: 'b', at: T('2026-12-01T11:00:00Z'), data: assistant('opencode', 'y-free', '/p/wt/feat/h1-a') },
    { session: 'c', at: T('2026-12-01T11:00:00Z'), data: assistant('opencode', 'z', '/elsewhere') },
    { session: 'c', at: T('2026-12-01T11:01:00Z'), data: user('github-copilot') },
    { session: 'a', at: T('2026-11-01T11:00:00Z'), data: assistant('opencode', 'old', '/p/x') },
  ])
  const before = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const { messages, prompts } = await readOpencodeUsage(file, window)
  const after = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  assert.equal(after, before)
  assert.equal(messages.length, 2)
  assert.deepEqual(messages[0], {
    source: 'opencode', session: 'a', at: T('2026-12-01T10:00:00Z'), model: 'gpt-x', provider: 'github-copilot', cwd: '/p/wt/feat/h1-a',
    branch: null, input: 10, output: 20, cacheRead: 30, cacheWrite: 40, costUsd: 0.5,
  })
  assert.equal(prompts.length, 2)
  assert.deepEqual(prompts[0], { session: 'a', at: T('2026-12-01T10:01:00Z'), model: 'gpt-x' })
})

test('CUADRILLA_NO_SQLITE makes it throw an environment fault', async t => {
  const prev = process.env.CUADRILLA_NO_SQLITE
  process.env.CUADRILLA_NO_SQLITE = '1'
  t.after(() => { if (prev === undefined) delete process.env.CUADRILLA_NO_SQLITE; else process.env.CUADRILLA_NO_SQLITE = prev })
  await assert.rejects(readOpencodeUsage('/nowhere.db', window), e => e.envFault === true && /node:sqlite needs Node >= 22.13/.test(e.message))
})

test('reasoning tokens are added to the output', { skip }, async t => {
  const file = path.join(tmp(t), 'opencode.db')
  await makeDb(file, [{ session: 'a', at: T('2026-12-01T10:00:00Z'), data: assistant('opencode', 'm', '/p/x', { output: 20, reasoning: 5 }) }])
  const { messages } = await readOpencodeUsage(file, window)
  assert.equal(messages[0].output, 25)
})

test('sqliteSupported needs Node 22.13', () => {
  assert.equal(sqliteSupported('22.12.0'), false)
  assert.equal(sqliteSupported('22.13.0'), true)
  assert.equal(sqliteSupported('24.0.0'), true)
  assert.equal(sqliteSupported('20.19.0'), false)
})
