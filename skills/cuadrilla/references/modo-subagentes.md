# Modo subagentes (Agent tool)

Se usa cuando el preflight devuelve `mode: subagents`: sin Herdr, o con él instalado y el propietario decidiendo
seguir así. Mismos agentes, briefs, protocolo y revisiones que en los otros modos; cambia solo el transporte.

## Fuera de Herdr con Herdr instalado
Si `installed` del preflight no viene vacío, dilo en una línea y pregunta al propietario, sin recomendar ninguna
opción: «Tienes Herdr instalado (`<binarios>`). ¿Sigo en modo subagentes o abres Herdr?». Hasta que responda, no
lances nada. Si dice que abre Herdr, para y espera; si dice que sigue, continúa aquí.

## Quién lanza a quién
```
jefe (sesión principal) ─ Agent tool ─> coordinador (cuadrilla:coordinador)
                                          └─ Agent tool ─> implementador · revisor-codigo · revisor-diseno · revisor-docs
```
- El jefe es la sesión principal. Lanza `planificador`, `revisor-plan`, `auditor` y los `coordinador` con el Agent
  tool, indicando `subagent_type: cuadrilla:<rol>` y el `model` de la tabla de `SKILL.md` §4. El esfuerzo lo fija el
  frontmatter del agente. Cuando el plan fija para una tarea un modelo o esfuerzo distinto del frontmatter
  (implementador haiku u opus, revisor opus, revisor de diseño opus al cierre), quien lanza los pasa como `model`
  y `effort` en la llamada al Agent tool. Pon `mode: subagents` en el brief del coordinador.
- El anidamiento está permitido por defecto, documentado hasta tres niveles por debajo de la sesión principal
  (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` lo cambia): jefe → coordinador → implementador o revisor cabe justo. Solo `jefe` y `coordinador` tienen `Agent`; el resto no lanza a nadie.
- Lanza en paralelo (varias llamadas en un mismo mensaje) lo que sea independiente; los coordinadores de áreas
  distintas, a la vez.

## Worktrees
El coordinador crea cada worktree con git y pasa su **ruta absoluta** en el encargo; el agente trabaja solo ahí:
```
git worktree add <ruta-absoluta-worktree> -b <rama> <baseBranch>
git worktree remove <ruta-absoluta-worktree> && git branch -d <rama>
```
El encargo del implementador y de cada revisor dice: «Trabaja solo en `<ruta-absoluta-worktree>`; no toques el
árbol principal ni otro worktree». Tras mergear, el coordinador borra worktree y rama.

## Esperar y leer
No hay nada que sondear: el Agent tool devuelve el resultado del subagente al terminar, y las notificaciones de
los lanzados en segundo plano llegan solas. No uses `sleep`. Mientras tanto, el padre trabaja en lo suyo.

El plazo (`flujo-hito.md` §10) lo pone el latido, porque aquí no hay una espera con `--timeout`. El coordinador lanza
a sus hijos en segundo plano y, además, su propio latido, también en segundo plano (Bash con `run_in_background`):
```
node .coordinacion/scripts/heartbeat.mjs --exit-on-stale --as <hito>-<área> --branch <rama> [--branch <rama>]...
```
con las ramas que ha creado **él**. Cuando sale con 1, su notificación lo despierta con el mensaje `LATIDO: …`: atiende
las ramas paradas (mira la sesión y el último commit; reencarga, interrumpe o escala) y lo relanza, también cada vez
que crea una rama nueva, con la lista al día.

El jefe lanza otro con `--as jefe` y **sin** `--branch`, como red de seguridad sobre todas las ramas. Cuando sale con
1, se lo pasa al coordinador de esas ramas con `SendMessage` (le llega al terminar su turno) y lo relanza. Cada `--as`
lleva su propia cuenta de avisos: el aviso al jefe no silencia el del coordinador. El coordinador para el
suyo antes de su `<HITO>-<AREA> DONE` y el jefe el suyo al cerrar el hito (`TaskStop` sobre su tarea en segundo plano).

## Protocolo
La **respuesta final** del subagente es la línea del protocolo (`SKILL.md` §6), en la primera línea y con lo largo
en un fichero cuya ruta se da:
- coordinador → jefe: `JEFE: <pregunta>`, `JEFE: BLOQUEADO <…>`, `JEFE: RELEVO LISTO`, `<HITO>-<AREA> DONE <resumen>`.
- implementador → coordinador: `COORD: <qué>` ante un hueco, incoherencia o bloqueo; si no, su informe de tarea.
- revisor → coordinador: ruta del informe y recuento de hallazgos por gravedad.

Un subagente no puede recibir mensajes a mitad de turno de otro: entre coordinadores el aviso (`<AREA>: <aviso>`)
pasa por el jefe, que lo reenvía en el brief o al relevar. Para continuar a un subagente con su contexto, el padre
le responde con `SendMessage` en lugar de lanzar uno nuevo.

## Relevo
Un coordinador al que le toca el relevo (cada 3 tareas mergeadas) escribe el relevo, lo commitea y termina con
`JEFE: RELEVO LISTO`; el jefe lanza un `coordinador` nuevo con el plan y esa sección (`flujo-hito.md` §7).
