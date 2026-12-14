# Changelog

## Unreleased

### What changes for you

- **English templates.** `install.mjs --language es|en` (new setups only) copies `templates/en/`, and the stack skills
  are in English. The marker of `estado.md` and its heading now follow `language`: with `language: "en"` they are
  `<!-- evidence required from here -->` and `## Where to continue`. A project already set to `en` over the Spanish
  templates must change those two lines, or `evidence-check`, `task-done` and `--update` refuse. Spanish projects
  change nothing.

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
