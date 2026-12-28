// What `install.mjs` copies into a project, what it removes, what it adds to `.gitignore` and `cuadrilla.json`, and
// how it tells a guard edited by hand from one it installed itself. Only the installer uses this module (INSTALL_ONLY).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CLOSING_DEFAULTS, LIMITS_DEFAULTS } from './config.mjs'

// Scripts that only the installer and the plugin's own maintenance use: they are not copied into a project (D3).
export const INSTALL_ONLY = ['install.mjs', 'uninstall.mjs', 'adapter-install.mjs', 'doctor.mjs', 'version.mjs', 'lib/install-plan.mjs', 'lib/hooks.mjs', 'lib/claude-code.mjs']

// Scripts a version stopped shipping, keyed by that version: an update from an older version deletes them from
// `.coordinacion/scripts/`. Nothing else is ever deleted there.
export const REMOVED_SINCE = { '1.0.0': ['preflight.mjs'] }

// Machine state that is never versioned (D4); the list lives with the installer-commit rule that reads it.
import { GITIGNORE_ENTRIES } from './installer-commit.mjs'

export { GITIGNORE_ENTRIES }

export { LOCK_FILE } from './evidence.mjs'
export const SCRIPTS_DIR = '.coordinacion/scripts'
export const HOOKS_DIR = '.coordinacion/hooks'

// sha256 of every script 0.6.0 installed, from `git show 8bb8007:scripts/<file>`. A 0.6 project has no lock: a script
// whose hash is here was installed untouched and may be replaced.
export const HASHES_0_6_0 = {
  'clean-check.mjs': 'f04e852f2758ef1cdde6eb62b5bc3c574b0a2f67bbc0ad59642d978420c5cc66',
  'close-milestone.mjs': 'bdbe5f1d8881c3eae8a853b42d29ca5ef1ab4a0188cdd8ec784389c9fb31bb4f',
  'evidence-check.mjs': '5d9bf66972a5f8a10de83e19e0df58ce00b486f7b07cd66b24b9f4cca0d0a086',
  'heartbeat.mjs': 'aacd918752159b286c4d09bf59fb93f2e08bbe9e8c62bd1e942dc15354eed895',
  'lib/closes.mjs': 'c55e8c7cf19124610a8b5dea0f904e64faf3f71f92033eb15418d72d71871301',
  'lib/config.mjs': '99da1d12b4c83d6cd592050b3d75f2d005ec77fe47de6405dd3ff4a9c74bb142',
  'lib/evidence.mjs': '6cf6e193f713a744c78bf344db36d560d0bfab160ffa6e006f4eaa72251998b3',
  'lib/runs.mjs': '7be4efd124e744f73fee0f5da54c9dac5a61db9734570d537be556a20b7e3683',
  'lib/status-commit.mjs': 'a6ab5aaedd7521c4480cdfb66b61bf75aa74907e58a7aa634d2d236d9bed955c',
  'open-milestone.mjs': '14ab01df95a1556cf67234c459d77cae721fd7bcb9d9cd4a5dfcb41aa1712ecd',
  'reopen-milestone.mjs': 'aa042c4c87a18cab4d7f09a0085a290444d524be5faf5dc5d7dd69b063d557ac',
  'repeat.mjs': '1113e300764514e9994bb15d1c24663088f55e6d5cc8ed2a5bab0d0999e49001',
  'run.mjs': '44b0519651feb64a55542e9f65ab8f40e8bd20258e0a82b0acfa0b36b5ebc85d',
  'runs.mjs': '0b9bd71914f1941ec937d73508525e310355b5cc4b377ef8ba1fec541fc660d8',
  'skip-check.mjs': 'a0b758f4a1917bce128e2047539d20dc11a52d4cf2c594041669a9f623465095',
  'task-done.mjs': '3914324b24d823c0b544b06e39f3b20abb981b06010fc20c6754ed2c349646f4',
  'task-merge.mjs': '15988d5265dfdc9d5ca866d7c48ceb72739faa88013092593d9f5a0e7439f911',
}

export const sha256 = content => crypto.createHash('sha256').update(content).digest('hex')

// The scripts to copy, relative to `scriptsDir`: every `*.mjs` of it and of `lib/`, minus tests, test helpers (`test-*.mjs`) and INSTALL_ONLY.
export function installableScripts(scriptsDir) {
  const list = dir => (fs.existsSync(path.join(scriptsDir, dir)) ? fs.readdirSync(path.join(scriptsDir, dir)) : []).map(f => (dir ? `${dir}/${f}` : f))
  return [...list(''), ...list('lib')]
    .filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs') && !path.basename(f).startsWith('test-') && !INSTALL_ONLY.includes(f))
    .sort()
}

// Compares two semver strings: -1, 0 or 1. A prerelease sorts before its release; prerelease fields compare as
// numbers when both are numeric.
export function compareVersions(a, b) {
  const parse = v => {
    const [core, pre] = String(v).split('+')[0].split(/-(.*)/s)
    return { core: core.split('.').map(Number), pre: pre ? pre.split('.') : [] }
  }
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < 3; i++) {
    if ((x.core[i] ?? 0) !== (y.core[i] ?? 0)) return (x.core[i] ?? 0) < (y.core[i] ?? 0) ? -1 : 1
  }
  if (x.pre.length === 0 || y.pre.length === 0) return x.pre.length === y.pre.length ? 0 : x.pre.length === 0 ? 1 : -1
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    if (x.pre[i] === undefined) return -1
    if (y.pre[i] === undefined) return 1
    const numeric = /^\d+$/.test(x.pre[i]) && /^\d+$/.test(y.pre[i])
    const cmp = numeric ? Number(x.pre[i]) - Number(y.pre[i]) : x.pre[i].localeCompare(y.pre[i])
    if (cmp !== 0) return cmp < 0 ? -1 : 1
  }
  return 0
}

// The scripts to delete when updating from `fromVersion` (null for a new setup: every entry applies).
export function removedSince(fromVersion) {
  return Object.entries(REMOVED_SINCE)
    .filter(([version]) => fromVersion === null || compareVersions(fromVersion, version) < 0)
    .flatMap(([, files]) => files)
}

// Was the installed script `rel` (relative to `.coordinacion/scripts/`), whose content hashes to `hash`, edited by
// hand? With a lock, against its entry; without one (a 0.6 project), against HASHES_0_6_0.
export function isTouched(rel, hash, lock) {
  if (lock) return lock.files?.[`${SCRIPTS_DIR}/${rel}`] !== hash
  return HASHES_0_6_0[rel] !== hash
}

// The keys added since 1.0, with their defaults: [parent key or null, key, default].
const ADDITIONS = [
  [null, 'language', 'es'],
  [null, 'limits', LIMITS_DEFAULTS],
  [null, 'executors', { allowed: null, prefer: {} }],
  ['commands', 'quietCheck', null],
  ['commands', 'cleanCheck', null],
  ['commands', 'e2eTask', null],
  ['commands', 'worktreeSetup', null],
  ['closing', 'quietPatterns', []],
  ['closing', 'repeatLoad', null],
  ['closing', 'adverseClock', null],
  ['closing', 'minGreenChecks', CLOSING_DEFAULTS.minGreenChecks],
  ['closing', 'maxLoad', CLOSING_DEFAULTS.maxLoad],
]

// Adds the keys of ADDITIONS that are missing (at the end of their object; a missing parent object is left missing,
// its defaults apply) and sets `cuadrillaVersion`. Never changes an existing value; does not mutate `config`.
export function addMissingKeys(config, version) {
  const out = structuredClone(config)
  const added = []
  for (const [parent, key, value] of ADDITIONS) {
    const target = parent === null ? out : out[parent]
    if (target === null || typeof target !== 'object' || Array.isArray(target) || Object.hasOwn(target, key)) continue
    target[key] = structuredClone(value)
    added.push(parent === null ? key : `${parent}.${key}`)
  }
  const versionChanged = out.cuadrillaVersion !== version
  out.cuadrillaVersion = version
  return { config: out, added, changed: added.length > 0 || versionChanged }
}

// Appends the entries of GITIGNORE_ENTRIES that the text does not already list (`/x` and `x` count as the same) and
// that `isIgnored(probe)` does not already cover; a folder entry is probed with a path inside it.
export function addGitignoreEntries(text, { isIgnored = () => false } = {}) {
  const present = new Set(text.split('\n').map(l => l.trim().replace(/^\//, '')))
  const added = GITIGNORE_ENTRIES.filter(e => !present.has(e) && !isIgnored(e.endsWith('/') ? `${e}probe` : e))
  if (added.length === 0) return { text, added }
  const head = text === '' || text.endsWith('\n') ? text : `${text}\n`
  return { text: `${head}${added.join('\n')}\n`, added }
}
