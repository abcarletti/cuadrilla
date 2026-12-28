import test from 'node:test'
import assert from 'node:assert/strict'
import { addedSuppressions, isRuleConfig, isSuppression } from './branch-notices.mjs'

test('isRuleConfig knows the configuration of linters, types and tests, and leaves the build alone', () => {
  for (const f of ['eslint.config.mjs', 'packages/x/eslint.config.base.ts', '.eslintrc', '.eslintrc.json', '.eslintignore', '.prettierrc.yml', 'biome.json', 'apps/web/tsconfig.app.json', '.golangci.yml', 'clippy.toml', '.clippy.toml', 'vitest.config.ts', 'vitest.workspace.ts', 'playwright.config.ts', 'ruff.toml', '.coordinacion/cuadrilla.json']) assert.ok(isRuleConfig(f), f)
  for (const f of ['vite.config.ts', 'src/eslint.ts', 'package.json', 'Cargo.toml', 'src/config.ts', 'docs/eslint.md', 'cuadrilla.json']) assert.ok(!isRuleConfig(f), f)
})

test('isSuppression knows the usual ways to silence a rule', () => {
  for (const l of ['/* eslint-disable */', '// @ts-expect-error x', '#[allow(dead_code)]', '#![allow(unused)]', 'x() //nolint:errcheck', 'x = 1  # noqa: E501', 'y # type: ignore', '// biome-ignore lint: x', '// #nosec G101']) assert.ok(isSuppression(l), l)
  for (const l of ['allow(user)', 'const nolint = 1', '#[test]', 'type: ignored']) assert.ok(!isSuppression(l), l)
})

test('a suppression removed from a document does not hide one added in code, and one of a deleted file only moved', () => {
  const patch = (from, line) => [`diff --git ${from} ${from}`, 'deleted file mode 100644', `--- ${from}`, '+++ /dev/null', '@@ -1 +0,0 @@', `-${line}`,
    'diff --git b.ts b.ts', '--- /dev/null', '+++ b.ts', '@@ -0,0 +1 @@', `+${line}`].join('\n')
  assert.equal(addedSuppressions(patch('a.md', '// @ts-ignore')).length, 1)
  assert.equal(addedSuppressions(patch('a.ts', '// @ts-ignore')).length, 0)
})

test('addedSuppressions does not take a line that starts with "++ " or "-- " for a file header', () => {
  const patch = ['diff --git a.ts a.ts', '--- a.ts', '+++ a.ts', '@@ -0,0 +4,2 @@', '+++ b.ts', '+// @ts-ignore'].join('\n')
  assert.deepEqual(addedSuppressions(patch), [{ file: 'a.ts', line: 5, text: '// @ts-ignore' }])
})
