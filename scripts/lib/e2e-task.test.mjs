import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { expandE2ETask, hasShellLookalike, shellQuote } from './e2e-task.mjs'

test('hasShellLookalike spots ${base} and ${files} only', () => {
  assert.equal(hasShellLookalike('pw ${base}'), true)
  assert.equal(hasShellLookalike('pw ${files} {base}'), true)
  assert.equal(hasShellLookalike('pw {base} {files} ${CI:+--retries=2} awk \'{print}\''), false)
})

test('expandE2ETask substitutes base and quotes every path for sh, quotes and spaces included', () => {
  const paths = ["apps/web/a b.ts", "apps/web/it's.ts", 'apps/web/$(touch x).ts']
  const command = expandE2ETask('printf "%s|" {base} {files}', { base: 'abc123', paths })
  const result = spawnSync('sh', ['-c', command], { encoding: 'utf8' })
  assert.equal(result.stdout, `abc123|${paths.join('|')}|`)
})

test('other braces are left alone: ${VAR}, ${CI:+x}, awk blocks and {unknown}', () => {
  const template = "echo ${HOME:+x} {head} $(echo a | awk '{print}') {base}"
  assert.equal(expandE2ETask(template, { base: 'b', paths: [] }), "echo ${HOME:+x} {head} $(echo a | awk '{print}') b")
  assert.equal(expandE2ETask('echo ${base} {base}', { base: 'b', paths: [] }), 'echo ${base} b')
})

test('a path that starts with a dash gets ./ so it is not read as an option', () => {
  assert.equal(expandE2ETask('pw {files}', { base: 'b', paths: ['-x.ts', 'a/-y.ts'] }), "pw './-x.ts' 'a/-y.ts'")
})

test('shellQuote escapes single quotes', () => {
  assert.equal(shellQuote("a'b"), `'a'\\''b'`)
})

test('a placeholder inside a substituted path is not expanded again', () => {
  assert.equal(expandE2ETask('echo {files}', { base: 'x', paths: ['{base}'] }), "echo '{base}'")
})
