// Attention point for the owner: a short list of questions and blockers in `.coordinacion/ATENCION.md` plus a desktop
// notification. The file is machine state (not versioned) and lives in the main tree, even when run from a worktree.
//
// Usage: node .coordinacion/scripts/attention.mjs add --kind question|blocked --from <who> --text "<text>"
//        node .coordinacion/scripts/attention.mjs list
//        node .coordinacion/scripts/attention.mjs clear --index <n>      (n counts from 1, as `list` prints it)
// CUADRILLA_NO_NOTIFY=1 turns the desktop notification off.
// Exit: 0 ok, 2 wrong usage or state.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const KINDS = ['question', 'blocked']
const HEADER = '# Attention\n\nOne entry per line. Clear an entry with `attention.mjs clear --index <n>` once it is dealt with.\n\n'

// Main tree of the repository, resolved with git so a worktree writes to the same file.
export function mainTree(cwd) {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  return path.dirname(fs.realpathSync(common))
}

export const attentionFile = cwd => path.join(mainTree(cwd), '.coordinacion', 'ATENCION.md')

const isEntry = line => line.startsWith('- ')

export function listEntries(cwd) {
  const file = attentionFile(cwd)
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(isEntry) : []
}

// Hours always come from `date`, never from the JS clock.
const now = () => execFileSync('date', ['+%Y-%m-%d %H:%M'], { encoding: 'utf8' }).trim()

// The desktop notifier of each platform: its command and arguments. The command goes through a variable so that a
// project's linter (knip's "unlisted binaries") does not take these system tools for undeclared dependencies.
const quote = s => `"${String(s).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
const NOTIFIERS = {
  darwin: (title, body) => ['osascript', ['-e', `display notification ${quote(body)} with title ${quote(title)}`]],
  linux: (title, body) => ['notify-send', [title, body]],
}

function notify(title, body) {
  if (process.env.CUADRILLA_NO_NOTIFY === '1') return
  const notifier = NOTIFIERS[process.platform]
  if (!notifier) return
  try {
    const [command, args] = notifier(title, body)
    execFileSync(command, args, { stdio: 'ignore', timeout: 10_000 })
  } catch {
    // A missing notifier must not lose the entry.
  }
}

export function addEntry(cwd, { kind, from, text }) {
  if (!KINDS.includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(', ')}`)
  if (!from || !text) throw new Error('--from and --text are required')
  const file = attentionFile(cwd)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const line = `- [${now()}] ${kind} from ${from}: ${String(text).replace(/\s*\n\s*/g, ' ')}`
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : HEADER
  fs.writeFileSync(file, `${current.endsWith('\n') ? current : `${current}\n`}${line}\n`)
  notify(`cuadrilla: ${kind}`, `${from}: ${text}`)
  return line
}

export function clearEntry(cwd, index) {
  const file = attentionFile(cwd)
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []
  const positions = lines.flatMap((line, i) => (isEntry(line) ? [i] : []))
  if (!Number.isInteger(index) || index < 1 || index > positions.length) throw new Error(`no entry ${index} (there are ${positions.length})`)
  const [removed] = lines.splice(positions[index - 1], 1)
  fs.writeFileSync(file, lines.join('\n'))
  return removed
}

function parse(argv) {
  const [command, ...rest] = argv
  const opts = {}
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i]
    const value = rest[i + 1]
    if (!['--kind', '--from', '--text', '--index'].includes(key) || value === undefined) throw new Error(`bad argument: ${key}`)
    opts[key.slice(2)] = value
  }
  return { command, opts }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { command, opts } = parse(process.argv.slice(2))
    const cwd = process.cwd()
    if (command === 'add') console.log(addEntry(cwd, opts))
    else if (command === 'list') listEntries(cwd).forEach((line, i) => console.log(`${i + 1}. ${line.slice(2)}`))
    else if (command === 'clear') console.log(`cleared: ${clearEntry(cwd, /^\d+$/.test(opts.index ?? '') ? Number(opts.index) : NaN)}`)
    else throw new Error('usage: attention.mjs add --kind question|blocked --from <who> --text "<text>" | list | clear --index <n>')
  } catch (error) {
    console.error(`attention: ${error.message}`)
    process.exitCode = 2
  }
}
