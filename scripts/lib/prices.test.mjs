import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { apiProvider, loadPrices, priceOf, pricesFile, usdOf } from './prices.mjs'

const prices = {
  anthropic: { models: { 'claude-opus-5-5': { cost: { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 } }, 'claude-old-20250101': { cost: { input: 1, output: 2 } } } },
  openai: { models: { 'gpt-5-1': { cost: { input: 1, output: 2, cache_read: 0.1 } } } },
}

test('pricesFile follows XDG_CACHE_HOME, else the home', () => {
  assert.equal(pricesFile({ XDG_CACHE_HOME: '/c' }, '/h'), '/c/opencode/models.json')
  assert.equal(pricesFile({}, '/h'), '/h/.cache/opencode/models.json')
})

test('apiProvider maps model families to their API provider', () => {
  assert.equal(apiProvider('claude-opus-5-5', 'github-copilot'), 'anthropic')
  assert.equal(apiProvider('gpt-5.1', 'github-copilot'), 'openai')
  assert.equal(apiProvider('o3', 'x'), 'openai')
  assert.equal(apiProvider('gemini-3', 'x'), 'google')
  assert.equal(apiProvider('y-free', 'opencode'), 'opencode')
})

test('priceOf finds the model with dots, with a date suffix, or not at all', () => {
  const million = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 }
  assert.deepEqual(priceOf(prices, 'claude-opus-5-5', 'anthropic'), million)
  assert.deepEqual(priceOf(prices, 'claude-opus-5.5', 'github-copilot'), million)
  assert.deepEqual(priceOf(prices, 'Claude-Opus-5-5-20261201', 'anthropic'), million)
  assert.deepEqual(priceOf(prices, 'claude-old-20250101', 'anthropic'), { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 })
  assert.equal(priceOf(prices, 'claude-nope', 'anthropic'), null)
  assert.equal(priceOf(null, 'claude-opus-5-5', 'anthropic'), null)
})

test('usdOf sums each token type by its price per million', () => {
  const price = priceOf(prices, 'claude-opus-5-5', 'anthropic')
  assert.equal(usdOf({ input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6 }, price), 36.75)
})

test('a 1-hour cache write is priced at twice the input; a free model with price 0 is priced at $0', () => {
  const price = priceOf(prices, 'claude-opus-5-5', 'anthropic')
  assert.equal(usdOf({ input: 0, output: 0, cacheRead: 0, cacheWrite: 1e6, cacheWrite1h: 1e6 }, price), 10)
  assert.equal(usdOf({ input: 0, output: 0, cacheRead: 0, cacheWrite: 1e6, cacheWrite1h: 250000 }, price), 0.75 * 6.25 + 0.25 * 10)
  const free = { opencode: { models: { 'y-free': { cost: { input: 0, output: 0 } } } } }
  assert.deepEqual(priceOf(free, 'y-free', 'opencode'), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
  assert.equal(usdOf({ input: 5, output: 5, cacheRead: 0, cacheWrite: 0 }, priceOf(free, 'y-free', 'opencode')), 0)
})

test('loadPrices returns null for a missing file and throws for a bad one', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-prices-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  assert.equal(loadPrices(path.join(dir, 'none.json')), null)
  fs.writeFileSync(path.join(dir, 'p.json'), JSON.stringify(prices))
  assert.deepEqual(loadPrices(path.join(dir, 'p.json')), prices)
  fs.writeFileSync(path.join(dir, 'bad.json'), '{')
  assert.throws(() => loadPrices(path.join(dir, 'bad.json')), /not valid JSON/)
})
