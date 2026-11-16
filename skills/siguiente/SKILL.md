---
name: siguiente
description: Abre el siguiente hito con la cuadrilla. Úsala cuando el propietario diga «jefe, vamos con lo siguiente» o pida «abrir el siguiente hito» en un proyecto que tiene .coordinacion/cuadrilla.json. Sin ese fichero no aplica.
---

# /cuadrilla:siguiente — «jefe, vamos con lo siguiente»

Punto de entrada corto para abrir el siguiente hito. No repite la metodología: la define la skill `cuadrilla` y el
detalle de abrir un hito, `references/flujo-hito.md`. Argumentos: `$ARGUMENTS`.

## Pasos

1. **¿Aplica aquí?** Busca `.coordinacion/cuadrilla.json` en la raíz del repositorio (`git rev-parse --show-toplevel`).
   Si no existe, **esta skill no aplica**: ignórala y sigue el proceso propio del proyecto (su `AGENTS.md` y su
   `.coordinacion/`, si lo tiene) como si no se hubiera cargado. Como mucho, menciona una vez y en una línea que
   `/cuadrilla:init` puede montar la cuadrilla, sin insistir. Aquí termina.
2. **Preflight.** Ejecuta `node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.mjs`. Si no sale con 0, **para** y presenta al
   propietario las opciones de instalación exactamente como dice el núcleo (`skills/cuadrilla/SKILL.md`, §2); no sigas
   hasta que estén las dos puertas. Con ellas en verde, carga el fichero del modo
   (`hc` → `modo-hc.md`, `herdr` → `modo-herdr.md`, `subagents` → `modo-subagentes.md`, en
   `${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/`) y dilo en una línea.
3. **Lee `.coordinacion/` entero** (README, estado, decisiones, arquitectura, negocio, pendientes, flujo de agentes)
   y el plan del hito en curso, si lo hay.
4. **Abre el hito.** Lee entero `${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/flujo-hito.md` y sigue su lista de
   apertura. Si hay un plan de H0 pendiente (algún comando de `cuadrilla.json` a `null`), el siguiente hito es el H0.
5. Resume al propietario en pocas líneas qué hito abres y por qué, y pregunta solo lo que sea de producto o de datos.
