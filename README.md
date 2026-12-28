<div align="center">

# cuadrilla

**A way of working with several coding agents: a lead, workers and independent reviewers, with mechanical guards and
shared state in the project.**

You decide the product. The crew plans, builds, reviews and audits.

![version](https://img.shields.io/badge/version-1.0.0-2f6f4f)
![node](https://img.shields.io/badge/node-%E2%89%A5%2022-3c873a)
![license](https://img.shields.io/badge/license-MIT-555)

</div>

---

## How it works

A project is built milestone by milestone. The lead opens a milestone, has its plan written and reviewed, gives each
task to a worker in its own git worktree, has every task reviewed by someone independent before it merges, closes
the milestone with mechanical checks and has the close audited. The owner only answers product and data questions.

```mermaid
flowchart LR
    A["Open"] --> B["Plan"] --> C["Review the plan"] --> D["Task by task:<br/>build, review, merge"] --> E["Close"] --> F["Audit"]
```

- **Shared state in `.coordinacion/`**: a new session of any tool carries on where the last one stopped.
- **Nothing is taken on trust**: `DONE`, `ABIERTO`, `REABIERTO` and `CERRADO` lines are written only by scripts, with
  evidence. A merge needs a green check on the exact code it leaves; a close needs many green runs on the same code.
- **Executors are computed, not remembered**: each task has a level and a type, and `executors.mjs pick` chooses the
  tool and model from the machine's registry, keeping review independent of the author.
- **Small work stays small**: a change that is understood, contained and could be resumed from `git diff` skips the plan
  and the worker: the lead writes it, and it keeps its test, its independent review and every guard.
- **Stack-agnostic**: the method says how to work, not which technology to use; each project's `AGENTS.md` carries
  its own conventions.

The method lives in [`skills/cuadrilla/`](skills/cuadrilla/SKILL.md) as Agent Skills; the guards in
[`scripts/`](scripts/) (Node, no dependencies), copied into each project so they run without the plugin.

## Support

| Tool | As the lead | As a worker or reviewer | State | Checked |
|---|---|---|---|---|
| Claude Code | `/cuadrilla:init`, `/cuadrilla:siguiente` | yes | verified | 2026-12-14, full suite and the minimal example |
| opencode | `/cuadrilla-init`, `/cuadrilla-siguiente` | yes | experimental | adapter installed and probed with opencode 1.15.10 on 2026-12-14; the real trial could not run, see [`docs/pruebas/2026-12-14-opencode.md`](docs/pruebas/2026-12-14-opencode.md) |
| Codex | `$cuadrilla-init`, `$cuadrilla-siguiente` | yes | experimental | from docs, not run |

`experimental` executors are not picked unless the project's `executors.allowed` names them. Sessions are launched and
watched with Herdr (`hc`). Without it the lead works as a single executor and delegates with its own tool.

### Known limits

- **Denied commands are a best-effort list, not a sandbox.** The commands denied to workers (`git push`, `rm -rf`,
  `sudo`, the Docker prunes) are lists of command prefixes in each tool's permissions (Claude Code's
  `--disallowedTools`, opencode's worker file, Codex's user rules), with asks for some ways around them: a command
  wrapped in a script can get past them. Workers run as you, with your keys, so nothing here stops a determined push.
  Advice: keep push credentials away from worker sessions where you can, protect the base branch on the remote, and
  rely on cuadrilla's merge guards for the rest.
- **opencode is not verified.** The trial with a real model could not run: free models refused opencode 1.15.10
  (`Update OpenCode to the latest version to use free models`, HTTP 426), so no denied call was exercised. Whether the
  `edit` denials on absolute paths hold is unproven; `executors.mjs probe` says so. It stays `experimental` until a
  trial passes after an opencode upgrade. Also seen in that trial: `opencode run` exits 0 even when the model call
  fails, so a worker's exit code is not trustworthy (check its branch with `task-verify.mjs`).
- **Codex is untested.** Its command and rules come from the documentation, not from a run. Two limits:
  - --add-dir '<main>/.git' lets a Codex worker write .git/config and .git/hooks, so it can switch off the hook guards; the merge guards in task-close and the review still apply.
  - The rules live in the Codex user layer: they also block git push, rm -rf, sudo and the Docker prunes in every Codex session of the owner, in every project.
- **Changes to the guards need an independent review.** The exemptions of the installer's own commit run from the
  project's copy of the scripts, and a branch that changes `commands.check` sets its own bar (the merge guard prints
  the old and the new command). The defence is the independent review of every change under the guards' paths.
- **The hook can be disabled by editing it.** Emptying, renaming or changing the mode of the versioned hook disables
  it for that same commit; review watches for it.

## Install

Requires Node ≥ 22, git and access to the private repository (an SSH key, or `gh auth login` and
`gh auth setup-git`).

### Claude Code

Inside a Claude Code session:

```
/plugin marketplace add abcarletti/cuadrilla
/plugin install cuadrilla@cuadrilla
```

Choose **user scope** and restart the session. From a terminal:

```sh
claude plugin marketplace add abcarletti/cuadrilla
claude plugin install cuadrilla@cuadrilla --scope user
```

Without an SSH key, export `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` to install and update from `/plugin`.

**Check it:** open a session in any git repository and type `/cuadrilla:init`. It must run `doctor.mjs` and report
what it finds without writing anything.

### opencode and Codex

Both read the method as Agent Skills from `~/.agents/skills/`. Clone the repository once, run the adapter installer
from the clone, and restart the tool:

```sh
git clone git@github.com:abcarletti/cuadrilla.git ~/cuadrilla
node ~/cuadrilla/scripts/adapter-install.mjs --tool opencode    # or --tool codex
```

It links the skills to the clone, writes `cuadrilla-init` and `cuadrilla-siguiente`, and adds the opencode commands
or the Codex rules file; it touches nothing it did not write (`--dry-run` shows the plan). Run it again after every
`git pull` in the clone. In a project, `install.mjs --project . --opencode [--ui]` also adds `$schema` (and the
Playwright MCP server with `--ui`) to `opencode.json`. Then run `/cuadrilla-init` in opencode or `$cuadrilla-init` in
Codex; `doctor.mjs` warns when the adapter is missing.

### Uninstall

On the project's main tree, clean and with no milestone open (`--dry-run` first shows what goes and what stays):

```sh
node ~/cuadrilla/scripts/uninstall.mjs --project .
```

It takes out what the installer put in and is still as installed. Your records in `.coordinacion/` and anything you edited
stay, and it names the commands of the project that still call a deleted script. Commit the result yourself. From the
machine: `claude plugin uninstall cuadrilla@cuadrilla --scope project` for Claude Code, and `adapter-install.mjs --tool <tool>
--remove` for opencode or Codex.

## Use

| Command | What it does |
|---|---|
| `/cuadrilla:init` | Looks at the project, shows what is missing and sets cuadrilla up with your go-ahead |
| `/cuadrilla:siguiente`, or «jefe, vamos con lo siguiente» | Opens or resumes the next milestone and takes it to its close |
| `/cuadrilla:init --update` | Updates a project after updating the plugin (never with a milestone open) |
| `node .coordinacion/scripts/executors.mjs probe` | Checks each executor without calling a model: binary, version, command shape, models and, for opencode, the worker permissions |
| `node .coordinacion/scripts/measure.mjs --milestone <H>` | What a milestone cost: API-equivalent dollars, tokens and hours per role and model, from the session logs |

The full list of scripts, with their flags and exit codes, is in [`docs/reference/cli.md`](docs/reference/cli.md). A
walkthrough of one milestone with no model is in [`examples/minimal-project`](examples/minimal-project/README.md).

A project without `.coordinacion/cuadrilla.json` is never touched. Coming from 0.6, read
[`docs/migration-0.6-to-1.0.md`](docs/migration-0.6-to-1.0.md) and the [`CHANGELOG.md`](CHANGELOG.md).

What the setup adds to a project:

```
.coordinacion/
├── cuadrilla.json        configuration
├── cuadrilla-lock.json   a hash per installed file, to spot hand edits
├── estado.md             where the project is and how to go on
├── decisiones.md · arquitectura.md · negocio.md · pendientes.md · flujo-agentes.md
├── auditorias/ · evidencias/
├── scripts/              the guards
└── hooks/                pre-commit and pre-merge-commit
AGENTS.md · PRODUCT.md · DESIGN.md (with UI)
```

## When something goes wrong

```sh
node <cuadrilla>/scripts/doctor.mjs --project .
```

It checks Node, git, `cuadrilla.json`, the installed version, the hooks (present, linked, executable), guards edited by
hand, the executor registry, `hc`, the folder trust, long files in `.coordinacion/`, worktrees in the old place, and that merges into the
base branch are `--no-ff` (so update the base with `git pull --ff-only`, not a plain pull). Every guard that refuses
ends with a `next:` line that says what to do. Exit codes: 0 fine, 1 check failed, 2 usage or wrong state, 3 environment
fault, 75 lock or machine busy, 124 deadline ran out.

## Philosophy

- The owner decides product and data; the crew decides everything technical and writes down why.
- Short sessions with one job each, and an independent review before every merge.
- Guards are scripts, so quality does not depend on any model's obedience.
- Git and `.coordinacion/` are the truth, not messages.

## Contributing

```sh
npm test                              # the guards' tests
claude plugin validate ./ --strict    # the plugin manifest
node scripts/version.mjs              # one version in every manifest
```

Rules for working on this repository are in [`AGENTS.md`](AGENTS.md).

**Publishing a version** (the owner): `node scripts/version.mjs set <semver>`, the three commands above green, merge to
`main`, `git push`, then on each machine `/plugin marketplace update cuadrilla` and restart. Without a new `version`,
Claude Code does not see the change.

**Trying changes without publishing**: install from the local copy, which loads the files as they are:

```
/plugin marketplace remove cuadrilla
/plugin marketplace add ~/Proyectos/cuadrilla
/plugin install cuadrilla@cuadrilla
```

Local and GitHub share the name `cuadrilla`: remove one to add the other, or Claude Code answers
`Cannot add marketplace "cuadrilla": its source doesn't match its extraKnownMarketplaces entry`.

## License

[MIT](LICENSE).
