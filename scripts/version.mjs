// Keeps package.json, plugin.json and marketplace.json on one version.
// `node scripts/version.mjs` prints it (exit 1 if they differ); `node scripts/version.mjs set <semver>` writes all.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FILES = ['package.json', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json']
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/

const readJson = (root, file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))

export function readVersions(root) {
  const versions = {}
  for (const file of FILES) {
    const json = readJson(root, file)
    versions[file] = file.endsWith('marketplace.json') ? json.plugins?.[0]?.version : json.version
  }
  return versions
}

function writeVersions(root, version) {
  for (const file of FILES) {
    const json = readJson(root, file)
    if (file.endsWith('marketplace.json')) json.plugins[0].version = version
    else json.version = version
    fs.writeFileSync(path.join(root, file), `${JSON.stringify(json, null, 2)}\n`)
  }
}

function main(argv) {
  const root = process.env.CUADRILLA_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  if (argv[0] === 'set') {
    if (argv.length !== 2 || !SEMVER.test(argv[1])) {
      console.error('usage: node scripts/version.mjs set <semver>')
      return 2
    }
    writeVersions(root, argv[1])
    console.log(argv[1])
    return 0
  }
  if (argv.length > 0) {
    console.error('usage: node scripts/version.mjs [set <semver>]')
    return 2
  }
  const versions = readVersions(root)
  const distinct = new Set(Object.values(versions))
  if (distinct.size !== 1 || distinct.has(undefined)) {
    for (const [file, version] of Object.entries(versions)) console.error(`${file}: ${version}`)
    console.error('the manifests must carry the same version')
    return 1
  }
  console.log([...distinct][0])
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
