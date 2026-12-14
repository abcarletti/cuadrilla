<div align="center">

# cuadrilla

**A way of working with several coding agents: a lead, workers and independent reviewers, with mechanical guards and
shared state in the project.**

You decide the product. The crew plans, builds, reviews and audits.

![version](https://img.shields.io/badge/version-1.0.0--alpha.1-2f6f4f)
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
- **Stack-agnostic**, with optional stack skills for Go, Expo, Next.js and NestJS.

The method lives in [`skills/cuadrilla/`](skills/cuadrilla/SKILL.md) as Agent Skills; the guards in
[`scripts/`](scripts/) (Node, no dependencies), copied into each project so they run without the plugin.

## Support

| Tool | As the lead | As a worker or reviewer | State |
|---|---|---|---|
| Claude Code | `/cuadrilla:init`, `/cuadrilla:siguiente` | yes | verified |
| opencode | — | through the executor registry | planned for 1.0b |
| Codex | — | through the executor registry | planned for 1.0b |

Sessions are launched and watched with Herdr (`hc`). Without it the lead works as a single
executor and delegates with its own tool.

**Known limit.** The commands denied to workers (`git push`, `rm -rf`, `sudo`, the Docker prunes) are lists of
command prefixes in each tool's permissions (Claude Code's `--disallowedTools`, opencode's worker file, Codex's user
rules), with asks for some ways around them. They are best effort, not a sandbox: a command wrapped in a script can get
past them. The real backstop is that workers have no push credentials, branch protection on the remote, and
cuadrilla's merge guards.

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

Planned for 1.0b: they will read the same skills through `~/.agents/skills/`.

## Use

| Command | What it does |
|---|---|
| `/cuadrilla:init` | Looks at the project, shows what is missing and sets cuadrilla up with your go-ahead |
| `/cuadrilla:siguiente`, or «jefe, vamos con lo siguiente» | Opens or resumes the next milestone and takes it to its close |
| `/cuadrilla:init --update` | Updates a project after updating the plugin (never with a milestone open) |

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
hand, the executor registry, `hc`, the folder trust for the project and its worktrees folder, and that merges into the
base branch are `--no-ff` (so update the base with `git pull --ff-only`, not a plain pull). Every guard that refuses
ends with a `next:` line that says what to do. Exit codes: 0 fine, 1 check failed, 2 usage or wrong state, 3 environment
fault, 75 lock busy, 124 deadline ran out.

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
