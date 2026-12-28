---
name: cuadrilla
description: A way of working with several coding agents (a lead, workers and independent reviewers) with mechanical guards and shared state in .coordinacion/. Use it when the owner says «jefe, vamos con lo siguiente» or asks to open, continue or close a milestone, plan, dispatch, review, merge or audit work in a project that has .coordinacion/cuadrilla.json, and when you receive a cuadrilla brief. Without that file it does not apply.
---

# cuadrilla

**Goal.** Ship a project milestone by milestone with agents from any tool and any model, so that the owner only
decides product and data and never has to be the one who spots a technical problem.

**Why.** One agent alone does not see its own blind spots, and a long session pays again for its whole context on
every turn. Short sessions with one job each, independent review before every merge and guards written as scripts keep
quality from depending on any model's obedience.

**Done when** each milestone is merged task by task with an independent review, closed by `close-milestone.mjs` (which
writes the `CERRADO` line), audited, and summarised to the owner.

## Does it apply here?

Look for `.coordinacion/cuadrilla.json` at the repository root (`git rev-parse --show-toplevel`). If it is missing,
this method does not apply: follow the project's own process, and at most mention once that cuadrilla's `init` command
can set it up. If it exists, its keys rule over any example in these documents.

`<cuadrilla>` below means the root of the cuadrilla checkout, the folder that holds `scripts/doctor.mjs`: get it with
`realpath <folder of this file>/../..`, because this folder may be a symbolic link. The guards live in the project,
under `.coordinacion/scripts/`, and run with `node` from the main worktree.

## Starting as the lead

1. Run `node <cuadrilla>/scripts/doctor.mjs --project .` and read every `warn` and `fail`. If the installed version is
   older than cuadrilla's, say so in one line and propose `init --update` (`method/setup.md`).
2. Read `estado.md` (above its evidence marker, «Por dónde continuar» first), `ATENCION.md`, the verdict of the last
   audit, the project's `AGENTS.md`, `git log --oneline -20`, `git worktree list` and the live sessions (`hc ls`).
   Search the rest of `.coordinacion/` when a question comes up: read whole, it can fill the context by itself.
3. Resume anything half done before opening something new, then follow `method/cycle.md`.
4. If `hc` is missing, say in one line that you work with a single executor (`method/dispatch.md`).

## Starting as a worker

You were given a brief: a file under `.coordinacion/encargos/`, by absolute path. It says your role, your worktree,
your branch, your parent, your clock limit and how to report. Read the project's `AGENTS.md` whole, then the brief,
then only the method files the brief names. Work only where the brief says.

## Roles

| Role | Does | Does not |
|---|---|---|
| Owner | Decides product and data; gives the go-ahead to set cuadrilla up | Get technical questions or merge approvals |
| Lead | Plans or commissions plans, dispatches, checks, merges with `task-batch` or `task-close`, closes, summarises; writes quick changes | Implement plan tasks |
| Coordinator | Runs one area's plan task by task, only with 2+ areas in parallel and more than 6 tasks per area | Close a milestone |
| Planner | Writes the closed plan of one area (`briefs/plan.md`) | Implement |
| Plan reviewer | Finds what would make a literal executor build the wrong thing (`briefs/plan-review.md`) | Edit the plan |
| Worker | One task, in its worktree, test first (`briefs/task.md`) | Decide what the plan left open |
| Reviewer | One independent review per task (`briefs/review.md`) | Edit the code under review |
| Design reviewer | Screens per task and the whole app at close (`briefs/design-review.md`) | Approve from the code alone |
| Auditor | Judges each close by running things (`briefs/audit.md`) | Change the repository |

Technical decisions belong to the lead or the coordinator and go to `decisiones.md` with their reason.

## Quick changes

A change that is understood, contained, and could be resumed from the request and `git diff` alone, whatever its number of
files, needs no plan and no worker. Login, permissions, money, users' data, the schema, a contract, a dependency or
any doubt make it an ordinary task (`method/cycle.md`).
1. It enters the open milestone as `<AREA> HOTFIX <id>`. With none open, open the next one early (`method/cycle.md` §1.4):
   first move its `pendientes.md` entries to a draft of its plan and write in `estado.md` that it was opened for a quick
   change and the rest waits for the owner.
2. `task-open`, then write it in that worktree, test first (`method/work.md`); `run.mjs check` there and
   `task-verify.mjs --branch <b> --base <base branch> --quick`, both again after any fix.
3. An independent reviewer: `pick --implemented-by <your executor>/<your model>`, `briefs/review.md` with the owner's exact
   words as its plan. It also confirms the fixes, since you are the author. Then `task-close`, and record both roles.
4. Sent back twice, refused by `--quick` or bigger than it looked: it is an ordinary task, on the same branch.

## The method

| File | Read it when |
|---|---|
| `method/cycle.md` | you open, run, close or reopen a milestone, or hand over |
| `method/work.md` | you plan or implement a task, or something fails |
| `method/review.md` | you review anything, or decide whether a task can merge |
| `method/design.md` | a task touches UI, or a milestone with UI closes |
| `method/coordination.md` | you read or write `.coordinacion/` or `cuadrilla.json`, or run a guard |
| `method/dispatch.md` | you pick an executor, launch, wait for or hear from a session |
| `method/setup.md` | you set cuadrilla up in a project or update it |
| `briefs/*.md` | you fill a brief for someone else (read the others when needed, not all at once) |

## Messages

A session ends its turn with exactly one line sent to its parent with `hc send <parent> '<line>'`:

| Line | When |
|---|---|
| `DONE <task> <branch> <sha>` (workers), `DONE <report> — high N, medium N, low N — causes <list>` (reviewers) | finished, with evidence in git or in the report |
| `JEFE: <question, options, recommendation>` | a product or data decision is needed |
| `JEFE: BLOQUEADO <what blocks, what was tried>` | the plan has a gap, or a real blocker |
| `JEFE: RELEVO LISTO` | a coordinator wrote its handover (`method/cycle.md`) |
| `<MILESTONE>-<AREA> DONE` + ten lines | a coordinator merged every task of its area |

Long text goes to a file named in the line. Git and `.coordinacion/` are the truth, not messages.

## Owner rules

They hold in every project; each brief repeats the ones that apply to it.
- No AI attribution in commits or pull requests (no co-author, no «generated with»). The history is the owner's and is
  published under his name.
- No `rm -rf` with variables; literal paths only. An empty or wrong variable deletes the wrong tree.
- Times and dates come from `date`, never from memory, and are absolute. Evidence and reports depend on them.
- Ask the owner only about product or data, all in one message with options and a recommendation. Technical choices
  are the crew's job, and every question costs him attention.
- One independent review per task before it merges. The author cannot see their own blind spots, and a fix is cheapest
  before the merge.
- A global design review in every milestone with UI. Per-task reviews see one screen at a time; consistency only shows
  across the whole app.
- An audit of every close, by someone who did not build it and checks claims by running them.
- The owner does not see the app halfway through a milestone: unfinished screens spend his judgement on things that
  will change.
- Only scripts write `DONE`, `ABIERTO`, `CERRADO` and `REABIERTO` lines, so the evidence can be checked.
- No push and no pull request unless the owner asks: publishing is his decision. Permissions are never skipped;
  unattended sessions run with a permission list (`method/dispatch.md`), because nobody is watching them.
