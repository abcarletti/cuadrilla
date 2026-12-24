# AGENTS.md — reglas para cualquier agente que trabaje en <<nombre del proyecto>>

<!-- cuadrilla:method -->
## Método

Este proyecto trabaja con cuadrilla. Su método es la skill `cuadrilla`: en opencode y Codex,
`~/.agents/skills/cuadrilla/SKILL.md`; en Claude Code, el plugin `cuadrilla`. Léelo antes de trabajar aquí como jefe
o como trabajador.
<!-- /cuadrilla:method -->

Lee este fichero entero antes de tocar nada. Se aplica a todo agente que trabaje aquí, con la herramienta que sea y
en cualquier sesión.

## Qué es <<nombre del proyecto>>
<<Una o dos frases: qué es y para quién.>> Diseño aprobado en <<ruta de la spec>>. Los planes del hito en curso están
en <<carpeta de planes, p. ej. `docs/planes/`>>. Las decisiones de arquitectura, en <<`docs/adr/`>>. El contexto de
producto para
diseño está en `PRODUCT.md` y el mundo visual en `DESIGN.md`. Si algo de este fichero contradice la spec, manda la spec.

## El cerebro compartido: `.coordinacion/`
Estado del proyecto, decisiones con su porqué, mapa de arquitectura, reglas de negocio, pendientes y lo propio del flujo
de agentes viven en `.coordinacion/` (ver su `README.md`). Se lee antes de empezar y **se actualiza en el mismo commit**
que deja obsoleto algo de lo que dice: `estado.md` en cada merge, `decisiones.md` al decidir, `arquitectura.md` al
cambiar el mapa, `pendientes.md` al aplazar algo. Nunca una nota del tipo «ver conversación». La metodología general
(roles, ciclo de hito, guardas) está en el método de cuadrilla, del que cada brief cita la ruta.

## Antes de empezar una tarea
1. Lee tu encargo y lo que cita: tu sección del plan, las de la spec que afectan a tu tarea y las de `.coordinacion/` que nombre. Lo demás de `.coordinacion/` se busca cuando haga falta, no se lee entero.
2. Trabaja siempre en un worktree propio en `.cuadrilla/worktrees/`, nunca en el árbol principal; lo crea `node .coordinacion/scripts/task-open.mjs --branch <rama>`.
3. Rama: `feat/<hito>-<tarea-corta>`, `fix/...`, `chore/...`, `docs/...`.
4. TDD: test que falla → implementación mínima → test en verde → commit. Commits pequeños.

## Comandos
Salen de `.coordinacion/cuadrilla.json`; si cambian allí, se cambian aquí en el mismo commit.
- Check único (`commands.check`): `<<comando de check>>`. Nada se da por terminado sin el check en verde en el worktree.
- E2E (`commands.e2e`): `<<comando de e2e, o «pendiente de H0»>>`. Se ejecuta al cerrar un hito o al tocar flujos de pantalla completos.
- Stress (`commands.stress`): `<<comando de stress, o «pendiente de H0»>>`.
- Arranque en local: <<comandos para levantar dependencias, API, web o app móvil>>.
- Guardas de cuadrilla, desde la raíz del árbol principal:
  - `node .coordinacion/scripts/task-close.mjs --task "<ÁREA> TASK <id>" --milestone <H#> --branch <rama> --title "<título>"`: cierre de una tarea revisada, en la rama base; toma el cerrojo `merge`, exige un check verde sobre el código que deja el merge, mergea con el asunto correcto, borra worktree y rama y lanza `task-done` (`task-merge.mjs` es su alias obsoleto).
  - `node .coordinacion/scripts/task-batch.mjs --milestone <H#> --task … --branch … --title … --task …`: lo mismo para varias tareas revisadas a la vez, con un solo check.
  - `node .coordinacion/scripts/task-done.mjs --task "<ÁREA> TASK <id>"`: justo tras cada merge, en la rama base; escribe la línea `DONE` con evidencia (`task-close` ya lo lanza; a mano solo si `task-close` dice que el merge entró y `task-done` falló).
  - `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>`: cierre de hito, lo lanza el jefe y rechaza un hito no abierto; escribe la evidencia y la línea `CERRADO`.
  - `node .coordinacion/scripts/open-milestone.mjs --milestone <H#>`: apertura de hito, la lanza el jefe en la rama base antes de crear las ramas de las tareas; escribe la línea `ABIERTO` con su evidencia.
  - `node .coordinacion/scripts/reopen-milestone.mjs --milestone <H#>`: reabre un hito cerrado si entró código después o cayó un rojo; escribe la línea `REABIERTO`.
  - `node .coordinacion/scripts/run.mjs check|e2e|stress`: ejecuta el comando configurado y lo registra en la memoria de ejecuciones; `node .coordinacion/scripts/runs.mjs status` muestra los verdes y los rojos sin explicar (`runs.mjs explain` anota uno del entorno).
  - `node .coordinacion/scripts/repeat.mjs --id <id>`: repite N veces una prueba que falló (o, con `--pending --milestone <H#>`, las que el hito aún debe).
  - `node .coordinacion/scripts/skip-check.mjs`: parte del check; rechaza `.only`, saltos no esperados y reintentos en la configuración del runner o por prueba o por `describe`.
  - `node .coordinacion/scripts/heartbeat.mjs`: latido sin tokens que avisa de las ramas de tarea paradas.
  - `node .coordinacion/scripts/evidence-check.mjs`: parte del check; rechaza una línea `DONE`, `ABIERTO`, `REABIERTO` o `CERRADO` sin evidencia ni commit del script, código posterior a un cierre y un rojo sobre un cierre vigente.
  - `node .coordinacion/scripts/clean-check.mjs`: worktrees y ramas sobrantes (nunca borra nada).
  Nunca se escribe a mano un `DONE`, `ABIERTO`, `REABIERTO` ni `CERRADO`.

## Convenciones
- Código, identificadores, tablas y columnas en INGLÉS. Comentarios y documentación en ESPAÑOL.
- <<Convenciones del lenguaje y del stack: formato, nombres, manejo de errores, identificadores, fechas y zonas horarias.>>
- Textos de UI siempre por i18n; nunca cadenas sueltas en componentes. <<Idiomas del proyecto.>> (Si el proyecto no tiene UI, borrar esta línea.)
- No usar APIs marcadas como deprecadas (`Deprecated:` en godoc, `@deprecated` en TypeScript, avisos de la librería). Si una
  librería solo ofrece la versión deprecada, se explica por qué en un comentario junto al uso. El lint lo comprueba
  cuando el stack lo permite (<<regla de lint concreta del proyecto>>).
- Dependencias: nada que no se use, nada de desarrollo en producción; cada dependencia nueva se justifica en la revisión.

## Diseño de interfaz (obligatorio en cualquier tarea que toque UI)
Si el proyecto no tiene UI, borrar esta sección. Si la UI es móvil, simulador iOS y emulador Android en lugar
de navegador (<<cómo arrancarlos>>).
- Lee `PRODUCT.md` (qué es el producto y para quién) y `DESIGN.md` (el mundo visual decidido) antes de escribir un
  componente. Si tu tarea necesita algo que `DESIGN.md` no cubre, se amplía `DESIGN.md` primero, nunca se improvisa un
  estilo en el componente.
- Antes de dar la tarea por hecha: revisa los ficheros tocados contra `DESIGN.md`, corrige, y comprueba en navegador
  real a 360 px de ancho y en escritorio. Para componentes, el sistema de componentes del proyecto (<<p. ej.
  `shadcn`>>).
- El check incluye `npx impeccable detect` sobre <<directorios de UI>>. Un hallazgo se corrige; solo se ignora con
  `impeccable ignores` y motivo, y se dice en la revisión.
- **Revisor estricto de diseño**: toda tarea que cree o rehaga una pantalla la revisa, además del revisor de código, una
  sesión independiente de diseño antes de mergear (en tareas de UI pequeñas, un solo revisor independiente hace código y
  diseño a la vez). Trabaja sobre la app real a 360 px y en escritorio, en claro y oscuro, y juzga si la pantalla está
  bien diseñada de verdad (jerarquía, densidad, ritmo, tipografía,
  estados vacío, de carga y de error, tacto en móvil, coherencia entre pantallas), no solo si cumple los tokens. Nada se
  mergea con hallazgos de diseño altos o medios abiertos. Si `DESIGN.md` se queda corto o dice algo mejorable, se
  corrige `DESIGN.md` primero.
- Prohibido por defecto: tipografía genérica sin decisión en `DESIGN.md`, degradados decorativos, texto con degradado,
  sombras de brillo, todo en tarjetas, iconos y textos de relleno, animaciones sin propósito.

## Arquitectura (resumen; detalle en `.coordinacion/arquitectura.md`)
<<Reglas de arquitectura que vigilan los agentes: módulos y dependencias entre ellos, contrato primero si hay API, reglas
de datos y seguridad. Solo las del proyecto; las generales no hacen falta.>>

## Revisión antes de mergear
El propietario del producto nunca debe ser quien detecte un problema técnico. Si el plan contiene algo mejorable, se
cuestiona y se corrige el plan, no se ejecuta en silencio.

Cada tarea la revisa, antes de mergear, una sesión independiente (no la que la implementó) con la checklist del método
de cuadrilla (`review.md`): deprecados, huella de dependencias, código muerto o duplicado, seguridad, tests que
prueban comportamiento real, documentación cierta, repo limpio, convenciones de este fichero y, si la tarea toca sesión
o datos por usuario, comprobación con dos cuentas. <<Añadidos propios del proyecto a la checklist, si los hay.>>
El revisor devuelve los hallazgos ordenados por gravedad. Nada se mergea con hallazgos de gravedad alta o media abiertos.

## Git
- Commits en inglés, Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`, y `merge:` para los
  merges `--no-ff` de `task-close`,
  con el asunto `merge: <hito> <área> task <id> <título>` en minúsculas salvo el título, que `task-done` comprueba).
- NUNCA añadir al modelo de IA como coautor ni ninguna línea de atribución («Co-Authored-By: Claude», «Generated with ...»). Regla del propietario, sin excepciones.
- No hacer push ni crear PRs salvo orden expresa del propietario. El merge a la rama base (`baseBranch` de
  `.coordinacion/cuadrilla.json`) lo hace quien coordina el área con `task-close`, tras la revisión.
- Tras mergear: borrar la rama y el worktree (`git worktree remove` y `git branch -d`).

## Repositorio limpio
- No dejar ficheros de prueba, scripts sueltos, documentación obsoleta ni TODOs sin tarea.
- Si un documento deja de ser cierto, se actualiza o se borra en el mismo cambio que lo invalida.
- Los planes se borran cuando su hito está mergeado; la spec se mantiene al día.
- Ninguna ruta absoluta de la máquina de nadie en código ni en documentación.

## Orquestación
- Los roles (jefe, coordinación por área, implementación, revisión independiente, auditoría de cierre) los reparte el
  método de cuadrilla según el trabajo; no hay una jerarquía fija y cada tarea elige ejecutor y nivel en el plan.
- Quien implementa no decide: el plan llega cerrado y revisado, se ejecuta al pie de la letra y ante cualquier hueco,
  incoherencia o bloqueo se para y se escala a quien lanzó la tarea. Nunca se improvisa.
- Al propietario del producto solo se le pregunta ante decisiones de producto o de datos. Las decisiones técnicas las
  toma quien coordina y las documenta (ADR si es de arquitectura).
- Cada tarea termina con revisión de código por otra sesión antes del merge.
