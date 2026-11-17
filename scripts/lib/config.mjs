// Lectura y validación de `.coordinacion/cuadrilla.json`, la configuración de cuadrilla de cada proyecto.
import fs from 'node:fs'
import path from 'node:path'

export const CONFIG_FILE = '.coordinacion/cuadrilla.json'

function invalid(message) {
  return new Error(`${CONFIG_FILE} no válido: ${message}`)
}

const isCommand = value => typeof value === 'string' && value.trim() !== ''

// Nombre de rama: no vacío, sin espacios ni `*`.
const isBranch = value => typeof value === 'string' && /^[^\s*]+$/.test(value)
// Rama que se conserva: un nombre exacto o un prefijo terminado en `*` (`feat/*`); un `*` solo lo dejaría pasar todo.
const isKeptBranch = value => isBranch(value) || (typeof value === 'string' && /^[^\s*]+\*$/.test(value))

// Devuelve la configuración validada de `repoRoot`, con `baseBranch` ("main"), `keepBranches` ([]) y
// `tests.expectedSkips` ({}) por defecto si faltan; lanza un Error con mensaje en español si falta el fichero o no cumple.
export function loadConfig(repoRoot) {
  const file = path.join(repoRoot, CONFIG_FILE)
  if (!fs.existsSync(file)) throw new Error('falta .coordinacion/cuadrilla.json: ejecuta /cuadrilla:init')
  let config
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${CONFIG_FILE} no es JSON válido: ${error.message}`)
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) throw invalid('debe ser un objeto')
  if (config.version !== 1) throw invalid('version debe ser 1')
  if (typeof config.cuadrillaVersion !== 'string' || config.cuadrillaVersion === '') throw invalid('cuadrillaVersion debe ser una cadena')
  if (!Array.isArray(config.areas) || config.areas.length === 0 || !config.areas.every(a => typeof a === 'string' && /^[A-Z][A-Z0-9-]*$/.test(a))) {
    throw invalid('areas debe ser una lista no vacía de cadenas en mayúsculas que empiezan por letra (A-Z, 0-9, -)')
  }
  const commands = config.commands
  if (commands === null || typeof commands !== 'object' || Array.isArray(commands)) throw invalid('commands debe ser un objeto')
  if (!isCommand(commands.check)) throw invalid('commands.check debe ser una cadena no vacía')
  for (const key of ['e2e', 'stress']) {
    if (commands[key] !== null && !isCommand(commands[key])) throw invalid(`commands.${key} debe ser una cadena no vacía o null`)
  }
  if (!Array.isArray(config.e2eTriggers) || !config.e2eTriggers.every(p => typeof p === 'string')) throw invalid('e2eTriggers debe ser una lista de cadenas')
  if (config.baseBranch !== undefined && !isBranch(config.baseBranch)) throw invalid('baseBranch debe ser un nombre de rama sin espacios ni *')
  if (config.keepBranches !== undefined && (!Array.isArray(config.keepBranches) || !config.keepBranches.every(isKeptBranch))) {
    throw invalid('keepBranches debe ser una lista de nombres de rama exactos o prefijos terminados en * (feat/*)')
  }
  let tests = config.tests === undefined ? {} : config.tests
  if (tests === null || typeof tests !== 'object' || Array.isArray(tests)) throw invalid('tests debe ser un objeto')
  const expectedSkips = tests.expectedSkips === undefined ? {} : tests.expectedSkips
  if (expectedSkips === null || typeof expectedSkips !== 'object' || Array.isArray(expectedSkips)) {
    throw invalid('tests.expectedSkips debe ser un objeto de ruta relativa a número entero mayor o igual que 1')
  }
  for (const [file, count] of Object.entries(expectedSkips)) {
    if (!Number.isInteger(count) || count < 1) throw invalid(`tests.expectedSkips["${file}"] debe ser un entero mayor o igual que 1`)
  }
  tests = { ...tests, expectedSkips }
  return { ...config, baseBranch: config.baseBranch ?? 'main', keepBranches: config.keepBranches ?? [], tests }
}
