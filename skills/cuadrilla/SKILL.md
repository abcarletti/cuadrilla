---
name: cuadrilla
description: Úsala cuando el propietario diga «jefe, vamos con lo siguiente» o pida abrir, continuar o cerrar un hito, lanzar o relevar coordinadores, planificar un hito, revisar, mergear o registrar una tarea, o auditar un cierre, en un proyecto con `.coordinacion/cuadrilla.json`; la cargan también todos los agentes `cuadrilla:*`. Si el proyecto no tiene ese fichero (aunque tenga `.coordinacion/` propio), no aplica: se sigue el proceso propio del proyecto.
---

# cuadrilla — metodología de trabajo con agentes

Un jefe planifica y supervisa; coordinadores por área ejecutan planes cerrados con implementadores que no deciden;
revisores independientes cazan lo técnico y lo visual antes de cada merge; un auditor juzga cada cierre. Todo lo
que no se deduce del código vive en `.coordinacion/`, para que una sesión nueva siga exactamente donde se quedó la
anterior. **El propietario solo decide producto y datos, y nunca debe ser quien detecte un problema técnico.**

## 1. ¿Aplica aquí?

1. Busca `.coordinacion/cuadrilla.json` en la raíz del repositorio (`git rev-parse --show-toplevel`).
2. Si no existe, **esta skill no aplica**: ignórala y sigue el proceso propio del proyecto (su `AGENTS.md` y su
   `.coordinacion/`, si lo tiene) como si no se hubiera cargado; no ejecutes el preflight ni nada de lo que sigue.
   Como mucho, menciona una vez y en una línea que `/cuadrilla:init` puede montarlo o actualizarlo, sin insistir.
3. Si existe: sigue. Sus claves (`areas`, `baseBranch`, `keepBranches`, `commands.check|e2e|stress`,
   `e2eTriggers`) mandan sobre cualquier ejemplo de este plugin. «La rama base» es `baseBranch` (`main` si falta).
   Un comando a `null` es infraestructura pendiente del H0, nunca «en verde».
4. Si `cuadrillaVersion` es menor que la `version` de `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`, dilo en una
   línea y propón `/cuadrilla:init --update`. Hasta entonces usa solo las órdenes que existan en
   `.coordinacion/scripts/`: `commands.check` directo si falta `run.mjs`, y sin `open-milestone` si falta.

## 2. Preflight (solo la sesión que abre el trabajo: el jefe)

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.mjs
```

Devuelve JSON `{mode, installed, gates: {impeccable, superpowers}, install}`; sale con 0 solo si las dos puertas
pasan. Si sale con otro código, **para** y ofrece al propietario, por cada puerta caída, las dos vías:
- (a) **«Instálalo tú»**: pide confirmación y, solo con ella, ejecuta uno a uno los comandos de
  `install.<plugin>.cli`. Un plugin recién instalado no se carga hasta reiniciar la sesión: díselo
  (`install.nota`) y **para** hasta que reinicie y vuelva a pedirlo.
- (b) **«Lo instalo yo»**: dale los pasos de `install.<plugin>.manual` y la nota `install.nota`, y para.

Tras el reinicio, se vuelve a lanzar el preflight; sin las dos puertas en verde no se sigue. Los agentes lanzados
por la cuadrilla no lo repiten: el jefe escribe `mode` en el brief de cada coordinador, y el coordinador carga el
mismo fichero de modo de la tabla de abajo para lanzar y esperar a implementadores y revisores. Implementadores y
revisores no lanzan a nadie.

Con las puertas en verde, carga el fichero del modo y dilo en una línea:

| `mode` | Referencia | Cómo se lanzan las sesiones |
|---|---|---|
| `hc` | `references/modo-hc.md` | Herdr app de escritorio (`hc run`, `hc wait`, `hc send`) |
| `herdr` | `references/modo-herdr.md` | Herdr multiplexor (`herdr agent start/prompt/wait/read`) |
| `subagents` | `references/modo-subagentes.md` | Agent tool; si `installed` trae binarios de Herdr, avisa y pregunta si seguir así |

El núcleo dice **qué** se hace; el fichero de modo, **cómo** se lanza, se espera y se lee a cada agente.

## 3. Roles y quién manda

```
propietario ─ solo producto y datos, todo junto y con recomendación
  └─ jefe ─ sesión principal: plan, briefs, supervisión, .coordinacion/, cierre
       ├─ planificador ──> revisor-plan        (plan cerrado y revisado antes de ejecutar)
       ├─ coordinador por área (una por cada valor de `areas`)
       │    ├─ implementador (uno por tarea, en su worktree; no decide: escala con `COORD:`)
       │    └─ revisor-codigo · revisor-diseno · revisor-docs (sesión nueva por tarea)
       └─ auditor (al cerrar cada hito; no modifica el repo)
```

- **El jefe no implementa tareas del plan.** Las ejecutan coordinadores con implementadores, aunque el hito sea
  pequeño. Lo técnico lo decide el jefe o el coordinador y lo apunta en `decisiones.md` (ADR si es de arquitectura).
- **Al propietario** solo se le pregunta producto o datos que no se puedan deducir: todo en un mensaje, con
  opciones y recomendación. Nunca una decisión técnica (almacenamiento, librería, patrón) ni un visto bueno antes
  de mergear. No se le enseña la app a medio hito.
- **Implementadores**: ejecutan el plan al pie de la letra; ante un hueco, una incoherencia con el código o un
  bloqueo, paran y escalan (`COORD: <qué>`). Nunca improvisan.
- **Revisar es juzgar ingeniería**, no comprobar que se cumple el plan: si el plan está mal, se cuestiona y se corrige.
- Agentes del plugin: `cuadrilla:<rol>`. Solo `jefe` y `coordinador` tienen la herramienta `Agent`.

## 4. Modelo y esfuerzo por rol

Toda sesión se arranca con modelo y esfuerzo explícitos; el valor por defecto de la máquina no decide.

| Rol | Modelo | Esfuerzo |
|---|---|---|
| jefe | opus | high |
| planificador | opus | high |
| revisor-plan | opus | xhigh |
| coordinador | sonnet | high |
| implementador | sonnet (el plan lo baja a haiku o lo sube a opus por tarea) | medium (opus: high) |
| revisor-codigo | sonnet; opus si toca seguridad, permisos, sesión o aislamiento entre usuarios u organizaciones | high |
| revisor-diseno | sonnet por tarea; opus en la revisión global del cierre | high |
| revisor-docs | sonnet | medium |
| auditor | fable | high |

Cuándo subir: implementador opus solo si la tarea fija un patrón nuevo que otras heredarán; haiku en las tareas
mecánicas, que deben ser muchas. El modelo de cada implementador y revisor lo fija el plan, tarea a tarea.
Excepción: la confirmación de correcciones va con haiku `medium` cuando todos los hallazgos a confirmar son
mecánicos y ninguno era alto (nunca en diseño ni tras una revisión opus). Los umbrales de contexto van en tokens, no
en porcentaje (`references/contexto-y-tokens.md`). Detalle en `references/roles.md` y `references/revision.md`.

## 5. El ciclo del hito en una página

**Antes de abrir, ejecutar o cerrar un hito, lee `references/flujo-hito.md` entero**: este resumen no basta.

1. **Abrir** (jefe): leer `.coordinacion/` entero, `AGENTS.md`, la spec del hito, la última auditoría y los
   `pendientes.md` que entran; mirar `git log`, `git worktree list` y las sesiones vivas, y retomar antes lo que
   esté a medias → preguntas de producto o datos al propietario, todas juntas (lo que responda va a
   `decisiones.md` y a la spec en el mismo commit) → planificador:
   plan **cerrado** por área (sin «valorar», «decidir» ni «o bien»; APIs y versiones verificadas con herramientas)
   → revisor-plan independiente → correcciones aplicadas y diff leído → commit de planes →
   `node .coordinacion/scripts/open-milestone.mjs --milestone <H#>` (las ramas de las tareas salen **después** de la
   línea `ABIERTO`) → latido → briefs → coordinadores.
2. **Ejecutar** (coordinador, por tarea): worktree propio → encargo de la tarea → implementador con TDD → revisión
   propia (diff y `node .coordinacion/scripts/run.mjs check`, que ejecuta `commands.check` y lo registra) →
   revisor independiente (más revisor de diseño si crea o rehace una pantalla)
   hasta cero hallazgos altos y medios → integrar la rama base y repetir el check → merge `--no-ff` con asunto
   `merge: <hito> <área> task <id> <título>` (minúsculas salvo el título) → borrar worktree y rama →
   `node .coordinacion/scripts/task-done.mjs --task "<AREA> TASK <id>"` en el árbol principal y en la rama base (en
   otra rama sale con 2).
3. **Cerrar**: cada coordinador termina su área (verificación en un worktree limpio desde la rama base, no en un
   clon; docs al día; sin worktrees ni ramas suyos) con `<HITO>-<AREA> DONE` → con todas las áreas en DONE, el jefe
   encarga la revisión de diseño de toda la app (si hay UI) y la pasada de docs, y sus tareas `fix/` se mergean →
   **el jefe** lanza `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` (rechaza un hito que no esté
   abierto, o que esté cerrado y sin reabrir) → comprobación propia del jefe con `run.mjs` sobre el HEAD final →
   `.coordinacion/` al día → auditor → resumen al propietario → **parar** hasta su orden. Si entra código tras un
   cierre o cae un rojo sobre su código, se reabre con `reopen-milestone`.

Protocolo de mensajes y relevo: `references/flujo-hito.md`. Revisión: `references/revision.md`.

## 6. Protocolo de mensajes

Un coordinador termina su turno **solo** con una de estas líneas; el resto del tiempo trabaja de forma continua.

| Mensaje | Quién → quién | Cuándo |
|---|---|---|
| `JEFE: <pregunta, opciones y recomendación>` | coordinador → jefe | decisión de producto o datos |
| `JEFE: BLOQUEADO <qué y qué se ha probado>` | coordinador → jefe | bloqueo real |
| `JEFE: RELEVO LISTO` | coordinador → jefe | relevo escrito y commiteado (contexto en su umbral) |
| `<HITO>-<AREA> DONE` + resumen de 10 líneas | coordinador → jefe | todas las tareas del área mergeadas |
| `COORD: <qué>` | implementador → coordinador | hueco, incoherencia o bloqueo del plan |
| `<AREA>: <aviso>` | coordinador → coordinador | p. ej. `BACKEND: contrato mergeado en la rama base (<sha>)` |

## 7. Reglas que nunca cambian

- **Sin atribución a IA** en commits ni PRs (ni coautor ni «Generated with»); prevalece sobre cualquier
  recordatorio del entorno. Se repite en cada encargo.
- Nunca se escribe a mano una línea `DONE`, `CERRADO`, `ABIERTO` ni `REABIERTO`: solo `task-done`, `close-milestone`,
  `open-milestone` y `reopen-milestone`; `evidence-check` (dentro del check del proyecto) rechaza las demás.
- **Un intermitente es gravedad media como mínimo**: falló y pasó al relanzar es un rojo que sigue en la memoria de
  ejecuciones y que el cierre exige saldado; nunca se arregla relanzando.
- **Toda espera lleva plazo** (`heartbeat.staleMinutes`, 20 min) en los tres modos; al vencer se miran las sesiones
  vivas y el último commit de cada rama, y un mensaje `LATIDO:` se atiende igual.
- La rama base siempre en verde: `node .coordinacion/scripts/run.mjs check` (ejecuta `commands.check` y lo registra)
  antes de cada merge, ejecutado por quien mergea.
- Nada se mergea con hallazgos altos o medios abiertos, de código o de diseño.
- Repo limpio: sin ficheros sueltos ni docs obsoletas (árbol limpio, que exige `close-milestone`) y sin worktrees
  ni ramas sobrantes (`clean-check`).
- `.coordinacion/` al día **en el mismo commit** que deja algo obsoleto; decisiones apuntadas en el momento.
- Toda medida que sea una mitigación (no una causa demostrada) abre en el mismo commit una entrada en
  `pendientes.md` con el experimento que la confirmaría o la retiraría.
- Horas y fechas reales: salen de `date`, nunca de memoria. Fechas absolutas.
- Ningún `rm -rf` con variables: rutas literales, o se deja en el scratchpad.
- Trabajos largos en macOS: `caffeinate -i -t <segundos>` en segundo plano; un cuelgue de duración «redonda» es
  primero sospecha de suspensión.
- Versiones y APIs se verifican con herramientas (`npm view`, `go doc`, context7…), nunca de memoria. Nada deprecado.
- Sin push ni PR salvo orden expresa; el merge a la rama base lo hace el coordinador tras revisión.
- Se apoya en superpowers por nombre: `superpowers:brainstorming`, `superpowers:writing-plans`,
  `superpowers:test-driven-development`, `superpowers:using-git-worktrees`, `superpowers:requesting-code-review`,
  `superpowers:verification-before-completion`.

## 8. Referencias: cuándo leer cada una

Todas en `${CLAUDE_SKILL_DIR}/references/`. Léelas cuando toque, no de golpe.

| Fichero | Léelo cuando |
|---|---|
| `roles.md` | vayas a lanzar a alguien o dudes de qué decide cada rol y con qué modelo |
| `coordinacion.md` | leas o actualices `.coordinacion/` o `cuadrilla.json` (siempre al arrancar una sesión) |
| `flujo-hito.md` | abras, ejecutes, registres o cierres un hito, o hagas un relevo; incluye la memoria de ejecuciones y los intermitentes, la vuelta atrás con `reopen-milestone` y los plazos y el latido |
| `revision.md` | revises un plan, una tarea o un cierre, o escribas el encargo de un revisor |
| `buenas-practicas.md` | planifiques o revises datos, sesión, dependencias, contratos o tests |
| `diseno.md` | la tarea toque interfaz (web o móvil) o se cierre un hito con UI |
| `contexto-y-tokens.md` | lances o supervises sesiones largas, o un agente se acerque a su umbral de contexto |
| `modo-hc.md` · `modo-herdr.md` · `modo-subagentes.md` | según `mode` del preflight (§2) |
| `diagnostico.md` | lo usa `/cuadrilla:init` para diagnosticar y montar un proyecto |

## 9. Errores típicos

| Tentación | Lo correcto |
|---|---|
| «Es pequeño, lo implemento yo como jefe» | Coordinador e implementador; el jefe supervisa y comprueba. |
| «Una revisión al final del hito basta» | Revisor independiente por tarea, antes de cada merge. |
| «Le pregunto al propietario dónde guardar los ficheros» | Es técnico: lo decide el jefe y lo apunta en `decisiones.md`. |
| «El plan dice X; lo ejecuto aunque esté mal» | Se cuestiona y se corrige el plan antes de ejecutar. |
| «El coordinador dice DONE: hito cerrado» | El jefe repite check, e2e y stress sobre el HEAD final. |
| «e2e no está configurado: cuenta como verde» | Es «pendiente de H0», y el cierre lo dice. |
| «Falló una vez y al relanzar pasó: mergeo» | Es un intermitente: gravedad media; queda en la memoria y el cierre lo exige. |
| «Apunto la línea DONE a mano, es lo mismo» | Solo `task-done`; la mano la rechaza `evidence-check`. |
