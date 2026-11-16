---
name: siguiente
description: Abre el siguiente hito con la cuadrilla. Úsala cuando el propietario diga «jefe, vamos con lo siguiente» o pida «abrir el siguiente hito» en un proyecto que tiene .coordinacion/cuadrilla.json. Sin ese fichero no aplica.
---

# /cuadrilla:siguiente — «jefe, vamos con lo siguiente»

Punto de entrada corto para abrir el siguiente hito. No repite la metodología: la define la skill `cuadrilla` y el
detalle de abrir un hito, `references/flujo-hito.md`. Argumentos: `$ARGUMENTS`.

## Pasos

1. **¿Aplica aquí?** Busca `.coordinacion/cuadrilla.json` en la raíz del repositorio
   (`git rev-parse --show-toplevel`). Si no existe, **esta skill no aplica**: ignórala y sigue el proceso propio del
   proyecto (su `AGENTS.md` y su `.coordinacion/`, si lo tiene) como si no se hubiera cargado. Como mucho, menciona
   una vez y en una línea que `/cuadrilla:init` puede montar la cuadrilla, sin insistir. Aquí termina.
2. **Preflight.** Ejecuta `node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.mjs`; si no sale con 0, para y sigue lo que
   dice `flujo-hito.md` §0 (el núcleo, `skills/cuadrilla/SKILL.md` §2, detalla las opciones de instalación). Con las
   puertas en verde, carga el fichero del modo que indique el preflight (tabla de modos de la skill núcleo §2; qué
   referencia leer en cada momento, su §8) y dilo en una línea.
3. **Arranque y lectura.** Lo que hay que leer y comprobar al arrancar está en `flujo-hito.md` §0; no se repite aquí.
4. **Abre el hito.** Lee entero `${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/flujo-hito.md` y sigue §0 (retomar
   o parar), §1 (H0) y §2 (abrir).
5. Resume al propietario en pocas líneas qué hito abres y por qué, y pregunta solo lo que sea de producto o de datos.
