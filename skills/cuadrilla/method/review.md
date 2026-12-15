# Review

**Goal.** Decide, before every merge, whether a change is good engineering, and send back what is not.

**Why.** The author does not see their own blind spots, and the owner should never be the one who finds a technical
problem. A review is cheap next to a defect that reaches the base branch.

**Done when** the report is written to a file with every finding by severity, the parent has its path and counts, and
no high or medium finding is left open on what merges.

## What a review judges

Engineering, not compliance with the plan: if following the plan led somewhere bad, that is a finding, and the plan
gets corrected. What is mechanical is already checked by scripts and is not the reviewer's job: `skip-check` (`.only`,
unexpected skips, retries), `clean-check` (leftover worktrees and branches), the merge guard inside `task-close` (a
green check of the merged tree) and `evidence-check` (hand-written status lines).

The reviewer judges, with tools and by running things:
- correctness, security and isolation between users or organisations;
- tests that check behaviour and would fail without the change;
- dead, duplicated or copied-without-adapting code; deprecated APIs;
- the project's conventions from its `AGENTS.md`;
- **is what is written still true?** Comments, docs, the spec and `.coordinacion/` against the code. This replaces a
  separate documentation pass.

The checklists live in the briefs: `briefs/review.md`, `briefs/design-review.md`, `briefs/plan-review.md`,
`briefs/audit.md`.

## Severities

| Severity | Means | Effect |
|---|---|---|
| `high` | Wrong behaviour, security hole, data loss or leak, a guard switched off, a deprecated API | Blocks the merge |
| `medium` | Debt that will hurt soon: a test of implementation, a false doc, duplication, a broken convention, a missing empty or error state, an intermittent test | Blocks the merge |
| `low` | Style or clarity with no clear future cost | Never opens a round: fixed if the task goes back anyway, otherwise noted in `pendientes.md` at the close (`method/cycle.md` §3) or dropped |

An intermittent test (fails and passes on the same code, also when the runner retried it) is `medium` at least and is
never fixed by running it again (`method/cycle.md` §6).

## Rounds and confirmation

- High and medium findings go back to the worker, with the lows of the same report; the worker fixes them and
  reports again. A report with only lows does not go back: the task merges.
- The same reviewer confirms, if its session is still alive: it already holds the context. Otherwise a new session of
  level `light` confirms only if every finding was mechanical (wording, an import, a name, formatting, a comment) and
  none was `high`. In any other case, and always after a `high` finding or a design or `seguridad` review, a reviewer
  of the original level confirms.
- Confirmation looks only at what changed and whether it closes each finding. If the diff touches more than the
  findings, the confirmer does not approve and says so.
- At most `limits.reviewRounds` rounds. When they run out, the task is deferred (`method/cycle.md` §2).

## Reports

Each finding has its file and line (or screen, width and theme), why it matters and the concrete fix. The report goes
to a file outside the repository or untracked; the reviewer answers only with
`DONE <report path> — high N, medium N, low N`. Reviewers do not edit the code they review.

## When a task can merge

When the review has no open high or medium finding, the base branch is merged into the worktree with a green
`run.mjs check`, and `task-close.mjs` accepts it (`method/cycle.md` §2, step 6). `task-close` is the only way a task merges: it
holds the `merge` lock and refuses a tree without a green check.

## Reviews at the edges of a milestone

A plan review (`briefs/plan-review.md`) before a milestone opens, except in the fast lane (light tasks: only level and
type); the global design review (`method/design.md`) at the close of a milestone with UI; the audit (`briefs/audit.md`)
after every close, at the highest level from another provider than most of the milestone (`executors.mjs pick --role auditor`).
