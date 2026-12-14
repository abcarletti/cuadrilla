# Migrating a project from cuadrilla 0.6 to 1.0

**Goal.** Move a project that runs cuadrilla 0.6 to the 1.0 guards and method without losing state or evidence.

**Why.** 1.0 replaces `task-merge` with `task-close`, adds merge guards and git hooks, moves the per-project
`run-with-deadline` and locks into cuadrilla, and tightens the red rules. Done carelessly, two lock families coexist,
old greens stop counting and a milestone closes under rules it did not open under.

**Done when** `/cuadrilla:init --update` is merged into the base branch, `doctor.mjs` shows no `fail`, and the next
milestone opens with `open-milestone.mjs`.

## Before you start

1. **Back up `.coordinacion/`.** Commit everything in it, or copy the folder somewhere outside the repository. The run
   memory (`<git common dir>/cuadrilla/`) is not touched by the update, but keep a copy of it too.
2. **No milestone open.** Close the current milestone with the 0.6 scripts it opened under. The installer refuses (exit
   2, writing nothing) while the last milestone line of `estado.md` is `ABIERTO` or `REABIERTO`: under 1.0 a close
   counts dirty reds and requires seeded stress repetitions, so an open milestone would close under rules it never
   saw.
3. **Every merge has its `DONE`.** A task merge without its `DONE` line blocks the close. Settle each one with the
   0.6 close before you update, or after it with the 1.0 `task-done.mjs --task "<AREA> TASK <id>" --sha <merge>`
   (a past merge) or `--covered-by "<AREA> TASK <id>"` (its red e2e was fixed by a later task with its own green e2e,
   and that red is in the run memory). When neither fits, write a line in `decisiones.md` that names the exact merge
   subject and the reason.
4. **The main tree clean and on the base branch.**

## The update

Run `/cuadrilla:init --update`. It runs `doctor`, reports a «Versions» section and, with your go-ahead, works in a
`chore/cuadrilla-update` worktree started from `baseBranch`: `install.mjs --update --dry-run`, then
`install.mjs --update`. The installer:
- copies the new guards to `.coordinacion/scripts/` and replaces the 0.6 ones you did not edit (it recognises them by
  their 0.6.0 hashes); one edited by hand is kept and reported, and it exits 1;
- installs the hooks: into your own hooks folder (`core.hooksPath`, or a hook in `.git/hooks`) as one marked line
  right after the shebang, or through `core.hooksPath = .coordinacion/hooks`; with husky or lefthook it stops and
  tells you the line to add, then you rerun with `--skip-hooks`;
- adds the missing keys to `cuadrilla.json` without changing any value, and writes `cuadrilla-lock.json`;
- adds `asignaciones.jsonl`, `ATENCION.md` and `encargos/` of `.coordinacion/` to `.gitignore`;
- adds the cuadrilla method block to `AGENTS.md` (between its markers; `--update` adds it). It is installer output and
  exempt like the hook lines;
- writes no `.claude/settings.json` (the denied list is in the executors' launch command), and sets
  `branch.<base>.mergeoptions = --no-ff`, so every merge into the base passes through `pre-merge-commit`. From then on,
  update the base from a remote with `git pull --ff-only` (or `--rebase`): a plain `git pull` that cannot
  fast-forward makes a merge commit the merge guard refuses.

The merge guard treats as code everything outside `.coordinacion/` and `docs/`. The update changes `.gitignore`,
so its merge needs a green check on the merged code: after the commit, `init` runs `run.mjs check` in the
worktree. (The new `.coordinacion/scripts/`, `.coordinacion/hooks/` and `cuadrilla.json` alone would only
need a green check on the base's code.)

## By hand, in the update branch, before its commit

**The rule: anything that needs a code change outside `.coordinacion/` and `docs/` goes in the first task of the next
milestone.** The update branch holds only the installer's output plus edits under `.coordinacion/` and `docs/` that
need no code change to stay green. After a close, any other path counts as code after the close and blocks the next
opening (`evidence-check`, `open-milestone`): the installer's own output (the hook lines, the `.gitignore` entries and
the `AGENTS.md` method block) is recognised line by line and exempt, nothing else is. Those edits may go in the installer's commit itself (they are
not code), as long as that commit touches no other code path; one project file in it makes the whole commit code.

0. **Projects with `language: "en"`.** Change `estado.md`: the marker `<!-- evidencia obligatoria desde aquí -->` becomes
   `<!-- evidence required from here -->` and the heading `## Por dónde continuar` becomes `## Where to continue`.
   Without it `evidence-check`, `task-done` and `--update` refuse.
1. **Plans: models become levels.** In any plan still to be run: `opus` → `strong`, `sonnet` → `medium`,
   `haiku` → `light`. Plans name a level and a type, never a tool or a model.
2. **Refresh `tests.expectedSkips`.** Run `node .coordinacion/scripts/skip-check.mjs --print` and put its output in
   `tests.expectedSkips` of `cuadrilla.json`; the new skip check compares against it.
3. **Decide `commands.e2eTask`** (new, `null` by default): the e2e of what a task touched (below, in the example).
   Until the first task, run it through the same wrapper as `commands.e2e` (the old `run-with-deadline`, if the
   project has one), so both lock against each other; the first task moves both together.
4. **Leave `commands.*` and `repeat.*` as they were in 0.6** whenever the project's own code (tests, Makefile, CI,
   hooks) depends on them: a test that checks those commands, a Makefile target they call, a hook guard that wants a
   green with the old command. Changing them here would need that code to change too, and that code cannot go here.
   Only a project where nothing outside `.coordinacion/` reads them may point them at
   `node .coordinacion/scripts/run-with-deadline.mjs` in this branch. Until the first task moves the rest, run checks
   through `run.mjs`, not through the old Makefile targets: the new locks do not exclude the old ones.
5. **Never touch here** the project's tests, Makefile, CI, linter config (knip, eslint…), own hooks or own scripts.
   If the project's check goes red because of the update itself and needs such a change, stop and report it: that is
   a bug of cuadrilla, not something to fix in the update branch (since 1.0.0-alpha.3 the installed guards pass no
   command that knip reports as an unlisted binary). Never bypass a hook with `--no-verify`.

**A branch already committed under alpha.2** with project code in it: reset the update branch to the base and rerun
`install.mjs --update` with 1.0.0-alpha.3, then redo only the edits above.

Then commit the update branch, run `node .coordinacion/scripts/run.mjs check` in the worktree, merge with your
go-ahead and run `doctor` again. Jumping straight from 0.6 also means the items under "From 1.0.0-alpha.1" below
(the `closing` keys, `redRules: 3`, the opencode and Codex adapters) apply to you. Sessions should not push (the denied list is best effort, not a sandbox): the owner or the lead pushes by hand.

## First task of the next milestone, once it is open

These change code (tests, hooks, Makefile, CI, linter config, own scripts), so they go in the first task of the next
milestone, after `open-milestone`, reviewed and merged with `task-close` like any other:

1. **`run-with-deadline`, all at once.** Point `commands.*` and `repeat.*` (if they stayed as in 0.6), the project
   tests that check them, the Makefile, CI and the hooks to `node .coordinacion/scripts/run-with-deadline.mjs` in one
   commit, and delete the own `run-with-deadline`. The new locks are per repository and do not exclude the old ones,
   so a mix lets two checks run at once.
2. **Remove the guards 1.0 replaces.** Take out of your own hooks the calls to guards the cuadrilla hook now runs
   (the installer warns when a hook calls `merge-lock-guard` or `merge-check-guard`), and delete those scripts with
   their tests and Makefile targets. Adjust the linter config that listed them.
3. **`task-merge.mjs` is deprecated.** Use `task-close.mjs` with the same arguments; update `AGENTS.md`, the briefs
   and any script that calls it.

This task closes normally. Changing `commands.check` invalidates the earlier greens (a green counts only with the
same command), and since 1.0.0-alpha.2 the merge guard judges a merge with the `commands.check` of the merged tree,
the one `run.mjs` used in the task's worktree: `run.mjs check` there with the new command is the green `task-close`
needs, and the old command never needs to run again. The guard prints the old and the new check command when a merge
changes it: a branch that changes `commands.check` sets its own bar, so its review checks it.

## Example: Tavertti (a real project, as an illustration only)

- Close H10C first with its 0.6 scripts. Its P1 and P1B merges have no `DONE`: settle P1B with
  `node .coordinacion/scripts/task-done.mjs --task "FRONTEND TASK P1B" --sha <its merge>` (`--sha` because it is no
  longer HEAD); then P1 with `--covered-by "FRONTEND TASK P1B"` only if P1's red e2e on its merge is in the run
  memory; otherwise a line in `decisiones.md` with the exact merge subject
  (`merge: h10c frontend task p1 eye icon for the password toggle`) and the reason.
- Update branch: the installer inserts the cuadrilla line into `.githooks/pre-commit` and
  `.githooks/pre-merge-commit` (`core.hooksPath` is `.githooks`) and warns that both call
  `scripts/merge-lock-guard.mjs` and `scripts/merge-check-guard.mjs`; leave them for now. In the same branch, only
  `.coordinacion/` and `docs/` edits: refresh `tests.expectedSkips` (`apps/web/src/test/fail-on-console.test.ts` now
  counts its `it.fails`) and decide `commands.e2eTask`, e.g. `npx playwright test --only-changed={base}` (`{base}` is
  the first parent of the merge, `{files}` the changed paths in single quotes). From 1.0 a merge that touches
  `e2eTriggers` runs that command and no longer the full `e2e`; with `null` it runs nothing. The full `e2e` runs once
  per milestone, at the close, which reuses a green clean run on the exact code of the close (for example one made on
  an integration branch). `DONE` lines written before keep their rules. `commands.check`, `commands.e2e` and
  `repeat.playwright` stay as in 0.6: `scripts/e2e-lock.test.mjs` checks them, and that test is code.
- First task of H11: point `commands.check`, `commands.e2e`, `repeat.playwright`, `scripts/e2e-lock.test.mjs` and the
  Makefile to `node .coordinacion/scripts/run-with-deadline.mjs`; remove the calls to the old guards from
  `.githooks/*`; delete `scripts/merge-check-guard.mjs`, `scripts/merge-lock-guard.mjs`,
  `scripts/pendientes-check.mjs`, `scripts/quiet-check.mjs`, `scripts/run-with-deadline.mjs` and
  `scripts/task-close.sh`, with their tests and Makefile targets, and drop `caffeinate` from `ignoreBinaries` in
  `knip.jsonc` if nothing else calls it. Close it with `task-close` and a green `run.mjs check` of the new command.

## From 1.0.0-alpha.1

A project already on alpha.1 updates with `/cuadrilla:init --update` (no milestone open), under the same rule as above:
the update branch holds the installer's output plus `.coordinacion/` and `docs/` edits, and anything that needs code
outside them goes in the first task of the next milestone. What changes:

- **Two new `closing` keys**, `repeatLoad` and `adverseClock`, which `--update` adds as `null`. Nothing changes until you
  set them: `repeatLoad` is a command that keeps the machine busy while `js` and `playwright` test repetitions run, and
  `adverseClock` is `{ command, clocks: [{ at, tz }] }`, run once per clock with `CUADRILLA_CLOCK` and `TZ` set. The
  project reads them in its test setup, which is project code: wire it in the first task. See `method/coordination.md`.
- **`redRules: 3`.** A closing now writes `redRules: 3` (and the `repeatLoad` it was judged with) in its evidence. Closes
  already written keep the rules they were judged under; only closes made after the update use the load rule.
- **opencode and Codex adapters.** Run `node <clone>/scripts/adapter-install.mjs --tool opencode` (or `--tool codex`)
  once per machine and tool, from a `git clone` of cuadrilla, and restart the tool; run `executors.mjs detect` and
  `probe` afterwards. Both stay `experimental`: `pick` leaves them out unless `executors.allowed` names them.
- **`install.mjs --opencode [--ui]`** adds `$schema` (and the Playwright MCP server with `--ui`) to the project's
  `opencode.json`, and the installer's commit may include it (the exemption covers only those lines).
- **A method block in `AGENTS.md`.** If the project has an `AGENTS.md`, the installer adds a block between two markers
  that points to the method, in the language of `cuadrilla.json`. Edit outside the markers only.
- **`executors.mjs record --branch --worktree`.** Record the implementer's and reviewer's assignments with the task
  branch and its worktree path, so `measure.mjs` can attribute their sessions. `dispatch.md` asks for it.
- **New commands:** `executors.mjs probe`, `measure.mjs`, and `docs/reference/cli.md` lists every script. Projects set to
  `language: "en"` over the Spanish templates: see step 0 above.
