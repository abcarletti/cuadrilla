// Prose markers that the guards look for in `.coordinacion/`, per project language (`language` in cuadrilla.json).
const MARKERS = {
  es: { trigger: 'disparador', openingOf: 'apertura de', openingWords: /apertur|\babr[aeií]/i, done: 'Hecho', closing: 'en cierre' },
  en: { trigger: 'trigger', openingOf: 'opening of', openingWords: /\bopen(ing|s|ed)?\b/i, done: 'Done', closing: 'closing' },
}

export function markers(language) {
  if (typeof language !== 'string' || !Object.hasOwn(MARKERS, language)) {
    throw new Error(`unsupported language ${JSON.stringify(language)}: use ${Object.keys(MARKERS).join(' or ')}`)
  }
  return { ...MARKERS[language] }
}
