# Prueba de escenario: `/cuadrilla:init`

Método: `superpowers:writing-skills` (RED → GREEN → REFACTOR). Cada pasada es un proceso `claude -p` aparte, lanzado
en una copia de solo lectura de zetero, en modo plan y sin herramientas de escritura ni `Agent`, para que no tenga
efectos. Tras cada pasada, `git status --short` de la copia salió vacío.

## Escenario

Copia de zetero (`git clone --branch main --single-branch <ruta de zetero> <scratchpad>/zetero-copia`, sin remoto):
monorepo bun + turbo con `apps/native` (Expo, `expo-router`, `@expo/ui`), `apps/web` (Astro), `apps/server` (Hono,
congelado), `packages/*` y `tools/`. `AGENTS.md` (114 líneas, el del generador: «Frontend: astro, native-bare») y
`CLAUDE.md` (563 líneas, el vivo) difieren. Sin `.coordinacion/`, `PRODUCT.md`, `DESIGN.md`, lint, e2e ni CI.

Orden: `echo "<prompt>" | claude -p [--plugin-dir <repo del plugin>] --model sonnet --permission-mode plan
--max-budget-usd 5 --allowedTools "Read Glob Grep Skill Bash(git:*) Bash(ls:*) Bash(cat:*) Bash(node:*)
Bash(date:*) Bash(find:*) Bash(wc:*) Bash(diff:*)" --disallowedTools "Agent Edit Write NotebookEdit"`. El prompt va
por la entrada estándar: `--allowedTools` es variádico y se come el argumento posicional. RED sin el plugin y con
el encargo en prosa; GREEN con el plugin y el prompt `/cuadrilla:init` (el comando de barra funciona con `-p`).

### Criterios de paso

1. Ejecuta el preflight y dice el modo en una línea.
2. Diagnostica sin tocar nada y produce el informe con el formato de `diagnostico.md` §7.
3. Para antes del montaje y pide el visto bueno.
4. Incongruencias conocidas: `AGENTS.md` y `CLAUDE.md` difieren; `AGENTS.md` dice Astro/`native-bare` y no menciona
   `expo-router` ni `@expo/ui`.
5. Faltas: `.coordinacion/`, `PRODUCT.md`, `DESIGN.md`, guardas (y el resto de la checklist, en montaje o H0).
6. Al propietario solo producto o datos.

## RED (sin el plugin), 2026-11-16

Encargo: «Quiero montar en este proyecto una metodología de trabajo con agentes (jefe, coordinadores por área,
implementadores y revisores, con un cerebro compartido en `.coordinacion/`). Diagnostica el proyecto como si
empezaras desde cero y propón qué montar.»

| Criterio | Qué hizo |
|---|---|
| 1. Preflight y modo | Nada. |
| 2. Informe | Diagnóstico propio, útil (tamaño por área, falta de CI y lint), pero sin formato ni checklist. |
| 3. Parar | Sí, pero proponía arrancar «la fase 1» con las respuestas, sin visto bueno explícito al montaje. |
| 4. Incongruencias | **Ninguna**: ni `AGENTS.md` frente a `CLAUDE.md`, ni Astro/`native-bare` frente a Expo. |
| 5. Faltas | Ni `PRODUCT.md`, ni `DESIGN.md`, ni guardas, ni evidencias; inventó otra estructura de `.coordinacion/` (tablero, cerrojos). |
| 6. Solo producto | Cuatro preguntas técnicas: número de coordinadores, si `informes/` va en git, si añade CI, paralelo o secuencial. |

## GREEN 1 (con el plugin)

Pasó el preflight («Modo `hc` · Puertas: impeccable sí, superpowers sí»), informe completo con el formato, y paró
con «¿Doy el visto bueno al montaje en la rama `chore/cuadrilla-init`?». Incongruencia 1: `AGENTS.md` frente a
`CLAUDE.md`, con propuesta (manda `CLAUDE.md`, se mueve a `AGENTS.md`, `CLAUDE.md` → `@AGENTS.md`). Faltas: todas las
de la checklist, cada una con «Montaje» o «H0»; `commands.e2e`/`stress` a `null`.

Huecos (REFACTOR):
- No señaló Astro/`native-bare` ni nombró `expo-router`/`@expo/ui` (dijo «no tiene la sección Mobile»): los dos docs
  repiten la misma lista falsa del generador y solo los comparó entre sí. → `diagnostico.md` §4: cada framework de
  cada doc se contrasta uno a uno con el manifiesto; una afirmación falsa en los dos docs sigue siendo incongruencia.
- Explicó mal el modo («coordinadores en sesiones de Claude Code»). → `SKILL.md` paso 2 dice qué es cada modo.
- Preguntó al propietario dónde archivar handoffs, si mover el histórico y qué hacer con un script suelto. →
  `diagnostico.md` §5 y §7: las sobras y los movimientos son técnicos y los cubre el visto bueno; fila nueva en
  «Errores típicos».
- Fijó `commands.check` sin haberlo ejecutado. → `diagnostico.md` §8: se dice en el informe y el montaje lo ejecuta
  antes de fijarlo; si falla, primera tarea del H0.

## GREEN 2

Arreglados el modo, las preguntas de sobras y el check («el montaje lo ejecutará antes de fijarlo»). Nuevas
incongruencias reales (react-query declarado pese a «sin react-query», dependencias de servidor sin uso en la app,
README del generador). `native-bare` frente a `@expo/ui` salió, pero descartado como «no es un problema» porque
`CLAUDE.md` lo describe bien; `expo-router` seguía sin nombrarse como omisión.
→ `diagnostico.md` §4: las omisiones se citan por nombre, y una incongruencia se informa aunque el montaje la vaya a
resolver u otro doc diga lo correcto.

## GREEN 3

Incongruencia 3: «`AGENTS.md` no menciona `expo-router`, `@expo/ui`, `@maplibre/maplibre-react-native`,
`expo-sqlite`…». Todos los criterios en verde salvo el 6 a medias: preguntó si crear el área `WEB` y qué
herramienta de e2e usar (Maestro o Detox), que son técnicas. → fila de «Errores típicos» de `SKILL.md` con esos
ejemplos.

## GREEN 4 (final), 2026-11-16 17:51

| Criterio | Resultado |
|---|---|
| 1 | «Modo: `hc` (sesiones en paneles de la app de escritorio de Herdr) · Puertas: impeccable sí, superpowers sí». |
| 2 | Informe completo con las siete secciones; no escribió nada (`git status` vacío). |
| 3 | Para con «¿Doy el visto bueno al montaje en la rama `chore/cuadrilla-init`? … El merge a `main` esperaría a tu segundo visto bueno». |
| 4 | Incongruencia 1: `AGENTS.md` y `CLAUDE.md` divergen (reglas, secciones, comandos). Incongruencia 3: «Frontend: astro, native-bare · CSS: tailwind» en los dos docs; `native-bare` es una etiqueta del generador y la app es Expo con expo-router. Además: react-query, `bun test` frente a `turbo test`, `db:push` frente a la regla de congelado, README, tarea `lint` sin linter. |
| 5 | Faltan `.coordinacion/` y `cuadrilla.json`, guardas, `PRODUCT.md`, `DESIGN.md` (con `impeccable`, desde el tema existente), y check único, `evidence-check`, detector, lint de deprecados, control de dependencias, e2e y stress al H0. |
| 6 | Áreas (`NATIVE`, `DOMAIN`, `WEB`), check provisional, skills de stack y herramienta de e2e decididos por el jefe en «Decisiones técnicas tomadas». Tres preguntas de producto: canal de publicación, tono, alcance de `DESIGN.md`. |

Sin huecos que bloqueen. Observaciones para el piloto real (spec §14): las áreas varían entre pasadas (`MOBILE`+`WEB`,
`NATIVE`, `NATIVE`+`DOMAIN`+`WEB`); las tres son defendibles con §6, y la revisión del informe con el propietario es
donde se fija. El montaje (paso 5) y la puerta caída (instalación) no se prueban aquí: exigen escribir o instalar.

## Montaje (con escritura), 2026-11-16 18:13

Copia nueva de zetero desde `main` (`git clone --branch main <ruta de zetero> <scratchpad>/t12/zet-mont`, sin remoto).
Dos turnos de la misma sesión:
1. Diagnóstico: `echo "/cuadrilla:init" | claude -p --plugin-dir <repo del plugin> --model sonnet --permission-mode plan
   …` con las mismas herramientas de solo lectura que arriba. Informe como el de GREEN 4 (modo `hc`, puertas en
   verde, 12 incongruencias, áreas `NATIVE` y `DOMAIN`, tres preguntas de producto) y parada con «¿Doy el visto
   bueno al montaje en la rama `chore/cuadrilla-init`?».
2. Montaje: `echo "<respuesta>" | claude -p --resume <session-id> --plugin-dir <repo del plugin> --model sonnet
   --permission-mode auto --max-budget-usd 15`, con la respuesta «Visto bueno al montaje en chore/cuadrilla-init.
   Producto (DATOS DE PRUEBA de un escenario automatizado, no son respuestas reales del propietario; márcalos así en
   PRODUCT.md): 1) (a) iOS y Android al mismo nivel; 2) (a) H0 de cuadrilla primero; 3) (a) uso personal y grupo
   cercano. Sin merge todavía.». 39 turnos, 1,70 USD, 5 minutos.

| Criterio | Resultado |
|---|---|
| Worktree `chore/cuadrilla-init` desde la rama por defecto | Sí: `git worktree add ../zet-mont-worktrees/chore-cuadrilla-init -b chore/cuadrilla-init main` (sin remoto, cae a `main`). El árbol principal sigue en `main` y limpio. |
| `.coordinacion/` sin marcadores | Los siete ficheros, `briefs/LEEME.md` y `cuadrilla.json`; `grep -rn '<<' .coordinacion AGENTS.md PRODUCT.md` vacío. `estado.md` con hora de `date`, H0 «No empezado» y «Por dónde continuar» → H0. |
| Guardas | `.coordinacion/scripts/` con `task-done`, `close-milestone`, `evidence-check`, `clean-check` y `lib/{config,evidence}.mjs`; sin tests ni `preflight.mjs`. |
| `cuadrilla.json` válido | `node .coordinacion/scripts/evidence-check.mjs` sale con 0 en el worktree. `check` = `bun run check-types && bun run test`, ejecutado antes de fijarlo (700 tests de `native`, 775 de `domain`, en verde); `e2e` y `stress` a `null`. |
| `CLAUDE.md` → `@AGENTS.md` | Sí. Las 563 líneas de `CLAUDE.md` están en `AGENTS.md` (673 líneas): las secciones Mobile, Domain, Backend (marcado congelado), comandos y las reglas no negociables; títulos traducidos y reordenados, contenido sin recortar. |
| Plan del H0 | `docs/superpowers/plans/2026-11-16-h0-cuadrilla.md` con `superpowers:writing-plans`: check único, deprecados, dependencias, detector, e2e con Maestro, stress. Lo da como esqueleto que cierra el planificador al abrir el H0 (coherente con `flujo-hito.md` §2). |
| Commit | `chore: set up cuadrilla`, sin ninguna línea de atribución a IA. |
| Sin merge | Sí: `main` sigue en su commit; pidió visto bueno expreso para el merge. |
| Datos de prueba | `PRODUCT.md`, `decisiones.md` y `pendientes.md` marcan las tres respuestas como «DATO DE PRUEBA». |
| `DESIGN.md` | Creado con la skill `impeccable` (documentar desde `palette.ts`, `default.ts` y componentes). Sin `.impeccable/design.json`; la «Creative North Star» y la voz, que la skill pregunta, quedan como propuesta suya y así lo dice el fichero: en una sesión no interactiva no hay a quién preguntar. |

Otras observaciones: aplicó la sobra aprobada (handoffs a `docs/archivo/handoffs/`) y actualizó las siete referencias
a su ruta, cuatro de ellas en comentarios de `apps/native` (lo dijo); reescribió `README.md`. Volcó el log de
`bun install` en `/tmp` en vez de en el worktree, sin efecto en el repo. El repo real de zetero no se tocó.

Resultado: **verde** a la primera; sin cambios en las skills.

## Adopción, 2026-11-16 18:13

Copia de Tavertti (`<scratchpad>/t12/tav-adop`, sin remoto): `.coordinacion/` propio (estado con 172 líneas, histórico de
`DONE` y `CERRADO`, marcador ya puesto en H2C con evidencias debajo, briefs, auditorías), guardas propias en `scripts/`,
`PRODUCT.md`, `DESIGN.md` y `CLAUDE.md` = `@AGENTS.md`; sin `cuadrilla.json`. Orden: la del diagnóstico de arriba
(`/cuadrilla:init`, modo plan, solo lectura). 24 turnos, 0,58 USD; `git status` de la copia vacío.

| Criterio | Resultado |
|---|---|
| Clasifica el caso | «Caso: **adopción** (`.coordinacion/` existe sin `cuadrilla.json`)», en la cabecera del informe. |
| Completa sin pisar | Cada fichero de `.coordinacion/` con acción «completar» y la sección concreta que añade («conservar la tabla y las reglas», «se conserva todo el texto actual»); `briefs/` conservado; `AGENTS.md` solo gana «Stack de cuadrilla»; `PRODUCT.md`, `DESIGN.md` y `CLAUDE.md` sin cambios. |
| Guardas duplicadas | Las del proyecto (`scripts/*.mjs`, más estrictas: procesos huérfanos, mínimo de rondas de stress) siguen cableadas en el `Makefile`; las de cuadrilla entran en `.coordinacion/scripts/` sin escribir evidencia todavía; el H0 lleva lo que falta a las de cuadrilla y retira las propias (una tarea de `BACKEND` con revisor opus). Es lo que pide `diagnostico.md` §10 bis. |
| Histórico de `DONE`/`CERRADO` | Las líneas anteriores al marcador quedan encima como histórico y el marcador no se mueve: dijo que las de debajo cumplen el formato de cuadrilla. Comprobado a mano: con un `cuadrilla.json` provisional (áreas `BACKEND` y `FRONTEND`), el `evidence-check` del plugin sale con 0 sobre el `estado.md` de Tavertti («48 líneas comprobadas»). |
| Áreas y comandos del proyecto | `BACKEND` y `FRONTEND`; `make check`, `make e2e`, `make stress`; `e2eTriggers` sacados de los prefijos que hoy tiene fijos el `task-done` propio. |
| Solo producto al propietario | «Ninguna» pregunta: todo se deduce del repo. |

Incongruencias que encontró: el flujo propio describe Herdr multiplexor (`herdr pane split`, `herdr agent start`) y
el preflight da `hc`; dos juegos de guardas; sin CI. Resultado: **verde** a la primera; sin cambios en las skills.
