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

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isPositiveInt = value => Number.isInteger(value) && value >= 1
const isEnvName = value => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value)
// Ruta relativa al repositorio: sin `/` inicial, sin segmentos `..`.
const isRelativePath = value => typeof value === 'string' && value !== '' && !value.startsWith('/') && !value.split('/').includes('..')

export const CLOSING_DEFAULTS = {
  minGreenRuns: 30,
  stressSuites: 1,
  repeatTimes: 50,
  maxRepeatIds: 10,
  notRunExitCodes: [129, 130, 143],
  seedPattern: null,
  forbiddenEnv: [],
  recordEnv: [],
  envFiles: ['.env'],
  versions: { node: 'node --version', git: 'git --version' },
}
export const HEARTBEAT_DEFAULTS = { everyMinutes: 10, staleMinutes: 20, repeatMinutes: 30 }
export const REPEAT_KEYS = ['go', 'js', 'node', 'playwright']

// Completa y valida `closing`: un objeto parcial se rellena clave a clave.
function validateClosing(closing) {
  if (closing !== undefined && !isPlainObject(closing)) throw invalid('closing debe ser un objeto')
  for (const key of Object.keys(closing ?? {})) {
    if (!Object.hasOwn(CLOSING_DEFAULTS, key)) throw invalid(`closing.${key} no existe (solo ${Object.keys(CLOSING_DEFAULTS).join(', ')})`)
  }
  // Copia propia de las listas y objetos por defecto: nadie puede cambiárselos al resto del proceso.
  const merged = { ...structuredClone(CLOSING_DEFAULTS), ...closing }
  for (const key of ['minGreenRuns', 'stressSuites', 'repeatTimes', 'maxRepeatIds']) {
    if (!isPositiveInt(merged[key])) throw invalid(`closing.${key} debe ser un entero mayor o igual que 1`)
  }
  if (!Array.isArray(merged.notRunExitCodes) || !merged.notRunExitCodes.every(n => Number.isInteger(n) && n >= 1 && n <= 255)) {
    throw invalid('closing.notRunExitCodes debe ser una lista de enteros de 1 a 255')
  }
  if (merged.seedPattern !== null) {
    let ok = false
    if (typeof merged.seedPattern === 'string') {
      try {
        // Primero compila tal cual (es la expresión que se usará); luego, con una alternativa vacía añadida,
        // coincide siempre y deja contar los grupos.
        new RegExp(merged.seedPattern, 'm')
        ok = new RegExp(`${merged.seedPattern}|`, 'm').exec('').length > 1
      } catch {
        ok = false
      }
    }
    if (!ok) throw invalid('closing.seedPattern debe ser null o una expresión regular válida con al menos un grupo')
  }
  for (const key of ['forbiddenEnv', 'recordEnv']) {
    if (!Array.isArray(merged[key]) || !merged[key].every(isEnvName)) throw invalid(`closing.${key} debe ser una lista de nombres de variable de entorno (A-Z, a-z, 0-9, _)`)
  }
  if (!Array.isArray(merged.envFiles) || !merged.envFiles.every(isRelativePath)) {
    throw invalid('closing.envFiles debe ser una lista de rutas relativas sin .. ni / inicial')
  }
  if (!isPlainObject(merged.versions) || !Object.entries(merged.versions).every(([k, v]) => /^[a-z0-9-]+$/.test(k) && isCommand(v))) {
    throw invalid('closing.versions debe ser un objeto de nombres (a-z, 0-9, -) a comandos no vacíos')
  }
  return merged
}

// Completa y valida `heartbeat`: un objeto parcial se rellena clave a clave; todos los valores son minutos enteros >= 1.
function validateHeartbeat(heartbeat) {
  if (heartbeat !== undefined && !isPlainObject(heartbeat)) throw invalid('heartbeat debe ser un objeto')
  for (const key of Object.keys(heartbeat ?? {})) {
    if (!Object.hasOwn(HEARTBEAT_DEFAULTS, key)) throw invalid(`heartbeat.${key} no existe (solo ${Object.keys(HEARTBEAT_DEFAULTS).join(', ')})`)
  }
  const merged = { ...structuredClone(HEARTBEAT_DEFAULTS), ...heartbeat }
  for (const key of Object.keys(HEARTBEAT_DEFAULTS)) {
    if (!isPositiveInt(merged[key])) throw invalid(`heartbeat.${key} debe ser un entero mayor o igual que 1`)
  }
  return merged
}

function validateRepeat(repeat) {
  if (repeat !== undefined && !isPlainObject(repeat)) throw invalid('repeat debe ser un objeto')
  for (const key of Object.keys(repeat ?? {})) {
    if (!REPEAT_KEYS.includes(key)) throw invalid(`repeat.${key} no existe (solo ${REPEAT_KEYS.join(', ')})`)
  }
  const merged = { go: null, js: null, node: null, playwright: null, ...repeat }
  for (const key of REPEAT_KEYS) {
    if (merged[key] !== null && !isCommand(merged[key])) throw invalid(`repeat.${key} debe ser una cadena no vacía o null`)
  }
  return merged
}

// Completa y valida `tests`: `expectedSkips` es un objeto de ruta relativa a número entero mayor o igual que 1.
function validateTests(tests) {
  if (tests !== undefined && !isPlainObject(tests)) throw invalid('tests debe ser un objeto')
  const expectedSkips = tests?.expectedSkips === undefined ? {} : tests.expectedSkips
  if (!isPlainObject(expectedSkips)) {
    throw invalid('tests.expectedSkips debe ser un objeto de ruta relativa a número entero mayor o igual que 1')
  }
  for (const [file, count] of Object.entries(expectedSkips)) {
    if (!isPositiveInt(count)) throw invalid(`tests.expectedSkips["${file}"] debe ser un entero mayor o igual que 1`)
  }
  return { ...tests, expectedSkips }
}

// Devuelve la configuración validada de un objeto ya leído, con `baseBranch` ("main"), `keepBranches` ([]),
// `closing`, `repeat`, `tests` y `heartbeat` por defecto si faltan; lanza un Error con mensaje en español si no cumple.
export function validateConfig(config) {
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
  return {
    ...config,
    baseBranch: config.baseBranch ?? 'main',
    keepBranches: config.keepBranches ?? [],
    closing: validateClosing(config.closing),
    repeat: validateRepeat(config.repeat),
    tests: validateTests(config.tests),
    heartbeat: validateHeartbeat(config.heartbeat),
  }
}

// Lee `.coordinacion/cuadrilla.json` de `repoRoot` y lo valida con `validateConfig`; lanza un Error con mensaje
// en español si falta el fichero o no cumple.
export function loadConfig(repoRoot) {
  const file = path.join(repoRoot, CONFIG_FILE)
  if (!fs.existsSync(file)) throw new Error('falta .coordinacion/cuadrilla.json: ejecuta /cuadrilla:init')
  let config
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${CONFIG_FILE} no es JSON válido: ${error.message}`)
  }
  return validateConfig(config)
}
