# The milestone cycle

**Goal.** Take a milestone from its spec to a closed, audited state: open it, run its tasks, close it.

**Why.** A milestone is the unit the owner judges. Opening and closing through scripts leaves evidence that any later
session, of any tool, can check without trusting what a previous session said.

**Done when** `estado.md` has the milestone's `CERRADO` line, the audit is in `.coordinacion/auditorias/`, the owner
has a short summary, and the lead has stopped until the owner says to go on.

## 0. Starting the lead session

Read what `SKILL.md` lists. Resume half-done work first (a coordinator awaiting its successor, live worktrees). If
`estado.md` says the last milestone is closed and audited, or the open one was only opened early for a quick change, and
the owner has not said to go on, summarise and stop. If the setup left an H0 plan (the missing infrastructure), H0 comes
next, with this same cycle. A `null` command in `cuadrilla.json` is «pending H0», never green.

## 1. Open

1. Read the milestone's section of the spec, the audit findings the owner accepted and the `pendientes.md` entries
   that enter this milestone.
2. Product or data questions the spec leaves open go to the owner first, all in one message with options and a
   recommendation. The answer goes to `decisiones.md` and the spec (and `negocio.md` if it is a rule) in one commit.
3. A closed plan (`method/work.md`): every task has its files, names, commands, expected output, a `level` (`light`,
   `medium`, `strong`, `max`) and a `type` (`mecanica`, `patron`, `seguridad`, `diseno`, `docs`, `otro`). At most 10
   tasks per plan, each fitting in about 100 k tokens of its worker, and one `strong` implementation per milestone (the
   task that sets a pattern). More than that, split it.
   - **Fast lane.** With at most 3 tasks, all `light` or `medium`, the lead writes the plan and skips only its review.
   - Otherwise one planner per area in parallel (`briefs/plan.md`), with the contract between areas fixed first, then
     one plan review of all plans together (`briefs/plan-review.md`). The planner applies the findings in place; the
     lead reads the diff. An answer from the owner that changes a written plan is an edit to the affected tasks,
     reviewed as a diff; so is a quick change that became an ordinary task. No other task is planned mid-milestone.
   - **Light tasks** (`mecanica` or `docs`) get a short entry and only their label is reviewed (`briefs/plan.md`).
4. Commit the plans. On the main worktree, clean and on the base branch:
   `node .coordinacion/scripts/open-milestone.mjs --milestone <H>`. It runs `pendientes-check --opening <H>` and
   refuses if entries triggered by this opening are not in the plan; it writes the `ABIERTO` line in its own commit.
   Task branches start after that line. If the milestone touches concurrency, add `--min-green <n>` for a longer stress.
   Opened early for a quick change (`SKILL.md`): that flag is decided then, and later you only commit the plans.
5. Launch the heartbeat (`method/dispatch.md`) and write the milestone in `estado.md`.

## 2. Run

The lead launches the worker and the reviewer of each task and merges it. Tasks that do not depend on each other and
share no files run at the same time, up to the executor's `maxParallel`. A coordinator is used only with two or more
areas in parallel and more than six tasks per area; it then does steps 1 to 7 for its area and reports
`<H>-<AREA> DONE`. Its brief is short: milestone, area, plan path, parent, deadline and this file.

Per task, one call per step:

1. `task-open.mjs --branch feat|fix|chore|docs/<milestone>-<short-task>`: worktree in `.cuadrilla/worktrees/`, never elsewhere.
2. Fill `briefs/task.md` (`batch` in its limits if it will merge with others, step 5), then `executors.mjs pick`, `record` and launch (`method/dispatch.md`).
3. Wait with a deadline. On `DONE`, run `task-verify.mjs --branch <branch> --base <sha>` before believing it. If a
   `notice:` says it conflicts with the base, the worker merges the base before the review.
4. Independent review (`briefs/review.md`), plus a design review if the task creates or rebuilds a screen (a small UI
   task gets one reviewer for both, `method/design.md`). High and medium findings go back to the worker;
   `method/review.md` says who confirms the fix. Low findings never open a round on their own.
5. **Together**, the default if `commands.worktreeSetup` is set, with 2 to 5 reviewed tasks ready, or ready within one check's time: `task-batch.mjs --milestone
   <H>` with `--task`, `--branch` and `--title` for each: one check and one `e2e-task` for all. A red merges nothing: send
   the task at fault back and rerun with the rest. Never hold back a task others wait for.
6. **Alone** otherwise: `task-close.mjs --task "<AREA> TASK <id>" --milestone <H> --branch <branch> --title "<t>"`. If
   `--dry-run` finds no green check, first merge the base into the worktree and run the one its `next:` names. Both run on the main
   worktree, clean, on the base branch, take the `merge` lock and write the `DONE` lines; if one says the merge is in but
   `task-done` failed, run what its `next:` says before any other merge.
7. Record the result (`executors.mjs record --status green|red`; a review, with its findings, causes and rounds), close the sessions you opened, and go on.

**Limits.** A task gets at most `limits.reviewRounds` review rounds and `limits.attempts` implementation attempts.
When they run out, the task goes to `pendientes.md` with its reason (a deferral), and the milestone goes on without it
or, if it cannot, the lead escalates to the owner with `attention.mjs add --kind blocked`.

## 3. Close

In this order, because each step relies on the one before:

1. Every task of the milestone merged with `task-close` and its `DONE` line (coordinators report `<H>-<AREA> DONE`
   after checking their area in a clean worktree with `run.mjs check` and `clean-check`). Then learn from the reviews, now
   because `AGENTS.md` counts as code: for each cause that `measure.mjs --milestone <H>` counts in 3 or more tasks, find in
   those reports the mistake that repeats and commit it as one line under «Learned from reviews» in the project's
   `AGENTS.md`, at most 10. A rule whose mistake stopped happening, or that a lint can enforce, leaves the list.
2. If the milestone has UI: the global design review (`method/design.md`). Its high and medium findings are fixed as
   ordinary tasks, merged with `task-close`.
3. Mark the milestone row in `estado.md` as done (the project's `done` marker, **Hecho** or **Done**, in bold) and commit.
   Then `node .coordinacion/scripts/close-milestone.mjs --milestone <H>` on the main worktree, clean and on the base
   branch. It checks that every merge has its `DONE` (or a line in `decisiones.md` naming the merge subject), that no plan
   of the milestone is left under `docs/`, `pendientes-check --closing`, `quiet-check` before and after its runs,
   `clean-check`, `skip-check`, `commands.cleanCheck`, the adverse clocks right after the check, and the green runs it requires. An e2e
   or stress already green on that code since the opening, and not cited by its previous close, is cited, not repeated. With
   `closing.testOnly`, if only tests changed, it repeats the changed and affected ones instead of the stress, and only the owed tests among them.
4. After the close, `evidence-check.mjs` and `clean-check.mjs`: the close has just run the check and the `e2e` on this
   code, so cite their `runId` and do not repeat them; no commit with attribution. Hash, counts and the time from `date` go to `estado.md`, with
   the summary of `measure.mjs --milestone <H>` (cost, hours per role, minutes of validation and of waiting, reviews).
5. The auditor (`briefs/audit.md`) on the milestone's changes (`{{range}}`: the commit before its first `ABIERTO`
   `..` the `CERRADO` commit), report in `.coordinacion/auditorias/<date>-<milestone>.md`.
6. Bring `estado.md` («Por dónde continuar»), `decisiones.md`, `negocio.md` and `pendientes.md` (with the reviews'
   open lows, or dropped) up to date in one commit, after `archive.mjs --before <date this milestone opened>`; stop the
   heartbeat; summarise to the owner (verdict, evidence, audit findings worth fixing) and stop.

No code commit enters between a close and the next opening: accepted fixes go into the next milestone, opened before
its branches, or into this one reopened.

## 4. Handover

Any session can be replaced at any moment: what matters is in git and `.coordinacion/`. The lead clears its context
after opening a milestone (plans committed) and after closing one (`estado.md` and `decisiones.md` up to date).
- A coordinator hands over every 3 merged tasks, or earlier if the lead asks: it finishes what is in review, writes a
  «Coordinator handover» section in its plan (done, pending, rules learned, agreements with other areas), runs
  `clean-check.mjs --allow <each live worktree>`, pastes the output, commits, and sends `JEFE: RELEVO LISTO`. The lead
  starts a successor with the plan and that section.

## 5. Going back

A `CERRADO` holds until a later `REABIERTO` of the same milestone. Reopen when code entered after the close, or when a
red with identified tests fell on the closed code (`evidence-check`, and the project check with it, fails until then).
On the main worktree, clean and on the base: `node .coordinacion/scripts/reopen-milestone.mjs --milestone <H>`. Fix
with ordinary tasks and close again.

## 6. Run memory and intermittent tests

A `CERRADO` means «stable and unchanged since it was checked», and the run memory, written only by scripts, proves it.

- A test that failed and then passed with the same code (also when the runner retried it) is intermittent: `medium` at least. It is never fixed
  by running it again; the red stays in the memory and the close requires it settled.
- Settle a red with new code, or with `runs.mjs explain --run <id> --reason "<why>"` only when it came from the
  environment, a test that no longer exists, or an abandoned branch. The auditor reads every reason.
- `repeat.mjs --pending --milestone <H>` repeats what the milestone owes; a stress red needs its own seed (`--seed`).
- A run marked `suspect` took far longer than usual (`machineLoad` says how busy it was): look at that before the code.
