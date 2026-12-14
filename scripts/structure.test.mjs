// Structure test: the plugin layout and the rules that keep the method tool-agnostic.
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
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

test('every skill has a frontmatter name equal to its folder and a description of 1 to 1024 characters', () => {
  for (const name of fs.readdirSync(skillsDir)) {
    const file = path.join(skillsDir, name, 'SKILL.md')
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

// Claude-specific terms may only live in the adapter files.
const CLAUDE_TERMS = /\b(opus|sonnet|haiku|fable|CLAUDE_PLUGIN_ROOT|Agent tool|subagents?)\b|--agent\b|\.claude\.json/i
const ALLOWED = new Set(['scripts/lib/executors-known.mjs', 'scripts/lib/claude-code.mjs'])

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

test('the manifests carry a single version', () => {
  assert.equal(new Set(Object.values(readVersions(root))).size, 1)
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
