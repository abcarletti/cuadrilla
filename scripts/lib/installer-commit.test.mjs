// Tests of installer-commit.mjs: which change is the installer's own (D11), judged on a fixed set of paths and on the
// exact lines of each diff, never on what the lock says.
import test from 'node:test'
import assert from 'node:assert/strict'
import { GITIGNORE_ENTRIES, HOOK_LINE, LOCK_FILE, hooksDirOf, installerChange, installerDiffOk, isInstallerPath } from './installer-commit.mjs'

// A `git diff -U0` of one path, as git prints it.
const diff = (file, { header = [], hunks = [] } = {}) => [`diff --git a/${file} b/${file}`, ...header, 'index 1111111..2222222', `--- a/${file}`, `+++ b/${file}`, '@@ -1,0 +2,1 @@', ...hunks, ''].join('\n')
const inserted = name => diff(`.githooks/${name}`, { hunks: [`+${HOOK_LINE(name)}`] })
const created = name => diff(`.githooks/${name}`, { header: ['new file mode 100755'], hunks: ['+#!/bin/sh', `+${HOOK_LINE(name)}`] })
const ignored = diff('.gitignore', { hunks: GITIGNORE_ENTRIES.map(e => `+${e}`) })

test('hooksDirOf gives the hooks folder inside the project, relative, or null', () => {
  assert.equal(hooksDirOf('/p', '.githooks'), '.githooks')
  assert.equal(hooksDirOf('/p', './.githooks/'), '.githooks')
  assert.equal(hooksDirOf('/p', '/p/tools/hooks'), 'tools/hooks')
  assert.equal(hooksDirOf('/p', '/elsewhere'), null)
  assert.equal(hooksDirOf('/p', ''), null)
  assert.equal(hooksDirOf('/p', null), null)
})

test('the installer paths are fixed in code: .gitignore and the two hooks of the hooks folder', () => {
  assert.ok(isInstallerPath('.gitignore', '.githooks'))
  assert.ok(isInstallerPath('.githooks/pre-commit', '.githooks'))
  assert.ok(isInstallerPath('.githooks/pre-merge-commit', '.githooks'))
  for (const p of ['apps/api/evil.go', '.githooks/post-commit', 'x/.gitignore', 'other/pre-commit', '.githooks/sub/pre-commit']) {
    assert.ok(!isInstallerPath(p, '.githooks'), p)
  }
  assert.ok(!isInstallerPath('.githooks/pre-commit', null), 'without an own hooks folder no hook is the installer\'s')
})

test('the diff of an installer path must be exactly what the installer writes', () => {
  assert.ok(installerDiffOk('.githooks/pre-commit', inserted('pre-commit')))
  assert.ok(installerDiffOk('.githooks/pre-merge-commit', created('pre-merge-commit')))
  assert.ok(installerDiffOk('.gitignore', ignored))
  assert.ok(installerDiffOk('.gitignore', diff('.gitignore', { header: ['new file mode 100644'], hunks: GITIGNORE_ENTRIES.map(e => `+${e}`) })))
  const bad = {
    'hook gutted': diff('.githooks/pre-commit', { hunks: [`+${HOOK_LINE('pre-commit')}`, '-node scripts/merge-lock-guard.mjs || exit 1', '+exit 0'] }),
    'hook line removed': diff('.githooks/pre-commit', { hunks: [`-${HOOK_LINE('pre-commit')}`] }),
    'extra line': diff('.githooks/pre-commit', { hunks: [`+${HOOK_LINE('pre-commit')}`, '+exit 0'] }),
    'line of the other hook': diff('.githooks/pre-commit', { hunks: [`+${HOOK_LINE('pre-merge-commit')}`] }),
    'created with other content': diff('.githooks/pre-commit', { header: ['new file mode 100755'], hunks: ['+#!/bin/sh', '+exit 0'] }),
    'created not executable': diff('.githooks/pre-commit', { header: ['new file mode 100644'], hunks: ['+#!/bin/sh', `+${HOOK_LINE('pre-commit')}`] }),
    'hook deleted': diff('.githooks/pre-commit', { header: ['deleted file mode 100755'], hunks: ['-#!/bin/sh'] }),
    'hook disabled by its mode': diff('.githooks/pre-commit', { header: ['old mode 100755', 'new mode 100644'] }),
    'gitignore other line': diff('.gitignore', { hunks: ['+apps/api/'] }),
    'gitignore line removed': diff('.gitignore', { hunks: ['-node_modules'] }),
    'gitignore deleted': diff('.gitignore', { header: ['deleted file mode 100644'] }),
    'empty diff': '',
  }
  for (const [name, text] of Object.entries(bad)) assert.ok(!installerDiffOk(name.startsWith('gitignore') ? '.gitignore' : '.githooks/pre-commit', text), name)
})

test('installerChange: the lock plus only installer paths with installer diffs; anything else is code', () => {
  const diffs = { '.githooks/pre-commit': inserted('pre-commit'), '.githooks/pre-merge-commit': inserted('pre-merge-commit'), '.gitignore': ignored }
  const diffOf = p => diffs[p] ?? diff(p, { hunks: ['+x'] })
  const real = [LOCK_FILE, '.coordinacion/scripts/run.mjs', '.githooks/pre-commit', '.githooks/pre-merge-commit', '.gitignore']
  assert.ok(installerChange({ paths: real, hooksDir: '.githooks', diffOf }))
  assert.ok(!installerChange({ paths: real.slice(1), hooksDir: '.githooks', diffOf }), 'without the lock')
  assert.ok(!installerChange({ paths: [...real, 'apps/api/evil.go'], hooksDir: '.githooks', diffOf }), 'a path outside the fixed set')
  assert.ok(!installerChange({ paths: real, hooksDir: '.other', diffOf }), 'hooks of a folder git does not use')
  const gutted = { ...diffs, '.githooks/pre-commit': diff('.githooks/pre-commit', { hunks: ['-exec node x', '+exit 0'] }) }
  assert.ok(!installerChange({ paths: real, hooksDir: '.githooks', diffOf: p => gutted[p] }))
  assert.ok(installerChange({ paths: [LOCK_FILE, 'README.md'], hooksDir: null, diffOf, isCode: p => p !== 'README.md' && !p.startsWith('.coordinacion/') }))
})

test('a last line without its newline that the installer completes is tolerated, and only that', () => {
  const nonl = (file, last, hunks) => diff(file, { hunks: [`-${last}`, '\\ No newline at end of file', `+${last}`, ...hunks] })
  assert.ok(installerDiffOk('.gitignore', nonl('.gitignore', 'node_modules', GITIGNORE_ENTRIES.map(e => `+${e}`))))
  assert.ok(installerDiffOk('.githooks/pre-commit', nonl('.githooks/pre-commit', '#!/bin/sh', [`+${HOOK_LINE('pre-commit')}`])))
  // The removed line must come back unchanged and first; nothing else may be removed or added.
  assert.ok(!installerDiffOk('.gitignore', nonl('.gitignore', 'node_modules', ['+other'])))
  assert.ok(!installerDiffOk('.gitignore', diff('.gitignore', { hunks: ['-node_modules', '\\ No newline at end of file', '+node-modules', ...GITIGNORE_ENTRIES.map(e => `+${e}`)] })))
  assert.ok(!installerDiffOk('.gitignore', diff('.gitignore', { hunks: ['-node_modules', '+node_modules', ...GITIGNORE_ENTRIES.map(e => `+${e}`)] })), 'without the no-newline mark')
  assert.ok(!installerDiffOk('.githooks/pre-commit', diff('.githooks/pre-commit', { hunks: ['-exit 1', '-#!/bin/sh', '\\ No newline at end of file', '+#!/bin/sh', `+${HOOK_LINE('pre-commit')}`] })))
  assert.ok(!installerDiffOk('.gitignore', diff('.gitignore', { hunks: [...GITIGNORE_ENTRIES.map(e => `+${e}`), '\\ No newline at end of file'] })), 'the installer always ends with a newline')
})
