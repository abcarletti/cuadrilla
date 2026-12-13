// What cuadrilla knows about each executor tool: command templates, billing and the level tables that
// `executors.mjs detect` proposes. This is the only script file allowed to name models; the owner reviews the proposal
// and may change any key of the registry by hand (detect keeps those changes).
import fs from 'node:fs'
import path from 'node:path'

// Binaries that `detect` looks for on PATH, in this order.
export const KNOWN_BINARIES = ['claude', 'opencode', 'codex', 'gemini', 'cursor-agent']

// Claude Code model aliases, by level (fixed list: Claude Code has no command that lists them).
export const CLAUDE_MODELS = { light: 'haiku', medium: 'sonnet', strong: 'opus', max: 'fable' }

// Denied to every Claude Code executor through its own command line (D10): a `deny` rule in the project's settings would
// also bind the lead and the owner, who push by hand.
export const CLAUDE_DISALLOWED = ['Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(sudo:*)', 'Bash(docker system prune:*)', 'Bash(docker volume prune:*)']

// Commands verified with `--help` on 2026-12-13: `claude --disallowedTools <tools...> --model --effort --permission-mode
// auto` with the prompt as positional argument (`--disallowedTools` takes several values, so another flag must follow
// it before the prompt); opencode TUI `opencode --model <provider>/<model> --prompt "<text>"`.
export function claudeTemplate({ design }) {
  return {
    command: `claude --disallowedTools ${CLAUDE_DISALLOWED.map(rule => `"${rule}"`).join(' ')} --model {model} --effort {effort} --permission-mode auto "Read and carry out {brief}"`,
    billing: 'subscription',
    provider: 'anthropic',
    levels: { ...CLAUDE_MODELS },
    prompt: 'argument',
    maxParallel: 3,
    features: design ? ['design', 'subagents', 'cost'] : ['subagents', 'cost'],
    status: 'verified',
  }
}

// Codex is not installed on the machine where this was written: the template is unverified.
export function codexTemplate() {
  return {
    command: 'codex --model {model} "Read and carry out {brief}"',
    billing: 'subscription',
    provider: 'openai',
    levels: {},
    prompt: 'argument',
    maxParallel: 1,
    features: [],
    status: 'experimental',
  }
}

const GENERIC_PROVIDER = { gemini: 'google', 'cursor-agent': 'per-model' }

// Any other known binary: the owner fills in the levels (and checks the command) by hand.
export function genericTemplate(binary) {
  return {
    command: `${binary} --model {model} "Read and carry out {brief}"`,
    billing: 'metered',
    provider: GENERIC_PROVIDER[binary] ?? binary,
    levels: {},
    prompt: 'argument',
    maxParallel: 1,
    features: [],
    status: 'experimental',
  }
}

// Billing of each opencode provider; an unknown provider is assumed metered.
const OPENCODE_BILLING = { opencode: 'free', 'github-copilot': 'subscription' }

// Proposed models per level for each opencode provider, best first: the first one that `opencode models` lists wins.
// Providers without a table get empty levels.
const OPENCODE_LEVELS = {
  opencode: {
    light: ['deepseek-v4.1-flash-free'],
  },
  'github-copilot': {
    light: ['gpt-5.4-nano', 'claude-haiku-5.5', 'claude-haiku-4.5'],
    medium: ['gemini-4-carbon', 'claude-sonnet-5.5', 'claude-sonnet-5'],
    strong: ['gpt-6-astra', 'claude-opus-5.5'],
  },
}

// Groups the output of `opencode models` (`<provider>/<model>` per line) into one executor per provider. Every one is
// `experimental` in 1.0a (D12): opencode has no adapter nor permission list yet, so `pick` leaves it out unless the
// project's `executors.allowed` names it.
export function opencodeTemplates(modelsOutput) {
  const byProvider = new Map()
  for (const line of modelsOutput.split('\n').map(l => l.trim())) {
    const slash = line.indexOf('/')
    if (slash <= 0 || slash === line.length - 1 || /\s/.test(line)) continue
    const provider = line.slice(0, slash)
    if (!byProvider.has(provider)) byProvider.set(provider, new Set())
    byProvider.get(provider).add(line.slice(slash + 1))
  }
  const templates = {}
  for (const [provider, models] of byProvider) {
    const table = OPENCODE_LEVELS[provider]
    const levels = {}
    for (const [level, wanted] of Object.entries(table ?? {})) {
      const found = wanted.find(model => models.has(model))
      if (found) levels[level] = found
    }
    templates[`opencode-${provider}`] = {
      command: `opencode --model ${provider}/{model} --prompt "Read and carry out {brief}"`,
      billing: OPENCODE_BILLING[provider] ?? 'metered',
      provider: 'per-model',
      levels,
      prompt: 'flag',
      maxParallel: 2,
      features: [],
      status: 'experimental',
    }
  }
  return templates
}

// True when Claude Code has the impeccable plugin installed for this home folder (an `impeccable@…` entry in
// `~/.claude/plugins/installed_plugins.json`). Lives here, and not in the Claude Code adapter, so that `detect` does not
// depend on the installer's files.
export function impeccableInstalled(home) {
  try {
    const file = path.join(home, '.claude', 'plugins', 'installed_plugins.json')
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Object.keys(data?.plugins ?? {}).some(key => key.startsWith('impeccable@'))
  } catch {
    return false
  }
}

// Proposals of one known binary found on PATH, as `{ <executor id>: <entry> }`. `home` is the home folder (for the
// installed plugins); `run(args)` runs the binary and returns `{ status, stdout, stderr, error }` like `spawnSync`.
// Throws when `opencode models` fails, so that `detect` writes nothing rather than marking its providers missing.
export function proposalsFor(binary, { home, run }) {
  if (binary === 'claude') return { claude: claudeTemplate({ design: impeccableInstalled(home) }) }
  if (binary === 'opencode') {
    const listed = run(['models'])
    if (listed.status !== 0) {
      throw new Error(`opencode models failed (${listed.error?.message ?? `exit ${listed.status}`})${listed.stderr ? `: ${listed.stderr.trim()}` : ''}`)
    }
    return opencodeTemplates(listed.stdout)
  }
  if (binary === 'codex') return { codex: codexTemplate() }
  return { [binary]: genericTemplate(binary) }
}
