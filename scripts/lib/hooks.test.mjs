// Tests for lib/hooks.mjs: the line added to someone else's git hook and its idempotent insertion.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { HOOK_LINE, ensureHookLine } from './hooks.mjs'

const templates = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'hooks')

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-hooks-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

const count = (text, needle) => text.split(needle).length - 1

test('HOOK_LINE is the documented line, marked and without exec', () => {
  assert.equal(
    HOOK_LINE('pre-commit'),
    '[ -f "$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs" ] && { node "$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs" pre-commit || exit 1; } # cuadrilla-hook',
  )
  assert.doesNotMatch(HOOK_LINE('pre-merge-commit'), /\bexec\b/)
  assert.throws(() => HOOK_LINE('post-commit'), /pre-commit or pre-merge-commit/)
})

test('ensureHookLine inserts the line right after the shebang, before any exit or exec, once', t => {
  const file = path.join(tmp(t), 'pre-commit')
  fs.writeFileSync(file, '#!/bin/sh\nset -e\necho mine > out.txt\nexec true\n', { mode: 0o755 })
  assert.equal(ensureHookLine(file, 'pre-commit'), 'inserted')
  assert.equal(ensureHookLine(file, 'pre-commit'), 'present')
  const text = fs.readFileSync(file, 'utf8')
  assert.equal(text, `#!/bin/sh\n${HOOK_LINE('pre-commit')}\nset -e\necho mine > out.txt\nexec true\n`)
  assert.equal(count(text, '# cuadrilla-hook'), 1)
  assert.ok(fs.statSync(file).mode & 0o100)
})

test('ensureHookLine puts the line first in a hook without a shebang', t => {
  const file = path.join(tmp(t), 'pre-merge-commit')
  fs.writeFileSync(file, 'echo mine\n', { mode: 0o755 })
  ensureHookLine(file, 'pre-merge-commit')
  assert.equal(fs.readFileSync(file, 'utf8'), `${HOOK_LINE('pre-merge-commit')}\necho mine\n`)
})

test('ensureHookLine creates a missing hook from the template, executable', t => {
  const file = path.join(tmp(t), 'hooks', 'pre-commit')
  assert.equal(ensureHookLine(file, 'pre-commit'), 'created')
  assert.equal(fs.readFileSync(file, 'utf8'), fs.readFileSync(path.join(templates, 'pre-commit'), 'utf8'))
  assert.equal(fs.statSync(file).mode & 0o777, 0o755)
  assert.equal(ensureHookLine(file, 'pre-commit'), 'present')
})

test('the templates are executable sh scripts that skip without node and exec hook.mjs', () => {
  for (const name of ['pre-commit', 'pre-merge-commit']) {
    const file = path.join(templates, name)
    assert.ok(fs.statSync(file).mode & 0o100, `${name} is not executable`)
    assert.equal(
      fs.readFileSync(file, 'utf8'),
      [
        '#!/bin/sh',
        `command -v node >/dev/null 2>&1 || { echo "${name}: node not found; cuadrilla guards skipped" >&2; exit 0; }`,
        `exec node "$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs" ${name}`,
        '',
      ].join('\n'),
    )
  }
})
