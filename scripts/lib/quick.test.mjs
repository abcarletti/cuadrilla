// Tests of quick.mjs: which paths take a branch out of the quick lane.
import test from 'node:test'
import assert from 'node:assert/strict'
import { quickProblems, sensitiveArea } from './quick.mjs'

test('sensitive paths are found by whole words, also in camelCase, and by file', () => {
  for (const [file, area] of [
    ['src/userSession/index.ts', 'login and sessions'],
    ['api/internal/auth/handler.go', 'login and sessions'],
    ['web/OAuthButton.tsx', 'login and sessions'],
    ['web/oauth-button.tsx', 'login and sessions'],
    ['app/sign-in/page.tsx', 'login and sessions'],
    ['src/SignInForm.tsx', 'login and sessions'],
    ['src/signUp.ts', 'login and sessions'],
    ['src/logIn.ts', 'login and sessions'],
    ['src/refresh-token.ts', 'login and sessions'],
    ['src/mfa/totp.go', 'login and sessions'],
    ['src/GraphQL/resolvers.ts', 'a contract'],
    ['api/OpenAPI.yaml', 'a contract'],
    ['api/openApi.ts', 'a contract'],
    ['shop/models.py', 'the data schema'],
    ['alembic/versions/ab12_add.py', 'the data schema'],
    ['pom.xml', 'dependencies'],
    ['app/build.gradle.kts', 'dependencies'],
    ['src/App.csproj', 'dependencies'],
    ['.github/actions/setup/action.yml', 'CI'],
    ['Jenkinsfile', 'CI'],
    ['src/lib/permissions.ts', 'permissions'],
    ['src/billing/total.ts', 'money'],
    ['db/migrations/004_add.sql', 'the data schema'],
    ['db/seed.sql', 'the data schema'],
    ['api/openapi.yaml', 'a contract'],
    ['src/security/headers.ts', 'security'],
    ['apps/web/.env.example', 'secrets or environment'],
    ['pnpm-lock.yaml', 'dependencies'],
    ['requirements-dev.txt', 'dependencies'],
    ['.github/workflows/test.yml', 'CI'],
    ['.coordinacion/scripts/run.mjs', 'the guards'],
    ['.coordinacion/cuadrilla.json', 'the rules of a check'],
    ['eslint.config.mjs', 'the rules of a check'],
  ]) assert.equal(sensitiveArea(file), area, file)
})

test('a word inside a longer one, ordinary code and documents are not sensitive', () => {
  for (const file of ['src/author/card.tsx', 'src/obsession.ts', 'src/export/csv.ts', 'src/blog/index.ts', 'src/design-tokens.css', 'app/privacy-policy.tsx', 'package.json', 'docs/auth.md', 'README.md']) assert.equal(sensitiveArea(file), null, file)
  assert.deepEqual(quickProblems(['src/export/csv.ts', 'src/login.ts']), ['src/login.ts touches login and sessions, which a quick change cannot'])
})
