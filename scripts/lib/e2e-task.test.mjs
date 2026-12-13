import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { expandE2ETask, shellQuote, unknownPlaceholders } from './e2e-task.mjs'

test('unknownPlaceholders lists only names other than base and files', () => {
  assert.deepEqual(unknownPlaceholders('pw --only-changed={base} {files}'), [])
  assert.deepEqual(unknownPlaceholders('pw {head} {base} {x1}'), ['head', 'x1'])
  assert.deepEqual(unknownPlaceholders('echo {a,b} {}'), [])
})

test('expandE2ETask substitutes base and quotes every path for sh, quotes and spaces included', () => {
  const paths = ["apps/web/a b.ts", "apps/web/it's.ts", 'apps/web/$(touch x).ts']
  const command = expandE2ETask('printf "%s|" {base} {files}', { base: 'abc123', paths })
  const result = spawnSync('sh', ['-c', command], { encoding: 'utf8' })
  assert.equal(result.stdout, `abc123|${paths.join('|')}|`)
})

test('shellQuote escapes single quotes', () => {
  assert.equal(shellQuote("a'b"), `'a'\\''b'`)
})

test('a placeholder inside a substituted path is not expanded again', () => {
  const command = expandE2ETask('echo {files}', { base: 'x', paths: ['{base}'] })
  assert.equal(command, "echo '{base}'")
})
