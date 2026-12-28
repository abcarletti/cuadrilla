# `.coordinacion/`: the shared brain

Common working memory for the owner and every agent of <<project name>>.
It holds what is **not** deducible from the code: where the project stands, why each thing was decided, how the system
is organized, which business rules apply and how the work is done. Goal: that a new lead session, with no prior
context, continues exactly where the previous one stopped. The general methodology (roles, milestone cycle,
guards) is in the cuadrilla method; only what is specific to the project lives here.

## Files

| File | What it holds | Who updates it and when |
|---|---|---|
| `cuadrilla.json` | The project's cuadrilla configuration: areas, base branch, branches that are kept, commands, paths that trigger the e2e, and what the closing demands (`closing`), test repetition (`repeat`), expected skips (`tests`) and the heartbeat (`heartbeat`) | `/cuadrilla:init`; whoever carries the milestone if areas or commands change |
| `estado.md` | Done milestones, the milestone in progress with its tasks, blockers, last merge and **"## Where to continue"**. Below the marker `<!-- evidence required from here -->` only `task-done`, `open-milestone`, `reopen-milestone` and `close-milestone` write; no line of prose below starts with `<H#> ABIERTO\|REABIERTO\|CERRADO` or with `<AREA> TASK\|HOTFIX`, or it is rejected as malformed | Whoever coordinates the area at each merge (through `task-done`); the lead when opening and closing milestones |
| `decisiones.md` | Chronological record of product and data decisions (owner) and relevant technical ones (lead and coordinators), with the why | Whoever decides, at the time |
| `negocio.md` | Domain glossary and current business rules, summarized for operating | The lead when closing each milestone; anyone who finds a missing rule |
| `arquitectura.md` | System map: structure, flows, where each thing lives, invariants, dependency rules | Whoever coordinates the area when merging something that changes it |
| `flujo-agentes.md` | Only what is specific to the project (areas, different thresholds, approved exceptions); the general part is in the method | The lead when the project's process changes |
| `pendientes.md` | What is left for future milestones, with the milestone it enters in; mitigations with their experiment | Whoever finds or postpones it |
| `archivo/` | Old decisions by month (`decisiones-<YYYY-MM>.md`), as they were | `archive.mjs`, at each closing |
| `auditorias/` | Audit report per milestone (`<date>-<milestone>.md`) | The auditor |
| `evidencias/` | `<H#>-<sha7>.json` for each `CERRADO`, `<H#>-ABIERTO-<sha7>.json`, `<H#>-REABIERTO-<sha7>.json` and `tareas/` for each `DONE`; only the scripts write them, and none is deleted | `close-milestone`, `open-milestone`, `reopen-milestone` and `task-done` |
| `scripts/` | Guards copied from cuadrilla (with `lib/`), so that they work without it | `/cuadrilla:init` (and its update mode) |
| `hooks/` | `pre-commit` and `pre-merge-commit`, which call `scripts/hook.mjs`: the base branch only admits code with an open milestone and the merge demands a green check | `/cuadrilla:init` |
| `cuadrilla-lock.json` | A hash per installed file and the paths outside `.coordinacion/` that the installer touched (`managed`) | the installer |
| `asignaciones.jsonl`, `ATENCION.md`, `encargos/` and, at the root, `.cuadrilla/` (worktrees, reports and screenshots) | State of this machine (assignments, notices for the owner, filled briefs): not versioned | `executors.mjs`, `attention.mjs`, the lead |

## Rules

1. **Always up to date.** If a change makes something here obsolete, it is updated **in the same commit**. Never a note
   like "see conversation".
2. **Short and true.** What someone needs to read in five minutes to continue without asking. The detail lives
   in the spec, the ADRs, `PRODUCT.md` and `DESIGN.md`; it is linked from here.
3. **Absolute dates** (2026-11-16), never "yesterday". Times taken from `date`, never written from memory.
4. **Decisions, not debates.** `decisiones.md` holds what was decided and its reason; what was discarded, one line at most.
5. **Each role reads its own.** Whoever implements, what the brief cites; whoever plans or reviews, `negocio.md` and their
   area in `arquitectura.md`; the lead, before opening a milestone, also `estado.md`, `pendientes.md`, `flujo-agentes.md`,
   `decisiones.md` and the last audit. `archivo/` is not read: it is searched.
6. It is versioned in git (except the machine-state files of the table) and goes through reviews like any other file.
7. A `DONE`, `ABIERTO`, `REABIERTO` or `CERRADO` line is never written by hand under the marker of `estado.md`.

## `cuadrilla.json`

- `areas`: one per area that is coordinated, in capitals (`^[A-Z][A-Z0-9-]*$`). They are the ones in `<AREA> TASK <id>` and
  `<MILESTONE>-<AREA> DONE`; an area that is not here is rejected by `task-done`.
- `baseBranch`: the branch the task worktrees come from and are merged into (`main` if missing).
- `keepBranches`: owner branches that are not the cuadrilla's and that `clean-check` (and with it `close-milestone`)
  does not count as leftovers, neither them nor their worktrees. Each entry is an exact name (`develop`) or a prefix
  ending in `*` (`release/*`); `[]` if there are none.
- `commands.check`: the project's single check (lint, typecheck, test, `evidence-check` and, with a web UI, the
  impeccable detector). Required.
- `commands.e2e` and `commands.stress`: a string, `null` or `false`. `null` = infrastructure pending from H0: the closing
  is "pending from H0", never green. Configuring the command later does not invalidate pending items already written.
  `false` = it does not apply to this project (the reason, in `decisiones.md`): it does not run and is not noted as
  pending. Without stress, the closing repeats the check up to `closing.minGreenChecks` greens.
- `commands.worktreeSetup`: a string or `null`: what `task-open` runs in each new worktree (installing dependencies).
- `commands.e2eTask`: a string or `null` (default): the command of the e2e for what a task touches, with the slots `{base}` (first parent of the merge) and `{files}` (changed paths, in single quotes for `sh`); no other slots are allowed. Example: `npx playwright test --only-changed={base}`. The full e2e (`commands.e2e`) is not run per task: it runs once per milestone, at the closing.
- `e2eTriggers`: path prefixes; if a merge touches them, `task-done` first runs `commands.e2eTask` (if it is `null`, nothing runs and the evidence leaves the e2e for the closing).
- `closing`: what the closing demands and what trims the tests; everything has a default value, and a `cuadrilla.json`
  from an earlier version without this key is still valid. `minGreenRuns` (30): consecutive greens on the same code that the
  closing asks for when there is a stress, and `minGreenChecks` (3) when there is none (`open-milestone --min-green <n>`
  raises the minimum of one milestone); `maxLoad` (2): load per core above which a stress waits up to 5 minutes and, if
  it does not go down, does not run (`null` ignores it); `stressSuites` (1): the suites that `commands.stress` runs once, each counts as one green;
  `repeatTimes` (50): times each failed test is repeated in green; `maxRepeatIds` (10): with more failed tests,
  the red is a block breakage and is settled with a later green `check`; `notRunExitCodes`
  (`[129, 130, 143]`): codes with which a run counts as "not run" (interrupted) and is not recorded; the
  list replaces the default one: always include 129, 130 and 143 and add the project's own (a taken e2e lock); `seedPattern` (`null`): regular expression with one group that captures the
  seed the stress prints; `forbiddenEnv` (`[]`): variables that cut down what is tested, which with a non-empty
  value in the environment or in `envFiles` make the closing, `run.mjs` and `repeat.mjs` exit with 2; `recordEnv` (`[]`):
  variables of deadlines and versions whose value is noted in the evidence; `envFiles` (`[".env"]`): environment files
  that are looked at; **by default only `.env`**, and Vite, Playwright or dotenv also read `.env.local`, `.env.test`...: if
  the project uses them, they must be listed; `versions` (`node` and `git`): name to command of the versions that are noted.
- `repeat`: template of the command that repeats a test, per runner: `go`, `js`, `node` and `playwright` (`null` if the
  project does not use it). Slots `{pkg}`, `{test}`, `{file}`, `{project}` and `{times}`; with `{times}` the runner repeats
  and the command is launched once, without it `repeat.mjs` launches it N times. node:test is launched from the root.
- `tests.expectedSkips`: path of a test file to number of expected skips (`{}`); printed by
  `skip-check.mjs --print`. Any `.only` fails and so does a skip that is not here.
- `tests.skipPatterns`: for tests that are not JS/TS, Go or Rust, `[{ files, skip, only? }]` as regular expressions
  (the files, what skips a test, what runs only one); they go before the built-in kinds.
- `heartbeat`: `everyMinutes` (10), `staleMinutes` (20, deadline of any wait) and `repeatMinutes` (30) of the heartbeat.
- `cuadrillaVersion`: the cuadrilla version `scripts/` was copied with; written by the installer (empty until
  then) and `/cuadrilla:init` compares it to propose updates.
- `language`: language of the markers of `estado.md` (`es` or `en`), chosen when the project is set up. `limits`: `reviewRounds` and `attempts` of each
  task. `executors`: `allowed` (`null` = all the known ones except the experimental ones, like `opencode`) and `prefer`.
- `commands.quietCheck` and `commands.cleanCheck`: the project's own quiet and cleanliness checks;
  `closing.quietPatterns`:
  foreign processes that `quiet-check` must look at across the whole machine.
- `closing.repeatLoad`: `null` or a command that keeps the machine busy until it is stopped. The `js` and `playwright`
  test repetitions run under it (repeat.mjs launches it in its process group and kills it at the end), and a
  red of those tests is settled only by a repetition done with that load. Example:
  `"sh -c 'for i in 1 2 3 4; do (while :; do :; done) & done; wait'"`.
- `closing.adverseClock`: `null` or `{ command, clocks: [{ at, tz }] }` (1 to 6 clocks; `at` with an offset, e.g.
  `2026-12-14T05:30:00+01:00`; `tz` an IANA zone or `UTC`). The closing runs `command` once per clock with
  `CUADRILLA_CLOCK=<at>` and `TZ=<tz>`, and a red stops it. The project reads them in its test setup. Example
  (Vitest, in `setupFiles`): `if (process.env.CUADRILLA_CLOCK) vi.useFakeTimers({ now: new Date(process.env.CUADRILLA_CLOCK), shouldAdvanceTime: true })`.

## Guards (from the root of the main tree)

| Command | What it does |
|---|---|
| `node .coordinacion/scripts/task-open.mjs --branch <branch> [--base <ref>]` | Creates the branch and its worktree in `.cuadrilla/worktrees/`, runs `commands.worktreeSetup` and prints the path |
| `node .coordinacion/scripts/archive.mjs --before <YYYY-MM-DD> [--dry-run]` | Moves the dated sections of `decisiones.md` older than that day to `archivo/`; it does not commit |
| `node .coordinacion/scripts/task-close.mjs --task "<AREA> TASK <id>" --milestone <H#> --branch <branch> --title "<title>"` | Closes a reviewed task in one command, in the clean main tree on the base branch: `merge` lock, merge-check guard (a green check on the code the merge leaves), `--no-ff` merge with the subject `merge: <milestone> <area> task <id> <title>`, deletion of the worktree and the branch, and `task-done` (retries while the lock is busy). If the merge conflicts, it aborts it and exits with 1 without touching anything. `task-merge.mjs` is its obsolete alias |
| `node .coordinacion/scripts/task-batch.mjs --milestone <H#> --task "<AREA> TASK <id>" --branch <branch> --title "<title>" --task … [--dry-run]` | Closes 2 to 5 reviewed tasks together with one check and one `commands.e2eTask`, run in a temporary worktree (it needs `commands.worktreeSetup`). The base branch only moves if everything is green; each task keeps its merge and its `DONE` |
| `node .coordinacion/scripts/task-done.mjs --task "<AREA> TASK <id>"` | Right after the `--no-ff` merge (`merge: <milestone> <area> task <id> <title>`, in lowercase except the title; if the subject does not name the task, it exits with 2), in the main tree and on the base branch (on another branch it exits with 2): `commands.e2eTask` if it touches `e2eTriggers` paths, evidence and a `DONE` line with the real hash and time. `<AREA> HOTFIX <id>` for out-of-plan fixes |
| `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` | Launched by the lead after the final design and docs review, in the main tree, clean and on the base branch. The milestone must be open (`ABIERTO` or `REABIERTO`; one that is not open or already closed exits with 2). With no forbidden variables, `clean-check`, `skip-check`, check, full e2e (a green and clean one already recorded on the exact closing code counts, e.g. on an integration branch of the milestone; an `e2eTask` one does not) and stress (such a stress already recorded since the opening, and not cited by its previous close, counts too) up to `closing.minGreenRuns` greens (without stress, the check up to `closing.minGreenChecks`), reds settled; only if everything passes, evidence v2 and a `CERRADO` line. A reopened milestone is closed again |
| `node .coordinacion/scripts/evidence-check.mjs` | Hooked into the project's check: rejects a `DONE`, `CERRADO`, `ABIERTO` or `REABIERTO` without evidence or the script's commit, code after a closing and a red with tests on the code of a current closing |
| `node .coordinacion/scripts/clean-check.mjs [--allow <worktree>]...` | Leftover worktrees and branches (outside `baseBranch`, `keepBranches` and the `--allow`s); never deletes anything |
| `node .coordinacion/scripts/open-milestone.mjs --milestone <H#> [--min-green <n>]` | Launched by the lead when opening a milestone, in the main tree, clean and on the base branch, before creating the task branches: writes the `ABIERTO` line with its evidence in its own commit. It refuses if a current closing has later code. It prints the other milestones that are still open |
| `node .coordinacion/scripts/reopen-milestone.mjs --milestone <H#>` | Reopens a closed milestone (`REABIERTO` line, with the later code and the reds as the reason); exits with 1 if there is nothing to reopen. The milestone is closed again with `close-milestone` |
| `node .coordinacion/scripts/run.mjs check\|check-task\|e2e\|e2e-task\|stress` | Runs `commands.<type>` (`check-task`: `commands.checkTask` with `{base}`; `e2e-task`: `commands.e2eTask` expanded for the merge that is HEAD) and records it in the memory with the code it ran on. Exits with 0 on green, 1 on red (also a green with a Playwright flaky, `N flaky`, which is recorded as red; the output quotes the command's real code) and 2 for usage, configuration or forbidden variables; if it was interrupted or exited with a code of `closing.notRunExitCodes`, it is not recorded and exits with that code |
| `node .coordinacion/scripts/runs.mjs status` | Current code, greens it has, unexplained reds (with their log) and latest runs |
| `node .coordinacion/scripts/runs.mjs explain --run <id> --reason "<reason>"` | Notes a red caused by the environment, by a test that no longer exists or by an abandoned branch; the reason stays in the closing evidence |
| `node .coordinacion/scripts/repeat.mjs --id <id> [--times <n>] [--command "<command>"]` or `--pending --milestone <H#> [--list]` | Repeats a test with the `repeat.<runner>` template (or the ones a milestone still owes) and records it; `--command` only if the runner has no template or it cannot build the command for that id; a round that runs no tests or brings a `flaky` fails |
| `node .coordinacion/scripts/skip-check.mjs [--print]` | Part of the check: fails with any `.only`, with a skip that is not in `tests.expectedSkips` or with retries in the Vitest or Playwright configuration or per test or per `describe` (`test.describe.configure({ retries })`, `test.info().retry`, `{ retry: N }`, `.retry(N)`). `--print` prints the current map |
| `node .coordinacion/scripts/quiet-check.mjs` | Fails if there are foreign test or build processes across the whole machine (`closing.quietPatterns`, `commands.quietCheck`) |
| `node .coordinacion/scripts/pendientes-check.mjs [--opening <H#>] [--closing <H#>] [--touching <base>...<branch>]` | The entries of `pendientes.md` that step triggers |
| `node .coordinacion/scripts/task-verify.mjs --branch <branch> --base <sha> [--quick]` | The branch has commits and its worktree is clean; run before believing a `DONE`. It warns (`notice:`) about conflicts with the base branch, changed lint, type or test configuration and new suppressions. With `--quick` (a quick change) it fails on anything sensitive: login, permissions, money, schema, contracts, dependencies, CI or guards |
| `node .coordinacion/scripts/run-with-deadline.mjs [--lock <name> [--wait <s>]] <seconds> <command>` | Launches a command with a deadline and, if asked, with a lock (`check`, `e2e`, `merge`, `smoke`) |
| `node .coordinacion/scripts/doctor.mjs` · `executors.mjs` · `attention.mjs` | Diagnosis of the machine and the project · executor registry (`detect`, `probe`, `pick`, `record`, `command`) · notices for the owner (`add`, `list`, `clear`) |
| `node .coordinacion/scripts/measure.mjs (--milestone <H#> \| --since <date> [--until <date>])` | What a milestone cost: API-equivalent dollars, tokens and hours per role and model, from the session logs (read only) |
| `node .coordinacion/scripts/heartbeat.mjs (--hc <terminal> \| --herdr <agent> \| --exit-on-stale --as <name>)... [--branch <branch>]... [--once]` | Heartbeat with no model session: warns about task branches with no activity for `heartbeat.staleMinutes`; it only writes its state in `<git common dir>/cuadrilla/`. It is a long-running process: without `--once` it makes one pass every `heartbeat.everyMinutes` and does not end |

Exit codes: 0 fine, 1 failed check, 2 wrong usage or state; 3 environment failure, 75 lock or machine busy and
124 deadline expired.

The run memory (`runs.jsonl`, the logs of each red and the heartbeat state) lives in
`<git common dir>/cuadrilla/`: outside the tree, shared by all worktrees and **not versioned**. A milestone that
stays open (forgotten or opened by mistake) cuts the span of later closings at its own commit: while it stays
open, later code counts as its work; it must be closed or reopened in time.

The guards are friction and traceability, not a signature: the memory can be edited by hand, and the review
watches for that.
