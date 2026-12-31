# Command reference

Every script of `scripts/`, with its usage as in the header of the script, what it does, its exit codes and where it
runs. Scripts marked `.coordinacion/scripts/` are copied into each project by `install.mjs`, so they run without the
plugin; the ones marked `cuadrilla copy only` run from the clone or the plugin folder (`INSTALL_ONLY` in
`scripts/lib/install-plan.mjs`). Unless said otherwise, a refusal ends with a `next:` line on stderr.

Common exit codes: 0 done, 1 a check failed, 2 wrong usage or state, 3 environment fault (a command that exited 126 or
127), 75 a lock stayed busy or the machine is too loaded for a stress, 124 a deadline ran out. A script interrupted by a signal exits with its code (129, 130,
143) and records nothing.

`scripts/structure.test.mjs`, `scripts/examples.test.mjs` and the other `*.test.mjs` files are tests, not commands.

## adapter-install.mjs

```
node scripts/adapter-install.mjs --tool opencode|codex [--remove] [--dry-run] [--json]
```

Installs the adapter of opencode or Codex in the owner's home folder, from this clone: links `~/.agents/skills/cuadrilla`
(and removes the links of retired skills such as the old `stack-*`), writes the `cuadrilla-init` and `cuadrilla-siguiente` skills, and adds the opencode commands
`/cuadrilla-init` and `/cuadrilla-siguiente` or the Codex rules file `cuadrilla.rules`. A destination that exists and
is not ours is never touched. Run it once per machine and tool, and again after every update of the clone.
`--remove` deletes what is ours of that tool and still as this version writes it (an edited file is kept and named), and the skills, which both tools read, once the other tool no longer uses
them; the `impeccable` link stays.

Exit codes: 0 done, 1 some destination kept, 2 usage error.

Installed: cuadrilla copy only.

## archive.mjs

```
node .coordinacion/scripts/archive.mjs --before <YYYY-MM-DD> [--dry-run]
```

Moves the dated sections of `.coordinacion/decisiones.md` (`## YYYY-MM-DD …`) older than a date, whole and in order, to
`.coordinacion/archivo/decisiones-<YYYY-MM>.md`. The newest date in a section, heading or text, counts. Sections without
a date and the last one of the file stay; a `# ` heading ends a section. It does not commit.

Exit codes: 0 done, also with nothing to move; 2 usage or state.

Installed: `.coordinacion/scripts/`.

## attention.mjs

```
node .coordinacion/scripts/attention.mjs add --kind question|blocked --from <who> --text "<text>"
node .coordinacion/scripts/attention.mjs list
node .coordinacion/scripts/attention.mjs clear --index <n>
```

Keeps the owner's attention list in `.coordinacion/ATENCION.md` (machine state, in the main tree even from a worktree)
and sends a desktop notification on `add` (`CUADRILLA_NO_NOTIFY=1` turns it off). `list` numbers entries from 1;
`clear` removes one.

Exit codes: 0 ok, 2 wrong usage or state.

Installed: `.coordinacion/scripts/`.

## clean-check.mjs

```
node .coordinacion/scripts/clean-check.mjs [--allow <path>]...
```

Fails if worktrees or local branches remain that are not allowed: the base branch, the branches of `keepBranches` with
their worktrees, and the worktrees of `--allow`; also for a folder of `.cuadrilla/worktrees/` that is no worktree. It prints one finding per line, or `limpio`, and never deletes
anything.

Exit codes: 0 clean, 1 leftovers, 2 wrong usage or configuration.

Installed: `.coordinacion/scripts/`.

## close-milestone.mjs

```
node .coordinacion/scripts/close-milestone.mjs --milestone <H>
```

Closes a milestone: runs the closing gates and checks in order (clean, skipped tests, check, `closing.adverseClock`,
full e2e, stress up to `closing.minGreenRuns` greens (without stress, the check up to `closing.minGreenChecks`),
repetitions of pending tests, quiet check), records each run, and only if everything passes commits the v2 evidence and the `CERRADO` line of `estado.md`. A recorded e2e or stress is
reused instead of run again if it is green, clean, neither flaky nor suspect, of the configured command, on the exact
code of the close, not from before the opening and not cited by an earlier close of the same milestone (another
milestone's close does not count). With a stress to reuse, only the runs missing for the minimum are launched, maybe
none; the evidence lists the reused ids in `stress.reused`, and `stress.runs` counts those launched. The minimum counts
every clean green on that code, reusable or not; the reuse conditions only decide whether at least one run is needed.
Run it in the main tree, clean and on the base branch, with the milestone open.

With `closing.testOnly`, when no stress of the code of the close can be reused and only tests, or files of its `helpers`,
changed since the last green stress of an ancestor, its command repeats (`test-only`) the changed tests and the affected
ones, those that use a changed or deleted test or a changed helper, directly or through other tests and helpers, in place
of the stress; the evidence says `stress.reusedFrom` and `stress.testOnly` (`files`, `affected`). A red one stops the
close; one that exits with a `closing.notRunExitCodes` code is not recorded and the stress runs.

By the same comparison, a pending `js` or `playwright` test does not repeat when a green repetition on an ancestor would
settle it and only other tests changed since, with the same `repeat` templates; the evidence lists it in
`runs.reusedRepeats`, and `evidence-check.mjs` compares again. It repeats when other code changed, when the test or a
test or helper it is seen to use changed, or when the id is of `go` or `node`.

Who uses a file is searched by its name: `/<name>`, with or without extension, or the whole name alone in quotes, before a
quote, a backtick, `?` or `#`, in any file but markdown. A use written in another way is not seen, and then the test that
needed to repeat is taken as good: `import.meta.glob`, a path built with variables, a test that reads a whole folder, a
path in a comment without quotes (`@vitest-environment`), a platform suffix (`h.web.ts` imported as `./h`). A file used like
that must not be in `helpers`. A comment that names a file counts as a use, and only costs repeating more. The whole stress
runs, and everything repeats, when the chain reaches an `index.*` or a `package.json`: who imports the folder or the package
cannot be searched by name.

Exit codes: 0 done; 1 a check failed or something is left unsettled; 2 usage, configuration, wrong tree or branch,
milestone not open or already closed, or forbidden variables; the signal code if a run was interrupted or exited with
a `closing.notRunExitCodes` code (nothing is recorded); 3 environment fault (126 or 127; nothing is recorded).

Installed: `.coordinacion/scripts/`.

## doctor.mjs

```
node scripts/doctor.mjs --project <dir> [--json]
```

Checks that this machine and a project are ready: Node, git, `cuadrilla.json`, the installed version, hooks, guards
edited by hand, the executor registry (each opencode executor with its worker prefix, each claude executor with its
denials), `hc`, the opencode and Codex adapters, folder trust and `--no-ff`. It reads only and never writes. Each
result is `ok`, `warn` or `fail`; anything not `ok` has a `next:` line.

Exit codes: 0 no `fail`, 1 some `fail`, 2 usage error.

Installed: cuadrilla copy only.

## evidence-check.mjs

```
node .coordinacion/scripts/evidence-check.mjs
```

Rejects a `DONE`, `CERRADO`, `ABIERTO` or `REABIERTO` line of `estado.md` without versioned evidence and the commit of
the script that writes it, code after a closing, and a red run on the code of a current closing. It is hooked into the
project's check. It prints `evidencias: N líneas comprobadas` when it passes. It needs the whole history: in CI, check
out with `fetch-depth: 0`.

Exit codes: 0 ok, 1 an error per line (also an invalid configuration, or a marker missing or repeated), 2 a shallow
clone.

Installed: `.coordinacion/scripts/`.

## executors.mjs

```
node .coordinacion/scripts/executors.mjs detect [--dry-run]
node .coordinacion/scripts/executors.mjs list [--json]
node .coordinacion/scripts/executors.mjs pick --role <role> --level <level> --type <type> --milestone <H> [--task <t>]
    [--implemented-by <id>/<model>] [--brief <absolute path>] [--override "<reason>"] [--json]
node .coordinacion/scripts/executors.mjs record --milestone <H> --task <t> --role <role> --executor <id> --model <m>
    --level <n> --type <type> [--of <id>] [--status open|green|red|env-fault] [--first-try true|false]
    [--findings high=N,medium=N,low=N] [--causes <c>,<c>] [--rounds N] [--minutes N] [--cost-usd N]
    [--reason "<text>"] [--branch <branch>] [--worktree <absolute path>]
node .coordinacion/scripts/executors.mjs probe [--executor <id>] [--json]
node .coordinacion/scripts/executors.mjs command --executor <id> --level <n> --brief <absolute path>
```

The executor registry (`executors.json` in `CUADRILLA_CONFIG_DIR`, `$XDG_CONFIG_HOME/cuadrilla` or
`~/.config/cuadrilla`) and the computed dispatch. `detect` creates and updates the registry; `list` shows it; `pick`
chooses an executor and model for a role, level and type and prints the filled command; `record` writes the
assignment to `.coordinacion/asignaciones.jsonl` in the main tree; `probe` checks each executor without calling a
model (binary, version, command shape, listed models, resolved worker permissions) and records the result; `command`
fills the command of an executor chosen otherwise. `record` refuses (2) a reviewer's `--status green|red` without its
`--findings` and `--rounds` (the times a reviewer looked at it, without the fixes you confirmed yourself), or without `--causes` when a finding is high or medium (`logic`, `tests`, `docs`, `plan`,
`security`, `ui`, `duplication`, `conventions`, `other`). For an opencode executor, `pick --brief` and `command` also write
the worker's permissions file into `.coordinacion/encargos/`.

Exit codes: 0 ok, 1 the policy refuses, nothing fits, a probe failed or `detect` wrote nothing, 2 usage or state error.

Installed: `.coordinacion/scripts/`.

## heartbeat.mjs

```
node .coordinacion/scripts/heartbeat.mjs (--hc <terminal> | --herdr <agent> | --exit-on-stale --as <name>)...
    [--branch <branch>]... [--once]
```

A heartbeat that costs no tokens: it reports task branches that stopped (no commits for `heartbeat.staleMinutes`) and
the state of the Herdr terminals labelled `cuadrilla.task` (`working`, `waiting-permission`, `stalled`, `zombie`).
Targets can be repeated and combined; `--as` is required with `--exit-on-stale` and valid only with it. It never
touches the repository. An escalation left unattended for `heartbeat.repeatMinutes` goes to `ATENCION.md`.

Exit codes: 0 done or nothing stopped, 1 with `--exit-on-stale` and stopped branches, 2 usage or wrong state.

Installed: `.coordinacion/scripts/`.

## hook.mjs

```
node .coordinacion/scripts/hook.mjs pre-commit|pre-merge-commit
```

The dispatcher of the git hooks. `pre-merge-commit` runs the merge lock guard and then the merge check guard on the
index. `pre-commit` runs the merge lock guard, the merge check guard when a merge is being finished, and, in the main
tree on the base branch, refuses a commit that changes code while no milestone is open (the installer's own commit is
exempt). Without `.coordinacion/cuadrilla.json` it exits 0.

Exit codes: 0 the commit goes on, 1 refused, 2 usage or error.

Installed: `.coordinacion/scripts/`.

## install.mjs

```
node scripts/install.mjs --project <dir> [--update] [--dry-run] [--json] [--skip-hooks] [--opencode [--ui]] [--language es|en]
```

Installs cuadrilla into a project or updates it: copies the guards to `.coordinacion/scripts/`, installs and links the
hooks, adds the machine-state files to `.gitignore`, copies the templates of a new setup (`--language` picks Spanish or
English; new setups only) or adds only the missing keys of `cuadrilla.json`, adds the method block to `AGENTS.md`,
with `--opencode` adds `$schema` (and with `--ui` the Playwright MCP server) to `opencode.json`, writes
`cuadrilla-lock.json` and sets `branch.<base>.mergeoptions` to `--no-ff`. A file edited by hand is kept and reported.
Nothing is committed. `--update` refuses while a milestone is open or the main tree is off its base branch.

Exit codes: 0 done, 1 done but some files were kept (edited by hand, or an opencode file it cannot edit), 2 refused or
usage error.

Installed: cuadrilla copy only.

## measure.mjs

```
node .coordinacion/scripts/measure.mjs (--milestone <H> | --since <date> [--until <date>])
    [--sources claude,opencode] [--claude-dir <dir>] [--opencode-db <file>] [--prices <file>] [--json]
```

Reports what a milestone or a date window cost, from the session logs of the tools: API-equivalent dollars, tokens and
hours per role and per executor and model. Sessions are attributed through the `worktree` of the assignments; the logs
of subagents count under the role `subagent`. A model without price data is `unpriced` and makes the totals partial; a
price of 0 (free models) counts as $0. It also gives the minutes of each kind of validation, who ran it and the time
waiting for locks, from the run memory, and how many reviews sent a task back, their rounds and the causes of
their high and medium findings, and per role the context of its sessions at its fullest (median and largest). It reads only. `--help` prints the usage and exits 0.

Exit codes: 0 ok, 2 usage, not a git repository or milestone never opened, 3 every requested source failed for the
environment.

Installed: `.coordinacion/scripts/`.

## merge-check-guard.mjs

```
node .coordinacion/scripts/merge-check-guard.mjs --branch <branch> | --index
```

A task merges into the base branch only if there is a green, clean `check` with the configured command on the code the
merge will leave. `--branch` is used by `task-close` inside the `merge` lock; `--index` by the `pre-merge-commit` hook.
A change to the guards, the hooks or the check command needs a green check even when it touches no other code.
With `commands.checkTask`, a green `check-task` of that command on the merged code also counts, unless a full check is
due: no green `check` on an ancestor of the base, `closing.fullCheckEvery` (8) first-parent merges since the last one
(a batch adds its own), code in the base outside a merge since it, or an unexplained red `check` on its first-parent line
that no green containing it (or later one of the same commit) has lifted.

Exit codes: 0 ok or not applicable, 1 no green check or a conflict, 2 usage or error.

Installed: `.coordinacion/scripts/`.

## merge-lock-guard.mjs

```
node .coordinacion/scripts/merge-lock-guard.mjs
```

Refuses a commit on the base branch of the main tree while another process holds the `merge` lock. Commits on task
branches and in linked worktrees are never refused, and it lets through whoever descends from the lock's owner.

Exit codes: 0 lets the commit through, 1 refuses.

Installed: `.coordinacion/scripts/`.

## open-milestone.mjs

```
node .coordinacion/scripts/open-milestone.mjs --milestone <H> [--min-green <n>]
```

Writes the `<H> ABIERTO` line of `estado.md` with its evidence in its own commit; from then on the strict closing rules
apply. It first runs `pendientes-check --opening <H>`. `--min-green` raises, for this milestone only, the greens its
close needs. Run it in the main tree, clean and on the base branch, before
creating the task branches.

Exit codes: 0 done, 1 code after a current closing or milestone lines out of the order of their commits, 2 usage,
configuration, tree, branch or milestone state.

Installed: `.coordinacion/scripts/`.

## pendientes-check.mjs

```
node .coordinacion/scripts/pendientes-check.mjs [--opening <H>] [--closing <H>] [--touching <base>...<branch>] [--dir <dir>]
```

Fails on expired entries of `pendientes.md`: one naming a milestone already closed, or whose trigger is the opening of
a milestone already opened. `--opening` treats the milestone as about to open, `--closing` as about to close;
`--touching` only reports the entries whose trigger touches the diff (exit 0), for the coordinator before each review.
`--dir` is the folder of the state files (default `.coordinacion`).

Exit codes: 0 ok, 1 findings, 2 usage or missing files.

Installed: `.coordinacion/scripts/`.

## quiet-check.mjs

```
node .coordinacion/scripts/quiet-check.mjs
```

Checks that nobody else is working: no tests, builds or guards of another worktree while a milestone close runs.
`close-milestone` runs it before the runs and right after; `commands.quietCheck` replaces it. Takes no arguments.

Exit codes: 0 quiet, 1 work in progress, 2 invalid configuration.

Installed: `.coordinacion/scripts/`.

## reopen-milestone.mjs

```
node .coordinacion/scripts/reopen-milestone.mjs --milestone <H>
```

Reopens a closed milestone: writes the `<H> REABIERTO` line with its evidence (the code that entered after the close
and the unexplained reds) in its own commit. Run it in the main tree, clean and on the base branch.

Exit codes: 0 done, 1 nothing to reopen or milestone lines out of the order of their commits, 2 usage, configuration,
tree, branch or milestone state.

Installed: `.coordinacion/scripts/`.

## repeat.mjs

```
node .coordinacion/scripts/repeat.mjs --id <id> [--times <n>] [--seed <n>] [--command "<command>"]
node .coordinacion/scripts/repeat.mjs --pending --milestone <H> [--list]
```

Repeats a test N times, or the tests a milestone still owes, and records it as a repetition in the run memory. A red is
settled only by a green repetition on the closing code (with `closing.repeatLoad` for `js` and `playwright` ids), or on
an ancestor when `closing.testOnly` shows that only other tests changed since (see `close-milestone.mjs`). The
command comes from the `repeat.<runner>` template of `cuadrilla.json`; `--command` is accepted only when the runner
has no template. `--seed` fills `{seed}`; `--list` with `--pending` only lists.

Exit codes: 0 done, 1 the repetition failed, did not count (the code changed while it ran) or something is pending, 2
usage, configuration, forbidden variables, dirty tree or wrong state, 3 environment fault, the signal code if
interrupted.

Installed: `.coordinacion/scripts/`.

## run-with-deadline.mjs

```
node .coordinacion/scripts/run-with-deadline.mjs [--lock <name> [--wait <seconds>]] <seconds> <command> [args...]
```

Runs a command with a hard deadline, in its own process group and without stdin; when the deadline expires the whole
group is killed. With `--lock` a lock shared by the worktrees of the repository is taken (`--wait` polls a busy lock
instead of exiting 75). On macOS it keeps the machine awake. It always prints `duration:` on stderr.

Exit codes: the child's (or 128 plus the signal), 124 the deadline expired, 75 the lock is busy or the wait ran out, 2
wrong usage, 127 the command could not be launched.

Installed: `.coordinacion/scripts/`.

## run.mjs

```
node .coordinacion/scripts/run.mjs check|check-task|e2e|e2e-task|stress
```

Runs a command of `cuadrilla.json` (`commands.<type>`; `e2e-task` expands `commands.e2eTask` for the merge that is
HEAD; `check-task` fills `{base}` of `commands.checkTask` with the merge base of `baseBranch` and HEAD, and is red
without a `scope: docs|partial|full` line in its output, the last one counting, or with `docs` while code changed) and records it in the run memory with the code it ran on. It refuses an unknown type, a command set to null and
the variables of `closing.forbiddenEnv`. A green with a flaky test is recorded as red; a green more than 3 times slower
than the median of the last 5 is recorded as `suspect`. A `stress` needs a load per core of at most
`closing.maxLoad`, waiting up to 5 minutes for it. Each record keeps the script and role that asked for
it (`CUADRILLA_ROLE`), the load before and after and the seconds waiting for a lock.

Exit codes: 0 green; 1 red; 2 usage, configuration or forbidden variables (`e2e-task` outside a merge); 3 environment
fault (126 or 127, not recorded); 75 the machine is busy (`stress`, not run); the signal code or a `closing.notRunExitCodes` code if interrupted (not recorded).

Installed: `.coordinacion/scripts/`.

## runs.mjs

```
node .coordinacion/scripts/runs.mjs status
node .coordinacion/scripts/runs.mjs explain --run <id> --reason <text>
```

Queries and annotates the run memory. `status` shows the current code, its greens and the unexplained reds; `explain`
adds a note to a red, valid only for an environment fault, a test that no longer exists or an abandoned branch.

Exit codes: 0 done, 2 usage or wrong state.

Installed: `.coordinacion/scripts/`.

## skip-check.mjs

```
node .coordinacion/scripts/skip-check.mjs [--print]
```

A static scan of the test files: any `.only` fails, skips are compared with `tests.expectedSkips`, and retries enabled
in a Vitest or Playwright configuration or per test fail. It knows JS/TS, Go (`t.Skip`) and Rust (`#[ignore]`);
`tests.skipPatterns` adds any other language. When it recognizes no test file it warns on stderr and does not fail. With `--print` it prints the current map (path to skips) as
JSON, ready for `tests.expectedSkips`. It changes nothing.

Exit codes: 0 everything matches, 1 a check failed, 2 usage or wrong state.

Installed: `.coordinacion/scripts/`.

## task-batch.mjs

```
node .coordinacion/scripts/task-batch.mjs --milestone H2 --task "BACKEND TASK B9" --branch <branch> --title "<title>"
    --task … --branch … --title … [--dry-run]
```

Closes 2 to 5 reviewed tasks together, under the `merge` lock. In a temporary worktree (`.cuadrilla/worktrees/task-batch`)
it merges the branches in the given order, each with its own `--no-ff` merge, and runs `commands.worktreeSetup` (required),
one `commands.check` (`commands.checkTask` while no full check is due) and, if any task touches `e2eTriggers`, one `commands.e2eTask` for the whole batch; a green already
recorded on that code is reused. Only with everything green does the base branch move, straight to the last merge. Then it
removes the task worktrees and branches and runs `task-done` for each task. `--dry-run` checks the arguments and the state
and writes nothing. Environment: the same variables as `task-close`.

Exit codes: 0 done; 1 a conflict, a red (nothing is merged), the base moved, or a `task-done` check failed; 2 usage or wrong
state; 3 environment fault; 75 the merge lock stayed busy; otherwise the code of an interrupted run or of `task-done`.

Installed: `.coordinacion/scripts/`.

## task-close.mjs

```
node .coordinacion/scripts/task-close.mjs --task "BACKEND TASK B9" --milestone H2 --branch <branch> --title "<title>" [--dry-run]
```

Closes a reviewed task in one command, under the `merge` lock: preflight, merge check guard, `git merge --no-ff` with
the subject `task-done` expects, removal of the task worktree and branch, and `task-done`. If the lock is busy it
waits up to `TASK_CLOSE_LOCK_WAIT_SECONDS` (3600). A conflict is aborted without touching anything. `--dry-run` prints
the steps and writes nothing.

Exit codes: 0 done; 1 no green check, conflict or a `task-done` check failed; 2 usage or wrong state; 75 the merge
lock stayed busy; otherwise the code of `task-done`.

Installed: `.coordinacion/scripts/`.

## task-done.mjs

```
node .coordinacion/scripts/task-done.mjs --task "BACKEND TASK B9" [--sha <merge> [--batch <base>..<tip>]] [--covered-by "<other task>"]
```

Right after the merge, in the main tree on the base branch, writes the evidence and the `<task> DONE` line of
`estado.md` in its own commit. If the task touches `e2eTriggers` paths it first runs `commands.e2eTask`. `--sha`
records an earlier merge that was left without `DONE`; with `--batch`, one that entered with `task-batch`, whose e2e is the
batch's; `--covered-by` records a task whose red e2e was fixed by a later
task that already has its `DONE`.

Exit codes: 0 done; 1 a check failed, or the e2e to reuse is missing, or the other task has no later `DONE`; 2 usage,
configuration, a branch that is not the base, forbidden variables, wrong or dirty tree, or HEAD (or `--sha`) is not the
merge; 3 environment fault (the e2e exited 126 or 127; nothing is written); the e2e's code if interrupted.

Installed: `.coordinacion/scripts/`.

## task-merge.mjs

```
node .coordinacion/scripts/task-merge.mjs --task "BACKEND TASK B9" --milestone H2 --branch <branch> --title "<title>" [--dry-run]
```

Deprecated alias of `task-close.mjs`, kept for one release cycle: same arguments; it warns on stderr and delegates.

Exit codes: those of `task-close.mjs`.

Installed: `.coordinacion/scripts/`.

## task-open.mjs

```
node .coordinacion/scripts/task-open.mjs --branch <branch> [--base <ref>]
```

Creates a branch (from `baseBranch`, or `--base`) and its worktree in `.cuadrilla/worktrees/` of the main tree, whatever
tree it runs from (the slashes of the branch become dashes); an existing branch is checked out as it is. The folder
ignores itself, so the main tree stays clean. Then it runs `commands.worktreeSetup` there, if set. The last line of
stdout is the path.

Exit codes: 0 done, 1 `commands.worktreeSetup` failed (the worktree stays), 2 usage, configuration or state.

Installed: `.coordinacion/scripts/`.

## task-verify.mjs

```
node .coordinacion/scripts/task-verify.mjs --branch <branch> --base <sha> [--quick]
```

The check of a session's `DONE` message, done in git: the branch exists, has commits over `<base>`, has a non-empty diff
against `<base>`, and its worktree (if any) is clean. Problems are listed on stderr. When there are none, `notice:` lines on
stdout say what a reviewer must judge, without changing the exit code: files that conflict with `baseBranch` (git 2.38 or
newer), changed configuration of linters, types or tests (also `cuadrilla.json`), new lines that silence a rule, and Markdown lines that name by its
whole path a file the branch removes or renames (changelogs, past records and files of the root folder apart; the first 200
files). Rules
inside `package.json`, `pyproject.toml` or `Cargo.toml` are not seen.

`--quick` is for a quick change, which the lead writes without a plan: it also fails when a changed file belongs to login and
sessions, permissions, security, money, the data schema, a contract, environment files, dependencies (lockfiles and
build files, not `package.json`), CI, the
configuration of a check or the guards. It looks at the whole branch since `baseBranch`, and goes by the words of each path (documents apart), so a sensitive file with another
name gets through: the lead and the reviewer still judge it.

Exit codes: 0 ok, 1 something is missing or, with `--quick`, sensitive, 2 wrong usage.

Installed: `.coordinacion/scripts/`.

## uninstall.mjs

```
node scripts/uninstall.mjs --project <dir> [--dry-run] [--json]
```

Takes cuadrilla out of a project: the reverse of `install.mjs`, on the main tree, on its base branch, clean and with no
milestone open. It deletes the scripts and hooks that are still exactly as installed, `cuadrilla.json` and the lock; takes
the cuadrilla line out of the project's own hooks, the method block out of `AGENTS.md` and the entries with nothing left on
disk out of `.gitignore`; and unsets `core.hooksPath` and `mergeoptions` when they are cuadrilla's. It keeps, and names,
the records of `.coordinacion/`, the state of the machine and whatever was edited by hand, and warns about each line of
the project that still calls a deleted script. It deletes only files that git can bring back, or a hook with nothing but
the cuadrilla line. It refuses
while a hook, husky or lefthook calls cuadrilla's scripts in a way the installer did not write (every commit could fail),
or `.coordinacion/hooks/` holds other hooks of the project. Nothing is committed.

Exit codes: 0 done, 1 done but something of cuadrilla was kept because it was edited, 2 refused or usage error.

Installed: cuadrilla copy only.

## version.mjs

```
node scripts/version.mjs
node scripts/version.mjs set <semver>
```

Keeps `package.json`, `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` on one version. Without
arguments it prints the version; `set` writes it into all three.

Exit codes: 0 done, 1 the manifests differ, 2 wrong usage or an invalid version.

Installed: cuadrilla copy only.
