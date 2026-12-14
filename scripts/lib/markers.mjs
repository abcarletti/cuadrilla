// Prose markers that the guards look for in `.coordinacion/`, per project language (`language` in cuadrilla.json).
const MARKERS = {
  es: { trigger: 'disparador', openingOf: 'apertura de', openingWords: /apertur|\babr[aeií]/i, done: 'Hecho', closing: 'en cierre', evidenceMarker: '<!-- evidencia obligatoria desde aquí -->', continueHeading: '## Por dónde continuar' },
  en: { trigger: 'trigger', openingOf: 'opening of', openingWords: /\bopen(ing|s|ed)?\b/i, done: 'Done', closing: 'closing', evidenceMarker: '<!-- evidence required from here -->', continueHeading: '## Where to continue' },
}

export const LANGUAGES = Object.keys(MARKERS)

export function markers(language) {
  if (typeof language !== 'string' || !Object.hasOwn(MARKERS, language)) {
    throw new Error(`unsupported language ${JSON.stringify(language)}: use ${Object.keys(MARKERS).join(' or ')}`)
  }
  return { ...MARKERS[language] }
}
