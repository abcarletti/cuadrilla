# Changelog

## 1.11.0

### What changes for you

- **A red clock costs minutes, not hours.** The close runs `closing.adverseClock` right after the check, before the e2e, the
  stress and the repeats.
- **A fix that only touches tests repeats only those tests.** With `closing.testOnly`, a pending `js` or `playwright` test keeps
  the green repeat it has on an earlier commit when only other tests changed since. Any other change makes it repeat as before:
  product code, a lockfile, a configuration, the `repeat` templates, the test itself, or a test or helper it uses, directly or
  through others. Seed, load and times are asked of it all the same, and `go` and `node` tests always repeat on the code of the
  close.
- **Test helpers no longer force the whole stress** (`closing.testOnly.helpers`, optional, empty by default). A changed helper is
  followed to the tests that use it, also through other helpers and tests, and those run with the changed ones. It still blocks
  when other code names it, when it is deleted or unused, and when the chain reaches an `index.*` or a `package.json`. Users are searched by the name of the file: do not list
  as a helper what is read by `import.meta.glob`, a path built with variables or a whole folder, because that use is not seen.
- With `closing.testOnly`, a test that uses a changed or deleted test now runs too, with or without `helpers`.

### In the evidence

- A close writes `redRules: 4`, `runs.reusedRepeats` and `stress.testOnly.affected`, and `evidence-check` recomputes them
  and refuses a list that leaves out a reused repeat. Earlier closes are judged by the rules they were written under, also if
  the project adds `helpers` later.

## 1.10.0

### What changes for you

- **Quick changes.** Ask for something small and the lead writes it itself, with no plan and no worker session, test first and
  with an independent review before the merge. What decides is whether it is understood, contained and could be resumed from the
  request and `git diff`, not its number of files. With no milestone open, the lead opens the next one early and the change is
  its first task, so the last close stays true. `task-verify.mjs --quick` refuses a branch that touches login, permissions,
  security, money, the schema, a contract, lockfiles and build files, CI or the guards; it goes by the words of each path, so it does not see
  a sensitive file with another name.
- **Fewer reviewer sessions.** When a review found nothing high and is not of design or security, the lead confirms the fixes
  itself: it reads the fix commits and sees a test fail without each one. `--rounds` counts the times a reviewer looked at the task.
- **Your words reach the reviewer.** Each task of a plan quotes what you or the spec asked for, word for word, and the review gives
  a verdict per requirement.
- **What worked keeps working.** A task names the existing commands, endpoints or screens that share the code it changes, and each
  keeps a test of its previous behaviour.

The first idea and the third come from Organic Driven Development, of [Gentle-AI](https://github.com/Gentleman-Programming/gentle-ai).

## 1.9.0

### What changes for you

- **Fewer tasks sent back.** The worker looks for the two usual causes before `DONE`: it breaks each condition it added to
  see a test fail, and searches for the text its change made false. The reviewer tries one the report does not name.
- **The project learns from its reviews.** Each review records what its high and medium findings are about
  (`executors.mjs record --causes`), `measure.mjs` counts them, and before the close the mistakes that repeat become rules,
  at most 10, in the project's `AGENTS.md`.
- **Plans settle what reviews used to find.** Each task of a plan names the conditions to test with their result and what
  must not happen, the docs it makes false, an example to imitate and the tasks it depends on; the plan review checks it.
  Tasks with no dependency and no common files run at the same time.
- **cuadrilla can be uninstalled.** `uninstall.mjs --project <dir>` takes out of a project what the installer put in and is
  still as installed, keeps your records and what you edited, and names the commands of the project that still call its
  scripts. `adapter-install.mjs --tool <t> --remove` does the same in the home folder. Both refuse or tell you
  rather than delete an edit.
- **Weaker rules do not go unseen.** `task-verify.mjs` prints a `notice:` for each changed configuration of linters, types
  or tests and each new suppression, for each document line that names a file the branch removed, and for conflicts with the
  base branch, so all is solved before the review. Notices never fail. It does not see rules inside `package.json`,
  `pyproject.toml` or `Cargo.toml`.
- **Claude Code workers cannot use `--no-verify`, `git -C <dir> push` or `rm -fr`**, nor opencode ones `--no-verify`. The denials are in the launch command:
  `doctor` warns until you run `executors.mjs detect`. A command you changed by hand keeps yours: add them to it.
- **The installer links a hook that only names `hook.mjs` in a comment.** It and `doctor` took it for linked, and
  the merge guard did not run.
- **`measure.mjs` shows how full the context of each role gets**, to tell whether tasks are too big.
- **`measure.mjs` counts the reviews recorded with only `--rounds`.** It left them out silently; now it also says how many
  have no result at all. `record` refuses a finished review without its findings, causes and rounds.

## 1.8.0

### What changes for you

- **A close whose changes are tests only need not repeat the stress** (`closing.testOnly`, off by default). When the last
  stress of `commands.stress` on an ancestor is green and only test files changed since, the close runs
  `closing.testOnly.command` on those files instead (kind `test-only`) and the evidence names the stress in
  `stress.reusedFrom` and the run in `stress.testOnly`. `evidence-check` recomputes the diff. It only applies when one
  stress reaches the minimum of greens, and a green stress of the very code of the close still comes first.
- **The check of what a task affects can let its merge in** (`commands.checkTask`, off by default). `run.mjs check-task`
  records it with the `scope:` its output says; the merge guard and `task-batch` accept it until
  `closing.fullCheckEvery` (8) merges have entered since the last full check on an ancestor of the base, and the `DONE`
  evidence says which check it was (`check.kind`, `check.scope`). Closes still count only `check` and `stress`. A full
  check is also due after code entered the base outside a merge, or after an unexplained red `check` on the first-parent
  line of the base that no green containing it has lifted, or of the very code being merged. A `scope: docs` with code changed is red.
- A reopened milestone closing the same code runs its stress again. `{files}` next to a quote or inside a quoted string is now refused in
  `commands.e2eTask` and `closing.testOnly.command`. The merge guard says when a merge changes `closing.fullCheckEvery`
  or `closing.testOnly`, and a submodule that moves counts as changed even when git is told to ignore it. A `suspect` run
  is compared only with greens of its own `scope`.

## 1.7.0

### What changes for you

- **A close does not repeat a stress its code already has.** A green recorded stress counts under the same rules as the
  e2e: clean, neither flaky nor suspect, of `commands.stress`, on the exact code of the close, not from before the opening
  and not cited by an earlier close of the same milestone. Then the close launches only the runs missing for the minimum,
  maybe none, so two milestones closed on the same code, both open when it ran, or a `run.mjs stress` made before the close, cost one stress.
  With nothing to reuse it still runs at least one, and a reopened milestone runs its own again.
- The evidence cites reused and new runs in `stress.runIds` and names the reused ones in `reused`; `stress.runs` counts
  the runs of that close, which may be 0.
- `evidence-check` refuses a close with stress whose `stress.runIds` is empty.

## 1.6.1

- A task id used in an earlier milestone can be used again. `task-batch` merged such a batch and then `task-done` refused
  its `DONE`; worse, `evidence-check` and `close-milestone` took the `DONE` of the old milestone for the new task, so a
  missing one went unseen. Each `DONE` now counts only for the milestone its merge names.
- A `covered-by` line keeps looking at the `DONE` that covered it when a later milestone repeats that id.

## 1.6.0

### What changes for you

- **Reviewed tasks merge in batches.** The new `task-batch.mjs` closes 2 to 5 tasks with one check and one
  `commands.e2eTask` instead of one of each per task. They run in a temporary worktree on the code of all the merges, and
  the base branch moves only if everything is green, so it never holds a state nobody checked. Each task keeps its own
  review, its own `merge:` commit and its own `DONE`; the evidence of its e2e says `scope: "batch"` with the range it
  covers, and `evidence-check` verifies it. A red merges nothing: send the task at fault back and rerun with the rest.
- **It needs `commands.worktreeSetup`**, the command that installs the dependencies in a new worktree (`"true"` if there is
  nothing to install). Without it, `task-batch` refuses and tasks close one by one as before.
- A worker whose brief says `batch` runs the lint, types and tests of what it touched and leaves the full check to the
  batch.
- `evidence-check` asks for the `DONE` of the task merges that are already in the base branch, not of the ones a batch is
  still checking.

## 1.5.0

### What changes for you

- **Worktrees live inside the project.** The new `task-open.mjs --branch <branch>` creates them in
  `.cuadrilla/worktrees/`, never next to the project, and runs `commands.worktreeSetup` (new, `null`) to install what
  they need. `.cuadrilla/` also holds reports and screenshots (`reports/`), ignores itself and enters `.gitignore` with
  the update. Linters, test runners, bundlers and `.dockerignore` that do not read `.gitignore` must skip it: that is
  code, so it goes in the first task of the next milestone. `doctor` warns about the old `../<project>-worktrees/`
  folder and about a `.dockerignore` without `.cuadrilla`.
- **Shorter closes without stress.** They ask for `closing.minGreenChecks` greens (new, 3) instead of
  `closing.minGreenRuns` (30), which now rules only when there is a stress. `open-milestone --min-green <n>` raises
  either one for a single milestone, so the default can be low and a milestone about concurrency can ask for more.
  Closes written before keep their rules (`greenRules: 3` marks the new ones).
- **No stress on a busy machine.** `run.mjs stress`, and the close before its first stress, wait up to 5 minutes for a
  load per core of at most `closing.maxLoad` (new, 2; `null` ignores it) and refuse if it does not go down.
- **`evidence-check` reads git in batches.** It runs inside every check of the project; with 479 status lines it went from
  about a minute to under three seconds, with the same rules and the same answers.
- **No repeated checks.** The lead no longer runs the check again right after a close that has just run it, nor merges
  the base and checks when the merged code already has its green; the reviewer does not repeat a `run.mjs check` that `runs.mjs status` shows green.
- **Less to read.** Each role reads its own part of `.coordinacion/`; nobody reads the folder whole. The new
  `archive.mjs --before <date>` moves old decisions to `archivo/`, by month and word for word (what has a newer date
  inside stays), and `doctor` warns about
  files over 100 KB.
- **You can see where the time goes.** Each run records who asked for it, the machine load and the time waiting for a
  lock; `executors.mjs record --rounds N` keeps the review rounds; `measure.mjs` adds them up.
- `/cuadrilla:siguiente` runs only when you type it. «Jefe, vamos con lo siguiente» still works, through the
  `cuadrilla` skill, and the plugin adds less to the context of every session.
- Fixes in the method: a task's sessions stay open until it merges (they were closed before the review rounds that
  need them), the auditor is told where to find the plan, which is deleted before the close, and the root of the
  checkout is found also through a symbolic link.
- The Codex template lets a worker write in `.cuadrilla/reports/`. A registry you already have keeps its command: add
  `--add-dir '{main}/.cuadrilla/reports'` to it.

## 1.4.0

### What changes for you

- **Light tasks get a light cycle.** In any milestone, a `light` task of type `mecanica` or `docs` gets a short plan
  entry (files, command, expected output) and is left out of the plan review, which only checks its `level` and
  `type`. A task touching disk, configuration, session, permissions or user data is never `light`. Every task is
  planned and reviewed before the opening: no plan or plan review per task in the middle of a milestone.
- **Low findings never open a review round.** They are fixed if the task goes back anyway for a high or medium;
  otherwise the lead notes them in `pendientes.md` at the close, in one commit, or drops them.
- **One reviewer for small UI tasks** (no new screen, component or layout) is now the default.
- **Fewer state commits.** The lead's notes in `estado.md` go in at the opening and the close, not one commit per
  step; the status lines written by the scripts keep their own commits.
- Only the method and the briefs change: no guard, template or script. Updating the plugin is enough, also with a
  milestone open; `init --update` can wait for the next close.

## 1.3.0

### What changes for you

- **The minimum of greens holds without stress.** `close-milestone` used to ask for `closing.minGreenRuns` only when
  `commands.stress` was set, so a project without stress closed with one or two greens. Now, without stress, it runs
  the check again until the minimum (counting the greens already recorded on the code of the close). A close can take
  longer: lower `closing.minGreenRuns` if 30 checks are too many for the project. Closes written before keep their
  rules (`greenRules: 2` marks the new ones).
- **`false` means «does not apply».** `commands.e2e` or `commands.stress` set to `false` (with the reason in
  `decisiones.md`) runs nothing and is not noted as pending: the `CERRADO` line carries no «pendiente de H0» for it and
  the evidence says `{ notApplicable: true }`. `null` still means pending of H0. `e2e: false` with an `e2eTask` is
  refused.

## 1.2.0

### What changes for you

- **`skip-check` knows Rust and any other language.** It counts `#[ignore]` (also `#[ignore = "…"]` and behind
  `cfg_attr`) in every `.rs`. `tests.skipPatterns` in `cuadrilla.json` (`[{ files, skip, only? }]`, regular
  expressions) teaches it the tests of any other language. Before, a Rust project listed no test file and passed
  without watching anything; now, when it recognizes no test file, it says so on every run.
- **`evidence-check` refuses a shallow clone** with exit 2 and how to fix it (`git fetch --unshallow`, or
  `fetch-depth: 0` in `actions/checkout`), instead of failing on missing history. The setup now asks for it in CI.

## 1.1.0

### What changes for you

- **No technology-specific skills.** The `stack-go`, `stack-expo-rn`, `stack-nextjs` and `stack-nestjs` skills are
  gone: the method says how to work, not which technology to use, and current models know each stack's idioms. The
  general practices they shared (formatter and linter as errors, logic apart from UI and I/O, errors as values, edge
  cases tested, pinned versions) now live in `method/work.md`; what is specific to a project goes in its `AGENTS.md`.
  The `AGENTS.md` templates lose the «Stack de cuadrilla» section; an existing project can delete it.
- **`adapter-install.mjs` removes the old `stack-*` links** it made in `~/.agents/skills` (`-` in its output) and
  leaves alone any link with those names that does not point at a cuadrilla copy.

## 1.0.0

### What changes for you

- **opencode and Codex adapters.** `node scripts/adapter-install.mjs --tool opencode|codex` installs the method as Agent
  Skills in `~/.agents/skills`, the `cuadrilla-init` and `cuadrilla-siguiente` skills, the opencode commands or the
  Codex rules file, and refreshes its own links after an update. `install.mjs --opencode [--ui]` adds the project's
  `opencode.json` and the method block of `AGENTS.md`, which the close guards accept as installer output. opencode is
  `experimental` (adapter installed and probed; the real trial is pending an opencode upgrade), Codex `experimental`
  (from its docs, not run).
- **Workers' permissions travel in their command.** opencode workers run with `OPENCODE_DISABLE_PROJECT_CONFIG=1` and
  the worker config in `OPENCODE_CONFIG_CONTENT` (deny everything if the file is missing); Codex workers with the
  cuadrilla rules. Deny lists are prefix-based best effort, not a sandbox.
- **`executors.mjs probe`** checks a tool's resolved permissions against the worker's guarantees; `pick` skips an
  executor whose probe failed or is stale.
- **`measure.mjs`** reports API-equivalent dollars, tokens, wall hours and Copilot prompts per role, executor and model,
  from the Claude Code logs and the opencode database, crossed with `asignaciones.jsonl`. The milestone close asks for
  its summary in `estado.md`.
- **Screen tests repeated under load** (`closing.repeatLoad`) and an **adverse clock** at the close
  (`closing.adverseClock`), both recorded in the close evidence.
- **English templates.** `install.mjs --language es|en` (new setups only) copies `templates/en/`, and the stack skills
  are in English. The marker of `estado.md` and its heading now follow `language`: with `language: "en"` they are
  `<!-- evidence required from here -->` and `## Where to continue`. A project already set to `en` over the Spanish
  templates must change those two lines, or `evidence-check`, `task-done` and `--update` refuse. Spanish projects
  change nothing.
- **Minimal example.** `examples/minimal-project` and a test that walks it from install to a closed milestone.
- **`docs/reference/cli.md`** documents every script's flags and exit codes.

### Known limits

- --add-dir '<main>/.git' lets a Codex worker write .git/config and .git/hooks, so it can switch off the hook
  guards; the merge guards in task-close and the review still apply.
- The Codex rules live in the Codex user layer: they also block git push, rm -rf, sudo and the Docker prunes in every
  Codex session of the owner, in every project.
- The real opencode trial could not run (free models refuse opencode 1.15.10), so whether the `edit` denials on absolute
  paths hold is unproven. `opencode run` exits 0 even when the model call fails: judge a worker by git, not its exit
  code.

## 1.0.0-alpha.4

### What changes for you

- **A finished worker is no longer called a zombie.** After DONE the coordinator kills the worker's session, so its
  branch has no session and no merge until `task-close`; the heartbeat escalated that as `zombie`. Now a session that is
  gone with its branch unmerged is `zombie` only when the task has no green record in `asignaciones.jsonl` and no live
  session carries the same `cuadrilla.branch` label (a reviewer). Otherwise it reports `awaiting-merge`, with no action.

## 1.0.0-alpha.3

### What changes for you

- **knip stays green after installing.** `attention.mjs` called `notify-send` and `run-with-deadline.mjs` called
  `caffeinate` as literal commands, which knip reports as unlisted binaries once the guards are in
  `.coordinacion/scripts/`: the project's check went red right after the update. Both commands now come from a
  variable, with the same behaviour. A structure test keeps any installed script from passing a command other than
  `git`, `date`, `sh`, `ps` or `node` as a literal to a `child_process` call.
- **The update branch holds no project code.** The migration guide, `setup.md` «Updating», the `init` skill and the
  installer's warning now say it plainly: anything that needs a code change outside `.coordinacion/` and `docs/` goes
  in the first task of the next milestone. The update branch holds the installer's output plus `.coordinacion/` and
  `docs/` edits that need no code change (plans' levels, `tests.expectedSkips`, `commands.e2eTask`), which may share
  the installer's commit. `commands.*` and `repeat.*` stay as in 0.6 whenever the project's tests, Makefile, CI or
  hooks depend on them; the first task changes them together with that code and closes through `task-close`, which
  judges the check with the merged tree's command since 1.0.0-alpha.2. This replaces the alpha.2 advice of pointing
  `commands.*` at `run-with-deadline` in the update branch. The installer's exemption (D11) is unchanged: one project
  file in the update commit makes it code after the close.

## 1.0.0-alpha.2

### Fixed

- **A task that changes `commands.check` can be closed.** The merge check guard judged the green check with the
  `commands.check` of the main tree, while `run.mjs` recorded the task's check with the new command of its worktree
  and the `pre-merge-commit` hook read the merged one: closing needed two greens, one with a command that may no longer
  run. `task-close` and both hooks now use the `commands.check` of the merged tree (the same tree whose code is
  checked), falling back to the main tree's when the merged tree has no valid `cuadrilla.json`. A green with the old
  command no longer counts for a branch that changed it. When a merge changes the check command, the guard prints the
  old and the new one on stderr: the branch sets its own bar, so its independent review is the defence.
  `checkGreenFor` takes the tree whose check command it uses.
- **Migration guide.** Pointing `commands.*` and `repeat.*` at `.coordinacion/scripts/run-with-deadline.mjs` now goes
  in the update branch (a `.coordinacion/` edit); the Makefile, CI, own hooks and own `run-with-deadline` stay in the
  first task of the next milestone.

## 1.0.0-alpha.1

The first part of 1.0: the method in English and independent of any tool, the executor registry, the guards that
each project used to write for itself, and the Claude Code adapter with `init --update` from 0.6. Upgrading from 0.6
is described in [`docs/migration-0.6-to-1.0.md`](docs/migration-0.6-to-1.0.md).

### What changes for you

- **The nine agents are gone.** `jefe`, `planificador`, `coordinador`, `implementador`, the reviewers and the auditor
  are now roles of one method (`skills/cuadrilla/`) with a brief per role (`skills/cuadrilla/briefs/`). Plans give
  each task a level (`light`, `medium`, `strong`, `max`) and a type instead of a model.
- **No superpowers or impeccable gate.** The method carries what it needs; `preflight.mjs` is replaced by
  `doctor.mjs`, which checks the machine and the project and never blocks.
- **Executor registry.** `~/.config/cuadrilla/executors.json` lists the tools and models of the machine;
  `executors.mjs pick` chooses who does each task and review, and `record` keeps the history in
  `.coordinacion/asignaciones.jsonl` (not versioned).
- **`task-close` replaces `task-merge`.** It takes the `merge` lock, requires a green check on the code the merge
  leaves, merges and runs `task-done`, retrying while the lock is busy. The old `task-merge.mjs` is a deprecated
  wrapper that calls `task-close.mjs`; it goes away in a later version.
- **New guards**, copied to `.coordinacion/scripts/`: `run-with-deadline` (deadlines and per-repository locks),
  `merge-check-guard`, `merge-lock-guard` and the `pre-commit` and `pre-merge-commit` hooks (`hook.mjs`), which also
  refuse a code commit on the base branch with no milestone open; `task-verify`; `repeat` with a stress seed;
  `skip-check`; `heartbeat` with session states; `attention` (`ATENCION.md`); `pendientes-check` and `quiet-check`.
  `run.mjs` tells environment faults apart (exit 3) and marks suspiciously slow runs.
- **Stricter red rules.** A red run with identified tests on a dirty tree now counts, and a stress red is settled only
  by a repetition with its own seed. They apply to closes written under 1.0 (`redRules: 2` in the evidence); closes
  written under 0.6 keep their rules. A milestone that is open when the 1.0 guards reach the project would close
  under the new rules, which is why `init --update` refuses with a milestone open: close it with the 0.6 scripts
  first.
- **`task-done` settles past merges**: `--sha <merge>` for a merge without its `DONE`, and `--covered-by <task>` for a
  task whose red e2e another task fixed.
- **The full e2e runs once per milestone.** A task whose merge touches `e2eTriggers` runs `commands.e2eTask` (new,
  `null` by default, with `{base}` and `{files}`), recorded as an `e2e-task` run that never counts as a full `e2e`;
  with `null` it runs nothing. The `DONE` evidence says `e2eRules: 2` and `e2e.scope` (`task` or `milestone`); older
  evidence keeps its rules. `close-milestone` runs the full `e2e` on the exact code of the close, or reuses a green
  clean one already recorded on that code. `run.mjs e2e-task` runs the per-task command on the merge at HEAD.
- **The installer** (`install.mjs`, run by `init`) never overwrites a guard edited by hand, records a hash per file in
  `.coordinacion/cuadrilla-lock.json` (with the files it touched outside `.coordinacion/` as `managed`, which do not
  count as code after a close), adds only missing keys to `cuadrilla.json`, adds the machine-state files to
  `.gitignore` and sets
  `branch.<base>.mergeoptions = --no-ff`, so every merge into the base branch passes through `pre-merge-commit`.
- **The denied list is in the launch command.** The `claude` template carries `--disallowedTools` (`git push`,
  `rm -rf`, `sudo`, `docker system prune`, `docker volume prune`); no `.claude/settings.json` is written, so the lead
  and the owner are not bound. `doctor` warns about a `claude` template without it.
- **`opencode` is experimental.** No adapter or permission list until 1.0b: `executors.mjs pick` skips it unless
  `executors.allowed` names it. With Claude Code as the only verified tool, a reviewer of the same level is the same
  model in a separate session: independence by provider waits for 1.0b.
- **New `cuadrilla.json` keys**, all optional with defaults: `language`, `limits`, `executors`,
  `commands.quietCheck`, `commands.cleanCheck`, `commands.e2eTask`, `closing.quietPatterns`.
- **License: MIT.**
