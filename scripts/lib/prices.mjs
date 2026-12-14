// Prices per million tokens from the models.dev catalogue that opencode caches (or a file with the same shape).
import fs from 'node:fs'
import path from 'node:path'

export const pricesFile = (env = process.env, home = '') => path.join(env.XDG_CACHE_HOME || path.join(home, '.cache'), 'opencode', 'models.json')

// The parsed catalogue, or null if the file does not exist; throws if it is not JSON.
export function loadPrices(file) {
  if (!fs.existsSync(file)) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`)
  }
}

// The catalogue entry a model is billed under: the API provider of its family, else the provider it ran through.
export function apiProvider(model, provider) {
  const id = String(model).toLowerCase()
  if (id.startsWith('claude-')) return 'anthropic'
  if (id.startsWith('gpt-') || /^o\d/.test(id)) return 'openai'
  if (id.startsWith('gemini-')) return 'google'
  return provider
}

const normalize = id => String(id).toLowerCase().replaceAll('.', '-')

// -> `{ input, output, cacheRead, cacheWrite }` per million tokens, or null when the model has no price.
export function priceOf(prices, model, provider) {
  const models = prices?.[apiProvider(model, provider)]?.models
  if (!models) return null
  const byId = new Map(Object.entries(models).map(([id, m]) => [normalize(id), m]))
  const id = normalize(model)
  const cost = (byId.get(id) ?? byId.get(id.replace(/-\d{8}$/, '')))?.cost
  if (typeof cost?.input !== 'number' || typeof cost?.output !== 'number') return null
  return { input: cost.input, output: cost.output, cacheRead: cost.cache_read ?? 0, cacheWrite: cost.cache_write ?? 0 }
}

// Anthropic bills a 1-hour cache write at twice the input price; `cacheWrite` is the 5-minute rate.
export const CACHE_1H_FACTOR = 2

export function usdOf(entry, price) {
  const long = entry.cacheWrite1h ?? 0
  return (entry.input * price.input + entry.output * price.output + entry.cacheRead * price.cacheRead
    + (entry.cacheWrite - long) * price.cacheWrite + long * CACHE_1H_FACTOR * price.input) / 1e6
}
