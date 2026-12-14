// Reads Claude Code usage from its session logs (`<projects>/<folder>/*.jsonl` and `<folder>/*/subagents/*.jsonl`).
// Read-only. One entry per `message.id`: the same message is logged in several lines while it streams, and the line
// with the largest `output_tokens` is the final one (H9).
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

export const CLAUDE_LIMIT = 'Claude Code subagent logs record the lead\'s directory and are reported as role "subagent".'

export const claudeProjectsDir = (env = process.env, home = '') => path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects')

// A file last written before `from` cannot hold a message of the window: skipping it saves reading gigabytes.
function* logFiles(dir, from) {
  const fresh = file => fs.statSync(file).mtimeMs >= from
  for (const folder of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue
    const base = path.join(dir, folder.name)
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        if (fresh(path.join(base, entry.name))) yield { file: path.join(base, entry.name), subagent: null }
      }
      else if (entry.isDirectory()) {
        const sub = path.join(base, entry.name, 'subagents')
        if (!fs.existsSync(sub)) continue
        for (const f of fs.readdirSync(sub)) if (f.endsWith('.jsonl') && fresh(path.join(sub, f))) yield { file: path.join(sub, f), subagent: f.slice(0, -'.jsonl'.length) }
      }
    }
  }
}

// `from` and `to` are epoch milliseconds; `inProject(cwd)` says whether a working directory belongs to the project.
export async function readClaudeUsage(dir, { from, to, inProject }) {
  const byId = new Map()
  for (const { file, subagent } of logFiles(dir, from)) {
    const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })
    for await (const text of lines) {
      if (!text.includes('"assistant"')) continue
      let o
      try {
        o = JSON.parse(text)
      } catch {
        continue
      }
      const message = o?.message
      if (o?.type !== 'assistant' || !message?.usage || !message.id || message.model === '<synthetic>') continue
      const at = Date.parse(o.timestamp)
      if (!(at >= from && at <= to) || !inProject(o.cwd ?? '')) continue
      const u = message.usage
      const entry = {
        source: 'claude',
        session: subagent === null ? o.sessionId : `${o.sessionId}/${subagent}`,
        at,
        model: message.model,
        provider: 'anthropic',
        cwd: o.cwd,
        branch: o.gitBranch ?? null,
        input: u.input_tokens ?? 0,
        output: u.output_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0,
        cacheWrite: u.cache_creation_input_tokens ?? 0,
        // Part of `cacheWrite` written with the 1-hour lifetime (priced higher); 0 when the log has no breakdown.
        cacheWrite1h: Math.min(u.cache_creation?.ephemeral_1h_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0),
        subagent: subagent !== null,
        // Subagent logs record the lead's working directory, so the path cannot tell them from the lead.
        roleHint: subagent !== null ? 'subagent' : null,
        costUsd: null,
      }
      const seen = byId.get(message.id)
      if (!seen || entry.output > seen.output) byId.set(message.id, entry)
    }
  }
  return [...byId.values()]
}
