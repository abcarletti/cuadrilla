// The dispatch policy (section 5.3 of the design) as code: given the executor registry, a request (role, level, type,
// milestone, task…), the assignment history of the project and its config, `pick` chooses an executor and a model and
// fills its command. Pure: no file, clock or process access (`request.now` gives the time).
// The hard filters (one strong implementation per milestone, review history, maxParallel) run before the independence
// tier on purpose: an independent but saturated or excluded executor is never chosen; the tier is picked among the rest.
import path from 'node:path'
import { OPENCODE_WORKER_PREFIX } from './executors-known.mjs'

export const LEVELS = ['light', 'medium', 'strong', 'max']
// The milestone plans write the levels in Spanish; both spellings are accepted.
const LEVEL_ALIASES = { ligero: 'light', medio: 'medium', fuerte: 'strong', maximo: 'max' }
const BILLING_RANK = { free: 0, subscription: 1, metered: 2 }
const STATUS_RANK = { verified: 0, experimental: 1 }
const REVIEW_ROLES = ['reviewer', 'design-reviewer', 'plan-reviewer']
const OPEN_WINDOW_MS = 12 * 3600 * 1000
const LAST_IMPLEMENTATIONS = 5
const BAD_REVIEWS = 2

// English level for an English or Spanish one; null if it is neither.
export function normalizeLevel(level) {
  if (typeof level !== 'string') return null
  if (LEVELS.includes(level)) return level
  return LEVEL_ALIASES[level] ?? null
}

const rank = level => LEVELS.indexOf(level)

export const effortOf = level => (level === 'strong' || level === 'max' ? 'high' : 'medium')

// Provider of a model name: from its first path segment (`anthropic/…`, `~openai/…`), else from known prefixes, else
// the first segment of the name.
export function providerOfModel(model) {
  const name = String(model).toLowerCase()
  if (name.includes('/')) return name.split('/')[0].replace(/^~/, '')
  if (name.startsWith('claude-')) return 'anthropic'
  if (name.startsWith('gpt-') || /^o\d/.test(name)) return 'openai'
  if (name.startsWith('gemini-')) return 'google'
  if (name.startsWith('deepseek-')) return 'deepseek'
  return name.split('-')[0]
}

export const providerOf = (executor, model) => (!executor?.provider || executor.provider === 'per-model' ? providerOfModel(model) : executor.provider)

const SAFE_MODEL = /^[A-Za-z0-9._:/~@+-]+$/
const UNSAFE_BRIEF = /["$`\\\n\r]/
const UNSAFE_MAIN = /['"$`\\\n\r]/

// Fills `{model}`, `{effort}` and, when given, `{brief}` (an absolute path without shell-active characters, since the
// command runs under `sh -c` with the brief inside double quotes) and `{main}` (the absolute path of the main tree,
// inside single quotes: required when the template has it).
export function fillCommand(template, { model, effort, brief, main }) {
  if (!SAFE_MODEL.test(model)) throw new Error(`model name ${JSON.stringify(model)} has characters not allowed in a command`)
  let command = template.replaceAll('{model}', model).replaceAll('{effort}', effort)
  if (command.includes('{main}')) {
    if (main === undefined || main === null || main === '') throw new Error('the command needs the main tree path ({main}) and none was given')
    if (!main.startsWith('/')) throw new Error(`the main tree path must be absolute: ${main}`)
    if (UNSAFE_MAIN.test(main)) throw new Error(`the main tree path has characters not allowed in a command (' " $ \` \\ or a line break): ${main}`)
    command = command.replaceAll('{main}', main)
  }
  if (brief !== undefined && brief !== null) {
    if (!brief.startsWith('/')) throw new Error(`--brief must be an absolute path: ${brief}`)
    if (UNSAFE_BRIEF.test(brief)) throw new Error(`the brief path has characters not allowed in a command (" $ \` \\ or a line break): ${brief}`)
    command = command.replaceAll('{brief}', brief)
  }
  return command
}

// The words of a command line, with '…' and "…" quoting (enough for the registry's templates).
export function commandTokens(command) {
  const out = []
  let current = null
  let quote = null
  for (const ch of String(command ?? '')) {
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
    } else if (ch === "'" || ch === '"') {
      quote = ch
      current ??= ''
    } else if (/\s/.test(ch)) {
      if (current !== null) out.push(current)
      current = null
    } else current = (current ?? '') + ch
  }
  if (current !== null) out.push(current)
  return out
}

// The program a command runs: the basename of its first word that is neither `env`, an option of it nor a variable
// assignment.
export function binaryOf(tokens) {
  const word = tokens.find(w => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) && w !== 'env' && !w.startsWith('-'))
  return word ? path.basename(word) : null
}

// True for an opencode executor: its id starts with `opencode`, its command runs an `opencode` word, or the program of
// its command is `opencode` (also through an absolute path).
export const isOpencodeExecutor = (id, executor) => String(id).startsWith('opencode')
  || /(^|[\s;&|])opencode\s/.test(executor?.command ?? '')
  || binaryOf(commandTokens(executor?.command)) === 'opencode'

// An opencode executor whose command does not start with the worker prefix would run with the project's permissions.
const lacksWorkerPrefix = (id, executor) => isOpencodeExecutor(id, executor) && !(executor.command ?? '').startsWith(OPENCODE_WORKER_PREFIX)

// `<id>/<model>` (the model may contain `/`) → { executor, model }; null when absent.
export function parseImplementedBy(value) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'object') return value
  const slash = value.indexOf('/')
  if (slash <= 0 || slash === value.length - 1) throw new Error(`--implemented-by must be <executor id>/<model>: ${value}`)
  return { executor: value.slice(0, slash), model: value.slice(slash + 1) }
}

const hasBadFindings = line => (line.findings?.high ?? 0) > 0 || (line.findings?.medium ?? 0) > 0

// Rule 6: two or more reviews with high or medium findings against `id` among its last 5 implementations of `type`.
function badRecord(id, type, history) {
  const implementations = history
    .filter(l => l.role === 'implementer' && l.executor === id && l.type === type && l.status !== 'env-fault')
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, LAST_IMPLEMENTATIONS)
  const tasks = new Set(implementations.map(l => `${l.milestone}\u0000${l.task}`))
  const bad = history.filter(l => l.role === 'reviewer' && l.of === id && l.type === type && l.status !== 'env-fault'
    && tasks.has(`${l.milestone}\u0000${l.task}`) && hasBadFindings(l))
  return bad.length >= BAD_REVIEWS
}

// Rule 7: as many `open` assignments younger than 12 h as `maxParallel`.
function saturated(id, executor, history, now) {
  if (!Number.isInteger(executor.maxParallel)) return false
  const open = history.filter(l => l.executor === id && l.status === 'open' && now - Date.parse(l.at) < OPEN_WINDOW_MS)
  return open.length >= executor.maxParallel
}

const byCost = (a, b) => (BILLING_RANK[a.executor.billing] ?? 3) - (BILLING_RANK[b.executor.billing] ?? 3)
  || (STATUS_RANK[a.executor.status] ?? 2) - (STATUS_RANK[b.executor.status] ?? 2)
  || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// Chooses an executor. `request`: { role, level, type, milestone, task?, implementedBy? ("<id>/<model>"), brief?,
// main? (absolute path of the main tree, for `{main}`), override?, now? }. `projectConfig`: the validated `cuadrilla.json` (only `executors.allowed` and `executors.prefer` are
// read). Returns { executor, model, provider, level, command, argv, reason }, or { error, next } when the policy refuses
// (`no-candidates`, `strong-limit`, `excluded`). Throws on a malformed request.
export function pick(registry, request, history = [], projectConfig = {}) {
  const { role, type, milestone, task } = request
  const now = request.now ?? Date.now()
  const override = request.override ? String(request.override) : null
  const settings = projectConfig?.executors ?? {}
  const implementedBy = parseImplementedBy(request.implementedBy)
  const reasons = []

  let level = request.level === undefined || request.level === null ? null : normalizeLevel(request.level)
  if (request.level !== undefined && request.level !== null && !level) throw new Error(`unknown level ${request.level} (light|medium|strong|max or ligero|medio|fuerte|maximo)`)
  if (role !== 'auditor' && !level) throw new Error('--level is required')
  if (role === 'reviewer' && type === 'seguridad' && rank(level) < rank('strong')) {
    level = 'strong'
    reasons.push('seguridad review: level raised to strong')
  }

  // 1. The project allow-list; an experimental executor only when the list names it (D12). 2. Not missing, an opencode
  // executor only with the worker prefix (D17), with the level, and with `design` for design work.
  const allowed = Array.isArray(settings.allowed) ? settings.allowed : null
  let entries = Object.entries(registry.executors ?? {}).filter(([, e]) => !e.missing)
  if (allowed) entries = entries.filter(([id]) => allowed.includes(id))
  const experimental = entries.filter(([id, e]) => e.status === 'experimental' && !allowed?.includes(id)).map(([id]) => id)
  entries = entries.filter(([id]) => !experimental.includes(id))
  const unprefixed = entries.filter(([id, e]) => lacksWorkerPrefix(id, e)).map(([id]) => id)
  entries = entries.filter(([id]) => !unprefixed.includes(id))
  // An executor that `executors.mjs probe` found faulty is not chosen.
  const unprobed = entries.filter(([, e]) => e.probed?.ok === false).map(([id]) => id)
  entries = entries.filter(([id]) => !unprobed.includes(id))
  if (type === 'diseno' && (role === 'implementer' || role === 'design-reviewer')) {
    entries = entries.filter(([, e]) => (e.features ?? []).includes('design'))
  }
  let candidates = entries.flatMap(([id, executor]) => {
    const levels = executor.levels ?? {}
    const chosen = role === 'auditor' ? [...LEVELS].reverse().find(l => levels[l]) : (levels[level] ? level : null)
    return chosen ? [{ id, executor, level: chosen, model: levels[chosen], provider: providerOf(executor, levels[chosen]) }] : []
  })
  if (candidates.length === 0) {
    const left = (experimental.length ? ` (left out as experimental: ${experimental.join(', ')}; name them in executors.allowed of cuadrilla.json to use them)` : '')
      + (unprefixed.length ? ` (left out without the worker prefix: ${unprefixed.join(', ')}; run executors.mjs detect)` : '')
      + (unprobed.length ? ` (left out as failing or stale probe: ${unprobed.join(', ')}; run executors.mjs probe and fix what it reports)` : '')
    return { error: 'no-candidates', next: `no executor has level ${level ?? 'any'} for ${role}/${type}; run executors.mjs detect or relax the level${left}` }
  }

  if (override) {
    reasons.push(`override: ${override}`)
  } else {
    // 5. One strong implementation per milestone.
    if (role === 'implementer' && rank(level) >= rank('strong')) {
      const other = (history ?? []).find(l => l.milestone === milestone && l.role === 'implementer' && l.task !== task
        && rank(normalizeLevel(l.level)) >= rank('strong'))
      if (other) {
        return { error: 'strong-limit', next: `only one strong implementation per milestone; pass --override "<reason>" to break it (${milestone} already has ${other.task})` }
      }
    }
    // 6. Review history. 7. maxParallel.
    const before = candidates.length
    if (role === 'implementer') candidates = candidates.filter(c => !badRecord(c.id, type, history))
    candidates = candidates.filter(c => !saturated(c.id, c.executor, history, now))
    if (candidates.length === 0) {
      return { error: 'excluded', next: `all ${before} executors for ${role}/${type} are out by their review history or maxParallel; wait for an open assignment to finish or pass --override "<reason>"` }
    }
  }

  // 3. Independence, which wins over `prefer`.
  if (REVIEW_ROLES.includes(role) && implementedBy) {
    const implementedProvider = providerOf(registry.executors?.[implementedBy.executor], implementedBy.model)
    const otherProvider = candidates.filter(c => c.provider !== implementedProvider)
    const otherModel = candidates.filter(c => c.model !== implementedBy.model)
    if (otherProvider.length > 0) {
      candidates = otherProvider
      reasons.push(`independent provider (implemented by ${implementedProvider})`)
    } else if (otherModel.length > 0) {
      candidates = otherModel
      reasons.push(`no other provider than ${implementedProvider}: another model`)
    } else {
      reasons.push('same model, separate session')
    }
  } else if (role === 'auditor') {
    const counts = new Map()
    for (const line of history ?? []) {
      if (line.milestone !== milestone || line.role !== 'implementer') continue
      const provider = providerOf(registry.executors?.[line.executor], line.model)
      counts.set(provider, (counts.get(provider) ?? 0) + 1)
    }
    let majority = []
    if (counts.size > 0) {
      const top = Math.max(...counts.values())
      majority = [...counts].filter(([, n]) => n === top).map(([p]) => p)
    } else if (implementedBy) {
      majority = [providerOf(registry.executors?.[implementedBy.executor], implementedBy.model)]
    }
    const others = candidates.filter(c => !majority.includes(c.provider))
    if (others.length > 0) {
      candidates = others
      if (majority.length > 0) reasons.push(`provider other than the milestone majority (${majority.join(', ')})`)
    } else if (majority.length > 0) {
      reasons.push(`no provider other than ${majority.join(', ')}`)
    }
    const top = Math.max(...candidates.map(c => rank(c.level)))
    candidates = candidates.filter(c => rank(c.level) === top)
    reasons.push(`highest level available: ${LEVELS[top]}`)
  }

  // 4. Project preference, by type first and then by role.
  if (!override) {
    for (const key of [type, role]) {
      const wanted = settings.prefer?.[key]
      if (wanted && candidates.some(c => c.id === wanted)) {
        candidates = candidates.filter(c => c.id === wanted)
        reasons.push(`project prefers ${wanted} for ${key}`)
        break
      }
    }
  }

  // 8. Cost, then verified before experimental, then id.
  const [chosen] = [...candidates].sort(byCost)
  reasons.push(`cost: ${chosen.executor.billing ?? 'unknown'}, ${chosen.executor.status ?? 'unknown'}`)
  const command = fillCommand(chosen.executor.command ?? '', { model: chosen.model, effort: effortOf(chosen.level), brief: request.brief, main: request.main })
  return {
    executor: chosen.id,
    model: chosen.model,
    provider: chosen.provider,
    level: chosen.level,
    command,
    argv: ['sh', '-c', command],
    reason: reasons.join('; '),
  }
}
