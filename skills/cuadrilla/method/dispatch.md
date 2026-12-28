# Dispatch: who does each task, and how sessions run

**Goal.** Give every task and review to a suitable executor, launch it where the owner can see it, hear back from it,
and keep the cost of context low.

**Why.** The method says how work is done, not who does it. A computed choice is cheaper and more consistent than a
choice made from memory, and keeps review independent of the author.

**Done when** every assignment of the milestone is in `asignaciones.jsonl` with its result, and no session the lead or
a coordinator opened is left running.

## What the plan says

Each task has a `level` (`light`, `medium`, `strong`, `max`; the plan may write `ligero`, `medio`, `fuerte`, `maximo`)
and a `type` (`mecanica`, `patron`, `seguridad`, `diseno`, `docs`, `otro`). It never names a tool or a model.

## The registry

`~/.config/cuadrilla/executors.json` lists the executors of this machine: their command template, billing (`free`,
`subscription`, `metered`), provider, the model for each level, how many may run in parallel, their features and
whether they are `verified` or `experimental`. `executors.mjs detect` creates and updates it; it never overwrites a
key the owner changed and never deletes an executor whose binary is gone (it marks it `missing`). Show the owner the
proposal the first time and when a new executor appears. `executors.mjs list` shows it.

Run `executors.mjs probe` after `detect` and after updating a tool. It checks each executor without calling a model
(binary, version, command shape, listed models, and for opencode the resolved worker permissions) and records the
result; `pick` never chooses an executor whose probe failed. It cannot prove that the worker cannot edit its brief:
that is checked on a real run.

## Choosing

```
node .coordinacion/scripts/executors.mjs pick --role <role> --level <level> --type <type> --milestone <H> \
  [--task <t>] [--implemented-by <executor>/<model>] [--brief <absolute path>] [--override "<reason>"] [--json]
```

Roles: `implementer`, `reviewer`, `planner`, `plan-reviewer`, `design-reviewer`, `auditor`. It answers with the
executor, model, provider, the filled command and the reason. Its policy, in order: the project's `executors.allowed`;
executors with the level (and the `design` feature for `diseno`); independence (a reviewer from another provider than
the implementer, else another model, else a separate session; `seguridad` reviews at `strong` or above; the auditor at
the highest level, from another provider than most of the milestone); the project's `executors.prefer`; one `strong`
implementation per milestone; history (an executor with repeated high or medium findings in a type stops getting it);
`maxParallel`; cost (free, then subscription, then metered).

Follow its answer. Deviate only with `--override "<reason>"`, which stays on record. What the owner says rules, by
message or in `cuadrilla.json`. With no candidate it exits 1 with a `next:` line. To fill the command of another
executor: `executors.mjs command --executor <id> --level <level> --brief <absolute path>`.

## Recording

After each assignment (`--status open`) and when it ends:
`executors.mjs record --milestone <H> --task <t> --role <role> --executor <id> --model <m> --level <level> --type <type>`
with, as they apply, `--of <reviewed executor>` (required for reviewers), `--status open|green|red|env-fault`,
`--first-try true|false`, `--findings high=N,medium=N,low=N` (of the first round), `--causes <list>`, `--rounds N`, `--minutes N`, `--cost-usd N`, `--reason "<r>"`.
The implementer's and the reviewer's lines also carry `--branch <task branch> --worktree <absolute worktree path>`:
`measure.mjs` finds their sessions by that path. A finished review without findings, causes and rounds is refused: they feed `pick` and `measure`.

## Launching

1. Fill the brief (`briefs/<kind>.md`) into `.coordinacion/encargos/<milestone>-<id>.md` on the main worktree.
2. `pick … --brief <absolute path of that file>`; the command only says «read and carry out» that file, so no text is
   escaped through the shell. Launch the command exactly as `pick` gives it: for opencode, its prefix loads the
   worker's permissions (written by `pick` into `encargos/`) and keeps the project's `opencode.json` out.
3. Launch with Herdr, visible to the owner:

```
hc run --bg --name <milestone>-<role>-<id> --cwd <worktree> --label herdr.space=<space> --label herdr.tab=<tab> \
  --label cuadrilla.task=<task> --label cuadrilla.branch=<branch> -- env CUADRILLA_ROLE=<role> sh -c '<command from pick>'
```

Read your own `herdr.space` and `herdr.tab` once with `hc get --json "$HC_TERMINAL_ID"`; without them nobody sees the
session. If the first message was not sent, read the screen (`hc read`) before sending anything again. Coordinators
also get `--outlive-parent`, so they survive if the lead's session ends; workers and reviewers die with their parent.

## Hearing back

- Sessions report with `hc send <parent> '<line>'` (`SKILL.md`, Messages). The parent writes its own id, already
  expanded, into the brief as `{{parent}}`; the absolute path of the `cuadrilla` skill folder (with `method/` and
  `briefs/`), as `{{cuadrilla}}`.
- Every wait has a deadline: `hc wait --children any --timeout <heartbeat.staleMinutes × 60>`. One wait for all
  children, never one per session, never `sleep` in a loop. A timeout is the moment to look: `hc ls`, the last commit
  of each branch, `hc read --lines <n> <t>` of whoever is not moving. Then nudge, interrupt or escalate.
- `hc kill <t>` only what you launched: a task's worker and reviewer once it merges or is deferred, others once read.

## Heartbeat and attention

The lead launches one heartbeat when the milestone opens and stops it at the close:

```
hc run --bg --no-notify --outlive-parent --name <milestone>-heartbeat --cwd <main worktree> \
  -- node .coordinacion/scripts/heartbeat.mjs --hc "$HC_TERMINAL_ID" [--hc <coordinator terminal>]...
```

Add one `--hc` per live coordinator; relaunch it when a coordinator is added or handed over. It costs no tokens. For
every session labelled `cuadrilla.task` it names a state: `working`; `waiting-permission`
(escalate); `stalled`, with no commits and no turn change for `staleMinutes` (nudge); `zombie`, gone with its branch
unmerged, with no green record in `asignaciones.jsonl` for its task and no live session on the same branch (escalate);
`awaiting-merge`, the same but with a green record or a live reviewer on the branch: the normal state between DONE
and `task-close` (no action). A `LATIDO:` message is handled like an expired deadline. An escalation left unattended for
`repeatMinutes` goes to `ATENCION.md` through `attention.mjs add --kind blocked`, which also notifies the owner's
desktop. `attention.mjs list` and `clear --index <n>` manage it.

## Permissions without supervision

Sessions run unattended, so the denied list travels in each executor's launch command, not in a project settings file:
a project rule would also bind the lead and the owner. Everywhere the same three tiers apply:
- allowed: editing and running commands inside the worktree;
- denied: `git push`, `rm -rf`, `sudo`, `docker system prune`, `docker volume prune`; the lead or the owner pushes;
- anything else: ask, and the heartbeat reports the session as `waiting-permission`.

How each tool enforces them:
- **Claude Code** (verified): the denied list is `--disallowedTools` in the template's command.
- **opencode** (experimental): the command starts with a fixed prefix that loads the worker's permissions from
  `encargos/opencode-worker.json` and sets `OPENCODE_DISABLE_PROJECT_CONFIG=1`, so the project's `opencode.json` cannot
  reorder or undo them; with no file, everything is denied. The file denies the commands above, edits to the brief and
  to the method's skills, and any directory outside the worktree (the brief and the skills stay readable); the commands
  that may hide a denied one, and web access, ask. `pick` and `command` write it at launch. The owner's global
  configuration still loads: `probe` checks the result on this machine. That the `edit` denials hold on absolute paths
  is unproven; the unchanged hash of the brief after a real run is the proof. `opencode run` exits 0 even when the
  model call fails: judge a worker by its branch (`task-verify.mjs`), not by its exit code.
- **Codex** (experimental, from the documentation): the sandbox is `workspace-write` with approval on request, and the
  denials live in `~/.codex/rules/cuadrilla.rules` (written by `adapter-install`). Two limits: `--add-dir '<main>/.git'`
  lets a worker write `.git/config` and `.git/hooks`, which can switch off the hook guards; and the rules sit in the
  user layer, so they also block the owner's own `git push` in every Codex session.

The lists match command prefixes: best effort, not a sandbox (a shell script can get past them).
Workers run as the owner, with his keys: he should keep push credentials away from worker sessions where possible and protect the base branch on the remote; the merge guards cover the rest.
Executors marked `experimental` are not picked unless `executors.allowed` names them;
`doctor.mjs` warns about a `claude` template that lacks the list and an opencode one without its worker prefix, which
`pick` never chooses and `command` refuses.
Permission checks are never switched off. Folder trust for the project, which covers its worktrees, is settled before
launching; `doctor.mjs` reports it. Without `hc` there is a single executor: the lead's own tool, delegating its own
way if it can; say so at the start.

## Context costs

Most of the cost is rereading context, so: a coordinator hands over every 3 merged tasks; a plan has at most 10 tasks;
a task fits in about 100 k tokens; the lead clears its context after opening and after closing a milestone; long
output and screenshots go to files; one wait with a deadline; one call per step; a coordinator does not reread others'
work (diffs and code belong to the worker and the reviewer) and reads only summaries, counts and verdicts.
