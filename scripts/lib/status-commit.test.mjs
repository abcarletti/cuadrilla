// Pruebas de lib/status-commit.mjs que no pasan por un script entero: rutas cambiadas entre dos commits.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { changedPaths, codePathsBetween, existingChangedPaths } from './status-commit.mjs'

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  // Sin mantenimiento automático: el `git maintenance --detach` de cada commit puede escribir en el repo
  // mientras `rmSync` lo borra (ENOTEMPTY).
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
}

// Dos commits: el segundo mueve src/a.js a docs/a.js y añade ficheros con tildes, de código y de documentación.
function twoCommits(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-status-commit-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv }).trim()
  git('init', '-q', '-b', 'main')
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'export const a = 1\n'.repeat(20))
  git('add', '-A')
  git('commit', '-q', '-m', 'first')
  const first = git('rev-parse', 'HEAD')
  fs.mkdirSync(path.join(dir, 'docs'))
  fs.mkdirSync(path.join(dir, '.coordinacion'))
  git('mv', 'src/a.js', 'docs/a.js')
  fs.writeFileSync(path.join(dir, 'docs/decisión.md'), 'x')
  fs.writeFileSync(path.join(dir, 'src/canción.ts'), 'x')
  fs.writeFileSync(path.join(dir, '.coordinacion/estado.md'), 'x')
  fs.writeFileSync(path.join(dir, 'README.md'), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', 'second')
  return { dir, first, second: git('rev-parse', 'HEAD') }
}

// `git()` de status-commit trabaja en el directorio actual.
function inDir(dir, fn) {
  const before = process.cwd()
  process.chdir(dir)
  try {
    return fn()
  } finally {
    process.chdir(before)
  }
}

test('changedPaths lists both paths of a rename and does not quote non-ASCII names', t => {
  const { dir, first, second } = twoCommits(t)
  assert.deepEqual(inDir(dir, () => changedPaths(first, second)).sort(), ['.coordinacion/estado.md', 'README.md', 'docs/a.js', 'docs/decisión.md', 'src/a.js', 'src/canción.ts'])
})

test('codePathsBetween keeps the code, the deleted side of a move and non-ASCII names, and drops .coordinacion and docs', t => {
  const { dir, first, second } = twoCommits(t)
  assert.deepEqual(inDir(dir, () => codePathsBetween(first, second)).sort(), ['README.md', 'src/a.js', 'src/canción.ts'])
})

test('the temporary-repo gitEnv keeps a commit from launching git maintenance', t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-no-maintenance-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const trace = path.join(dir, '..', `${path.basename(dir)}.trace`)
  t.after(() => fs.rmSync(trace, { force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...gitEnv, GIT_TRACE: trace } })
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x')
  git('add', '-A')
  git('commit', '-q', '-m', 'first')
  assert.ok(fs.readFileSync(trace, 'utf8').includes('git commit'), 'el rastro debe recoger el commit')
  assert.doesNotMatch(fs.readFileSync(trace, 'utf8'), /git maintenance|gc --auto/)
})

test('changedPaths and existingChangedPaths list a submodule that git is told to ignore', t => {
  const { dir } = twoCommits(t)
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv }).trim()
  const gitlink = sha => {
    git('update-index', '--add', '--cacheinfo', `160000,${sha},sub`)
    git('commit', '-q', '-m', 'sub')
    return git('rev-parse', 'HEAD')
  }
  const from = gitlink('1'.repeat(40))
  const to = gitlink('2'.repeat(40))
  git('config', 'diff.ignoreSubmodules', 'all')
  assert.deepEqual(inDir(dir, () => changedPaths(from, to)), ['sub'])
  assert.deepEqual(inDir(dir, () => existingChangedPaths(from, to)), ['sub'])
})
