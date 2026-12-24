// The load of the machine, looked at before a stress run: a stress on a busy machine gives reds that say nothing about
// the code and cost a whole run plus its diagnosis. Load is per core (1-minute average / cores), so 1 means every core
// has work and 2 that as much again is waiting. `closing.maxLoad` is the limit; null switches this off.
// Under `node --test` only, CUADRILLA_LOAD replaces the reading and CUADRILLA_LOAD_WAIT_MS the longest wait.
import os from 'node:os'

const WAIT_MS = 5 * 60_000
const POLL_MS = 5_000

const testing = name => (process.env.NODE_TEST_CONTEXT ? process.env[name] : undefined)

export function loadPerCore() {
  const fake = testing('CUADRILLA_LOAD')
  const value = fake === undefined ? os.loadavg()[0] / Math.max(1, os.cpus().length) : Number(fake)
  return Math.round(value * 100) / 100
}

// Waits until the load is at most `maxLoad`: the 1-minute average is still high right after a check or an e2e that has
// already ended. Returns null when the machine is fit, or the load that stayed above the limit.
export async function waitForLoad(maxLoad, { read = loadPerCore, waitMs = Number(testing('CUADRILLA_LOAD_WAIT_MS') ?? WAIT_MS), pollMs = POLL_MS, log = console.error } = {}) {
  if (maxLoad === null) return null
  const limit = Date.now() + waitMs
  let load = read()
  if (load > maxLoad && waitMs > 0) log(`the machine is busy (load ${load} per core, limit ${maxLoad}); waiting up to ${Math.ceil(waitMs / 1000)} s`)
  while (load > maxLoad && Date.now() < limit) {
    await new Promise(resolve => setTimeout(resolve, Math.min(pollMs, Math.max(1, limit - Date.now()))))
    load = read()
  }
  return load > maxLoad ? load : null
}
