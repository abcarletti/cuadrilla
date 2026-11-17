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
import { codeAfterCloseProblems } from './lib/closes.mjs'
import { COMMIT_SUBJECT, milestoneState } from './lib/evidence.mjs'
import { codePathsBetween, fail, lineCommit, printOtherOpenMilestones, readEvidenceOf, requireMilestoneOrder, startMilestoneScript, writeMilestoneLine } from './lib/status-commit.mjs'

const NAME = 'open-milestone'

function main() {
  const { milestone, top, config, entries } = startMilestoneScript(NAME, process.argv.slice(2))
  requireMilestoneOrder(NAME, entries)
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

  writeMilestoneLine({
    name: NAME,
    top,
    config,
    milestone,
    kind: 'ABIERTO',
    evidenceOf: ({ sha, recordedAt, offset }) => ({ kind: 'open', milestone, sha, recordedAt, offset }),
    subject: COMMIT_SUBJECT.open(milestone),
  })
  printOtherOpenMilestones(NAME, entries)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
