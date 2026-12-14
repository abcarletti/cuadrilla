// Latido sin tokens: avisa de las ramas de tarea paradas. Una rama cuenta como parada si no es la rama base ni una
// de `keepBranches`, no está mergeada (o está mergeada pero conserva un worktree vivo) y su última actividad (el
// commit o el reflog más reciente) tiene al menos `heartbeat.staleMinutes` minutos. NUNCA toca el repositorio: solo
// escribe su estado en `<git common dir>/cuadrilla/heartbeat.json`; solo cuando un `escalate` queda sin atender,
// `attention.mjs` anota además en `.coordinacion/ATENCION.md` del árbol principal.
//
// Uso: node .coordinacion/scripts/heartbeat.mjs (--hc <terminal> | --herdr <agente> | --exit-on-stale --as <nombre>)...
//        [--branch <rama>]... [--once]
// Los destinos se pueden repetir y combinar (al menos uno); `--as` es obligatorio con `--exit-on-stale` y solo vale con
// él. `--branch` limita las ramas vigiladas. Cada `heartbeat.everyMinutes` minutos hace una pasada; `--once` hace solo
// una. Avisa por `hc send`, `herdr agent prompt` o, con `--exit-on-stale`, imprimiendo el mensaje y saliendo con 1 al
// terminar la pasada. No repite la misma rama y commit al mismo consumidor antes de `heartbeat.repeatMinutes`.
// Además vigila los terminales de Herdr etiquetados `cuadrilla.task` y `cuadrilla.branch` (vía `hc`, o el ejecutable de
// `CUADRILLA_HC`): estados working, waiting-permission, stalled, zombie y awaiting-merge (sin sesión y sin merge, pero con verde registrado o un revisor vivo en la rama: sin acción); un `escalate` sin atender tras
// `heartbeat.repeatMinutes` se anota con `attention.mjs add --kind blocked`.
// Salida: 0 bien (o nada parado), 1 con `--exit-on-stale` y ramas paradas, 2 uso o estado incorrecto.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isKept, listWorktrees } from './clean-check.mjs'
import { addEntry } from './attention.mjs'
import { loadConfig } from './lib/config.mjs'
import { readHistory } from './lib/registry.mjs'
import { HISTORY_FILE } from './executors.mjs'
import { runsDir } from './lib/runs.mjs'

const MINUTE = 60_000
const SEND_TIMEOUT_MS = 60_000

const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

// Ruta del worktree vivo de cada rama (un worktree borrado a mano no cuenta: `listWorktrees` lo omite).
const worktreesByBranch = cwd => new Map(listWorktrees(cwd).filter(w => w.branch).map(w => [w.branch, w.path]))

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
  } catch (error) {
    // 1 = no es ancestro; cualquier otro código (128: la rama base no existe) es un error, no «sin merge».
    if (error.status === 1) return false
    throw new Error(`no se pudo comprobar el merge de ${sha} en ${baseBranch}: ${error.message.split('\n')[0]}`)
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

const HC = () => process.env.CUADRILLA_HC || 'hc'
export const PERMISSION_PATTERN = /(allow|approve|permission|permiso|\[y\/n\])/i
const ACTIONS = { stalled: 'nudge', 'waiting-permission': 'escalate', zombie: 'escalate' }

// Run `hc` with loose arguments. → stdout, or null if it is missing or fails (terminals are then simply not watched).
function hc(args) {
  try {
    return execFileSync(HC(), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: SEND_TIMEOUT_MS, maxBuffer: 1 << 26 })
  } catch {
    return null
  }
}

const hcJson = args => {
  const out = hc(args)
  if (out === null) return null
  try {
    return JSON.parse(out)
  } catch {
    return null
  }
}

// Pure: state of one terminal. `detail` is `hc get --json`, `screen` the last lines of `hc read`, `lastChange` the ms of
// the latest commit or turn change. `done`: the task has a green assignment record; `reviewerLive`: another live session
// carries the same branch label. → 'working' | 'waiting-permission' | 'stalled' | 'zombie' | 'awaiting-merge' | 'ok'.
// A session that is gone with its branch unmerged is `awaiting-merge` (no action) when the work is recorded green or a
// reviewer is still on the branch: that is the normal state between DONE and task-close. Otherwise it is a `zombie`.
export function classifyTerminal({ detail, screen, merged, lastChange, now, staleMs, done = false, reviewerLive = false }) {
  if (detail.state !== 'live') return merged ? 'ok' : done || reviewerLive ? 'awaiting-merge' : 'zombie'
  if (detail.status?.state === 'working') return 'working'
  if (PERMISSION_PATTERN.test(screen)) return 'waiting-permission'
  if (now - lastChange >= staleMs) return 'stalled'
  return 'ok'
}

// Branch facts for a terminal: { sha, lastActivity, merged } or null if the branch does not exist.
function branchFacts(cwd, config, name) {
  let sha
  try {
    sha = git(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]).trim()
  } catch {
    return null
  }
  const committed = Number(git(cwd, ['log', '-1', '--format=%ct', sha]).trim()) * 1000
  return { sha, lastActivity: Math.max(committed, reflogActivity(cwd, name)), merged: isMerged(cwd, sha, config.baseBranch) }
}

// Tasks with a green record in `asignaciones.jsonl` (reviewer lines excluded). Unreadable history → empty set.
function greenTasks(cwd) {
  try {
    return new Set(readHistory(path.join(cwd, HISTORY_FILE)).filter(l => l.status === 'green' && l.role !== 'reviewer').map(l => l.task))
  } catch {
    return new Set()
  }
}

// Watch the labelled terminals. `prev` is the `terminals` map of the last pass. → { current, alerts } where `alerts` are
// { key, address, task, branch, state, action, since, unattended }.
function watchTerminals(cwd, config, opts, prev, now) {
  const listing = hcJson(['ls', '--all', '--json'])
  const alerts = []
  // A failed or malformed listing says nothing about the terminals: keep what the last pass knew.
  if (!listing || !Array.isArray(listing.terminals)) return { current: prev, alerts }
  const current = {}
  const staleMs = config.heartbeat.staleMinutes * MINUTE
  const repeatMs = config.heartbeat.repeatMinutes * MINUTE
  const greens = greenTasks(cwd)
  const details = listing.terminals.map(t => ({ ...t, detail: hcJson(['get', t.address, '--json']) }))
  for (const { address, turn, detail } of details) {
    if (detail === null) {
      if (prev[address]) current[address] = prev[address]
      continue
    }
    const task = detail?.labels?.['cuadrilla.task']
    const name = detail?.labels?.['cuadrilla.branch']
    if (!task || !name) continue
    if (opts.branches.length > 0 && !opts.branches.includes(name)) continue
    const facts = branchFacts(cwd, config, name)
    if (facts === null && detail.state !== 'live') continue
    const before = prev[address] ?? {}
    const turnAt = before.turn === turn && before.turnAt !== undefined ? before.turnAt : now
    const screen = detail.state === 'live' && detail.status?.state !== 'working' ? (hc(['read', address]) ?? '').split('\n').slice(-40).join('\n') : ''
    const reviewerLive = details.some(o => o.address !== address && o.detail?.state === 'live' && o.detail.labels?.['cuadrilla.branch'] === name)
    const state = classifyTerminal({
      done: greens.has(task),
      reviewerLive,
      detail,
      screen,
      merged: facts?.merged ?? true,
      lastChange: Math.max(facts?.lastActivity ?? 0, turnAt),
      now,
      staleMs,
    })
    const since = before.state === state ? before.since : now
    const rec = { task, branch: name, state, since, turn, turnAt }
    if (before.state === state && before.attentionAt !== undefined) rec.attentionAt = before.attentionAt
    current[address] = rec
    const action = ACTIONS[state]
    if (!action) continue
    alerts.push({ address, task, branch: name, state, action, since, unattended: action === 'escalate' && now - since >= repeatMs && rec.attentionAt === undefined, rec })
  }
  return { current, alerts }
}

export const terminalMessage = a => `LATIDO: ${a.task} (${a.address}, branch ${a.branch}) ${a.state} -> ${a.action}`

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

const localBranchExists = (cwd, name) => {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], { cwd, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

// Bucle de pasadas. → Promise del código de salida: 1 si una pasada devuelve true (hay algo que avisar), 0 tras una
// pasada con `once`. Si la primera pasada falla, rechaza (el uso o el estado son incorrectos); si falla una posterior,
// `onError` lo dice y se sigue vigilando: una guarda no debe apagarse por un fallo pasajero.
export async function runLoop(pass, { once, everyMs, onError }) {
  for (let first = true; ; first = false) {
    try {
      if (pass()) return 1
    } catch (error) {
      if (first) throw error
      onError(error)
    }
    if (once) return 0
    await new Promise(resolve => setTimeout(resolve, everyMs))
  }
}

// Una pasada: → true si algún consumidor `--exit-on-stale` tiene algo que avisar.
function pass(cwd, config, opts, stateFile) {
  const now = Date.now()
  for (const name of opts.branches) if (!localBranchExists(cwd, name)) console.error(`heartbeat: --branch ${name} no existe entre las ramas locales`)
  const stale = staleBranches(listBranches(cwd, config, opts.branches), { now, staleMs: config.heartbeat.staleMinutes * MINUTE })
  const state = readState(stateFile)
  const repeatMs = config.heartbeat.repeatMinutes * MINUTE
  const noticed = {}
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
    if (consumer.deliver(heartbeatMessage(due, now))) for (const b of due) noticed[noticeKey(consumer.id, b)] = now
  }
  const watched = watchTerminals(cwd, config, opts, state.terminals ?? {}, now)
  for (const alert of watched.alerts) {
    if (alert.unattended) {
      try {
        addEntry(cwd, { kind: 'blocked', from: `heartbeat:${alert.task}`, text: `${alert.state} on ${alert.address} (branch ${alert.branch}) for ${Math.floor((now - alert.since) / MINUTE)} min` })
        alert.rec.attentionAt = now
      } catch (error) {
        console.error(`heartbeat: could not write to ATENCION.md: ${error.message}`)
      }
    }
    for (const consumer of consumers) {
      const key = `${consumer.id}:terminal:${alert.address}:${alert.state}`
      const last = state[key]
      if (last !== undefined && now - last < repeatMs) continue
      if (consumer.deliver(terminalMessage(alert))) noticed[key] = now
    }
  }
  // Se vuelve a leer el estado justo antes de escribir, para no pisar los avisos que otro latido haya anotado mientras
  // tanto, y se descartan los avisos de hace `repeatMs` o más: `dueBranches` los trata igual que si no existieran.
  const merged = { ...readState(stateFile), ...noticed, terminals: watched.current }
  for (const [key, at] of Object.entries(merged)) if (typeof at === 'number' && now - at >= repeatMs) delete merged[key]
  writeState(stateFile, merged)
  return exit
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2))
    const cwd = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim()
    const config = loadConfig(cwd)
    const stateFile = path.join(runsDir(cwd), 'heartbeat.json')
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0))
    process.exitCode = await runLoop(() => pass(cwd, config, opts, stateFile), {
      once: opts.once,
      everyMs: config.heartbeat.everyMinutes * MINUTE,
      onError: error => console.error(`heartbeat: la pasada falló, sigo vigilando: ${error.message}`),
    })
  } catch (error) {
    console.error(`heartbeat: ${error.message}`)
    process.exitCode = 2
  }
}
