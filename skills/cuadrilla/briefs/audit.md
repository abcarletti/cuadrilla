# Brief: audit the close of milestone {{milestone}}

**Goal.** Judge, as an outside architect who did not build it, whether milestone {{milestone}} is well built and
whether the next one can go on top of it.

**Why.** Every review so far saw one task at a time and trusted the evidence the crew produced. The audit checks the
milestone as a whole by running it, against what was intended, and says what the guards let through. What came before
was audited at earlier closes, so the audit spends its effort on what this milestone changed.

**Done when** `.coordinacion/auditorias/<date from date +%F>-{{milestone}}.md` is written and {{parent}} has its path
and counts.

## Your assignment

- Scope: the milestone's changes, `git diff {{range}}` in {{worktree}} (from before its first `ABIERTO` to its
  `CERRADO`), plus the code they touch (callers, contracts, migrations, shared modules) and the findings of earlier
  audits still open. The whole base branch only when `.coordinacion/auditorias/` is empty or {{task}} asks for it.
  Plan and spec: {{plan}} (plans are deleted before the close: read them at the start of {{range}}). Focus: {{task}}.
- Change nothing in the repository except your report; the lead commits it. If you experiment, do it in a
  worktree under `.cuadrilla/worktrees/` and remove it at the end.
- Clock limit: {{deadline}}. Limits: {{limits}}.
- Report to {{parent}} with `hc send {{parent}} '<line>'`.

**Read first.** In `.coordinacion/`: `estado.md`, `arquitectura.md`, `negocio.md`, `pendientes.md`, `cuadrilla.json`, the
decisions since the opening and the open findings of earlier audits; search the rest. The project's `AGENTS.md`, the spec, the ADRs, and `PRODUCT.md` and `DESIGN.md` if there is UI; `{{cuadrilla}}/method/review.md`
and `{{cuadrilla}}/method/work.md`. Judge against what was intended, not against your taste.

## What to judge, in order

1. Architecture: module boundaries, coupling that will hurt in the next milestones, over-engineering.
2. Stability: `node .coordinacion/scripts/runs.mjs status` and the close's evidence (memory, explained reds and their
   reasons, repetitions); run the whole check and test suite, not only the changed tests, several times (with a race
   detector if the stack has one). A red of yours with `run.mjs` on closed code forces a reopen. Distrust
   «stabilising» measures: do they fix the cause or hide it? Does any explanation silence an intermittent test?
3. Performance: N+1 queries, indexes against the real queries, pools, bundle size, requests per screen.
4. Security: isolation between users or organisations (look for leaks), session, tokens, rate limits, headers, secrets
   in logs or queues, dependencies with advisories.
5. Practices and maintainability: duplication, dead code, true comments and docs, test quality, the conventions of
   `AGENTS.md`, accessibility and i18n, fidelity to `DESIGN.md`.
6. Process: do the guards and the per-task reviews catch what they should? What slipped through?

Be concrete: file and line, exact query, measurement taken, proposed fix and its cost. Tell a real defect from a
legitimate choice you would not have made.

## Report

In the project's language: a five-line verdict; findings by severity (`high`, `medium`, `low`: what, where, why it
matters, how to fix, in which milestone); what is good and should be kept; risks for the next milestones; a process
recommendation (which guard or review point you would add). No AI attribution. Then:

`hc send {{parent}} 'DONE <report path> — high N, medium N, low N'`
