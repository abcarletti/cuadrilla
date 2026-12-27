# Working on a task

**Goal.** Turn one task of a closed plan into small, tested commits on its own branch, ready for review.

**Why.** Work that is tested first, verified with real output and kept on its own branch can be reviewed and merged by
someone who was not there. Guessing where the plan is silent is the most expensive mistake a worker can make.

**Done when** the branch has the task's commits, the package's tests and `run.mjs check` (not in a `batch` task) are green in the worktree,
`task-verify.mjs` passes, and the parent has the `DONE` line.

## How to work

- **Test first.** Write the test that fails, watch it fail for the right reason, write the least code that makes it
  pass, commit. A test that would pass without the change proves nothing.
- **A closed plan.** What another session executes contains no «consider», «decide», «either … or» and no step that
  forces a guess. Each task names its files, signatures, values, commands and expected output, its `level` and its
  `type`. Whoever writes a plan verifies every API and version it cites with tools, never from memory.
- **A gap is a stop.** If the plan is missing something, contradicts the code or asks for something that looks wrong,
  stop and send `JEFE: BLOQUEADO <what, what you tried>`. Do not choose between options, widen the scope or fix
  something else on the way.
- **Verify before saying done.** Nothing is done without the command's output in front of you. Long output goes to a
  file; read the summary.
- **Debug the cause.** Find why it fails before changing anything. A measure that hides a symptom (a retry, a longer
  wait, fewer workers) without a proven cause goes into `pendientes.md`, in the same commit, with the experiment that
  would confirm or remove it.
- **One worktree per task, small commits.** Only in the worktree the brief names. Conventional Commits, no AI
  attribution. Worktree and branch are deleted when the task merges.
- **Environment faults are not task failures.** `run.mjs` exit 3 (exit 126 or 127, or a command that cannot start)
  means the environment is broken: say so and fix the environment. Inside `sh -c "make check"` a missing binary exits
  2 through `make`; that is a red like any other.
- **Clock limits.** `run-with-deadline.mjs` exit 124 means the deadline ran out, not that a test failed; exit 75 means
  another process holds the lock. Read its `next:` line.
- **Task size.** Work on the same topic or file goes into one task: each task has a fixed start-up, read and review cost.
- **Planning in proportion.** Outside the fast lane, a small milestone gets one planner and one plan-review pass; several areas get one planner
  per area, in parallel, all before the opening; light tasks get a short entry (`method/cycle.md` §1).
- **Versions and APIs** are checked with tools (`npm view`, `go doc`, the library's docs), never from memory.
- Long jobs on macOS run under `caffeinate -i -t <seconds>`; a hang of a round duration is first a suspect of sleep.

## Context, the main cost, because every turn rereads it

- A task fits in about 100 k tokens of its worker; if it does not, the plan splits it.
- Read the brief, the project's `AGENTS.md` and only the files the task touches (by line ranges), not the whole plan
  or whole folders.
- One call per step: commands done together run chained in one call.
- Long output (check, e2e, diffs, reports) goes to a file. Browser checks save screenshots to
  `.cuadrilla/reports/` of the main worktree; do not dump accessibility trees into the context.

## Practices that hold in any stack

The method names no language or framework: you know the stack's idioms, apply them. The project's `AGENTS.md` adds what
is specific to it (commands, conventions, linters); where it is silent, follow the stack's established practice and
its official docs for the installed version.

**Code.** The stack's formatter, and its linter with warnings as errors. A silenced warning names the rule and the
reason next to it; one that no longer silences anything is deleted. The logic lives apart from UI, I/O and OS APIs, so
it is tested without them. Errors are values the caller can tell apart, handled once, never compared by text; input
the user, the disk or the network can produce never crashes the program. Output whose order reaches a user, a file or
a test is deterministic. Toolchain and dependency versions are pinned (lockfile committed).

**Data.** Versioned, reviewable migrations; never push a schema directly outside development. Constraints live in the
database (not null, unique, foreign keys, checks). Isolation between users or organisations is tested with two
accounts, not assumed. Never ask for another connection inside a transaction. Times stored with their zone; ids that
cannot be enumerated through the API.

**Auth and session.** Anything touching session, login or per-user data is tried with two accounts in the same browser
and in two tabs. Permissions are checked on the server. Secrets stay out of the repository, logs, queues and error
messages.

**Dependencies.** Nothing deprecated, unmaintained or unused; a deprecation lint in each language. Measure the
footprint before adding one and consider a lighter option or your own code. Development tools stay out of production
dependencies.

**Contract first.** Between front and back the contract changes first and the rest is generated or typed from it.
Generated code is versioned and a guard checks it is current. The area that serves the contract owns it.

**Tests.** Behaviour, not implementation, through the public API; integration against real services where the risk is
the integration. Edge cases the code promises to survive have a test (missing, empty, malformed, not UTF-8, broken
link). Temporary folders, never the real home; no sleeps to wait, but clocks, channels or explicit synchronization. One
check command (`commands.check`) green before every merge, run by whoever merges (with `commands.checkTask`,
`run.mjs check-task` covers what the task affects until a full check is due). A merge that touches `e2eTriggers`
runs the e2e of what it touched (`commands.e2eTask`), not the full one; the full e2e and stress run once per
milestone, at the close (or earlier on the milestone's integration branch, if the code is the same).

**Repository.** No loose files, test scripts, TODOs without a task or stale documents: a document that stops being
true is updated or deleted in the same change. A milestone's plans are deleted when it is merged.
