// Tests for lib/hooks.mjs: the line added to someone else's git hook and its idempotent insertion.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { HOOK_LINE, ensureHookLine } from './hooks.mjs'
import './test-git-env.mjs'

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
    'if [ -f "$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs" ] && command -v node >/dev/null 2>&1; then node "$(git rev-parse --show-toplevel)/.coordinacion/scripts/hook.mjs" pre-commit || exit 1; fi # cuadrilla-hook',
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

test('ensureHookLine accepts sh, bash, zsh and dash shebangs, also through env', t => {
  const dir = tmp(t)
  for (const [i, shebang] of ['#!/bin/sh', '#!/bin/bash -e', '#!/usr/bin/env bash', '#!/usr/bin/env zsh', '#! /bin/dash'].entries()) {
    const file = path.join(dir, `hook${i}`)
    fs.writeFileSync(file, `${shebang}\necho mine\n`)
    assert.equal(ensureHookLine(file, 'pre-commit'), 'inserted', shebang)
  }
})

test('ensureHookLine refuses a hook in another language, with a next: line, and leaves it untouched', t => {
  const dir = tmp(t)
  for (const shebang of ['#!/usr/bin/env node', '#!/usr/bin/python3', '#!/usr/bin/env -S deno run']) {
    const file = path.join(dir, 'hook')
    fs.writeFileSync(file, `${shebang}\nconsole.log(1)\n`)
    assert.throws(() => ensureHookLine(file, 'pre-commit'), err => /not a shell script/.test(err.message) && /\nnext: add .*by hand.*$/.test(err.message))
    assert.equal(fs.readFileSync(file, 'utf8'), `${shebang}\nconsole.log(1)\n`)
  }
})

test('ensureHookLine makes the hook it edits executable', t => {
  const file = path.join(tmp(t), 'pre-commit')
  fs.writeFileSync(file, '#!/bin/sh\necho mine\n', { mode: 0o644 })
  ensureHookLine(file, 'pre-commit')
  assert.equal(fs.statSync(file).mode & 0o777, 0o755)
})

test('the hook line lets the commit through when node is missing', t => {
  const nodeless = ['/usr/bin', '/bin'].filter(d => !fs.existsSync(path.join(d, 'node'))).join(':')
  if (nodeless.split(':').length < 2) return t.skip('node lives in /usr/bin or /bin here')
  const repo = tmp(t)
  fs.mkdirSync(path.join(repo, '.coordinacion', 'scripts'), { recursive: true })
  fs.writeFileSync(path.join(repo, '.coordinacion', 'scripts', 'hook.mjs'), 'process.exit(1)\n')
  spawnSync('git', ['init', '-q'], { cwd: repo })
  const file = path.join(repo, 'pre-commit')
  fs.writeFileSync(file, '#!/bin/sh\necho own\n')
  ensureHookLine(file, 'pre-commit')
  const r = spawnSync('/bin/sh', [file], { cwd: repo, env: { PATH: nodeless, HOME: repo }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'own\n')
})

test('ensureHookLine puts the line first in a hook without a shebang', t => {
  const file = path.join(tmp(t), 'pre-merge-commit')
  fs.writeFileSync(file, 'echo mine\n', { mode: 0o755 })
  ensureHookLine(file, 'pre-merge-commit')
  assert.equal(fs.readFileSync(file, 'utf8'), `${HOOK_LINE('pre-merge-commit')}\necho mine\n`)
})

test('ensureHookLine creates a missing hook as a shebang and the guarded line, executable', t => {
  const file = path.join(tmp(t), 'hooks', 'pre-commit')
  assert.equal(ensureHookLine(file, 'pre-commit'), 'created')
  assert.equal(fs.readFileSync(file, 'utf8'), `#!/bin/sh\n${HOOK_LINE('pre-commit')}\n`)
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

test('a foreign hook with only a shebang and the line: commits pass without hook.mjs and stop when it refuses', t => {
  const repo = tmp(t)
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(repo, 'nogitconfig'), GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args) => spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: repo, env, encoding: 'utf8' })
  git('init', '-q')
  const hook = path.join(repo, '.git', 'hooks', 'pre-commit')
  fs.writeFileSync(hook, '#!/bin/sh\n', { mode: 0o755 })
  ensureHookLine(hook, 'pre-commit')
  assert.equal(fs.readFileSync(hook, 'utf8'), `#!/bin/sh\n${HOOK_LINE('pre-commit')}\n`)
  fs.writeFileSync(path.join(repo, 'a.txt'), '1\n')
  git('add', 'a.txt')
  const passes = git('commit', '-q', '-m', 'without hook.mjs')
  assert.equal(passes.status, 0, passes.stderr)
  fs.mkdirSync(path.join(repo, '.coordinacion', 'scripts'), { recursive: true })
  fs.writeFileSync(path.join(repo, '.coordinacion', 'scripts', 'hook.mjs'), 'process.exit(1)\n')
  fs.writeFileSync(path.join(repo, 'a.txt'), '2\n')
  git('add', '-A')
  const refused = git('commit', '-q', '-m', 'with a refusing hook.mjs')
  assert.notEqual(refused.status, 0)
  assert.equal(git('rev-list', '--count', 'HEAD').stdout.trim(), '1')
})
