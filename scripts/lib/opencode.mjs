// The permissions of an opencode worker (D17). They travel in the worker's command: its prefix turns the project's
// opencode.json off and loads `.coordinacion/encargos/opencode-worker.json`, which `executors.mjs pick|command` writes
// here before launching. Written in opencode's "V1" configuration schema (D16).
import fs from 'node:fs'
import path from 'node:path'

export const WORKER_CONFIG_FILE = '.coordinacion/encargos/opencode-worker.json'

export const PLAYWRIGHT_MCP = { type: 'local', command: ['npx', '-y', '@playwright/mcp'], enabled: true }

// Bash commands denied to every worker; the lead or the owner runs them. `git -* push*` catches options before `push` without catching a commit message that says push.
export const OPENCODE_DENIED_BASH = ['git push', 'git push *', 'git -* push*', 'rm -rf *', 'rm -fr *', 'sudo *', 'docker system prune*', 'docker volume prune*']

// Commands that may hide a denied one (other spellings of `rm -rf`, a shell or `env` in front): they ask. The rules
// match prefixes of the command text, so this is best effort, not a sandbox.
export const OPENCODE_ASK_BASH = ['rm -r*', 'rm -R*', 'rm --recursive*', 'rm -f*r*', 'sh -c*', 'bash -c*', 'env *']

// The Agent Skills folders of a home folder (`<home>/.agents/skills/<id>`) that exist, plus the real path of each one
// that is a link (opencode matches either), without repeats and sorted.
export function skillDirs(home) {
  const root = path.join(home, '.agents', 'skills')
  let names
  try {
    names = fs.readdirSync(root)
  } catch {
    return []
  }
  const dirs = new Set()
  for (const name of names) {
    const dir = path.join(root, name)
    try {
      if (!fs.statSync(dir).isDirectory()) continue
      dirs.add(dir)
      if (fs.lstatSync(dir).isSymbolicLink()) dirs.add(fs.realpathSync(dir))
    } catch {
      // a dangling link: nothing to read there
    }
  }
  return [...dirs].sort()
}

// The worker's configuration: edits and commands inside the worktree are allowed; the denied commands, files outside
// the worktree and editing the brief or the method are denied; commands that may hide a denied one ask; reading the brief and the skills is allowed; the web
// asks. No `read` key, so opencode's own asks for `.env` files stay. `projectConfig` is the main tree's opencode.json
// (or null): its Playwright MCP server is carried over, since the project's file does not load for the worker.
export function workerConfig({ main, home, projectConfig }) {
  const briefs = path.join(main, '.coordinacion', 'encargos')
  const guarded = [briefs, ...skillDirs(home)].map(dir => `${dir}/*`)
  const config = {
    $schema: 'https://opencode.ai/config.json',
    permission: {
      edit: { '*': 'allow', ...Object.fromEntries(guarded.map(p => [p, 'deny'])) },
      // The last matching rule wins: the asks go before the denials, so no ask undoes a denial.
      bash: { '*': 'allow', ...Object.fromEntries(OPENCODE_ASK_BASH.map(p => [p, 'ask'])), ...Object.fromEntries(OPENCODE_DENIED_BASH.map(p => [p, 'deny'])) },
      external_directory: { '*': 'deny', ...Object.fromEntries(guarded.map(p => [p, 'allow'])) },
      webfetch: 'ask',
      websearch: 'ask',
    },
  }
  const playwright = projectConfig?.mcp?.playwright
  if (playwright) config.mcp = { playwright }
  return config
}

// Writes the worker file of the main tree `main`, atomically and only when its content changes; returns its path.
// Throws when the main tree's opencode.json is not valid JSON.
export function writeWorkerConfig(main, { home }) {
  const projectFile = path.join(main, 'opencode.json')
  let projectConfig = null
  if (fs.existsSync(projectFile)) {
    try {
      projectConfig = JSON.parse(fs.readFileSync(projectFile, 'utf8'))
    } catch (error) {
      throw new Error(`${projectFile}: opencode.json is not valid JSON: ${error.message}`)
    }
  }
  const file = path.join(main, WORKER_CONFIG_FILE)
  const text = `${JSON.stringify(workerConfig({ main, home, projectConfig }), null, 2)}\n`
  let current = null
  try {
    current = fs.readFileSync(file, 'utf8')
  } catch {
    // not written yet
  }
  if (current !== text) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, text)
    fs.renameSync(tmp, file)
  }
  return file
}

// --- The project's opencode.json (task 5 of 1.0b) ---
// `install.mjs --opencode [--ui]` writes it for the sessions of the lead and the owner; a worker never loads it (D17).

export const OPENCODE_SCHEMA = 'https://opencode.ai/config.json'

// Adds `$schema` and, with `ui`, `mcp.playwright = PLAYWRIGHT_MCP` when they are missing; never touches `permission`
// or any other key, and does not mutate `config` (null for a project without the file). Returns { config, added }.
export function projectPatch(config, { ui = false } = {}) {
  let out = config === null ? {} : structuredClone(config)
  const added = []
  if (!Object.hasOwn(out, '$schema')) {
    out = { $schema: OPENCODE_SCHEMA, ...out }
    added.push('$schema')
  }
  if (ui) {
    const mcp = out.mcp ?? {}
    if (mcp !== null && typeof mcp === 'object' && !Array.isArray(mcp) && !Object.hasOwn(mcp, 'playwright')) {
      out.mcp = { ...mcp, playwright: structuredClone(PLAYWRIGHT_MCP) }
      added.push('mcp.playwright')
    }
  }
  return { config: out, added }
}
