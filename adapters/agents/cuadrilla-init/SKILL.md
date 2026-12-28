---
name: cuadrilla-init
description: Sets cuadrilla up in the current project, or updates it with --update. Use it only when the owner invokes it by its name (/cuadrilla-init in opencode, $cuadrilla-init in Codex).
---

# cuadrilla-init — set cuadrilla up or update it

You act as the lead of the crew. This skill is the opencode and Codex wrapper: the order of the steps and the
commands. Invoke it as `/cuadrilla-init` in opencode or `$cuadrilla-init` in Codex, with `--update` to update. What to
read, what to look for, the report and what goes into `cuadrilla.json` are in
`{{cuadrilla}}/skills/cuadrilla/method/setup.md`: read it whole before step 2.

Technical choices are yours and go to `decisiones.md`; the owner only answers product or data questions, and gives
two separate go-aheads: one to set up, one to merge.

To take cuadrilla out instead, only if the owner asks: `node {{cuadrilla}}/scripts/uninstall.mjs --project <main tree> --dry-run`,
show him what goes and what stays, and rerun it without `--dry-run` with his go-ahead. Skip the rest of this file.

## 1. Doctor

```
node {{cuadrilla}}/scripts/doctor.mjs --project .
```

Read every `warn` and `fail`; they go into the report. The `trust` checks are about another lead tool's folder trust:
they do not apply here. An `adapter` warning means this machine lacks part of the adapter: run the `next:` it gives.
Without `hc`, say in one line that you work as a single executor.

## 2. Diagnose and report, without changing anything

Follow `setup.md` §1 and §2. Which case it is:
- `.coordinacion/cuadrilla.json` exists, or the argument is `--update`: an update (`setup.md`, «Updating»). From 0.6,
  also follow `{{cuadrilla}}/docs/migration-0.6-to-1.0.md`. A milestone open in the project stops here: the installer
  refuses until it is closed.
- `.coordinacion/` exists without `cuadrilla.json`: adoption (`setup.md`, «Adopting»): integrate, never overwrite.
- neither: a new setup.

During the diagnosis nothing is written: no edits, no branches, no installs, no services. Send the one report of
`setup.md` §2 (with a «Versions» section on an update) and stop until the owner gives an explicit go-ahead. Answers to
the questions alone are not a go-ahead to set up.
On a new setup, also ask the owner the language of the project's `.coordinacion/` and `AGENTS.md` (`es` or `en`;
Spanish by default): it is product data, and `--update` cannot change it afterwards.

## 3. Set up, after the go-ahead

1. Base branch: on an update, `baseBranch` of `cuadrilla.json` (the installer refuses a worktree that lacks its tip);
   on a new setup, `git symbolic-ref --short refs/remotes/origin/HEAD` without `origin/`, else the main tree's branch.
   Worktree: `node {{cuadrilla}}/scripts/task-open.mjs --branch chore/cuadrilla-init --base <base>` (on an update,
   `chore/cuadrilla-update`); it prints its path, in `.cuadrilla/worktrees/`. Everything below happens there; the main tree and open
   branches are not touched.
2. Rehearse, then install:
   ```
   node {{cuadrilla}}/scripts/install.mjs --project <worktree> [--update | --language <es|en>] [--opencode [--ui]] --dry-run
   node {{cuadrilla}}/scripts/install.mjs --project <worktree> [--update | --language <es|en>] [--opencode [--ui]]
   ```
   On a new setup pass `--language` with the owner's answer (`es` if none).
   Add `--opencode` when the executor registry has an opencode executor (`executors.mjs list`, or the `detect` of
   step 4), and `--ui` with it when the project has UI: they set up the project's `opencode.json` (with the Playwright
   MCP for UI). Exit 2 is a refusal with a `next:` line: do what it says (with `.husky/` or lefthook, add the line it
   names to the hook manager in the worktree, then rerun with `--skip-hooks`). Exit 1 means some files were edited by
   hand and kept: report them to the owner as a finding, never overwrite them yourself. The denied list of a worker
   travels in its launch command, never in the project.
3. Fill the `<<…>>` gaps and `cuadrilla.json` as `setup.md` §3 says (new setup or adoption). On an update, values
   already in `cuadrilla.json` stay as they are.
4. If `doctor` said there is no executor registry: `node .coordinacion/scripts/executors.mjs detect`, and show the
   owner the proposal the first time.
5. Instruction files: `AGENTS.md` is the single source, from `{{cuadrilla}}/templates/AGENTS.md` (`templates/en/AGENTS.md` for `en`) if missing. Whatever
   is specific to the project in another tool's instruction file moves into `AGENTS.md` first; then that file only
   imports `AGENTS.md`. `PRODUCT.md` from `{{cuadrilla}}/templates/PRODUCT.md` (or `templates/en/`) only if missing. `DESIGN.md`, if the
   project has UI and lacks it, with the `impeccable` skill, never invented here.
6. Check in the worktree: `node .coordinacion/scripts/evidence-check.mjs` green, `git status` only with what was
   planned, no `<<` left (`grep -rn '<<' .coordinacion AGENTS.md PRODUCT.md`).
7. Commit `chore: set up cuadrilla <version>` (or `chore: update cuadrilla to <version>`), with no AI attribution.
8. Run the check in the worktree, on the committed code, whenever the installer warns that it changed code for the
   merge guard: everything outside `.coordinacion/` and `docs/`, such as `.gitignore`, so nearly every setup and
   update. (A merge that only changes `.coordinacion/scripts/`, `.coordinacion/hooks/` or `cuadrilla.json` also
   needs a green check, but one on the base's code counts.) `node .coordinacion/scripts/run.mjs check`. If
   `commands.check` is null or not yet a real check that passes, say so to the owner and let him decide: without that
   green check the merge guard refuses the merge, and the check becomes the first task of H0.

## 4. Merge, with a second go-ahead

Summarise what was set up and where to see it (branch and worktree). Only with the owner's go-ahead, on the main tree,
clean and on the base branch: `git merge --no-ff chore/cuadrilla-init` (`merge: set up cuadrilla`; on an update,
`merge: update cuadrilla to <version>`), then remove the worktree and the branch. No push unless he asks. Merges into
the base are now `--no-ff` (`branch.<base>.mergeoptions`): bring remote changes in with `git pull --ff-only`. Then
run `doctor` again: no `fail`. The next step is H0, if any, with `cuadrilla-siguiente` (`/cuadrilla-siguiente` in
opencode, `$cuadrilla-siguiente` in Codex).

## Common mistakes

| Temptation | Right move |
|---|---|
| «I'll create `.coordinacion/` while I diagnose» | Nothing is written before the go-ahead. |
| «The docs say the stack» | The manifests say it; a doc that disagrees is an inconsistency. |
| «No e2e: I'll put `npm run e2e`» | `null` and an H0 task; never a command that does not exist. |
| «A guard was edited: I'll overwrite it» | `install.mjs` keeps it on purpose; report it. |
| «A milestone is open, I'll update anyway» | The installer refuses; close the milestone first. |
| «He answered the questions: I'll set up and merge» | Setting up and merging each need their own explicit go-ahead. |
