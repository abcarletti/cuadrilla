---
name: cuadrilla-siguiente
description: Opens the next milestone with cuadrilla. Use it when the owner says «jefe, vamos con lo siguiente» or asks to open the next milestone in a project that has .coordinacion/cuadrilla.json. Without that file it does not apply.
---

# cuadrilla-siguiente — «jefe, vamos con lo siguiente»

A short entry point to open the next milestone (`/cuadrilla-siguiente` in opencode, `$cuadrilla-siguiente` in Codex).
It does not repeat the method: the `cuadrilla` skill defines it, and
`{{cuadrilla}}/skills/cuadrilla/method/cycle.md` says how a milestone opens.

1. **Does it apply?** Look for `.coordinacion/cuadrilla.json` at the repository root (`git rev-parse --show-toplevel`).
   If it is missing, this skill does not apply: follow the project's own process as if it had not loaded, and at most
   mention once, in one line, that `cuadrilla-init` (`/cuadrilla-init` in opencode, `$cuadrilla-init` in Codex) can
   set cuadrilla up. Stop here.
2. **Doctor.** `node {{cuadrilla}}/scripts/doctor.mjs --project .` and read every `warn` and `fail` (the `trust`
   checks are about another lead tool: they do not apply here). If the installed version is older than cuadrilla's,
   say so in one line and propose `cuadrilla-init --update`; a `fail` is fixed before opening anything.
3. **Start as the lead.** Read `{{cuadrilla}}/skills/cuadrilla/SKILL.md` («Starting as the lead»), then
   `method/cycle.md` §0: resume half-done work first, stop if the last close is awaiting
   the owner (invoking this command is his go-ahead, unless the audit left him a question), or go to H0.
4. **Open the milestone** following `method/cycle.md` §1.
5. Tell the owner in a few lines which milestone you open and why, and ask only product or data questions.
