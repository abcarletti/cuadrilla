// Tests for lib/claude-code.mjs: the deny list written to a project's Claude Code settings and the folder trust check.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DENY, SETTINGS_FILE, addDenyRules, isTrusted, readSettings, userConfigPath } from './claude-code.mjs'

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-claude-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return fs.realpathSync(dir)
}

test('DENY is the list of the handover', () => {
  assert.deepEqual(DENY, ['Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(sudo:*)', 'Bash(docker system prune:*)', 'Bash(docker volume prune:*)'])
  assert.equal(SETTINGS_FILE, '.claude/settings.json')
})

test('addDenyRules keeps every existing key and rule and adds the missing ones once', () => {
  const settings = { enabledPlugins: { 'x@y': true }, permissions: { allow: ['Bash(ls:*)'], deny: ['Bash(curl:*)', 'Bash(sudo:*)'] } }
  const { settings: out, added } = addDenyRules(settings)
  assert.deepEqual(out.enabledPlugins, { 'x@y': true })
  assert.deepEqual(out.permissions.allow, ['Bash(ls:*)'])
  assert.deepEqual(out.permissions.deny, ['Bash(curl:*)', 'Bash(sudo:*)', 'Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(docker system prune:*)', 'Bash(docker volume prune:*)'])
  assert.deepEqual(added, ['Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(docker system prune:*)', 'Bash(docker volume prune:*)'])
  assert.deepEqual(addDenyRules(out).added, [])
  assert.deepEqual(addDenyRules({}).settings, { permissions: { deny: DENY } })
})

test('readSettings returns {} without a file and throws on invalid JSON', t => {
  const dir = tmp(t)
  assert.deepEqual(readSettings(dir), {})
  fs.mkdirSync(path.join(dir, '.claude'))
  fs.writeFileSync(path.join(dir, SETTINGS_FILE), '{ nope')
  assert.throws(() => readSettings(dir), /settings\.json/)
})

test('isTrusted reads the trust of the folder or a parent, and null without the user config', t => {
  const home = tmp(t)
  assert.equal(isTrusted('/work/app', home), null)
  fs.writeFileSync(userConfigPath(home), JSON.stringify({ projects: { '/work': { hasTrustDialogAccepted: true }, '/other/app': { hasTrustDialogAccepted: false } } }))
  assert.equal(isTrusted('/work/app', home), true)
  assert.equal(isTrusted('/work', home), true)
  assert.equal(isTrusted('/other/app', home), false)
  assert.equal(isTrusted('/elsewhere', home), false)
  fs.writeFileSync(userConfigPath(home), '{ broken')
  assert.equal(isTrusted('/work/app', home), null)
})
