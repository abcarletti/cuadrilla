// Guarda de pruebas saltadas y `.only`: escaneo estático de los ficheros de prueba del repositorio. No distingue
// comentarios ni cadenas, salvo al separar los argumentos de una llamada: un falso positivo se resuelve reescribiendo
// el texto.
//  - Cualquier `.only` falla, esté o no listado.
//  - Los saltos por fichero se comparan con `tests.expectedSkips` de `.coordinacion/cuadrilla.json`.
//  - It knows JS/TS, Go and Rust; `tests.skipPatterns` of `cuadrilla.json` teaches it any other language (and its
//    kinds go before the built-in ones). When it recognizes no test file it says so on every run (a guard that
//    watches nothing is off), without failing: a new project may have no tests yet.
//  - Una configuración de Vitest o Playwright con reintentos activados falla: Vitest no imprime sus reintentos, así
//    que un intermitente que pasa al segundo intento saldría idéntico a un verde. También fallan los reintentos por
//    prueba o por `describe` en los ficheros de prueba JS/TS (`test.describe.configure({ retries: N })`,
//    `test.info().retry`, `it('x', { retry: N }, f)`, `.retry(N)`). No ve la forma abreviada en la configuración
//    (`const retries = 2; export default { retries }`), ni `{ retry: N }` tras una expresión regular con `//` o con
//    `` ` `` dentro de la misma llamada (no entiende los literales de expresión regular), ni un runner o helper propio
//    que reintente.
//
// Uso: node .coordinacion/scripts/skip-check.mjs [--print]
// Sin `--print` compara con lo esperado; con `--print` imprime el mapa actual (ruta → saltos) como JSON, listo para
// pegarlo en `tests.expectedSkips`. Sale con 0 si todo cuadra, 1 si falla una comprobación y 2 si el uso o el
// estado son incorrectos. No modifica nada.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'

const JS_SKIPS = [/\.\s*(?:skip|skipIf|runIf|todo|fixme)\s*(?:\(|\.\s*each\b)/g, /(?<![.\w$])(?:it|test)\s*\.\s*(?:fails?|failing)\s*(?:\(|\.\s*each\b)/g, /(?<![.\w$])x(?:it|test|describe)\s*\(/g, /[{,]\s*(?:skip|todo)\s*:/g]
const JS_ONLY = [/\.\s*only\s*(?:\(|\.\s*each\b)/g, /(?<![.\w$])f(?:it|describe)\s*\(/g, /[{,]\s*only\s*:\s*true\b/g]
// En Go se escanea todo `.go`, no solo `_test.go`, porque los helpers de prueba también llaman a `t.Skip`. Un método
// `.Skip(` de código de producción (`decoder.Skip(n)`) contaría como salto: se resuelve listando ese fichero en
// `tests.expectedSkips`.
const GO_SKIPS = [/\.Skip(?:f|Now)?\s*\(/g]
// In Rust every `.rs` is scanned: unit tests live next to the code. `#[ignore]`, `#[ignore = "reason"]` and
// `#[cfg_attr(cond, ignore)]`.
const RUST_SKIPS = [/#\s*\[\s*ignore\b/g, /#\s*\[\s*cfg_attr\s*\([^\]]*\bignore\b/g]

const BUILT_IN = [
  { name: 'go', files: /\.go$/, skip: GO_SKIPS, only: [] },
  { name: 'rust', files: /\.rs$/, skip: RUST_SKIPS, only: [] },
  { name: 'js', files: /\.(?:test|spec)\.[cm]?[jt]sx?$|(^|\/)__tests__\/.+\.[cm]?[jt]sx?$/, skip: JS_SKIPS, only: JS_ONLY },
]
const flags = source => new RegExp(source, 'g')

// → the kinds of test file, the project's own (`tests.skipPatterns`, named `custom:<index>`) first.
export function testKinds(skipPatterns = []) {
  const custom = skipPatterns.map((p, i) => ({ name: `custom:${i}`, files: new RegExp(p.files), skip: p.skip.map(flags), only: (p.only ?? []).map(flags) }))
  return [...custom, ...BUILT_IN]
}

const RUNNER_CONFIG = /^(?:vitest|vite|playwright)\.config\.[cm]?[jt]s$/
const RETRIES = /\bretr(?:y|ies)\s*:\s*(?!0\b)\S/
// Reintentos por prueba o por `describe` (ficheros de prueba JS/TS). `N` es cualquier valor que no sea el literal `0`.
const DESCRIBE_RETRIES = /\bdescribe\s*\.\s*configure\s*\(\s*\{(?:[^{}]|\{[^{}]*\})*?\bretries\s*:\s*(?!0\b)\S/g
const INFO_RETRY = /\b(?:test\s*\.\s*info\s*\(\s*\)|testInfo)\s*\.\s*retry\b/g
const CALL_RETRY = /\.\s*retry\s*\(\s*(?!0\s*\))[^\s)]/g
const TEST_FN = /(?<![.\w$])(?:it|test|describe|suite)(?![\w$])/g
const RETRY_OPTION = /\bretry\s*:\s*(?!0\b)\S/
const CLOSERS = { '(': ')', '[': ']', '{': '}' }

const count = (text, patterns) => patterns.reduce((n, re) => n + (text.match(re)?.length ?? 0), 0)

// → the name of the first kind whose `files` matches, or null. What is under `.coordinacion/scripts/` (the copied
// guards) is not a test file.
export function testKind(file, kinds = BUILT_IN) {
  if (file.startsWith('.coordinacion/scripts/')) return null
  return kinds.find(k => k.files.test(file))?.name ?? null
}

// → { skips, only }: cuántos saltos y cuántos `.only` hay en `text`.
export function scanText(text, kind, kinds = BUILT_IN) {
  const k = kinds.find(x => x.name === kind)
  return { skips: count(text, k.skip), only: count(text, k.only) }
}

// → string[] con una línea por diferencia entre los saltos encontrados y los esperados; vacío si cuadran.
export function compareSkips(found, expected) {
  const out = []
  for (const f of [...new Set([...Object.keys(found), ...Object.keys(expected)])].sort()) {
    const n = found[f] ?? 0
    const e = expected[f] ?? 0
    if (n !== e) out.push(`${f}: ${n} saltos, se esperaban ${e}`)
  }
  return out
}

// Recorre `text` desde `start` (justo después de un `(`, `[` o `{`) hasta su cierre, saltando cadenas, plantillas y
// comentarios. → { end, args }: `end` es la posición del cierre (o el final del texto si no cierra) y `args` los
// argumentos de primer nivel separados por comas, recortados.
function scanGroup(text, start, closer) {
  const args = []
  let from = start
  let i = start
  const push = to => {
    const arg = text.slice(from, to).trim()
    if (arg) args.push(arg)
  }
  while (i < text.length) {
    const c = text[i]
    if (c === closer) {
      push(i)
      return { end: i, args }
    }
    if (c === "'" || c === '"') {
      i++
      while (i < text.length && text[i] !== c && text[i] !== '\n') i += text[i] === '\\' ? 2 : 1
    } else if (c === '`') {
      i++
      while (i < text.length && text[i] !== '`') {
        if (text[i] === '\\') i += 2
        else if (text[i] === '$' && text[i + 1] === '{') i = scanGroup(text, i + 2, '}').end + 1
        else i++
      }
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2)
      i = close === -1 ? text.length : close + 1
    } else if (CLOSERS[c]) {
      i = scanGroup(text, i + 1, CLOSERS[c]).end
    } else if (c === ',' && closer === ')') {
      push(i)
      from = i + 1
    }
    i++
  }
  push(text.length)
  return { end: text.length, args }
}

// Un objeto de opciones `{ …, retry: N, … }`: solo cuenta la clave de primer nivel.
function hasRetryOption(arg) {
  if (!arg.startsWith('{')) return false
  let inner = arg.slice(1)
  for (let prev = ''; prev !== inner;) {
    prev = inner
    inner = inner.replace(/\{[^{}]*\}/g, '')
  }
  return RETRY_OPTION.test(inner)
}

// Cuántas llamadas a `it`, `test`, `describe` o `suite` (con modificadores, `.each(…)` o `.skipIf(…)` delante) llevan
// `{ retry: N }` como segundo o tercer argumento.
function countRetryOptions(text) {
  let n = 0
  for (const m of text.matchAll(TEST_FN)) {
    let i = m.index + m[0].length
    let found = false
    for (;;) {
      while (/\s/.test(text[i] ?? '')) i++
      if (text[i] === '.') {
        i++
        while (/\s/.test(text[i] ?? '')) i++
        while (/[\w$]/.test(text[i] ?? '')) i++
      } else if (text[i] === '(') {
        const { end, args } = scanGroup(text, i + 1, ')')
        if (args.slice(1, 3).some(hasRetryOption)) found = true
        i = end + 1
      } else if (text[i] === '`') {
        i++
        while (i < text.length && text[i] !== '`') i += text[i] === '\\' ? 2 : 1
        i++
      } else break
    }
    if (found) n++
  }
  return n
}

// → string[] con un problema por fichero con reintentos que escondan intermitentes; vacío si no. Dos casos: la
// configuración de un runner con reintentos activados, y un fichero de prueba JS/TS con reintentos por prueba o por
// `describe`.
export function retryProblems(file, text) {
  if (RUNNER_CONFIG.test(path.basename(file))) {
    return RETRIES.test(text) ? [`${file}: reintentos activados: esconden intermitentes (pon 0)`] : []
  }
  // Los cinco patrones necesitan `retry` o `retries`: sin esa palabra no se escanea (el escáner es costoso con
  // entradas feas).
  if (testKind(file) !== 'js' || !/\bretr(?:y|ies)\b/.test(text)) return []
  const uses = count(text, [DESCRIBE_RETRIES, INFO_RETRY, CALL_RETRY]) + countRetryOptions(text)
  return uses > 0 ? [`${file}: reintentos por prueba o por describe: esconden intermitentes (quítalos)`] : []
}

function parseArgs(args) {
  let print = false
  for (const arg of args) {
    if (arg !== '--print') throw new Error(`argumento desconocido «${arg}»; uso: skip-check.mjs [--print]`)
    print = true
  }
  return { print }
}

function readIfFile(file) {
  try {
    return fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null
  } catch {
    return null // borrado del disco sin preparar: no se cuenta
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { print } = parseArgs(process.argv.slice(2))
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
    const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    const files = [...new Set(listed.split('\0').filter(Boolean))].sort()

    const { tests } = loadConfig(root)
    const kinds = testKinds(tests.skipPatterns)
    const found = {}
    const problems = []
    let watched = 0
    for (const f of files) {
      const kind = testKind(f, kinds)
      const isRunnerConfig = RUNNER_CONFIG.test(path.basename(f))
      if (kind === null && !isRunnerConfig) continue
      const text = readIfFile(path.join(root, f))
      if (text === null) continue
      problems.push(...retryProblems(f, text))
      if (kind === null) continue
      watched++
      const { skips, only } = scanText(text, kind, kinds)
      if (only > 0) problems.push(`${f}: ${only} .only (prohibido)`)
      if (skips > 0) found[f] = skips
    }

    if (watched === 0) {
      console.error('skip-check: warning: no test file recognized (built in: JS/TS, Go, Rust), so this guard watches nothing; if the project has tests, add their files and their skip and only patterns in tests.skipPatterns of .coordinacion/cuadrilla.json')
    }
    let failed = problems.length > 0
    // Con `--print` la salida estándar es solo el JSON: los problemas van a la salida de errores.
    if (failed) (print ? console.error : console.log)(problems.join('\n'))
    if (print) {
      console.log(JSON.stringify(found, null, 2))
    } else {
      const diffs = compareSkips(found, tests.expectedSkips)
      if (diffs.length > 0) {
        console.log(diffs.join('\n'))
        console.log('si el salto es intencionado, actualiza tests.expectedSkips de .coordinacion/cuadrilla.json en el mismo commit')
        failed = true
      } else if (!failed) {
        const total = Object.values(found).reduce((a, b) => a + b, 0)
        console.log(`saltos: ${total} en ${Object.keys(found).length} fichero(s), como se esperaba`)
      }
    }
    if (failed) process.exitCode = 1
  } catch (error) {
    console.error(`skip-check: ${error.message}`)
    process.exitCode = 2
  }
}
