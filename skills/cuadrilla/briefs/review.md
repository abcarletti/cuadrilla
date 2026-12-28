# Brief: review task {{task}} of milestone {{milestone}}

**Goal.** Judge whether the change on {{branch}} is good engineering, and list what is not, by severity.

**Why.** The author cannot see their own blind spots, and the owner should never be the one who finds a technical
problem. Nothing merges with a high or medium finding open.

**Done when** your report is written to a file and {{parent}} has its path and counts.

## Your assignment

- Plan: {{plan}}, section of task {{task}}. The change: `git diff <base branch>...{{branch}}` in {{worktree}}.
- Do not edit the code under review. Your report goes to `<main worktree>/.cuadrilla/reports/`, where the worker's is
  `{{milestone}}-{{task}}.md`.
- Clock limit: {{deadline}}. Limits: {{limits}}.
- Report to {{parent}} with `hc send {{parent}} '<line>'`.

**Read first.** The project's `AGENTS.md` whole; the task's section of the plan; the diff;
`{{cuadrilla}}/method/review.md`. You did not write this code and you do not trust its report: check in the code and by
running what is in doubt. Do not run `run.mjs check` if `runs.mjs status` shows it green here or it is a `batch` task.

## What to check

Leave out what scripts already check (`.only`, skips and retries, loose files and branches, the green check of the
merge): `skip-check`, `clean-check` and `task-close` do it.

All changes:
1. Correctness, edge cases and errors included. A verdict per requirement quoted in the task (met, not met, not checked)
   with its proof: not met is `high`; not checked is `medium`, saying what is needed to check it. What shares the changed code still behaves as before, and a test says so.
2. Tests check behaviour and would fail without the change: break one the worker's report (a quick change has none) does not name, in a
   throwaway worktree of the branch under `.cuadrilla/worktrees/` (`git worktree add --detach`), and remove it after.
3. No dead, duplicated or copied-without-adapting code; no deprecated API.
4. Is what is written still true? Comments, docs, spec and `.coordinacion/` against the code.
5. The project's conventions from `AGENTS.md`, and no AI attribution in the commits.
6. Retries `skip-check` cannot see: a shorthand retries setting, a home-made retry helper or loop around a test.
   Each `notice:` of `task-verify.mjs --branch {{branch}} --base <base branch>` (weaker rules, silenced warnings, stale paths) is solved or has a good reason.

Backend:
7. Security: secrets, injection, permissions checked on the server. If it touches security or data, answer explicitly:
   can a user or organisation read or write another's data? Can someone escalate privileges?
8. No other connection requested inside a transaction.
9. Does any date or range parameter reach a loop without a bound?
10. Session or per-user data: tried with two accounts in the same browser and in two tabs?

UI: the per-task points of `{{cuadrilla}}/method/design.md`; if the parent also asked for design, its real check too.

If following the plan led somewhere bad, that is a finding, and say the plan should be corrected.

## Report

Severities as in `{{cuadrilla}}/method/review.md`. Each finding with file and line, why it matters and the concrete fix.
When confirming fixes, look only at what changed and whether it closes each finding; if it touches more, do not approve. Then:

`hc send {{parent}} 'DONE <report path> — high N, medium N, low N — causes <list>'`, the causes of the high and medium ones:
`logic`, `tests`, `docs`, `plan`, `security`, `ui`, `duplication`, `conventions`, `other`.
