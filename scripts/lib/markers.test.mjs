// Tests for the per-language prose markers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { markers } from './markers.mjs'

test('markers returns the Spanish markers', () => {
  const m = markers('es')
  assert.deepEqual({ ...m, openingWords: null, evidenceMarker: undefined, continueHeading: undefined }, { trigger: 'disparador', openingOf: 'apertura de', openingWords: null, done: 'Hecho', closing: 'en cierre', evidenceMarker: undefined, continueHeading: undefined })
  assert.ok(m.openingWords.test('apertura'))
  assert.ok(m.openingWords.test('abre el hito'))
  assert.ok(!m.openingWords.test('sobre el hito'))
  assert.ok(!m.openingWords.test('cabrearse'))
})

test('markers returns the English markers', () => {
  const m = markers('en')
  assert.deepEqual({ ...m, openingWords: null, evidenceMarker: undefined, continueHeading: undefined }, { trigger: 'trigger', openingOf: 'opening of', openingWords: null, done: 'Done', closing: 'closing', evidenceMarker: undefined, continueHeading: undefined })
  assert.ok(m.openingWords.test('opens the milestone'))
  assert.ok(!m.openingWords.test('reopened'))
})

test('markers rejects other languages', () => {
  assert.throws(() => markers('fr'), /fr/)
  assert.throws(() => markers(undefined), /language/)
})

test('each language carries its estado.md marker and heading', () => {
  assert.equal(markers('es').evidenceMarker, '<!-- evidencia obligatoria desde aquí -->')
  assert.equal(markers('es').continueHeading, '## Por dónde continuar')
  assert.equal(markers('en').evidenceMarker, '<!-- evidence required from here -->')
  assert.equal(markers('en').continueHeading, '## Where to continue')
})
