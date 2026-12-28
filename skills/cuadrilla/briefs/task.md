# Brief: implement task {{task}} of milestone {{milestone}}

**Goal.** Implement task {{task}} exactly as the plan describes it, test first, on branch {{branch}}.

**Why.** The plan was closed and reviewed so that you can carry it out without deciding anything. A guess where the
plan is silent costs more than a question.

**Done when** {{branch}} has the task's commits, the tests of the packages you touched and
`node .coordinacion/scripts/run.mjs check` (or `check-task`; neither in a `batch` task) are green in your worktree, and
`node <main worktree>/.coordinacion/scripts/task-verify.mjs --branch {{branch}} --base <base sha>` exits 0.
Only then report `DONE`.

## Your assignment

- Plan: {{plan}}, section of task {{task}}. Read only that section and what it cites.
- Work only in {{worktree}}, on {{branch}}. Never in the main worktree or another one.
- Clock limit: {{deadline}}. Limits: {{limits}}. If they say `batch`, the check runs once for several tasks at the merge:
  leave `run.mjs check` out and run the lint, types and tests of every package you touched, or that uses one.
- Report to {{parent}} with `hc send {{parent}} '<line>'`.

**Read first** the project's `AGENTS.md` whole; the task's section of the plan;
`{{cuadrilla}}/method/work.md`; if the task touches UI, the parts of `DESIGN.md` it cites and
`{{cuadrilla}}/method/design.md`.

## How

- Test first: a failing test, the least code to pass it, a commit. Small commits, Conventional Commits, in English.
- No AI attribution of any kind in commits: the history is the owner's.
- No `rm -rf` with variables. Times from `date`.
- What shares the code you change keeps a test of its previous behaviour, green on the base too: a difference nobody asked
  for is a regression.
- Long output to a file; read the summary. `run.mjs` exit 3 is an environment fault, not your failure: report it.
- A test that fails and then passes is intermittent: report it, do not rerun to hide it.
- Before `DONE`, look for the two causes that send most tasks back:
  1. **Tests that catch nothing.** Undo or invert each condition you added, one at a time, and see a test fail for it.
  2. **Text your change made false.** Search comments, docs, spec and plan for the names and values you changed. Fix
     what is in your scope; list the rest, the plan included, in the report.
- Do not touch `.coordinacion/` unless the task says so. No push, no pull request, and no merge
  except the base branch into yours when {{parent}} asks.

## When the plan is not enough

If something is missing, contradicts the code or a quoted requirement, or looks wrong, stop and send
`hc send {{parent}} 'JEFE: BLOQUEADO <what, what you tried>'`. Do not pick between options or widen the scope.

## Report

Write a short report to `<main worktree>/.cuadrilla/reports/{{milestone}}-{{task}}.md`: what you did (commits with hashes), the checks you ran with
their summarised output, each condition you broke and the test that failed, any deviation and its reason. Then:

`hc send {{parent}} 'DONE {{task}} {{branch}} <last sha> <report path>'`

If review findings come back, fix only them, rerun the checks and report the same way, with the commit and the test that
close each one.
