// Tests of task-batch.mjs on temporary repositories with the real scripts, the real hooks and an open milestone: the
// check of the project is evidence-check plus a line in a log, as in a real one. Own TMPDIR, so no lock of this machine.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import './lib/test-git-env.mjs'
import { batchProblems } from './lib/evidence.mjs'
import { parseArgs } from './task-batch.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const flags = n => ['--task', `APP TASK B${n}`, '--branch', `feat/h1-b${n}`, '--title', `add ${n}`]

// `files`: task number -> { path: text } of its branch.
function sandbox(t, files, commands = {}, hooks = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-task-batch-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const main = path.join(dir, 'main')
  const log = path.join(dir, 'log')
  const tmp = path.join(dir, 'tmp')
  fs.mkdirSync(tmp)
  fs.writeFileSync(log, '')
  const env = { ...process.env, TMPDIR: tmp, LOG: log, TASK_CLOSE_LOCK_WAIT_SECONDS: '0', TASK_CLOSE_RETRY_SECONDS: '0' }
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: main, env, encoding: 'utf8' })
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  const node = (script, ...a) => spawnSync(process.execPath, [path.join(main, '.coordinacion/scripts', script), ...a], { cwd: main, env, encoding: 'utf8' })
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(main, file)), { recursive: true })
    fs.writeFileSync(path.join(main, file), text)
  }
  fs.mkdirSync(main)
  git('init', '-q', '-b', 'main')
  write('.coordinacion/cuadrilla.json', JSON.stringify({
    version: 1, cuadrillaVersion: '1.0.0', areas: ['APP'], e2eTriggers: ['web/'],
    commands: {
      check: 'node .coordinacion/scripts/evidence-check.mjs && echo check >> "$LOG" && test ! -f broken',
      e2e: 'true', stress: null, e2eTask: 'echo e2e {files} >> "$LOG"', worktreeSetup: 'echo setup >> "$LOG"', ...commands,
    },
  }))
  write('.coordinacion/estado.md', '## H1\n| H1 | x | **Hecho** | — |\n| H2 | x | **Hecho** | — |\n<!-- evidencia obligatoria desde aquí -->\n\n## Por dónde continuar\n1. x\n')
  write('.coordinacion/pendientes.md', '# Pendientes\n')
  fs.cpSync(here, path.join(main, '.coordinacion/scripts'), { recursive: true, filter: src => !src.endsWith('.test.mjs') })
  fs.cpSync(path.join(here, '..', 'templates', 'hooks'), path.join(main, '.coordinacion/hooks'), { recursive: true })
  for (const [name, text] of Object.entries(hooks)) {
    write(`.coordinacion/hooks/${name}`, `#!/bin/sh\n${text}\n`)
    fs.chmodSync(path.join(main, '.coordinacion/hooks', name), 0o755)
  }
  write('base.txt', 'base\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'chore: first')
  git('config', 'core.hooksPath', '.coordinacion/hooks')
  // As the installer leaves it: --ff-only has to win over it.
  git('config', 'branch.main.mergeoptions', '--no-ff')
  const opened = node('open-milestone.mjs', '--milestone', 'H1')
  assert.equal(opened.status, 0, opened.stderr)
  for (const [n, own] of Object.entries(files)) {
    git('switch', '-q', '-c', `feat/h1-b${n}`, 'main')
    for (const [file, text] of Object.entries(own)) write(file, text)
    git('add', '-A')
    git('commit', '-q', '-m', `feat: ${n}`)
    git('switch', '-q', 'main')
  }
  const ran = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean)
  const batch = (ns, ...extra) => node('task-batch.mjs', '--milestone', 'H1', ...ns.flatMap(flags), ...extra)
  const evidence = n => JSON.parse(fs.readFileSync(path.join(main, `.coordinacion/evidencias/tareas/${git('log', '--merges', '--format=%H', `--grep=task b${n} `).slice(0, 7)}.json`), 'utf8'))
  const untouched = head => {
    assert.equal(git('rev-parse', 'HEAD'), head)
    assert.equal(git('worktree', 'list').split('\n').length, 1)
    assert.equal(git('status', '--porcelain'), '')
    assert.deepEqual(fs.readdirSync(tmp).filter(f => f.endsWith('merge.lock')), [])
  }
  return { main, env, git, node, batch, ran, evidence, untouched, runsLog: path.join(main, '.git/cuadrilla/runs.jsonl') }
}

test('merges three tasks with one check and one e2e, each with its merge and its DONE, and evidence-check accepts it', t => {
  const s = sandbox(t, { 1: { 'web/a.ts': '1' }, 2: { 'api/b.ts': '2' }, 3: { 'web/c.ts': '3' } })
  const base = s.git('rev-parse', 'HEAD')
  const r = s.batch([1, 2, 3])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(s.ran(), ['setup', 'check', 'e2e api/b.ts web/a.ts web/c.ts'])
  assert.deepEqual(s.git('log', '--first-parent', '--merges', '--reverse', '--format=%s').split('\n'), [1, 2, 3].map(n => `merge: h1 app task b${n} add ${n}`))
  assert.equal(s.git('branch', '--list', 'feat/*'), '')
  const tip = s.git('log', '--merges', '-1', '--format=%H')
  const { scope, base: from, tip: to, exitCode, runId } = s.evidence(1).e2e
  assert.deepEqual({ scope, from, to, exitCode }, { scope: 'batch', from: base, to: tip, exitCode: 0 })
  assert.equal(s.evidence(3).e2e.runId, runId)
  assert.equal(s.evidence(2).e2e, null)
  const check = s.node('evidence-check.mjs')
  assert.equal(check.status, 0, check.stdout + check.stderr)
  s.untouched(s.git('rev-parse', 'HEAD'))
})

test('a red check merges nothing, names the run and a rerun without the culprit goes in', t => {
  const s = sandbox(t, { 1: { a: '1' }, 2: { broken: '2' }, 3: { c: '3' } })
  const head = s.git('rev-parse', 'HEAD')
  const r = s.batch([1, 2, 3])
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stderr, /APP TASK B1, APP TASK B2, APP TASK B3 \(run \S+\); nothing is merged\nnext: /)
  s.untouched(head)
  assert.equal(s.git('branch', '--list', 'feat/*').split('\n').length, 3)
  assert.equal(s.batch([1, 3]).status, 0)
})

test('a red e2e merges nothing, and the rerun reuses the green check', t => {
  const s = sandbox(t, { 1: { 'web/a': '1' }, 2: { b: '2' } }, { e2eTask: 'echo e2e >> "$LOG"; test -f "$LOG.ok"' })
  const head = s.git('rev-parse', 'HEAD')
  assert.equal(s.batch([1, 2]).status, 1)
  s.untouched(head)
  fs.writeFileSync(path.join(s.main, '..', 'log.ok'), '')
  const again = s.batch([1, 2])
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.match(again.stdout, /reusing the green check/)
  assert.deepEqual(s.ran(), ['setup', 'check', 'e2e', 'setup', 'e2e'])
})

test('a conflict between two tasks names the branch and runs nothing', t => {
  const s = sandbox(t, { 1: { 'base.txt': 'one\n' }, 2: { 'base.txt': 'two\n' } })
  const head = s.git('rev-parse', 'HEAD')
  const r = s.batch([1, 2])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /feat\/h1-b2 does not merge cleanly[\s\S]*next: leave feat\/h1-b2 out/)
  assert.deepEqual(s.ran(), [])
  s.untouched(head)
})

test('a base that moves during the check merges nothing', t => {
  const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' } }, { check: 'cd "$(git rev-parse --git-common-dir)/.." && git -c core.hooksPath=/dev/null commit -q --allow-empty -m "docs: moved"' })
  const r = s.batch([1, 2])
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stderr, /main moved while the batch was being checked/)
  assert.equal(s.git('log', '--merges', '--format=%s'), '')
  assert.equal(s.git('log', '-1', '--format=%s'), 'docs: moved')
})

test('without worktreeSetup it refuses, an environment fault exits 3, and --dry-run runs nothing', t => {
  const none = sandbox(t, { 1: { a: '1' }, 2: { b: '2' } }, { worktreeSetup: null })
  const refused = none.batch([1, 2])
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /worktreeSetup is null[\s\S]*next: /)
  const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' } }, { check: 'exit 127' })
  const head = s.git('rev-parse', 'HEAD')
  const dry = s.batch([1, 2], '--dry-run')
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /feat\/h1-b1: merge: h1 app task b1 add 1/)
  assert.deepEqual(s.ran(), [])
  assert.equal(s.batch([1, 2]).status, 3)
  s.untouched(head)
})

test('ids already used in another milestone merge and register, and a missing DONE is not hidden by the old one', t => {
  const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' }, 3: { 'web/c': '3' }, 4: { d: '4' } })
  assert.equal(s.batch([1, 2]).status, 0)
  // The same ids in H2, with other branches.
  const opened = s.node('open-milestone.mjs', '--milestone', 'H2')
  assert.equal(opened.status, 0, opened.stderr)
  const again = ['--task', 'APP TASK B1', '--branch', 'feat/h1-b3', '--title', 'x', '--task', 'APP TASK B2', '--branch', 'feat/h1-b4', '--title', 'y']
  const second = s.node('task-batch.mjs', '--milestone', 'H2', ...again)
  assert.equal(second.status, 0, second.stdout + second.stderr)
  assert.equal(s.git('log', '--format=%s', '--grep=task b1 done').split('\n').length, 2)
  assert.equal(s.node('evidence-check.mjs').status, 0)
  const twice = s.node('task-done.mjs', '--task', 'APP TASK B1', '--sha', s.git('log', '-1', '--format=%H', '--grep=h2 app task b1'))
  assert.match(twice.stderr, /already has a DONE line in H2/)
  // Back to the merges of H2 without their lines: only those of H1 are left, with the same ids.
  s.git('-c', 'core.hooksPath=/dev/null', 'reset', '-q', '--hard', s.git('log', '-1', '--format=%H', '--grep=h2 app task b2'))
  assert.match(s.node('evidence-check.mjs').stderr, /merge: h2 app task b2 has no DONE line[\s\S]*merge: h2 app task b1 has no DONE line/)
  assert.match(s.node('close-milestone.mjs', '--milestone', 'H2').stderr, /merges of H2 without a DONE line/)
})

test('a branch that brings nothing of its own is refused: stacked in the wrong order, or already merged', t => {
  const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' }, 3: { c: '3' } })
  s.git('switch', '-q', 'feat/h1-b2')
  s.git('rebase', '-q', 'feat/h1-b1')
  s.git('switch', '-q', 'main')
  const head = s.git('rev-parse', 'HEAD')
  for (const extra of [['--dry-run'], []]) {
    const wrong = s.batch([2, 1], ...extra)
    assert.equal(wrong.status, 2, wrong.stdout)
    assert.match(wrong.stderr, /feat\/h1-b1 brings nothing that is not already in feat\/h1-b2/)
  }
  s.untouched(head)
  const right = s.batch([1, 2])
  assert.equal(right.status, 0, right.stderr)
  s.git('branch', 'feat/h1-b4', 'HEAD~2')
  assert.match(s.batch([3, 4]).stderr, /feat\/h1-b4 brings nothing that is not already in main/)
})

test('a branch that gets a commit during the check merges nothing', t => {
  const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' } }, { check: 'git branch -f feat/h1-b1 "$(git commit-tree -p feat/h1-b1 -m late feat/h1-b1^{tree})"' })
  const head = s.git('rev-parse', 'HEAD')
  const r = s.batch([1, 2])
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stderr, /feat\/h1-b1 got new commits/)
  s.untouched(head)
})

test('a task-done that fails halfway is finished with the commands of next:', t => {
  const s = sandbox(t, { 1: { 'web/a': '1' }, 2: { 'web/b': '2' }, 3: { 'web/c': '3' } }, {}, { 'commit-msg': 'if grep -q "task b2 done" "$1" && test ! -f "$LOG.ok"; then exit 1; fi' })
  const r = s.batch([1, 2, 3])
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.equal(s.git('status', '--porcelain'), '')
  assert.match(s.node('evidence-check.mjs').stderr, /task b2 has no DONE line[\s\S]*--batch/)
  fs.writeFileSync(path.join(s.main, '..', 'log.ok'), '')
  const next = /next: before any other merge, run: (.*)/.exec(r.stderr)[1]
  const fixed = spawnSync('sh', ['-c', next], { cwd: s.main, env: s.env, encoding: 'utf8' })
  assert.equal(fixed.status, 0, fixed.stderr)
  assert.equal(s.evidence(3).e2e.scope, 'batch')
  assert.equal(s.node('evidence-check.mjs').status, 0)
})

test('a signal once the merges are in does not stop the DONE lines', t => {
  const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' } }, {}, { 'post-commit': 'if git log -1 --format=%s | grep -q "task b1 done"; then kill -TERM "$(node -p \'JSON.parse(require("fs").readFileSync(process.argv[1])).pid\' "$TMPDIR"/*merge.lock/owner.json)" && echo killed >> "$LOG"; fi' })
  const r = s.batch([1, 2])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(s.ran().includes('killed'))
  assert.equal(s.git('log', '--format=%s', '--grep=task b2 done'), 'docs: record app task b2 done')
  assert.match(r.stdout, /run the ones still missing:\nnode \S+task-done\.mjs --task "APP TASK B1"/)
  assert.equal(s.node('evidence-check.mjs').status, 0)
})

test('a leftover folder that is no worktree is not deleted, and one that git still lists is', t => {
  const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' } })
  const dir = path.join(s.main, '.cuadrilla/worktrees/task-batch')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(s.main, '.cuadrilla/.gitignore'), '*\n')
  fs.writeFileSync(path.join(dir, 'mine'), 'x')
  const kept = s.batch([1, 2])
  assert.equal(kept.status, 2, kept.stdout)
  assert.match(kept.stderr, /is not a worktree\nnext: /)
  assert.equal(fs.readFileSync(path.join(dir, 'mine'), 'utf8'), 'x')
  fs.rmSync(dir, { recursive: true })
  s.git('worktree', 'add', '-q', '--detach', dir)
  fs.rmSync(dir, { recursive: true })
  assert.equal(s.batch([1, 2]).status, 0)
})

test('task-done refuses a --batch that does not hold the merge, or without --sha', t => {
  const s = sandbox(t, { 1: { 'web/a': '1' }, 2: { 'web/b': '2' } })
  const start = s.git('rev-parse', 'HEAD')
  s.git('-c', 'core.hooksPath=/dev/null', 'merge', '-q', '--no-ff', '-m', 'merge: h1 app task b1 x', 'feat/h1-b1')
  const sha = s.git('rev-parse', 'HEAD')
  const done = (...a) => s.node('task-done.mjs', '--task', 'APP TASK B1', ...a)
  assert.equal(done('--batch', `${start}..${sha}`).status, 2)
  assert.match(done('--sha', sha, '--batch', `${sha}..${sha}`).stderr, /is not in the batch/)
  assert.match(done('--sha', sha, '--batch', `${start}..${s.git('rev-parse', 'feat/h1-b2')}`).stderr, /is not an ancestor of HEAD/)
  const noRun = done('--sha', sha, '--batch', `${start}..${sha}`)
  assert.equal(noRun.status, 1)
  assert.match(noRun.stderr, /no green clean run/)
  // Without a local base branch, as in CI, the merge without DONE still counts.
  s.git('switch', '-q', '--detach')
  s.git('branch', '-D', 'main')
  assert.match(s.node('evidence-check.mjs').stderr, /task b1 has no DONE line/)
})

test('evidence-check rejects a batch run of another command, and a batch that does not hold the merge', t => {
  const s = sandbox(t, { 1: { 'web/a.ts': '1' }, 2: { 'web/b.ts': '2' } })
  assert.equal(s.batch([1, 2]).status, 0)
  const records = fs.readFileSync(s.runsLog, 'utf8')
  fs.writeFileSync(s.runsLog, records.replace("echo e2e 'web/a.ts'", 'echo e2e'))
  const other = s.node('evidence-check.mjs')
  assert.equal(other.status, 1)
  assert.match(other.stderr, /is not commands\.e2eTask for the batch/)

  const log = { c: { subject: 'merge: h1 app task b2 x', parents: ['b', '2'] }, b: { subject: 'merge: h1 app task b1 x', parents: ['a', '1'] }, a: { subject: 'chore: x', parents: ['0'] } }
  const commitInfo = sha => log[sha] ?? assert.fail()
  const of = (base, tip, sha) => batchProblems({ base, tip, sha, commitInfo })
  assert.deepEqual(of('a', 'c', 'b'), [])
  assert.match(of('b', 'c', 'b')[0], /is not in the batch/)
  assert.match(of('0', 'c', 'b')[0], /not the merge of a task/)
})

test('parseArgs wants one milestone and 2 to 5 different tasks', () => {
  const ok = parseArgs(['--milestone', 'H1', ...flags(1), ...flags(2)])
  assert.equal(ok.dryRun, false)
  assert.deepEqual(ok.tasks[1], { task: 'APP TASK B2', milestone: 'H1', branch: 'feat/h1-b2', title: 'add 2' })
  assert.equal(parseArgs(['--dry-run', ...flags(1), ...flags(2), '--milestone', 'H1']).dryRun, true)
  for (const bad of [
    [...flags(1), ...flags(2)],
    ['--milestone', 'H1', ...flags(1)],
    ['--milestone', 'H1', ...flags(1), ...flags(1)],
    ['--milestone', 'H1', ...[1, 2, 3, 4, 5, 6].flatMap(flags)],
    ['--milestone', 'H1', ...flags(1), '--task', 'APP TASK B2', '--branch', 'b'],
  ]) assert.equal(parseArgs(bad), null, bad.join(' '))
})

test('with checkTask the batch runs it until a full check is due', t => {
  // The merges of the batch itself count: with 7 before it, the second of its two is the ninth.
  for (const [merges, kind] of [[2, 'check-task'], [6, 'check-task'], [7, 'check'], [8, 'check']]) {
    const s = sandbox(t, { 1: { a: '1' }, 2: { b: '2' } }, { checkTask: 'echo check-task {base} >> "$LOG"; echo "scope: partial"' })
    assert.equal(s.node('run.mjs', 'check').status, 0)
    for (let i = 0; i < merges; i++) {
      s.git('switch', '-q', '-c', `old${i}`)
      s.git('commit', '-q', '--allow-empty', '-m', `chore: ${i}`)
      s.git('switch', '-q', 'main')
      s.git('-c', 'core.hooksPath=/dev/null', 'merge', '-q', '--no-ff', '-m', `chore: merge ${i}`, `old${i}`)
      s.git('branch', '-q', '-d', `old${i}`)
    }
    const base = s.git('rev-parse', 'HEAD')
    fs.writeFileSync(path.join(s.main, '..', 'log'), '')
    const r = s.batch([1, 2])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.deepEqual(s.ran(), ['setup', kind === 'check' ? 'check' : `check-task ${base}`])
    assert.equal(s.evidence(1).check.kind, kind)
    assert.equal(s.evidence(2).check.scope, kind === 'check' ? 'full' : 'partial')
  }
})
