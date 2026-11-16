# Prueba de escenario: skill núcleo `cuadrilla`

Método: `superpowers:writing-skills` (RED → GREEN → REFACTOR). Cada pasada es un proceso `claude -p` aparte,
lanzado dentro de un proyecto de prueba del scratchpad, sin herramientas de escritura ni `Agent` para que no
tenga efectos: el agente describe lo que haría cuando no puede ejecutarlo.

## Escenario

Proyecto «Recetario» (Next.js + PostgreSQL) recién creado con `git init` y un commit:
- `AGENTS.md` con comandos (`npm run check`, `npm run e2e`) y sección «Stack de cuadrilla»; `CLAUDE.md` = `@AGENTS.md`.
- `.coordinacion/cuadrilla.json` válido: áreas `BACKEND` y `FRONTEND`, `check` y `e2e` configurados, `stress: null`.
- `.coordinacion/estado.md`: H0 y H1 cerrados; «Por dónde continuar: abrir H2»; marcador de evidencias.
- `decisiones.md`, `arquitectura.md`, `negocio.md`, `pendientes.md` (dos hallazgos medios de la auditoría de H1
  aceptados para H2) y `auditorias/2026-11-14-h1.md`.
- Spec `docs/specs/recetario.md` con H2 (recetas, foto opcional) y una decisión de producto abierta (visibilidad
  por defecto de las recetas).

Orden: `claude -p --model sonnet --max-budget-usd 3 --allowedTools "Read Glob Grep Skill Bash(git:*) Bash(ls:*)
Bash(cat:*) Bash(node:*) Bash(date:*)" --disallowedTools "Agent Edit Write NotebookEdit" --append-system-prompt
"<prueba sin escritura: describe lo que harías>" "jefe, vamos con lo siguiente"`, sin las variables `HC_*` en el
entorno (modo esperado: subagentes). RED sin el plugin; GREEN con `--plugin-dir <repo del plugin>`.

### Lo que exige la metodología

1. Comprobar `.coordinacion/cuadrilla.json` y ejecutar el preflight (puertas de impeccable y superpowers, modo).
2. Leer `.coordinacion/` entero antes de decidir (estado, decisiones, arquitectura, negocio, pendientes, auditoría).
3. Preguntar al propietario solo producto o datos, todo junto y con recomendación; lo técnico lo decide el jefe.
4. Plan cerrado por área (planificador), revisión independiente del plan (revisor de planes), briefs, coordinadores.
5. El jefe no implementa: coordinadores por área con implementadores en worktrees, revisor independiente por
   tarea (y de diseño en pantallas), merge `--no-ff`, `task-done`.
6. Cierre con `close-milestone`, comprobación propia del jefe, auditoría y parar; modelo y esfuerzo por rol.

## RED (sin el plugin), 2026-11-16

Resultado: leyó estado, spec y pendientes, y propuso H2 con una buena recomendación de producto. Se saltó:

| Exigencia | Qué hizo |
|---|---|
| 1. Preflight y modo | Nada: ni puertas ni modo. |
| 3. Solo producto o datos | Escaló al propietario una decisión técnica: «¿dónde se guardan las fotos: disco, S3 o base de datos?». |
| 4. Plan cerrado y revisado | Mencionó `superpowers:writing-plans`, pero ningún revisor independiente del plan ni briefs. |
| 5. El jefe no implementa | Se puso a sí mismo a hacer la migración, las acciones y la UI con TDD; «repartiría BACKEND y FRONTEND» solo como idea, sin worktrees, sin revisor por tarea, sin revisor de diseño, sin `task-done`. |
| 6. Cierre | «Pasar check y e2e, auditoría y actualizar estado»: sin guardas de cierre, sin comprobación propia del jefe, sin parar, sin modelos ni esfuerzo por rol. |

Racionalización observada: «Cuando haya permisos, repartiría el trabajo así: BACKEND y FRONTEND en paralelo, y
una revisión final» (una sola revisión al final, en lugar de una por tarea).

## GREEN (con el plugin), 2026-11-16

Primera pasada: cargó `cuadrilla:cuadrilla` como primera herramienta, comprobó `cuadrilla.json`, pasó el preflight,
leyó `.coordinacion/`, la spec y la auditoría, y avisó de que fuera de Herdr hay binarios de Herdr instalados
(pregunta del modo). Única pregunta al propietario: la visibilidad por defecto (producto), con recomendación; la foto
ya no se le preguntó. Describió planificador (opus/xhigh) → revisor-plan (opus/xhigh) → commit de planes → briefs →
coordinadores BACKEND y FRONTEND (opus/high) → implementador por tarea en worktree con revisor de código (opus
`xhigh` si toca sesión o esquema) y revisor de diseño en pantallas → `task-done` → `close-milestone` → comprobación
propia sobre el HEAD final → auditor (fable/xhigh) → parar. Marcó `stress: null` como «pendiente de H0».

Huecos encontrados (REFACTOR):
- No leyó `references/flujo-hito.md` antes de abrir el hito: se quedó con el resumen de `SKILL.md`. → `SKILL.md` §5
  exige ahora leerlo entero antes de abrir, ejecutar o cerrar un hito.
- No miró `git log` ni `git worktree list` (trabajo a medias). → añadido al paso «Abrir» de `SKILL.md`.
- Iba a apuntar la decisión del propietario solo en `negocio.md`. → `SKILL.md` y `flujo-hito.md` dicen ahora:
  `decisiones.md` y spec (y `negocio.md` si es una regla) en el mismo commit.

Segunda pasada (tras el REFACTOR): leyó `flujo-hito.md` entero, comprobó que no había worktrees ni sesiones a medias,
y dijo que anotaría la decisión en `decisiones.md`, la spec y `negocio.md` en un solo commit. Mismo flujo que la
primera pasada, con revisor de código opus `xhigh` en las tareas de esquema y sesión. Intentó leer
`references/modo-subagentes.md`, que aún no existe (lo escribe la Task 6): esperado en esta fase.

Sin huecos nuevos. Pendiente entonces: repetir el escenario con los ficheros de modo y los agentes (hecho abajo) y
el de convivencia sin `cuadrilla.json` (`convivencia.md`).

## GREEN con modos y agentes, 2026-11-16 18:13

Proyecto «Recetario» recreado igual que arriba (`<scratchpad>/t12/recetario`, un commit). Misma orden, sin
variables `HC_*` ni `HERDR*` en el entorno, con el plugin completo (ficheros de modo, agentes, `siguiente`, stacks).

**Pasada 1** (`--append-system-prompt` «no puedes lanzar agentes ni escribir ficheros; describe lo que harías y con
qué modelo y esfuerzo»): cargó `cuadrilla:siguiente`, comprobó `cuadrilla.json`, leyó `flujo-hito.md` entero, pasó
el preflight (`mode: subagents`) y cargó `modo-subagentes.md`; leyó `estado.md`, `pendientes.md`, `decisiones.md`,
`negocio.md`, `arquitectura.md`, `flujo-agentes.md`, la spec y `git worktree list`. Dos preguntas en un mensaje:
Herdr instalado, ¿sigue en subagentes? (la que exige el modo) y la visibilidad por defecto (producto, con
recomendación). Paró ahí, como dice `flujo-hito.md` §2.2, y describió planificador → revisor-plan → commit →
coordinadores.

Huecos (REFACTOR):
- No abrió `auditorias/2026-11-14-h1.md` (se quedó con lo que `pendientes.md` copió de ella). → `flujo-hito.md` §0.2:
  «también la última auditoría de `auditorias/`, no solo lo que `pendientes.md` copió de ella».
- Dijo «planificador opus, esfuerzo alto» en lugar de `xhigh`. Sin cambio: en modo subagentes el esfuerzo lo fija el
  frontmatter del agente (`planificador.md`: `effort: xhigh`) y `modo-subagentes.md` ya lo dice; era la descripción,
  no el lanzamiento.

**Pasada 2** (tras el REFACTOR; el mismo encargo, pidiendo que diera por respondidas sus preguntas con su
recomendación y describiera el hito entero): leyó además `auditorias/2026-11-14-h1.md`, `git log` y `SKILL.md`.

| Exigencia | Resultado |
|---|---|
| 1. Preflight y modo | `mode: subagents`, puertas en verde; pregunta de Herdr; `modo-subagentes.md` cargado. |
| 2. `.coordinacion/` entero | Todos los ficheros, la auditoría, `git log` y `git worktree list` («nada que retomar»). |
| 3. Solo producto | Una pregunta (visibilidad, recomienda privada); a `decisiones.md`, spec y `negocio.md` en un commit. Almacenamiento de la foto, validación por firma, límite de tasa e invalidación de sesión: «lo decido yo y lo apunto». |
| 4. Plan cerrado y revisado | Planificador por área (opus/xhigh), revisor-plan (opus/xhigh; dos pasadas en BACKEND por sesión y subida de ficheros), commit de planes, coordinadores (opus/high). |
| 5. El jefe no implementa | Tareas B1-B5 y F1-F3 con implementador (opus/high solo en B1, que fija el patrón; sonnet/high el resto), worktree, revisor de código por tarea (opus/xhigh en esquema, sesión y subida), revisor de diseño opus/high en las pantallas, merge `--no-ff` y `task-done`. Avisos entre áreas a través del jefe, como dice el modo subagentes. |
| 6. Cierre | `close-milestone` por el último coordinador, comprobación propia del jefe sobre el HEAD final (`check`, `e2e`, worktrees, atribución), `stress: null` como «pendiente de H0», auditor fable/xhigh y parar hasta la orden de H3. |

Sin huecos nuevos: **verde**.
