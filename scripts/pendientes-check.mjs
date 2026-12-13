// Guard for expired pending entries: fails if an entry of pendientes.md names, in the head of its label or in the phrase of
// its trigger, a milestone that already has a CERRADO in force in estado.md, or if the trigger is «the opening of H#» and
// H# was already opened (any ABIERTO|REABIERTO|CERRADO line in estado.md).
// The opening rule is permanent and not only a mode: an entry that only expires on close fires when nobody runs the check
// any more. Modes: `--opening <H#>` treats H# as open (run before `open-milestone`) and `--closing <H#>` as closed and open
// (run before `close-milestone`).
// Always on (also in the check):
// - an opening trigger is written «<openingOf> H#», one milestone per phrase (`nonCanonicalEntries`).
// - with a CERRADO in force, the row of the milestone in estado.md starts with «**<done>**» and no point says
//   «**<milestone> <closing>**» (`closedRowFindings`); `--closing <H#>` demands it before the CERRADO is written.
//   Known gap: `triggerPhrase` cuts at «(», so a milestone inside parentheses is not seen.
// - `--opening <H#>` fails with more than OPENING_CAP entries for the opening of the next milestone; `--closing <H#>`
//   reports the entries at opening and at closing; `--touching <base>...<branch>` only reports (exit 0) the entries whose
//   trigger touches the diff, not counting `.coordinacion/` nor `docs/`: the coordinator runs it before each review.
// The words («trigger», «opening of», «done», «closing») come from lib/markers.mjs, by `language` in cuadrilla.json.
// Exit codes: 0 ok, 1 findings, 2 usage or missing files.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { markers } from './lib/markers.mjs'
import { closedMilestones, openedMilestones } from './lib/milestones.mjs'

const HIT = /\bH\d+[A-Z]?\b/g
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const NAME = 'pendientes-check'

// Phrase of the trigger: from the first «trigger» (any case), without it nor what is not a word right after it, up to a
// period followed by space, «;», «(», «)», «]» or «**». null if the line does not say it.
export function triggerPhrase(line, m = markers('es')) {
  const k = line.toLowerCase().indexOf(m.trigger)
  if (k < 0) return null
  let phrase = line.slice(k).replace(new RegExp(`^${escapeRegex(m.trigger)}\\W*`, 'i'), '')
  const end = phrase.search(/\.(\s|$)|[;()\]]|\*\*/)
  if (end >= 0) phrase = phrase.slice(0, end)
  return phrase
}

// Text of the trigger for --touching: if the initial label «- […]» holds the marker, from there to the end of the label
// (it may carry «(…)» or «;» inside); if not, triggerPhrase(line).
export function triggerText(line, m = markers('es')) {
  const lab = line.match(/^- \[([^\]]*)\]/)
  if (lab) {
    const k = lab[1].toLowerCase().indexOf(m.trigger)
    if (k >= 0) return lab[1].slice(k)
  }
  return triggerPhrase(line, m)
}

// Entries (lines that start with «- ») with a closed milestone in the head of the label (what is in the initial «[…]» up to
// the first «;») or in the trigger phrase; also «<openingOf> H#» in that phrase with H# in `opened`.
// closed: Set or Map; opened: Set -> [{ line, milestone, reason: 'closed' | 'open', text }]. A milestone that is closed
// and open gives one line, closed.
export function staleEntries(pendientes, closed, opened = new Set(), m = markers('es')) {
  const out = []
  const openingRe = new RegExp(`${escapeRegex(m.openingOf)} (H\\d+[A-Z]?)\\b`, 'gi')
  pendientes.split('\n').forEach((line, i) => {
    if (!line.startsWith('- ')) return
    const found = new Set()
    const opening = new Set()
    const lab = line.match(/^- \[([^\]]*)\]/)
    if (lab) for (const h of lab[1].split(';')[0].match(HIT) ?? []) found.add(h)
    const phrase = triggerPhrase(line, m)
    if (phrase !== null) {
      for (const h of phrase.match(HIT) ?? []) found.add(h)
      for (const match of phrase.matchAll(openingRe)) opening.add(match[1].toUpperCase())
    }
    for (const h of found) if (closed.has(h)) out.push({ line: i + 1, milestone: h, reason: 'closed', text: line })
    for (const h of opening) {
      if (opened.has(h) && !closed.has(h)) out.push({ line: i + 1, milestone: h, reason: 'open', text: line })
    }
  })
  return out
}

// B5: entries whose trigger phrase matches the opening words of the language and name a milestone that does not appear as
// «<openingOf> <milestone>» (any case). -> [{ line, milestone, text }]
export function nonCanonicalEntries(pendientes, m = markers('es')) {
  const out = []
  const openingRe = new RegExp(`${escapeRegex(m.openingOf)} (H\\d+[A-Z]?)\\b`, 'gi')
  pendientes.split('\n').forEach((line, i) => {
    if (!line.startsWith('- ')) return
    const phrase = triggerPhrase(line, m)
    if (phrase === null || !m.openingWords.test(phrase)) return
    const canonical = new Set([...phrase.matchAll(openingRe)].map(match => match[1].toUpperCase()))
    for (const h of new Set(phrase.match(HIT) ?? [])) {
      if (!canonical.has(h)) out.push({ line: i + 1, milestone: h, text: line })
    }
  })
  return out
}

// Cap of entries with the trigger «the opening of H(n+1)» when opening H(n): they are not postponed in bulk.
export const OPENING_CAP = 15

// «H9B» -> «H10», «H10» -> «H11».
export function nextMilestone(milestone) {
  return `H${Number(milestone.match(/^H(\d+)/)[1]) + 1}`
}

// Entries whose trigger phrase holds «<openingOf> <milestone>» (as staleEntries). -> number
export function openingCount(pendientes, milestone, m = markers('es')) {
  const re = new RegExp(`${escapeRegex(m.openingOf)} ${milestone}\\b`, 'i')
  return pendientes.split('\n').filter(line => line.startsWith('- ') && re.test(triggerPhrase(line, m) ?? '')).length
}

// With closed = the CERRADO in force plus the milestones of `extra` (the one `--closing` is about to close: the row is
// demanded before the CERRADO is written), each row «| H… | … | <state> | … |» of a closed milestone whose state cell (the
// third) does not start with «**<done>**», and each line with «**<milestone> <closing>» of a closed milestone.
// -> [{ line, milestone, kind: 'row' | 'closing', text }]
export function closedRowFindings(estado, extra = [], m = markers('es'), areas = []) {
  const closed = new Set([...closedMilestones(estado, areas).keys(), ...extra])
  const closingRe = new RegExp(`\\*\\*(H\\d+[A-Z]?) ${escapeRegex(m.closing)}`, 'g')
  const out = []
  estado.split('\n').forEach((text, i) => {
    const row = text.match(/^\|\s*(H\d+[A-Z]?)\s*\|/)
    if (row && closed.has(row[1]) && !(text.split('|')[3] ?? '').trim().startsWith(`**${m.done}**`)) {
      out.push({ line: i + 1, milestone: row[1], kind: 'row', text })
    }
    for (const match of text.matchAll(closingRe)) {
      if (closed.has(match[1])) out.push({ line: i + 1, milestone: match[1], kind: 'closing', text })
    }
  })
  return out
}

// Does the diff touch this token? paths: files of the diff; lines: added or removed lines, without the +/-.
// By path (whole segments: `scheduling/copy.go`, `copy.go`, `platform/testdb`, `identity`; not `api` or `main`) if the token
// has «/» or «.» or 5 characters or more; by content only if it looks like an identifier, a path, a hyphenated target or a
// phrase (not a lowercase single word, so that `api` or `identity` do not flag half the API).
export function tokenTouches(token, { paths, lines }) {
  const t = token.replace(/^…+|…+$/g, '').trim()
  if (t.length < 3) return false
  if ((t.includes('/') || t.includes('.') || t.length >= 5) && paths.some(p => `/${p}/`.includes(`/${t}/`))) return true
  const needle = t.replace(/^make /, '')
  return needle.length >= 4 && /\s|[A-Z_.@\d-]/.test(needle) && lines.some(l => l.includes(needle))
}

// Entries with some `token` between backticks in their triggerText that the diff touches. -> [{ line, tokens, text }]
export function touchingEntries(pendientes, { paths, lines }, m = markers('es')) {
  const out = []
  pendientes.split('\n').forEach((line, i) => {
    if (!line.startsWith('- ')) return
    const text = triggerText(line, m)
    if (text === null) return
    const tokens = [...text.matchAll(/`([^`]+)`/g)].map(match => match[1]).filter(t => tokenTouches(t, { paths, lines }))
    if (tokens.length > 0) out.push({ line: i + 1, tokens, text: line })
  })
  return out
}

function refuse(code, message, next) {
  console.error(`${NAME}: ${message}\nnext: ${next}`)
  process.exit(code)
}

function flag(name) {
  const at = process.argv.indexOf(name)
  if (at < 0) return undefined
  const value = process.argv[at + 1]
  if (!value || !/^H\d+[A-Z]?$/.test(value)) refuse(2, `invalid milestone: ${value ?? ''}`, 'pass an id like H3 or H2C')
  return value
}

// `--closing`: the entries of pendientes.md at the opening of the milestone (the commit of its first ABIERTO line) and now.
function openingReport(milestone, dir, estado, closingCount) {
  const line = estado.split('\n').find(l => l.startsWith(`${milestone} ABIERTO `))
  let reason = `no ${milestone} ABIERTO line in estado.md`
  if (line) {
    const sha = line.trim().split(/\s+/).at(-1)
    const r = spawnSync('git', ['-C', dir, 'show', `${sha}:./pendientes.md`], { encoding: 'utf8' })
    if (r.status === 0) {
      const before = r.stdout.split('\n').filter(l => l.startsWith('- ')).length
      return `${NAME}: ${milestone}: ${before} entries at opening (${sha}) and ${closingCount} at closing`
    }
    reason = (r.stderr || r.error?.message || `git exited with ${r.status}`).trim()
  }
  return `${NAME}: ${milestone}: ${closingCount} entries at closing (count at opening unavailable: ${reason})`
}

// `--touching <base>...<branch>`: reports (exit 0) the entries whose trigger touches the diff, without `.coordinacion/`
// nor `docs/`; the reviewer judges them.
function touching(range, pendientes, m) {
  if (!/^\S+\.\.\.\S+$/.test(range ?? '')) refuse(2, `invalid range: ${range ?? ''}`, 'write it as <base>...<branch>')
  const diff = (...args) => {
    const r = spawnSync('git', ['diff', ...args, range, '--', '.', ':(exclude).coordinacion', ':(exclude)docs'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    if (r.status !== 0) refuse(2, `git diff failed: ${(r.stderr || r.error?.message || '').trim()}`, 'check that both refs exist and run it inside the repository')
    return r.stdout
  }
  const paths = diff('--name-only').split('\n').filter(Boolean)
  const lines = diff('-U0', '--no-color', '--no-ext-diff')
    .split('\n')
    .filter(l => (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++ ') && !l.startsWith('--- '))
    .map(l => l.slice(1))
  const found = touchingEntries(pendientes, { paths, lines }, m)
  for (const f of found) console.log(`pendientes.md:${f.line}: touches ${f.tokens.join(', ')}: ${f.text.slice(0, 120)}`)
  console.log(`${NAME} --touching: ${found.length} entries to look at`)
}

// `language` and `areas` of `<dir>/cuadrilla.json`; without the file, Spanish and no areas.
function readSettings(dir) {
  let json = {}
  try {
    json = JSON.parse(fs.readFileSync(path.join(dir, 'cuadrilla.json'), 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') refuse(2, `${path.join(dir, 'cuadrilla.json')} is not valid JSON`, 'fix the file and rerun')
  }
  let m
  try {
    m = markers(json.language ?? 'es')
  } catch (error) {
    refuse(2, error.message, 'set language in .coordinacion/cuadrilla.json to es or en')
  }
  return { m, areas: Array.isArray(json.areas) ? json.areas.filter(a => typeof a === 'string') : [] }
}

function main() {
  const at = process.argv.indexOf('--dir')
  const dir = at >= 0 ? process.argv[at + 1] : '.coordinacion'
  if (!dir) refuse(2, 'missing the value of --dir', 'pass the coordination folder, for example --dir .coordinacion')
  const { m, areas } = readSettings(dir)
  const read = file => {
    try {
      return fs.readFileSync(path.join(dir, file), 'utf8')
    } catch (error) {
      return refuse(2, error.message, `create ${path.join(dir, file)} (init does it) and rerun`)
    }
  }
  const touchAt = process.argv.indexOf('--touching')
  if (touchAt >= 0) {
    touching(process.argv[touchAt + 1], read('pendientes.md'), m)
    process.exit(0)
  }
  const openingMs = flag('--opening')
  const closingMs = flag('--closing')
  const estado = read('estado.md')
  const pendientes = read('pendientes.md')
  const count = pendientes.split('\n').filter(l => l.startsWith('- ')).length
  if (closingMs) console.log(openingReport(closingMs, dir, estado, count))
  const closed = new Map(closedMilestones(estado, areas))
  const opened = openedMilestones(estado, areas)
  if (openingMs) opened.add(openingMs)
  if (closingMs) {
    closed.set(closingMs, 'closing')
    opened.add(closingMs)
  }
  const errors = []
  for (const f of staleEntries(pendientes, closed, opened, m)) errors.push(`pendientes.md:${f.line}: ${f.milestone} ${f.reason}: ${f.text.slice(0, 100)}`)
  for (const f of nonCanonicalEntries(pendientes, m)) {
    errors.push(`pendientes.md:${f.line}: ${f.milestone} milestone outside "${m.openingOf} H#" in an opening trigger: ${f.text.slice(0, 100)}`)
  }
  for (const f of closedRowFindings(estado, closingMs ? [closingMs] : [], m, areas)) {
    const what = f.kind === 'row' ? `its row does not start with **${m.done}**` : `says "**${f.milestone} ${m.closing}**"`
    errors.push(`estado.md:${f.line}: ${f.milestone} has a CERRADO in force and ${what}: ${f.text.slice(0, 100)}`)
  }
  if (openingMs) {
    const next = nextMilestone(openingMs)
    const c = openingCount(pendientes, next, m)
    if (c > OPENING_CAP) {
      errors.push(`${NAME}: ${c} entries with the trigger "${m.openingOf} ${next}" (cap ${OPENING_CAP}): settle them, close them with a reason or spread them out before opening ${openingMs}`)
    }
  }
  if (errors.length > 0) {
    for (const e of errors) console.error(e)
    console.error('next: fix or close the entries above in .coordinacion/pendientes.md (and the status row in estado.md), then rerun')
    process.exit(1)
  }
  console.log(`${NAME}: ok (${count} entries)`)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
