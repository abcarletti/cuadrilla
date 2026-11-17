# `.coordinacion/`: el cerebro compartido

Memoria de trabajo común para el propietario, el jefe, los coordinadores y los implementadores. Contiene lo que
**no** se deduce del código: en qué punto está el proyecto, por qué se decidió cada cosa, cómo está organizado el
sistema, qué reglas de negocio mandan y cómo se trabaja. Objetivo: que una sesión nueva del jefe, sin ningún
contexto previo, siga exactamente donde se quedó la anterior.

## Ficheros

| Fichero | Qué contiene | Quién lo actualiza y cuándo |
|---|---|---|
| `cuadrilla.json` | Configuración de cuadrilla del proyecto (ver abajo) | `/cuadrilla:init`; el jefe si cambian áreas o comandos |
| `estado.md` | Hitos hechos, hito en curso con sus tareas, bloqueos, último merge y **«## Por dónde continuar»**. Debajo del marcador `<!-- evidencia obligatoria desde aquí -->` solo escriben los scripts | Coordinadores en cada merge (vía `task-done`); el jefe al abrir y cerrar hitos |
| `decisiones.md` | Registro cronológico de decisiones de producto y datos (propietario) y técnicas relevantes (jefe y coordinadores), con el porqué | Quien decide, en el momento |
| `negocio.md` | Glosario del dominio y reglas de negocio vigentes, resumidas para operar | El jefe al cerrar cada hito; cualquiera que descubra una regla que falta |
| `arquitectura.md` | Mapa del sistema: módulos, flujos, dónde vive cada cosa, invariantes, reglas de dependencias | El coordinador del área al mergear algo que lo cambie |
| `flujo-agentes.md` | Solo lo propio del proyecto (áreas, umbrales distintos, excepciones aprobadas); lo general está en esta skill | El jefe cuando el proceso del proyecto cambie |
| `pendientes.md` | Lo que queda para hitos futuros, con el hito en que entra; mitigaciones con su experimento | Quien lo detecte o lo aplace |
| `briefs/` | Añadidos del proyecto a los briefs base del plugin (p. ej. revisores extra de un área) | El jefe |
| `auditorias/` | Informe de auditoría por hito (`<fecha>-<hito>.md`) | El auditor |
| `evidencias/` | `<HITO>-<sha7>.json` de cada `CERRADO` y `tareas/` de cada `DONE`; solo los escriben los scripts | `close-milestone` y `task-done` |
| `scripts/` | Guardas copiadas del plugin (con `lib/`), para que funcionen sin él | `/cuadrilla:init` (y su modo actualización) |

## Reglas

1. **Siempre al día.** Si un cambio deja obsoleto algo de aquí, se actualiza **en el mismo commit**. Nunca una nota
   del tipo «ver conversación».
2. **Corto y verdadero.** Lo que alguien necesita leer en cinco minutos para seguir sin preguntar. El detalle vive
   en la spec, los ADR, `PRODUCT.md` y `DESIGN.md`; desde aquí se enlaza.
3. **Fechas absolutas** (2026-11-16), nunca «ayer». Horas sacadas de `date`.
4. **Decisiones, no debates.** En `decisiones.md` entra lo decidido y su motivo; lo descartado, una línea como mucho.
5. **Antes de cualquier tarea** se leen `estado.md`, `arquitectura.md` y `negocio.md`. Antes de abrir un hito, el
   jefe lee además `pendientes.md`, `flujo-agentes.md`, `decisiones.md` y la última auditoría.
6. Se versiona en git y entra en las revisiones como cualquier otro fichero.
7. Nunca se escribe a mano una línea `DONE` ni `CERRADO` bajo el marcador de `estado.md`.

## `cuadrilla.json`

```json
{
  "version": 1,
  "cuadrillaVersion": "0.2.0",
  "areas": ["BACKEND", "FRONTEND"],
  "baseBranch": "main",
  "keepBranches": ["develop", "release/*"],
  "commands": { "check": "npm run check", "e2e": "npm run e2e", "stress": null },
  "e2eTriggers": ["app/", "db/migrations/"]
}
```

- `areas`: una por coordinador; mayúsculas que empiezan por letra (`^[A-Z][A-Z0-9-]*$`). Son las que aparecen en
  `<AREA> TASK <id>` y en `<HITO>-<AREA> DONE`. Un área que no esté aquí la rechaza `task-done`.
- `baseBranch`: rama de la que salen los worktrees de las tareas, la que se integra antes de mergear y a la que se
  mergea (`main` si falta). Donde la metodología dice «la rama base», es esta.
- `keepBranches`: ramas del propietario ajenas a la cuadrilla (trabajo en curso que `init` encontró, `develop`, ramas
  `release/*` propias…) que `clean-check` y `close-milestone` no cuentan como sobrantes, ni a ellas ni a sus worktrees.
  Cada entrada es un nombre exacto o un prefijo terminado en `*`; `[]` si no hay. Las ramas de las tareas de la
  cuadrilla nunca van aquí: se borran al mergear.
- `commands.check`: el check único del proyecto (lint, typecheck, test, `evidence-check` y, si hay UI web, el
  detector de impeccable). Obligatorio.
- `commands.e2e` y `commands.stress`: cadena o `null`. `null` = infraestructura pendiente del H0: la evidencia
  queda con `"pending": "H0"` y la línea de cierre dice `<H#> CERRADO (pendiente de H0: e2e, stress) …`, nunca verde.
- `e2eTriggers`: prefijos de ruta; si un merge los toca, `task-done` corre antes `commands.e2e`.

## Guardas (en el proyecto, desde la raíz del árbol principal)

| Orden | Qué hace |
|---|---|
| `node .coordinacion/scripts/task-done.mjs --task "<AREA> TASK <id>"` | Justo tras el merge `--no-ff` (`merge: <hito> <área> task <id> <título>`, en minúsculas salvo el título; si el asunto no nombra la tarea, sale con 2): e2e si toca triggers, evidencia y línea `DONE` con hash y hora reales. `<AREA> HOTFIX <id>` para correcciones fuera de plan |
| `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` | Lo lanza el jefe tras la revisión final de diseño y de docs. Árbol limpio, hito aún no cerrado (si ya tiene `CERRADO`, sale con 2), `clean-check`, check, e2e y stress; solo si todo pasa, evidencia y línea `CERRADO` |
| `node .coordinacion/scripts/evidence-check.mjs` | Enganchado al check del proyecto: rechaza un `DONE` o `CERRADO` sin evidencia ni commit del script |
| `node .coordinacion/scripts/clean-check.mjs [--allow <worktree>]...` | Worktrees y ramas sobrantes (fuera de `baseBranch`, `keepBranches` y los `--allow`); nunca borra nada |

Códigos de salida: 0 bien, 1 comprobación fallida, 2 uso o estado incorrecto (p. ej. un segundo `task-done` sobre
el mismo merge). La guarda es fricción y trazabilidad, no una firma: lo que se pueda falsear a mano lo vigila la
revisión.
