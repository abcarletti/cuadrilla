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
| `briefs/` | The project's additions to cuadrilla's briefs | the lead |
| `auditorias/` | One audit report per milestone | the auditor |
| `evidencias/` | Evidence of every `DONE`, `ABIERTO`, `REABIERTO` and `CERRADO`; never deleted | the scripts |
| `scripts/` | The guards, copied from cuadrilla so they run without it | `install.mjs` |
| `hooks/` | `pre-commit` and `pre-merge-commit`, which call `scripts/hook.mjs` | `install.mjs` |
| `asignaciones.jsonl` | One line per assignment: task, role, executor, model, result, findings | `executors.mjs record` |
| `ATENCION.md` | Questions and blockers waiting for the owner, with their time | `attention.mjs` |
| `encargos/` | Filled briefs, `<milestone>-<id>.md`, handed over by absolute path | the lead or coordinator |

`asignaciones.jsonl`, `ATENCION.md` and `encargos/` are state of this machine: they are not versioned (the installer
adds them to `.gitignore`) and live only in the main worktree.

## Rules

1. Up to date in the same commit that makes something here obsolete; never «see the conversation».
2. Short and true; the detail lives in the spec, the ADRs, `PRODUCT.md` and `DESIGN.md`, linked from here.
3. Absolute dates; times from `date`.
4. Decisions, not debates: what was decided and why; what was discarded, one line at most.
5. Before any task, read `estado.md`, `arquitectura.md` and `negocio.md`. Before opening a milestone the lead also
   reads `pendientes.md`, `flujo-agentes.md`, `decisiones.md` and the last audit.
6. `DONE`, `ABIERTO`, `REABIERTO` and `CERRADO` lines are written only by `task-done`, `open-milestone`,
   `reopen-milestone` and `close-milestone`. Below the marker, a prose line that starts with an area or a milestone
   and carries one of those words is taken as a malformed status line and `evidence-check` rejects it.

## `cuadrilla.json`

- `version` (1), `cuadrillaVersion`: the cuadrilla version the scripts were installed from.
- `areas`: upper case (`^[A-Z][A-Z0-9-]*$`), as in `<AREA> TASK <id>`. `baseBranch` (`main`): where tasks start and
  merge. `keepBranches`: the owner's branches that the clean checks do not count (exact names or a prefix with `*`).
- `language`: `es` or `en`, the language of `.coordinacion/` and of the markers the guards look for.
- `commands`: `check` (the one check: lint, types, tests, `evidence-check`, `skip-check`, the UI detector); `e2e` and
  `stress` (a command or `null`, which means pending H0, never green); `quietCheck` (replaces the built-in
  `quiet-check` if set); `cleanCheck` (an extra clean check run at close). `e2eTriggers`: path prefixes whose change
  runs the e2e before `task-done`.
- `closing`: `minGreenRuns` (30), `stressSuites` (1), `repeatTimes` (50), `maxRepeatIds` (10), `notRunExitCodes`
  ([129, 130, 143]), `seedPattern` (regular expression with a group for the stress seed), `forbiddenEnv` (variables
  that trim the tests: with a value, runs and the close refuse), `recordEnv`, `envFiles` ([".env"]: list every env
  file the project uses), `versions`, `quietPatterns` (extra process patterns that must not be running during the
  close).
- `repeat`: per runner (`go`, `js`, `node`, `playwright`), the command that repeats one test, with `{pkg}`, `{test}`,
  `{file}`, `{project}`, `{times}` and `{seed}`.
- `tests.expectedSkips`: test file to number of expected skips (`skip-check.mjs --print` prints it).
- `heartbeat`: `everyMinutes` (10), `staleMinutes` (20, also the deadline of every wait), `repeatMinutes` (30).
- `limits`: `reviewRounds` (3) and `attempts` (2) per task.
- `executors`: `allowed` (null or a list of executor ids) and `prefer` (type or role to executor id), see
  `method/dispatch.md`.

## Guards

All run as `node .coordinacion/scripts/<name>` from the main worktree unless said otherwise. Exit codes: 0 fine, 1
check failed, 2 usage or wrong state, 3 environment fault, 75 lock busy, 124 deadline ran out. A refusal ends with a
`next:` line that says what to do.

| Script | Does |
|---|---|
| `run.mjs check\|e2e\|stress` | Runs `commands.<kind>` and records it in the run memory |
| `runs.mjs status` · `explain --run <id> --reason "<r>"` | Shows the memory · explains an environment red |
| `repeat.mjs --id <id> [--seed <n>]` · `--pending --milestone <H> [--list]` | Repeats one test · what the milestone owes |
| `run-with-deadline.mjs [--lock <name> [--wait <s>]] <seconds> <command>` | Runs a command with a deadline and an optional lock (`check`, `e2e`, `merge`, `smoke`) |
| `task-close.mjs --task <t> --milestone <H> --branch <b> --title <t> [--dry-run]` | Lock, merge guard, merge, `task-done` (`task-merge.mjs` is its deprecated alias) |
| `task-done.mjs --task <t> [--sha <merge>] [--covered-by <task>]` | e2e if triggered, evidence, `DONE` line |
| `task-verify.mjs --branch <b> --base <sha>` | The branch has commits and a clean worktree |
| `open-milestone.mjs` · `close-milestone.mjs` · `reopen-milestone.mjs --milestone <H>` | `ABIERTO` · `CERRADO` · `REABIERTO` |
| `pendientes-check.mjs [--opening <H>] [--closing <H>] [--touching <base>...<b>]` | Pending entries that this step triggers |
| `quiet-check.mjs` | No foreign test or build process running |
| `evidence-check.mjs` | Part of the check: status lines with evidence, no code after a close, merges with `DONE` |
| `skip-check.mjs [--print]` · `clean-check.mjs [--allow <wt>]` | Skips, `.only`, retries · leftover worktrees and branches |
| `merge-check-guard.mjs` · `merge-lock-guard.mjs` · `hook.mjs` | Called by the hooks; the pre-commit hook also refuses a code commit on the base branch with no open milestone |
| `heartbeat.mjs` · `attention.mjs` · `executors.mjs` | See `method/dispatch.md` |

The run memory (`runs.jsonl`, the log of each red, the heartbeat state) lives in `<git common dir>/cuadrilla/`,
outside the tree and shared by all worktrees. The guards are friction and traceability, not a signature: the memory
can be edited by hand, and review watches for that. Known limits: a merge that changes the guards (`scripts/`,
`hooks/`, `cuadrilla.json`) needs a green check, but the base's counts (those paths are outside the code hash), so
that task's independent review is the defence; and no guard sees `--no-verify`, `cherry-pick`, `update-ref` or a push.
