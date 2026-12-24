// Moves old decisions out of `.coordinacion/decisiones.md`, which every lead session reads: the dated sections
// (`## YYYY-MM-DD …`) whose newest date, in the heading or the text, is older than the given one go, whole and in order,
// to `.coordinacion/archivo/decisiones-<YYYY-MM>.md`. Nothing is lost or summarised, and a search over `.coordinacion/`
// still finds them. Sections without a date stay, and so does the last one of the file: new decisions are often added
// under an old heading.
//
// Usage: node .coordinacion/scripts/archive.mjs --before <YYYY-MM-DD> [--dry-run]
// It writes and does not commit: the lead commits it with the rest of the close.
// Exit codes: 0 done (also with nothing to move), 2 usage or state.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const NAME = 'archive'
const FILE = '.coordinacion/decisiones.md'
const ARCHIVE = '.coordinacion/archivo'

// Splits the text at its `# ` and `## ` headings (not inside a code fence). → { keep, moved: Map month -> section[] }
export function splitDecisions(text, before) {
  const sections = [[]]
  let fence = null
  for (const line of text.split('\n')) {
    // A fence closes only with its own character, at least as many times and nothing after it.
    const [, mark, info] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? []
    if (fence === null && mark) fence = mark
    else if (fence !== null && mark?.startsWith(fence) && info.trim() === '') fence = null
    if (fence === null && /^##? /.test(line) && sections.at(-1).length > 0) sections.push([])
    sections.at(-1).push(line)
  }
  const keep = []
  const moved = new Map()
  for (const [i, section] of sections.entries()) {
    const date = /^## (\d{4}-\d{2}-\d{2})\b/.exec(section[0] ?? '')?.[1]
    const newest = (section.join('\n').match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? []).sort().at(-1)
    if (date === undefined || newest >= before || i === sections.length - 1) {
      keep.push(section.join('\n'))
      continue
    }
    const month = date.slice(0, 7)
    moved.set(month, [...(moved.get(month) ?? []), section.join('\n').trimEnd()])
  }
  return { keep: keep.join('\n'), moved }
}

// `2026-02-31` parses as a day of March.
function isDay(text) {
  const at = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === text
}

function fail(message, next) {
  console.error(`${NAME}: ${message}\nnext: ${next}`)
  process.exit(2)
}

function main(argv) {
  const dryRun = argv.includes('--dry-run')
  const rest = argv.filter(a => a !== '--dry-run')
  const before = rest[1]
  if (rest.length !== 2 || rest[0] !== '--before' || !/^\d{4}-\d{2}-\d{2}$/.test(before) || !isDay(before)) fail(`usage: ${NAME}.mjs --before <YYYY-MM-DD> [--dry-run]`, 'pass the date the last milestone was opened')
  let top
  try {
    top = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    fail('not inside a git repository', 'run it from the project')
  }
  const file = path.join(top, FILE)
  if (!fs.existsSync(file)) fail(`${FILE} does not exist`, 'run it from a project with cuadrilla')
  const text = fs.readFileSync(file, 'utf8')
  const { keep, moved } = splitDecisions(text, before)
  const count = [...moved.values()].reduce((n, s) => n + s.length, 0)
  if (count === 0) return console.log(`${NAME}: no section of ${FILE} is older than ${before}`)
  const kb = s => Math.round(Buffer.byteLength(s) / 1024)
  if (!dryRun) {
    fs.mkdirSync(path.join(top, ARCHIVE), { recursive: true })
    // The archive first: a stop halfway repeats a section, it never loses one.
    for (const [month, sections] of moved) {
      const target = path.join(top, ARCHIVE, `decisiones-${month}.md`)
      const old = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').trimEnd() : `# decisiones.md, ${month}`
      fs.writeFileSync(target, `${old}\n\n${sections.join('\n\n')}\n`)
    }
    fs.writeFileSync(file, `${keep.trimEnd()}\n`)
  }
  console.log(`${NAME}: ${dryRun ? 'would move' : 'moved'} ${count} sections older than ${before} to ${ARCHIVE}/ (${[...moved.keys()].join(', ')}); ${FILE}: ${kb(text)} KB -> ${kb(keep)} KB`)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
