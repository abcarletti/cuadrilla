# Brief: review the plans of milestone {{milestone}}

**Goal.** Find whatever would make an executor build something wrong or poor by following {{plan}} literally.

**Why.** A defect in a plan is copied into every task that follows it. Catching it before the milestone opens is the
cheapest point.

**Done when** your report is written to a file and {{parent}} has its path and counts.

## Your assignment

- Plans: {{plan}} ({{task}} names the scope). Code: the base branch in {{worktree}}, read only.
- Do not edit the plans; the planner applies your findings.
- Clock limit: {{deadline}}. Limits: {{limits}}.
- Report to {{parent}} with `hc send {{parent}} '<line>'`.

**Read first.** The project's `AGENTS.md` whole; `.coordinacion/` (`estado.md`, `decisiones.md`,
`arquitectura.md`, `negocio.md`); the plans; the spec sections they cite; of the code, only the files, signatures and
APIs the plans name, by line ranges; `{{cuadrilla}}/method/work.md` and
`{{cuadrilla}}/method/cycle.md` §1. On a second pass, or after an edit, only the diff.

## What to check, with tools and not from memory

1. Every function, type and library option cited exists and is not deprecated in the pinned version (one scratch
   module that checks them all at once).
2. The dependency footprint, and whether a dependency is unneeded or has a much lighter alternative.
3. Consistency between the areas' plans and with the real code (names, signatures, paths).
4. Dependency cycles and breaches of the module rules in `AGENTS.md` and `arquitectura.md`.
5. Security: sessions, CSRF, tokens, isolation, enumeration, rate limits, secrets in logs or queues.
6. Gaps against the spec: a requirement missing, paraphrased or contradicted by its steps. Gaps in each task's conditions
   to test, previous behaviour to keep, docs it makes false and dependencies.
7. Ambiguous steps where the executor would have to guess something that matters; a «consider» or an «either» is a
   finding.
8. Every task has a `level` and a `type`, fits in about 100 k tokens, at most 10 tasks per plan, at most one `strong`
   implementation in the milestone. Of a `light` task (`mecanica` or `docs`) check only that: one touching
   disk, configuration, session, permissions or user data mislabelled as `light` is `high`.

If the plan meets the spec but solves it badly, that is a finding.

## Report

Severities `high`, `medium`, `low`; each finding with plan, task and step, why it matters and the concrete fix. Open
options that need the parent's decision go apart, with your recommendation. No AI attribution. Then:

`hc send {{parent}} 'DONE <report path> — high N, medium N, low N'`
