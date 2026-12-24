# AGENTS.md — rules for any agent working on <<project name>>

<!-- cuadrilla:method -->
## Method

This project works with cuadrilla. Its method is the `cuadrilla` skill: in opencode and Codex,
`~/.agents/skills/cuadrilla/SKILL.md`; in Claude Code, the `cuadrilla` plugin. Read it before working here as the lead
or as a worker.
<!-- /cuadrilla:method -->

Read this whole file before touching anything. It applies to every agent working here, with whatever tool and
in any session.

## What <<project name>> is
<<One or two sentences: what it is and who it is for.>> Design approved in <<path to the spec>>. The plans of the milestone in progress are
in <<plans folder, e.g. `docs/planes/`>>. Architecture decisions, in <<`docs/adr/`>>. Product context for
design is in `PRODUCT.md` and the visual world in `DESIGN.md`. If anything in this file contradicts the spec, the spec rules.

## The shared brain: `.coordinacion/`
Project status, decisions with their why, architecture map, business rules, pending items and what is specific to the agent
workflow live in `.coordinacion/` (see its `README.md`). It is read before starting and **updated in the same commit**
that makes something it says obsolete: `estado.md` at each merge, `decisiones.md` when deciding, `arquitectura.md` when
the map changes, `pendientes.md` when postponing something. Never a note like "see conversation". The general methodology
(roles, milestone cycle, guards) is in the cuadrilla method, whose path each brief quotes.

## Before starting a task
1. Read your brief and what it cites: your section of the plan, the parts of the spec that affect your task and the ones of `.coordinacion/` it names. Search the rest of `.coordinacion/` when needed; do not read it whole.
2. Always work in your own worktree in `.cuadrilla/worktrees/`, never in the main tree; `node .coordinacion/scripts/task-open.mjs --branch <branch>` creates it.
3. Branch: `feat/<milestone>-<short-task>`, `fix/...`, `chore/...`, `docs/...`.
4. TDD: failing test → minimal implementation → green test → commit. Small commits.

## Commands
They come from `.coordinacion/cuadrilla.json`; if they change there, they are changed here in the same commit.
- Single check (`commands.check`): `<<check command>>`. Nothing is finished without a green check in the worktree.
- E2E (`commands.e2e`): `<<e2e command, or "pending from H0">>`. It runs when closing a milestone or when touching full-screen flows.
- Stress (`commands.stress`): `<<stress command, or "pending from H0">>`.
- Local start: <<commands to bring up dependencies, API, web or mobile app>>.
- Cuadrilla guards, from the root of the main tree:
  - `node .coordinacion/scripts/task-close.mjs --task "<AREA> TASK <id>" --milestone <H#> --branch <branch> --title "<title>"`: closes a reviewed task, on the base branch; takes the `merge` lock, demands a green check on the code the merge leaves, merges with the right subject, deletes worktree and branch and launches `task-done` (`task-merge.mjs` is its obsolete alias).
  - `node .coordinacion/scripts/task-batch.mjs --milestone <H#> --task … --branch … --title … --task …`: the same for several reviewed tasks at once, with a single check.
  - `node .coordinacion/scripts/task-done.mjs --task "<AREA> TASK <id>"`: right after each merge, on the base branch; writes the `DONE` line with evidence (`task-close` already launches it; by hand only if `task-close` says the merge went in and `task-done` failed).
  - `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>`: milestone closing, launched by the lead, rejects a milestone that is not open; writes the evidence and the `CERRADO` line.
  - `node .coordinacion/scripts/open-milestone.mjs --milestone <H#>`: milestone opening, launched by the lead on the base branch before creating the task branches; writes the `ABIERTO` line with its evidence.
  - `node .coordinacion/scripts/reopen-milestone.mjs --milestone <H#>`: reopens a closed milestone if code came in afterwards or a red fell; writes the `REABIERTO` line.
  - `node .coordinacion/scripts/run.mjs check|e2e|stress`: runs the configured command and records it in the run memory; `node .coordinacion/scripts/runs.mjs status` shows the greens and the unexplained reds (`runs.mjs explain` notes one caused by the environment).
  - `node .coordinacion/scripts/repeat.mjs --id <id>`: repeats a failed test N times (or, with `--pending --milestone <H#>`, the ones the milestone still owes).
  - `node .coordinacion/scripts/skip-check.mjs`: part of the check; rejects `.only`, unexpected skips and retries in the runner configuration or per test or per `describe`.
  - `node .coordinacion/scripts/heartbeat.mjs`: token-free heartbeat that warns about stalled task branches.
  - `node .coordinacion/scripts/evidence-check.mjs`: part of the check; rejects a `DONE`, `ABIERTO`, `REABIERTO` or `CERRADO` line without evidence or the script's commit, code after a closing and a red on a current closing.
  - `node .coordinacion/scripts/clean-check.mjs`: leftover worktrees and branches (never deletes anything).
  A `DONE`, `ABIERTO`, `REABIERTO` or `CERRADO` is never written by hand.

## Conventions
- Code, identifiers, tables and columns in ENGLISH. Comments and documentation in ENGLISH.
- <<Language and stack conventions: format, names, error handling, identifiers, dates and time zones.>>
- UI text always through i18n; never loose strings in components. <<Project languages.>> (If the project has no UI, delete this line.)
- Do not use APIs marked as deprecated (`Deprecated:` in godoc, `@deprecated` in TypeScript, library warnings). If a
  library only offers the deprecated version, a comment next to the use explains why. The lint checks it
  when the stack allows (<<the project's specific lint rule>>).
- Dependencies: nothing unused, no development dependency in production; each new dependency is justified in the review.

## Interface design (required in any task that touches UI)
If the project has no UI, delete this section. If the UI is mobile, iOS simulator and Android emulator instead
of a browser (<<how to start them>>).
- Read `PRODUCT.md` (what the product is and who it is for) and `DESIGN.md` (the visual world decided) before writing a
  component. If your task needs something `DESIGN.md` does not cover, `DESIGN.md` is extended first, never is a
  style improvised in the component.
- Before calling the task done: review the touched files against `DESIGN.md`, fix, and check in a real browser at
  360 px wide and on desktop. For components, the project's component system (<<e.g.
  `shadcn`>>).
- The check includes `npx impeccable detect` on <<UI directories>>. A finding is fixed; it is only ignored with
  `impeccable ignores` and a reason, and said in the review.
- **Strict design reviewer**: every task that creates or redoes a screen is reviewed, besides the code reviewer, by an
  independent design session before merging (in small UI tasks, a single independent reviewer does code and
  design at once). It works on the real app at 360 px and on desktop, in light and dark, and judges whether the screen is
  really well designed (hierarchy, density, rhythm, typography,
  empty, loading and error states, touch feel on mobile, consistency between screens), not just whether it meets the tokens. Nothing is
  merged with open high or medium design findings. If `DESIGN.md` falls short or says something improvable, `DESIGN.md` is
  fixed first.
- Forbidden by default: generic typography with no decision in `DESIGN.md`, decorative gradients, gradient text,
  glow shadows, everything in cards, filler icons and texts, animations without purpose.

## Architecture (summary; detail in `.coordinacion/arquitectura.md`)
<<Architecture rules the agents watch: modules and dependencies between them, contract first if there is an API, data
and security rules. Only the project's own; the general ones are not needed.>>

## Review before merging
The product owner must never be the one to detect a technical problem. If the plan contains something improvable, it is
questioned and the plan is fixed, it is not executed in silence.

Each task is reviewed, before merging, by an independent session (not the one that implemented it) with the cuadrilla
method's checklist (`review.md`): deprecated APIs, dependency footprint, dead or duplicated code, security, tests that
test real behavior, true documentation, clean repo, the conventions of this file and, if the task touches session
or per-user data, a check with two accounts. <<The project's own additions to the checklist, if any.>>
The reviewer returns the findings ordered by severity. Nothing is merged with open high or medium severity findings.

## Git
- Commits in English, Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`, and `merge:` for the
  `--no-ff` merges of `task-close`,
  with the subject `merge: <milestone> <area> task <id> <title>` in lowercase except the title, which `task-done` checks).
- NEVER add the AI model as co-author or any attribution line ("Co-Authored-By: Claude", "Generated with ..."). Owner's rule, no exceptions.
- Do not push or create PRs unless the owner expressly orders it. The merge to the base branch (`baseBranch` of
  `.coordinacion/cuadrilla.json`) is done by whoever coordinates the area with `task-close`, after the review.
- After merging: delete the branch and the worktree (`git worktree remove` and `git branch -d`).

## Clean repository
- Leave no test files, loose scripts, obsolete documentation or TODOs without a task.
- If a document stops being true, it is updated or deleted in the same change that invalidates it.
- Plans are deleted when their milestone is merged; the spec is kept up to date.
- No absolute path of anyone's machine in code or documentation.

## Orchestration
- The roles (lead, per-area coordination, implementation, independent review, closing audit) are distributed by the
  cuadrilla method according to the work; there is no fixed hierarchy and each task chooses executor and level in the plan.
- Whoever implements does not decide: the plan arrives closed and reviewed, is executed to the letter and on any gap,
  inconsistency or blocker the work stops and escalates to whoever launched the task. Never improvised.
- The product owner is only asked about product or data decisions. Technical decisions are made by
  whoever coordinates and documented (ADR if architectural).
- Each task ends with a code review by another session before the merge.
