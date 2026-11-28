# Ciclo de un hito

Este es el guion de «jefe, vamos con lo siguiente». Cómo se lanza, se espera y se lee cada sesión depende del modo
(`modo-hc.md`, `modo-herdr.md` o `modo-subagentes.md`); aquí está el qué.

## 0. Al arrancar la sesión del jefe
1. Comprobación de `cuadrilla.json` y preflight (`SKILL.md` §1 y §2).
2. Leer `.coordinacion/` entero (`estado.md` primero, sobre todo «Por dónde continuar»; también la última auditoría
   de `auditorias/`, no solo lo que `pendientes.md` copió de ella), `AGENTS.md`, y comprobar
   `git log`, `git worktree list` y las sesiones vivas del modo.
3. Si hay trabajo a medias (un coordinador con relevo pendiente, worktrees vivos), se retoma eso antes de abrir nada.
4. Si `estado.md` dice que el último hito está cerrado y auditado a la espera del propietario, y el propietario no
   ha dado la orden de seguir, se resume y se para.

## 1. H0: la infraestructura que falte
Si `/cuadrilla:init` dejó un plan de H0 (check único, lint de deprecados, control de dependencias, e2e, stress,
detector de impeccable…), el siguiente hito es el H0 y se ejecuta con este mismo flujo. Mientras un comando de
`cuadrilla.json` esté a `null`, los cierres lo marcan «pendiente de H0», nunca «en verde».

## 2. Abrir un hito (jefe)
1. Leer la sección del hito en la spec. Incorporar los hallazgos de la auditoría anterior que el propietario
   aceptó y los `pendientes.md` que entran en este hito.
2. Si el hito toca producto o datos no cerrados en la spec: preguntar al propietario **antes**, todo en un mensaje,
   con opciones y recomendación (`superpowers:brainstorming` si hace falta explorar). Su respuesta entra en
   `decisiones.md`, en la spec y, si es una regla, en `negocio.md`, en el mismo commit. Lo técnico no se pregunta:
   se decide y se apunta en `decisiones.md`.
3. Plan **cerrado** con el planificador (`superpowers:writing-plans`). Como lo ejecutan modelos que no deciden, no
   queda ningún «valorar», «decidir» ni «o bien», ni un paso que obligue a adivinar. Cada tarea lleva ficheros,
   firmas, nombres, valores, comandos y salida esperada exactos, y el modelo del implementador y del revisor. Un plan
   por área con coordinador; interfaces explícitas entre áreas (el contrato es la frontera). Cada API y versión
   citada se verifica con herramientas y la huella de dependencias se mide en un módulo de prueba.
   **Con varias áreas, un planificador por área**, en paralelo, cada uno con su área, la ruta de su plan y el
   contrato entre áreas: una sola sesión que escribe todos los planes acaba releyendo el código de todas las áreas
   en cada turno. Si la spec no fija el contrato, lo escribe primero el planificador del área que lo expone (p. ej.
   el backend) y los demás arrancan con él ya commiteado.
4. Tamaño: tareas medias (cada una tiene un coste fijo de arranque, lectura y revisión); lo del mismo tema o fichero
   va junto. Cada tarea debe caber en unos 100 k tokens de contexto de su implementador, y cada plan tiene **como
   mucho 10 tareas**: si salen más, el hito se parte. Implementador opus **como mucho en una tarea por hito**.
5. Revisión independiente del plan (`cuadrilla:revisor-plan`, ver `revision.md`), de todos los planes juntos para
   ver la coherencia entre áreas. Las correcciones las aplica el planificador de cada área en su plan a partir del
   informe, con las decisiones del jefe sobre las opciones abiertas; el jefe **lee el
   diff**. Hitos pequeños: una pasada; hitos con pieza
   central: dos planificadores y dos pasadas, siempre con opus (fable solo en el auditor). Si una respuesta del
   propietario llega con los planes ya escritos, el planificador **edita** solo las tareas afectadas y el revisor
   revisa solo ese diff; nunca se rehace un plan entero.
6. Commit de los planes. Brief de cada coordinador: el agente `cuadrilla:coordinador` más hito, plan, tareas,
   dependencias entre áreas, el modelo de cada revisor por tarea, el `mode` del preflight (el coordinador carga el mismo
   fichero de modo de la tabla de `SKILL.md` §2 para lanzar y esperar a implementadores y revisores, que no lanzan a nadie) y los añadidos de
   `.coordinacion/briefs/`.
7. **Abrir el hito**, tras commitear los planes y antes de lanzar a nadie: en el árbol principal, limpio y en la
   rama base, `node .coordinacion/scripts/open-milestone.mjs --milestone <H#>`. Escribe la línea `ABIERTO` con su
   evidencia en un commit propio, rechaza (sale con 1) si hay código posterior a un cierre, e imprime los otros
   hitos que sigan abiertos. Desde la primera línea `ABIERTO` o `REABIERTO` rigen las reglas estrictas. **Las ramas de
   las tareas salen de la rama base después de la línea `ABIERTO`.** Un hito que se queda abierto (olvidado o abierto
   por error) corta el tramo de los cierres posteriores en su propio commit: mientras siga abierto, el código
   posterior cuenta como trabajo suyo. Ciérralo o reábrelo a tiempo.
8. Con el hito abierto: lanzar el latido (§10; cómo, en el fichero de modo), lanzar los coordinadores y apuntar el
   hito en curso en `estado.md`.
9. Mientras trabajan: el jefe espera sin consumir (una sola espera bloqueante, con plazo, §10), comprueba por sí mismo
   la rama base tras cada merge relevante y traslada al propietario solo producto, datos y hallazgos que le afecten.
   Vigila el contexto de cada coordinador (`contexto-y-tokens.md`).

## 3. Ejecutar (coordinador, por tarea)
Cada turno del coordinador relee todo su contexto, así que **cada paso es una sola llamada**: los comandos de un
mismo paso van encadenados en un único Bash, y no se lee nada que no vaya a cambiar una decisión.
1. Worktree propio desde la rama base (`baseBranch`), fuera del árbol principal, con rama
   `feat|fix|chore|docs/<hito>-<tarea-corta>`, y en el mismo comando el encargo de la tarea (fuera del repo o sin
   versionar).
2. El encargo lleva: restricciones globales del plan, la sección de la tarea,
   solo los apartados de `DESIGN.md` que toca, «lee `AGENTS.md` entero», «sin atribución a IA», «TDD», «informe
   final con verificaciones y desviaciones».
3. Implementador con el modelo y esfuerzo que fija el plan. Si escala con `COORD:`, el coordinador resuelve con el
   plan y el código o escala al jefe; nunca deja que improvise.
4. Comprobación propia del coordinador, en una llamada y **sin leer el diff entero** (eso es trabajo del revisor):
   `git diff --stat <baseBranch>...` para ver que la tarea toca lo que dice el plan, check en el worktree con
   `node .coordinacion/scripts/run.mjs check` (ejecuta `commands.check` y lo registra en la memoria, §8) y commits
   sin atribución. Un rojo no se «arregla» relanzando: si al repetir pasa, el rojo sigue en la memoria y es un
   intermitente (gravedad media): hotfix con su causa o, si fue del entorno, `runs.mjs explain` con su motivo.
5. Revisor independiente (sesión nueva) con la checklist; revisor de diseño si crea o rehace una pantalla. Los
   hallazgos vuelven al implementador hasta que no quede ninguno alto ni medio. Si todos los hallazgos a confirmar
   son mecánicos, la confirmación va con haiku `medium` (`revision.md`).
6. Integrar la rama base en el worktree (`git merge <baseBranch>`) y repetir el check con `run.mjs check`. Mismas
   reglas: un rojo no se arregla relanzando; se corrige con su causa o se explica.
7. En el árbol principal, limpio y en la rama base, una sola orden:
   `node .coordinacion/scripts/task-merge.mjs --task "<AREA> TASK <id>" --milestone <H#> --branch <rama> --title "<título>"`.
   Hace el merge `--no-ff` con el asunto `merge: <hito> <área> task <id> <título>`, en minúsculas salvo el título
   (`merge: h2 backend task b9 add the invoice export`; `hotfix` para un `HOTFIX`), borra el worktree y la rama y
   lanza `task-done`, que registra la tarea. Si el merge choca, lo aborta y sale con 1 sin tocar nada: se integra la
   base en el worktree y se repite el paso 6. Si `task-done` sale con 1 (p. ej. e2e en rojo), el merge ya está
   hecho: se corrige con una tarea `fix/` antes de seguir. A mano, el equivalente es el merge con ese asunto, borrar
   worktree y rama y `node .coordinacion/scripts/task-done.mjs --task "<AREA> TASK <id>"`, que rechaza un merge cuyo
   asunto no nombre su tarea.
8. Cerrar las sesiones que creó para la tarea y seguir sin parar.
9. Avisos entre áreas cuando una tarea desbloquea a otra (`<AREA>: <aviso>`).

## 4. Registrar una tarea
`task-done` pone en `estado.md` la línea `DONE` con hash y hora reales y su evidencia en
`.coordinacion/evidencias/tareas/`, y antes corre `commands.e2e` si el merge toca `e2eTriggers` (queda en la memoria,
§8). Nunca a mano. Las líneas `DONE`, `CERRADO`, `ABIERTO` y `REABIERTO` las escriben solo los scripts, debajo del
marcador de `estado.md`: una línea de debajo que empiece por un área o un hito y lleve una de esas palabras en
mayúsculas («- H3 ABIERTO desde el lunes») se toma por línea de estado y `evidence-check` la rechaza por mal
formada. La prosa con esas palabras va encima del marcador o en minúsculas.

## 5. Cerrar un hito
1. Cada coordinador, con todas las tareas de su área mergeadas: verificación en un **worktree** limpio desde la rama
   base, no en un clon (comparte la memoria de ejecuciones, §8; un clon registraría en otra), con
   `node .coordinacion/scripts/run.mjs check`, docs y spec del área al día, planes del hito borrados, worktrees y ramas suyos borrados
   (`clean-check`), y termina con `<HITO>-<AREA> DONE` y su resumen de 10 líneas. Un coordinador no sabe si es el
   último ni cierra el hito: no lanza `close-milestone`.
2. Con todas las áreas en DONE, el jefe encarga, si el hito tiene UI, la revisión estricta de diseño de **toda** la
   app antes de enseñarla (`cuadrilla:revisor-diseno` con opus `high`, `diseno.md`) y, siempre, la pasada de docs
   (`cuadrilla:revisor-docs`) sobre `.coordinacion/`, spec y docs frente al código. Los hallazgos se corrigen con
   tareas `fix/` de un coordinador (mergeadas y registradas con `task-done` como cualquier tarea) hasta que ninguna
   de las dos tenga altos ni medios.
3. Con esas correcciones mergeadas y el árbol principal limpio, **el jefe** lanza
   `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` en el árbol principal. Exige el hito abierto
   (`ABIERTO` o `REABIERTO`: rechaza, con 2, uno que no lo esté, también uno ya cerrado, que solo vuelve a cerrarse
   tras `reopen-milestone`, §9), la rama base, ninguna variable de `closing.forbiddenEnv` (presente en el entorno,
   también si llegó como `make close-milestone X=…`, o en un fichero de `closing.envFiles`) y cero rojos sin explicar.
   Corre `clean-check`, `skip-check`, el check, el e2e y el stress hasta `closing.minGreenRuns` verdes, y las
   repeticiones pendientes (§8). Si una variable recorta las pruebas o un rojo no está saldado, para sin cerrar. Al
   cerrar imprime los otros hitos que sigan abiertos: ciérralos o reábrelos si no deben estarlo (§2.7).
4. **Comprobación propia del jefe** sobre el HEAD final, sin fiarse del DONE ni del CERRADO: repite el check, el e2e
   y el stress si están configurados con `node .coordinacion/scripts/run.mjs check|e2e|stress`. `run.mjs` sale
   con 0 en verde y con 1 en rojo (también en un intermitente), no con el código del comando (una ejecución no
   registrada sale con el suyo, §8), para que un rojo de `make` (2) no se confunda con un rechazo de uso (2): la
   salida dice qué código devolvió el comando.
   Si da rojo con pruebas identificadas sobre el código cerrado, `evidence-check` (y con él el check del proyecto)
   falla hasta reabrir el hito o explicar el rojo (§9). Además `git worktree list` sin sobrantes, ningún commit con
   atribución y procesos huérfanos de worktrees borrados. Pega hash, recuentos y hora de `date` en `estado.md`.
5. El jefe actualiza `estado.md` («Por dónde continuar»), `decisiones.md`, `negocio.md`, `pendientes.md` y cierra
   las sesiones que creó.
6. Auditor → informe en `.coordinacion/auditorias/<fecha>-<hito>.md` → resumen al propietario con lo que recomienda
   corregir antes de seguir (`superpowers:verification-before-completion` antes de afirmar nada).
7. **Parar** y esperar la orden del propietario para el siguiente hito. El jefe para el latido (§10) y hace `/clear`
   (o se releva). Entre un cierre y la apertura del siguiente hito no entra ningún commit de código, ni en la rama
   base ni en una rama de tarea. Las correcciones que el propietario acepta tras la auditoría van en el hito siguiente,
   abierto con `open-milestone` **antes** de crear sus ramas, o se reabre el cerrado (§9) si el propietario quiere que
   ese hito vuelva a cerrar con ellas. Los ficheros de la raíz (`README.md`, `AGENTS.md`, `DESIGN.md`…) cuentan como
   código; solo `.coordinacion/` y `docs/` quedan fuera.

## 6. Protocolo de mensajes
- Coordinador → jefe, y solo para terminar su turno: `JEFE: <pregunta, opciones y recomendación>` (producto o
  datos), `JEFE: BLOQUEADO <qué y qué se ha probado>`, `JEFE: RELEVO LISTO`, o `<HITO>-<AREA> DONE` con resumen de
  10 líneas (dependencias añadidas, ADR nuevos, lo pendiente). Si el jefe responde «continúa», sigue donde estaba.
- Implementador → coordinador: `COORD: <qué falta, qué no cuadra o qué bloquea>`.
- Coordinador → coordinador: `<AREA>: <petición o aviso concreto y por qué>`. Quien pide sigue con otra cosa hasta
  el aviso; quien recibe evalúa: si no cambia producto ni datos, lo hace en una tarea pequeña con revisión y avisa;
  si los cambia, lo pasa al jefe.
- El transporte (panel, `hc send`, notificación del subagente) lo da el fichero de modo.

## 7. Relevo
Un coordinador hace el relevo **cada 3 tareas mergeadas**, o antes si el jefe se lo pide porque ve su contexto por
encima de la referencia (`contexto-y-tokens.md`):
1. Termina lo que tiene en revisión y no lanza nada nuevo.
2. Escribe en su plan una sección «Relevo del coordinador»: tareas hechas y pendientes, reglas de ejecución, notas
   para tareas futuras, acuerdos con otras áreas, trampas aprendidas.
3. Ejecuta `node .coordinacion/scripts/clean-check.mjs --allow <cada worktree vivo>` y pega la salida en esa
   sección; commit.
4. Termina con `JEFE: RELEVO LISTO`. El jefe arranca un sucesor con el plan y esa sección; el sucesor repite
   `clean-check` al arrancar.
El jefe se aplica lo mismo: `estado.md` y `decisiones.md` al día para poder limpiar su sesión en cualquier momento.

## 8. Memoria de ejecuciones e intermitentes
Un `CERRADO` significa «estable y sin cambios desde que se comprobó», y eso lo prueba la memoria, no la última
ejecución en verde.

- **Dónde vive.** `<git common dir>/cuadrilla/` (`runs.jsonl`, `logs/<id>.log` de cada rojo y `heartbeat.json`): fuera
  del árbol versionado, compartida por todos los worktrees del repositorio (por eso la verificación final va en un
  worktree). Es fricción y trazabilidad, no una firma: se puede editar a mano, y eso lo vigila la revisión.
- **Qué se registra.** Solo lo que lanzan `run.mjs check|e2e|stress` (ejecuta `commands.<tipo>`), `task-done` (su e2e),
  `close-milestone` y `repeat.mjs`, y cada registro lleva el código sobre el que corrió (los ficheros de la raíz
  cuentan como código; `.coordinacion/` y `docs/`, no: un commit solo de documentación no reinicia la cuenta). Un
  verde solo cuenta si no hubo cambios de código sin commitear y su comando es el configurado hoy.
- **Qué no se registra.** Una ejecución interrumpida (el script recibe SIGINT, SIGTERM o SIGHUP) o con un código de
  `closing.notRunExitCodes` (129, 130 y 143 por defecto, que incluye `hc kill`): no cuenta ni como verde ni como rojo y
  sale con ese código sin escribir nada. El comando corre en su propia sesión, sin terminal y sin leer su entrada: el
  script le reenvía la señal a todo su grupo de procesos (también al runner que lance `make` y a cada orden de
  `cmd; otra`), Ctrl-Z solo para el script y, si el script muere sin reenviar nada (SIGKILL), un vigía mata el grupo.
  Un crash del runner (SIGSEGV, 139) sí es un rojo. Si el código del árbol cambia durante la ejecución, queda `dirty`
  y no cuenta; `run.mjs` lo dice. `run.mjs` sale con 0 en verde, con 1 en rojo (la salida cita el código real del
  comando) y con 2 por uso, configuración o variables prohibidas; una ejecución no registrada sale con su código.
- **Ver el estado.** `node .coordinacion/scripts/runs.mjs status`: código actual, verdes que lleva (cada `check`
  vale 1 y cada `stress` vale `closing.stressSuites`; el cierre pide `closing.minGreenRuns`, 30 por defecto), rojos sin
  explicar con la ruta de su log y las últimas ejecuciones. Una línea rota de `runs.jsonl` se ignora y se avisa.
- **Variables que recortan las pruebas.** `run.mjs`, `repeat.mjs` y el cierre salen con 2 sin ejecutar nada si una
  variable de `closing.forbiddenEnv` tiene valor en el entorno o en un fichero de `closing.envFiles`; los comandos
  corren sin `MAKEFLAGS`, `MFLAGS`, `MAKEOVERRIDES` ni `MAKELEVEL`.
- **Todo intermitente es de gravedad media como mínimo** (`revision.md`). Un check que falló y al repetir pasó **no
  está en verde**: el rojo sigue en la memoria. Un verde con un recuento `N flaky` de Playwright (falló y pasó al
  reintentar) se registra en rojo, con `flaky`, y `run.mjs` sale con 1; una prueba con `test.fail()` que falla como
  se espera no es un intermitente. Vitest no deja rastro de sus reintentos: por eso `retry: 0` es obligatorio en su
  configuración y `skip-check` rechaza otro valor, también los reintentos por prueba o por `describe`.
- **Cómo se salda un rojo.** Sobre el código del cierre: cualquier rojo sin explicar impide cerrar; o fue del entorno
  y se explica, o es un intermitente y se corrige con código nuevo. Sobre código anterior, desde la apertura del
  hito: un rojo sin pruebas identificadas (lint, tipos, compilación) no se cuenta, porque se corrigió cambiando el
  código, salvo un `flaky` sin pruebas identificadas, que solo se salda explicándolo; uno con más de
  `closing.maxRepeatIds` (10) pruebas es una rotura en bloque y se salda con un `check` en verde posterior sobre un
  commit descendiente; el resto, cuando cada prueba que falló tiene una repetición en verde de `closing.repeatTimes`
  (50) veces sobre el código del cierre, posterior al rojo.
- **`runs.mjs explain --run <id> --reason "<motivo>"`** vale solo para un rojo del entorno, una prueba que ya no
  existe o una rama abandonada que no entra en la rama base. El motivo (al menos 10 caracteres) queda en la evidencia
  del cierre y lo lee el auditor: no es una forma de callar un intermitente.
- **Repetir.** `node .coordinacion/scripts/repeat.mjs --id <id> [--times <n>]` repite una prueba con la plantilla
  `repeat.<runner>` de `cuadrilla.json` (`<id>` es `go:<paquete>:<Test>`, `js:<paquete>:<fichero>`, `node:<fichero>` o
  `playwright:<paquete>:<proyecto>:<fichero>`, tal como lo imprimen `runs.mjs status` y los rojos). Con `--pending
  --milestone <H#>` repite las que el hito aún debe, y con `--list` solo las lista. `--command "<orden>"` solo vale si el
  runner no tiene plantilla o la plantilla no puede construir la orden de ese id (queda en el registro y en la
  evidencia). Una vuelta que no ejecuta ninguna prueba (una prueba renombrada) es un fallo, no 50 verdes; una vuelta
  con un recuento `flaky` o con el código cambiado mientras corría no cuenta, y `repeat.mjs` sale con 1.

## 9. Vuelta atrás
Un `CERRADO` es **vigente** hasta que hay después un `REABIERTO` del mismo hito. Se reabre cuando:
- **entró código tras el cierre**, en la rama base o en una rama de tarea (`open-milestone` y `evidence-check` lo
  rechazan; el tramo acaba en la apertura de otro hito o, si había otro abierto al cerrar, en el propio cierre), o
- **cayó un rojo con pruebas identificadas sobre el código del cierre**: `evidence-check`, y con él el check del
  proyecto, falla hasta reabrir o explicar el rojo (§8).

Se reabre con `node .coordinacion/scripts/reopen-milestone.mjs --milestone <H#>`, en el árbol principal, limpio y en
la rama base: escribe la línea `REABIERTO` con su evidencia (el código posterior y los rojos que lo motivan) en un
commit propio, y sale con 1 si no hay nada que reabrir. Después se corrige con tareas normales y el hito vuelve a
cerrarse con `close-milestone`. Los `CERRADO` anteriores a la primera línea `ABIERTO` o `REABIERTO` del fichero son de
antes de 0.3.0: no se les aplican estas reglas, y reabrirlos es una decisión explícita del proyecto.

## 10. Plazos y latido
**Toda espera lleva plazo**: `heartbeat.staleMinutes` minutos (20 por defecto) en los tres modos (`hc wait --timeout`,
`herdr agent wait --timeout`, el latido en modo subagentes). Nunca una espera sin límite.

Al vencer el plazo, el agente que espera mira las sesiones vivas y el último commit de cada rama. Si un agente no
avanza, lee su salida y lo reencarga, lo interrumpe o lo escala (`JEFE: BLOQUEADO …`); no vuelve a esperar a ciegas.

`heartbeat.mjs` es un latido sin tokens: cada `heartbeat.everyMinutes` (10) lista las ramas fuera de la rama base y de
`keepBranches` sin merge (o mergeadas pero con un worktree vivo) sin actividad (commit o reflog) desde hace
`heartbeat.staleMinutes`, con la ruta de su worktree, y avisa con un mensaje `LATIDO: <rama> sin actividad desde hace
<n> min (…)`. No repite la misma rama y commit al mismo consumidor antes de `heartbeat.repeatMinutes` (30). Un
mensaje `LATIDO:` se atiende como un plazo vencido: **cada coordinador atiende solo las ramas de los worktrees que
creó él**; el jefe, las que nadie atiende (la de un `fix/` suyo, la de un coordinador ya terminado o relevado). Por eso
en los modos `hc` y `herdr` el jefe es un destino más del latido y recibe también todos los avisos; en modo
subagentes lo cubre su propio latido `--as jefe`. El jefe lanza el latido al abrir el hito (§2.8) y lo para al cerrarlo
(§5.7). Cómo se lanza y se para, en el fichero de cada modo.
