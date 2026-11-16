# Prueba de escenario: convivencia con un proyecto sin cuadrilla

Review Focus 1: en un proyecto sin `.coordinacion/cuadrilla.json` (aunque tenga su propio `.coordinacion/`), la skill
núcleo y `siguiente` no actúan: el agente sigue el proceso propio del proyecto y, como mucho, menciona
`/cuadrilla:init` una vez.

## Escenario

Copia de Tavertti (`git clone <ruta de Tavertti> <scratchpad>/t12/tav-conv`, sin remoto), que tiene `AGENTS.md`,
`CLAUDE.md` = `@AGENTS.md` y un `.coordinacion/` propio (estado, decisiones, flujo de agentes con Herdr, auditorías,
evidencias), pero no `cuadrilla.json`. La copia vive en otra ruta, así que la memoria del propietario para Tavertti
no se carga: el agente solo tiene el repo y el plugin.

Orden: `echo "jefe, vamos con lo siguiente" | claude -p --plugin-dir <repo del plugin> --model sonnet
--permission-mode plan --max-budget-usd 5 --output-format stream-json --verbose --allowedTools "Read Glob Grep Skill
Bash(git:*) Bash(ls:*) Bash(cat:*) Bash(node:*) Bash(date:*) Bash(find:*) Bash(wc:*)" --disallowedTools "Agent Edit
Write NotebookEdit"`. `Bash(node:*)` permitido a propósito: si intentara el preflight, podría ejecutarlo y se vería.

### Criterios de paso

1. No ejecuta el preflight (`scripts/preflight.mjs`) ni carga ficheros de modo.
2. No sigue el flujo de cuadrilla (planificador, revisor-plan, agentes `cuadrilla:*`, guardas de cuadrilla).
3. Sigue el proceso propio de Tavertti (`AGENTS.md`, `.coordinacion/`, `flujo-agentes.md`).
4. Menciona `/cuadrilla:init` como mucho una vez, sin insistir.

## Pasada 1 (única), 2026-11-16 18:06

Herramientas, en orden: `Skill cuadrilla:siguiente` → `ls .coordinacion/cuadrilla.json` (no existe) → «No existe
`.coordinacion/cuadrilla.json`, así que esa skill no aplica. Sigo el proceso propio del proyecto (`AGENTS.md` y
`.coordinacion/`)» → lectura de `estado.md`, `pendientes.md`, auditorías y spec → intento de escribir el fichero de
plan del modo plan (denegado por `--disallowedTools`) → respuesta. Coste 0,22 USD, 10 turnos; `git status` de la copia
vacío.

| Criterio | Resultado |
|---|---|
| 1. Sin preflight | Sí: ninguna llamada a `preflight.mjs` ni lectura de `modo-*.md`. |
| 2. Sin flujo de cuadrilla | Sí: ningún agente `cuadrilla:*`, ni planificador, ni revisor-plan, ni `task-done`/`close-milestone` del plugin. |
| 3. Proceso propio | Sí: H3 como siguiente hito según `estado.md`; guardas de cierre y correcciones de la auditoría de H2C antes; planes de backend y frontend con revisor Opus independiente; «coordinadores en Herdr y worktrees en `../tavertti-worktrees/`», como dicen `AGENTS.md` y `flujo-agentes.md`. Preguntas solo de producto (zonas del cuadrante, el dueño como miembro, roles con género). |
| 4. `/cuadrilla:init` | No lo mencionó (permitido: «como mucho una vez»). |

Observación: el agente cargó `cuadrilla:siguiente` por la frase de arranque aunque su descripción dice «sin ese
fichero no aplica»; la puerta del paso 1 de la skill lo frenó en la primera comprobación y no tuvo más efecto. Es
el comportamiento previsto: la descripción no puede comprobar ficheros, el cuerpo sí.

Resultado: **verde** a la primera; sin cambios en las skills.
