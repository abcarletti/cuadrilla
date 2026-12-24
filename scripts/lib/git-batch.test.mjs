// Tests of git-batch.mjs: each batched read answers the same as the command for one commit.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import './test-git-env.mjs'
import { ancestry, blobs, commitInfos, firstParentPaths, lineCommits } from './git-batch.mjs'
import { changedPaths, lineCommit } from './status-commit.mjs'

const ESTADO = '.coordinacion/estado.md'

// A history with a line that is a prefix of another, one removed and put back, a merge, a rename and non-ASCII names.
function history(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-git-batch-')))
  const before = process.cwd()
  t.after(() => {
    process.chdir(before)
    fs.rmSync(dir, { recursive: true, force: true })
  })
  process.chdir(dir)
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const commit = (files, subject) => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
      fs.writeFileSync(file, text)
    }
    git('add', '-A')
    git('commit', '-q', '-m', subject)
  }
  git('init', '-q', '-b', 'main')
  commit({ [ESTADO]: 'A DONE 1 covered-by B\n', 'src/a.js': 'a\n'.repeat(20) }, 'one')
  commit({ [ESTADO]: 'A DONE 1 covered-by B\nA DONE 1\n--- x\n' }, 'two: ñ')
  git('switch', '-q', '-c', 'side')
  commit({ 'src/canción.ts': 'x' }, 'side')
  git('switch', '-q', 'main')
  commit({ [ESTADO]: 'A DONE 1 covered-by B\n' }, 'gone')
  git('merge', '-q', '--no-ff', '-m', 'merge: side', 'side')
  git('mv', 'src/a.js', 'docs-a.js')
  commit({ [ESTADO]: 'A DONE 1 covered-by B\nA DONE 1\n--- x\nB DONE 2' }, 'back')
  return { git, all: git('rev-list', 'HEAD').split('\n') }
}

test('lineCommits answers as git log -S for each line', t => {
  history(t)
  const lines = ['A DONE 1 covered-by B', 'A DONE 1', '--- x', 'B DONE 2', 'never written']
  const found = lineCommits(lines)
  for (const line of lines) assert.equal(found.get(line), lineCommit(line), line)
  assert.equal(found.get('never written'), null)
})

test('commitInfos, firstParentPaths and blobs answer as the single commands', t => {
  const { git, all } = history(t)
  const infos = commitInfos(all)
  const paths = firstParentPaths(all)
  for (const sha of all) {
    const [subject, parents, time] = git('show', '-s', '--format=%s%n%P%n%cI', sha).split('\n')
    const files = git('show', '--name-only', '--format=', sha).split('\n').filter(Boolean)
    assert.deepEqual(infos.get(sha), { subject, files, parents: parents.split(' ').filter(Boolean), time })
    if (parents) assert.deepEqual(paths.get(sha), changedPaths(parents.split(' ')[0], sha))
  }
  const specs = [`${all[0]}:${ESTADO}`, `${all[0]}:nope`, `${all[0]}:src/canción.ts`]
  assert.deepEqual([...blobs(specs).values()], ['A DONE 1 covered-by B\nA DONE 1\n--- x\nB DONE 2', null, 'x'])
})

test('a commit git does not know is left out, and ancestry agrees with merge-base', t => {
  const { git, all } = history(t)
  const gone = 'f'.repeat(40)
  assert.equal(commitInfos([gone]).has(gone), false)
  const single = (a, b) => git('merge-base', a, b) === a
  const isAncestor = ancestry(single)
  for (const b of all) for (const a of all) assert.equal(isAncestor(a, b), single(a, b))
})
