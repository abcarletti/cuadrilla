# `.coordinacion/`: el cerebro compartido

Memoria de trabajo común para el propietario, el jefe, los coordinadores y los implementadores de <<nombre del proyecto>>.
Contiene lo que **no** se deduce del código: en qué punto está el proyecto, por qué se decidió cada cosa, cómo está
organizado el sistema, qué reglas de negocio mandan y cómo se trabaja. Objetivo: que una sesión nueva del jefe, sin
ningún contexto previo, siga exactamente donde se quedó la anterior. La metodología general (roles, ciclo de hito,
guardas) está en la skill `cuadrilla` del plugin; aquí solo vive lo propio del proyecto.

## Ficheros

| Fichero | Qué contiene | Quién lo actualiza y cuándo |
|---|---|---|
| `cuadrilla.json` | Configuración de cuadrilla del proyecto: áreas, rama base, ramas que se conservan, comandos y rutas que disparan el e2e | `/cuadrilla:init`; el jefe si cambian áreas o comandos |
| `estado.md` | Hitos hechos, hito en curso con sus tareas, bloqueos, último merge y **«## Por dónde continuar»**. Debajo del marcador `<!-- evidencia obligatoria desde aquí -->` solo escriben los scripts | Coordinadores en cada merge (vía `task-done`); el jefe al abrir y cerrar hitos |
| `decisiones.md` | Registro cronológico de decisiones de producto y datos (propietario) y técnicas relevantes (jefe y coordinadores), con el porqué | Quien decide, en el momento |
| `negocio.md` | Glosario del dominio y reglas de negocio vigentes, resumidas para operar | El jefe al cerrar cada hito; cualquiera que descubra una regla que falta |
| `arquitectura.md` | Mapa del sistema: estructura, flujos, dónde vive cada cosa, invariantes, reglas de dependencias | El coordinador del área al mergear algo que lo cambie |
| `flujo-agentes.md` | Solo lo propio del proyecto (áreas, umbrales distintos, excepciones aprobadas); lo general está en la skill | El jefe cuando el proceso del proyecto cambie |
| `pendientes.md` | Lo que queda para hitos futuros, con el hito en que entra; mitigaciones con su experimento | Quien lo detecte o lo aplace |
| `briefs/` | Añadidos del proyecto a los briefs base del plugin (ver `briefs/LEEME.md`) | El jefe |
| `auditorias/` | Informe de auditoría por hito (`<fecha>-<hito>.md`) | El auditor |
| `evidencias/` | `<HITO>-<sha7>.json` de cada `CERRADO` y `tareas/` de cada `DONE`; solo los escriben los scripts | `close-milestone` y `task-done` |
| `scripts/` | Guardas copiadas del plugin (con `lib/`), para que funcionen sin él | `/cuadrilla:init` (y su modo actualización) |

## Reglas

1. **Siempre al día.** Si un cambio deja obsoleto algo de aquí, se actualiza **en el mismo commit**. Nunca una nota
   del tipo «ver conversación».
2. **Corto y verdadero.** Lo que alguien necesita leer en cinco minutos para seguir sin preguntar. El detalle vive
   en la spec, los ADR, `PRODUCT.md` y `DESIGN.md`; desde aquí se enlaza.
3. **Fechas absolutas** (2026-11-16), nunca «ayer». Horas sacadas de `date`, nunca escritas de memoria.
4. **Decisiones, no debates.** En `decisiones.md` entra lo decidido y su motivo; lo descartado, una línea como mucho.
5. **Antes de cualquier tarea** se leen `estado.md`, `arquitectura.md` y `negocio.md`. Antes de abrir un hito, el
   jefe lee además `pendientes.md`, `flujo-agentes.md`, `decisiones.md` y la última auditoría.
6. Se versiona en git y entra en las revisiones como cualquier otro fichero.
7. Nunca se escribe a mano una línea `DONE` ni `CERRADO` bajo el marcador de `estado.md`.

## `cuadrilla.json`

- `areas`: una por coordinador, en mayúsculas (`^[A-Z][A-Z0-9-]*$`). Son las de `<ÁREA> TASK <id>` y
  `<HITO>-<ÁREA> DONE`; un área que no esté aquí la rechaza `task-done`.
- `baseBranch`: la rama de la que salen los worktrees de las tareas y a la que se mergean (`main` si falta).
- `keepBranches`: ramas del propietario que no son de la cuadrilla y que `clean-check` (y con él `close-milestone`)
  no cuenta como sobrantes, ni a ellas ni a sus worktrees. Cada entrada es un nombre exacto (`develop`) o un prefijo
  terminado en `*` (`release/*`); `[]` si no hay.
- `commands.check`: el check único del proyecto (lint, typecheck, test, `evidence-check` y, si hay UI web, el detector
  de impeccable). Obligatorio.
- `commands.e2e` y `commands.stress`: cadena o `null`. `null` = infraestructura pendiente del H0: el cierre queda
  «pendiente de H0», nunca en verde.
- `e2eTriggers`: prefijos de ruta; si un merge los toca, `task-done` corre antes `commands.e2e`.
- `cuadrillaVersion`: versión del plugin con la que se copiaron `scripts/`; `/cuadrilla:init` la compara para
  proponer actualizaciones.

## Guardas (desde la raíz del árbol principal)

| Orden | Qué hace |
|---|---|
| `node .coordinacion/scripts/task-done.mjs --task "<ÁREA> TASK <id>"` | Justo tras el merge `--no-ff` (`merge: <hito> <área> task <id> <título>`, en minúsculas salvo el título; si el asunto no nombra la tarea, sale con 2): e2e si toca rutas de `e2eTriggers`, evidencia y línea `DONE` con hash y hora reales. `<ÁREA> HOTFIX <id>` para correcciones fuera de plan |
| `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` | Lo lanza el jefe tras la revisión final de diseño y de docs. Árbol limpio, hito aún no cerrado (si ya tiene `CERRADO`, sale con 2), `clean-check`, check, e2e y stress; solo si todo pasa, evidencia y línea `CERRADO` |
| `node .coordinacion/scripts/evidence-check.mjs` | Enganchado al check del proyecto: rechaza un `DONE` o `CERRADO` sin evidencia ni commit del script |
| `node .coordinacion/scripts/clean-check.mjs [--allow <worktree>]...` | Worktrees y ramas sobrantes (fuera de `baseBranch`, `keepBranches` y los `--allow`); nunca borra nada |

Códigos de salida: 0 bien, 1 comprobación fallida, 2 uso o estado incorrecto. La guarda es fricción y trazabilidad,
no una firma: lo que se pueda falsear a mano lo vigila la revisión.
