// Cierres vigentes de los hitos y código que entra después de un cierre (decisiones 8, 9 y 10 del plan de guardas).
// Todo lo que lee de git y del disco entra por parámetro, para probarlo sin repositorio.

// Los CERRADO que siguen vigentes (sin un REABIERTO posterior del mismo hito). `strict` si el fichero ya tiene una
// línea ABIERTO o REABIERTO y el cierre va después: los cierres anteriores son de antes de 0.3.0 y no se les aplican
// las reglas estrictas. `nextOpen` es la siguiente línea ABIERTO, de cualquier hito, o null.
export function vigentCloses(entries) {
  const firstOpening = entries.findIndex(e => e.kind === 'ABIERTO' || e.kind === 'REABIERTO')
  const closes = []
  entries.forEach((entry, i) => {
    if (entry.kind !== 'CERRADO') return
    if (entries.slice(i + 1).some(e => e.kind === 'REABIERTO' && e.label === entry.label)) return
    closes.push({
      entry,
      nextOpen: entries.slice(i + 1).find(e => e.kind === 'ABIERTO') ?? null,
      strict: firstOpening !== -1 && i > firstOpening,
    })
  })
  return closes
}

const MAX_PATHS = 10

// Un problema por cada cierre vigente y estricto con código entre su `sha` y la siguiente línea ABIERTO (o HEAD).
//   readEvidence(entry)          evidencia de la línea, o null.
//   lineCommit(line)             commit que introdujo la línea, o null si aún no está commiteada.
//   codePathsBetween(from, to)   rutas de código que cambian entre los dos commits.
export function codeAfterCloseProblems({ entries, readEvidence, lineCommit, codePathsBetween }) {
  const problems = []
  for (const { entry, nextOpen, strict } of vigentCloses(entries)) {
    if (!strict) continue
    const evidence = readEvidence(entry)
    if (!evidence) continue
    const paths = codePathsBetween(evidence.sha, nextOpen ? (lineCommit(nextOpen.line) ?? 'HEAD') : 'HEAD')
    if (paths.length === 0) continue
    const shown = paths.slice(0, MAX_PATHS).join(', ')
    const rest = paths.length > MAX_PATHS ? ` y ${paths.length - MAX_PATHS} más` : ''
    problems.push(
      `${entry.line}\n  hay código posterior al cierre: ${shown}${rest}\n  las correcciones van en el hito siguiente, abierto antes de crear sus ramas, o se reabre el cerrado:\n  node .coordinacion/scripts/reopen-milestone.mjs --milestone ${entry.label}`,
    )
  }
  return problems
}
