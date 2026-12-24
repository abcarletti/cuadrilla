# minimal-project

A tiny Node project (no dependencies) used to walk cuadrilla through one milestone, from the first task to the
closing, with scripts only and no model. `scripts/examples.test.mjs` in the plugin runs exactly these steps in a
temporary folder.

```sh
# 1. A repo of its own, with one commit
cp -R examples/minimal-project /tmp/demo && cd /tmp/demo
git init -b main && git add -A && git commit -m "chore: initial commit"

# 2. Install cuadrilla (English templates) and commit the setup
node <cuadrilla>/scripts/install.mjs --project . --language en
git add -A && git commit -m "chore: set up cuadrilla"
node <cuadrilla>/scripts/doctor.mjs --project .

# 3. In .coordinacion/cuadrilla.json set the following, then commit it:
#      "areas": ["APP"],
#      "commands": { "check": "npm test" },
#      "closing": { "minGreenChecks": 1 }

# 4. Open the milestone, work in a worktree on a branch, and check it
node .coordinacion/scripts/open-milestone.mjs --milestone H1
node .coordinacion/scripts/task-open.mjs --branch feat/h1-double   # add double() and its test there, commit
(cd .cuadrilla/worktrees/feat-h1-double && node .coordinacion/scripts/run.mjs check)

# 5. Close the task: merge, DONE line and evidence
node .coordinacion/scripts/task-close.mjs --task "APP TASK 1" --milestone H1 --branch feat/h1-double --title "double"

# 6. Mark the H1 row of estado.md as **Done**, commit, and close the milestone
node .coordinacion/scripts/close-milestone.mjs --milestone H1
node .coordinacion/scripts/evidence-check.mjs
node .coordinacion/scripts/measure.mjs --milestone H1 --sources claude --claude-dir <empty folder>
```
