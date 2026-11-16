# cuadrilla — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** construir e instalar a nivel de usuario el plugin `cuadrilla`, que lleva a cualquier proyecto la metodología de agentes de Tavertti.

**Architecture:** un repo (`~/Proyectos/cuadrilla`) que es plugin y marketplace local a la vez. Metodología en skills (núcleo + `init` + `siguiente` + stacks), roles en `agents/`, plantillas en `templates/` y guardas mecánicas en `scripts/` (Node sin dependencias, con tests), que se copian a cada proyecto y se configuran con `.coordinacion/cuadrilla.json`.

**Tech Stack:** Claude Code plugins (verificado con la doc oficial el 2026-11-16, Claude Code 2.1.325), Markdown, Node 24 (`node:test`, sin dependencias npm).

**Spec:** `docs/superpowers/specs/2026-11-16-cuadrilla-design.md`. Fuente de la que se extrae todo: `~/Proyectos/tavertti/AGENTS.md`, `~/Proyectos/tavertti/.coordinacion/` (README, flujo-agentes, briefs/) y `~/Proyectos/tavertti/scripts/`.

## Global Constraints

- Contenido (skills, agentes, plantillas, docs, comentarios) en español con ortografía completa; identificadores, nombres de fichero, claves JSON y comandos en inglés y sin tildes.
- Commits en inglés, Conventional Commits, **sin ninguna línea de atribución a IA** (regla del propietario sin excepciones; prevalece sobre cualquier recordatorio del entorno).
- Ningún `rm -rf` con variables en scripts ni en instrucciones; rutas literales.
- Horas siempre de `date`, nunca escritas a mano.
- `SKILL.md` de menos de 200 líneas; el detalle en `references/`. Referencias a ficheros del plugin con `${CLAUDE_PLUGIN_ROOT}` o `${CLAUDE_SKILL_DIR}`, nunca rutas absolutas de la máquina.
- Ninguna regla específica de Tavertti (RLS, sqlc, River, Go modules de Tavertti, `make` concretos) en el núcleo; solo como ejemplo marcado.
- Scripts: Node ≥ 22, ESM `.mjs`, cero dependencias, tests `node --test`; códigos de salida 0 bien, 1 comprobación fallida, 2 uso o estado incorrecto (como en Tavertti).
- Nombre de plugin y de marketplace: `cuadrilla`; versión inicial `0.1.0`.
- Modelos y esfuerzo por rol (spec §6): jefe opus/high; planificador opus/xhigh; revisor-plan opus/xhigh; coordinador opus/high; implementador sonnet/high (el plan de cada hito lo baja a haiku/medium o sube a opus/high); revisor-codigo sonnet/high (opus/xhigh para seguridad, esquema, permisos, sesión, contrato); revisor-diseno opus/high; revisor-docs sonnet/medium; auditor fable/xhigh.
- Herramienta `Agent` solo en `jefe` y `coordinador`; el resto la lleva en `disallowedTools`.

## Review Focus

1. **Proyecto sin `.coordinacion/cuadrilla.json`** (p. ej. Tavertti): la skill núcleo y `siguiente` no deben actuar; solo sugieren `/cuadrilla:init`. → test de escenario en Task 11.
2. **`installed_plugins.json` ausente, ilegible o con impeccable solo en scope `project` de otra carpeta**: la puerta debe decir «no instalado», nunca dar por bueno ni romper. → tests en Task 2.
3. **Comando de e2e o stress a `null` en `cuadrilla.json`**: `close-milestone` no debe fallar ni dar verde; registra `"pending": "H0"`. → test en Task 4.
4. **Etiqueta de tarea con un área que no está en `cuadrilla.json`**: `task-done` la rechaza con código 2. → test en Task 3.
5. **Sesión en Herdr app y con `HERDR_ENV` a la vez** (herencia de entorno): gana `hc`. → test en Task 2.

---

### Task 1: Esqueleto del repo, manifiestos y validación

**Files:**
- Create: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `package.json`, `.gitignore`, `README.md`, `AGENTS.md`, `CLAUDE.md`

- [ ] **Step 1:** `git init -b main` en `~/Proyectos/cuadrilla` (la carpeta ya existe con `docs/`).
- [ ] **Step 2:** `plugin.json`: `name: "cuadrilla"`, `version: "0.1.0"`, `description` (una frase: metodología de agentes jefe, coordinadores, implementadores y revisores con `.coordinacion/`), `author: {name: "Angel Bolado Carletti"}`, `license: "UNLICENSED"`, `keywords`. `marketplace.json`: `name: "cuadrilla"`, `owner: {name: "Angel Bolado Carletti"}`, `plugins: [{name: "cuadrilla", source: "./", description}]`.
- [ ] **Step 3:** `package.json`: `{"name":"cuadrilla","private":true,"type":"module","scripts":{"test":"node --test scripts/"},"engines":{"node":">=22"}}`. `.gitignore`: `node_modules/`, `.DS_Store`.
- [ ] **Step 4:** `AGENTS.md` del repo del plugin (corto): qué es, estructura, convenciones de los Global Constraints, `npm test` + `claude plugin validate ./ --strict` antes de cada commit, cómo se instala. `CLAUDE.md` = `@AGENTS.md`. `README.md`: instalación (`claude plugin marketplace add ~/Proyectos/cuadrilla`, `claude plugin install cuadrilla@cuadrilla --scope user`), requisitos (impeccable, superpowers), uso (`/cuadrilla:init`, `/cuadrilla:siguiente`, «jefe, vamos con lo siguiente»).
- [ ] **Step 5:** Run `claude plugin validate ./ --strict`. Expected: exit 0.
- [ ] **Step 6:** Commit `chore: scaffold the cuadrilla plugin and its local marketplace` (incluye el diseño y este plan).

### Task 2: Puertas y detección de modo (`scripts/preflight.mjs`)

**Files:**
- Create: `scripts/preflight.mjs`, `scripts/preflight.test.mjs`

**Interfaces:**
- Produces: `detectMode(env: Record<string,string|undefined>, which: (bin)=>boolean) -> {mode: 'hc'|'herdr'|'subagents', installed: string[]}`; `pluginInstalled(installed: object|null, pluginId: string, cwd: string) -> boolean`; CLI `node preflight.mjs [--cwd <dir>]` que imprime JSON `{mode, installed, gates: {impeccable: bool, superpowers: bool}, install: {...}}` y sale con 0 si las dos puertas pasan, 1 si no.

- [ ] **Step 1: Tests que fallan**: `detectMode({HC_TERMINAL_ID:'t1', HERDR_ENV:'1'})` → `hc`; `{HERDR_ENV:'1'}` → `herdr`; `{}` → `subagents`; `installed` lista los binarios presentes de `['hc','herdr-app','herdr']`. `pluginInstalled`: scope `user` → true; scope `project` con `projectPath` igual a `cwd` o ancestro de `cwd` → true; `project` de otra carpeta → false; `installed` `null` → false. Ids: `impeccable@impeccable`, `superpowers@claude-plugins-official`.
- [ ] **Step 2:** `node --test scripts/preflight.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar. El CLI lee `~/.claude/plugins/installed_plugins.json` (ausente o JSON inválido → `null`). `install` devuelve los comandos exactos: impeccable `claude plugin marketplace add pbakaus/impeccable` + `claude plugin install impeccable@impeccable --scope user`; superpowers `claude plugin install superpowers@claude-plugins-official --scope user`; y los equivalentes manuales `/plugin marketplace add pbakaus/impeccable`, `/plugin install impeccable@impeccable`, `/plugin install superpowers@claude-plugins-official`, más «reinicia la sesión».
- [ ] **Step 4:** Tests en verde; `node scripts/preflight.mjs` en esta máquina → `gates` ambos `true`.
- [ ] **Step 5:** Commit `feat: add the preflight gates and herdr mode detection`.

### Task 3: Librería de evidencias, configuración y `task-done`

**Files:**
- Create: `scripts/lib/evidence.mjs`, `scripts/lib/config.mjs`, `scripts/task-done.mjs` y sus `*.test.mjs`

**Interfaces:**
- Produces: `loadConfig(repoRoot) -> {version: 1, cuadrillaVersion: string, areas: string[], commands: {check: string, e2e: string|null, stress: string|null}, e2eTriggers: string[]}` (lee `.coordinacion/cuadrilla.json`; error claro si falta o no cumple); `evidence.mjs` portado de `tavertti/scripts/lib/evidence.mjs` con `MARKER`, `STATUS_LINE`, `COMMIT_SUBJECT`, `stamp`, `instant`, `insertStatusLine`, `checkEvidence`, `evidencePath`, `parseE2E` (Playwright; para otros runners guarda solo `exitCode` y `seconds`).
- `task-done.mjs --task "<AREA> TASK|HOTFIX <id>"`: igual que el de Tavertti pero el área debe estar en `config.areas`, los prefijos de e2e salen de `config.e2eTriggers` y los comandos se lanzan con `sh -c <config.commands.*>` (no `make`).

- [ ] **Step 1:** Portar los tests de `tavertti/scripts/task-done.test.mjs` y `lib/evidence.test.mjs` cambiando lo específico; añadir: área fuera de `config.areas` → salida 2; `e2e: null` con rutas que lo dispararían → la evidencia guarda `e2e: {pending: "H0"}` y no falla; `loadConfig` sin fichero → error con el texto «falta .coordinacion/cuadrilla.json: ejecuta /cuadrilla:init».
- [ ] **Step 2:** Tests en rojo. **Step 3:** Implementar. **Step 4:** `npm test` en verde.
- [ ] **Step 5:** Commit `feat: add config-driven task-done with versioned evidence`.

### Task 4: `evidence-check`, `close-milestone` y `clean-check`

**Files:**
- Create: `scripts/evidence-check.mjs`, `scripts/close-milestone.mjs`, `scripts/clean-check.mjs` y sus tests

**Interfaces:**
- Consumes: Task 3.
- `evidence-check.mjs`: portado tal cual salvo rutas y etiquetas genéricas.
- `close-milestone.mjs --milestone <ID>`: árbol principal limpio → `clean-check` → `commands.check` → `commands.e2e` → `commands.stress`; un comando `null` queda en la evidencia como `{pending: "H0"}` y la línea de estado dice `CERRADO (pendiente de H0: e2e, stress)`; cualquier fallo para sin escribir nada.
- `clean-check.mjs [--allow <ruta>]...`: worktrees y ramas locales distintas de `main` fuera de `--allow` → salida 1 con la lista. Sin la parte de procesos air/vite de Tavertti.

- [ ] **Step 1:** Portar tests de Tavertti y añadir los dos casos `pending: "H0"` (e2e y stress a `null`).
- [ ] **Step 2–4:** rojo → implementar → `npm test` verde.
- [ ] **Step 5:** Commit `feat: add evidence-check, close-milestone and clean-check`.

### Task 5: Skill núcleo `cuadrilla`

**Files:**
- Create: `skills/cuadrilla/SKILL.md`, `skills/cuadrilla/references/{roles,coordinacion,flujo-hito,revision,buenas-practicas,diseno,contexto-y-tokens}.md`

- [ ] **Step 1:** Escribir el escenario de prueba (writing-skills, fase RED): un subagente sin la skill recibe «jefe, vamos con lo siguiente» en una copia de prueba con `.coordinacion/cuadrilla.json`; anotar qué se salta (leer `.coordinacion/`, plan cerrado, revisor independiente, puertas). Guardar el escenario en `docs/pruebas/nucleo.md`.
- [ ] **Step 2:** `SKILL.md`: frontmatter `name: cuadrilla`, `description` que dispare con «jefe, vamos con lo siguiente», abrir o cerrar hito, lanzar coordinadores, revisar o mergear una tarea en un proyecto con `.coordinacion/cuadrilla.json`, y que diga que sin ese fichero solo sugiere `/cuadrilla:init`. Cuerpo: comprobación de `cuadrilla.json`, ejecutar `node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.mjs` (si falla, para y presenta las dos opciones de instalación), mapa de roles y quién manda, tabla de modelo y esfuerzo, reglas que nunca cambian, índice de referencias con cuándo leer cada una, y qué fichero de modo cargar según `mode`.
- [ ] **Step 3:** Referencias, generalizando desde Tavertti: `roles.md` (flujo-agentes «Roles y modelos» + «Esfuerzo por rol»), `coordinacion.md` (README de `.coordinacion/` + reglas + `cuadrilla.json`), `flujo-hito.md` (abrir, ejecutar, registrar con `task-done`, cerrar con `close-milestone`, H0, protocolo de mensajes, relevo; apoyándose en las skills de superpowers por su nombre), `revision.md` (checklist de 10 puntos de `AGENTS.md`, revisor de planes, auditor, gravedades, nada se mergea con altos o medios), `buenas-practicas.md` (spec §10), `diseno.md` (spec §13 + sección «Diseño de interfaz» de `AGENTS.md`), `contexto-y-tokens.md` (secciones «Contexto de los agentes» y «Ahorro de tokens»).
- [ ] **Step 4:** Repetir el escenario con la skill (GREEN) y cerrar huecos que aparezcan (REFACTOR). Anotar el resultado en `docs/pruebas/nucleo.md`.
- [ ] **Step 5:** `claude plugin validate ./ --strict` → 0. Commit `feat: add the core cuadrilla methodology skill`.

### Task 6: Referencias de modo

**Files:**
- Create: `skills/cuadrilla/references/{modo-hc,modo-herdr,modo-subagentes}.md`

- [ ] **Step 1:** `modo-hc.md` desde `hc --skill` (ejecutarlo para tener la versión vigente): lanzar `hc run --bg --name <hito>-<rol>-<n> --cwd <worktree> claude --agent cuadrilla:<rol> --model <m> --effort <e> "<encargo>"`, comprobar `first_message.sent`, diálogo de confianza con `hc keys <t> down enter`, esperar con `hc wait --children any|all` (nunca `sleep`), leer con `hc read --lines N`, los hijos informan con `hc send $HC_TERMINAL_ID "<mensaje del protocolo>"`, worktrees con `git worktree add/remove`, `--outlive-parent` solo para coordinadores. Verificar con `hc run --help` que cada flag existe.
- [ ] **Step 2:** `modo-herdr.md` desde `~/.agents/skills/herdr/SKILL.md` y la sección «Herramientas» de `flujo-agentes.md`, con `--agent cuadrilla:<rol>` tras `--`.
- [ ] **Step 3:** `modo-subagentes.md`: el jefe es la sesión principal; lanza `coordinador` con el Agent tool; el coordinador crea el worktree con `git worktree add` y lanza `implementador` y revisores con la ruta absoluta del worktree en el encargo; respuestas finales con las mismas líneas del protocolo; si fuera de Herdr hay binarios de Herdr instalados (`installed` del preflight), avisar y preguntar si seguir.
- [ ] **Step 4:** Commit `feat: add hc, herdr and subagent execution modes`.

### Task 7: Agentes por rol

**Files:**
- Create: `agents/{jefe,planificador,revisor-plan,coordinador,implementador,revisor-codigo,revisor-diseno,revisor-docs,auditor}.md`

- [ ] **Step 1:** Cada uno con frontmatter `name`, `description` (cuándo usarlo), `model` y `effort` de los Global Constraints, `color`, `skills: cuadrilla` (comprobar el formato con `claude plugin validate`), `disallowedTools: Agent` salvo jefe y coordinador; `revisor-*` y `auditor` además `disallowedTools: Edit, Write, NotebookEdit` salvo para su fichero de informe (lo escriben con Bash al scratchpad o a `.coordinacion/auditorias/` en el caso del auditor).
- [ ] **Step 2:** Cuerpos desde los briefs de Tavertti generalizados: `coordinador` (coordinador-backend/frontend sin lo de Tavertti), `revisor-plan` (revisor-plan.md), `auditor` (auditoria-fable.md), `implementador` (no decide, escala con `COORD:`, TDD, informe final), `revisor-codigo` (checklist de `revision.md`, informe a fichero, responde ruta + recuento), `revisor-diseno` (spec §13, impeccable + web-design-guidelines, capturas a fichero, web 360 px y escritorio, móvil en simulador), `jefe` y `planificador` (flujo-hito). Cada uno lee el `AGENTS.md` del proyecto y carga las skills de stack que declare su sección «Stack de cuadrilla».
- [ ] **Step 3:** `claude plugin validate ./ --strict` → 0. Commit `feat: add role agents`.

### Task 8: Plantillas

**Files:**
- Create: `templates/coordinacion/{README,estado,decisiones,arquitectura,negocio,pendientes,flujo-agentes}.md`, `templates/coordinacion/cuadrilla.json`, `templates/AGENTS.md`, `templates/PRODUCT.md`, `templates/briefs/LEEME.md`

- [ ] **Step 1:** Estructura y reglas de los ficheros de `.coordinacion/` de Tavertti, con marcadores `<<…>>` que `init` rellena con lo deducido; `estado.md` con el marcador que exige `evidence-check` y la sección «## Por dónde continuar». `flujo-agentes.md` del proyecto: solo lo propio (áreas, umbrales distintos si los hay) y enlace a la skill.
- [ ] **Step 2:** `templates/AGENTS.md`: secciones de `tavertti/AGENTS.md` sin lo de Tavertti, más «Stack de cuadrilla» (skills de stack que cargan los agentes) y «Comandos» rellenados desde `cuadrilla.json`.
- [ ] **Step 3:** `templates/PRODUCT.md` con las preguntas de producto que `init` hace al propietario. `DESIGN.md` no tiene plantilla: lo produce la skill `impeccable`.
- [ ] **Step 4:** Commit `feat: add project templates`.

### Task 9: Skill `init` y referencia de diagnóstico

**Files:**
- Create: `skills/init/SKILL.md`, `skills/cuadrilla/references/diagnostico.md`

- [ ] **Step 1:** `SKILL.md`: `name: init`, `disable-model-invocation: true`, `argument-hint: "[--update]"`. Pasos de la spec §7: preflight (para si falla y ofrece las dos vías; si el propietario elige «instálalo tú», ejecuta los comandos de `install` y vuelve a pasar el preflight), modo en una línea, diagnóstico sin tocar nada, informe (incongruencias, faltas, sobras, propuesta fichero a fichero), preguntas de producto todas juntas, montaje tras visto bueno en worktree `chore/cuadrilla-init` desde `main` (copia de `scripts/` con su versión en `cuadrilla.json`, plantillas rellenas, `CLAUDE.md` → `@AGENTS.md`, `DESIGN.md` con impeccable, plan del H0 con la infraestructura que falte), ramas y worktrees abiertos apuntados en `estado.md`, merge solo con visto bueno. Modo actualización cuando ya existe `cuadrilla.json`.
- [ ] **Step 2:** `diagnostico.md`: qué leer, cómo deducir stack, comandos y tipo de UI (web, móvil, ninguna), qué skills de stack declarar, checklist de faltas (check único, lint de deprecados, control de dependencias, e2e, stress, evidencias, `PRODUCT.md`, `DESIGN.md`, impeccable detect si hay UI web), cómo detectar incongruencias entre docs y con el código, cómo decidir áreas y coordinadores, y el formato del informe.
- [ ] **Step 3:** Prueba de escenario sobre una copia de solo lectura de zetero (`git clone ~/Proyectos/zetero <scratchpad>/zetero-copia`): un subagente con la skill debe parar tras el informe y producir al menos las incongruencias conocidas (AGENTS.md vs CLAUDE.md, Astro vs Expo). Resultado en `docs/pruebas/init.md`. La copia se deja en el scratchpad.
- [ ] **Step 4:** Commit `feat: add the init skill and project diagnosis`.

### Task 10: Skill `siguiente`

**Files:**
- Create: `skills/siguiente/SKILL.md`

- [ ] **Step 1:** `name: siguiente`, invocable por usuario y por modelo con la frase «jefe, vamos con lo siguiente». Sin `cuadrilla.json` → solo sugiere `/cuadrilla:init`. Con él: preflight, leer `.coordinacion/` entero, abrir el siguiente hito según `flujo-hito.md` (o el H0 si está pendiente).
- [ ] **Step 2:** Commit `feat: add the next-milestone skill`.

### Task 11: Skills de stack

**Files:**
- Create: `skills/stack-go/SKILL.md`, `skills/stack-expo-rn/SKILL.md`, `skills/stack-nextjs/SKILL.md`, `skills/stack-nestjs/SKILL.md`

- [ ] **Step 1:** `stack-go` desde `tavertti/AGENTS.md` y `docs/adr/` (convenciones Go, SA1019 + forbidigo, `go mod why`, `-race`, tests de integración) sin nada de RLS ni módulos de Tavertti.
- [ ] **Step 2:** `stack-expo-rn`: remite a la skill de usuario `arquitectura-rn` (no la duplica) y añade comprobación en simulador iOS y Android en claro y oscuro con capturas a fichero, lint de deprecados en TS y control de dependencias con `expo install --check`.
- [ ] **Step 3:** `stack-nextjs` y `stack-nestjs`: buenas prácticas de la versión estable actual consultadas con context7 en el momento (versión y fecha anotadas en la skill): estructura, server/client components o módulos y DI, tests, lint de deprecados, comprobación en navegador.
- [ ] **Step 4:** Las cuatro: menos de 120 líneas, sin ORM, base de datos ni auth concretos. Commit `feat: add stack skills`.

### Task 12: Escenario de convivencia, instalación y verificación final

- [ ] **Step 1:** Escenario (Review Focus 1): subagente con el plugin cargado (`claude --plugin-dir ~/Proyectos/cuadrilla -p "jefe, vamos con lo siguiente"`) dentro de una copia de Tavertti en el scratchpad → no debe actuar, solo sugerir `/cuadrilla:init`. Resultado en `docs/pruebas/convivencia.md`.
- [ ] **Step 2:** `npm test` y `claude plugin validate ./ --strict` en verde.
- [ ] **Step 3:** `claude plugin marketplace add ~/Proyectos/cuadrilla` y `claude plugin install cuadrilla@cuadrilla --scope user`; `claude plugin list` muestra `cuadrilla@cuadrilla` habilitado.
- [ ] **Step 4:** Revisión independiente de toda la rama (Opus, checklist de `revision.md`); corregir altos y medios.
- [ ] **Step 5:** Commit `docs: record install and scenario results`. Actualizar la memoria `pending-orchestration-skill` del proyecto Tavertti a «construido; falta piloto en zetero».

El piloto en zetero (`/cuadrilla:init` real) se hace con el propietario delante, después de este plan.
