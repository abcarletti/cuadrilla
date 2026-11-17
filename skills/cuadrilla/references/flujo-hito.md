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
4. Tamaño: tareas medias (cada una tiene un coste fijo de arranque, lectura y revisión); lo del mismo tema o fichero
   va junto. Cada tarea debe caber en el 55 % del contexto de su implementador.
5. Revisión independiente del plan (`cuadrilla:revisor-plan`, ver `revision.md`). Las correcciones las aplica el
   planificador a partir del informe, con las decisiones del jefe sobre las opciones abiertas; el jefe **lee el
   diff**. Hitos pequeños: una pasada; hitos con pieza
   central: dos planificadores y dos pasadas.
6. Commit de los planes. Brief de cada coordinador: el agente `cuadrilla:coordinador` más hito, plan, tareas,
   dependencias entre áreas, revisores opus por tarea, el `mode` del preflight (el coordinador carga el mismo
   fichero de modo de la tabla de `SKILL.md` §2 para lanzar y esperar a implementadores y revisores, que no lanzan a nadie) y los añadidos de
   `.coordinacion/briefs/`.
7. Lanzar los coordinadores y apuntar el hito en curso en `estado.md`.
8. Mientras trabajan: el jefe espera sin consumir (una sola espera bloqueante), comprueba por sí mismo la rama base tras
   cada merge relevante y traslada al propietario solo producto, datos y hallazgos que le afecten. Vigila el
   contexto de cada coordinador (`contexto-y-tokens.md`).

## 3. Ejecutar (coordinador, por tarea)
1. Worktree propio desde la rama base (`baseBranch`; `superpowers:using-git-worktrees` o el comando del modo), fuera del árbol
   principal, con rama `feat|fix|chore|docs/<hito>-<tarea-corta>`.
2. Encargo de la tarea (fuera del repo o sin versionar): restricciones globales del plan, la sección de la tarea,
   solo los apartados de `DESIGN.md` que toca, «lee `AGENTS.md` entero», «sin atribución a IA», «TDD», «informe
   final con verificaciones y desviaciones».
3. Implementador con el modelo y esfuerzo que fija el plan. Si escala con `COORD:`, el coordinador resuelve con el
   plan y el código o escala al jefe; nunca deja que improvise.
4. Revisión propia del coordinador: diff completo, `commands.check` en el worktree, commits sin atribución.
5. Revisor independiente (sesión nueva) con la checklist; revisor de diseño si crea o rehace una pantalla. Los
   hallazgos vuelven al implementador hasta que no quede ninguno alto ni medio. Si todos los hallazgos a confirmar
   son mecánicos, la confirmación va con haiku `medium` (`revision.md`).
6. Integrar la rama base en el worktree (`git merge <baseBranch>`) y repetir `commands.check`.
7. En el árbol principal: `git merge --no-ff <rama> -m "merge: <hito> <área> task <id> <título>"`, todo en
   minúsculas salvo el título (`merge: h2 backend task b9 add the invoice export`; `hotfix` en lugar de `task` para
   un `HOTFIX`). `task-done` rechaza un merge cuyo asunto no contenga `<área> task <id>` de su tarea, para no
   registrar el merge de otro coordinador. Borrar worktree y rama (`git worktree remove`, `git branch -d`); cerrar
   las sesiones que creó.
8. Justo después, con el árbol limpio: `node .coordinacion/scripts/task-done.mjs --task "<AREA> TASK <id>"`.
   Si sale con 1 (p. ej. e2e en rojo), se corrige con una tarea `fix/` antes de seguir. Sigue sin parar.
9. Avisos entre áreas cuando una tarea desbloquea a otra (`<AREA>: <aviso>`).

## 4. Registrar una tarea
`task-done` pone en `estado.md` la línea `DONE` con hash y hora reales y su evidencia en
`.coordinacion/evidencias/tareas/`, y antes corre `commands.e2e` si el merge toca `e2eTriggers`. Nunca a mano.

## 5. Cerrar un hito
1. Cada coordinador, con todas las tareas de su área mergeadas: verificación desde un clon limpio de la rama base
   (`commands.check`), docs y spec del área al día, planes del hito borrados, worktrees y ramas suyos borrados
   (`clean-check`), y termina con `<HITO>-<AREA> DONE` y su resumen de 10 líneas. Un coordinador no sabe si es el
   último ni cierra el hito: no lanza `close-milestone`.
2. Con todas las áreas en DONE, el jefe encarga, si el hito tiene UI, la revisión estricta de diseño de **toda** la
   app antes de enseñarla (`cuadrilla:revisor-diseno`, `diseno.md`) y, siempre, la pasada de docs
   (`cuadrilla:revisor-docs`) sobre `.coordinacion/`, spec y docs frente al código. Los hallazgos se corrigen con
   tareas `fix/` de un coordinador (mergeadas y registradas con `task-done` como cualquier tarea) hasta que ninguna
   de las dos tenga altos ni medios.
3. Con esas correcciones mergeadas y el árbol principal limpio, **el jefe** lanza
   `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` en el árbol principal. Es la única vez: el
   script rechaza (sale con 2) un hito que ya tiene su línea `CERRADO` en `estado.md`.
4. **Comprobación propia del jefe** sobre el HEAD final, sin fiarse del DONE ni del CERRADO: repite
   `commands.check`, `e2e` y `stress` si están configurados, `git worktree list` sin sobrantes, ningún commit con
   atribución, procesos huérfanos de worktrees borrados. Pega hash, recuentos y hora de `date` en `estado.md`.
5. El jefe actualiza `estado.md` («Por dónde continuar»), `decisiones.md`, `negocio.md`, `pendientes.md` y cierra
   las sesiones que creó.
6. Auditor → informe en `.coordinacion/auditorias/<fecha>-<hito>.md` → resumen al propietario con lo que recomienda
   corregir antes de seguir (`superpowers:verification-before-completion` antes de afirmar nada).
7. **Parar** y esperar la orden del propietario para el siguiente hito. El jefe hace `/clear` (o se releva).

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
Cuando un agente se acerca a su umbral de contexto (`contexto-y-tokens.md`):
1. Termina lo que tiene en revisión y no lanza nada nuevo.
2. Escribe en su plan una sección «Relevo del coordinador»: tareas hechas y pendientes, reglas de ejecución, notas
   para tareas futuras, acuerdos con otras áreas, trampas aprendidas.
3. Ejecuta `node .coordinacion/scripts/clean-check.mjs --allow <cada worktree vivo>` y pega la salida en esa
   sección; commit.
4. Termina con `JEFE: RELEVO LISTO`. El jefe arranca un sucesor con el plan y esa sección; el sucesor repite
   `clean-check` al arrancar.
El jefe se aplica lo mismo: `estado.md` y `decisiones.md` al día para poder limpiar su sesión en cualquier momento.
