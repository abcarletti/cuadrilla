// Tests of uninstall.mjs: what install.mjs writes goes, what the project wrote stays.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { METHOD_BEGIN, METHOD_TEXT, ensureMethodBlock, removeMethodBlock } from './lib/agents-md.mjs'
import { HOOK_LINE, removeHookLine } from './lib/hooks.mjs'
import './lib/test-git-env.mjs'

const scripts = path.dirname(fileURLToPath(import.meta.url))
const AGENTS = '# App\n\nRules.\n'
const HOOK = '#!/bin/sh\n# the line above runs .coordinacion/scripts/hook.mjs\necho own\n'

function project(t, { ownHooks = false } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-uninstall-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  const commit = message => {
    git('add', '-A')
    git('commit', '-q', '--no-verify', '-m', message)
  }
  const node = (script, ...args) => spawnSync(process.execPath, [path.join(scripts, script), '--project', dir, ...args], { encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  write('AGENTS.md', AGENTS)
  write('.gitignore', 'node_modules\n')
  write('check.sh', 'true\n')
  if (ownHooks) {
    write('.githooks/pre-commit', HOOK)
    fs.chmodSync(path.join(dir, '.githooks/pre-commit'), 0o755)
    git('config', 'core.hooksPath', '.githooks')
  }
  commit('app')
  const before = git('rev-parse', 'HEAD^{tree}')
  const installed = node('install.mjs')
  assert.equal(installed.status, 0, installed.stderr)
  commit('chore: set up cuadrilla')
  const there = rel => fs.existsSync(path.join(dir, rel))
  const read = rel => fs.readFileSync(path.join(dir, rel), 'utf8')
  return { dir, git, write, commit, there, read, before, uninstall: (...args) => node('uninstall.mjs', ...args) }
}

test('an untouched install goes whole: only the records are left, and git is as it was', t => {
  const p = project(t)
  const dry = p.uninstall('--dry-run')
  assert.equal(dry.status, 0, dry.stderr)
  assert.equal(p.git('status', '--porcelain'), '', 'a dry run writes nothing')
  assert.equal(p.git('config', 'core.hooksPath'), '.coordinacion/hooks')
  const r = p.uninstall()
  assert.equal(r.status, 0, r.stdout + r.stderr)
  for (const gone of ['.coordinacion/scripts', '.coordinacion/hooks', '.coordinacion/cuadrilla.json', '.coordinacion/cuadrilla-lock.json']) assert.ok(!p.there(gone), gone)
  assert.ok(p.there('.coordinacion/estado.md') && p.there('.coordinacion/decisiones.md'))
  for (const key of ['core.hooksPath', 'branch.main.mergeoptions']) assert.equal(spawnSync('git', ['config', '--get', key], { cwd: p.dir }).status, 1, key)
  // Without the records, the tree is the one before the install.
  p.git('rm', '-rq', '--cached', '.coordinacion')
  p.git('add', '-u')
  assert.equal(p.git('write-tree'), p.before)
  // And it can be told apart from a project that has it.
  p.commit('chore: remove cuadrilla')
  assert.match(p.uninstall().stderr, /not installed[\s\S]*next: /)
})

test('the project keeps its own hook, a created hook goes, and the machine state stays ignored', t => {
  const p = project(t, { ownHooks: true })
  assert.match(p.read('.githooks/pre-commit'), /cuadrilla-hook/)
  p.write('.coordinacion/encargos/a.md', 'brief')
  p.write('check.sh', 'node .coordinacion/scripts/evidence-check.mjs\n')
  p.commit('check')
  const r = p.uninstall()
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(p.read('.githooks/pre-commit'), HOOK)
  assert.equal(fs.statSync(path.join(p.dir, '.githooks/pre-commit')).mode & 0o111, 0o111)
  assert.ok(!p.there('.githooks/pre-merge-commit'))
  assert.equal(p.git('config', 'core.hooksPath'), '.githooks')
  assert.equal(p.read('.gitignore'), 'node_modules\n.coordinacion/encargos/\n')
  assert.equal(p.read('.coordinacion/encargos/a.md'), 'brief')
  assert.match(r.stdout, /check\.sh still names cuadrilla's scripts \(line 1\)/)
})

test('what was edited stays with its lock, exits 1, and a rerun finishes', t => {
  const p = project(t)
  p.write('.coordinacion/scripts/runs.mjs', '// mine\n')
  p.write('.coordinacion/scripts/own.mjs', '// a script of the project\n')
  p.write('AGENTS.md', p.read('AGENTS.md').replace('cuadrilla. ', 'cuadrilla, mostly. '))
  p.commit('edits')
  const r = p.uninstall()
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stdout, /keep +\.coordinacion\/scripts\/runs\.mjs \(edited by hand[\s\S]*keep +AGENTS\.md/)
  assert.equal(p.read('.coordinacion/scripts/runs.mjs'), '// mine\n')
  assert.ok(p.read('AGENTS.md').includes(METHOD_BEGIN) && p.there('.coordinacion/cuadrilla-lock.json') && !p.there('.coordinacion/scripts/run.mjs'))
  fs.unlinkSync(path.join(p.dir, '.coordinacion/scripts/runs.mjs'))
  p.write('AGENTS.md', AGENTS)
  p.commit('by hand')
  const again = p.uninstall()
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.ok(!p.there('.coordinacion/cuadrilla-lock.json'))
  assert.equal(p.read('.coordinacion/scripts/own.mjs'), '// a script of the project\n')
})

test('it refuses, without writing, a dirty tree, an open milestone, another branch and a worktree', t => {
  const p = project(t)
  const refused = (re, ...args) => {
    const r = p.uninstall(...args)
    assert.equal(r.status, 2, r.stdout)
    assert.match(r.stderr, re)
    assert.match(r.stderr, /\nnext: /)
    assert.ok(p.there('.coordinacion/scripts/run.mjs') && p.there('.coordinacion/cuadrilla.json'))
  }
  refused(/unknown argument/, '--force')
  p.write('new.txt', 'x')
  refused(/uncommitted changes/)
  fs.unlinkSync(path.join(p.dir, 'new.txt'))
  p.git('switch', '-qc', 'other')
  refused(/not on the base branch main/)
  p.git('switch', '-q', 'main')
  const wt = `${p.dir}-wt`
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }))
  p.git('worktree', 'add', '-q', '-b', 'wt', wt)
  const inWorktree = spawnSync(process.execPath, [path.join(scripts, 'uninstall.mjs'), '--project', wt], { encoding: 'utf8' })
  assert.equal(inWorktree.status, 2)
  assert.match(inWorktree.stderr, /is a worktree/)
  const opened = spawnSync(process.execPath, [path.join(p.dir, '.coordinacion/scripts/open-milestone.mjs'), '--milestone', 'H1'], { cwd: p.dir, encoding: 'utf8' })
  assert.equal(opened.status, 0, opened.stdout + opened.stderr)
  refused(/milestone H1 is open/)
})

test('a hook that calls hook.mjs in its own way is refused: it would fail on every commit', t => {
  const p = project(t, { ownHooks: true })
  p.write('.githooks/pre-commit', '#!/bin/sh\nexec node .coordinacion/scripts/hook.mjs pre-commit\n')
  p.commit('own call')
  const r = p.uninstall()
  assert.equal(r.status, 2, r.stdout)
  assert.match(r.stderr, /\.githooks\/pre-commit calls cuadrilla's scripts[\s\S]*next: take the calls/)
  assert.equal(p.git('status', '--porcelain'), '')
  assert.ok(p.there('.coordinacion/scripts/hook.mjs'))
})

test('it refuses what would leave the project without its hooks or unable to commit', t => {
  const p = project(t)
  const refused = re => {
    const r = p.uninstall()
    assert.equal(r.status, 2, r.stdout)
    assert.match(r.stderr, re)
    assert.ok(p.there('.coordinacion/scripts/run.mjs'))
    assert.equal(p.git('status', '--porcelain'), '')
  }
  p.write('.coordinacion/hooks/commit-msg', '#!/bin/sh\ntrue\n')
  p.commit('own hook')
  refused(/holds hooks of the project \(commit-msg\)/)
  p.git('rm', '-q', '.coordinacion/hooks/commit-msg')
  p.write('.husky/pre-commit', 'node .coordinacion/scripts/hook.mjs pre-commit\n')
  p.commit('husky')
  refused(/\.husky\/pre-commit calls/)
  p.git('rm', '-q', '.husky/pre-commit')
  p.commit('no husky')
  p.git('config', '--unset', 'core.hooksPath')
  const env = { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '.coordinacion/hooks' }
  const global = spawnSync(process.execPath, [path.join(scripts, 'uninstall.mjs'), '--project', p.dir], { env, encoding: 'utf8' })
  assert.equal(global.status, 2)
  assert.match(global.stderr, /not of this repository/)
  assert.ok(p.there('.coordinacion/scripts/run.mjs'))
  const hook = path.join(p.dir, '.git/hooks/pre-commit')
  fs.writeFileSync(hook, `#!/bin/sh\n${HOOK_LINE('pre-commit')}\nnode .coordinacion/scripts/skip-check.mjs || exit 1\n`)
  refused(/hooks\/pre-commit calls/)
  // Every other byte of a hook that git does not keep stays.
  fs.writeFileSync(hook, Buffer.from(`#!/bin/sh\n${HOOK_LINE('pre-commit')}\n# \xe9\n`, 'latin1'))
  assert.equal(p.uninstall().status, 0)
  assert.equal(fs.readFileSync(hook, 'latin1'), '#!/bin/sh\n# \xe9\n')
})

test('scripts checked out with CRLF are still the installed ones', t => {
  const p = project(t)
  p.git('config', 'core.autocrlf', 'false')
  p.write('.coordinacion/scripts/runs.mjs', p.read('.coordinacion/scripts/runs.mjs').replaceAll('\n', '\r\n'))
  p.commit('crlf')
  const r = p.uninstall()
  assert.equal(r.status, 0, r.stdout)
  assert.ok(!p.there('.coordinacion/scripts/runs.mjs'))
})

test('a lock cannot point the deletion outside the scripts and hooks folders', t => {
  const p = project(t)
  const lock = JSON.parse(p.read('.coordinacion/cuadrilla-lock.json'))
  const hash = lock.files['.coordinacion/scripts/run.mjs']
  p.write('src/a.mjs', p.read('.coordinacion/scripts/run.mjs'))
  p.write('.coordinacion/cuadrilla-lock.json', JSON.stringify({ ...lock, files: { ...lock.files, 'src/a.mjs': hash, '.coordinacion/scripts/../../src/a.mjs': hash } }))
  p.commit('lock')
  assert.equal(p.uninstall().status, 0)
  assert.ok(p.there('src/a.mjs'))
})

test('removeMethodBlock and removeHookLine undo the insertion and refuse an edited one', () => {
  for (const text of ['# T\n\nbody\n', 'body\n', '# T\n']) for (const block of Object.values(METHOD_TEXT)) {
    assert.equal(removeMethodBlock(ensureMethodBlock(text, block).text).trimEnd(), text.trimEnd())
  }
  assert.equal(removeMethodBlock(`${METHOD_BEGIN}\nother\n`), null)
  assert.equal(removeHookLine(`#!/bin/sh\n${HOOK_LINE('pre-commit')}\n`, 'pre-commit'), '')
  assert.equal(removeHookLine(`#!/bin/sh\n${HOOK_LINE('pre-commit')} && x\n`, 'pre-commit'), null)
})
