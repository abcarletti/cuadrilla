// Apertura de hito: escribe la línea `<HITO> ABIERTO …` en estado.md con su evidencia, en un commit propio. Desde la
// primera línea ABIERTO o REABIERTO rigen las reglas estrictas de cierre. Antes de abrir comprueba que ningún cierre
// estricto vigente tenga código posterior (las correcciones van en el hito siguiente o se reabre el cerrado).
//
// Uso: node .coordinacion/scripts/open-milestone.mjs --milestone <HITO>
//
// Se lanza en el árbol principal, con el árbol limpio y en la rama base, antes de crear las ramas del hito.
// Códigos de salida: 0 bien, 1 hay código posterior a un cierre o las líneas de hito no siguen el orden de sus commits, 2 uso, configuración, árbol, rama o estado del hito.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './lib/config.mjs'
import { codeAfterCloseProblems, milestoneOrderProblems } from './lib/closes.mjs'
import { COMMIT_SUBJECT, evidencePath, milestoneState, openMilestones, stamp } from './lib/evidence.mjs'
import { isAncestor } from './lib/runs.mjs'
import { codePathsBetween, fail, git, lineCommit, mainTreeTop, readEntries, readEvidenceOf, requireBaseBranch, requireClean, writeStatusCommit } from './lib/status-commit.mjs'

const NAME = 'open-milestone'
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
  const state = milestoneState(entries, milestone)
  if (state === 'ABIERTO' || state === 'REABIERTO') fail(2, `${NAME}: ${milestone} ya está abierto`)
  if (state === 'CERRADO') fail(2, `${NAME}: ${milestone} está cerrado; para volver a trabajar en él: reopen-milestone`)

  const problems = codeAfterCloseProblems({
    entries,
    readEvidence: entry => readEvidenceOf(top, entry),
    lineCommit,
    codePathsBetween,
  })
  if (problems.length > 0) fail(1, `${NAME}: hay código posterior a un cierre; no se escribe nada:\n${problems.join('\n')}`)

  const sha = git('rev-parse', 'HEAD')
  const { recordedAt, offset } = stamp()
  const line = `${milestone} ABIERTO ${recordedAt} ${sha.slice(0, 7)}`
  const evidenceFile = evidencePath(milestone, 'ABIERTO', sha.slice(0, 7))
  const evidence = { kind: 'open', milestone, sha, recordedAt, offset }
  writeStatusCommit({ top, config, line, evidenceFile, evidence, subject: COMMIT_SUBJECT.open(milestone) })
  console.log(`${NAME}: ${line} (${evidenceFile})`)
  const others = openMilestones(entries)
  if (others.length > 0) console.log(`${NAME}: otros hitos abiertos: ${others.join(', ')}`)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
