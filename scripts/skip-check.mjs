// Guarda de pruebas saltadas y `.only`: escaneo estático de los ficheros de prueba del repositorio. No distingue
// comentarios ni cadenas: un falso positivo se resuelve reescribiendo el texto.
//  - Cualquier `.only` falla, esté o no listado.
//  - Los saltos por fichero se comparan con `tests.expectedSkips` de `.coordinacion/cuadrilla.json`.
//  - Una configuración de Vitest o Playwright con reintentos activados falla: Vitest no imprime sus reintentos, así
//    que un intermitente que pasa al segundo intento saldría idéntico a un verde.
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

const JS_SKIPS = [/\.\s*(?:skip|skipIf|runIf|todo|fixme)\s*(?:\(|\.\s*each\b)/g, /(?<![.\w$])x(?:it|test|describe)\s*\(/g, /[{,]\s*(?:skip|todo)\s*:/g]
const JS_ONLY = [/\.\s*only\s*(?:\(|\.\s*each\b)/g, /(?<![.\w$])f(?:it|describe)\s*\(/g, /[{,]\s*only\s*:\s*true\b/g]
// En Go se escanea todo `.go`, no solo `_test.go`, porque los helpers de prueba también llaman a `t.Skip`. Un método
// `.Skip(` de código de producción (`decoder.Skip(n)`) contaría como salto: se resuelve listando ese fichero en
// `tests.expectedSkips`.
const GO_SKIPS = [/\.Skip(?:f|Now)?\s*\(/g]

const RUNNER_CONFIG = /^(?:vitest|vite|playwright)\.config\.[cm]?[jt]s$/
const RETRIES = /\bretr(?:y|ies)\s*:\s*(?!0\b)\S/

const count = (text, patterns) => patterns.reduce((n, re) => n + (text.match(re)?.length ?? 0), 0)

// → 'js' | 'go' | null. Lo que está bajo `.coordinacion/scripts/` (las guardas copiadas) no es un fichero de prueba.
export function testKind(file) {
  if (file.startsWith('.coordinacion/scripts/')) return null
  if (file.endsWith('.go')) return 'go'
  if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file) || /(^|\/)__tests__\/.+\.[cm]?[jt]sx?$/.test(file)) return 'js'
  return null
}

// → { skips, only }: cuántos saltos y cuántos `.only` hay en `text`.
export function scanText(text, kind) {
  if (kind === 'go') return { skips: count(text, GO_SKIPS), only: 0 }
  return { skips: count(text, JS_SKIPS), only: count(text, JS_ONLY) }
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

// → string[] con un problema si `file` es la configuración de un runner con reintentos activados; vacío si no.
export function retryProblems(file, text) {
  if (!RUNNER_CONFIG.test(path.basename(file)) || !RETRIES.test(text)) return []
  return [`${file}: reintentos activados: esconden intermitentes (pon 0)`]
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

    const found = {}
    const problems = []
    for (const f of files) {
      const kind = testKind(f)
      const isRunnerConfig = RUNNER_CONFIG.test(path.basename(f))
      if (kind === null && !isRunnerConfig) continue
      const text = readIfFile(path.join(root, f))
      if (text === null) continue
      problems.push(...retryProblems(f, text))
      if (kind === null) continue
      const { skips, only } = scanText(text, kind)
      if (only > 0) problems.push(`${f}: ${only} .only (prohibido)`)
      if (skips > 0) found[f] = skips
    }

    let failed = problems.length > 0
    // Con `--print` la salida estándar es solo el JSON: los problemas van a la salida de errores.
    if (failed) (print ? console.error : console.log)(problems.join('\n'))
    if (print) {
      console.log(JSON.stringify(found, null, 2))
    } else {
      const diffs = compareSkips(found, loadConfig(root).tests.expectedSkips)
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
