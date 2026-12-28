// The mechanical limit of a quick change (`SKILL.md`, «Quick changes»): what a branch touches that takes it out of that
// lane whatever its size. It goes by the names in the paths, so it is a net and not a judge: a file with another name
// gets through, and the lead and the reviewer still have to say whether the change is contained.
import path from 'node:path'
import { isRuleConfig } from './branch-notices.mjs'

// Whole words of a path (`src/userSession/api-login.ts` → src, user, session, api, login, ts), and each two in a row as
// one: `sign-in`, `SignIn` and `signin` are the same.
const WORDS = [
  ['login and sessions', /^(auth|authn|authz|oauth|authentication|authorization|authenticate|authorize|sso|saml|oidc|mfa|2fa|totp|login|logout|signin|signup|sessions?|passwords?|credentials?|jwt|(access|auth|refresh|session|api)tokens?)$/],
  ['permissions', /^(permissions?|acl|rbac|roles?|policies)$/],
  ['security', /^(security|secrets?|crypto|encryption|csrf|cors)$/],
  ['money', /^(payments?|billing|invoices?|checkout|refunds?|pricing|prices?|stripe)$/],
  ['the data schema', /^(migrations?|migrate|schemas?|prisma|sql)$/],
  ['a contract', /^(openapi|swagger|proto|graphql|contracts?)$/],
]
const FILES = [
  ['secrets or environment', /^\.env(\..+)?$/i],
  ['dependencies', /^(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|go\.(mod|sum)|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|requirements[\w-]*\.txt|Gemfile\.lock|composer\.lock|pubspec\.lock|deno\.lock|pnpm-workspace\.yaml|pom\.xml|(build|settings)\.gradle(\.kts)?|libs\.versions\.toml|.+\.csproj|Directory\.Packages\.props)$/i],
]
const PATHS = [
  ['the guards', /^\.coordinacion\/(scripts|hooks)\//],
  ['CI', /^(\.github\/(workflows|actions)\/|\.gitlab-ci|\.circleci\/|Jenkinsfile|azure-pipelines|bitbucket-pipelines)/],
  ['the data schema', /(^|\/)(alembic\/versions\/|models\.py$)/],
]
const PROSE = /\.(md|mdx|txt|rst|adoc)$/i

const words = file => file.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean)

// → what the file belongs to that a quick change cannot touch, or null.
export function sensitiveArea(file) {
  const name = path.posix.basename(file)
  const byName = PATHS.find(([, re]) => re.test(file)) ?? FILES.find(([, re]) => re.test(name))
  if (byName) return byName[0]
  if (isRuleConfig(file)) return 'the rules of a check'
  if (PROSE.test(name)) return null
  const single = words(file)
  const found = [...single, ...single.slice(1).map((w, i) => single[i] + w)]
  return WORDS.find(([, re]) => found.some(w => re.test(w)))?.[0] ?? null
}

// → one problem per changed file that a quick change cannot touch.
export const quickProblems = files => files.flatMap(file => {
  const area = sensitiveArea(file)
  return area === null ? [] : [`${file} touches ${area}, which a quick change cannot`]
})
