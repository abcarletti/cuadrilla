// Reads opencode usage from its SQLite database, read-only (`node:sqlite`, loaded on demand: it needs Node >= 22.13).
import path from 'node:path'

export const opencodeDb = (env = process.env, home = '') => path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'opencode', 'opencode.db')

// `readOnly` arrived in Node 22.12 and the module is stable enough from 22.13.
export function sqliteSupported(version) {
  const [major, minor] = version.split('.').map(Number)
  return major > 22 || (major === 22 && minor >= 13)
}

async function loadSqlite() {
  const fault = cause => Object.assign(new Error('opencode: node:sqlite needs Node >= 22.13', { cause }), { envFault: true })
  if (process.env.CUADRILLA_NO_SQLITE === '1' || !sqliteSupported(process.versions.node)) throw fault()
  // Silence only the ExperimentalWarning of the sqlite module while it loads.
  const emit = process.emitWarning
  process.emitWarning = (warning, ...rest) => {
    const type = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type ?? warning?.name
    if (type === 'ExperimentalWarning' && /sqlite/i.test(String(warning?.message ?? warning))) return
    return emit.call(process, warning, ...rest)
  }
  try {
    return await import('node:sqlite')
  } catch (error) {
    throw fault(error)
  } finally {
    process.emitWarning = emit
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
        // Reasoning tokens are billed as output and reported apart.
        output: (data.tokens.output ?? 0) + (data.tokens.reasoning ?? 0),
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
