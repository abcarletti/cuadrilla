# `.coordinacion/`: el cerebro compartido

Memoria de trabajo común para el propietario y todos los agentes de <<nombre del proyecto>>.
Contiene lo que **no** se deduce del código: en qué punto está el proyecto, por qué se decidió cada cosa, cómo está
organizado el sistema, qué reglas de negocio mandan y cómo se trabaja. Objetivo: que una sesión nueva del jefe, sin
ningún contexto previo, siga exactamente donde se quedó la anterior. La metodología general (roles, ciclo de hito,
guardas) está en el método de cuadrilla; aquí solo vive lo propio del proyecto.

## Ficheros

| Fichero | Qué contiene | Quién lo actualiza y cuándo |
|---|---|---|
| `cuadrilla.json` | Configuración de cuadrilla del proyecto: áreas, rama base, ramas que se conservan, comandos, rutas que disparan el e2e, y lo que exige el cierre (`closing`), la repetición de pruebas (`repeat`), los saltos esperados (`tests`) y el latido (`heartbeat`) | `/cuadrilla:init`; quien lleve el hito si cambian áreas o comandos |
| `estado.md` | Hitos hechos, hito en curso con sus tareas, bloqueos, último merge y **«## Por dónde continuar»**. Debajo del marcador `<!-- evidencia obligatoria desde aquí -->` solo escriben `task-done`, `open-milestone`, `reopen-milestone` y `close-milestone`; ninguna línea de prosa de debajo empieza por `<H#> ABIERTO\|REABIERTO\|CERRADO` ni por `<ÁREA> TASK\|HOTFIX`, o se rechaza por mal formada | Quien coordina el área en cada merge (vía `task-done`); el jefe al abrir y cerrar hitos |
| `decisiones.md` | Registro cronológico de decisiones de producto y datos (propietario) y técnicas relevantes (jefe y quien coordina), con el porqué | Quien decide, en el momento |
| `negocio.md` | Glosario del dominio y reglas de negocio vigentes, resumidas para operar | El jefe al cerrar cada hito; cualquiera que descubra una regla que falta |
| `arquitectura.md` | Mapa del sistema: estructura, flujos, dónde vive cada cosa, invariantes, reglas de dependencias | Quien coordina el área al mergear algo que lo cambie |
| `flujo-agentes.md` | Solo lo propio del proyecto (áreas, umbrales distintos, excepciones aprobadas); lo general está en el método | El jefe cuando el proceso del proyecto cambie |
| `pendientes.md` | Lo que queda para hitos futuros, con el hito en que entra; mitigaciones con su experimento | Quien lo detecte o lo aplace |
| `archivo/` | Decisiones antiguas por mes (`decisiones-<AAAA-MM>.md`), tal cual estaban | `archive.mjs`, en cada cierre |
| `auditorias/` | Informe de auditoría por hito (`<fecha>-<hito>.md`) | El auditor |
| `evidencias/` | `<H#>-<sha7>.json` de cada `CERRADO`, `<H#>-ABIERTO-<sha7>.json`, `<H#>-REABIERTO-<sha7>.json` y `tareas/` de cada `DONE`; solo los escriben los scripts, y ninguna se borra | `close-milestone`, `open-milestone`, `reopen-milestone` y `task-done` |
| `scripts/` | Guardas copiadas de cuadrilla (con `lib/`), para que funcionen sin ella | `/cuadrilla:init` (y su modo actualización) |
| `hooks/` | `pre-commit` y `pre-merge-commit`, que llaman a `scripts/hook.mjs`: la rama base solo admite código con un hito abierto y el merge exige un check verde | `/cuadrilla:init` |
| `cuadrilla-lock.json` | Un hash por fichero instalado y las rutas de fuera de `.coordinacion/` que tocó el instalador (`managed`) | el instalador |
| `asignaciones.jsonl`, `ATENCION.md`, `encargos/` y, en la raíz, `.cuadrilla/` (worktrees, informes y capturas) | Estado de esta máquina (asignaciones, avisos al propietario, briefs rellenados): no se versionan | `executors.mjs`, `attention.mjs`, el jefe |

## Reglas

1. **Siempre al día.** Si un cambio deja obsoleto algo de aquí, se actualiza **en el mismo commit**. Nunca una nota
   del tipo «ver conversación».
2. **Corto y verdadero.** Lo que alguien necesita leer en cinco minutos para seguir sin preguntar. El detalle vive
   en la spec, los ADR, `PRODUCT.md` y `DESIGN.md`; desde aquí se enlaza.
3. **Fechas absolutas** (2026-11-16), nunca «ayer». Horas sacadas de `date`, nunca escritas de memoria.
4. **Decisiones, no debates.** En `decisiones.md` entra lo decidido y su motivo; lo descartado, una línea como mucho.
5. **Cada rol lee lo suyo.** Quien implementa, lo que cita su encargo; quien planifica o revisa, `negocio.md` y su área
   en `arquitectura.md`; el jefe, antes de abrir un hito, además `estado.md`, `pendientes.md`, `flujo-agentes.md`,
   `decisiones.md` y la última auditoría. `archivo/` no se lee: se busca en él.
6. Se versiona en git (salvo lo de estado de máquina de la tabla) y entra en las revisiones como cualquier otro fichero.
7. Nunca se escribe a mano una línea `DONE`, `ABIERTO`, `REABIERTO` ni `CERRADO` bajo el marcador de `estado.md`.

## `cuadrilla.json`

- `areas`: una por cada área que se coordina, en mayúsculas (`^[A-Z][A-Z0-9-]*$`). Son las de `<ÁREA> TASK <id>` y
  `<HITO>-<ÁREA> DONE`; un área que no esté aquí la rechaza `task-done`.
- `baseBranch`: la rama de la que salen los worktrees de las tareas y a la que se mergean (`main` si falta).
- `keepBranches`: ramas del propietario que no son de la cuadrilla y que `clean-check` (y con él `close-milestone`)
  no cuenta como sobrantes, ni a ellas ni a sus worktrees. Cada entrada es un nombre exacto (`develop`) o un prefijo
  terminado en `*` (`release/*`); `[]` si no hay.
- `commands.check`: el check único del proyecto (lint, typecheck, test, `evidence-check` y, si hay UI web, el detector
  de impeccable). Obligatorio.
- `commands.e2e` y `commands.stress`: cadena, `null` o `false`. `null` = infraestructura pendiente del H0: el cierre
  queda «pendiente de H0», nunca en verde. Configurar el comando después no invalida los pendientes ya escritos.
  `false` = no aplica a este proyecto (el porqué, en `decisiones.md`): no se ejecuta ni se anota como pendiente. Sin
  stress, el cierre repite el check hasta `closing.minGreenChecks` verdes.
- `commands.worktreeSetup`: cadena o `null`: lo que `task-open` ejecuta en cada worktree nuevo (instalar dependencias).
- `commands.e2eTask`: cadena o `null` (por defecto): la orden de las e2e de lo que toca una tarea, con los huecos `{base}` (primer padre del merge) y `{files}` (rutas cambiadas, entre comillas simples para `sh`); no admite otros huecos. Ejemplo: `npx playwright test --only-changed={base}`. El e2e completo (`commands.e2e`) no se pasa por tarea: se pasa una vez por hito, en el cierre.
- `e2eTriggers`: prefijos de ruta; si un merge los toca, `task-done` corre antes `commands.e2eTask` (si es `null`, no corre nada y la evidencia deja el e2e para el cierre).
- `closing`: lo que exige el cierre y qué recorta las pruebas; todo con valor por defecto, y un `cuadrilla.json`
  de una versión anterior sin esta clave sigue siendo válido. `minGreenRuns` (30): verdes seguidos sobre el mismo código que pide el
  cierre cuando hay stress, y `minGreenChecks` (3) cuando no lo hay (`open-milestone --min-green <n>` sube el mínimo de un hito);
  `maxLoad` (2): carga por núcleo por encima de la cual un stress espera hasta 5 minutos y, si no baja, no corre (`null` no la mira); `stressSuites` (1): las suites que ejecuta una vez `commands.stress`, cada una cuenta como un verde;
  `repeatTimes` (50): veces que se repite en verde cada prueba que falló; `maxRepeatIds` (10): con más pruebas
  fallidas, el rojo es una rotura en bloque y se salda con un `check` en verde posterior; `notRunExitCodes`
  (`[129, 130, 143]`): códigos con los que una ejecución se considera «no ejecutada» (interrumpida) y no se registra; la
  lista sustituye a la de por defecto: incluye siempre 129, 130 y 143 y añade los del proyecto (un cerrojo de e2e tomado); `seedPattern` (`null`): expresión regular con un grupo que captura la
  semilla que imprime el stress; `forbiddenEnv` (`[]`): variables que recortan lo que se prueba, que con valor no
  vacío en el entorno o en `envFiles` hacen salir con 2 al cierre, a `run.mjs` y a `repeat.mjs`; `recordEnv` (`[]`):
  variables de plazos y versiones cuyo valor se anota en la evidencia; `envFiles` (`[".env"]`): ficheros de entorno
  que se miran; **por defecto solo `.env`**, y Vite, Playwright o dotenv leen también `.env.local`, `.env.test`…: si
  el proyecto los usa, hay que listarlos; `versions` (`node` y `git`): nombre a comando de las versiones que se anotan.
- `repeat`: plantilla de la orden que repite una prueba, por runner: `go`, `js`, `node` y `playwright` (`null` si el
  proyecto no lo usa). Marcadores `{pkg}`, `{test}`, `{file}`, `{project}` y `{times}`; con `{times}` el runner repite
  y la orden se lanza una vez, sin él `repeat.mjs` la lanza N veces. node:test se lanza desde la raíz.
- `tests.expectedSkips`: ruta de fichero de prueba a número de saltos esperados (`{}`); lo imprime
  `skip-check.mjs --print`. Cualquier `.only` falla y un salto que no esté aquí también.
- `tests.skipPatterns`: para pruebas que no sean JS/TS, Go ni Rust, `[{ files, skip, only? }]` como expresiones
  regulares (los ficheros, lo que salta una prueba y lo que ejecuta solo una); van antes que los tipos de serie.
- `heartbeat`: `everyMinutes` (10), `staleMinutes` (20, plazo de toda espera) y `repeatMinutes` (30) del latido.
- `cuadrillaVersion`: la versión de cuadrilla con la que se copiaron `scripts/`; la escribe el instalador (vacía hasta
  entonces) y `/cuadrilla:init` la compara para proponer actualizaciones.
- `language`: idioma de los marcadores de `estado.md` (`es` o `en`). `limits`: `reviewRounds` y `attempts` de cada
  tarea. `executors`: `allowed` (`null` = todos los conocidos salvo los experimentales, como `opencode`) y `prefer`.
- `commands.quietCheck` y `commands.cleanCheck`: comprobaciones propias de silencio y de limpieza;
  `closing.quietPatterns`:
  procesos ajenos que `quiet-check` debe mirar en toda la máquina.
- `closing.repeatLoad`: `null` o una orden que mantiene la máquina ocupada hasta que se la para. Las repeticiones de
  pruebas `js` y `playwright` corren bajo ella (repeat.mjs la lanza en su grupo de procesos y la mata al acabar), y un
  rojo de esas pruebas solo lo salda una repetición hecha con esa carga. Ejemplo:
  `"sh -c 'for i in 1 2 3 4; do (while :; do :; done) & done; wait'"`.
- `closing.adverseClock`: `null` o `{ command, clocks: [{ at, tz }] }` (1 a 6 relojes; `at` con desfase, p. ej.
  `2026-12-14T05:30:00+01:00`; `tz` una zona IANA o `UTC`). El cierre corre `command` una vez por reloj con
  `CUADRILLA_CLOCK=<at>` y `TZ=<tz>`, y un rojo lo para. El proyecto los lee en su preparación de pruebas. Ejemplo
  (Vitest, en `setupFiles`): `if (process.env.CUADRILLA_CLOCK) vi.useFakeTimers({ now: new Date(process.env.CUADRILLA_CLOCK), shouldAdvanceTime: true })`.

## Guardas (desde la raíz del árbol principal)

| Orden | Qué hace |
|---|---|
| `node .coordinacion/scripts/task-open.mjs --branch <rama> [--base <ref>]` | Crea la rama y su worktree en `.cuadrilla/worktrees/`, ejecuta `commands.worktreeSetup` e imprime la ruta |
| `node .coordinacion/scripts/archive.mjs --before <AAAA-MM-DD> [--dry-run]` | Pasa a `archivo/` las secciones con fecha de `decisiones.md` anteriores a ese día; no hace commit |
| `node .coordinacion/scripts/task-close.mjs --task "<AREA> TASK <id>" --milestone <H#> --branch <rama> --title "<título>"` | Cierre de una tarea revisada en una orden, en el árbol principal limpio y en la rama base: cerrojo `merge`, guarda del check del merge (un check verde sobre el código que deja el merge), merge `--no-ff` con el asunto `merge: <hito> <área> task <id> <título>`, borrado del worktree y la rama, y `task-done` (reintenta mientras el cerrojo esté ocupado). Si el merge choca, lo aborta y sale con 1 sin tocar nada. `task-merge.mjs` es su alias obsoleto |
| `node .coordinacion/scripts/task-batch.mjs --milestone <H#> --task "<AREA> TASK <id>" --branch <rama> --title "<título>" --task … [--dry-run]` | Cierra juntas de 2 a 5 tareas revisadas con un solo check y un solo `commands.e2eTask`, que pasan en un worktree temporal (exige `commands.worktreeSetup`). La rama base solo avanza si todo queda en verde; cada tarea conserva su merge y su `DONE` |
| `node .coordinacion/scripts/task-done.mjs --task "<ÁREA> TASK <id>"` | Justo tras el merge `--no-ff` (`merge: <hito> <área> task <id> <título>`, en minúsculas salvo el título; si el asunto no nombra la tarea, sale con 2), en el árbol principal y en la rama base (en otra rama sale con 2): `commands.e2eTask` si toca rutas de `e2eTriggers`, evidencia y línea `DONE` con hash y hora reales. `<ÁREA> HOTFIX <id>` para correcciones fuera de plan |
| `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` | Lo lanza el jefe tras la revisión final de diseño y de docs, en el árbol principal, limpio y en la rama base. El hito debe estar abierto (`ABIERTO` o `REABIERTO`; uno no abierto o ya cerrado sale con 2). Sin variables prohibidas, `clean-check`, `skip-check`, check, e2e completo (vale uno verde y limpio ya registrado sobre el código exacto del cierre, p. ej. en una rama de integración del hito; uno de `e2eTask` no vale) y stress (un stress así ya registrado desde la apertura, y no citado por su cierre anterior, también vale) hasta `closing.minGreenRuns` verdes (sin stress, el check hasta `closing.minGreenChecks`), rojos saldados; solo si todo pasa, evidencia v2 y línea `CERRADO`. Un hito reabierto se vuelve a cerrar |
| `node .coordinacion/scripts/evidence-check.mjs` | Enganchado al check del proyecto: rechaza un `DONE`, `CERRADO`, `ABIERTO` o `REABIERTO` sin evidencia ni commit del script, código posterior a un cierre y un rojo con pruebas sobre el código de un cierre vigente |
| `node .coordinacion/scripts/clean-check.mjs [--allow <worktree>]...` | Worktrees y ramas sobrantes (fuera de `baseBranch`, `keepBranches` y los `--allow`); nunca borra nada |
| `node .coordinacion/scripts/open-milestone.mjs --milestone <H#> [--min-green <n>]` | Lo lanza el jefe al abrir un hito, en el árbol principal, limpio y en la rama base, antes de crear las ramas de las tareas: escribe la línea `ABIERTO` con su evidencia en un commit propio. Se niega si un cierre vigente tiene código posterior. Imprime los otros hitos que siguen abiertos |
| `node .coordinacion/scripts/reopen-milestone.mjs --milestone <H#>` | Reabre un hito cerrado (línea `REABIERTO`, con el código posterior y los rojos como motivo); sale con 1 si no hay nada que reabrir. El hito vuelve a cerrarse con `close-milestone` |
| `node .coordinacion/scripts/run.mjs check\|check-task\|e2e\|e2e-task\|stress` | Ejecuta `commands.<tipo>` (`check-task`: `commands.checkTask` con `{base}`; `e2e-task`: `commands.e2eTask` expandida para el merge que es HEAD) y lo registra en la memoria con el código sobre el que corrió. Sale con 0 en verde, 1 en rojo (también un verde con un intermitente de Playwright, `N flaky`, que se registra en rojo; la salida cita el código real del comando) y 2 por uso, configuración o variables prohibidas; si se interrumpió o salió con un código de `closing.notRunExitCodes`, no se registra y sale con ese código |
| `node .coordinacion/scripts/runs.mjs status` | Código actual, verdes que lleva, rojos sin explicar (con su log) y últimas ejecuciones |
| `node .coordinacion/scripts/runs.mjs explain --run <id> --reason "<motivo>"` | Anota un rojo del entorno, de una prueba que ya no existe o de una rama abandonada; el motivo queda en la evidencia del cierre |
| `node .coordinacion/scripts/repeat.mjs --id <id> [--times <n>] [--command "<orden>"]` o `--pending --milestone <H#> [--list]` | Repite una prueba con la plantilla `repeat.<runner>` (o las que un hito aún debe) y lo registra; `--command` solo si el runner no tiene plantilla o esta no puede construir la orden de ese id; una vuelta que no ejecuta pruebas o que trae un `flaky` falla |
| `node .coordinacion/scripts/skip-check.mjs [--print]` | Parte del check: falla con cualquier `.only`, con un salto que no esté en `tests.expectedSkips` o con reintentos en la configuración de Vitest o Playwright o por prueba o por `describe` (`test.describe.configure({ retries })`, `test.info().retry`, `{ retry: N }`, `.retry(N)`). `--print` imprime el mapa actual |
| `node .coordinacion/scripts/quiet-check.mjs` | Falla si hay procesos ajenos de pruebas o de build en toda la máquina (`closing.quietPatterns`, `commands.quietCheck`) |
| `node .coordinacion/scripts/pendientes-check.mjs [--opening <H#>] [--closing <H#>] [--touching <base>...<rama>]` | Las entradas de `pendientes.md` que dispara ese paso |
| `node .coordinacion/scripts/task-verify.mjs --branch <rama> --base <sha> [--quick]` | La rama tiene commits y su worktree está limpio; se corre antes de creer un `DONE`. Avisa (`notice:`) de conflictos con la rama base, cambios en la configuración de lint, tipos o tests y supresiones nuevas. Con `--quick` (cambio rápido) falla si toca algo sensible: login, permisos, dinero, esquema, contratos, dependencias, CI o guardas |
| `node .coordinacion/scripts/run-with-deadline.mjs [--lock <nombre> [--wait <s>]] <segundos> <orden>` | Lanza una orden con plazo y, si se pide, con cerrojo (`check`, `e2e`, `merge`, `smoke`) |
| `node .coordinacion/scripts/doctor.mjs` · `executors.mjs` · `attention.mjs` | Diagnóstico de la máquina y del proyecto · registro de ejecutores (`detect`, `probe`, `pick`, `record`, `command`) · avisos para el propietario (`add`, `list`, `clear`) |
| `node .coordinacion/scripts/measure.mjs (--milestone <H#> \| --since <fecha> [--until <fecha>])` | Lo que costó un hito: dólares equivalentes de la API, tokens y horas por rol y modelo, de los logs de sesión (solo lee) |
| `node .coordinacion/scripts/heartbeat.mjs (--hc <terminal> \| --herdr <agente> \| --exit-on-stale --as <nombre>)... [--branch <rama>]... [--once]` | Latido sin sesión de modelo: avisa de las ramas de tarea sin actividad desde hace `heartbeat.staleMinutes`; solo escribe su estado en `<git common dir>/cuadrilla/`. Es un proceso de larga duración: sin `--once` hace una pasada cada `heartbeat.everyMinutes` y no termina |

Códigos de salida: 0 bien, 1 comprobación fallida, 2 uso o estado incorrecto; 3 fallo del entorno, 75 cerrojo o máquina ocupados y
124 plazo vencido.

La memoria de ejecuciones (`runs.jsonl`, los logs de cada rojo y el estado del latido) vive en
`<git common dir>/cuadrilla/`: fuera del árbol, compartida por todos los worktrees y **no versionada**. Un hito que se
queda abierto (olvidado o abierto por error) corta el tramo de los cierres posteriores en su propio commit: mientras
siga abierto, el código posterior cuenta como trabajo suyo; hay que cerrarlo o reabrirlo a tiempo.

Las guardas son fricción y trazabilidad, no una firma: la memoria se puede editar a mano, y eso lo vigila la
revisión.
