// Tests for hook.mjs with real `git commit` and `git merge` runs: temporary repositories whose
// `.coordinacion/scripts` is a link to these scripts, their own TMPDIR (the lock of this machine is not seen) and no
// global git configuration.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { codeHash } from './lib/runs.mjs'
import { HOOK_LINE, ensureHookLine } from './lib/hooks.mjs'
import { GITIGNORE_ENTRIES } from './lib/install-plan.mjs'
import { mergeTree } from './merge-check-guard.mjs'
import './lib/test-git-env.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const templates = path.join(here, '..', 'templates', 'hooks')
const hookScript = path.join(here, 'hook.mjs')
const CHECK = 'npm run check'
const MARKER = '<!-- evidencia obligatoria desde aquí -->'
const estado = (...lines) => ['# Estado', '', MARKER, ...lines, ''].join('\n')

// `hooks`: 'template' (core.hooksPath = .coordinacion/hooks) or a function that installs others.
function sandbox(t, { hooks = 'template' } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-hook-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const tmp = path.join(dir, 'tmp')
  const repo = path.join(dir, 'repo')
  fs.mkdirSync(tmp)
  fs.mkdirSync(path.join(repo, '.coordinacion'), { recursive: true })
  const env = { ...process.env, TMPDIR: tmp, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }
  for (const name of Object.keys(env)) if (name.startsWith('GIT_') && !name.startsWith('GIT_CONFIG_')) delete env[name]
  const git = (...args) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, env, encoding: 'utf8' })
  const ok = (...args) => {
    const r = git(...args)
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  ok('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(repo, '.coordinacion', 'cuadrilla.json'), JSON.stringify({
    version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], commands: { check: CHECK, e2e: null, stress: null }, e2eTriggers: [],
  }))
  fs.writeFileSync(path.join(repo, '.coordinacion', 'estado.md'), estado())
  fs.symlinkSync(here, path.join(repo, '.coordinacion', 'scripts'))
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), '/.coordinacion/scripts\n/own-hook-ran\n')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
  ok('add', '-A')
  ok('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'chore: init')
  if (hooks === 'template') {
    fs.cpSync(templates, path.join(repo, '.coordinacion', 'hooks'), { recursive: true })
    ok('add', '-A')
    ok('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'chore: hooks')
    ok('config', 'core.hooksPath', '.coordinacion/hooks')
  } else {
    hooks(repo, ok)
  }
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
    fs.writeFileSync(path.join(repo, file), text)
  }
  // A refused commit leaves nothing behind (neither staged nor on disk), so the next commit only carries its own file.
  const commit = (file, text, message = 'feat: change') => {
    write(file, text)
    ok('add', '-A')
    const r = git('commit', '-q', '-m', message)
    if (r.status !== 0) {
      ok('reset', '-q')
      fs.rmSync(path.join(repo, file))
    }
    return r
  }
  // A branch to merge that is not a fast-forward; prepared without hooks.
  const branchToMerge = () => {
    ok('switch', '-q', '-c', 'feat/x')
    write('feature.txt', 'f\n')
    ok('add', '-A')
    ok('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'feat: x')
    ok('switch', '-q', 'main')
    write('main-side.txt', 'm\n')
    ok('add', '-A')
    ok('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'feat: main side')
  }
  const record = code => {
    const file = path.join(repo, '.git', 'cuadrilla', 'runs.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const r = { v: 1, id: `r${Math.random().toString(36).slice(2, 8)}`, at: '2026-12-13T10:00:00.000Z', kind: 'check', command: CHECK, sha: 'a'.repeat(40), code, branch: 'feat/x', dirty: false, ok: true, flaky: false, exitCode: 0, seconds: 1, failures: [], unidentified: [] }
    fs.appendFileSync(file, `${JSON.stringify(r)}\n`)
  }
  const openMilestone = () => commit('.coordinacion/estado.md', estado('H1 ABIERTO 2026-12-13 10:00 abcdef1'), 'docs: open H1')
  const lockDir = () =>
    spawnSync(process.execPath, ['--input-type=module', '-e', `import { lockDir } from '${pathToFileURL(path.join(here, 'lib', 'lock.mjs')).href}'; console.log(lockDir('merge'))`], {
      cwd: repo, env, encoding: 'utf8',
    }).stdout.trim()
  return { dir, repo, env, git, ok, write, commit, branchToMerge, record, openMilestone, lockDir }
}

test('pre-commit refuses a code commit on the base of the main tree when no milestone is open', t => {
  const s = sandbox(t)
  const head = s.ok('rev-parse', 'HEAD')
  const r = s.commit('src/x.js', 'x\n')
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /no milestone is open/)
  assert.match(r.stderr, /\nnext: open a milestone with open-milestone\.mjs, or commit this on a task branch\n$/)
  assert.equal(s.ok('rev-parse', 'HEAD'), head)
})

test('pre-commit lets through a change only in .coordinacion/ or docs/ with no milestone open', t => {
  const s = sandbox(t)
  assert.equal(s.commit('.coordinacion/notes.md', 'n\n', 'docs: notes').status, 0)
  assert.equal(s.commit('docs/a.md', 'd\n', 'docs: a').status, 0)
})

test('pre-commit lets a code commit through while a milestone is open, and refuses it again once closed', t => {
  const s = sandbox(t)
  assert.equal(s.openMilestone().status, 0)
  assert.equal(s.commit('src/x.js', 'x\n').status, 0)
  assert.equal(s.commit('.coordinacion/estado.md', estado('H1 ABIERTO 2026-12-13 10:00 abcdef1', 'H1 CERRADO 2026-12-13 11:00 abcdef2'), 'docs: close H1').status, 0)
  assert.equal(s.commit('src/y.js', 'y\n').status, 1)
  assert.equal(s.commit('.coordinacion/estado.md', estado('H1 ABIERTO 2026-12-13 10:00 abcdef1', 'H1 CERRADO 2026-12-13 11:00 abcdef2', 'H1 REABIERTO 2026-12-13 12:00 abcdef3'), 'docs: reopen H1').status, 0)
  assert.equal(s.commit('src/y.js', 'y\n').status, 0)
})

test('pre-commit never refuses a code commit on a task branch or in a linked worktree', t => {
  const s = sandbox(t)
  s.ok('switch', '-q', '-c', 'feat/y')
  assert.equal(s.commit('src/x.js', 'x\n').status, 0)
  const wt = path.join(s.dir, 'wt')
  s.ok('worktree', 'add', '-q', wt, 'main')
  // In a real project the scripts and hooks are versioned; here they are linked and copied by hand.
  fs.mkdirSync(path.join(wt, '.coordinacion'), { recursive: true })
  fs.symlinkSync(here, path.join(wt, '.coordinacion', 'scripts'))
  fs.cpSync(templates, path.join(wt, '.coordinacion', 'hooks'), { recursive: true })
  fs.writeFileSync(path.join(wt, 'z.js'), 'z\n')
  const add = spawnSync('git', ['add', '-A'], { cwd: wt, env: s.env })
  assert.equal(add.status, 0)
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', 'commit', '-q', '-m', 'feat: z'], { cwd: wt, env: s.env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
})

test('pre-commit refuses while another live process holds the merge lock', t => {
  const s = sandbox(t)
  const owner = spawn('sleep', ['60'], { stdio: 'ignore' })
  t.after(() => owner.kill('SIGKILL'))
  const dir = s.lockDir()
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: owner.pid, childPid: null, cwd: '/x', startedAt: 'now' }))
  const r = s.commit('.coordinacion/notes.md', 'n\n', 'docs: notes')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /merge lock is held by another process/)
})

test('pre-merge-commit refuses a merge without a green check and lets the one with it through', t => {
  const s = sandbox(t)
  s.branchToMerge()
  const first = s.git('merge', '--no-ff', 'feat/x', '-m', 'merge: x')
  assert.notEqual(first.status, 0)
  assert.match(first.stderr, /merge refused: no green check/)
  s.ok('merge', '--abort')
  s.record(codeHash(mergeTree('main', 'feat/x', s.repo).tree, s.repo))
  assert.equal(s.git('merge', '--no-ff', 'feat/x', '-m', 'merge: x').status, 0)
  assert.equal(s.ok('log', '-1', '--format=%s'), 'merge: x')
})

test('pre-merge-commit lets a merge that brings no code through without any check (review focus 6)', t => {
  const s = sandbox(t)
  s.ok('switch', '-q', '-c', 'chore/cuadrilla-update')
  s.write('.coordinacion/new.md', 'n\n')
  s.ok('add', '-A')
  s.ok('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'chore: update')
  s.ok('switch', '-q', 'main')
  s.write('.coordinacion/other.md', 'o\n')
  s.ok('add', '-A')
  s.ok('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'docs: other')
  const r = s.git('merge', '--no-ff', 'chore/cuadrilla-update', '-m', 'merge: update')
  assert.equal(r.status, 0, r.stderr)
})

test('pre-commit refuses to finish with git commit a merge without a check', t => {
  const s = sandbox(t)
  s.branchToMerge()
  assert.notEqual(s.git('merge', '--no-ff', 'feat/x', '-m', 'merge: x').status, 0)
  const rejected = s.git('commit', '--no-edit')
  assert.notEqual(rejected.status, 0)
  assert.match(rejected.stderr, /merge refused/)
  s.record(codeHash(mergeTree('main', 'feat/x', s.repo).tree, s.repo))
  assert.equal(s.git('commit', '--no-edit').status, 0)
  assert.equal(s.ok('log', '-1', '--format=%P').split(' ').length, 2)
})

test('hook.mjs exits 0 without .coordinacion/cuadrilla.json and 2 with an unknown hook name', t => {
  const s = sandbox(t)
  fs.rmSync(path.join(s.repo, '.coordinacion', 'cuadrilla.json'))
  s.write('src/x.js', 'x\n')
  s.ok('add', '-A')
  assert.equal(spawnSync(process.execPath, [hookScript, 'pre-commit'], { cwd: s.repo, env: s.env }).status, 0)
  const bad = spawnSync(process.execPath, [hookScript, 'post-commit'], { cwd: s.repo, env: s.env, encoding: 'utf8' })
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /\nnext: /)
})

test('the template hook skips with a message when node is not on the PATH', t => {
  const nodeless = ['/usr/bin', '/bin'].filter(dir => !fs.existsSync(path.join(dir, 'node'))).join(':')
  if (nodeless.split(':').length < 2) return t.skip('node lives in /usr/bin or /bin here')
  const s = sandbox(t)
  const r = spawnSync('/bin/sh', [path.join(templates, 'pre-commit')], { cwd: s.repo, env: { ...s.env, PATH: nodeless }, encoding: 'utf8' })
  assert.equal(r.status, 0)
  assert.match(r.stderr, /pre-commit: node not found; cuadrilla guards skipped/)
})

// Review focus 2: someone else's hooks under their own core.hooksPath.
function ownHooks(body) {
  return (repo, ok) => {
    const dir = path.join(repo, '.githooks')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, 'pre-commit'), body, { mode: 0o755 })
    ok('config', 'core.hooksPath', '.githooks')
    ensureHookLine(path.join(dir, 'pre-commit'), 'pre-commit')
    ensureHookLine(path.join(dir, 'pre-commit'), 'pre-commit')
    ok('add', '-A')
    ok('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'chore: own hooks')
  }
}

test('focus 2: an own pre-commit ending in exec still runs, the guard runs first and the line is there once', t => {
  const s = sandbox(t, { hooks: ownHooks('#!/bin/sh\necho ran >> "$(git rev-parse --show-toplevel)/own-hook-ran"\nexec true\n') })
  const text = fs.readFileSync(path.join(s.repo, '.githooks', 'pre-commit'), 'utf8')
  assert.equal(text.split('# cuadrilla-hook').length - 1, 1)
  const refused = s.commit('src/x.js', 'x\n')
  assert.equal(refused.status, 1, refused.stderr)
  assert.match(refused.stderr, /no milestone is open/)
  assert.equal(s.commit('.coordinacion/notes.md', 'n\n', 'docs: notes').status, 0)
  assert.equal(fs.readFileSync(path.join(s.repo, 'own-hook-ran'), 'utf8'), 'ran\n')
})

test('focus 2: an own pre-commit that exits early without MERGE_HEAD does not hide the guard', t => {
  const s = sandbox(t, { hooks: ownHooks('#!/bin/sh\ngit rev-parse -q --verify MERGE_HEAD >/dev/null || exit 0\necho merging >> "$(git rev-parse --show-toplevel)/own-hook-ran"\n') })
  const text = fs.readFileSync(path.join(s.repo, '.githooks', 'pre-commit'), 'utf8')
  assert.equal(text.split('# cuadrilla-hook').length - 1, 1)
  const refused = s.commit('src/x.js', 'x\n')
  assert.equal(refused.status, 1, refused.stderr)
  assert.match(refused.stderr, /no milestone is open/)
  assert.equal(s.openMilestone().status, 0)
  assert.equal(s.commit('src/x.js', 'x\n').status, 0)
})

test('pre-commit applies the merge check to a squash merge committed on the base', t => {
  const s = sandbox(t)
  assert.equal(s.openMilestone().status, 0)
  s.branchToMerge()
  s.ok('merge', '--squash', 'feat/x')
  const refused = s.git('commit', '-q', '-m', 'feat: squash x')
  assert.equal(refused.status, 1, refused.stderr)
  assert.match(refused.stderr, /merge refused: no green check/)
  s.record(codeHash(s.ok('write-tree'), s.repo))
  const r = s.git('commit', '-q', '-m', 'feat: squash x')
  assert.equal(r.status, 0, r.stderr)
})

test('pre-commit does not count markdown at the repository root as code, but does count it deeper', t => {
  const s = sandbox(t)
  for (const file of ['README.md', 'AGENTS.md', 'CHANGELOG.md']) assert.equal(s.commit(file, 'x\n', `docs: ${file}`).status, 0, file)
  const r = s.commit('src/notes.md', 'x\n')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no milestone is open/)
})

test('pre-commit lets the installer commit through with no milestone open, and nothing else that touches the lock (D11)', t => {
  const s = sandbox(t, { hooks: ownHooks('#!/bin/sh\nexit 0\n') })
  let n = 0
  const lockCommit = (files, managed = []) => {
    for (const [file, text] of Object.entries(files)) s.write(file, text)
    s.write('.coordinacion/cuadrilla-lock.json', `${JSON.stringify({ version: '1.0.0', files: {}, managed, n: n++ })}\n`)
    s.ok('add', '-A')
    const r = s.git('commit', '-q', '-m', 'chore: update cuadrilla')
    if (r.status !== 0) s.ok('reset', '-q', '--hard')
    return r
  }
  // What the installer writes: its .gitignore entries and a missing hook created with the line, executable.
  fs.writeFileSync(path.join(s.repo, '.githooks', 'pre-merge-commit'), `#!/bin/sh\n${HOOK_LINE('pre-merge-commit')}\n`, { mode: 0o755 })
  const installer = lockCommit({ '.gitignore': `${GITIGNORE_ENTRIES.join('\n')}\n` }, ['.gitignore', '.githooks/pre-merge-commit'])
  assert.equal(installer.status, 0, installer.stderr)
  // A path the lock claims to manage is still code (attack 1), and so is any other content of an installer path (2).
  const attacks = {
    'code listed in managed': [{ 'apps/api/evil.go': 'package evil\n' }, ['apps/api/evil.go']],
    'another .gitignore line': [{ '.gitignore': `${GITIGNORE_ENTRIES.join('\n')}\napps/\n` }, ['.gitignore']],
    'a hook with an extra line': [{ '.githooks/pre-merge-commit': `#!/bin/sh\n${HOOK_LINE('pre-merge-commit')}\nexit 0\n` }, ['.githooks/pre-merge-commit']],
    'a hook gutted': [{ '.githooks/pre-merge-commit': '#!/bin/sh\nexit 0\n' }, ['.githooks/pre-merge-commit']],
  }
  for (const [name, [files, managed]] of Object.entries(attacks)) {
    const r = lockCommit(files, managed)
    assert.equal(r.status, 1, `${name}: ${r.stderr}`)
    assert.match(r.stderr, /no milestone is open/, name)
  }
  // A hook created with exactly the installer's content, executable, but outside the hooks folder is code.
  fs.mkdirSync(path.join(s.repo, 'tools'))
  fs.writeFileSync(path.join(s.repo, 'tools', 'pre-commit'), `#!/bin/sh\n${HOOK_LINE('pre-commit')}\n`, { mode: 0o755 })
  const outside = lockCommit({}, ['tools/pre-commit'])
  assert.equal(outside.status, 1, outside.stderr)
  assert.match(outside.stderr, /tools\/pre-commit/)
  // A managed path without a change of the lock is code too.
  const alone = s.commit('.gitignore', 'y\n', 'chore: ignore')
  assert.equal(alone.status, 1, alone.stderr)
})

test('pre-commit lets the installer\'s opencode.json through with no milestone open, judged on the index (D11)', async t => {
  const { projectPatch } = await import('./lib/opencode.mjs')
  const s = sandbox(t)
  const good = `${JSON.stringify(projectPatch(null, { ui: true }).config, null, 2)}\n`
  const loose = `${JSON.stringify({ ...JSON.parse(good), permission: { bash: 'allow' } }, null, 2)}\n`
  let n = 0
  // Stages the lock and `staged` as opencode.json, then leaves `onDisk` in the working tree.
  const lockCommit = (staged, onDisk) => {
    s.write('.coordinacion/cuadrilla-lock.json', `${JSON.stringify({ version: '1.0.0', files: {}, n: n++ })}\n`)
    s.write('opencode.json', staged)
    s.ok('add', '-A')
    s.write('opencode.json', onDisk)
    const r = s.git('commit', '-q', '-m', 'chore: update cuadrilla')
    if (r.status !== 0) s.ok('reset', '-q', '--hard')
    return r
  }
  const refused = lockCommit(loose, good)
  assert.equal(refused.status, 1, 'a permission key in the index is code, whatever the working tree says')
  assert.match(refused.stderr, /opencode\.json/)
  const installer = lockCommit(good, loose)
  assert.equal(installer.status, 0, installer.stderr)
})
