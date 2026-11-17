// Latido sin tokens: avisa de las ramas de tarea paradas. Una rama cuenta como parada si no es la rama base ni una
// de `keepBranches`, no está mergeada (o está mergeada pero conserva un worktree vivo) y su última actividad (el
// commit o el reflog más reciente) tiene al menos `heartbeat.staleMinutes` minutos. NUNCA toca el repositorio: solo
// escribe su estado en `<git common dir>/cuadrilla/heartbeat.json`.
//
// Uso: node .coordinacion/scripts/heartbeat.mjs (--hc <terminal> | --herdr <agente> | --exit-on-stale --as <nombre>)...
//        [--branch <rama>]... [--once]
// Los destinos se pueden repetir y combinar (al menos uno); `--as` es obligatorio con `--exit-on-stale` y solo vale con
// él. `--branch` limita las ramas vigiladas. Cada `heartbeat.everyMinutes` minutos hace una pasada; `--once` hace solo
// una. Avisa por `hc send`, `herdr agent prompt` o, con `--exit-on-stale`, imprimiendo el mensaje y saliendo con 1 al
// terminar la pasada. No repite la misma rama y commit al mismo consumidor antes de `heartbeat.repeatMinutes`.
// Salida: 0 bien (o nada parado), 1 con `--exit-on-stale` y ramas paradas, 2 uso o estado incorrecto.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isKept } from './clean-check.mjs'
import { loadConfig } from './lib/config.mjs'
import { runsDir } from './lib/runs.mjs'

const MINUTE = 60_000
const SEND_TIMEOUT_MS = 60_000

const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

// Ruta del worktree de cada rama (`refs/heads/<rama>` → ruta) según `git worktree list --porcelain`.
function worktreesByBranch(cwd) {
  const byBranch = new Map()
  for (const block of git(cwd, ['worktree', 'list', '--porcelain']).split('\n\n')) {
    let wtPath = null
    let name = null
    for (const line of block.split('\n')) {
      if (line.startsWith('worktree ')) wtPath = line.slice('worktree '.length)
      else if (line.startsWith('branch ')) name = line.slice('branch '.length).replace(/^refs\/heads\//, '')
    }
    if (wtPath && name) byBranch.set(name, wtPath)
  }
  return byBranch
}

// Última entrada del reflog de la rama en ms, o 0 si no hay (`<rama>@{<unix>}`).
function reflogActivity(cwd, name) {
  let out = ''
  try {
    out = git(cwd, ['reflog', 'show', '--date=unix', '--format=%gd', '-n', '1', `refs/heads/${name}`])
  } catch {
    return 0
  }
  const match = /@\{(\d+)\}\s*$/.exec(out)
  return match ? Number(match[1]) * 1000 : 0
}

function isMerged(cwd, sha, baseBranch) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', sha, baseBranch], { cwd, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

// Ramas locales que no son `baseBranch` ni `keepBranches` (y, si `only` no está vacía, solo esas):
// → { name, sha, lastActivity (ms), merged, worktree (ruta o null) }[]
export function listBranches(cwd, config, only = []) {
  const worktrees = worktreesByBranch(cwd)
  const out = []
  const refs = git(cwd, ['for-each-ref', '--format=%(refname:lstrip=2)%09%(objectname)%09%(committerdate:unix)', 'refs/heads'])
  for (const line of refs.split('\n').filter(Boolean)) {
    const [name, sha, committed] = line.split('\t')
    if (name === config.baseBranch || isKept(name, config.keepBranches)) continue
    if (only.length > 0 && !only.includes(name)) continue
    out.push({
      name,
      sha,
      lastActivity: Math.max(Number(committed) * 1000, reflogActivity(cwd, name)),
      merged: isMerged(cwd, sha, config.baseBranch),
      worktree: worktrees.get(name) ?? null,
    })
  }
  return out
}

// Ramas paradas: sin merge (o mergeadas con un worktree vivo) y sin actividad desde hace `staleMs` o más.
export function staleBranches(branches, { now, staleMs }) {
  return branches.filter(b => (!b.merged || b.worktree !== null) && now - b.lastActivity >= staleMs)
}

const noticeKey = (consumer, b) => `${consumer}:${b.name}@${b.sha}`

// De las paradas, las que a ese consumidor le toca recibir: nunca avisadas o avisadas hace `repeatMs` o más.
export function dueBranches(stale, { notified, now, repeatMs, consumer }) {
  return stale.filter(b => {
    const last = notified[noticeKey(consumer, b)]
    return last === undefined || now - last >= repeatMs
  })
}

export function heartbeatMessage(due, now) {
  return due
    .map(({ name, lastActivity, merged, worktree }) => {
      const min = Math.floor((now - lastActivity) / MINUTE)
      return `LATIDO: ${name} sin actividad desde hace ${min} min (${merged ? 'mergeada con worktree vivo' : 'sin merge'}${worktree ? `, worktree ${worktree}` : ''})`
    })
    .join('; ')
}

function readState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'))
    return state !== null && typeof state === 'object' && !Array.isArray(state) ? state : {}
  } catch {
    return {}
  }
}

function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`)
  fs.renameSync(tmp, file)
}

class UsageError extends Error {}

function parseArgs(argv) {
  const opts = { hc: [], herdr: [], branches: [], exitOnStale: false, as: null, once: false }
  const value = i => {
    const v = argv[i + 1]
    if (v === undefined || v === '' || v.startsWith('--')) throw new UsageError(`falta el valor de ${argv[i]}`)
    return v
  }
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case '--hc':
        opts.hc.push(value(i++))
        break
      case '--herdr':
        opts.herdr.push(value(i++))
        break
      case '--branch':
        opts.branches.push(value(i++))
        break
      case '--as':
        if (opts.as !== null) throw new UsageError('--as solo puede indicarse una vez')
        opts.as = value(i++)
        if (!/^[A-Za-z0-9._-]+$/.test(opts.as)) throw new UsageError('--as solo admite letras, números, . _ y -')
        break
      case '--exit-on-stale':
        opts.exitOnStale = true
        break
      case '--once':
        opts.once = true
        break
      default:
        throw new UsageError(`argumento desconocido: ${argv[i]}`)
    }
  }
  if (opts.hc.length + opts.herdr.length === 0 && !opts.exitOnStale) throw new UsageError('indica al menos un destino: --hc, --herdr o --exit-on-stale --as <nombre>')
  if (opts.exitOnStale && opts.as === null) throw new UsageError('--exit-on-stale necesita --as <nombre>')
  if (!opts.exitOnStale && opts.as !== null) throw new UsageError('--as solo vale con --exit-on-stale')
  return opts
}

// Un envío con `execFileSync` (argumentos sueltos, sin shell). → true si salió bien; si no, lo dice en stderr.
function send(command, args) {
  try {
    execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], timeout: SEND_TIMEOUT_MS })
    return true
  } catch (error) {
    const code = error.status ?? error.signal ?? error.code ?? '?'
    const detail = String(error.stderr ?? error.message).trim().split('\n')[0]
    console.error(`${command} ${args[0]} falló (${code}): ${detail}`)
    return false
  }
}

// Una pasada: → true si algún consumidor `--exit-on-stale` tiene algo que avisar.
function pass(cwd, config, opts, stateFile) {
  const now = Date.now()
  const stale = staleBranches(listBranches(cwd, config, opts.branches), { now, staleMs: config.heartbeat.staleMinutes * MINUTE })
  const state = readState(stateFile)
  const repeatMs = config.heartbeat.repeatMinutes * MINUTE
  let exit = false
  const consumers = [
    ...opts.hc.map(t => ({ id: `hc:${t}`, deliver: message => send('hc', ['send', t, message]) })),
    ...opts.herdr.map(a => ({ id: `herdr:${a}`, deliver: message => send('herdr', ['agent', 'prompt', a, message]) })),
    ...(opts.exitOnStale
      ? [{ id: opts.as, deliver: message => { console.log(message); exit = true; return true } }]
      : []),
  ]
  for (const consumer of consumers) {
    const due = dueBranches(stale, { notified: state, now, repeatMs, consumer: consumer.id })
    if (due.length === 0) continue
    // Un envío que falla no se anota: la pasada siguiente lo vuelve a intentar.
    if (consumer.deliver(heartbeatMessage(due, now))) for (const b of due) state[noticeKey(consumer.id, b)] = now
  }
  writeState(stateFile, state)
  return exit
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2))
    const cwd = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim()
    const config = loadConfig(cwd)
    const stateFile = path.join(runsDir(cwd), 'heartbeat.json')
    const step = () => {
      if (pass(cwd, config, opts, stateFile)) {
        process.exitCode = 1
        return
      }
      if (opts.once) return
      setTimeout(step, config.heartbeat.everyMinutes * MINUTE)
    }
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0))
    step()
  } catch (error) {
    console.error(`heartbeat: ${error.message}`)
    process.exitCode = 2
  }
}
