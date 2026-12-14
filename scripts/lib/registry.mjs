// The executor registry of this machine (`executors.json`) and the assignment history of a project
// (`.coordinacion/asignaciones.jsonl`): where they live, how they are read and written, and how a `detect` pass merges
// into a registry the owner may have changed by hand.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { binaryOf, commandTokens } from './dispatch.mjs'

export const BILLINGS = ['free', 'subscription', 'metered']
export const STATUSES = ['verified', 'experimental']
export const LEVEL_KEYS = ['light', 'medium', 'strong', 'max']
// Top-level keys that `detect` writes and copies into `detected`.
export const DETECTED_KEYS = ['command', 'billing', 'provider', 'levels', 'prompt', 'maxParallel', 'features', 'status']

// Folder of the registry: CUADRILLA_CONFIG_DIR, else $XDG_CONFIG_HOME/cuadrilla, else ~/.config/cuadrilla.
export function configDir(env = process.env, home = os.homedir()) {
  if (env.CUADRILLA_CONFIG_DIR) return env.CUADRILLA_CONFIG_DIR
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'cuadrilla')
}

export const registryPath = (env = process.env, home = os.homedir()) => path.join(configDir(env, home), 'executors.json')

export const emptyRegistry = () => ({ version: 1, executors: {} })

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

// Checks the shape of a registry; throws an Error naming the first bad key.
export function validateRegistry(registry) {
  const bad = message => new Error(`executors.json is not valid: ${message}`)
  if (!isPlainObject(registry)) throw bad('it must be an object')
  if (registry.version !== 1) throw bad('version must be 1')
  if (!isPlainObject(registry.executors)) throw bad('executors must be an object')
  for (const [id, executor] of Object.entries(registry.executors)) {
    if (!isPlainObject(executor)) throw bad(`executors.${id} must be an object`)
    if (executor.command !== undefined && typeof executor.command !== 'string') throw bad(`executors.${id}.command must be a string`)
    if (executor.billing !== undefined && !BILLINGS.includes(executor.billing)) throw bad(`executors.${id}.billing must be one of ${BILLINGS.join(', ')}`)
    if (executor.status !== undefined && !STATUSES.includes(executor.status)) throw bad(`executors.${id}.status must be one of ${STATUSES.join(', ')}`)
    // `levels` is one key as a whole: changing a single level by hand freezes all of them against detect.
    if (executor.levels !== undefined) {
      if (!isPlainObject(executor.levels) || !Object.entries(executor.levels).every(([k, v]) => LEVEL_KEYS.includes(k) && typeof v === 'string' && v !== '')) {
        throw bad(`executors.${id}.levels must map ${LEVEL_KEYS.join('|')} to model names`)
      }
    }
    if (executor.features !== undefined && !(Array.isArray(executor.features) && executor.features.every(f => typeof f === 'string'))) {
      throw bad(`executors.${id}.features must be a list of strings`)
    }
    if (executor.maxParallel !== undefined && !(Number.isInteger(executor.maxParallel) && executor.maxParallel >= 1)) {
      throw bad(`executors.${id}.maxParallel must be an integer >= 1`)
    }
  }
  return registry
}

// Reads the registry; a missing file is an empty registry. Throws on bad JSON or a bad shape.
export function loadRegistry(file) {
  if (!fs.existsSync(file)) return emptyRegistry()
  let data
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file}: executors.json is not valid JSON: ${error.message}`)
  }
  return validateRegistry(data)
}

// Writes the registry atomically (temporary file and rename), creating its folder.
export function saveRegistry(file, registry) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(registry, null, 2)}\n`)
  fs.renameSync(tmp, file)
}

const show = value => JSON.stringify(value)

// Merges the executors proposed by a `detect` pass into a registry, without mutating it. Rules:
// - a new id is added whole, with `detected` holding a copy of what detect wrote;
// - for an existing id, a key whose current value differs from `detected` (or that exists in an entry written by hand,
//   without `detected`) is the owner's and is kept; any other key follows the proposal; `detected` is refreshed;
// - an id that is not proposed is never deleted: it is marked `missing: true` if detect wrote it, or if it was written by
//   hand and the program of its command (past variable assignments and `env`) is not an executable on PATH
//   (`exists(binary)`).
// Returns `{ registry, changes }`, `changes` being human-readable diff lines.
export function mergeDetected(current, proposals, { exists }) {
  const registry = structuredClone(current)
  const changes = []
  for (const [id, proposal] of Object.entries(proposals)) {
    const snapshot = structuredClone(Object.fromEntries(DETECTED_KEYS.filter(k => k in proposal).map(k => [k, proposal[k]])))
    const entry = registry.executors[id]
    if (!entry) {
      registry.executors[id] = { ...structuredClone(snapshot), detected: snapshot }
      changes.push(`+ ${id} (${snapshot.billing ?? '?'}, levels ${show(snapshot.levels ?? {})})`)
      continue
    }
    for (const key of DETECTED_KEYS) {
      if (!(key in snapshot)) continue
      // A key absent from the entry is not touched: a top-level key the owner deleted comes back on the next detect.
      const touched = key in entry && (!entry.detected || !isDeepStrictEqual(entry[key], entry.detected[key]))
      if (touched) {
        if (!isDeepStrictEqual(entry[key], snapshot[key])) changes.push(`= ${id}.${key} kept (changed by hand: ${show(entry[key])}; detect proposes ${show(snapshot[key])})`)
        continue
      }
      if (!isDeepStrictEqual(entry[key], snapshot[key])) changes.push(`~ ${id}.${key}: ${show(entry[key])} -> ${show(snapshot[key])}`)
      entry[key] = structuredClone(snapshot[key])
    }
    entry.detected = snapshot
    if (entry.missing) {
      delete entry.missing
      changes.push(`~ ${id} found again`)
    }
  }
  for (const [id, entry] of Object.entries(registry.executors)) {
    if (Object.hasOwn(proposals, id)) continue
    const binary = binaryOf(commandTokens(entry.command))
    const gone = Boolean(entry.detected) || !binary || !exists(binary)
    if (gone && !entry.missing) {
      entry.missing = true
      changes.push(`! ${id} missing (not found by detect; kept in the registry)`)
    } else if (!gone && entry.missing) {
      delete entry.missing
      changes.push(`~ ${id} found again`)
    }
  }
  return { registry, changes }
}

// Reads `asignaciones.jsonl`: one JSON object per line; blank lines are skipped. Throws naming the bad line.
export function readHistory(file) {
  if (!fs.existsSync(file)) return []
  const lines = []
  fs.readFileSync(file, 'utf8').split('\n').forEach((text, index) => {
    if (text.trim() === '') return
    try {
      lines.push(JSON.parse(text))
    } catch (error) {
      throw new Error(`${file}: line ${index + 1} is not valid JSON: ${error.message}`)
    }
  })
  return lines
}

// Writes `asignaciones.jsonl` atomically.
export function writeHistory(file, lines) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, lines.map(line => `${JSON.stringify(line)}\n`).join(''))
  fs.renameSync(tmp, file)
}
