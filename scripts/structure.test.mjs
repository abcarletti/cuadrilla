// Structure test: the plugin layout and the rules that keep the method tool-agnostic.
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { CODEX_KNOWN_LIMITS, OPENCODE_STATUS } from './lib/executors-known.mjs'
import { METHOD_BEGIN, METHOD_END, METHOD_TEXT } from './lib/agents-md.mjs'
import { installableScripts } from './lib/install-plan.mjs'
import { readVersions } from './version.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const skillsDir = path.join(root, 'skills')

function walk(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })
}
const lines = file => fs.readFileSync(file, 'utf8').split('\n').length - (fs.readFileSync(file, 'utf8').endsWith('\n') ? 1 : 0)

const adapterSkillsDir = path.join(root, 'adapters', 'agents')

// The Agent Skills frontmatter rule: a name equal to the folder and a description of 1 to 1024 characters.
function checkFrontmatter(dir) {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, 'SKILL.md')
    if (!fs.existsSync(file)) continue
    const match = fs.readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---/)
    assert.ok(match, `${name}: missing frontmatter`)
    const field = key => match[1].match(new RegExp(`^${key}:\\s*(.*(?:\\n[ \\t]+.*)*)`, 'm'))?.[1]
    const skillName = field('name')?.trim().replace(/^["']|["']$/g, '')
    assert.equal(skillName, name, `${name}: name must equal the folder`)
    assert.match(skillName, /^[a-z0-9-]{1,64}$/)
    const description = (field('description') ?? '').replace(/^(?:[>|][+-]?\d?|["'])\s*/, '').replace(/\s*\n\s*/g, ' ').replace(/["']$/, '').trim()
    assert.ok(description.length >= 1 && description.length <= 1024, `${name}: description length ${description.length}`)
  }
}

test('every skill has a frontmatter name equal to its folder and a description of 1 to 1024 characters', () => {
  checkFrontmatter(skillsDir)
})

test('the adapter skills follow the frontmatter rule and stay under 200 lines', () => {
  const names = fs.readdirSync(adapterSkillsDir)
  assert.deepEqual(names.sort(), ['cuadrilla-init', 'cuadrilla-siguiente'])
  checkFrontmatter(adapterSkillsDir)
  for (const name of names) {
    const file = path.join(adapterSkillsDir, name, 'SKILL.md')
    assert.ok(lines(file) < 200, `${name} has ${lines(file)} lines (max 199)`)
  }
})

const caps = [
  ['skills/cuadrilla/SKILL.md', 120, () => [path.join(skillsDir, 'cuadrilla', 'SKILL.md')]],
  ['skills/cuadrilla/method/*.md', 150, () => walk(path.join(skillsDir, 'cuadrilla', 'method')).filter(f => f.endsWith('.md'))],
  ['skills/cuadrilla/briefs/*.md', 60, () => walk(path.join(skillsDir, 'cuadrilla', 'briefs')).filter(f => f.endsWith('.md'))],
]
for (const [label, max, files] of caps) {
  test(`line cap of ${max} for ${label}`, t => {
    const found = files().filter(f => fs.existsSync(f))
    if (found.length === 0) return t.skip(`${label} does not exist yet`)
    for (const file of found) assert.ok(lines(file) <= max, `${path.relative(root, file)} has ${lines(file)} lines (max ${max})`)
  })
}

test('method and briefs together stay under 1000 lines', () => {
  const files = [...walk(path.join(skillsDir, 'cuadrilla', 'method')), ...walk(path.join(skillsDir, 'cuadrilla', 'briefs'))].filter(f => f.endsWith('.md'))
  const total = files.reduce((sum, f) => sum + lines(f), 0)
  assert.ok(total < 1000, `method/*.md and briefs/*.md have ${total} lines (max 999)`)
})

// Claude-specific terms may only live in the adapter files.
const CLAUDE_TERMS = /\b(opus|sonnet|haiku|fable|CLAUDE_PLUGIN_ROOT|Agent tool|subagents?)\b|--agent\b|\.claude\.json/i
const ALLOWED = new Set(['scripts/lib/executors-known.mjs', 'scripts/lib/claude-code.mjs', 'scripts/lib/usage-claude.mjs'])

const claudeOffenders = files => files
  .filter(f => !f.endsWith('.test.mjs') && !ALLOWED.has(path.relative(root, f)))
  .filter(f => CLAUDE_TERMS.test(fs.readFileSync(f, 'utf8')))
  .map(f => path.relative(root, f))

test('no Claude-specific terms in the scripts', () => {
  assert.deepEqual(claudeOffenders(walk(path.join(root, 'scripts'))), [])
})

test('no Claude-specific terms in the method', () => {
  assert.deepEqual(claudeOffenders(walk(path.join(skillsDir, 'cuadrilla'))), [])
})

test('no Claude-specific terms in the stack skills', () => {
  const stacks = fs.readdirSync(skillsDir).filter(n => n.startsWith('stack-'))
  assert.ok(stacks.length > 0)
  assert.deepEqual(claudeOffenders(stacks.flatMap(n => walk(path.join(skillsDir, n)))), [])
})

test('no Claude-specific terms in the adapters', () => {
  const files = walk(path.join(root, 'adapters'))
  assert.ok(files.length > 0)
  assert.deepEqual(claudeOffenders(files), [])
})

test('the manifests carry a single version', () => {
  assert.equal(new Set(Object.values(readVersions(root))).size, 1)
})

// The English templates mirror the Spanish ones, with no Spanish left in them or in the stack skills.
const SPANISH_MARKERS = /disparador|apertura de|\*\*Hecho\*\*|en cierre/
const ACCENTS = /[áéíóúñ¿¡]/

test('templates/en/coordinacion has the same files as templates/coordinacion, and the two cuadrilla.json differ only in language', () => {
  const rel = dir => walk(dir).map(f => path.relative(dir, f)).sort()
  const es = rel(path.join(root, 'templates', 'coordinacion'))
  assert.deepEqual(rel(path.join(root, 'templates', 'en', 'coordinacion')), es)
  const json = lang => JSON.parse(fs.readFileSync(path.join(root, 'templates', ...(lang === 'en' ? ['en'] : []), 'coordinacion', 'cuadrilla.json'), 'utf8'))
  assert.equal(json('en').language, 'en')
  assert.deepEqual({ ...json('en'), language: 'es' }, json('es'))
  for (const name of ['AGENTS.md', 'PRODUCT.md']) assert.ok(fs.existsSync(path.join(root, 'templates', 'en', name)), name)
})

test('the English templates and the stack skills have no Spanish accents or markers', () => {
  const files = [...walk(path.join(root, 'templates', 'en')), ...fs.readdirSync(skillsDir).filter(n => n.startsWith('stack-')).flatMap(n => walk(path.join(skillsDir, n)))]
  assert.ok(files.length > 10)
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8')
    assert.ok(!ACCENTS.test(text), `${path.relative(root, f)} has Spanish accents`)
    assert.ok(!SPANISH_MARKERS.test(text), `${path.relative(root, f)} has Spanish markers`)
  }
})

test('the English AGENTS.md carries the en method block between the markers', () => {
  const text = fs.readFileSync(path.join(root, 'templates', 'en', 'AGENTS.md'), 'utf8')
  assert.ok(text.includes(`${METHOD_BEGIN}\n${METHOD_TEXT.en}\n${METHOD_END}`))
})

test('the init skills pass --language to the installer', () => {
  for (const f of [path.join(skillsDir, 'init', 'SKILL.md'), path.join(adapterSkillsDir, 'cuadrilla-init', 'SKILL.md')]) {
    assert.ok(fs.readFileSync(f, 'utf8').includes('--language'), path.relative(root, f))
  }
})

// The guards land in the project's `.coordinacion/scripts/`, where its linters see them. knip reports a literal command
// passed to a child_process call as an "unlisted binary" unless it knows it as a system one (it knows these; checked
// with knip 6.51 on the installed set): any other command goes through a variable, so a project's check stays green
// right after the install (reported on 1.0.0-alpha.2 with `notify-send` and `caffeinate`).
const KNOWN_BINARIES = new Set(['git', 'date', 'sh', 'ps', 'node'])
const CHILD_CALL = /\b(?:execFileSync|execFile|execSync|exec|spawnSync|spawn|fork)\(\s*(['"`])([^'"`$]+)\1/g
const literalBinaries = source => [...source.matchAll(CHILD_CALL)].map(m => m[2]).filter(name => !KNOWN_BINARIES.has(name))

test('the scanner finds a literal command a linter would flag', () => {
  assert.deepEqual(literalBinaries("execFileSync('notify-send', [title])\nspawn(\"caffeinate\", [])\nspawnSync('git', [])"), ['notify-send', 'caffeinate'])
  assert.deepEqual(literalBinaries('const r = /x/.exec(text)\nexecFileSync(NOTIFIER.linux, args)'), [])
})

test('no installed script passes an unknown command as a literal to a child_process call', () => {
  const scripts = path.join(root, 'scripts')
  const offenders = installableScripts(scripts).flatMap(f => literalBinaries(fs.readFileSync(path.join(scripts, f), 'utf8')).map(b => `${f}: ${b}`))
  assert.deepEqual(offenders, [])
})

// The support matrix of the README follows the code.
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
const matrixRow = tool => readme.split('\n').find(l => l.startsWith(`| ${tool} |`)) ?? ''

test('the README support matrix has the columns and states the code gives', () => {
  assert.ok(readme.includes('| Tool | As the lead | As a worker or reviewer | State | Checked |'))
  assert.match(matrixRow('Claude Code'), /\| verified \|/)
  assert.ok(matrixRow('opencode').includes(`| ${OPENCODE_STATUS} |`), `opencode row must say ${OPENCODE_STATUS}`)
  assert.ok(matrixRow('Codex').includes('| experimental |'))
})

test('the README carries every known limit of the Codex adapter and links the command reference', () => {
  for (const limit of CODEX_KNOWN_LIMITS) assert.ok(readme.includes(limit), `README lacks: ${limit}`)
  assert.ok(readme.includes('docs/reference/cli.md'))
})

test('AGENTS.md names adapters/, examples/ and docs/reference/', () => {
  const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')
  for (const dir of ['adapters/', 'examples/', 'docs/reference/', 'usage-claude.mjs']) assert.ok(agents.includes(dir), dir)
})
