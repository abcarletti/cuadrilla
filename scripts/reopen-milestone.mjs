// Reapertura de un hito cerrado: escribe la línea `<HITO> REABIERTO …` en estado.md con su evidencia, en un commit
// propio. La evidencia lleva el motivo: el código que entró después del cierre (`codePaths`) y/o los rojos sin
// explicar sobre el código del cierre (`redRuns`). Sin ninguno de los dos no hay nada que reabrir.
//
// Uso: node .coordinacion/scripts/reopen-milestone.mjs --milestone <HITO>
//
// Se lanza en el árbol principal, con el árbol limpio y en la rama base. No comprueba el código posterior de otros
// cierres: reabrir es la salida de esa guarda.
// Códigos de salida: 0 bien, 1 nada que reabrir o las líneas de hito no siguen el orden de sus commits, 2 uso, configuración, árbol, rama o estado del hito.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { closeShaOk, milestoneOrderProblems } from './lib/closes.mjs'
import { COMMIT_SUBJECT, evidencePath, milestoneState, stamp } from './lib/evidence.mjs'
import { codeHash, isAncestor, readRuns, runsFile, unexplainedReds } from './lib/runs.mjs'
import { codePathsBetween, fail, git, lineCommit, mainTreeTop, readEntries, readEvidenceOf, requireBaseBranch, requireClean, writeStatusCommit } from './lib/status-commit.mjs'

const NAME = 'reopen-milestone'
const USAGE = `uso: ${NAME}.mjs --milestone <HITO>`

function main() {
  const argv = process.argv.slice(2)
  if (argv.length !== 2 || argv[0] !== '--milestone') fail(2, USAGE)
  const milestone = argv[1]
  if (!/^H\d+[A-Z]?$/.test(milestone)) fail(2, `${NAME}: «${milestone}» no es un hito válido (H2C, H3…)`)

  const top = mainTreeTop(NAME)
  process.chdir(top)
  let config
  try {
    config = loadConfig(top)
  } catch (error) {
    fail(2, `${NAME}: ${error.message}`)
  }
  requireClean(NAME)
  requireBaseBranch(config, NAME)
  const entries = readEntries(top, config)
  const disorder = milestoneOrderProblems({ entries, lineCommit, isAncestor: (a, b) => isAncestor(a, b) })
  if (disorder.length > 0) fail(1, `${NAME}: las líneas de hito no siguen el orden de sus commits; no se escribe nada:\n${disorder.join('\n')}`)
  if (milestoneState(entries, milestone) !== 'CERRADO') fail(2, `${NAME}: ${milestone} no está cerrado; solo se reabre un hito cerrado`)

  const closeEntry = entries.findLast(e => e.label === milestone && e.kind === 'CERRADO')
  const closeEvidence = readEvidenceOf(top, closeEntry)
  if (!closeShaOk(closeEvidence, closeEntry)) fail(2, `${NAME}: la evidencia del cierre de ${milestone} falta o su sha no es válido`)
  const closedSha = closeEvidence.sha
  const codePaths = codePathsBetween(closedSha, 'HEAD')
  const redRuns = unexplainedReds(readRuns(runsFile()).records, codeHash(closedSha)).map(({ id, kind, at, failures, unidentified }) => ({ id, kind, at, failures, unidentified }))
  if (codePaths.length === 0 && redRuns.length === 0) fail(1, `${NAME}: nada que reabrir: ni hay código posterior al cierre de ${milestone} ni rojos sin explicar sobre su código`)

  const sha = git('rev-parse', 'HEAD')
  const { recordedAt, offset } = stamp()
  const line = `${milestone} REABIERTO ${recordedAt} ${sha.slice(0, 7)}`
  const evidenceFile = evidencePath(milestone, 'REABIERTO', sha.slice(0, 7))
  const evidence = { kind: 'reopen', milestone, sha, closedSha, recordedAt, offset, codePaths, redRuns }
  writeStatusCommit({ top, config, line, evidenceFile, evidence, subject: COMMIT_SUBJECT.reopen(milestone) })
  console.log(`${NAME}: ${line} (${evidenceFile})`)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
