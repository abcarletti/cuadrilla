// Apertura de hito: escribe la línea `<HITO> ABIERTO …` en estado.md con su evidencia, en un commit propio. Desde la
// primera línea ABIERTO o REABIERTO rigen las reglas estrictas de cierre. Antes de abrir comprueba que ningún cierre
// estricto vigente tenga código posterior (las correcciones van en el hito siguiente o se reabre el cerrado).
//
// Uso: node .coordinacion/scripts/open-milestone.mjs --milestone <HITO> [--min-green <n>]
//   --min-green <n>: this milestone needs at least <n> greens at its close (one that touches concurrency, say). It is kept
//   in the evidence of the opening and only raises what cuadrilla.json asks for.
//
// Antes de escribir corre `pendientes-check --opening <HITO>`; si falla, sale con 1.
// Se lanza en el árbol principal, con el árbol limpio y en la rama base, antes de crear las ramas del hito.
// Códigos de salida: 0 bien, 1 hay código posterior a un cierre o las líneas de hito no siguen el orden de sus commits, 2 uso, configuración, árbol, rama o estado del hito.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { codeAfterCloseProblems } from './lib/closes.mjs'
import { COMMIT_SUBJECT, milestoneState } from './lib/evidence.mjs'
import { codePathsBetween, fail, lineCommit, printOtherOpenMilestones, readEvidenceOf, requireMilestoneOrder, startMilestoneScript, writeMilestoneLine } from './lib/status-commit.mjs'

const NAME = 'open-milestone'
const PENDIENTES_CHECK = fileURLToPath(new URL('./pendientes-check.mjs', import.meta.url))

function main() {
  const argv = process.argv.slice(2)
  let minGreen
  const flag = argv.indexOf('--min-green')
  if (flag !== -1) {
    const [, value] = argv.splice(flag, 2)
    if (!/^[1-9]\d{0,3}$/.test(value ?? '')) fail(2, `${NAME}: --min-green needs a whole number from 1 to 9999\nnext: ${NAME}.mjs --milestone <H> --min-green <n>`)
    minGreen = Number(value)
  }
  const { milestone, top, config, entries } = startMilestoneScript(NAME, argv)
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

  // Entries of pendientes.md that wait for this opening, or too many for the next one, are settled before it opens.
  const pending = spawnSync(process.execPath, [PENDIENTES_CHECK, '--opening', milestone], { cwd: top, stdio: 'inherit' })
  if (pending.signal) process.exit(128 + (os.constants.signals[pending.signal] ?? 0))
  if (pending.status === 2) fail(2, `${NAME}: pendientes-check could not run; nothing is written\nnext: create .coordinacion/pendientes.md (and check .coordinacion/cuadrilla.json), then rerun`)
  if (pending.status !== 0) fail(1, `${NAME}: pendientes-check --opening ${milestone} failed; nothing is written\nnext: settle or rewrite the entries above in .coordinacion/pendientes.md, commit, and rerun`)

  writeMilestoneLine({
    name: NAME,
    top,
    config,
    milestone,
    kind: 'ABIERTO',
    evidenceOf: ({ sha, recordedAt, offset }) => ({ kind: 'open', milestone, sha, recordedAt, offset, ...(minGreen === undefined ? {} : { minGreen }) }),
    subject: COMMIT_SUBJECT.open(milestone),
  })
  printOtherOpenMilestones(NAME, entries)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
