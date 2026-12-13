# Cuadrilla 1.0 frente al estado del arte (2026-12-13)

Informe de investigación para el diseño `docs/diseno/2026-12-13-cuadrilla-agnostica.md`.

**Cómo se ha hecho.** Para cada proyecto se ha leído el README actual del repositorio con `gh api repos/<r>/readme` y se ha comprobado su actividad (estrellas, último push, licencia, archivado). Las páginas de documentación se han consultado con WebFetch y los issues con `gh search issues`. No hay nada sacado de memoria. Los datos de actividad son del 2026-12-13.

## 0. Qué sigue vivo

| Proyecto | Repo | ★ | Último push | Licencia | Estado |
|---|---|---|---|---|---|
| superpowers | obra/superpowers | 337k | 2026-12-12 (v7.1.0) | MIT | Vivo, muy activo |
| BMad Method v7 (+ bmad-loop) | bmad-code-org/BMAD-METHOD, bmad-code-org/bmad-loop | 56k / 211 | 2026-12-13 | MIT | Vivo; bmad-loop en beta abierta |
| GitHub Spec Kit | github/spec-kit | 155k | 2026-12-11 | MIT | Vivo |
| OpenSpec | Fission-AI/OpenSpec | 77k | 2026-12-13 | MIT | Vivo |
| Gas Town + Beads | gastownhall/gastown, gastownhall/beads | 19k / 30k | 2026-11-14 / 2026-12-13 | MIT | Vivos |
| Task Master | eyaltoledano/claude-task-master | 29k | 2026-12-02 | MIT + Commons Clause | Vivo |
| Orchestrator.inc (antes Composio Agent Orchestrator) | OrchestratorInc/agent-orchestrator | 16k | 2026-12-13 | Apache-2.0 | Vivo; ahora producto de escritorio |
| Bernstein | sipyourdrink-ltd/bernstein | 1,2k | 2026-12-13 | Apache-2.0 | Beta, un solo mantenedor |
| ruflo (antes claude-flow) | ruvnet/ruflo | 84k | 2026-12-13 | MIT | Vivo |
| OmO (antes oh-my-opencode) | code-yeongyu/oh-my-openagent | 72k | 2026-12-13 | SUL-1.0 (no OSI) | Vivo; ya no es un plugin de opencode |
| Claude Squad | smtg-ai/claude-squad | 9k | 2026-11-13 | AGPL-3.0 | Vivo, ritmo lento |
| Conductor | conductor.build (cerrado) | — | — | Propietaria | Vivo (Mac) |
| Agent OS | buildermethods/agent-os | 5,7k | 2026-10-07 | MIT | Vivo, poco movimiento |
| AGENTS.md | agentsmd/agents.md | 26k | 2026-09-10 | MIT | Estándar estable (Agentic AI Foundation, Linux Foundation) |
| Agent Skills | agentskills/agentskills + vercel-labs/skills | 28k / 44k | 2026-11 / 2026-12 | Apache-2.0 / MIT | Estándar vivo |
| **Descartados** | | | | | |
| container-use | dagger/container-use | 4k | — | Apache-2.0 | **Archivado**: «no longer maintained» |
| Crystal | stravu/crystal | 3k | 2026-02-26 | MIT | **Retirado**: sustituido por Nimbalyst |
| Vibe Kanban | BloopAI/vibe-kanban | 29k | 2026-12-05 | Apache-2.0 | **En cierre**: bloop cerró el 2026-04-10 y lo mantiene la comunidad |

## 1. Fichas

### 1.1 superpowers (obra/superpowers)
- **Qué es.** Una metodología de desarrollo hecha de skills componibles, más un arranque (`using-superpowers`) que obliga al agente a usarlas. Flujo: brainstorming, writing-plans, using-git-worktrees, subagent-driven-development o executing-plans, TDD, requesting-code-review y finishing-a-development-branch.
- **Reparto.** Dentro de una sola herramienta. El controlador lanza un subagente nuevo por tarea con una revisión tras cada una («la más completa»). Como alternativa, ejecuta el plan en línea con una sola revisión de la rama al final («la más barata»). No hay reparto entre herramientas ni entre proveedores.
- **Calidad.** Por instrucciones: TDD rojo-verde estricto, «evidence over claims» y revisión por gravedad que bloquea con críticos. No hay guardas mecánicas fuera del modelo. La calidad de las propias skills se mide con evals (arnés Quorum, `superpowers-evals`) en cada herramienta. Las notas de la v7.1.0 citan cifras como «borró notas sin confirmar en 24 de 24 ejecuciones de la v7.0.2 y en 0 de 9 con el texto nuevo».
- **Estado.** Planes y specs en Markdown dentro del repo y un «task ledger» con el código de salida de la prueba y el log. Los hallazgos aplazados se copian a la descripción del PR.
- **Instalación multiherramienta (la referencia del sector).** Un solo repo con un manifiesto por herramienta: `.claude-plugin`, `.codex-plugin`, `.cursor-plugin`, `.devin-plugin`, `.kimi-plugin`, `.hermes-plugin`, `.antigravity-plugin`, `.muse-plugin`, `.opencode/INSTALL.md`, `.pi`, `gemini-extension.json` y `GEMINI.md`. `.version-bump.json` y `scripts/bump-version.sh` mantienen la misma versión en todos. Hay pruebas de infraestructura por herramienta en `tests/<herramienta>` y pruebas de tamaño de skill (`tests/skill-size`). En opencode se instala diciendo al agente «Fetch and follow instructions from …/.opencode/INSTALL.md».
- **Bien.** Mide el comportamiento por herramienta antes de cambiar texto. Ofrece un modo barato. Tiene `diagnosing-superpowers`, que lee el transcript y dice qué salió mal con evidencia. Sus notas de versión están escritas para el usuario.
- **Mal (según sus issues).**
  - #2612: un port de 15 tareas agotó 5 límites de sesión y el contexto del coordinador llegó a 830k tokens.
  - #2054: los revisores gastan turnos de subagente en hechos mecánicos que el controlador resuelve con una orden.
  - #2368: piden una ejecución en ondas para las tareas independientes.
  - #2096: «el modelo más capaz» queda mal resuelto.
  - En Hermes se pierde el arranque tras la compactación (README).

### 1.2 BMad Method v7 y bmad-loop
- **Qué es.** BMad es un «Chief of Staff» (`bmad`) más agentes especialistas con nombre (Mary analista, John PM, Sally UX, Winston arquitecto, Sofia PO y Amelia dev). Tiene un carril rápido (`bmad-build`) y otro de profundidad completa. Usa el formato abierto Agent Skills y módulos (Toolsmith, TEA, Founder…).
- **bmad-loop** es la pieza comparable a cuadrilla: un **orquestador determinista en Python**. La historia pasa por implementar, revisar de forma adversaria, verificar y hacer commit; los LLM solo hacen el trabajo creativo, en sesiones nuevas dentro de tmux.
- **Reparto.** Hay perfiles TOML por CLI: `claude`, `codex`, `gemini`, `copilot`, `antigravity` y `opencode` (por HTTP/SSE). Se mezclan por etapa (`[adapter]` para implementar, `[adapter.review]` para revisar en otro CLI) con presupuestos de tokens ponderados por coste. Cada perfil se publica como «supported, E2E-verified» o «experimental», y un CLI nuevo se añade con `bmad-loop probe-adapter <cli>`.
- **Calidad.**
  - «Trust nothing, verify everything»: tras cada sesión comprueba el estado de la spec, el commit base, que el diff no está vacío y que el tablero cuadra, y lanza tus `[verify]` antes del commit.
  - La sesión se da por terminada solo por un evento (el hook Stop del CLI) o por la muerte de la sesión, **nunca por la prosa del modelo**.
  - Revisión en sesión nueva, con tope de ciclos (`max_review_cycles`, 3 por defecto) e intentos (`max_dev_attempts`). Lo que no converge se aplaza y la ejecución sigue.
  - Un **fallo de entorno** (sonda `[environment]` o salida 126 o 127) pausa sin gastar el intento.
  - Con worktrees, la rama se compone sobre la base en un worktree candidato y **se vuelve a verificar si la base se movió**.
- **Estado.** Estado de ejecución en disco y reanudable. Un fichero `ATTENTION` y una notificación de escritorio para lo que necesita a una persona. Un libro de trabajo aplazado (`deferred-work.md`, entradas `DW-<n>`) que `bmad-loop sweep` revisa contra el código, cierra con evidencia o convierte en trabajo.
- **Instalación.** `npx bmad-method install -m method -t claude-code -y` en modo sin preguntas, `npx skills add …` o el marketplace nativo de cada herramienta (Claude Code, Codex, Copilot CLI, Qwen, Cursor, Antigravity) desde un repo aparte, `bmad-plugins`.
- **Bien.** Separa el control determinista del trabajo creativo. Avisa de los diálogos de confianza del primer arranque: «spawned sessions can't answer first-run dialogs». Tiene `validate` y `run --dry-run`. Documenta todas las órdenes, `--json` y los códigos de salida.
- **Mal.** Beta con cambios incompatibles antes de la 1.0. Exige el ecosistema BMad. La migración de la v6 a la v7 pide hacer copia de `_bmad/` antes (README).

### 1.3 GitHub Spec Kit
- **Qué es.** Un kit de procesos (SDD, corrección de errores, evaluación de ideas) con extensiones, presets, workflows, bundles y catálogos. Flujo: `/speckit-constitution`, `specify`, `plan`, `tasks`, `implement` y `converge`.
- **Reparto.** Un agente a la vez. Hay 40 «integraciones» (claude, codex, opencode, copilot, gemini, cursor-agent…) que generan órdenes o skills para cada una (`specify integration install|use|switch`). No reparte entre agentes: `tasks.md` marca qué se puede paralelizar, sin decir quién lo hace.
- **Calidad.**
  - `/speckit-analyze` es una lectura cruzada spec-plan-tareas que no toca nada.
  - Los checklists son «unit tests for your requirements»; `implement` los usa de puerta y pregunta si hay casillas sin marcar.
  - `/speckit-converge` compara el código con la spec y el plan y **solo añade tareas**. Se repite implementar y converger hasta «Converged».
  - La extensión de errores termina en un veredicto `verified`, `partial` o `failed`.
- **Estado.** Artefactos Markdown en el repo (`.specify/…`).
- **Instalación.** `uv tool install specify-cli` y `specify init --integration <clave>`. Los `SKILL.md` generados llevan `metadata.version` con la versión que los generó. Recomiendan `none` como base de equipo.
- **Bien.** El bucle de convergencia, la separación entre proceso y herramienta y el sello de versión.
- **Mal.** OpenSpec lo describe como «heavyweight», con fases rígidas y mucho Markdown, y exige Python.

### 1.4 OpenSpec
- **Qué es.** SDD ligero. Cada cambio tiene su carpeta `openspec/changes/<id>/` con `proposal.md`, `specs/`, `design.md` y `tasks.md`, y se archiva al terminar, momento en que las specs vivas se actualizan.
- **Reparto.** Un agente. Las skills funcionan en más de 30 herramientas (`/openspec-propose` en casi todas y `$openspec-propose` en Codex).
- **Calidad.** Acordar antes de construir; `openspec-verify-change` en el perfil ampliado. Recomiendan modelos de razonamiento alto y limpiar el contexto antes de implementar.
- **Estado.** En git. «Stores» (beta): la planificación vive en un repo propio que comparten varios repos de código.
- **Instalación.** Instalador de una línea, npm o brew; `openspec init` elige herramientas y `openspec update` refresca las instrucciones. Hay una guía de migración de la 1.x a la 2.0.
- **Bien.** Ligero, pensado para código existente, y con perfiles (por defecto o ampliado) para no cargar contexto de más.
- **Mal.** No tiene ejecución ni revisión independiente: todo depende del modelo.

### 1.5 Gas Town (con Beads)
- **Qué es.** Un gestor de espacio de trabajo multiagente de Steve Yegge.
  - El **Mayor** es el coordinador: una instancia de Claude Code con todo el contexto.
  - Los **Polecats** son trabajadores con identidad persistente y sesión efímera.
  - Los **Hooks** son worktrees persistentes.
  - Los **Convoys** son lotes de trabajo.
  - La **Refinery** es la cola de merge.
  - **Witness, Deacon y Dogs** son los vigilantes.
- **Reparto.** Presets de agente para `claude`, `gemini`, `codex`, `kiro`, `cursor`, `auggie`, `amp`, `opencode`, `copilot`, `pi` y `omp`. Los agentes a medida se crean con `gt config agent set codex-low "codex --thinking low"`, y la configuración de cada rig está en `settings/config.json` (`provider`, `command`, `args`, `prompt_mode`). Para los CLI sin hooks, como Codex, manda tras el arranque un «startup fallback» (`gt prime` y `gt nudge`). Copilot usa una espera fija de 5 s en lugar de detectar el prompt.
- **Calidad.**
  - La Refinery es una cola tipo Bors que agrupa MR, lanza las puertas de verificación sobre la pila mergeada y, si sale rojo, biseca hasta aislar el MR culpable. Los polecats nunca empujan a main.
  - Escalado por gravedad con `gt escalate`.
  - El Witness detecta «GUPP violation» (trabajo enganchado sin progreso), «Stalled» y «Zombie» (sesión tmux muerta). Interviene con nudge o con handoff, que refresca el contexto.
- **Estado.** Beads (`bd`): un rastreador de issues en grafo sobre Dolt, con IDs hash sin colisiones, `bd ready`, `bd update --claim` atómico, compactación por «memory decay» y `bd prime` para inyectar el contexto. `gt seance` consulta sesiones anteriores a partir de `.events.jsonl`. Emite eventos OTEL.
- **Instalación.** `brew install gastown` (trae `gt`, `bd` y `dolt`) o Docker. Hace falta tmux. `bd setup codex|claude|cursor` instala la integración y añade un bloque a `AGENTS.md`.
- **Bien.** La cola de merge con bisección, los estados de vigilancia con nombre y el estado fuera de la memoria del agente.
- **Mal.**
  - Pesado: Go, Dolt, ICU, tmux y un vocabulario propio enorme (Mayor, Polecats, Convoys, Molecules, Wasteland…).
  - El coste no está resuelto: el issue #24 («Add cost tracking») sigue abierto, y en el #3835 el coste solo sale de los transcripts de Claude.
  - Sin revisión de código independiente como norma.

### 1.6 Task Master
- **Qué es.** Un gestor de tareas para desarrollo con IA, por MCP o CLI: de un PRD salen `tasks.json` con dependencias, complejidad, etiquetas (tags) y `next`.
- **Reparto.** Modelos «main», «research» y «fallback» por API key, más Claude Code y Codex CLI por OAuth. `tm loop` lanza Claude Code tarea a tarea respetando las dependencias.
- **Calidad.** Presets del loop (`test-coverage`, `linting`, `duplication`, `entropy`) y `--sandbox` en Docker. La sesión termina con «structured markers». No hay revisión independiente.
- **Estado.** `.taskmaster/` (tareas, docs y `loop-progress.txt`).
- **Instalación.** Servidor MCP para cada editor, con una tabla de rutas por herramienta. `TASK_MASTER_TOOLS=core|standard|all` limita las herramientas (de 7 a 36) para ahorrar contexto.
- **Bien.** El grafo de dependencias con `next` y los niveles de herramientas.
- **Mal.** Hace falta configurar API keys. La licencia lleva Commons Clause, que no es OSI. El loop solo funciona con Claude Code.

### 1.7 Orchestrator.inc (OrchestratorInc/agent-orchestrator)
- **Qué es.** Una aplicación de escritorio con demonio y CLI `ao`. El agente principal planifica, lanza un trabajador por pieza en su worktree y solo vuelve cuando hace falta una persona.
- **Reparto.** 26 arneses de trabajador. Se elige agente y modelo por tarea, y se pueden cambiar a media sesión.
- **Calidad.** Los fallos de CI, los comentarios de revisión y los conflictos vuelven al trabajador dueño de la rama hasta que se aprueba el PR. Un agente revisor puede leer cada PR antes que una persona.
- **Estado.** Su demonio, con PR, CI y revisiones en GitHub.
- **Instalación.** `brew --cask`, winget, `install.md` para que lo instale tu agente y `ao setup --json`.
- **Bien.** Devolver el CI rojo a quien lo causó y la app móvil para atender permisos.
- **Mal.** Es un producto (nube, telemetría con usuario de GitHub). Gira en torno a los PR, y cuadrilla no usa PR por tarea.

### 1.8 Bernstein
- **Qué es.** Una «capa de gobierno» con planificador determinista («no LLM in the coordination loop»), un workflow YAML con fases, roles y dependencias, y puertas de merge.
- **Reparto.** 55 adaptadores de CLI (Claude Code, Codex y Gemini CLI son los «probados»).
- **Calidad.** El «Janitor» pasa lint, tipos y pruebas antes del merge. Hay un diario de repetición, un linaje y, si se activa, una auditoría encadenada con HMAC y **recibos firmados Ed25519** que se verifican sin conexión. `pass^k` mide la fiabilidad.
- **Bien.** Evidencia verificable después del hecho y comprobaciones con `doctor --json`.
- **Mal.** Beta, un solo mantenedor y una superficie enorme. La sobreingeniería es evidente en su propio README.

### 1.9 Claude Squad
- **Qué es.** Una TUI (`cs`) que gestiona varias sesiones de Claude Code, Codex, Gemini o Aider en tmux, cada una en su worktree. Admite `-p "<programa>"` y `--autoyes`.
- **Calidad y estado.** Ninguna guarda: la persona revisa el diff antes de aplicarlo. El estado vive en su config.
- **Bien.** Sencillez y cualquier CLI. **Mal.** Ritmo lento (issue #214, «No more updates?») y AGPL.

### 1.10 Conductor (conductor.build)
- Aplicación de Mac cerrada (Melty Labs, YC). Un worktree por tarea con chat, terminal, diff, checks y PR, para Claude Code, Codex, Cursor y OpenCode según su documentación. Usa tu propia sesión de cada herramienta. La revisión es humana. Sirve de referencia de experiencia de uso, no de método.

### 1.11 ruflo (antes claude-flow)
- Un «meta-harness» para Claude Code y Codex. `npx ruflo init` instala 98 agentes, más de 60 órdenes, 30 skills, un servidor MCP, hooks y un demonio. También existe como plugin de Claude Code sin ficheros en el proyecto. Habla de «swarms» y memoria vectorial.
- **Mal.** Es lo contrario del «unhobbling»: una superficie enorme, marketing en el README y ninguna guarda de merge verificable. El propio README distingue dos instalaciones «con superficies muy distintas» (#1744).

### 1.12 OmO (antes oh-my-opencode)
- Ya no es un plugin de opencode: es un arnés propio (`omo`, un fork de pi) con «ultrawork», «mass ulw» (un grafo de agentes) y un modelo barato «Kibitzer» que vigila al caro. La memoria es un repo git de Markdown.
- Enruta las partes fáciles a modelos baratos y trae un prompt de sistema ajustado a cada modelo.
- La licencia SUL-1.0 no es OSI. Es un arnés, no una metodología portable: la herramienta queda atada a él.

### 1.13 Agent OS (buildermethods)
- Inyecta los estándares del código (descubrir, desplegar e indexar estándares, y «shape spec»). Funciona con Claude Code, Cursor y Antigravity. Ahora es mínimo y sin orquestación; la documentación está en la web del autor. Interesa solo por la idea de «descubrir estándares del código» (más o menos las skills de stack de cuadrilla).

### 1.14 Estándares: AGENTS.md y Agent Skills
- **AGENTS.md.** Markdown libre que custodia la Agentic AI Foundation (Linux Foundation). Lo leen Codex, opencode, Cursor, Copilot, Gemini CLI, Zed, Warp, Junie, Devin y Amp, entre otros. Gana el fichero más cercano y el prompt del chat manda sobre todos. Para migrar recomiendan un enlace simbólico (`ln -s AGENTS.md AGENT.md`).
- **Agent Skills.** Una carpeta con `SKILL.md`, con frontmatter `name` (≤ 64 caracteres, minúsculas y guiones, igual que la carpeta) y `description` (≤ 1024), y opcionalmente `license`, `compatibility`, `metadata` y `allowed-tools`. Lleva `scripts/`, `references/` y `assets/`, con divulgación progresiva: unos 100 tokens de metadatos, menos de 5.000 tokens de cuerpo y menos de 500 líneas. Se valida con `skills-ref validate`.
- **Dónde las buscan las herramientas** (comprobado en su documentación):
  - **opencode:** `.opencode/skills`, `.claude/skills` y `.agents/skills`, de la carpeta actual hacia arriba, y sus equivalentes globales.
  - **Codex:** `.agents/skills`, de la carpeta actual a la raíz del repo, y `$HOME/.agents/skills`. Se invocan con `$nombre`.
  - **Claude Code:** `.claude/skills` y plugins.
- **`npx skills`** (vercel-labs/skills) instala en «OpenCode, Claude Code, Codex, Cursor y 75 más», con `skills-lock.json` (hash del contenido y commit de origen), `install --frozen-lockfile`, `check` y `update`.

## 2. Comparativa resumida

| | Reparto multiherramienta | Revisión independiente | Guardas fuera del modelo | Estado | Cierre / auditoría | Medición de coste |
|---|---|---|---|---|---|---|
| **cuadrilla 1.0** | Registro por máquina, niveles y política de coste; jefe LLM | Por tarea, de otro proveedor | Sí (Node: check verde del merge, DONE/CERRADO, skip-check, evidence-check) | git y `.coordinacion/` | e2e, stress, quiet-check, auditor y diseño global | `medir.mjs` en $ equivalentes |
| superpowers | No (una herramienta) | Subagente de la misma herramienta | No | Markdown | Revisión final de rama | No |
| bmad-loop | Perfiles TOML por etapa | Sesión nueva, opcionalmente otro CLI | Sí (Python determinista) | Ficheros de ejecución | Puerta por épica | Presupuestos de tokens |
| Spec Kit / OpenSpec | No | No | No (analyze y converge por LLM) | Markdown | converge | No |
| Gas Town | Presets por rig | No como norma | Refinery con puertas y bisección | Beads/Dolt | No | Issue abierto |
| Task Master | Solo Claude en el loop | No | Presets de lint y tests | `.taskmaster/` | No | No |
| Orchestrator.inc | Por tarea, 26 arneses | Agente revisor opcional | CI de GitHub | Demonio y PR | No | No |
| Bernstein | 55 adaptadores | No | Sí, con recibos firmados | `.sdd/` | Auditoría opcional | Línea de coste |
| Claude Squad / Conductor | Cualquier CLI / 4 CLI | Humana | No | Config / app | No | No |

## 3. Lo que les falta a ellos y tiene cuadrilla (no perderlo)

1. **Ningún método portable impide un merge sin un check verde del árbol que deja el merge.** superpowers, BMad, Spec Kit y OpenSpec lo confían al modelo. Solo los orquestadores con código lo hacen: bmad-loop, la Refinery de Gas Town y el Janitor de Bernstein. Cuadrilla lo consigue **sin** orquestador, con `merge-check-guard` y los hooks `pre-commit` y `pre-merge-commit`, una combinación que no se ha encontrado en ningún otro proyecto. Es el núcleo del objetivo 4 (5.8).
2. **Evidencias `DONE`, `ABIERTO`, `CERRADO` y `REABIERTO` escritas solo por script y comprobadas por `evidence-check`.** Esto incluye el código posterior a un cierre y un rojo sobre un cierre vigente. Solo Bernstein tiene algo equivalente, con firmas criptográficas y mucho más peso.
3. **Memoria de ejecuciones e intermitentes** (`run.mjs`, `runs.mjs` con `explain`, `repeat.mjs --pending`). Nadie más lleva el historial de rojos sin explicar ni obliga a repetir los inestables antes de cerrar. bmad-loop solo separa el fallo de entorno.
4. **`skip-check`**, que rechaza `.only`, saltos no esperados y reintentos en el runner. No aparece en ningún otro proyecto: todos dicen «tests verdes», pero ninguno impide que se hagan verdes con trampas.
5. **Cierre de hito con e2e, stress, `quiet-check` antes y después, y auditor externo de otro proveedor.** Spec Kit tiene `converge` y superpowers una revisión final, pero ninguno tiene una auditoría independiente del conjunto ni una puerta de estabilidad.
6. **La revisión de otro proveedor de modelo como política por defecto** (5.3). bmad-loop la permite (`[adapter.review]`) pero no la recomienda. Los demás revisan con el mismo modelo o con una persona.
7. **La revisión global de diseño en navegador real** (360 px y escritorio, claro y oscuro). Ningún proyecto la tiene.
8. **Política de coste explícita** (gratis antes que suscripción, y suscripción antes que pago por uso) **y medida contra una línea base en $ equivalentes** (5.9). Gas Town sigue pidiéndolo en issues (#24 y #3835). OmO enruta a modelos baratos, pero no lo mide.
9. **Reglas del propietario con su porqué** y «al propietario solo producto o datos». BMad y superpowers preguntan mucho por diseño: superpowers ha tenido que recortar preguntas en la v7.1.0.
10. **`pendientes-check` en la apertura y el cierre.** Solo bmad-loop tiene algo parecido (el libro de aplazados con `sweep`), y no bloquea el cierre.

## 4. Lo que nos falta y conviene adoptar (ordenado por valor)

| # | Qué | De dónde | Cómo encaja (sección del diseño) |
|---|---|---|---|
| 1 | **Fin de sesión por evento, no por prosa.** Una sesión acaba por el hook Stop o SessionEnd del CLI, o por la muerte del panel. Después, el jefe o un script comprueba en git: commit base, diff no vacío, rama con commits y pruebas del paquete en verde. La línea `DONE` de `hc send` queda como pista, no como verdad. | bmad-loop («never on model prose»), Gas Town (hooks y startup fallback), Task Master («structured markers») | **5.4 «Avisar»**: añadir que el aviso válido es `hc wait` sobre la salida del proceso o el hook de la herramienta, más una comprobación `tarea-verificar.mjs` (nueva, en **5.8**). Con modelos que no son Claude, el riesgo de un «DONE» sin trabajo es mayor (antiobjetivo 3). |
| 2 | **El reparto lo calcula un script, no el LLM.** `ejecutores.mjs elegir --nivel medio --tipo seguridad --rol revisor --implemento <ejecutor>` devuelve el ejecutor y el modelo según la política y `asignaciones.jsonl`, y el jefe solo puede desviarse dando el motivo. Así no es el enfoque B: el ciclo sigue en manos del jefe y solo la elección es determinista, se puede probar y no gasta tokens. | bmad-loop y Bernstein (control determinista), Gas Town (presets) | **5.3**: los puntos 2 y 4 pasan a ser una función con pruebas; «aprendizaje como regla escrita» se convierte en código. |
| 3 | **Perfiles de ejecutor con capacidades y estado de verificación.** Por ejecutor, además de `orden`: cómo se entrega el prompt (`argumento`, `ninguno` más `hc send`, o espera fija), si tiene hooks de fin, si tiene subagentes, si expone el coste, y `estado: verificado\|experimental`. Con `ejecutores.mjs probar <id>` se lanza un encargo de humo en un repo de juguete y se marca `verificado`. | bmad-loop (`probe-adapter`, tabla «supported, E2E-verified»), Gas Town (`prompt_mode`, ready delay) | **5.2**: ampliar el JSON. **5.11**, paso 2: `probar` sustituye a parte del piloto manual. |
| 4 | **Diálogos del primer arranque y confianza en la carpeta.** Una sesión lanzada no puede aceptar el «trust this folder» ni la aprobación de hooks. `init` debe abrir cada herramienta una vez en el proyecto y en la carpeta de worktrees, o dejar la confianza escrita. Ojo: en Antigravity la confianza va por ruta exacta y rompe los worktrees. | bmad-loop («First-run notes»), Gas Town | **5.4 «Permisos sin vigilancia»** y **5.10 `init`**. |
| 5 | **Topes de ciclos e intentos, con aplazamiento en lugar de bucle.** Máximo N rondas de revisión y corrección (bmad-loop usa 3) y M intentos de implementación. Al agotarlos, la tarea pasa a `pendientes.md` con su motivo y el hito sigue o escala. | bmad-loop (`max_review_cycles`, `max_dev_attempts`, «plateau-deferred») | **5.5**, fila Revisor, y **5.3**: el encargo dice los topes. |
| 6 | **Separar el fallo de entorno del fallo de la tarea.** Una orden de verificación que sale con 126 o 127, o una sonda de entorno que falla (Docker caído, disco), pausa sin contar el intento ni penalizar al ejecutor en `asignaciones.jsonl`. | bmad-loop (`[environment]`, `env_fault_rc`) | **5.8** (`run.mjs` ya distingue el 75; ampliar) y **5.3, punto 4**: no castigar a un ejecutor por un fallo del entorno. |
| 7 | **Un solo formato de skill estándar como fuente única.** Escribir `CUADRILLA.md`, los encargos y los stacks como Agent Skills válidas (frontmatter `name` y `description`, menos de 500 líneas, `references/`) en una carpeta que opencode y Codex leen sin adaptador (`.agents/skills`), y que el plugin de Claude Code reexpone. Validar con `skills-ref` y hacerla instalable con `npx skills add <repo>`. | Agent Skills, vercel-labs/skills, BMad v7 y OpenSpec (todos migraron a skills) | **5.1**: `adaptadores/` se reduce a manifiestos. **5.10**: en opencode, `siguiente` e `init` pueden ser skills y no órdenes propias. |
| 8 | **Evals de comportamiento por herramienta.** Un pequeño conjunto de escenarios (implementar con TDD, escalar ante un hueco del plan, no tocar `main`, no escribir `DONE` a mano, revisar con hallazgos por gravedad) que se ejecuta con cada ejecutor y da «N de M ejecuciones correctas». Va más allá del grep de términos de 5.7. | superpowers (Quorum evals y cifras «24 of 24» en las notas), BMad Toolsmith (`bmad-eval`) | **5.7** (la prueba actual solo busca palabras) y **5.11, pasos 5 y 6**: el piloto pasa a ser una eval repetible. Responde al antiobjetivo 3. |
| 9 | **Vigilancia con estados con nombre.** El latido distingue «sin progreso» (sin commits ni salida en X min), «parado en permiso», «zombi» (panel muerto) y «trabajando», con acciones: empujar (`hc send`), relevar o escalar. | Gas Town (Witness: GUPP violation, Stalled, Zombie; nudge o handoff) | **5.4** y `heartbeat.mjs`: el diseño ya dice «si un permiso pendiente deja la sesión parada, el latido lo detecta»; conviene fijar los estados y la acción de cada uno. |
| 10 | **Convergencia antes del cierre.** Una pasada barata «código frente a plan», que solo añade tareas, antes de lanzar al auditor. Evita que el auditor (el ejecutor más caro) encuentre faltas de alcance. | Spec Kit (`/speckit-converge`), superpowers v7.1 (las comprobaciones de cierre del plan antes de la revisión final) | **5.5** (jefe) y `metodo/ciclo.md`: un paso del cierre, por ejemplo con el encargo `converger`. |
| 11 | **Un único punto de atención para el propietario.** `.coordinacion/ATENCION.md` más una notificación de escritorio cuando hay una pregunta de producto o datos o un bloqueo que ningún agente puede resolver. | bmad-loop (fichero `ATTENTION` y notificación), Orchestrator.inc (push al móvil) | **5.4**: hoy `JEFE: BLOQUEADO` llega al jefe, pero no hay una vía mecánica hacia el propietario cuando el jefe está parado. Cubre la memoria «se perdió una noche por un relevo no atendido». |
| 12 | **Diagnóstico de sesiones.** `medir.mjs` ya lee los transcripts. Faltaría `diagnosticar`: dada una tarea, decir dónde se fue el tiempo y el coste y qué regla no se siguió, con citas del transcript. | superpowers (`diagnosing-superpowers`), Gas Town (`seance`), bmad-loop (`diagnose`) | **5.9**. |
| 13 | **Límite de paralelo por ejecutor** (cuotas, peticiones premium de Copilot y límites de suscripción). | Gas Town (Scheduler `max_polecats`) | **5.2**: un campo `maxParalelo` en el registro; el jefe no lanza más. |
| 14 | **Multiplexor intercambiable.** Herdr como primer backend, tmux como segundo, con la misma interfaz (`lanzar`, `enviar`, `esperar`, `vivo`). Todos los comparables usan tmux (Claude Squad, Gas Town, bmad-loop con varios backends), y Herdr es una dependencia rara para quien adopte el método. | bmad-loop (`docs/multiplexer-backends.md`), Gas Town, Claude Squad | **3, Restricciones**, y **5.4**: un script `lanzador.mjs`. Hoy solo hay un solo ejecutor sin Herdr (no objetivo 3); con tmux, el paralelo sale casi gratis. |
| 15 | **Sello de versión en lo que `init` copia al proyecto**, para que `init --update` sepa qué hay instalado y detecte ficheros tocados a mano (con un hash). | Spec Kit (`metadata.version`), `skills-lock.json` (computedHash y commit) | **5.11, paso 4** (`init --update` de la 0.6 a la 1.0). |

Ideas vistas que **no** conviene adoptar:
- Los recibos firmados y la cadena HMAC de Bernstein: `evidence-check` con commits de git ya da trazabilidad suficiente para un equipo de una persona.
- La cola Bors con bisección de Gas Town: con el cerrojo `merge` y un check por merge, las tareas no se mergean por lotes. Solo interesaría con muchas tareas pequeñas a la vez.
- Los agentes con nombre y personalidad (BMad, Gas Town): van contra 5.5 y el «unhobbling».
- Las memorias vectoriales y los «swarms» (ruflo): no tienen guardas que las respalden.
- Beads o Dolt como estado: sería una dependencia nueva para algo que `.coordinacion/` resuelve con git.

## 5. Lo que nos sobra o es más pesado que lo que hacen los mejores

1. **El jefe LLM hace trabajo determinista.** Elegir ejecutor, leer `asignaciones.jsonl`, contar tareas para decidir si hay coordinador y vigilar el latido son reglas, no juicio. bmad-loop y Bernstein demuestran que esto va mejor en código. No hace falta el enfoque B entero: basta con que esas decisiones salgan de scripts (puntos 2 y 9 de §4). Ahorra contexto del jefe, que es el 51 % del coste según H10.
2. **La revisión gasta turnos en hechos mecánicos.** Es el mismo problema del issue #2054 de superpowers. El encargo de revisión no debería pedir comprobar lo que un script ya sabe: diff de dependencias, ficheros sueltos, generados al día, rutas absolutas o `.only`. Mejor que `task-close` o una guarda lo dé hecho y el revisor juzgue solo la ingeniería. Encaja en el objetivo 4 y recorta el ~28 % de las revisiones.
3. **La confirmación tras las correcciones con otra sesión `ligera`** (5.5). bmad-loop vuelve a ejecutar la verificación mecánica y repite la revisión solo dentro de un tope. Propuesta: si los hallazgos eran medios y las pruebas de la tarea pasan, lo comprueba el mismo revisor si sigue vivo; si no, basta la guarda y no hace falta abrir otra sesión.
4. **La semántica de cerrojos de Tavertti** (`check`, `e2e`, `merge` y `smoke`, con esperas de 1800 o 3600 s, salidas 75 o 124 y las reglas sobre qué relanzar). Ocupa más de una página del `AGENTS.md` de Tavertti. Al mover `run-with-deadline` a la cuadrilla (5.8), esas reglas deberían ir en la salida de error de cada guarda («qué hacer ahora»), no en las instrucciones que lee cada agente. bmad-loop documenta los códigos de salida en una referencia de CLI y no en el prompt.
5. **Cuatro niveles por seis tipos por política.** bmad-loop se apaña con «adaptador por etapa» más presupuestos. Conviene que la tabla de 5.3 no crezca. Si el script del punto 2 de §4 la implementa, las pruebas la mantendrán pequeña.
6. **Contra el planificador y el revisor de plan obligatorios en hitos pequeños.** superpowers v7.1 y BMad v7 añadieron una «vía rápida»: si el cambio cabe en un mensaje, se aprueba y se hace. Cuadrilla podría tener un hito «menor» (por ejemplo, ≤ 3 tareas `ligero` o `medio`) donde el jefe planifica sin revisión de plan aparte. La revisión independiente por tarea y las guardas se mantienen, porque son reglas del propietario.
7. **Herdr como única vía de paralelismo** (punto 14 de §4): para quien no es el propietario, es la dependencia más rara del método.

## 6. Convenciones de empaquetado profesional

1. **Licencia.** Todos los comparables son MIT o Apache-2.0 (salvo Task Master, con Commons Clause, y OmO, con SUL). Cuadrilla tiene `"license": "UNLICENSED"` y no tiene fichero `LICENSE`. Si se va a publicar, hace falta un `LICENSE` (MIT es lo habitual en metodologías: superpowers, BMad, Spec Kit y OpenSpec). **Decide el propietario.**
2. **Un repo, un manifiesto por herramienta y una versión común.**
   - Seguir el patrón de superpowers: `.claude-plugin/plugin.json` y `marketplace.json`, `.codex-plugin/`, `.opencode/INSTALL.md` (instalación «pídeselo al agente»), y `AGENTS.md` y `GEMINI.md` si aplica.
   - Las skills en formato Agent Skills, en una carpeta compartida.
   - Un `.version-bump.json` o un script `scripts/version.mjs` que escriba la misma versión en todos los manifiestos, con una prueba que falle si difieren.
3. **SemVer real y notas de versión para el usuario.** La 1.0.0 rompe la interfaz (5.11). Hacen falta:
   - `CHANGELOG.md` o `RELEASE-NOTES.md` con «qué cambia para ti» y, cuando haya eval, el antes y el después medidos, como en superpowers;
   - etiquetas `v1.0.0` y GitHub Releases;
   - la línea anterior instalable (`cuadrilla@0.6`), como BMad con `npx bmad-method@6`;
   - una guía de migración de la 0.6 a la 1.0 con «haz copia de `.coordinacion/` o confírmala antes», como BMad y OpenSpec.
4. **Un README con estructura estándar.**
   - Una frase de qué es.
   - Cómo funciona (un párrafo y el ciclo de un hito).
   - Instalación por herramienta (Claude Code, opencode, Codex), cada una con la orden de verificación «abre una sesión y di X: debe pasar Y», como hace superpowers con Muse.
   - Flujo básico, «Cuando algo va mal» (diagnóstico), filosofía en 4 líneas, contribuir y licencia.
   - Una **matriz de soporte** con «verificado» o «experimental» por herramienta, al estilo de bmad-loop.
5. **Órdenes de diagnóstico en el CLI de las guardas:** `doctor` o `validate` (registro de ejecutores, Herdr o tmux, hooks, `cuadrilla.json`, confianza de carpetas), `--dry-run` en las órdenes que mergean o cierran, `--json` en las de consulta y **códigos de salida documentados** en `docs/referencia/cli.md`. Así lo hacen bmad-loop (`validate`, `diagnose`), Gas Town (`gt doctor --fix`) y Bernstein (`doctor --json`).
6. **Pruebas del propio método.** Ya hay `node --test` para los scripts. Faltan:
   - una prueba de estructura (frontmatter válido con `skills-ref`, topes de líneas de 5.7, ningún término de Claude fuera de su adaptador, manifiestos con la misma versión);
   - evals de comportamiento por herramienta (punto 8 de §4);
   - CI del repo de cuadrilla que pase las pruebas en cada push, que es barato porque solo es Node. Es independiente de la cuota de Actions de Tavertti.
7. **Ejemplos.** Una carpeta `ejemplos/proyecto-minimo/` con `cuadrilla.json`, un `.coordinacion/` sembrado y un hito de juguete de 2 tareas. Sirve de demo («hazlo en 10 minutos») y de banco para `ejecutores.mjs probar` y para las evals (Bernstein tiene `bernstein demo` sin claves; bmad-loop, `examples/plugins/`).
8. **Sello de versión y bloqueo de lo instalado.** Lo que `init` copia lleva la versión de cuadrilla en su cabecera o en el frontmatter `metadata.version`, más un `cuadrilla-lock.json` con un hash por fichero para que `init --update` detecte los cambios hechos a mano. Es el patrón de Spec Kit y de `skills-lock.json`.
9. **Telemetría: ninguna.** Si algún día la hay, que sea opcional y con variable de entorno, como en superpowers.
10. **Idioma.** Todos los comparables publican en inglés, a menudo con README traducidos. Cuadrilla escribe en español. Si se quiere adopción externa, conviene un README en inglés con el método en español, o al revés. **Decide el propietario.** A los modelos les da igual el idioma; a los usuarios, no.
11. **Lo que aún no tiene el repo de cuadrilla:** `LICENSE`, `CHANGELOG`, CI, ejemplos, una referencia del CLI, la matriz de soporte y `CONTRIBUTING`. Sí tiene `package.json` con `engines.node >= 22`, pruebas de los scripts y un `marketplace.json`.

## 7. Fuentes

- superpowers: https://github.com/obra/superpowers · README y RELEASE-NOTES (v7.1.0) · issues https://github.com/obra/superpowers/issues/2612 , /2054 , /2368 , /2096
- BMad Method: https://github.com/bmad-code-org/BMAD-METHOD · https://docs.bmad-method.org/
- bmad-loop: https://github.com/bmad-code-org/bmad-loop
- Spec Kit: https://github.com/github/spec-kit · https://github.github.io/spec-kit/integrations/index.html · https://github.github.io/spec-kit/reference/agentic-sdd.html
- OpenSpec: https://github.com/Fission-AI/OpenSpec · https://openspec.dev/docs
- Gas Town: https://github.com/gastownhall/gastown · issues https://github.com/gastownhall/gastown/issues/24 , /3835
- Beads: https://github.com/gastownhall/beads
- Task Master: https://github.com/eyaltoledano/claude-task-master · https://tryhamster.com/docs/taskmaster/automation/loop
- Orchestrator.inc: https://github.com/OrchestratorInc/agent-orchestrator
- Bernstein: https://github.com/sipyourdrink-ltd/bernstein
- ruflo: https://github.com/ruvnet/ruflo
- OmO: https://github.com/code-yeongyu/oh-my-openagent
- Claude Squad: https://github.com/smtg-ai/claude-squad · issue https://github.com/smtg-ai/claude-squad/issues/214
- Conductor: https://www.conductor.build/docs
- Agent OS: https://github.com/buildermethods/agent-os
- AGENTS.md: https://agents.md/ · https://github.com/agentsmd/agents.md
- Agent Skills: https://agentskills.io/specification · https://github.com/agentskills/agentskills
- skills CLI: https://github.com/vercel-labs/skills
- Skills en opencode: https://opencode.ai/docs/skills/
- Skills en Codex: https://learn.chatgpt.com/docs/build-skills
- container-use (archivado): https://github.com/dagger/container-use
- Crystal → Nimbalyst: https://github.com/stravu/crystal · https://nimbalyst.com/crystal
- Vibe Kanban (cierre): https://github.com/BloopAI/vibe-kanban · https://www.vibekanban.com/blog/shutdown
- Panorama de orquestadores: https://www.augmentcode.com/tools/open-source-agent-orchestrators
