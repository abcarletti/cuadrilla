// Lectura y validación de `.coordinacion/cuadrilla.json`, la configuración de cuadrilla de cada proyecto.
import fs from 'node:fs'
import path from 'node:path'
import { hasShellLookalike, quotesFiles } from './e2e-task.mjs'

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
  minGreenChecks: 3,
  stressSuites: 1,
  repeatTimes: 50,
  maxRepeatIds: 10,
  notRunExitCodes: [129, 130, 143],
  seedPattern: null,
  forbiddenEnv: [],
  recordEnv: [],
  envFiles: ['.env'],
  versions: { node: 'node --version', git: 'git --version' },
  quietPatterns: [],
  repeatLoad: null,
  adverseClock: null,
  maxLoad: 2,
  testOnly: null,
  fullCheckEvery: 8,
}
export const HEARTBEAT_DEFAULTS = { everyMinutes: 10, staleMinutes: 20, repeatMinutes: 30 }
export const LIMITS_DEFAULTS = { reviewRounds: 3, attempts: 2 }
export const LANGUAGES = ['es', 'en']
export const EXECUTOR_TYPES = ['mecanica', 'patron', 'seguridad', 'diseno', 'docs', 'otro']
export const EXECUTOR_ROLES = ['implementer', 'reviewer', 'planner', 'plan-reviewer', 'design-reviewer', 'auditor']
export const REPEAT_KEYS = ['go', 'js', 'node', 'playwright']

const CLOCK_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/
const CLOCK_TZ = /^[A-Za-z]+(\/[A-Za-z0-9_+-]+)+$/

// `closing.adverseClock`: null, or the command and 1 to 6 clocks (`at` with an offset, `tz` an IANA zone) it runs under.
function validateAdverseClock(value) {
  if (value === null) return
  const where = 'closing.adverseClock'
  if (!isPlainObject(value) || !Object.keys(value).every(k => k === 'command' || k === 'clocks')) throw invalid(`${where} must be null or { command, clocks } and nothing else`)
  if (!isCommand(value.command)) throw invalid(`${where}.command must be a non-empty command`)
  if (!Array.isArray(value.clocks) || value.clocks.length < 1 || value.clocks.length > 6) throw invalid(`${where}.clocks must be a list of 1 to 6 clocks`)
  value.clocks.forEach((clock, i) => {
    if (!isPlainObject(clock) || !Object.keys(clock).every(k => k === 'at' || k === 'tz')) throw invalid(`${where}.clocks[${i}] must be { at, tz } and nothing else`)
    if (typeof clock.at !== 'string' || !CLOCK_AT.test(clock.at) || Number.isNaN(Date.parse(clock.at))) throw invalid(`${where}.clocks[${i}].at must be an ISO date with an offset`)
    if (clock.tz !== 'UTC' && !(typeof clock.tz === 'string' && CLOCK_TZ.test(clock.tz))) throw invalid(`${where}.clocks[${i}].tz must be an IANA zone`)
  })
}

// `closing.testOnly`: null, or what tells a diff of tests only and the command that replaces the stress for it.
// Returns it with `helpers` filled in.
function validateTestOnly(value) {
  if (value === null) return null
  const where = 'closing.testOnly'
  const keys = ['paths', 'exclude', 'helpers', 'requires', 'times', 'command']
  if (!isPlainObject(value)) throw invalid(`${where} must be null or { ${keys.join(', ')} }`)
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw invalid(`${where}.${key} does not exist (only ${keys.join(', ')})`)
  value = { ...value, helpers: value.helpers === undefined ? [] : value.helpers }
  for (const key of ['paths', 'exclude', 'helpers']) {
    if (!Array.isArray(value[key])) throw invalid(`${where}.${key} must be a list of regular expressions`)
    value[key].forEach((source, i) => checkRegex(source, `${where}.${key}[${i}]`))
  }
  if (value.paths.length === 0) throw invalid(`${where}.paths must not be empty`)
  if (!isPlainObject(value.requires)) throw invalid(`${where}.requires must be an object of path expression to content expression`)
  for (const [file, content] of Object.entries(value.requires)) {
    checkRegex(file, `${where}.requires key "${file}"`)
    checkRegex(content, `${where}.requires["${file}"]`)
  }
  if (!isPositiveInt(value.times)) throw invalid(`${where}.times must be an integer greater than or equal to 1`)
  if (!isCommand(value.command)) throw invalid(`${where}.command must be a non-empty command`)
  if (hasShellLookalike(value.command)) throw invalid(`${where}.command: write {base} and {files}, not \${base} or \${files} (a shell parameter would stay empty)`)
  for (const name of ['{base}', '{files}']) if (!value.command.includes(name)) throw invalid(`${where}.command must have ${name}`)
  if (quotesFiles(value.command)) throw invalid(`${where}.command: write {files} outside quotes, with none next to it (each file is already quoted)`)
  return value
}

// Completa y valida `closing`: un objeto parcial se rellena clave a clave.
function validateClosing(closing) {
  if (closing !== undefined && !isPlainObject(closing)) throw invalid('closing debe ser un objeto')
  for (const key of Object.keys(closing ?? {})) {
    if (!Object.hasOwn(CLOSING_DEFAULTS, key)) throw invalid(`closing.${key} no existe (solo ${Object.keys(CLOSING_DEFAULTS).join(', ')})`)
  }
  // Copia propia de las listas y objetos por defecto: nadie puede cambiárselos al resto del proceso.
  const merged = { ...structuredClone(CLOSING_DEFAULTS), ...closing }
  for (const key of ['minGreenRuns', 'minGreenChecks', 'stressSuites', 'repeatTimes', 'maxRepeatIds', 'fullCheckEvery']) {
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
  if (!Array.isArray(merged.quietPatterns) || !merged.quietPatterns.every(p => typeof p === 'string')) {
    throw invalid('closing.quietPatterns must be a list of strings')
  }
  if (merged.repeatLoad !== null && !isCommand(merged.repeatLoad)) throw invalid('closing.repeatLoad must be null or a non-empty command')
  if (merged.maxLoad !== null && !(typeof merged.maxLoad === 'number' && Number.isFinite(merged.maxLoad) && merged.maxLoad > 0)) throw invalid('closing.maxLoad must be null or a number greater than 0 (load per core)')
  validateAdverseClock(merged.adverseClock)
  merged.testOnly = validateTestOnly(merged.testOnly)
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

// Fills and validates `limits`: positive integers only, unknown keys are an error.
function validateLimits(limits) {
  if (limits !== undefined && !isPlainObject(limits)) throw invalid('limits must be an object')
  for (const key of Object.keys(limits ?? {})) {
    if (!Object.hasOwn(LIMITS_DEFAULTS, key)) throw invalid(`limits.${key} does not exist (only ${Object.keys(LIMITS_DEFAULTS).join(', ')})`)
  }
  const merged = { ...LIMITS_DEFAULTS, ...limits }
  for (const key of Object.keys(LIMITS_DEFAULTS)) {
    if (!isPositiveInt(merged[key])) throw invalid(`limits.${key} must be an integer greater than or equal to 1`)
  }
  return merged
}

// Fills and validates `executors`: `allowed` is null or a list of ids; `prefer` maps a type or a role to an id.
function validateExecutors(executors) {
  if (executors !== undefined && !isPlainObject(executors)) throw invalid('executors must be an object')
  for (const key of Object.keys(executors ?? {})) {
    if (key !== 'allowed' && key !== 'prefer') throw invalid(`executors.${key} does not exist (only allowed, prefer)`)
  }
  const allowed = executors?.allowed ?? null
  if (allowed !== null && !(Array.isArray(allowed) && allowed.every(isCommand))) {
    throw invalid('executors.allowed must be null or a list of executor ids')
  }
  const prefer = executors?.prefer ?? {}
  if (!isPlainObject(prefer)) throw invalid('executors.prefer must be an object')
  const keys = [...EXECUTOR_TYPES, ...EXECUTOR_ROLES]
  for (const [key, value] of Object.entries(prefer)) {
    if (!keys.includes(key)) throw invalid(`executors.prefer.${key} does not exist (only ${keys.join(', ')})`)
    if (!isCommand(value)) throw invalid(`executors.prefer.${key} must be an executor id`)
  }
  return { allowed: allowed === null ? null : [...allowed], prefer: { ...prefer } }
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

// A non-empty string that compiles as a regular expression.
function checkRegex(source, where) {
  if (typeof source !== 'string' || source === '') throw invalid(`${where} must be a regular expression as a non-empty string`)
  try {
    new RegExp(source, 'g')
  } catch (error) {
    throw invalid(`${where} is not a valid regular expression: ${error.message}`)
  }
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
  const skipPatterns = tests?.skipPatterns === undefined ? [] : tests.skipPatterns
  if (!Array.isArray(skipPatterns)) throw invalid('tests.skipPatterns must be an array of { files, skip, only? }')
  skipPatterns.forEach((p, i) => {
    const where = `tests.skipPatterns[${i}]`
    if (!isPlainObject(p)) throw invalid(`${where} must be an object { files, skip, only? }`)
    for (const key of Object.keys(p)) {
      if (!['files', 'skip', 'only'].includes(key)) throw invalid(`${where}.${key} does not exist (only files, skip, only)`)
    }
    checkRegex(p.files, `${where}.files`)
    if (!Array.isArray(p.skip) || p.skip.length === 0) throw invalid(`${where}.skip must be a non-empty array of regular expressions`)
    p.skip.forEach((s, j) => checkRegex(s, `${where}.skip[${j}]`))
    if (p.only !== undefined && !Array.isArray(p.only)) throw invalid(`${where}.only must be an array of regular expressions`)
    ;(p.only ?? []).forEach((s, j) => checkRegex(s, `${where}.only[${j}]`))
  })
  return { ...tests, expectedSkips, skipPatterns }
}

// Devuelve la configuración validada de un objeto ya leído, con `baseBranch` ("main"), `keepBranches` ([]),
// `language` ("es"), `limits`, `executors`, `closing`, `repeat`, `tests`, `heartbeat` y `commands.quietCheck`/`cleanCheck`/`e2eTask`/`worktreeSetup`
// (null) por defecto si faltan; lanza un Error si no cumple (prefijo en español, detalle de las claves nuevas en inglés).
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
  // `false` says the project decided it does not apply (with its reason in decisiones.md); `null`, that H0 still has to
  // set it up. Both run nothing: the config carries null and the list `commands.notApplicable`.
  if (commands.notApplicable !== undefined) throw invalid('commands.notApplicable is not written by hand: set commands.e2e or commands.stress to false')
  const notApplicable = ['e2e', 'stress'].filter(key => commands[key] === false)
  for (const key of ['e2e', 'stress']) {
    if (commands[key] !== null && commands[key] !== false && !isCommand(commands[key])) throw invalid(`commands.${key} debe ser una cadena no vacía, null (pendiente de H0) o false (no aplica)`)
  }
  if (notApplicable.includes('e2e') && commands.e2eTask !== undefined && commands.e2eTask !== null) throw invalid('commands.e2eTask needs an e2e: commands.e2e cannot be false with it')
  if (!Array.isArray(config.e2eTriggers) || !config.e2eTriggers.every(p => typeof p === 'string')) throw invalid('e2eTriggers debe ser una lista de cadenas')
  if (config.baseBranch !== undefined && !isBranch(config.baseBranch)) throw invalid('baseBranch debe ser un nombre de rama sin espacios ni *')
  if (config.keepBranches !== undefined && (!Array.isArray(config.keepBranches) || !config.keepBranches.every(isKeptBranch))) {
    throw invalid('keepBranches debe ser una lista de nombres de rama exactos o prefijos terminados en * (feat/*)')
  }
  for (const key of ['quietCheck', 'cleanCheck', 'worktreeSetup']) {
    if (commands[key] !== undefined && commands[key] !== null && !isCommand(commands[key])) throw invalid(`commands.${key} must be a non-empty string or null`)
  }
  if (commands.e2eTask !== undefined && commands.e2eTask !== null) {
    if (!isCommand(commands.e2eTask)) throw invalid('commands.e2eTask must be a non-empty string or null')
    if (hasShellLookalike(commands.e2eTask)) throw invalid('commands.e2eTask: write {base} and {files}, not ${base} or ${files} (a shell parameter would stay empty)')
    if (quotesFiles(commands.e2eTask)) throw invalid('commands.e2eTask: write {files} outside quotes, with none next to it (each path is already quoted)')
  }
  if (commands.checkTask !== undefined && commands.checkTask !== null) {
    if (!isCommand(commands.checkTask)) throw invalid('commands.checkTask must be a non-empty string or null')
    if (/\$\{base\}/.test(commands.checkTask)) throw invalid('commands.checkTask: write {base}, not ${base} (a shell parameter would stay empty)')
    if (!commands.checkTask.includes('{base}')) throw invalid('commands.checkTask must have {base}')
  }
  if (config.language !== undefined && !LANGUAGES.includes(config.language)) throw invalid(`language must be one of ${LANGUAGES.join(', ')}`)
  return {
    ...config,
    commands: {
      ...commands,
      e2e: commands.e2e === false ? null : commands.e2e,
      stress: commands.stress === false ? null : commands.stress,
      notApplicable,
      quietCheck: commands.quietCheck ?? null,
      cleanCheck: commands.cleanCheck ?? null,
      e2eTask: commands.e2eTask ?? null,
      worktreeSetup: commands.worktreeSetup ?? null,
      checkTask: commands.checkTask ?? null,
    },
    language: config.language ?? 'es',
    limits: validateLimits(config.limits),
    executors: validateExecutors(config.executors),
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
