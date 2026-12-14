// Tests of attention.mjs on temporary git repos; the desktop notification is always off.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import './lib/test-git-env.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'attention.mjs')
const env = { ...process.env, CUADRILLA_NO_NOTIFY: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e.x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e.x' }

function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-attention-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'first')
  const run = (cwd, ...args) => spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8' })
  return { dir, git, run }
}

test('add writes a timestamped entry and does not notify with CUADRILLA_NO_NOTIFY=1', t => {
  const { dir, run } = repo(t)
  // A fake notifier first in PATH would record any call; none is expected.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-attention-bin-'))
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }))
  for (const name of ['osascript', 'notify-send']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\ntouch "${bin}/called"\n`, { mode: 0o755 })
  const result = spawnSync(process.execPath, [script, 'add', '--kind', 'question', '--from', 'T3', '--text', 'which db?'], {
    cwd: dir,
    env: { ...env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  const text = fs.readFileSync(path.join(dir, '.coordinacion', 'ATENCION.md'), 'utf8')
  assert.match(text, /^- \[\d{4}-\d\d-\d\d \d\d:\d\d\] question from T3: which db\?$/m)
  assert.equal(fs.existsSync(path.join(bin, 'called')), false)
  assert.equal(run(dir, 'list').stdout.trim(), '1. [' + text.match(/\[(.*?)\]/)[1] + '] question from T3: which db?')
})

test('list and clear work on the numbered entries; a worktree writes to the main tree', t => {
  const { dir, git, run } = repo(t)
  const wt = path.join(path.dirname(dir), `${path.basename(dir)}-wt`)
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }))
  git('worktree', 'add', '-q', '-b', 'feat/w', wt)
  assert.equal(run(wt, 'add', '--kind', 'blocked', '--from', 'a', '--text', 'one').status, 0)
  assert.equal(run(dir, 'add', '--kind', 'question', '--from', 'b', '--text', 'two').status, 0)
  assert.equal(fs.existsSync(path.join(wt, '.coordinacion', 'ATENCION.md')), false)
  assert.equal(run(dir, 'list').stdout.trim().split('\n').length, 2)
  assert.equal(run(dir, 'clear', '--index', '1').status, 0)
  const left = run(dir, 'list').stdout.trim()
  assert.match(left, /^1\. \[.*\] question from b: two$/)
  assert.equal(run(dir, 'clear', '--index', '5').status, 2)
})

test('bad usage exits 2', t => {
  const { dir, run } = repo(t)
  assert.equal(run(dir, 'add', '--kind', 'oops', '--from', 'a', '--text', 'x').status, 2)
  assert.equal(run(dir, 'add', '--kind', 'blocked', '--from', 'a').status, 2)
  assert.equal(run(dir, 'frob').status, 2)
})
