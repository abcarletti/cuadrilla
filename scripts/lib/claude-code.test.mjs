// Tests for lib/claude-code.mjs: the folder trust check.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { isTrusted, userConfigPath } from './claude-code.mjs'

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-claude-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return fs.realpathSync(dir)
}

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
