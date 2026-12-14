// docs/reference/cli.md lists every script of scripts/ with its exit codes and where it is installed.
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { INSTALL_ONLY } from './lib/install-plan.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const text = fs.readFileSync(path.join(root, 'docs', 'reference', 'cli.md'), 'utf8')
const scripts = fs.readdirSync(path.join(root, 'scripts')).filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).sort()
const sections = new Map(text.split(/^## /m).slice(1).map(s => [s.split('\n')[0].trim(), s]))

test('cli.md has one section per script, and no section for a script that does not exist', () => {
  assert.deepEqual([...sections.keys()].sort(), scripts)
})

test('every section has its usage, `Exit codes:` and where it is installed', () => {
  for (const [name, body] of sections) {
    assert.ok(body.includes('```\nnode '), `${name}: no usage block`)
    assert.ok(body.includes('Exit codes:'), `${name}: no Exit codes:`)
    const where = INSTALL_ONLY.includes(name) ? 'Installed: cuadrilla copy only.' : 'Installed: `.coordinacion/scripts/`.'
    assert.ok(body.includes(where), `${name}: expected «${where}»`)
  }
})

test('the usage of each section names its own script', () => {
  for (const [name, body] of sections) assert.ok(body.split('```')[1].includes(name), `${name}: usage names another script`)
})
