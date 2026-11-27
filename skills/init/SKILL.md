---
name: init
description: Monta o actualiza la cuadrilla en el proyecto actual. Se invoca solo con /cuadrilla:init.
disable-model-invocation: true
argument-hint: "[--update]"
---

# /cuadrilla:init — diagnosticar y montar la cuadrilla en un proyecto

Revisas el proyecto como si empezaras desde cero, le enseñas al propietario lo que hay, lo que se contradice, lo que
falta y lo que sobra, con una propuesta fichero a fichero, y **solo con su visto bueno** lo montas en una rama propia.
Actúas como jefe de la cuadrilla: lo técnico lo decides tú y lo apuntas; al propietario solo le preguntas producto o
datos. Argumentos: `$ARGUMENTS`.

**Antes de seguir, lee entero `${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/diagnostico.md`.** Contiene qué
leer, cómo deducir stack y comandos, la checklist de faltas, cómo buscar incongruencias, cómo decidir áreas, el
formato del informe, qué se fija en `cuadrilla.json`, el plan del H0 y el modo actualización. Este fichero dice el
orden; aquel, el detalle.

## Pasos

```
1 puertas ─ 2 modo ─ 3 diagnóstico (sin tocar nada) ─ 4 informe + preguntas ─ PARAR
                                                                               │ visto bueno del propietario
                                                     5 montaje en chore/cuadrilla-init ─ 6 merge solo con su OK
```

### 1. Puertas de impeccable y superpowers

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.mjs
```

Devuelve JSON `{mode, installed, gates: {impeccable, superpowers}, install}`; sale con 0 solo si las dos puertas
pasan. Si sale con otro código, **para** y ofrece al propietario, por cada puerta caída, las dos vías:
- (a) **«Instálalo tú»**: pide confirmación y, solo con ella, ejecuta uno a uno los comandos de
  `install.<plugin>.cli` (p. ej. `claude plugin marketplace add pbakaus/impeccable`,
  `claude plugin install impeccable@impeccable --scope user`). Vuelve a lanzar el preflight. Un plugin recién
  instalado no se carga hasta reiniciar la sesión: díselo (`install.nota`) y **para** hasta que reinicie y vuelva
  a ejecutar `/cuadrilla:init`.
- (b) **«Lo instalo yo»**: dale los pasos de `install.<plugin>.manual` y la nota `install.nota`, y para.

Sin las dos puertas en verde no se diagnostica nada.

### 2. Modo

Di en una línea el `mode` y qué significa: `hc`, sesiones en paneles de la app de escritorio de Herdr; `herdr`,
sesiones en el multiplexor de terminal Herdr; `subagents`, agentes lanzados con la herramienta Agent dentro de esta
sesión. Carga su fichero de `${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/` (`hc` → `modo-hc.md`, `herdr` → `modo-herdr.md`,
`subagents` → `modo-subagentes.md`).
Si es `subagents` y `installed` trae binarios de Herdr, avisa de que el propietario suele trabajar en Herdr y
pregunta si sigue así (esa pregunta va junto a las del paso 4, no aparte).

### 3. Diagnóstico, sin tocar nada

Tres casos, según lo que haya en la raíz:
- `.coordinacion/cuadrilla.json` existe, o el argumento es `--update` → **modo actualización** (`diagnostico.md` §10).
- `.coordinacion/` existe sin `cuadrilla.json` → **adopción** (`diagnostico.md` §10 bis): se integra con lo que hay,
  nunca se pisa.
- Ninguno → montaje nuevo.

Sigue `diagnostico.md` §1-§6: lee docs de agentes **enteros** (`CLAUDE.md` y `AGENTS.md` comparados entre sí),
producto, manifiestos, comandos, CI, `git log`, ramas y worktrees; deduce stack real, comandos, tipo de UI, skills de
stack y áreas. Solo lectura: ni `Edit`, ni `Write`, ni órdenes que escriban, instalen o arranquen servicios.

### 4. Informe y preguntas

Un solo mensaje con el formato de `diagnostico.md` §7: lo que hay, **incongruencias** (cada una con las dos fuentes
citadas), **faltas** (checklist §3, cada pieza con «montaje» o «H0»), **sobras**, **propuesta fichero a fichero**,
decisiones técnicas tomadas y **preguntas al propietario**: todas juntas, solo producto o datos que no se deduzcan
del repo (si falta `PRODUCT.md`, las de su plantilla que el repo no responda), con opciones y recomendación.

Después, **para**. No empieces el montaje, ni crees la rama, ni escribas un fichero, hasta que el propietario dé el
visto bueno de forma explícita. «Parece bien» a medias o una respuesta solo a las preguntas no es visto bueno al
montaje: pregunta.

### 5. Montaje (tras el visto bueno)

1. Rama por defecto: `git symbolic-ref --short refs/remotes/origin/HEAD` sin el `origin/`; si falla, la del árbol
   principal (`git -C <árbol principal> branch --show-current`).
   Worktree desde ella: `git worktree add ../<repo>-worktrees/chore-cuadrilla-init -b chore/cuadrilla-init <rama>`, o el
   comando de worktrees del modo (fichero de modo del paso 2). Todo el montaje ocurre ahí; el árbol principal y las
   ramas abiertas no se tocan.
2. **Guardas**: copia a `.coordinacion/scripts/` todos los `.mjs` de `${CLAUDE_PLUGIN_ROOT}/scripts/` salvo
   `preflight.mjs` y los `*.test.mjs`, y `lib/` sin tests (hoy `task-merge`, `task-done`, `close-milestone`, `evidence-check`,
   `clean-check`, `run`, `runs`, `repeat`, `open-milestone`, `reopen-milestone`, `skip-check` y `heartbeat`). Nada más.
   Si el proyecto usa knip u otro detector de exports sin uso, añade su excepción (párrafo «Detector de exports o
   ficheros sin uso» de `diagnostico.md` §8; ojo: un `entry` propio de knip sustituye a sus entradas por defecto).
3. **`.coordinacion/`** desde `${CLAUDE_PLUGIN_ROOT}/templates/coordinacion/`, sin dejar ningún `<<…>>`. Un fichero que
   ya exista (adopción) se completa con las secciones de la plantilla que le falten, sin reescribir lo que dice
   (`diagnostico.md` §10 bis); uno que no exista se crea: `README.md`,
   `estado.md` (hora de `date`, H0 y siguiente hito, **ramas y worktrees abiertos apuntados como trabajo en curso**,
   «Por dónde continuar» apuntando al H0), `decisiones.md` (las decisiones ya visibles en código, docs y ADR, más las
   técnicas del informe), `arquitectura.md`, `negocio.md`, `pendientes.md` (lo que el diagnóstico aplaza),
   `flujo-agentes.md` (áreas y su alcance) y `briefs/LEEME.md` más los añadidos propios del proyecto, si los hay.
4. **`cuadrilla.json`** según `diagnostico.md` §8: `cuadrillaVersion` = `version` de
   `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`; `baseBranch` = la rama por defecto del paso 1;
   `keepBranches` = las ramas abiertas apuntadas en `estado.md` como trabajo en curso; comandos que no existan aún,
   `null`; y las claves `closing`, `repeat`, `tests` y `heartbeat` con lo que fija §8.
5. **`AGENTS.md`** como fuente única. Si no existe, desde la plantilla; si existe, se completa con las secciones de
   la plantilla que le falten, sin pisar lo que dice. Lo propio del proyecto que hoy esté en `CLAUDE.md` (u otros
   ficheros de agentes) se mueve a `AGENTS.md` antes; nada se pierde. Después `CLAUDE.md` queda en una sola línea:
   `@AGENTS.md`. Sección «Stack de cuadrilla» con las skills de stack deducidas. Sin UI, se quitan la sección de
   diseño de interfaz y las menciones a `DESIGN.md`. Con UI móvil, la sección de diseño se adapta: la comprobación
   en navegador a 360 px y escritorio pasa a ser simulador iOS y emulador Android, en claro y oscuro, con capturas
   (la de `cuadrilla:stack-expo-rn` en Expo o React Native, declarada en «Stack de cuadrilla»), y
   `web-design-guidelines` y `npx impeccable detect` se quitan si no hay también UI web. Con web y móvil quedan las
   dos comprobaciones, cada una con sus directorios.
6. **`PRODUCT.md`**: solo si falta, desde la plantilla con las respuestas del propietario y lo deducido; lo que no
   sepa, «pendiente». Si existe, se completa con los apartados de la plantilla que le falten, sin pisarlo.
7. **`DESIGN.md`**: si falta y el proyecto tiene UI, se produce con la skill `impeccable` (su flujo de documentar o
   enseñar el sistema de diseño a partir de lo que ya hay), nunca inventado aquí. Sin UI, no se crea.
8. **Plan del H0** con `superpowers:writing-plans` (`diagnostico.md` §9) si falta alguna pieza marcada «H0».
9. Las sobras aprobadas: mover o borrar lo que diga la propuesta.
10. Comprueba: `commands.check` ejecutado (`diagnostico.md` §8), `node .coordinacion/scripts/evidence-check.mjs`
    en verde, `git status` solo con lo previsto, ningún `<<` en los ficheros montados
    (`grep -rn '<<' .coordinacion AGENTS.md PRODUCT.md`).
11. Commit en inglés, Conventional Commits (`chore: set up cuadrilla`), **sin ninguna línea de atribución a IA**.

### 6. Merge

En modo actualización, el paso 5 es «Aplicar» de `diagnostico.md` §10 (rama `chore/cuadrilla-update`), con el
mismo merge. Resume al propietario qué se ha montado y cómo verlo (rama y worktree). **Solo con su visto bueno**:
merge `--no-ff` a la rama por defecto (`merge: set up cuadrilla`; en actualización,
`merge: update cuadrilla to <versión>`), borrar worktree y rama. Sin push salvo que lo pida. El siguiente paso es el
H0 con `/cuadrilla:siguiente`.

## Errores típicos

| Tentación | Lo correcto |
|---|---|
| «Leo las primeras líneas de `CLAUDE.md` y `AGENTS.md`; dicen lo mismo» | Se leen enteros y se comparan: las diferencias suelen estar al final. |
| «El doc dice el stack» | El stack lo dicen los manifiestos; lo que el doc diga distinto es una incongruencia. |
| «Ya que estoy, creo `.coordinacion/` mientras diagnostico» | Nada se escribe antes del visto bueno. |
| «Le pregunto cuántos coordinadores quiere» | Técnico: lo decides tú (§6 de `diagnostico.md`) y lo apuntas. |
| «¿Archivo estos handoffs?», «¿creo el área WEB?», «¿Maestro o Detox?» | Técnico: lo decides tú, va en la propuesta y lo cubre el visto bueno. |
| «Los dos docs dicen lo mismo de ese framework: está bien» | Se contrasta con el manifiesto; si ambos fallan, es incongruencia. |
| «No hay e2e: pongo `npm run e2e` y ya lo harán» | `null` y tarea del H0; nunca un comando que no existe. |
| «`DESIGN.md` lo escribo yo, es rápido» | Con la skill `impeccable`, en el montaje. |
| «Ya hay un `.coordinacion/` propio: lo sustituyo por las plantillas» | Adopción: se completa sin pisar (`diagnostico.md` §10 bis). |
| «Recojo esa rama a medias en el montaje» | Ramas y worktrees abiertos se apuntan en `estado.md` y en `keepBranches`, y no se tocan. |
| «Ha contestado las preguntas: monto y mergeo» | Montar y mergear piden visto bueno explícito, cada uno el suyo. |
