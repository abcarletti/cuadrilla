// Cierres vigentes de los hitos y código que entra después de un cierre (decisiones 8, 9, 10 y 12 del plan de guardas).
// Todo lo que lee de git y del disco entra por parámetro, para probarlo sin repositorio.

import { coveringEntry, instant } from './evidence.mjs'
import { greenCount, requiredGreens, reusedRepeats, unexplainedReds, unresolvedReds } from './runs.mjs'
import { expandTestOnly, findReusableStress, repeatReuse } from './tests-only.mjs'

const OPENING = ['ABIERTO', 'REABIERTO']

// ¿Tiene `entry` (un CERRADO) otro hito abierto al escribirse? Es decir: ¿la última línea de algún otro hito anterior
// es ABIERTO o REABIERTO?
function otherMilestoneOpenBefore(entries, i) {
  const open = new Set()
  for (const e of entries.slice(0, i)) {
    if (e.label === entries[i].label || !['ABIERTO', 'REABIERTO', 'CERRADO'].includes(e.kind)) continue
    if (OPENING.includes(e.kind)) open.add(e.label)
    else open.delete(e.label)
  }
  return open.size > 0
}

// Los CERRADO que siguen vigentes (sin un REABIERTO posterior del mismo hito). `strict` si el fichero ya tiene una
// línea ABIERTO o REABIERTO y el cierre va después: los cierres anteriores son de antes de 0.3.0 y no se les aplican
// las reglas estrictas. `nextOpen` es la primera línea ABIERTO o REABIERTO de OTRO hito posterior al cierre, o null:
// donde empieza el trabajo de otro hito. `overlapped` si al escribirse el cierre había otro hito abierto: entonces su
// trabajo ya corría y el tramo vigilado acaba en el commit del propio cierre.
export function vigentCloses(entries) {
  const firstOpening = entries.findIndex(e => OPENING.includes(e.kind))
  const closes = []
  entries.forEach((entry, i) => {
    if (entry.kind !== 'CERRADO') return
    if (entries.slice(i + 1).some(e => e.kind === 'REABIERTO' && e.label === entry.label)) return
    closes.push({
      entry,
      nextOpen: entries.slice(i + 1).find(e => OPENING.includes(e.kind) && e.label !== entry.label) ?? null,
      overlapped: otherMilestoneOpenBefore(entries, i),
      strict: firstOpening !== -1 && i > firstOpening,
    })
  })
  return closes
}

// ¿La evidencia de un cierre sirve para vigilar su código? Existe y su `sha` es un commit completo que empieza por el
// de la línea; así nunca llega a git otra cosa que un sha (ni una opción).
export function closeShaOk(evidence, entry) {
  return Boolean(evidence) && typeof evidence.sha === 'string' && /^[0-9a-f]{40}$/.test(evidence.sha) && evidence.sha.startsWith(entry.sha)
}

const MAX_PATHS = 10

// Un problema por cada cierre vigente y estricto con código entre su `sha` y el final de su tramo: el commit del
// propio cierre si había otro hito abierto, si no el de la siguiente apertura de otro hito, o HEAD. Si falta la
// evidencia del cierre o su sha no vale, también es un problema (la guarda falla en cerrado) y no se llama a git.
//   readEvidence(entry)          evidencia de la línea, o null.
//   lineCommit(line)             commit que introdujo la línea, o null si aún no está commiteada.
//   codePathsBetween(from, to)   rutas de código que cambian entre los dos commits.
export function codeAfterCloseProblems({ entries, readEvidence, lineCommit, codePathsBetween }) {
  const problems = []
  for (const { entry, nextOpen, overlapped, strict } of vigentCloses(entries)) {
    if (!strict) continue
    const evidence = readEvidence(entry)
    if (!closeShaOk(evidence, entry)) {
      problems.push(`${entry.line}\n  no se puede comprobar el código posterior al cierre: falta su evidencia o su sha no es válido`)
      continue
    }
    const end = overlapped ? entry : nextOpen
    const paths = codePathsBetween(evidence.sha, end ? (lineCommit(end.line) ?? 'HEAD') : 'HEAD')
    if (paths.length === 0) continue
    const shown = paths.slice(0, MAX_PATHS).join(', ')
    const rest = paths.length > MAX_PATHS ? ` y ${paths.length - MAX_PATHS} más` : ''
    problems.push(
      `${entry.line}\n  hay código posterior al cierre: ${shown}${rest}\n  las correcciones van en el hito siguiente, abierto antes de crear sus ramas, o se reabre el cerrado:\n  node .coordinacion/scripts/reopen-milestone.mjs --milestone ${entry.label}`,
    )
  }
  return problems
}

// Las líneas de hito (ABIERTO, REABIERTO, CERRADO) solo las escriben los scripts, en la rama base y en el árbol
// principal: sus commits son lineales y siguen el orden del fichero. Un problema por cada una cuyo commit no
// descienda del de la anterior que ya tiene commit (mover una línea de sitio cambiaría `overlapped`, `nextOpen` y
// `strict` sin que `git log -S` lo note). Las líneas sin commit (justo antes del commit del script) se saltan.
//   lineCommit(line)   commit que introdujo la línea, o null.
//   isAncestor(a, b)   ¿es el commit `a` ancestro de `b`?
export function milestoneOrderProblems({ entries, lineCommit, isAncestor }) {
  const problems = []
  let prev = null
  for (const entry of entries) {
    if (!OPENING.includes(entry.kind) && entry.kind !== 'CERRADO') continue
    const commit = lineCommit(entry.line)
    if (commit === null) continue
    if (prev !== null && !isAncestor(prev.commit, commit)) {
      problems.push(`${entry.line}\n  línea de hito fuera de orden: su commit no es posterior al de «${prev.line}»`)
    }
    prev = { line: entry.line, commit }
  }
  return problems
}

// Decisión 12: un rojo con pruebas identificadas sobre el código de un cierre vigente y estricto, sin explicar, obliga a
// reabrir el hito (o a explicar el rojo). Un problema por cierre. Si la evidencia del cierre falta o su sha no vale, no
// se pregunta por su código: ya lo dice `codeAfterCloseProblems`.
//   readEvidence(entry)   evidencia de la línea, o null.
//   codeOf(sha)           `codeHash` del commit.
//   records               la memoria de ejecuciones.
export function redRunProblems({ entries, readEvidence, codeOf, records }) {
  const problems = []
  for (const { entry, strict } of vigentCloses(entries)) {
    if (!strict) continue
    const evidence = readEvidence(entry)
    if (!closeShaOk(evidence, entry)) continue
    const reds = unexplainedReds(records, codeOf(evidence.sha)).filter(r => r.failures.length > 0)
    if (reds.length === 0) continue
    const shown = reds.slice(0, MAX_PATHS).map(r => `${r.id} (${r.kind}, ${r.failures.slice(0, 3).join(', ')}${r.failures.length > 3 ? '…' : ''})`).join('; ')
    const rest = reds.length > MAX_PATHS ? ` y ${reds.length - MAX_PATHS} más` : ''
    problems.push(
      `${entry.line}\n  hay ejecuciones en rojo sin explicar sobre el código del cierre: ${shown}${rest}\n  se reabre el hito (node .coordinacion/scripts/reopen-milestone.mjs --milestone ${entry.label}) o, si fue del entorno, se explica (node .coordinacion/scripts/runs.mjs explain --run <id> --reason <texto>)`,
    )
  }
  return problems
}

// Why the stress of an earlier code (`stress.reusedFrom`) does not stand for the one of this close, or null: it is the
// one the close had to take from `records` (`findReusableStress`), and the test-only run it cites is green on the code and
// is the repetition of that diff. A close from before `redRules: 4` is judged as it was then, by the changed test files
// alone: its cuadrilla.json, or today's when that one cannot be read, may have gained `helpers` later.
function reusedStressProblem(evidence, cfg, records, testOnlyDiffOf, isAncestor) {
  const { reusedFrom, testOnly } = evidence.stress
  if (!cfg.closing.testOnly) return 'the cuadrilla.json of the close commit has no closing.testOnly'
  const withAffected = (evidence.redRules ?? 1) >= 4
  const testOnlyCfg = withAffected ? cfg.closing.testOnly : { ...cfg.closing.testOnly, helpers: [], follow: false }
  const diff = sha => {
    const changes = testOnlyDiffOf(sha, evidence.sha, testOnlyCfg)
    return withAffected ? changes : { ...changes, affected: [] }
  }
  let found
  try {
    found = findReusableStress(records, { headSha: evidence.sha, command: cfg.commands.stress, isAncestor, diff })
  } catch (error) {
    return `the diff since it cannot be read: ${String(error.message).split('\n')[0]}`
  }
  if (found.record === null) return found.reason
  if (found.record.id !== reusedFrom) return `the stress to reuse was ${found.record.id}`
  const run = records.find(r => r.id === testOnly?.runId)
  if (run === undefined || run.kind !== 'test-only' || run.ok !== true || run.dirty !== false || run.flaky === true || run.suspect === true || run.code !== evidence.code) return `the test-only run ${testOnly?.runId} is not green on the code of the close`
  const { files, deleted, affected } = found
  const command = expandTestOnly(cfg.closing.testOnly.command, { base: found.record.sha, files: [...files, ...affected], seed: run.seed, times: cfg.closing.testOnly.times })
  if (run.reusedFrom !== reusedFrom || JSON.stringify([run.files, run.deleted]) !== JSON.stringify([files, deleted]) || (withAffected && JSON.stringify(run.affected) !== JSON.stringify(affected)) || run.command !== command) return `the test-only run ${run.id} is not the repetition of this diff`
  return null
}

// Decisión 13: cada CERRADO estricto (posterior a la primera línea ABIERTO o REABIERTO, vigente o no) lo escribió
// close-milestone: evidencia v2, una apertura del mismo hito desde el cierre anterior, `code` y rama correctos y el
// mínimo de verdes del cuadrilla.json de su commit. «Antes del cierre» es antes de `evidence.closedAt`, el instante (con
// milisegundos) en que el cierre releyó la memoria por última vez: `recordedAt` va en minutos y un registro escrito después
// del cierre, en el mismo minuto, no es cosa suya. Con registros de antes del cierre, las ejecuciones que cita existen
// (en verde, limpias y con el comando configurado) y lo que afirma se recalcula con ellos: verdes, rojos sin explicar y
// pruebas sin repetir. Sin registros de antes del cierre, solo una nota. Una hora o un `closedAt` no válidos son un problema.
//   readEvidence(entry)   evidencia de la línea, o null (de eso ya se queja `evidence-check`).
//   lineCommit(line)      commit que introdujo la línea, o null.
//   configAt(commit)      cuadrilla.json validado de ese commit, o null; `config` es el de hoy.
//   codeOf(sha)           `codeHash` del commit; records, la memoria; isAncestor(a, b), como en `unresolvedReds`.
//   commitExists(sha)     ¿sigue el commit en el repositorio? (por defecto sí): una rotura en bloque cuyo commit, o el del
//                         verde que pudo saldarla, ya no existe (rama borrada y podada) no se puede comprobar: es una nota.
//   testOnlyDiffOf(base, head, cfg)  `testOnlyDiff` between two commits; repeatAt(sha), `repeatTemplatesAt` of a commit.
// Devuelve `{ problems, notes }`.
export function strictCloseProblems({ entries, readEvidence, lineCommit, configAt, config, codeOf, records, isAncestor, commitExists = () => true, testOnlyDiffOf, repeatAt }) {
  const problems = []
  const notes = []
  const firstOpening = entries.findIndex(e => OPENING.includes(e.kind))
  entries.forEach((entry, i) => {
    if (entry.kind !== 'CERRADO' || firstOpening === -1 || i < firstOpening) return
    const evidence = readEvidence(entry)
    if (!evidence) return
    const problem = text => problems.push(`${entry.line}\n  ${text}`)
    if (evidence.v !== 2) return problem('cierre posterior a la primera apertura sin evidencia v2 (¿escrito a mano?)')

    // La apertura de este cierre: la última ABIERTO o REABIERTO del mismo hito desde su CERRADO anterior.
    const previous = entries.slice(0, i).findLastIndex(e => e.kind === 'CERRADO' && e.label === entry.label)
    const opening = entries.slice(previous + 1, i).findLast(e => OPENING.includes(e.kind) && e.label === entry.label)
    if (!opening) return problem('cierre sin apertura: falta una línea ABIERTO o REABIERTO del hito antes de este CERRADO')

    if (!closeShaOk(evidence, entry)) {
      problem('el sha de la evidencia no es un commit completo que empiece por el de la línea')
    } else {
      let code = null
      try {
        code = codeOf(evidence.sha)
      } catch (error) {
        problem(`no se puede calcular el código de ${evidence.sha.slice(0, 7)}: ${String(error.message).split('\n')[0]}`)
      }
      if (code !== null && evidence.code !== code) problem(`code de la evidencia (${evidence.code}) no es el del commit ${evidence.sha.slice(0, 7)} (${code})`)
    }

    const commit = lineCommit(entry.line)
    const cfg = (commit === null ? null : configAt(commit)) ?? config
    if (evidence.branch !== cfg.baseBranch) problem(`el cierre se hizo en la rama «${evidence.branch}», no en la rama base «${cfg.baseBranch}»`)
    const runs = evidence.runs ?? {}
    const withStress = evidence.stress !== undefined && evidence.stress !== null && evidence.stress.pending === undefined && evidence.stress.notApplicable !== true
    // greenRules 3 (1.5.0): without stress the minimum is `minGreenChecks`, and the milestone's opening may raise either
    // one. 2 (1.3.0): `minGreenRuns` in both cases. Absent: only with stress.
    const firstOpen = entries.slice(0, i).find(e => e.kind === 'ABIERTO' && e.label === entry.label)
    const needed = evidence.greenRules === 3 ? requiredGreens(cfg.closing, { withStress, openMinGreen: firstOpen ? readEvidence(firstOpen)?.minGreen : undefined }) : cfg.closing.minGreenRuns
    if ((withStress || evidence.greenRules >= 2) && !(runs.minGreen >= needed)) {
      problem(`runs.minGreen (${runs.minGreen}) es menor que los verdes que pide el cierre (${needed}: closing.${withStress || evidence.greenRules !== 3 ? 'minGreenRuns' : 'minGreenChecks'} del cuadrilla.json del commit del cierre, o --min-green de la apertura)`)
    }

    // La memoria anterior al cierre: lo que ya estaba escrito cuando el cierre la releyó (`closedAt`).
    const recorded = instant(evidence.recordedAt, evidence.offset).getTime()
    if (Number.isNaN(recorded)) problem(`la hora del cierre (recordedAt ${evidence.recordedAt}, offset ${evidence.offset}) no es válida`)
    const closedAt = typeof evidence.closedAt === 'string' ? Date.parse(evidence.closedAt) : Number.NaN
    if (Number.isNaN(closedAt)) return problem('falta closedAt en la evidencia v2 o no es una fecha válida: no se sabe hasta dónde leyó el cierre la memoria')
    if (!Number.isNaN(recorded) && closedAt >= recorded + 60_000) return problem(`closedAt (${evidence.closedAt}) es posterior a la hora de la línea (${evidence.recordedAt})`)
    // Un closedAt anterior a la apertura dejaría la memoria vacía y apagaría la comprobación: un cierre legítimo lo toma
    // después de abrir, y la apertura va truncada al minuto.
    const openingEvidence = readEvidence(opening)
    const since = openingEvidence && typeof openingEvidence.recordedAt === 'string' && typeof openingEvidence.offset === 'string' ? instant(openingEvidence.recordedAt, openingEvidence.offset) : null
    if (since === null || Number.isNaN(since.getTime())) return problem(`falta la evidencia de ${opening.line} o no tiene hora válida: no se puede acotar lo que leyó el cierre ni qué rojos quedaban sin saldar`)
    if (closedAt < since.getTime()) return problem(`closedAt (${evidence.closedAt}) es anterior a la apertura del hito (${opening.line})`)
    // `<=`: el último registro del propio cierre puede compartir el milisegundo con `closedAt`.
    const before = records.filter(r => Date.parse(r.at) <= closedAt)
    if (before.length === 0) {
      notes.push(`memoria sin registros de antes de ${entry.line}: no se comprueban sus ejecuciones`)
      return
    }
    const reusedFrom = withStress ? evidence.stress.reusedFrom : undefined
    let substituted = false
    if (reusedFrom !== undefined) {
      const why = reusedStressProblem(evidence, cfg, before, testOnlyDiffOf, isAncestor)
      substituted = why === null
      if (why !== null) problem(`the close takes the stress ${reusedFrom} for its own, but ${why}`)
    }
    const cites = [{ kind: 'check', id: evidence.check?.runId }]
    if (evidence.e2e && evidence.e2e.pending === undefined && evidence.e2e.notApplicable !== true) cites.push({ kind: 'e2e', id: evidence.e2e.runId })
    if (withStress) for (const id of Array.isArray(evidence.stress.runIds) ? evidence.stress.runIds.filter(id => reusedFrom === undefined || id !== reusedFrom) : [undefined]) cites.push({ kind: 'stress', id })
    if (withStress && Array.isArray(evidence.stress.runIds) && evidence.stress.runIds.length === 0) problem('the close cites no stress run (stress.runIds is empty)')
    if (evidence.checkRuns !== undefined) for (const id of Array.isArray(evidence.checkRuns) ? evidence.checkRuns : [undefined]) cites.push({ kind: 'check', id })
    for (const repeat of Array.isArray(runs.repeats) ? runs.repeats : []) cites.push({ kind: 'repeat', id: repeat?.runId, repeat })
    if (evidence.clocks !== undefined) for (const clock of Array.isArray(evidence.clocks) ? evidence.clocks : [undefined]) cites.push({ kind: 'clock', id: clock?.runId, clock })
    if (cfg.closing.adverseClock && evidence.clocks === undefined) problem('el cuadrilla.json del commit del cierre tiene closing.adverseClock y la evidencia no trae clocks')
    for (const { kind, id, repeat, clock } of cites) {
      const found = before.find(r => r.id === id)
      const same =
        found !== undefined &&
        found.kind === kind &&
        found.ok === true &&
        found.dirty === false &&
        !(kind === 'e2e' && found.suspect === true) &&
        found.code === evidence.code &&
        (kind === 'repeat' ? found.target === repeat.id && found.times === repeat.times && found.passes === repeat.passes && found.command === repeat.command : kind === 'clock' ? found.command === cfg.closing.adverseClock?.command && found.clock?.at === clock?.at && found.clock?.tz === clock?.tz : found.command === cfg.commands[kind])
      if (!same) problem(`el cierre cita la ejecución ${id}, que no está en la memoria así (${kind} en verde, limpio y con ${kind === 'repeat' ? 'la prueba y las pasadas que dice' : 'el comando configurado'} sobre el código del cierre)`)
    }

    // Rules 4: a repeat of an earlier commit may settle a red, by the function the close used and with its `sha` as the head.
    const redRules = evidence.redRules ?? 1
    const testOnly = cfg.closing.testOnly ?? null
    const reusable = repeatReuse({ cfg: closeShaOk(evidence, entry) ? testOnly : null, headSha: evidence.sha, isAncestor, repeatAt, diff: sha => testOnlyDiffOf(sha, evidence.sha, testOnly) })
    const owedOpts = { code: evidence.code, since, repeatTimes: cfg.closing.repeatTimes, maxRepeatIds: cfg.closing.maxRepeatIds, commands: cfg.commands, isAncestor, rules: redRules, repeatLoad: redRules >= 3 ? evidence.repeatLoad ?? null : null, reusable }
    if (redRules >= 4) {
      if (!Array.isArray(runs.reusedRepeats)) problem('the evidence has redRules 4 and no list of runs.reusedRepeats')
      const cited = Array.isArray(runs.reusedRepeats) ? runs.reusedRepeats : []
      for (const reuse of cited) {
        const found = before.find(r => r.id === reuse?.runId)
        const holds = found !== undefined && found.kind === 'repeat' && found.ok === true && found.dirty === false && found.target === reuse.id && found.sha === reuse.sha && found.times >= cfg.closing.repeatTimes && reusable(found, reuse.id)
        if (!holds) problem(`the close reuses the repeat ${reuse?.runId} of ${reuse?.id}, which is not a green repeat of a commit since which only other tests changed`)
      }
      // Only what is left out: a red explained after the close no longer needs the repeat that the evidence cites.
      for (const { id, runId } of reusedRepeats(before, owedOpts)) if (!cited.some(reuse => reuse?.runId === runId && reuse.id === id)) problem(`the close does not say that it reuses the repeat ${runId} of ${id} (runs.reusedRepeats)`)
    }

    // Lo que el cierre afirmó, recalculado con esa memoria.
    const mismatches = []
    const greens = greenCount(before, { code: evidence.code, stressSuites: cfg.closing.stressSuites, commands: cfg.commands }) + (substituted ? cfg.closing.stressSuites : 0)
    const claimed = Math.max((withStress || evidence.greenRules >= 2) && Number.isFinite(runs.minGreen) ? runs.minGreen : 0, Number.isFinite(runs.green) ? runs.green : 0)
    if (greens < claimed) mismatches.push(`la memoria anterior al cierre da ${greens} verdes sobre su código y la evidencia afirma ${claimed}`)
    const unexplained = unexplainedReds(before, evidence.code)
    if (unexplained.length > 0) mismatches.push(`rojos sin explicar sobre el código del cierre: ${unexplained.map(r => r.id).join(', ')}`)
    const unresolved = unresolvedReds(before, owedOpts)
    for (const { run, missing, block, flaky } of unresolved) {
      if (block) {
        // Un commit podado ya no se puede comparar: es una nota, no un cierre en rojo para siempre.
        const settlers = before.filter(r => r.kind === 'check' && r.ok === true && !r.dirty && r.command === cfg.commands.check && (redRules >= 2 && run.dirty === true ? true : r.code !== run.code) && Date.parse(r.at) > Date.parse(run.at))
        if (!commitExists(run.sha) || settlers.some(r => !commitExists(r.sha))) {
          notes.push(`la rotura en bloque ${run.id} de ${entry.line} no se puede comprobar: ya no existe su commit o el de un check que pudo saldarla`)
          continue
        }
        mismatches.push(`${run.id} (${run.kind}): rotura en bloque sin saldar`)
      } else {
        mismatches.push(`${run.id} (${run.kind}): ${flaky ? 'intermitente sin pruebas identificadas sin explicar' : `pruebas sin repetir: ${missing.join(', ')}`}`)
      }
    }
    if (mismatches.length > 0) problem(`lo que afirma la evidencia de ${entry.line} no cuadra con la memoria: ${mismatches.join('; ')}`)
  })
  return { problems, notes }
}

// A red e2e of a task registered `covered-by` another task is explained when the covering task's DONE follows it: the
// task had a red e2e that the other task fixed. Returns `records` plus one synthetic `note` per such red run, so
// `unexplainedReds` and `unresolvedReds` treat it like a run explained by hand. The red run is the one recorded on the
// merge of the covered task (`evidence.sha`).
//   readEvidence(entry)   evidence of a status line, or null.
//   commitTime(entry)     commit time (ms) of the commit that wrote the line, or null if it is not committed yet: the one
//                         reference for «red earlier than the covering DONE», as in task-done. Without it (or when null)
//                         the minute of the line is used.
export function withCoveredNotes({ entries, readEvidence, records, commitTime = () => null }) {
  const notes = []
  for (const entry of entries) {
    if (entry.kind !== 'DONE' || entry.coveredBy === undefined) continue
    const covering = coveringEntry(entries, entry.coveredBy, entry.index)
    const evidence = readEvidence(entry)
    const coveringEvidence = covering ? readEvidence(covering) : null
    if (!evidence || !coveringEvidence || typeof evidence.sha !== 'string') continue
    const committed = commitTime(covering)
    // Uncommitted covering line: `recordedAt` is truncated to the minute, so a red of that minute still precedes it.
    const limit = committed === null || committed === undefined ? instant(coveringEvidence.recordedAt, coveringEvidence.offset).getTime() + 60_000 : committed
    if (Number.isNaN(limit)) continue
    for (const run of records) {
      if ((run.kind === 'e2e' || run.kind === 'e2e-task') && run.ok === false && run.flaky !== true && run.sha === evidence.sha && Date.parse(run.at) < limit) {
        notes.push({ v: 1, id: `covered-${run.id}`, at: run.at, kind: 'note', run: run.id, reason: `covered by ${entry.coveredBy}` })
      }
    }
  }
  return notes.length === 0 ? records : [...records, ...notes]
}
