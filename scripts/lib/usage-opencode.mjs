// Reads opencode usage from its SQLite database, read-only (`node:sqlite`, loaded on demand: it needs Node >= 22.13).
import path from 'node:path'

export const opencodeDb = (env = process.env, home = '') => path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'opencode', 'opencode.db')

async function loadSqlite() {
  const fault = cause => Object.assign(new Error('opencode: node:sqlite needs Node >= 22.13', { cause }), { envFault: true })
  if (process.env.CUADRILLA_NO_SQLITE === '1') throw fault()
  try {
    return await import('node:sqlite')
  } catch (error) {
    throw fault(error)
  }
}

// -> `{ messages, prompts }`: assistant messages with their tokens, and the Copilot prompts (user messages whose model
// provider is `github-copilot`, H7). Only sessions with an assistant message inside the project are kept.
export async function readOpencodeUsage(file, { from, to, inProject }) {
  const { DatabaseSync } = await loadSqlite()
  const db = new DatabaseSync(file, { readOnly: true })
  let rows
  try {
    rows = db.prepare('SELECT session_id, time_created, data FROM message WHERE time_created BETWEEN ? AND ? ORDER BY time_created').all(from, to)
  } finally {
    db.close()
  }
  const messages = []
  const users = []
  for (const row of rows) {
    let data
    try {
      data = JSON.parse(row.data)
    } catch {
      continue
    }
    if (data.role === 'assistant' && data.tokens) {
      const cwd = data.path?.cwd ?? ''
      if (!inProject(cwd)) continue
      messages.push({
        source: 'opencode',
        session: row.session_id,
        at: row.time_created,
        model: data.modelID,
        provider: data.providerID,
        cwd,
        branch: null,
        input: data.tokens.input ?? 0,
        output: data.tokens.output ?? 0,
        cacheRead: data.tokens.cache?.read ?? 0,
        cacheWrite: data.tokens.cache?.write ?? 0,
        costUsd: data.cost ?? null,
      })
    } else if (data.role === 'user' && data.model?.providerID === 'github-copilot') {
      users.push({ session: row.session_id, at: row.time_created, model: data.model.modelID })
    }
  }
  const sessions = new Set(messages.map(m => m.session))
  return { messages, prompts: users.filter(p => sessions.has(p.session)) }
}
