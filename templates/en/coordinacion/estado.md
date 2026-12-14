# Project status

Updated: <<YYYY-MM-DD HH:MM (from `date`)>> by <<who>>, <<after what>>.

## Summary in three lines
<<What the project is, where it stands (closed milestones, milestone in progress) and what is not opened without the owner's order.>>

## Milestones

| Milestone | Content | Status | Closing |
|---|---|---|---|
| H0 | <<Foundations: single check, guards, evidence, review, e2e and stress if missing>> | Not started | — |
| H1 | <<First product milestone>> | Not started | — |

The "Closing" of a milestone is filled in by the lead, copying the time and the commit from its `CERRADO` line (never from memory).

## Milestone in progress: <<H#>>
<<Tasks by area with their status, blockers, deviations from the plan. Whoever coordinates the area adds a note per task here;
the `DONE` lines are written by `task-done` under the marker.>>

## Branches and worktrees open at setup
<<Only in projects with history: branches and worktrees that already existed when `/cuadrilla:init` set cuadrilla up, and what to do with each. If there are none, delete this section.>>

<!-- Below this marker only the scripts write (`task-done`, `open-milestone`, `reopen-milestone`, `close-milestone`).
No line of prose below starts with an area or a milestone and carries `DONE`, `CERRADO`, `ABIERTO` or `REABIERTO` in
capitals: `evidence-check` rejects it as malformed. -->
<!-- evidence required from here -->

## Where to continue (for a new lead)
1. Read this file, `flujo-agentes.md`, `decisiones.md`, `pendientes.md` and `arquitectura.md`.
2. Check `git log --oneline | head` (at the repo root), `git worktree list` to see which work is still alive and
   `node .coordinacion/scripts/runs.mjs status` (greens the current code has and unexplained reds).
3. <<Current situation and the next concrete step.>>
4. <<What is not done without the owner's order.>>

## Local environment
<<How to bring the project up locally: dependencies, services, environment files, sample data, location of the worktrees (`../<project>-worktrees/`), who pushes.>>
