# Estado del proyecto

Actualizado: <<AAAA-MM-DD HH:MM (de `date`)>> por <<quién>>, <<tras qué>>.

## Resumen en tres líneas
<<Qué es el proyecto, en qué punto está (hitos cerrados, hito en curso) y qué no se abre sin orden del propietario.>>

## Hitos

| Hito | Contenido | Estado | Cierre |
|---|---|---|---|
| H0 | <<Cimientos: check único, guardas, evidencias, revisión, e2e y stress si faltan>> | No empezado | — |
| H1 | <<Primer hito de producto>> | No empezado | — |

El «Cierre» de un hito lo rellena el jefe copiando la hora y el commit de su línea `CERRADO` (nunca de memoria).

## Hito en curso: <<H#>>
<<Tareas por área con su estado, bloqueos, desviaciones del plan. Quien coordina el área añade aquí una nota por tarea;
las líneas `DONE` las escribe `task-done` bajo el marcador.>>

## Ramas y worktrees abiertos al inicializar
<<Solo en proyectos con historia: ramas y worktrees que ya existían cuando `/cuadrilla:init` montó la cuadrilla, y qué hacer con cada uno. Si no hay, borrar esta sección.>>

<!-- Debajo de este marcador solo escriben los scripts (`task-done`, `open-milestone`, `reopen-milestone`, `close-milestone`).
Ninguna línea de prosa de debajo empieza por un área o un hito y lleva `DONE`, `CERRADO`, `ABIERTO` o `REABIERTO` en
mayúsculas: `evidence-check` la rechaza por mal formada. -->
<!-- evidencia obligatoria desde aquí -->

## Por dónde continuar (para un jefe nuevo)
1. Leer este fichero, `flujo-agentes.md`, `decisiones.md`, `pendientes.md` y `arquitectura.md`.
2. Comprobar `git log --oneline | head` (en la raíz del repo), `git worktree list` para ver qué trabajo sigue vivo y
   `node .coordinacion/scripts/runs.mjs status` (verdes que lleva el código actual y rojos sin explicar).
3. <<Situación actual y siguiente paso concreto.>>
4. <<Qué no se hace sin orden del propietario.>>

## Entorno local
<<Cómo se levanta el proyecto en local: dependencias, servicios, ficheros de entorno, datos de ejemplo, ubicación de los worktrees (`../<proyecto>-worktrees/`), quién hace push.>>
