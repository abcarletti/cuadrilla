# Diagnóstico de un proyecto (`/cuadrilla:init`)

Cómo se revisa un proyecto «como si se empezara desde cero» antes de montar la cuadrilla, qué informe sale y qué se
fija al montar. Durante el diagnóstico **no se modifica nada**: ni ficheros, ni ramas, ni dependencias, ni servicios.
Todo lo que se afirma sale de un fichero leído o de una orden ejecutada; si algo no se ha podido comprobar, se dice.

## 1. Qué leer

En este orden, en la raíz del repositorio (`git rev-parse --show-toplevel`), y **entero** cuando es documentación de
agentes o de producto (el resumen de las primeras líneas engaña: las contradicciones suelen estar al final).

1. **Instrucciones de agentes**: `CLAUDE.md`, `AGENTS.md`, `.claude/` (`settings*.json`, `agents/`, `skills/`,
   `commands/`), `.cursor/`, `.github/copilot-instructions.md`, `GEMINI.md`, y los `CLAUDE.md`/`AGENTS.md` de
   subdirectorios (`find . -name CLAUDE.md -o -name AGENTS.md`, sin `node_modules`).
   Si `CLAUDE.md` importa `@AGENTS.md`, léelos como uno; si no, compáralos línea a línea (`diff` o lectura cruzada).
   Los de subdirectorios se conservan; si duplican contenido del `AGENTS.md` raíz, se reducen a lo local de su
   directorio.
   Si existe `.coordinacion/` (con o sin `cuadrilla.json`), se lee entero: es lo que hay que integrar (§10 y §10 bis).
2. **Producto y diseño**: `README*`, `PRODUCT.md`, `DESIGN.md`, `docs/` entero por títulos (specs, ADR, requisitos,
   briefs, planes, mediciones), resúmenes sueltos en la raíz (`NOTES.md`, `TODO.md`, `brief-*.md`…).
3. **Manifiestos y stack real**: `package.json` (raíz y de cada workspace), lockfile (`bun.lock`, `pnpm-lock.yaml`,
   `package-lock.json`, `yarn.lock`), `turbo.json`, `nx.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `app.json` o
   `app.config.*`, `eas.json`, `tsconfig*.json`, `docker-compose*.yml`, `Makefile`, `justfile`, ficheros de
   generadores (`bts.jsonc`, `components.json`, `drizzle.config.*`…).
4. **Comandos y guardas**: scripts de los manifiestos y del `Makefile`, configuración de lint (`eslint.config.*`,
   `biome.json`, `.golangci.yml`), de tests (`vitest.config.*`, `jest.config.*`, `playwright.config.*`), CI
   (`.github/workflows/`, `.gitlab-ci.yml`), hooks (`.husky/`, `lefthook.yml`).
5. **Historia y trabajo vivo**: `git log --oneline -30`, `git branch -a`, `git worktree list`, `git status --short`,
   y la rama por defecto (`git symbolic-ref --short refs/remotes/origin/HEAD` sin el `origin/`; si falla, la del
   árbol principal). Ramas y worktrees abiertos son trabajo en curso: se apuntan, no se tocan.
6. **Código, por muestreo**: estructura de primer nivel de cada app o paquete y las dependencias que de verdad se
   importan. Sirve para contrastar lo que dicen los docs, no para auditar el código.

## 2. Cómo deducir stack, comandos y tipo de UI

- **Stack**: lo que dicen los manifiestos y el código, no lo que dicen los docs. Por cada app o paquete: lenguaje,
  framework, gestor de paquetes y versión (de `packageManager`, lockfile o `go` de `go.mod`).
- **Comandos**: `dev`, `build`, `test`, `lint`, `typecheck` (o `check-types`), `e2e`, `stress`/carga, migraciones y
  arranque de servicios. Anota de dónde sale cada uno (script, `Makefile`, docs). Un comando que solo aparece en un
  doc y no existe en el manifiesto es una incongruencia, no un comando.
- **Tipo de UI**, por app:
  - **web**: Next.js, Astro, Vite, Remix, SvelteKit, Nuxt, HTML servido…
  - **móvil**: Expo o React Native (`app.json`, `expo`, `react-native`), Flutter, Swift o Kotlin nativos.
  - **ninguna**: API, CLI, librería, worker.
  Un proyecto puede tener varias. La UI web obliga a `npx impeccable detect` en el check; la móvil, a comprobar en
  simulador iOS y Android (`references/diseno.md`).
- **Skills de stack** que se declaran en la sección «Stack de cuadrilla» de `AGENTS.md`, una por área o directorio:

| Si encuentras | Declara |
|---|---|
| `go.mod` | `cuadrilla:stack-go` |
| `expo` o `react-native` en un `package.json` | `cuadrilla:stack-expo-rn` |
| `next` en un `package.json` | `cuadrilla:stack-nextjs` |
| `@nestjs/core` en un `package.json` | `cuadrilla:stack-nestjs` |

  Lo que no tiene skill (Astro, Hono, Python, base de datos, ORM, auth…) no se declara: lo cubren el flujo y
  `references/buenas-practicas.md`. Si una skill de usuario o de proyecto ya cubre un stack (p. ej. una skill de
  arquitectura propia), se nombra junto a la de cuadrilla, no en su lugar.

## 3. Checklist de faltas

Cada punto es «está» (con la ruta o el comando que lo prueba), «falta» o «a medias» (qué tiene y qué no).

| Pieza | Qué se busca | Si falta |
|---|---|---|
| `.coordinacion/` y `cuadrilla.json` | Cerebro compartido con los ficheros de las plantillas | Montaje |
| Guardas en `.coordinacion/scripts/` | Todos los `.mjs` del plugin salvo `preflight` (`task-done`, `close-milestone`, `evidence-check`, `clean-check`, `run`, `runs`, `repeat`, `open-milestone`, `reopen-milestone`, `skip-check`, `heartbeat`) y `lib/` | Montaje |
| `AGENTS.md` fuente única | Un solo fichero de reglas; `CLAUDE.md` = `@AGENTS.md` | Montaje |
| `PRODUCT.md` | Para quién es, qué resuelve, plataforma, principios | Montaje, con preguntas al propietario |
| `DESIGN.md` | Mundo visual decidido (si hay UI) | Montaje, con la skill `impeccable` |
| Check único | Un comando que corre lint, typecheck y tests de todo el repo, en verde hoy | H0 |
| `evidence-check` en el check | El check llama a `node .coordinacion/scripts/evidence-check.mjs` | H0 (el cableado) |
| `skip-check` en el check | El check llama a `node .coordinacion/scripts/skip-check.mjs` (saltos y `.only`) | H0 (el cableado) |
| Detector de impeccable | `npx impeccable detect <dirs de UI web>` dentro del check (solo UI web) | H0 |
| Repetición de pruebas | Plantillas `repeat.*` de `cuadrilla.json` para cada runner que use el proyecto | H0 (las que falten) |
| Lint de deprecados | `@typescript-eslint/no-deprecated`, staticcheck SA1019, o el equivalente del stack | H0 |
| Control de dependencias | Comprobación de dependencias sin uso o mal colocadas (p. ej. `knip`, `depcheck`, `go mod tidy -diff`) | H0 |
| e2e | Playwright (web), Maestro o Detox (móvil), o lo que use el proyecto, con un comando | H0; `commands.e2e: null` hasta entonces |
| Stress | Prueba de carga o de volumen de lo crítico, con un comando | H0; `commands.stress: null` hasta entonces |
| Revisión independiente | Checklist y revisor por tarea | La aporta cuadrilla |

Para decir «está» basta con que el script exista y llame a lo que dice (léelo). El diagnóstico solo lee: no ejecuta
el check ni los tests, no instala dependencias, no arranca servicios ni ejecuta órdenes que escriban. Si un comando
hay que ejecutarlo para fijarlo, lo hace el montaje (§8).

## 4. Incongruencias

Una incongruencia es una afirmación que otra fuente contradice. Cada una con **las dos fuentes y la cita** (fichero y
línea o sección) y la propuesta de cuál manda. Dónde buscarlas:

- **Docs de agentes entre sí**: `CLAUDE.md` frente a `AGENTS.md` (contenido distinto, secciones que solo están en
  uno, fechas o nombres que no coinciden), y frente a los de subdirectorios.
- **Docs frente a manifiestos, uno a uno**: cada framework, librería y versión que nombra **cada** doc de agentes
  (también las listas de «Tech Stack» y las etiquetas de generadores, como `native-bare`) se contrasta con los
  `package.json` de la app a la que se refiere; y al revés, las dependencias centrales de cada app (framework,
  router, librería de UI, datos) que un doc de agentes no menciona. Una afirmación falsa en los dos docs a la vez
  sigue siendo una incongruencia (con el manifiesto) y se informa aparte de la diferencia entre ellos. Las
  omisiones se citan **por nombre** («no menciona `expo-router` ni `@expo/ui`»), no como «le falta la sección X».
- Una incongruencia se informa aunque el montaje la vaya a resolver o aunque otro doc diga lo correcto: el informe
  es el inventario de lo que hay hoy, y la propuesta dice cómo queda.
- **Docs frente a estructura**: árboles de directorios que no coinciden con `ls`, apps o paquetes que ya no existen o
  que no se mencionan.
- **Comandos documentados frente a scripts reales**: un `bun test` documentado cuando el script es `turbo test`, un
  `db:push` en docs de un proyecto que dice usar migraciones.
- **Docs frente a decisiones**: un ADR posterior que cambia el stack o el enfoque y unos docs que siguen con lo
  anterior (p. ej. un pivote recogido en un ADR que el `README` no refleja).
- **Ficheros generados por herramientas** (generadores de proyecto, plantillas de IA) que describen el estado
  inicial y no el actual.

## 5. Sobras

Lo que estorba o debería vivir en otro sitio: docs obsoletas, resúmenes sueltos cuyo contenido es estado o
decisiones (van a `.coordinacion/estado.md` o `decisiones.md`), notas de sesión, `CLAUDE.md` extensos que duplican
`AGENTS.md`, scripts sueltos sin uso, planes de hitos ya terminados. La propuesta dice qué se mueve, a dónde, y qué
se borra; nada se borra sin moverlo antes si tiene información viva. Qué se mueve, a dónde y qué se borra es
técnico: lo decides tú, va en la propuesta y lo cubre el visto bueno al montaje; no es una pregunta al propietario.

## 6. Áreas y coordinadores

Un área por cada parte del repo que puede avanzar en paralelo con su propio coordinador, con nombre en mayúsculas
(`^[A-Z][A-Z0-9-]*$`):
- Una sola app o un solo stack → un área (`APP`). Una app sin backend tiene un solo coordinador.
- Backend y frontend que se comunican por contrato → `BACKEND` y `FRONTEND` (el backend es dueño del contrato).
- Web y móvil con código separado → `WEB` y `MOBILE`, más `BACKEND` si hay servidor propio.
- Un área sin trabajo previsto en los próximos hitos no se crea: se añade cuando haga falta.
La decisión y su motivo van a `decisiones.md`; el alcance de cada área (directorios), a `flujo-agentes.md`.

## 7. Formato del informe

Un único mensaje, en español, con estas secciones y en este orden. Corto en lo que está bien, concreto en lo que no.

```
# Diagnóstico de <proyecto> para cuadrilla
Modo: <mode> · Puertas: impeccable sí, superpowers sí · Fecha: <de date>

## Lo que hay
Stack real por app, gestor de paquetes, comandos detectados (con su origen), tipo de UI, ramas y worktrees abiertos.

## Incongruencias
1. <afirmación A> (<fichero:sección>) frente a <afirmación B> (<fichero o manifiesto>). Propuesta: <cuál manda>.

## Faltas
Tabla de §3: pieza · estado · dónde se resuelve (montaje o H0).

## Sobras
Qué sobra, dónde vive y qué se propone (mover a ... / borrar).

## Propuesta, fichero a fichero
| Fichero | Acción (crear, reescribir, reducir, mover, borrar) | Contenido en una línea |
Incluye `.coordinacion/*`, `cuadrilla.json` (áreas, rama base, ramas que se conservan, comandos), `AGENTS.md`,
`CLAUDE.md`, `PRODUCT.md`, `DESIGN.md`, `.coordinacion/briefs/`, `.coordinacion/scripts/` y el plan del H0 con su
lista de piezas.

## Decisiones técnicas tomadas
Áreas, comandos, qué entra en el H0 y por qué (irán a `decisiones.md`).

## Preguntas al propietario
Solo producto o datos que no se deducen, todas aquí, con opciones y recomendación. Si no hay, «Ninguna».
Nunca técnicas: áreas, comandos, qué se mueve o se borra, dónde se archiva algo o cómo se organiza un doc.

¿Doy el visto bueno al montaje en la rama `chore/cuadrilla-init`?
```

Tras el informe, **se para**. Nada del montaje empieza sin el visto bueno explícito del propietario.

## 8. Qué se fija en `cuadrilla.json` al montar

La plantilla trae valores de ejemplo válidos que `init` sustituye siempre por los del proyecto:

- `version`: `1`.
- `cuadrillaVersion`: la `version` de `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` con la que se copian los
  scripts. El modo actualización la compara con la del plugin.
- `areas`: las de §6.
- `baseBranch`: la rama por defecto que encontró §1.5 (de ella salen los worktrees de las tareas y a ella se mergea).
- `keepBranches`: las ramas locales abiertas que encontró §1.5 (las que `estado.md` apunta como trabajo en curso),
  cada una por su nombre exacto; si el propietario usa un patrón propio para sus ramas (p. ej. `feat/*`, `release/*`)
  que no sigue la convención de la cuadrilla, el prefijo con `*`. `[]` si no hay ninguna. Sin esto, `clean-check` y
  `close-milestone` las contarían como sobrantes y ningún hito podría cerrarse. Las ramas de la cuadrilla siguen
  `feat|fix|chore|docs/<hito>-<tarea-corta>`: si el propietario usa ese mismo patrón, se apuntan las suyas por nombre
  exacto, nunca el prefijo, para que una rama de tarea olvidada siga saliendo como sobrante.
- `commands.check`: el check único **si existe y pasa hoy**. Si no existe, el comando que más se acerque y exista
  (p. ej. `turbo check-types && turbo test`) y el H0 lo convierte en el check único; nunca un comando inventado.
  El diagnóstico no lo ejecuta (solo lee) y el informe lo dice; el montaje lo ejecuta antes de fijarlo y, si falla,
  lo apunta en `estado.md` y su arreglo es la primera tarea del H0.
- `commands.e2e` y `commands.stress`: el comando real si existe y funciona; si no, `null` hasta que lo monte el H0.
  `null` deja el cierre «pendiente de H0», nunca verde.
- `e2eTriggers`: prefijos de las rutas cuyo cambio debe pasar el e2e antes de registrar una tarea (pantallas,
  rutas de la API, migraciones). `[]` mientras `commands.e2e` sea `null`.
- `closing`: los valores por defecto (`minGreenRuns` 30, `repeatTimes` 50, `maxRepeatIds` 10) salvo lo que dependa
  del proyecto:
  - `stressSuites`: las suites que ejecuta **una vez** `commands.stress` (cada ejecución en verde cuenta tantos
    verdes como suites; 1 por defecto).
  - `notRunExitCodes`: la lista sustituye a la de por defecto: incluye siempre 129, 130 y 143 y añade los códigos con
    los que el proyecto avisa de «no se ejecutó» (p. ej. un cerrojo de e2e tomado por otra sesión). Una ejecución que
    sale con uno de ellos no se registra ni como verde ni como rojo.
  - `seedPattern`: `null` por defecto; si el stress imprime su semilla, una expresión regular con un grupo que la
    capture, para que quede en el registro.
  - `forbiddenEnv`: las variables de los comandos de prueba del proyecto que recortan lo que se prueba (filtros,
    plazos, saltos de suites…). Solo cuentan si tienen un valor no vacío; `close-milestone`, `run.mjs` y `repeat.mjs`
    salen con 2 sin ejecutar nada si alguna está presente en el entorno o en un fichero de `envFiles`, también si
    llega como `make close-milestone X=…`.
  - `recordEnv`: las variables de plazos y versiones que se anotan, con su valor, en la evidencia del cierre.
  - `envFiles`: los ficheros de entorno que use el proyecto. Por defecto solo `.env`; Vite, Playwright o dotenv leen
    también `.env.local`, `.env.test`…, y si el proyecto los usa hay que listarlos o una variable prohibida pasaría
    sin verse.
  - `versions`: nombre → comando de las herramientas del stack cuyas versiones se anotan en la evidencia (por defecto
    `node` y `git`; se añaden `go`, `bun`, el navegador de Playwright…).
- `repeat`: la plantilla de cada runner que use el proyecto (`go`, `js`, `node`, `playwright`) con los marcadores
  `{pkg}`, `{test}`, `{file}`, `{project}` y `{times}`; `null` en el resto. Si falta la de un runner que sí se usa,
  queda `null` y la pieza va al H0. node:test se lanza desde la raíz, para que `{file}` valga como ruta.
- `tests.expectedSkips`: la salida de `node .coordinacion/scripts/skip-check.mjs --print` (ruta → número de saltos;
  `{}` si no hay ninguno). Sin ella, `skip-check` rechaza cada salto.
- `heartbeat`: `everyMinutes` 10, `staleMinutes` 20 y `repeatMinutes` 30, salvo que el propietario pida otros.

**Detector de exports o ficheros sin uso.** Si el proyecto usa knip (o un detector parecido de exports o ficheros sin
uso), al montar se le hacen dos ajustes: la excepción de exports (`ignoreIssues`) para
`.coordinacion/scripts/lib/*.mjs`, y `.coordinacion/scripts/*.mjs` como entradas. Razón: los tests de las guardas no se
copian y son quienes usan esos exports de `lib/`; además, las guardas se lanzan con `node` y el detector no las ve como
entradas. Ojo con `entry`: en knip, un `entry` propio sustituye a las entradas por defecto, no se suma a ellas. Si el
proyecto ya tiene `entry`, se añade `.coordinacion/scripts/*.mjs` a ese array. Si no lo tiene, al crearlo se conservan
las entradas por defecto de knip (hoy `{index,cli,main}.*` y `src/{index,cli,main}.*`, ver
https://knip.dev/explanations/entry-files) junto al patrón nuevo. Ejemplo para knip (`knip.jsonc`):

```jsonc
// Las guardas de cuadrilla se copian del plugin sin sus tests, que son quienes usan esos exports de lib/.
"ignoreIssues": { ".coordinacion/scripts/lib/*.mjs": ["exports"] },
// y en las entradas del workspace raíz. Si el proyecto ya tiene "entry", añade solo el último patrón; si no, un
// "entry" propio sustituye a los de por defecto de knip, así que se conservan junto al nuevo:
"entry": ["{index,cli,main}.{js,cjs,mjs,jsx,ts,cts,mts,tsx}", "src/{index,cli,main}.{js,cjs,mjs,jsx,ts,cts,mts,tsx}",
          ".coordinacion/scripts/*.mjs"]
```

Con otro detector, lo equivalente.

## 9. El plan del H0

Si falta alguna pieza marcada «H0» en §3, el montaje deja un plan escrito con `superpowers:writing-plans` en
`docs/superpowers/plans/<fecha de date>-h0-cuadrilla.md` (o la carpeta de planes que ya use el proyecto). Una tarea
por pieza que falte, con su área:
1. Check único que encadena lint, typecheck, tests, `node .coordinacion/scripts/evidence-check.mjs`,
   `node .coordinacion/scripts/skip-check.mjs` y, si hay UI web, `npx impeccable detect <dirs>`; al terminar,
   `commands.check` apunta a él. Con las plantillas `repeat` que falten y `retries: 0` en Playwright y en Vitest (un
   reintento esconde un intermitente: `skip-check` lo rechaza, también por prueba o por `describe`).
2. Lint de deprecados del stack.
3. Control de dependencias.
4. e2e con su comando, y `commands.e2e` y `e2eTriggers` actualizados. `commands.e2e` prueba el build de producción,
   no el servidor de desarrollo.
5. Stress con su comando, y `commands.stress` actualizado. Si el stress deja los fallos en ficheros, que los vuelque
   a su salida: `run.mjs` identifica las pruebas que fallan por lo que lee ahí.
El H0 se ejecuta con el flujo normal de cuadrilla (`/cuadrilla:siguiente`). En `estado.md`, H0 queda «No empezado» y
«Por dónde continuar» apunta a él.

## 10. Modo actualización

Cuando ya existe `.coordinacion/cuadrilla.json`:
1. Compara `cuadrillaVersion` con la versión de `plugin.json` y las guardas con las del plugin:
   `diff -r -x '*.test.mjs' -x preflight.mjs ${CLAUDE_PLUGIN_ROOT}/scripts .coordinacion/scripts` (así sale también
   cualquier guarda nueva que aún no esté copiada).
2. Pasa `node .coordinacion/scripts/evidence-check.mjs`: falla si `cuadrilla.json` no es válido o si hay un `DONE`
   o `CERRADO` sin evidencia; cualquiera de las dos cosas entra en el informe.
3. Repite el diagnóstico completo (§1-§6) sobre lo que hay ahora: plantillas nuevas que falten, incongruencias
   nuevas, piezas del H0 que ya existen y siguen a `null` en `cuadrilla.json`, y claves de `cuadrilla.json` que la
   versión nueva añade y faltan (p. ej. `baseBranch` y `keepBranches`, y `closing`, `repeat`, `tests` y `heartbeat`,
   que se fijan como en §8; un `cuadrilla.json` sin ellas sigue siendo válido, con los valores por defecto).
4. Informe con el mismo formato, más una sección «Versiones» (plugin, proyecto, scripts que cambian). Se para y
   espera el visto bueno igual que en el montaje.
5. **Aplicar**, tras el visto bueno, en el worktree y la rama `chore/cuadrilla-update` (desde la rama por defecto, como
   el montaje): se vuelven a copiar las guardas que cambian (todos los `.mjs` de `${CLAUDE_PLUGIN_ROOT}/scripts/` salvo
   `preflight.mjs` y los `*.test.mjs`, y `lib/` sin tests), se sube `cuadrillaVersion`, se fijan las claves nuevas de
   `cuadrilla.json` (§8), se añaden solo las secciones de plantilla que falten sin reescribir lo que hay, se añade, si
   falta, lo del párrafo «Detector de exports o ficheros sin uso» de §8, con su matiz sobre `entry` (copiar guardas
   nuevas puede romper el detector igual), y se escribe un plan de H0 solo para las piezas que sigan faltando. Commit
   `chore: update cuadrilla to <versión>`, sin atribución a IA; merge `--no-ff` solo con el visto bueno del propietario.
   Lo que describe las guardas es de cuadrilla, no del proyecto, y se **reemplaza** por lo de la plantilla: el bloque
   «Guardas de cuadrilla» de `AGENTS.md` y, en `.coordinacion/README.md`, las filas de `estado.md`, `evidencias/` y
   `cuadrilla.json`, la regla 7 y la tabla de guardas. Lo propio del proyecto en esos ficheros no se toca; sin esto, un
   proyecto con scripts nuevos se quedaría con la documentación vieja. La actualización puede tocar ficheros de la raíz
   (`AGENTS.md`), que cuentan como código: se hace con un hito abierto. Si no lo hay y el último cierre ya es estricto
   (el proyecto ya usa `open-milestone`), el jefe abre el siguiente con `node .coordinacion/scripts/open-milestone.mjs
   --milestone <H#>` antes de mergearla.
6. **Tras el merge de la actualización**, si hay un hito en curso, el jefe lo abre con `open-milestone` (un proyecto
   que viene de 0.2.x aún no tiene esa línea; hasta que exista, las reglas estrictas no rigen). Los cierres
   anteriores a la primera línea `ABIERTO` o `REABIERTO` son de antes de 0.3.0: no se les aplican la regla de código
   posterior ni la de rojos, y no quedan en rojo. Reabrir uno que tenga código posterior (`reopen-milestone`) es una
   decisión del proyecto, no de la actualización.

## 10 bis. Adopción: `.coordinacion/` sin `cuadrilla.json`

El proyecto ya trabaja con su propio cerebro compartido (p. ej. uno anterior a cuadrilla). Se **integra, nunca se
pisa**:
- Cada fichero de `.coordinacion/` que exista se conserva y se completa con las secciones de la plantilla que le
  falten; la propuesta fichero a fichero dice qué sección se añade a cuál. Lo que el proyecto tenga y la plantilla
  no (otros ficheros, scripts propios, guardas equivalentes) se queda; si una guarda propia duplica a una de
  cuadrilla, el informe propone cuál queda y la otra se retira en el H0, no en el montaje.
- Líneas `DONE` o `CERRADO` anteriores sin evidencia de cuadrilla: el marcador `<!-- evidencia obligatoria desde
  aquí -->` se pone **debajo** de ellas, para que queden como histórico y `evidence-check` no las mire. El informe
  lo dice.
- `AGENTS.md` y `PRODUCT.md` (y `DESIGN.md`) que existan se completan sin pisar; solo se crean si faltan.
- Áreas y comandos se toman de los que el proyecto ya use, si los tiene.
