# Roles, modelos y esfuerzo

## Roles

- **Propietario**: decide producto y datos. Solo se le pregunta por eso, todo junto, con opciones y recomendación.
  Nunca se le pregunta por cuestiones técnicas ni se le pide un visto bueno antes de mergear. Nunca debe ser él
  quien detecte un problema técnico: si lo hace, ha fallado una guarda o un revisor, y se corrige el proceso (nueva
  guarda mecánica o punto de la checklist), no solo el fallo.
- **Jefe** (`cuadrilla:jefe`, sesión principal): encarga la spec y los planes del hito, revisa el plan con un
  revisor independiente, escribe los briefs, lanza y supervisa coordinadores, relaciona áreas, comprueba por sí
  mismo la rama base (`baseBranch`) tras cada merge relevante (tests, migraciones, diffs de dependencias), mantiene
  `.coordinacion/`, cierra el hito y resume al propietario. No implementa tareas del plan.
- **Planificador** (`cuadrilla:planificador`): escribe el plan cerrado del hito, uno por área que vaya a tener
  coordinador, con interfaces explícitas entre áreas. Usa `superpowers:writing-plans`. Verifica con herramientas
  cada API y versión que cite y mide la huella de dependencias en un módulo de prueba. Después aplica en el sitio
  las correcciones del informe del revisor de planes, con las decisiones del jefe.
- **Revisor de planes** (`cuadrilla:revisor-plan`): busca lo que haría que un implementador construyera algo
  incorrecto siguiendo el plan al pie de la letra. No modifica el repo ni aplica correcciones: las aplica el
  planificador a partir de su informe, en el sitio (sin addendums). En hitos que fijan una pieza central de producto o de
  datos, el jefe puede pedir un revisor de más nivel (fable) y dos pasadas.
- **Coordinador** (`cuadrilla:coordinador`, uno por valor de `areas`): ejecuta el plan de su área tarea a tarea con
  implementadores, revisa, mergea, limpia y registra cada tarea con `task-done`. Decide lo técnico de su área y lo
  documenta; escala al jefe solo producto, datos o bloqueos. Es dueño de lo que su área expone a las otras (p. ej.
  el contrato del backend); un cambio pedido por otra área lo evalúa y lo hace en una tarea pequeña con revisión.
- **Implementador** (`cuadrilla:implementador`, uno por tarea y de un solo uso): TDD con
  `superpowers:test-driven-development`, commits pequeños, en su worktree. **No piensa ni decide**: ejecuta la tarea
  del plan al pie de la letra; si falta algo, algo no cuadra con el código o se bloquea, para y escala con
  `COORD: <qué>`. Termina con un informe: qué hizo, verificaciones ejecutadas con su salida resumida y desviaciones.
- **Revisor de código** (`cuadrilla:revisor-codigo`, sesión nueva por tarea): checklist de `revision.md`. Escribe el
  informe en un fichero y responde solo con la ruta y el recuento por gravedad.
- **Revisor estricto de diseño** (`cuadrilla:revisor-diseno`): en cada tarea que crea o rehace una pantalla, en la
  app real (ver `diseno.md`). En tareas de UI pequeñas (ajustes, bajas, textos), un único revisor hace código y
  diseño con las mismas skills y la misma comprobación real.
- **Revisor de documentación** (`cuadrilla:revisor-docs`): tareas solo de docs y la pasada de docs del cierre:
  que lo escrito siga siendo cierto frente al código y que `.coordinacion/` esté al día.
- **Auditor** (`cuadrilla:auditor`): al cerrar cada hito, revisión crítica de arquitectura, estabilidad,
  rendimiento, seguridad, buenas prácticas y proceso. Comprueba ejecutando, no se fía de docs ni commits, no
  modifica el repo. Informe en `.coordinacion/auditorias/<fecha>-<hito>.md`.

## Esfuerzo por rol

Toda sesión se arranca con `--model` y `--effort` explícitos (en subagentes, los fija el frontmatter del agente o
el encargo): el valor por defecto de la máquina no debe decidir.

| Rol | Modelo | Esfuerzo |
|---|---|---|
| Jefe | opus | `high` |
| Planificador | opus | `xhigh` |
| Revisor de planes | opus (fable si el jefe lo pide para una pieza central) | `xhigh` |
| Coordinador | opus | `high` |
| Implementador | haiku / sonnet / opus | `medium` / `high` / `high` |
| Revisor de código | sonnet / opus (seguridad, esquema, permisos, propiedad, sesión, aislamiento, contrato, componentes base) | `high` / `xhigh` |
| Revisor estricto de diseño | opus | `high` |
| Revisor de documentación | sonnet | `medium` |
| Auditor | fable | `xhigh` |

Motivo: el esfuerzo alto se gasta donde un fallo sale caro y nadie lo caza después (planes, revisión de seguridad
y auditoría). Quien ejecuta un plan cerrado o coordina no lo necesita, y `xhigh` en sesiones largas agota la
ventana de uso.

### Cuándo cambiar de modelo
- **Implementador opus**: solo cuando la tarea fija un patrón nuevo que otras heredarán (un esquema con reglas de
  seguridad, un componente base, un patrón de concurrencia). Con el patrón ya fijado y revisado, el resto lo hace
  sonnet con revisor opus. Las tareas opus largas se parten.
- **Implementador haiku**: solo tareas puramente mecánicas (renombrados, textos, configuración copiada del plan).
- **Revisor de código opus `xhigh`**: siempre que la tarea toque seguridad, esquema de datos, permisos, sesión,
  aislamiento entre usuarios u organizaciones, el contrato entre áreas, o un patrón nuevo que otras tareas
  heredarán (p. ej. componentes base).
- **Confirmación de correcciones con haiku `medium`**: cuando todos los hallazgos a confirmar son mecánicos y
  ninguno era alto (regla completa en `revision.md`). Es la única excepción en la que el coordinador elige el modelo
  sobre la marcha, porque depende del informe y no del plan.
- Fuera de esa excepción, el cambio lo fija **el plan**, tarea a tarea; el coordinador no lo decide sobre la marcha.

## Qué lee cada uno antes de empezar

| Rol | Lee |
|---|---|
| Jefe al abrir hito | `.coordinacion/` entero, `AGENTS.md`, la spec del hito, la última auditoría |
| Planificador y revisor de planes | `AGENTS.md`, `.coordinacion/` (estado, decisiones, arquitectura, negocio), spec del hito, código de la rama base |
| Coordinador | `AGENTS.md` entero, su brief, su plan, las secciones de la spec que cita el brief |
| Implementador | `AGENTS.md` entero y su encargo de tarea (no el plan entero) |
| Revisores | `AGENTS.md`, el encargo de la tarea, el diff; diseño: además `PRODUCT.md` y `DESIGN.md` |
| Auditor | `.coordinacion/`, `AGENTS.md`, spec, ADR, y toda la rama base |

Todos cargan además las skills de stack que declare el `AGENTS.md` del proyecto (sección «Stack de cuadrilla»).
