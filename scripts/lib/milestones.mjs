// Views of the milestone lines of estado.md, built on the status-line parsing of evidence.mjs.
import { milestoneState, statusEntries } from './evidence.mjs'

const MILESTONE = /^H\d+[A-Z]?$/

// Milestone entries (ABIERTO, REABIERTO, CERRADO) of the whole file: the guards that read prose also look above the marker.
// Area lines are not milestones. `areas` only matters to recognise area lines, which are discarded anyway.
function milestoneEntries(estado, areas) {
  return statusEntries(estado.split('\n'), areas).filter(e => MILESTONE.test(e.label) && e.kind !== 'DONE')
}

// Milestone -> the line of its CERRADO in force: the last milestone line of each one is a CERRADO.
export function closedMilestones(estado, areas = []) {
  const entries = milestoneEntries(estado, areas)
  const out = new Map()
  for (const label of new Set(entries.map(e => e.label))) {
    if (milestoneState(entries, label) === 'CERRADO') out.set(label, entries.findLast(e => e.label === label).line)
  }
  return out
}

// Milestones with any ABIERTO, REABIERTO or CERRADO line: those that were opened at some point.
export function openedMilestones(estado, areas = []) {
  return new Set(milestoneEntries(estado, areas).map(e => e.label))
}
