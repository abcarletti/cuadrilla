// Measures what a milestone (or a date window) cost: API-equivalent dollars, tokens and hours per role and per
// executor/model, from the session logs of the tools; plus the minutes of each kind of validation, from the run memory,
// and the reviews that sent a task back, from the assignments. It only reads: never writes a log, a database or the project.
//
// Usage: node .coordinacion/scripts/measure.mjs (--milestone <H> | --since <date> [--until <date>])
//          [--sources claude,opencode] [--claude-dir <dir>] [--opencode-db <file>] [--prices <file>] [--json]
// Runs in any worktree; the project is the main tree. Exit codes: 0 ok, 2 usage, not a git repository or milestone
// never opened, 3 every requested source failed for the environment.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { ESTADO, linesAfterMarker, milestoneState, statusEntries } from './lib/evidence.mjs'
import { WORKTREES_DIR } from './lib/machine-dir.mjs'
import { readHistory } from './lib/registry.mjs'
import { readRuns, runsFile } from './lib/runs.mjs'
import { git, lineCommit, lineCommitTime } from './lib/status-commit.mjs'
import { apiProvider, loadPrices, priceOf, pricesFile, usdOf } from './lib/prices.mjs'
import { CLAUDE_LIMIT, claudeProjectsDir, readClaudeUsage } from './lib/usage-claude.mjs'
import { opencodeDb, readOpencodeUsage } from './lib/usage-opencode.mjs'

const NAME = 'measure'
const SOURCES = ['claude', 'opencode']
const LIMITS = `Limits: sessions in the main tree are the lead. ${CLAUDE_LIMIT} A model with no price in the catalogue is "unpriced" and makes the totals partial; a price of 0 (free models) counts as $0.`
const USAGE = `usage: ${NAME}.mjs (--milestone <H> | --since <date> [--until <date>]) [--sources claude,opencode] [--claude-dir <dir>] [--opencode-db <file>] [--prices <file>] [--json]`

function fail(code, message, next) {
  console.error(`${NAME}: ${message}`)
  if (next) console.error(`next: ${next}`)
  process.exit(code)
}

const real = p => {
  try {
    return fs.realpathSync(p)
  } catch {
    return p
  }
}
const within = (p, dir) => p === dir || p.startsWith(dir + path.sep)
const inside = (p, dir) => within(p, dir) || within(real(p), real(dir))

function parseDate(text, flag) {
  const ms = Date.parse(text)
  if (Number.isNaN(ms)) fail(2, `${flag} «${text}» is not a date`, 'use an ISO date or time, such as 2026-12-01 or 2026-12-01T09:00:00Z')
  return ms
}

const zero = () => ({ usd: 0, partial: false, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, hours: 0, sessions: 0, messages: 0 })
// An unpriced message adds its tokens but no dollars, and marks the bucket partial: it is never counted as $0.
function add(bucket, entry, usd) {
  for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) bucket.tokens[k] += entry[k]
  bucket.messages++
  if (usd === null) bucket.partial = true
  else bucket.usd += usd
}
const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits

async function main() {
  let values
  try {
    ;({ values } = parseArgs({
      args: process.argv.slice(2),
      options: {
        milestone: { type: 'string' }, since: { type: 'string' }, until: { type: 'string' }, sources: { type: 'string' },
        'claude-dir': { type: 'string' }, 'opencode-db': { type: 'string' }, prices: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
      },
    }))
  } catch (error) {
    fail(2, error.message, USAGE)
  }
  if (values.help) {
    console.log(`${USAGE}\n${LIMITS}`)
    return
  }
  if ((values.milestone === undefined) === (values.since === undefined)) fail(2, 'pass exactly one of --milestone and --since', USAGE)
  if (values.until !== undefined && values.since === undefined) fail(2, '--until needs --since', USAGE)
  if (values.milestone !== undefined && !/^H\d+[A-Z]?$/.test(values.milestone)) fail(2, `«${values.milestone}» is not a milestone (H2C, H3...)`, USAGE)
  const sources = (values.sources ?? SOURCES.join(',')).split(',').map(s => s.trim())
  for (const s of sources) if (!SOURCES.includes(s)) fail(2, `unknown source «${s}»`, `use --sources ${SOURCES.join(',')}`)
  const now = Date.now()
  const since = values.since === undefined ? null : parseDate(values.since, '--since')
  const until = values.until === undefined ? now : parseDate(values.until, '--until')

  // The project is the main tree, wherever the script runs from.
  let main
  try {
    main = git('worktree', 'list', '--porcelain').split('\n')[0].replace(/^worktree /, '')
  } catch {
    fail(2, 'not inside a git repository', 'run it from the project or one of its worktrees')
  }
  process.chdir(main)
  let config
  try {
    config = loadConfig(main)
  } catch (error) {
    fail(2, error.message, 'run the init of the project first')
  }
  let entries
  try {
    entries = statusEntries(linesAfterMarker(fs.readFileSync(path.join(main, ESTADO), 'utf8'), config.language), config.areas)
  } catch (error) {
    fail(2, error.code === 'ENOENT' ? `missing ${ESTADO}` : error.message, `check ${ESTADO}`)
  }

  let from
  let to
  let label
  if (values.milestone !== undefined) {
    const opening = entries.find(e => e.label === values.milestone && e.kind === 'ABIERTO')
    if (!opening) fail(2, `${values.milestone} was never opened`, 'open it with open-milestone.mjs, or pass --since')
    from = lineCommitTime(opening)
    const closing = entries.findLast(e => e.label === values.milestone && e.kind === 'CERRADO')
    to = closing && milestoneState(entries, values.milestone) === 'CERRADO' ? lineCommitTime(closing) : now
    if (from === null) fail(2, `the ABIERTO line of ${values.milestone} is not committed`, 'commit estado.md and rerun')
    to ??= now
    label = values.milestone
  } else {
    from = since
    to = until
    label = 'window'
  }

  const mergedTasks = entries.filter(e => {
    if (e.kind !== 'DONE') return false
    const at = lineCommitTime(e)
    return at !== null && at >= from && at <= to
  }).length

  // Until 1.4 the worktrees lived next to the project; their sessions still count in old windows.
  const taskTrees = path.join(main, WORKTREES_DIR)
  const worktreesDir = path.join(path.dirname(main), `${path.basename(main)}-worktrees`)
  const inProject = cwd => cwd !== '' && (inside(cwd, main) || inside(cwd, worktreesDir))
  const window = { from, to, inProject }

  const state = {}
  const messages = []
  let prompts = []
  const env = process.env
  const home = os.homedir()
  for (const source of sources) {
    try {
      if (source === 'claude') {
        const dir = values['claude-dir'] ?? claudeProjectsDir(env, home)
        if (!fs.existsSync(dir)) {
          state.claude = { status: 'missing', reason: `${dir} does not exist` }
          continue
        }
        messages.push(...await readClaudeUsage(dir, window))
        state.claude = { status: 'ok' }
      } else {
        const file = values['opencode-db'] ?? opencodeDb(env, home)
        if (!fs.existsSync(file)) {
          state.opencode = { status: 'missing', reason: `${file} does not exist` }
          continue
        }
        const found = await readOpencodeUsage(file, window)
        messages.push(...found.messages)
        prompts = found.prompts
        state.opencode = { status: 'ok' }
      }
    } catch (error) {
      if (!error.envFault) fail(2, `${source}: ${error.message}`, 'check the path of the source and rerun')
      state[source] = { status: 'skipped', reason: error.message }
    }
  }
  if (sources.every(s => state[s].status !== 'ok')) {
    console.error(`${NAME}: no source could be read (${sources.map(s => `${s} ${state[s].status}: ${state[s].reason}`).join('; ')})`)
    console.error('next: pass --claude-dir or --opencode-db, or use Node >= 22.13 for opencode')
    process.exit(3)
  }

  let prices
  try {
    prices = loadPrices(values.prices ?? pricesFile(env, home))
  } catch (error) {
    fail(2, error.message, 'pass --prices <models.dev file>')
  }
  if (values.prices !== undefined && prices === null) fail(2, `${values.prices} does not exist`, 'pass --prices <models.dev file>')

  const history = readHistory(path.join(main, '.coordinacion', 'asignaciones.jsonl'))

  // Where the clock went: minutes per kind of validation (and of those, waiting for a lock), from the run memory; and
  // how often a review sent the task back, from the assignments.
  const validation = {}
  for (const r of readRuns(runsFile(main)).records) {
    const at = Date.parse(r.at)
    if (typeof r.seconds !== 'number' || at < from || at > to) continue
    const v = validation[r.kind] ??= { runs: 0, red: 0, minutes: 0, waitMinutes: 0, by: {} }
    v.runs++
    if (r.ok === false) v.red++
    v.minutes += r.seconds / 60
    v.waitMinutes += (r.waitSeconds ?? 0) / 60
    const by = [r.by ?? 'unknown', r.role].filter(Boolean).join('/')
    v.by[by] = (v.by[by] ?? 0) + 1
  }
  for (const v of Object.values(validation)) Object.assign(v, { minutes: round(v.minutes, 1), waitMinutes: round(v.waitMinutes, 1) })
  const reviewed = history.filter(a => a.role === 'reviewer' && (a.findings || Number.isInteger(a.rounds)) && Date.parse(a.at) >= from && Date.parse(a.at) <= to)
  const withRounds = reviewed.filter(a => Number.isInteger(a.rounds))
  const withoutResult = history.filter(a => a.role === 'reviewer' && ['green', 'red'].includes(a.status) && !a.findings && !Number.isInteger(a.rounds) && Date.parse(a.at) >= from && Date.parse(a.at) <= to).length
  const counted = {}
  for (const a of reviewed) for (const c of a.causes ?? []) counted[c] = (counted[c] ?? 0) + 1
  const causes = Object.fromEntries(Object.entries(counted).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)))
  const reviews = {
    tasks: reviewed.length,
    sentBack: reviewed.filter(a => a.rounds > 1 || (a.findings?.high ?? 0) + (a.findings?.medium ?? 0) > 0).length,
    rounds: withRounds.length === 0 ? null : withRounds.reduce((n, a) => n + a.rounds, 0),
    withRounds: withRounds.length,
    withoutResult,
    causes,
  }

  // Group by session: its working directory, branch, first and last message.
  const sessions = new Map()
  for (const m of messages) {
    const key = `${m.source}\0${m.session}`
    const s = sessions.get(key) ?? { source: m.source, cwd: m.cwd, branch: m.branch, roleHint: m.roleHint ?? null, first: m.at, last: m.at, messages: [] }
    if (m.at < s.first) Object.assign(s, { first: m.at, cwd: m.cwd, branch: m.branch })
    s.last = Math.max(s.last, m.at)
    s.messages.push(m)
    sessions.set(key, s)
  }

  function roleOf(s) {
    if (inside(s.cwd, main) && !inside(s.cwd, taskTrees)) return s.roleHint ?? 'lead'
    const cwdReal = real(s.cwd)
    const prefix = s.source === 'claude' ? 'claude' : 'opencode'
    const candidates = history.filter(a => {
      if (!String(a.executor).startsWith(prefix) || !a.openedAt || Date.parse(a.openedAt) > s.first) return false
      if (a.worktree) return within(s.cwd, a.worktree) || within(cwdReal, real(a.worktree))
      return s.branch !== null && a.branch === s.branch
    })
    if (candidates.length === 0) return 'unassigned'
    return candidates.reduce((best, a) => (Date.parse(a.openedAt) >= Date.parse(best.openedAt) ? a : best)).role
  }

  const spread = values => {
    const sorted = values.toSorted((a, b) => a - b)
    return { median: sorted[Math.floor((sorted.length - 1) / 2)], max: sorted.at(-1) }
  }

  const totals = zero()
  const byRole = {}
  const byExecutorModel = new Map()
  const peaks = {}
  const unpriced = new Map()
  for (const s of sessions.values()) {
    const role = roleOf(s)
    const bucket = byRole[role] ??= zero()
    bucket.sessions++
    // What the largest turn of the session read: its context at its fullest.
    ;(peaks[role] ??= []).push(Math.max(...s.messages.map(m => m.input + m.cacheRead + m.cacheWrite)))
    totals.sessions++
    const hours = (s.last - s.first) / 3.6e6
    bucket.hours += hours
    totals.hours += hours
    for (const m of s.messages) {
      const price = priceOf(prices, m.model, m.provider)
      const usd = price === null ? null : usdOf(m, price)
      if (price === null) {
        const key = `${m.provider}/${m.model}`
        const u = unpriced.get(key) ?? { provider: m.provider, model: m.model, messages: 0 }
        u.messages++
        unpriced.set(key, u)
      }
      add(bucket, m, usd)
      add(totals, m, usd)
      const key = `${m.source}\0${m.provider}\0${m.model}`
      const row = byExecutorModel.get(key) ?? { source: m.source, provider: m.provider, model: m.model, ...zero() }
      add(row, m, usd)
      byExecutorModel.set(key, row)
    }
  }
  // A model row with an unpriced message is wholly unpriced (one model, one price): usd null, not 0.
  const finish = (b, single = false) => ({
    ...b,
    hours: round(b.hours, 1),
    usd: prices === null || (single && b.partial) ? null : round(b.usd, 6),
  })
  const usdKnown = prices !== null
  const result = {
    window: { label, from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    mergedTasks,
    totals: { usd: usdKnown ? round(totals.usd, 6) : null, partial: usdKnown && totals.partial, tokens: totals.tokens, hours: round(totals.hours, 1), sessions: totals.sessions },
    byRole: Object.fromEntries(Object.entries(byRole).map(([k, v]) => [k, { ...finish(v), peakContext: spread(peaks[k]) }])),
    byExecutorModel: [...byExecutorModel.values()].map(b => finish(b, true)),
    validation,
    reviews,
    copilotPrompts: prompts.reduce((acc, p) => ({ ...acc, [p.model]: (acc[p.model] ?? 0) + 1 }), {}),
    unpriced: [...unpriced.values()],
    sources: state,
  }

  if (values.json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  const usd = (v, partial = false) => (v === null ? 'unknown' : `$${v.toFixed(2)}${partial ? ' (partial: some models unpriced)' : ''}`)
  const tok = t => `in ${t.input} out ${t.output} cache-read ${t.cacheRead} cache-write ${t.cacheWrite}`
  const perTask = result.totals.usd !== null && mergedTasks > 0 ? ` (${usd(result.totals.usd / mergedTasks)} per merged task)` : ''
  const thousands = n => `${Math.round(n / 1000)}k`
  const out = [
    `measure: ${label} ${result.window.from} -> ${result.window.to}`,
    `merged tasks: ${mergedTasks}   api-equivalent: ${usd(result.totals.usd, result.totals.partial)}${perTask}   tokens: ${tok(totals.tokens)}   hours: ${result.totals.hours}`,
  ]
  for (const [role, b] of Object.entries(result.byRole)) out.push(`${role}: ${usd(b.usd, b.partial)}   ${tok(b.tokens)}   hours ${b.hours}   sessions ${b.sessions}   context at its fullest: median ${thousands(b.peakContext.median)}, max ${thousands(b.peakContext.max)}`)
  for (const b of result.byExecutorModel) out.push(`${b.source} ${b.provider}/${b.model}: ${usd(b.usd)}   ${tok(b.tokens)}   messages ${b.messages}`)
  for (const [kind, v] of Object.entries(validation)) out.push(`validation ${kind}: ${v.minutes} min (${v.waitMinutes} waiting for a lock)   runs ${v.runs}   red ${v.red}   by ${Object.entries(v.by).map(([k, n]) => `${k} ${n}`).join(', ')}`)
  if (reviews.tasks > 0) out.push(`reviews: ${reviews.tasks} tasks, ${reviews.sentBack} sent back${reviews.rounds === null ? '' : `, ${reviews.rounds} rounds in ${reviews.withRounds} of them`}`)
  if (reviews.withoutResult > 0) out.push(`reviews not counted: ${reviews.withoutResult} recorded without findings or rounds`)
  if (Object.keys(reviews.causes).length > 0) out.push(`review causes: ${Object.entries(reviews.causes).map(([c, n]) => `${c} ${n}`).join(', ')}   (tasks sent back for each)`)
  for (const [model, n] of Object.entries(result.copilotPrompts)) out.push(`copilot prompts: ${model} ${n}`)
  for (const u of result.unpriced) out.push(`unpriced: ${u.provider}/${u.model} (${u.messages} messages)`)
  out.push(`sources: ${sources.map(s => `${s} ${state[s].status}${state[s].reason ? `: ${state[s].reason}` : ''}`).join(', ')}`)
  if (!usdKnown) out.push('next: pass --prices <models.dev file> or run opencode models once')
  console.log(out.join('\n'))
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
