// Tests of load.mjs with an injected reading.
import test from 'node:test'
import assert from 'node:assert/strict'
import { waitForLoad } from './load.mjs'

const quiet = { log: () => {}, pollMs: 1 }

test('waits for the load to go down, gives up with the last load, and null switches it off', async () => {
  const loads = [3, 2, 0.8]
  assert.equal(await waitForLoad(1, { ...quiet, read: () => loads.shift(), waitMs: 1000 }), null)
  assert.equal(await waitForLoad(1, { ...quiet, read: () => 2, waitMs: 5 }), 2)
  assert.equal(await waitForLoad(null, { ...quiet, read: () => 99, waitMs: 0 }), null)
})
