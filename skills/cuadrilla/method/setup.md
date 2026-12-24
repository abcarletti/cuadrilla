# Setting cuadrilla up in a project

**Goal.** Look at a project as if starting from scratch, show the owner what is there, what contradicts itself, what
is missing and what is left over, and, only with his go-ahead, set cuadrilla up or update it on its own branch.

**Why.** Guards and reviews are only as good as the commands and documents they rely on. A setup built on a false
`AGENTS.md` or a check that does not pass makes every later milestone pay for it.

**Done when** the owner approved the proposal, the setup branch is merged with his go-ahead, `doctor.mjs` shows no
`fail`, and `estado.md` points to the next milestone (H0 if something is missing).

## 1. Diagnose without changing anything

Run `node <cuadrilla>/scripts/doctor.mjs --project .` first. During the diagnosis nothing is modified: no files,
branches, dependencies or services. Every claim comes from a file read or a command run; say what could not be
checked. Read whole, at the repository root:

1. Agent instructions: `AGENTS.md`, every tool-specific instruction file next to it, and those in subfolders. Compare
   them line by line unless one imports the other. If `.coordinacion/` exists, read all of it.
2. Product and design: `README*`, `PRODUCT.md`, `DESIGN.md`, `docs/` by titles, loose notes at the root.
3. Manifests and lockfiles, build and test configuration, CI, existing hooks (`.husky/`, `lefthook.yml`,
   `core.hooksPath`).
4. History and live work: `git log --oneline -30`, branches, worktrees, `git status`, the default branch. Open
   branches and worktrees are work in progress: note them, do not touch them.
5. Code by sampling, to test what the docs claim.

Deduce the real stack (from manifests, not docs), the commands with their origin, the kind of UI per app (web, mobile,
none) and the conventions that the code, its linters and its CI already follow, to write in `AGENTS.md`.

**Missing pieces**, each «present» (with its proof), «missing» or «partial»: `.coordinacion/` and `cuadrilla.json`;
the guards; one `AGENTS.md` as the single source; `PRODUCT.md`; `DESIGN.md` if there is UI; one check command green
today that calls `evidence-check` and `skip-check`; the UI detector for web UI; `repeat` templates per runner; a
deprecation lint; an unused-dependency check; e2e; stress. The setup provides the first ones; the rest go to H0.

**Inconsistencies**: a statement another source contradicts, each with both sources quoted and which one should rule.
Docs against manifests (every framework and version they name), docs against the folder tree, documented commands
against real scripts, docs against later ADRs, generated files describing the initial state.

**Leftovers**: stale docs, loose summaries that are state or decisions, tool-specific files duplicating `AGENTS.md`,
unused scripts, plans of finished milestones. What moves where and what is deleted is technical: you decide.

**Areas**: one per part of the repository that can move in parallel. One app, one area (`APP`); backend and frontend
talking through a contract, `BACKEND` and `FRONTEND`; separate web and mobile, `WEB` and `MOBILE`. No area without
planned work.

## 2. Report and stop

One message, in the owner's language: what there is; inconsistencies; missing pieces (present, missing, partial; setup
or H0); leftovers; the proposal file by file (create, rewrite, reduce, move, delete); the technical decisions taken
(areas, commands, what goes to H0, why); questions to the owner, only product or data, with options and a
recommendation, or «none». Then stop until he gives the go-ahead.

## 3. Set up, after the go-ahead

1. `node <cuadrilla>/scripts/task-open.mjs --branch chore/cuadrilla-init --base <default branch>` (on an update,
   `chore/cuadrilla-update` from `baseBranch`): a worktree in `.cuadrilla/worktrees/`.
2. `node <cuadrilla>/scripts/install.mjs --project <worktree> [--update | --language <es|en>] [--dry-run] [--opencode [--ui]]`. It copies
   the guards to `.coordinacion/scripts/`, the hooks to `.coordinacion/hooks/` and links them (into an existing hook
   file with one marked line, or through `core.hooksPath`; with `.husky/` or lefthook it stops and says what to add,
   then `--skip-hooks`), adds the machine-state files to `.gitignore`, adds only missing keys to `cuadrilla.json`,
   writes `cuadrilla-lock.json` with a hash per file and the files it touched outside `.coordinacion/` as `managed`. An
   existing `AGENTS.md` gets the method block (between `cuadrilla:method` markers, in `language`) that points any tool
   to this skill, again on every update if it was deleted. With opencode, `--opencode` adds `$schema` to
   `opencode.json` and `--ui` the Playwright MCP server, for the lead's and owner's sessions; it rewrites the file
   whole (2-space indent, duplicate keys collapsed), and leaves `opencode.jsonc` or a file that is not a JSON object
   alone and exits 1. It writes no permission list (see
   `dispatch.md`). It does not commit, does not fill templates, never changes an existing value, and does not overwrite
   a guard edited by hand (it reports it and exits 1). It refuses, writing nothing, if a milestone is open, the main
   worktree is off the base branch, or the target is dirty.
3. Fill the `<<…>>` gaps of the templates and set `cuadrilla.json`: `areas`, `baseBranch` (the default branch),
   `keepBranches` (the open branches found, by exact name), `language` (chosen at setup, `es` or `en`: it is the
   language of `.coordinacion/`, the installer's `--language`; an update never changes it), `commands.check` (the one check if it exists
   and passes today, run here before fixing it; otherwise the closest real command, and H0 turns it into the one
   check; never an invented command), `e2e` and `stress` (real, `null` for H0, or `false` when the
   owner decided the project does not have them), `e2eTriggers`, `closing` (list every env
   file the project uses in `envFiles`, the variables that trim tests in `forbiddenEnv`, the stress seed in
   `seedPattern`), `repeat`, `tests.expectedSkips` (from `skip-check.mjs --print`), and `tests.skipPatterns` when
   the tests are not JS/TS, Go or Rust (their files and their skip and only patterns: `skip-check` warns while it
   recognizes no test file). A CI that runs the check checks out the whole history (`fetch-depth: 0` in GitHub
   Actions): `evidence-check` refuses a shallow clone.
4. If there is no executor registry: `executors.mjs detect` and show the owner the proposal.
5. Set `commands.worktreeSetup`. Tools that walk the tree without reading `.gitignore` (linters, test runners, bundlers,
   watchers, `.dockerignore`) must skip `.cuadrilla/`: list the ones to change; it is code, so it goes as step 6 says. An
   unused-export detector: ignore exports in `.coordinacion/scripts/lib/`, add `.coordinacion/scripts/*.mjs` as entries.
6. If something is missing, an H0 plan with one task per piece, under the project's plans folder.
7. Commit first, `chore: set up cuadrilla <version>` (or `update cuadrilla to <version>`), no attribution. Then, if the
   setup changed code (anything outside `.coordinacion/` and `docs/`), `run.mjs check` in the worktree: it checks
   committed code. Merge `--no-ff` only with the owner's go-ahead.

## Adopting an existing `.coordinacion/` without `cuadrilla.json`

Integrate, never overwrite: each file keeps its content and gains the template sections it lacks. Old status lines
without evidence stay above the marker `<!-- evidencia obligatoria desde aquí -->`. Duplicate own guards go in H0.

## Updating

`init --update` repeats the diagnosis on what is there now, adds a «Versions» section to the report (cuadrilla,
project, scripts that change) and stops for the go-ahead. It never runs with a milestone open. A project with `language: "en"` writes the `estado.md` marker as
`<!-- evidence required from here -->` and its heading as `## Where to continue` (Spanish: `<!-- evidencia obligatoria
desde aquí -->`, `## Por dónde continuar`). From 0.6 to 1.0, follow
`docs/migration-0.6-to-1.0.md` of the cuadrilla repository. The rule: anything that needs a code change outside
`.coordinacion/` and `docs/` goes in the first task of the next milestone, never in the update branch, where it would
be code after the close. The update branch holds only the installer's output plus edits under `.coordinacion/` and
`docs/` that need no code change to stay green (plans' models to levels, `tests.expectedSkips` from
`skip-check.mjs --print`, `commands.e2eTask`); those may share the installer's commit. `commands.*` and `repeat.*`
stay as they were whenever the project's tests, Makefile, CI or hooks depend on them. The first task points them,
with that code, at `.coordinacion/scripts/run-with-deadline.mjs`, removes the own `run-with-deadline` and the guards
the new ones replace, and closes through `task-close`, judged with the merged tree's check command.

## The adapter of opencode and Codex (once per machine and tool)

These tools find the method as Agent Skills in `~/.agents/skills`. From a clone of cuadrilla, run
`node <cuadrilla>/scripts/adapter-install.mjs --tool opencode|codex [--dry-run]` once per machine and tool, and again
after every update of the clone. It links the `cuadrilla` skill (and `impeccable` if installed), writes
the `cuadrilla-init` and `cuadrilla-siguiente` skills, and adds the opencode commands or the Codex rules file. It
refreshes its own links after an update or a moved clone, removes the links of retired skills and never touches a file or link it did not write: it reports
it and exits 1. `doctor` warns when the adapter is missing.
