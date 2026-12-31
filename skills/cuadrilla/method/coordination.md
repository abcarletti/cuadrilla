# `.coordinacion/`: the shared state

**Goal.** Keep in one folder of the project everything that cannot be deduced from the code: where the project is, why
each thing was decided, how the system is laid out, which business rules hold and how the crew works.

**Why.** A new session of any tool, with no previous context, should carry on exactly where the last one stopped.
Messages get lost; files in git do not.

**Done when** a reader can go on in five minutes without asking, and nothing in the folder is false.

**Language.** `.coordinacion/` is written in the project's language (`cuadrilla.json` `language`, `es` by default);
file names stay as they are (`estado.md`…). The guards read the markers of that language.

## Files

| File | Holds | Written by |
|---|---|---|
| `cuadrilla.json` | The project's configuration (below) | setup; the lead when areas or commands change |
| `estado.md` | Milestones, the current one and its tasks, blockers, «Por dónde continuar». Below the marker `<!-- evidencia obligatoria desde aquí -->` only scripts write | the lead; the scripts |
| `decisiones.md` | Product, data and relevant technical decisions, with their reason | whoever decides, at the moment |
| `negocio.md` | Domain glossary and business rules in force | the lead at each close; anyone who finds a missing rule |
| `arquitectura.md` | Map of the system: modules, flows, invariants, dependency rules | whoever merges a change to it |
| `flujo-agentes.md` | Only what is specific to this project's process | the lead |
| `pendientes.md` | What is left for later milestones, with the milestone it enters and its trigger | whoever finds or defers it |
| `auditorias/` · `archivo/` | One audit report per milestone · old decisions by month, to search, not to read | the auditor · `archive.mjs` |
| `evidencias/` | Evidence of every `DONE`, `ABIERTO`, `REABIERTO` and `CERRADO`; never deleted | the scripts |
| `scripts/` | The guards, copied from cuadrilla so they run without it | `install.mjs` |
| `hooks/` | `pre-commit` and `pre-merge-commit`, which call `scripts/hook.mjs` | `install.mjs` |
| `asignaciones.jsonl` | One line per assignment: task, role, executor, model, result, findings | `executors.mjs record` |
| `ATENCION.md` | Questions and blockers waiting for the owner, with their time | `attention.mjs` |
| `encargos/` | Filled briefs, `<milestone>-<id>.md`, handed over by absolute path | the lead or coordinator |

`asignaciones.jsonl`, `ATENCION.md`, `encargos/` and `.cuadrilla/` (`worktrees/`; `reports/` for reports and screenshots)
are state of this machine, in the main worktree only and not versioned (the installer adds them to `.gitignore`).

## Rules

1. Up to date in the same commit that makes something here obsolete; never «see the conversation». The lead's notes
   in `estado.md` go in at the opening and the close, not one commit per step.
2. Short and true; the detail lives in the spec, the ADRs, `PRODUCT.md` and `DESIGN.md`, linked from here.
3. Absolute dates; times from `date`.
4. Decisions, not debates: what was decided and why; what was discarded, one line at most.
5. Read by role. A worker: what its brief names. Planners and reviewers: `negocio.md` and their area in
   `arquitectura.md`. The lead, before opening: also `pendientes.md`, `flujo-agentes.md` and `decisiones.md` (not `archivo/`).
6. `DONE`, `ABIERTO`, `REABIERTO` and `CERRADO` lines are written only by `task-done`, `open-milestone`, `reopen-milestone` and `close-milestone`. Below the marker, a
   prose line that starts with an area or a milestone and carries one of those words is taken as a malformed status line and `evidence-check` rejects it.

## `cuadrilla.json`

- `version` (1), `cuadrillaVersion`: the cuadrilla version the scripts were installed from.
- `areas`: upper case (`^[A-Z][A-Z0-9-]*$`), as in `<AREA> TASK <id>`. `baseBranch` (`main`): where tasks start and merge. `keepBranches`: the owner's branches that the
  clean checks do not count (exact names or a prefix with `*`).
- `language`: `es` or `en`, the language of `.coordinacion/` and of the markers the guards look for.
- `commands`: `check` (the one check: lint, types, tests, `evidence-check`, `skip-check`, the UI detector); `e2e` and `stress` (a command; `null`, pending H0, never
  green; or `false`, does not apply, with its reason in `decisiones.md`; without stress the close repeats the check up to `closing.minGreenChecks`); `worktreeSetup`
  (installs what a new worktree needs: `task-open` runs it there); `quietCheck` (replaces `quiet-check` if set); `cleanCheck` (an extra clean check run at close);
  `e2eTask` (a command or `null`: the e2e of what a task touched, with `{base}`, the first parent of the merge, and
  `{files}`, the changed paths that still exist, each in single quotes (write none around it) and with `./` before one that
  starts with `-`; any other `{` is shell text, and `${base}` is refused). With Playwright prefer
  `npx playwright test --only-changed={base}`. `e2eTriggers`: path prefixes whose change makes `task-done` run it.
  `checkTask` (`null`, or a command with `{base}`, the merge base of `baseBranch` and HEAD): the check of what a task
  affects, ending `scope: docs|partial|full`; `docs` with code (outside `docs/`, `.coordinacion/` and root `.md`) is red,
  so with documentation elsewhere say `partial`. A green one of the merged code lets the merge in until a full `check` is
  due: none green on an ancestor of the base, `closing.fullCheckEvery` (8) merges since it (a batch adds its own), code
  in the base outside a merge since it, or an unexplained red one on its first-parent line (lifted by a green that
  contains it, or a later one of that commit). Nor with an unexplained red `check` of that code. It never counts for a close.
- `closing`: `minGreenRuns` (30, with stress), `minGreenChecks` (3, without), `maxLoad` (2: load per core above which a stress waits, then refuses; `null` ignores it),
  `stressSuites` (1), `repeatTimes` (50), `maxRepeatIds` (10), `notRunExitCodes` ([129, 130, 143]), `seedPattern` (regular expression with a group for the stress seed),
  `forbiddenEnv` (variables that trim the tests: with a value, runs and the close refuse), `recordEnv`, `envFiles` ([".env"]: list every env file the project uses),
  `versions`, `quietPatterns` (extra process patterns that must not be running during the close), `repeatLoad` (`null`, or a command that keeps the machine busy until it
  is stopped: repeats of `js` and `playwright` tests run under it, and a red of such a test is settled only by a repeat made under it; example: `"sh -c 'for i in 1 2 3 4;
  do (while :; do :; done) & done; wait'"`), `adverseClock` (`null`, or `{ command, clocks: [{ at, tz }] }` with 1 to 6 clocks, `at` an ISO date with an offset and `tz`
  an IANA zone): right after the check, the close runs `command` once per clock with `CUADRILLA_CLOCK=<at>` and `TZ=<tz>` and refuses a red one. The project reads them in its test setup
  (example, Vitest, in `setupFiles`: `if (process.env.CUADRILLA_CLOCK) vi.useFakeTimers({ now: new Date(process.env.CUADRILLA_CLOCK), shouldAdvanceTime: true })`).
- `closing.testOnly` (`null`, or `{ paths, exclude, requires, helpers, times, command }`): a file is a test if its path matches one of `paths` and none of `exclude`, and its content
  matches (flag `m`) each `requires` value whose key matches the path. `paths` must match only files that can be run: anchor them with `$`, or a `.test.tsx.snap` counts as a test.
  `helpers` (optional, path expressions) are files only tests use. When the close needs a stress, the last one on an ancestor is green and only tests and helpers changed since (outside
  `.coordinacion/` and `docs/`), it runs `command` instead, with `{base}` (that commit), `{files}` (the changed tests that still exist and the ones that use a changed test or helper, also
  through others; write no quotes around it) and optionally `{seed}` and `{times}`, under `repeatLoad`. A helper blocks it if other code names it, or it is deleted or unused; so does any `index.*` or `package.json` on the way.
  Users are found by file name in quotes; **a use that is not seen is taken as good**: leave out of `helpers` what is read by `import.meta.glob`, a path built with variables or a whole folder.
  Where a package shares helpers without a path (Go), `command` runs each file's whole package. That green stress then stands for `stressSuites` greens; an exit of `notRunExitCodes` leaves the
  stress to run. A stress of the very code of the close comes first, and a reopened milestone on the same code runs it again. By the same comparison, an owed `js` or `playwright` test keeps its green repeat of an ancestor when only other tests changed (`runs.reusedRepeats`).
- `repeat`: per runner (`go`, `js`, `node`, `playwright`), the command that repeats one test, with `{pkg}`, `{test}`,
  `{file}`, `{project}`, `{times}` and `{seed}`.
- `tests.expectedSkips`: test file to number of expected skips (`skip-check.mjs --print` prints it).
- `tests.skipPatterns`: for tests that are not JS/TS, Go or Rust, `[{ files, skip, only? }]` as regular expressions
  (the files, what skips a test, what runs only one); they go before the built-in kinds.
- `heartbeat`: `everyMinutes` (10), `staleMinutes` (20, also the deadline of every wait), `repeatMinutes` (30).
- `limits`: `reviewRounds` (3) and `attempts` (2) per task.
- `executors`: `allowed` (null or a list of executor ids) and `prefer` (type or role to executor id), see
  `method/dispatch.md`.

## Guards

All run as `node .coordinacion/scripts/<name>` from the main worktree unless said otherwise. Exit codes: 0 fine, 1
check failed, 2 usage or wrong state, 3 environment fault, 75 lock or machine busy, 124 deadline ran out. A refusal ends with a
`next:` line that says what to do.

| Script | Does |
|---|---|
| `run.mjs check\|check-task\|e2e\|e2e-task\|stress` | Runs `commands.<kind>` (`e2e-task`: for the merge at HEAD), records it |
| `runs.mjs status` · `explain --run <id> --reason "<r>"` · `repeat.mjs --id <id> [--seed <n>]` · `--pending --milestone <H> [--list]` | Shows the memory · explains an environment red · repeats one test · what the milestone owes |
| `run-with-deadline.mjs [--lock <name> [--wait <s>]] <seconds> <command>` | Runs a command with a deadline and an optional lock (`check`, `e2e`, `merge`, `smoke`) |
| `task-open.mjs --branch <b> [--base <ref>]` · `archive.mjs --before <date> [--dry-run]` | Branch and worktree in `.cuadrilla/worktrees/`, prints its path · moves old decisions to `archivo/` |
| `task-close.mjs --task <t> --milestone <H> --branch <b> --title <t> [--dry-run]` | Lock, merge guard, merge, `task-done` (`task-merge.mjs`: deprecated alias). `task-batch.mjs`: the same for 2 to 5 tasks, one check |
| `task-done.mjs --task <t> [--sha <merge>] [--covered-by <task>]` · `task-verify.mjs --branch <b> --base <sha> [--quick]` | `e2eTask` if triggered, evidence, `DONE` line · the branch has commits and a clean worktree (`--quick`: and nothing sensitive) |
| `open-milestone.mjs [--min-green <n>]` · `close-milestone.mjs` · `reopen-milestone.mjs --milestone <H>` | `ABIERTO` · `CERRADO` · `REABIERTO` |
| `pendientes-check.mjs [--opening <H>] [--closing <H>] [--touching <base>...<b>]` | Pending entries that this step triggers |
| `quiet-check.mjs` | No foreign test or build process on the whole machine (`closing.quietPatterns`, `commands.quietCheck`) |
| `evidence-check.mjs` · `skip-check.mjs [--print]` · `clean-check.mjs [--allow <wt>]` | Part of the check (evidence, no code after a close, merges with `DONE`) · skips, `.only`, retries · leftover worktrees and branches |
| `merge-check-guard.mjs` · `merge-lock-guard.mjs` · `hook.mjs` | Called by the hooks; pre-commit also refuses base-branch code with no open milestone |
| `heartbeat.mjs` · `attention.mjs` · `executors.mjs` | See `method/dispatch.md` |

The run memory (`runs.jsonl`, the log of each red, the heartbeat state) lives in `<git common dir>/cuadrilla/`, outside the tree and shared by all worktrees. The guards
are friction and traceability, not a signature: the memory can be edited by hand, and review watches for that. Limits: a merge changing only the guards (`scripts/`,
`hooks/`, `cuadrilla.json`) passes on a green check of the base's code, and the merge check always uses the `commands.check` of the merged tree: if the merge changes it,
the green must be of the new command (the guard prints both), so the branch sets its own bar and review is the defence; the installer's exemption (`installer-commit.mjs`,
with the block texts of `agents-md.mjs`) runs from the project's copy, so a commit that edits it can widen it, and review of guard changes is the defence; no guard sees
`--no-verify`, `cherry-pick`, `update-ref` or a push. Emptying, renaming or changing the mode of the versioned hook disables it for that same commit. Base merges are
`--no-ff`, so pull the base with `git pull --ff-only`.
