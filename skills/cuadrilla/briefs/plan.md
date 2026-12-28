# Brief: plan milestone {{milestone}}

**Goal.** Write the closed plan of {{task}} (an area, or the whole milestone) at {{plan}}, so that executors can carry
it out without deciding anything.

**Why.** The plan is executed literally by sessions that do not decide. A gap means someone guesses, and guesses
wrong. A short context keeps the plan cheap: it costs ten times more written at 700 k tokens than at 150 k.

**Done when** {{plan}} is written, every task is closed, and {{parent}} has its path, the task count and any open
product or data question.

## Your assignment

- Write in {{worktree}}, on {{branch}}. Commit only if the parent asked.
- Clock limit: {{deadline}}. Limits: {{limits}}.
- Report to {{parent}} with `hc send {{parent}} '<line>'`.

**Read first.** The project's `AGENTS.md` whole; `.coordinacion/` (`estado.md`, `decisiones.md`,
`arquitectura.md`, `negocio.md`, the `pendientes.md` entries for this milestone, `cuadrilla.json`); the milestone's
section of the spec and the decisions the parent passed on; `{{cuadrilla}}/method/work.md` and
`{{cuadrilla}}/method/cycle.md` §1. Of the code, only the files your tasks touch and the contract, found with search and read by
line ranges. Never whole folders.

## What a plan has

- A goal, a why and a done criterion for the plan, then the tasks.
- Per task: files, signatures, names, values, commands and expected output; a `level` (`light`, `medium`, `strong`,
  `max`) and a `type` (`mecanica`, `patron`, `seguridad`, `diseno`, `docs`, `otro`). No tool or model names.
- Per task too: its **requirements**, `R1`, `R2`…, what the owner or the spec asks in their exact words (texts, messages,
  examples), with the source, never a paraphrase.
- And **tests first**, each condition with its input, its result and what must not happen, and the previous behaviour that must
  hold in each existing command, endpoint or screen that shares the code it changes; the docs and comments
  it makes false; a file and a test of the project to imitate; the tasks it depends on (or none).
- No «consider», «decide», «either … or», and no step that forces a guess.
- A `light` task of type `mecanica` or `docs`: a short entry, its requirements, files, command and expected
  output, in five to ten lines. Anything touching disk, configuration, session, permissions or user data is not `light`.
- At most 10 tasks; each fits in about 100 k tokens of its worker; at most one `strong` implementation in the whole
  milestone (the one that sets a pattern). If it does not fit, tell the parent to split the milestone.
- Interfaces between areas explicit.
- UI tasks cite the parts of `DESIGN.md` they touch.
- Every API, option and version you cite verified with tools, all in one scratch module; dependency footprint
  measured; nothing deprecated.

Technical choices that are open, you decide and write down with their reason. Product or data that the spec does not
settle, you do not invent: list them for the parent.

## Corrections

When the parent passes the plan review's findings and its decisions, apply each one in place (no addenda), keep the
task structure, and do a final consistency pass. If you disagree with a correction, do not apply it silently: list it
with your reason. After an owner's answer, edit only the affected tasks.

## Report

No AI attribution. Times from `date`. Then:

`hc send {{parent}} 'DONE {{plan}} — <N> tasks; open questions: <file or none>'`
