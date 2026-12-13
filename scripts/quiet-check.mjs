// Checks that nobody else is working: a milestone close is only valid if, while it runs, there are no tests, builds or
// guards of another worktree. close-milestone runs it before the executions and right after; both must exit 0. If
// `commands.quietCheck` exists, close-milestone runs that command instead of this script.
// For tests, QUIET_CHECK_PS_FILE replaces the output of `ps -axo pid=,ppid=,command=` with the content of that file.
// Exit codes: 0 quiet, 1 work in progress, 2 invalid configuration.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'

// A tool (matched on one argument) followed by its subcommand (the first argument without `-`, skipping the value of `-C`).
const TOOLS = [
  { tool: /(^|\/)go$/, sub: 'test' },
  { tool: /(^|\/)go$/, sub: 'build' },
  { tool: /(^|\/)cargo$/, sub: 'test' },
  { tool: /(^|\/)turbo$/, sub: 'run' },
  { tool: /(^|\/)vite(\.js)?$/, sub: 'build' },
  { tool: /(^|\/)pnpm$/, sub: 'test' },
  { tool: /(^|\/)npm$/, sub: 'test' },
]
// Test runners recognised by the basename of the executable or of the script it runs (`vitest`, `vitest.mjs`, `jest.js`).
const RUNNER = /^(vitest|jest|pytest)(\.(c|m)?js)?$/
const PLAYWRIGHT = /(^|\/)(playwright|@playwright\/test)(\/cli)?(\.(c|m)?js)?$/
const base = token => token.slice(token.lastIndexOf('/') + 1)

// `closing.quietPatterns` stay substrings of the whole line: the project chose them. The built-in patterns look at the
// executable and its arguments only, so a Playwright MCP server, a headless browser or a path like `majestic` do not count.
function matches(command, extra) {
  if (extra.some(needle => command.includes(needle))) return true
  const tokens = command.split(/\s+/)
  const [exe, ...args] = tokens
  const firstArg = args.find(a => !a.startsWith('-'))
  const afterM = args[args.indexOf('-m') + 1]
  const launched = [exe, firstArg, args.includes('-m') ? afterM : undefined, ['exec', 'dlx', 'x'].includes(firstArg) ? args[args.indexOf(firstArg) + 1] : undefined]
  if (launched.some(t => t !== undefined && RUNNER.test(base(t)))) return true
  if (tokens.some(t => base(t) === 'run-with-deadline.mjs')) return true
  if (/^node\d*$/.test(base(exe)) && args.includes('--test')) return true
  const i = tokens.findIndex(t => PLAYWRIGHT.test(t))
  if (i >= 0 && nextWord(tokens, i) === 'test') return true
  return TOOLS.some(({ tool, sub }) => {
    const j = tokens.findIndex(t => tool.test(t))
    return j >= 0 && nextWord(tokens, j) === sub
  })
}

// The subcommand after position `i`: the first argument without `-`, skipping the value of `-C`.
function nextWord(tokens, i) {
  const rest = tokens.slice(i + 1)
  return rest.find((a, j) => !a.startsWith('-') && rest[j - 1] !== '-C')
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash'])

// Parses `ps -axo pid=,ppid=,command=` -> { pid, ppid, command }[].
function parsePs(psOutput) {
  const rows = []
  for (const line of psOutput.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line)
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3].trim() })
  }
  return rows
}

// -> { pid, command }[]: the processes whose command line matches a pattern. Shells (`sh|bash|zsh|dash -c` are wrappers
// that only mention the command in their text), `selfPid` and each of its ancestors (ppid chain) do not count.
export function findBusy(psOutput, selfPid = process.pid, extraPatterns = []) {
  const rows = parsePs(psOutput)
  const ancestors = new Set([selfPid])
  const parentOf = new Map(rows.map(r => [r.pid, r.ppid]))
  for (let pid = parentOf.get(selfPid); pid && !ancestors.has(pid); pid = parentOf.get(pid)) ancestors.add(pid)
  const isShell = command => SHELLS.has(path.basename(command.split(/\s+/)[0]).replace(/^-/, ''))
  return rows
    .filter(r => !ancestors.has(r.pid) && !isShell(r.command) && matches(r.command, extraPatterns))
    .map(({ pid, command }) => ({ pid, command }))
    .sort((a, b) => a.pid - b.pid)
}

function listProcesses() {
  if (process.env.QUIET_CHECK_PS_FILE) return fs.readFileSync(process.env.QUIET_CHECK_PS_FILE, 'utf8')
  return execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

// `closing.quietPatterns` of the project; none if there is no cuadrilla.json.
function extraPatterns() {
  let top
  try {
    top = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    top = process.cwd()
  }
  if (!fs.existsSync(path.join(top, '.coordinacion/cuadrilla.json'))) return []
  try {
    return loadConfig(top).closing.quietPatterns
  } catch (error) {
    console.error(`quiet-check: ${error.message}\nnext: fix .coordinacion/cuadrilla.json and rerun`)
    process.exit(2)
  }
}

function main() {
  const busy = findBusy(listProcesses(), process.pid, extraPatterns())
  if (busy.length === 0) {
    console.log('quiet-check: nobody else is working')
    return
  }
  console.error('quiet-check: work in progress:')
  for (const p of busy) console.error(`  ${p.pid} ${p.command.slice(0, 160)}`)
  console.error('next: wait for the processes above to finish (or stop them if they are yours), then rerun the close')
  process.exit(1)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
