# Guardas de cierre con memoria (cuadrilla 0.3.0): plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Lo ejecuta un coordinador, tarea a tarea, con un implementador y un revisor independiente por tarea (sección
> «Ejecución»). Los implementadores no deciden: ante un hueco o una incoherencia con el código, paran y escalan.

**Goal:** Que un `CERRADO` de cuadrilla signifique «estable y sin cambios desde que se comprobó»: memoria
acumulativa de ejecuciones, repetición de lo que falló, vuelta atrás por script, `evidence-check` estricto, cierre
solo en la rama base y sin variables que recorten las pruebas, lista esperada de pruebas saltadas sin `.only`, y
plazo y latido en toda espera.

**Architecture:** Scripts Node sin dependencias en `scripts/`, que `/cuadrilla:init` copia a
`.coordinacion/scripts/` de cada proyecto. La memoria vive fuera del árbol versionado, en
`<git common dir>/cuadrilla/` (compartida por todos los worktrees). Todo lo ajustable va en `cuadrilla.json` con
valores por defecto que no rompen un proyecto 0.2.1. Las reglas de proceso, en las references.

**Tech Stack:** Node ≥ 22 (`node:test`, `node:child_process`, `node:crypto`, `node:fs`), git, y para los avisos
`hc` 0.1.21, `herdr` o el Agent tool según el modo.

**Spec:** `docs/superpowers/specs/2026-11-16-cuadrilla-design.md` (§10 guardas, §11 modos). Origen del alcance:
la auditoría de H2C de Tavertti (repo de Tavertti, `.coordinacion/auditorias/2026-11-12-h2c.md`, hallazgo A1 y
§5, guardas 1–4) y el borrador de H2D (repo de Tavertti, rama `docs/h2d-plan`,
`docs/superpowers/plans/2026-11-17-h2d-cierre-con-memoria.md`), con lo medido allí.

## Global Constraints

- Node ≥ 22, cero dependencias, ESM `.mjs`; tests con `node --test`; salida 0 bien, 1 comprobación fallida, 2 uso
  o estado incorrecto (`AGENTS.md`).
- Antes de cada commit: `npm test` (hoy 105 pruebas en verde) y `claude plugin validate ./ --strict`
  («✔ Validation passed»).
- Contenido en español con ortografía completa; identificadores, claves JSON, nombres de fichero y comandos en
  inglés y sin tildes.
- Commits en inglés, Conventional Commits, **sin ninguna línea de atribución a IA**.
- Ningún `rm -rf` con variables; rutas literales. Horas reales: `stamp()` de `lib/evidence.mjs` en las líneas de
  estado; `new Date().toISOString()` en la memoria.
- Cada `SKILL.md` por debajo de 200 líneas (hoy `skills/cuadrilla/SKILL.md` tiene 180). Rutas del plugin con
  `${CLAUDE_PLUGIN_ROOT}` o `${CLAUDE_SKILL_DIR}`, nunca absolutas.
- Nada específico de un proyecto en el núcleo (scripts, skills, references, plantillas); un ejemplo va marcado como
  ejemplo. Lo de Tavertti va solo en la sección final de este plan.
- Compatibilidad: un `cuadrilla.json` 0.2.1 sin las claves nuevas sigue siendo válido (se rellenan los valores por
  defecto); el campo `version` del esquema sigue en `1`.
- Las guardas no borran nada salvo sus temporales, no hacen push y no escriben fuera del repo salvo en
  `<git common dir>/cuadrilla/`.
- Los tests no tocan la memoria real: cada uno trabaja en repos git temporales (`fs.mkdtempSync` en
  `os.tmpdir()`), con el mismo `gitEnv` que `scripts/close-milestone.test.mjs`, y copian a
  `.coordinacion/scripts/` todos los `.mjs` de `scripts/` y `scripts/lib/` salvo los `*.test.mjs` (los helpers de
  copia de hoy, con listas fijas, pasan a esa regla en la primera tarea que toque cada fichero de pruebas).

## Review Focus

1. **Una línea de `runs.jsonl` rota** (un corte a mitad de escritura, dos worktrees escribiendo a la vez): se
   ignora, se cuenta y ningún script se cae. Prueba en C1 (`appendRun and readRuns round-trip and skip a corrupted line`).
2. **Una ejecución interrumpida** (Ctrl-C, `hc kill`, plazo vencido del propio comando por señal) no cuenta ni
   como verde ni como rojo. Prueba en C1 (`does not record a run stopped by a signal`).
3. **Cambios sin commitear, incluidos ficheros nuevos sin `git add`**: la ejecución se registra marcada `dirty` y
   no cuenta para nada. Prueba en C1 (`workingState marks dirty only for code paths, including untracked files`).
4. **Una repetición que no ejecuta ninguna prueba** (prueba renombrada: Go `[no tests to run]`, Playwright
   `No tests found`) es un fallo, no 50 verdes. Prueba en C3 (`a run that executes no tests is a failure`).
5. **Variables que recortan las pruebas** pasadas como `make close-milestone X=…` (viajan en `MAKEFLAGS`) o en
   `.env`: el cierre las rechaza o las neutraliza. Prueba en C6 (`refuses forbidden variables from the
   environment and from env files, and drops MAKEFLAGS`).

## Decisiones de diseño (cerradas)

1. **Memoria.** `<git common dir>/cuadrilla/runs.jsonl`, una línea JSON por registro, solo añadir. Logs de cada
   ejecución en rojo en `<git common dir>/cuadrilla/logs/<id>.log`. Estado del latido en
   `<git common dir>/cuadrilla/heartbeat.json`. Fuera del árbol: versionarla ensuciaría el árbol en cada check.
2. **Qué es «el código».** `codeHash(sha)` = sha256 de `git ls-tree -z <sha>` sin las entradas de primer nivel
   `.coordinacion` y `docs`; es la misma frontera que ya usa `evidence-check` («código fuera de `.coordinacion/` y
   `docs/`»), así un commit solo de documentación no reinicia la cuenta. `dirty` = algún cambio (también sin
   seguimiento) en una ruta de código.
3. **Quién registra.** Solo `run.mjs check|e2e|stress` (ejecuta `commands.<kind>` de `cuadrilla.json`), `task-done`
   (su e2e), `close-milestone` (sus comandos) y `repeat.mjs`. No se acepta un comando arbitrario como «check»: así
   un `true` no suma verdes. Las comprobaciones completas se lanzan siempre con `run.mjs` (regla en references).
4. **Verdes.** Cuenta cada `check` en verde (1) y cada `stress` en verde (`closing.stressSuites`, las suites que
   ejecuta una vez `commands.stress`), sobre el mismo `code` y sin `dirty`. El cierre exige
   `closing.minGreenRuns` (30). Si `commands.stress` es `null`, el mínimo no se exige y el cierre queda
   «pendiente de H0: stress» como hoy.
5. **Rojos.** Un rojo sin explicar sobre el código del cierre impide cerrar: o fue del entorno y se explica
   (`runs.mjs explain`), o es un intermitente (gravedad media como mínimo) y se corrige, con código nuevo. Un rojo
   sobre código anterior, desde la apertura del hito, queda resuelto si está explicado o si **cada** prueba que
   falló tiene una repetición en verde de `closing.repeatTimes` (50) veces sobre el código del cierre, posterior al
   rojo. Un rojo sin pruebas identificadas solo se resuelve explicándolo.
6. **Identificadores de prueba** (los saca `parseFailures` de la salida; los campos nunca llevan `:`):
   `go:<paquete>:<Test>` (o `go:<paquete>:` si no se sabe la prueba), `js:<paquete-del-runner>:<fichero>` (Vitest
   o Jest; el paquete es el prefijo `<paquete>:<tarea>:` de turbo y similares, vacío si no lo hay),
   `node:<fichero>` (node:test) y `playwright:<paquete>:<proyecto>:<fichero>:<línea>`. Formatos comprobados el
   2026-11-17: Go 1.27 (`--- FAIL: X`, `FAIL\t<paquete>`, `panic: test timed out` con `running tests:`), Vitest
   5.1 vía turbo (` FAIL  src/x.test.ts > a > b`), node:test en Node 24 (`test at <fichero>:<l>:<c>`) y Node 22
   (TAP con `location: '<ruta absoluta>:<l>:<c>'`), Playwright 1.65 `list` (`✘  3 [mobile] › e2e/a.spec.ts:84:1 › t`).
7. **Repetición** por plantillas de `cuadrilla.json` (`repeat.go|js|node|playwright`) con marcadores `{pkg}`,
   `{test}`, `{file}`, `{project}`, `{line}` y `{times}`. Con `{times}`, la orden se lanza una vez (el runner
   repite); sin él, el script la lanza N veces y para en el primer fallo. Los valores sustituidos deben cumplir
   `^[A-Za-z0-9@._/-]+$` (sin comillas que escapar). Sin plantilla, `--command "<orden>"` a mano.
8. **Líneas `ABIERTO` y `REABIERTO`**, escritas solo por `open-milestone` y `reopen-milestone`, con evidencia
   (`<H#>-ABIERTO-<sha7>.json`, `<H#>-REABIERTO-<sha7>.json`) y commit propio (`docs: record <h#> open|reopen`)
   con un único padre, como `DONE`. Un `CERRADO` es **vigente** si no hay después un `REABIERTO` del mismo hito.
9. **Código posterior al cierre.** Para cada `CERRADO` vigente que esté **después de la primera línea `ABIERTO` o
   `REABIERTO`** del fichero, no puede entrar código entre su `sha` y el commit de la siguiente línea `ABIERTO`
   (o `HEAD`). Los `CERRADO` anteriores a esa primera línea son de antes de 0.3.0: no se les aplica (un proyecto
   que actualiza a mitad de hito no queda en rojo). Reabrir un cierre antiguo es una decisión explícita del
   proyecto (`reopen-milestone`).
10. **Vuelta atrás.** Si cae un rojo con pruebas identificadas sobre el código de un `CERRADO` vigente,
    `evidence-check` (y con él el check del proyecto) falla hasta que se reabre el hito o se explica el rojo.
11. **`close-milestone`** exige el hito abierto (`ABIERTO` o `REABIERTO`), la rama `baseBranch`, ninguna variable
    de `closing.forbiddenEnv` en el entorno ni en `closing.envFiles`, y cero rojos sin explicar sobre el código.
    Lanza sus comandos sin `MAKEFLAGS`, `MFLAGS`, `MAKEOVERRIDES` ni `MAKELEVEL` (las variables de la línea de
    órdenes de `make` viajan ahí a los `make` hijos; comprobado con GNU Make 3.81). Escribe la evidencia v2 con
    memoria, variables y versiones.
12. **Saltos y `.only`.** Escaneo estático de los ficheros de prueba (`git ls-files -co --exclude-standard`):
    cualquier `.only` falla; los saltos por fichero se comparan con `tests.expectedSkips`. La prohibición en la
    configuración de cada runner (Playwright `forbidOnly`, Vitest `allowOnly: false`) es del proyecto.
13. **Latido.** `heartbeat.mjs` lista cada `heartbeat.everyMinutes` (10) las ramas fuera de `baseBranch` y
    `keepBranches` sin merge (o mergeadas con un worktree vivo) cuya última actividad (commit o reflog) tiene más de
    `heartbeat.staleMinutes` (20), y avisa por `hc send`, `herdr agent prompt` o saliendo con 1 (modo subagentes);
    no repite la misma rama y commit antes de `heartbeat.repeatMinutes` (30). Toda espera lleva plazo de
    `heartbeat.staleMinutes` minutos.

## Mapa de ficheros

| Fichero | Tarea | Responsabilidad |
|---|---|---|
| `scripts/lib/runs.mjs` (nuevo) | C1 | Memoria: rutas, `codeHash`, estado del árbol, leer y añadir, `parseFailures`, ejecutar y registrar, recuentos |
| `scripts/run.mjs` (nuevo) | C1 | `run.mjs check|e2e|stress`: ejecuta `commands.<kind>` y lo registra |
| `scripts/runs.mjs` (nuevo) | C1 | `runs.mjs status` y `runs.mjs explain` |
| `scripts/lib/config.mjs` | C1, C5, C7 | Claves `closing`, `repeat` (C1), `tests` (C5), `heartbeat` (C7) con valores por defecto |
| `scripts/lib/evidence.mjs` | C1, C2, C4, C6 | `isCodePath`, `parsePorcelain` (C1); tipos de línea nuevos y entradas (C2); `touchesE2E` (C4); reglas v2 (C6) |
| `scripts/lib/status-commit.mjs` (nuevo) | C2 | Comprobaciones de árbol principal, rama y limpieza; escribir línea y evidencia en un commit |
| `scripts/lib/closes.mjs` (nuevo) | C2, C4 | Cierres vigentes, código posterior al cierre (C2), rojos sobre un cierre (C4) |
| `scripts/open-milestone.mjs`, `scripts/reopen-milestone.mjs` (nuevos) | C2 | Líneas `ABIERTO` y `REABIERTO` |
| `scripts/repeat.mjs` (nuevo) | C3 | Repetir una prueba N veces o las pendientes de un hito |
| `scripts/evidence-check.mjs` | C2, C4 | Tipos nuevos (C2); reglas estrictas (C4) |
| `scripts/skip-check.mjs` (nuevo) | C5 | Saltos y `.only` |
| `scripts/close-milestone.mjs` | C6 | Cierre endurecido y evidencia v2 |
| `scripts/task-done.mjs` | C1, C4 | Registra su e2e (C1); `touchesE2E` pasa a `lib/evidence.mjs` (C4) |
| `scripts/heartbeat.mjs` (nuevo) | C7 | Latido |
| `skills/cuadrilla/SKILL.md`, `references/{flujo-hito,modo-hc,modo-herdr,modo-subagentes,contexto-y-tokens,revision}.md`, `agents/{jefe,coordinador,implementador}.md`, spec | C8 | Reglas de proceso |
| `skills/init/SKILL.md`, `references/{diagnostico,coordinacion}.md`, `templates/coordinacion/*`, `README.md`, `.claude-plugin/plugin.json` | C9 | Instalación, actualización, configuración y versión 0.3.0 |
| `docs/superpowers/plans/2026-11-17-closing-guards.md` | C10 | Se borra al terminar |

Cada script nuevo lleva su `*.test.mjs` al lado; `npm test` los recoge (`scripts/**/*.test.mjs`).

---

### Task C1: Memoria de ejecuciones (`lib/runs.mjs`, `run.mjs`, `runs.mjs`)

Implementador: sonnet `high`. Revisor: opus `xhigh` (fija el patrón que heredan todas las guardas).

**Files:**
- Create: `scripts/lib/runs.mjs`, `scripts/lib/runs.test.mjs`, `scripts/run.mjs`, `scripts/run.test.mjs`,
  `scripts/runs.mjs`, `scripts/runs.test.mjs`
- Modify: `scripts/lib/config.mjs`, `scripts/lib/config.test.mjs`, `scripts/lib/evidence.mjs`,
  `scripts/lib/evidence.test.mjs`, `scripts/evidence-check.mjs`, `scripts/task-done.mjs`, `scripts/task-done.test.mjs`

**Interfaces:**
- Consumes: `loadConfig(repoRoot)` (`lib/config.mjs`).
- Produces (`lib/evidence.mjs`): `export const CODE_EXEMPT = ['.coordinacion/', 'docs/']`;
  `export function isCodePath(p: string): boolean`; `export function parsePorcelain(output: string): string[]`
  (movida tal cual desde `evidence-check.mjs`, que la reexporta con `export { parsePorcelain } from './lib/evidence.mjs'`
  y usa `isCodePath` en lugar de su filtro en línea).
- Produces (`lib/runs.mjs`):
  - `export const RESULT_KINDS = ['check', 'e2e', 'stress', 'repeat']`
  - `export function runsDir(cwd = process.cwd()): string` → `path.join(path.resolve(cwd, <git rev-parse --git-common-dir>), 'cuadrilla')`
  - `export function runsFile(cwd): string` → `path.join(runsDir(cwd), 'runs.jsonl')`
  - `export function codeHash(sha: string, cwd): string` (decisión 2; 64 hex)
  - `export function workingState(cwd): { sha, code, branch: string|null, dirty: boolean }`
    (`branch` = `git symbolic-ref --quiet --short HEAD` o `null`; `dirty` con `git status --porcelain -z --untracked-files=all` y `isCodePath`)
  - `export function newRunId(): string` → `` `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}` ``
  - `export function appendRun(file: string, record: object): object` → crea el directorio, añade
    `{ v: 1, id: record.id ?? newRunId(), at: record.at ?? new Date().toISOString(), ...record }` como **una** sola
    llamada `fs.appendFileSync(file, JSON.stringify(r) + '\n')`, y devuelve el registro guardado
  - `export function readRuns(file: string): { records: object[], invalid: number }` (fichero ausente → `{ records: [], invalid: 0 }`)
  - `export function parseFailures(output: string, root: string): string[]` (decisión 6; sin colores ANSI; únicos y ordenados)
  - `export function runShell(command: string, { cwd, env = process.env, echo = true }): Promise<{ exitCode: number, signal: string|null, seconds: number, output: string }>`
    (`spawn('sh', ['-c', command])`, stdin heredado, stdout y stderr copiados a la salida si `echo` y al búfer;
    reenvía al hijo `SIGINT` y `SIGTERM` que reciba el proceso)
  - `export async function runAndRecord({ kind, command, cwd, env, root }): Promise<{ exitCode, seconds, output, record: object|null }>`
    (ver paso 3)
  - `export function explanationOf(records, runId): string|null`
  - `export function greenCount(records, code, stressSuites): number`
  - `export function unexplainedReds(records, code): object[]`
  - `export function unresolvedReds(records, { code, since: Date, repeatTimes }): { run: object, missing: string[], noIds: boolean }[]`
  - `export function pendingIds(records, opts): string[]`
- Produces (`lib/config.mjs`): `loadConfig` devuelve además `closing` y `repeat` completos (valores por defecto en el paso 3).

Registro de una ejecución: `{ v, id, at, kind, command, sha, code, branch, dirty, ok, exitCode, seconds, failures }`
(más `target`, `times` y `passes` en `repeat`, C3). Nota de explicación: `{ v, id, at, kind: 'note', run, reason, sha, code, branch }`.

- [ ] **Step 1: Tests de `lib/runs.mjs` que fallan** (`scripts/lib/runs.test.mjs`)

```js
test('parseFailures reads Go failures with their package, ignoring subtests', () => {
  const out = ['@x/api:test: --- FAIL: TestBad (0.00s)', '@x/api:test:     --- FAIL: TestBad/sub (0.00s)',
    '@x/api:test: FAIL', '@x/api:test: FAIL\texample.com/m/a\t0.331s'].join('\n')
  assert.deepEqual(parseFailures(out, '/r'), ['go:example.com/m/a:TestBad'])
})
test('parseFailures reads the running tests of a Go timeout', () => {
  const out = 'panic: test timed out after 1s\n\trunning tests:\n\t\tTestSlow (1s)\n\ngoroutine 22 [running]:\nFAIL\texample.com/m/b\t1.2s'
  assert.deepEqual(parseFailures(out, '/r'), ['go:example.com/m/b:TestSlow'])
})
test('parseFailures falls back to the Go package when no test is named', () => {
  assert.deepEqual(parseFailures('FAIL\texample.com/m/c [build failed]', '/r'), ['go:example.com/m/c:'])
})
test('parseFailures reads Vitest and Jest file failures, with and without a runner prefix and colours', () => {
  const out = ['@x/web:test:  FAIL  src/a.test.tsx > grupo > caso', 'FAIL src/b.spec.ts',
    '@x/ui:test: \u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m src/c.test.ts\u001b[2m > \u001b[22mx'].join('\n')
  assert.deepEqual(parseFailures(out, '/r'), ['js::src/b.spec.ts', 'js:@x/ui:src/c.test.ts', 'js:@x/web:src/a.test.tsx'])
})
test('parseFailures reads node:test failures in spec and TAP form', () => {
  const out = "test at scripts/x.test.mjs:4:1\n  location: '/r/scripts/y.test.mjs:4:1'"
  assert.deepEqual(parseFailures(out, '/r'), ['node:scripts/x.test.mjs', 'node:scripts/y.test.mjs'])
})
test('parseFailures reads Playwright failures', () => {
  const out = '@x/web:e2e:   ✘   3 [mobile] › e2e/a11y.spec.ts:84:1 › la marca aplicada (3.9s)'
  assert.deepEqual(parseFailures(out, '/r'), ['playwright:@x/web:mobile:e2e/a11y.spec.ts:84'])
})
test('parseFailures of passing output is empty', () => {
  assert.deepEqual(parseFailures('ok  \texample.com/m/a\t0.1s\n ✓ src/a.test.ts (3 tests)\n  36 passed (2.0m)', '/r'), [])
})
```

Y, sobre un repo temporal (`git init`, commits con `gitEnv`):
- `codeHash ignores .coordinacion and docs but not other files`: el hash no cambia tras un commit que solo toca
  `docs/x.md` y `.coordinacion/estado.md`; cambia tras un commit que toca `src/a.js` o `README.md`.
- `workingState marks dirty only for code paths, including untracked files`: con `docs/x.md` modificado,
  `dirty === false`; con `src/new.js` sin `git add`, `dirty === true`; `branch === 'main'`; en `HEAD` desacoplado,
  `branch === null`.
- `appendRun and readRuns round-trip and skip a corrupted line`: dos `appendRun`, una línea `{"v":1,` escrita a mano
  entre medias → `records.length === 2`, `invalid === 1`, cada registro con `v === 1`, `id` y `at`.
- `greenCount weighs stress by stressSuites and ignores dirty runs, other code and reds`: registros check verde
  (C), stress verde (C), stress verde `dirty` (C), check verde (D), check rojo (C), e2e verde (C) →
  `greenCount(records, 'C', 10) === 11`.
- `unexplainedReds skips explained and dirty runs`: un rojo explicado con una nota y uno `dirty` no salen; uno sin
  nota sí.
- `unresolvedReds requires a later green repeat of every failure on the closing code`: rojo R (código X, `at`
  T1 posterior a `since`, `failures: ['a', 'b']`); repetición verde de `a` (50 veces, código C, T2) → `missing ['b']`;
  añadir repetición de `b` con `times: 49` → sigue `['b']`; de `b` con 50 sobre el código X → sigue `['b']`; de `b`
  con 50 sobre C pero anterior a T1 → sigue `['b']`; de `b` con 50 sobre C en T3 → R resuelto (no sale). Un rojo
  anterior a `since`, uno explicado y uno sobre el propio código C no salen; un rojo sin `failures` sale con
  `noIds: true`.
- `pendingIds returns the unique missing ids, sorted`.

- [ ] **Step 2: Ejecutarlos y ver que fallan**

Run: `node --test scripts/lib/runs.test.mjs`
Expected: FAIL (`Cannot find module './runs.mjs'`).

- [ ] **Step 3: Implementar `lib/runs.mjs`, las claves de configuración y los movimientos de `lib/evidence.mjs`**

- `parseFailures`: quitar ANSI (`/\u001b\[[0-9;]*m/g`); por línea, quitar un prefijo `^([^\s:]+):([\w-]+): ?` y
  guardarlo como paquete del runner. Go: líneas `--- FAIL: (\S+) \(` **sin sangría** acumulan pruebas; las
  líneas `^\t\t(\w+) \(` que siguen a `running tests:` (tras `panic: test timed out`) también, hasta la primera
  línea vacía; `^FAIL\t(\S+)` emite
  `go:<paquete>:<prueba>` por cada acumulada (o `go:<paquete>:` si no hay ninguna) y vacía la lista. JS:
  `^\s*FAIL\s+(\S+\.(?:test|spec)\.[cm]?[jt]sx?)(?:\s|$)`. node: `^test at (\S+?):\d+:\d+$` y
  `^\s*location: '(.+?):\d+:\d+'$` (ruta absoluta → `path.relative(root, …)`). Playwright:
  `✘\s+\d+\s+\[([^\]\s]+)\]\s+›\s+(\S+?):(\d+):\d+\s+›`. Un identificador con `:` en un campo se descarta.
- `runAndRecord`: `workingState(cwd)` antes de lanzar; `runShell`; si el hijo acabó por señal (`signal !== null`)
  o con 129, 130 o 143, **no registra** y devuelve `record: null`; si no, registro con `ok = exitCode === 0`,
  `failures = ok ? [] : parseFailures(output, root)`; si es rojo, escribe la salida en
  `path.join(runsDir(cwd), 'logs', id + '.log')`; `appendRun(runsFile(cwd), …)`.
- `lib/config.mjs`, valores por defecto (un objeto parcial se completa clave a clave):
  `closing: { minGreenRuns: 30, stressSuites: 1, repeatTimes: 50, forbiddenEnv: [], recordEnv: [], envFiles: ['.env'], versions: { node: 'node --version', git: 'git --version' } }`
  y `repeat: { go: null, js: null, node: null, playwright: null }`. Validación (mensaje
  `` `${CONFIG_FILE} no válido: …` `` como hoy): enteros ≥ 1 en `minGreenRuns`, `stressSuites` y `repeatTimes`;
  `forbiddenEnv` y `recordEnv`, listas de `^[A-Za-z_][A-Za-z0-9_]*$`; `envFiles`, rutas relativas sin `..` ni `/`
  inicial; `versions`, objeto de `^[a-z0-9-]+$` → cadena no vacía; `repeat`, solo las claves `go`, `js`, `node` y
  `playwright`, cada una `null` o cadena no vacía.

- [ ] **Step 4: Tests de `run.mjs`, `runs.mjs`, `config` y `task-done`**

`scripts/run.test.mjs` (repo temporal con los scripts copiados a `.coordinacion/scripts/` y `lib/`):
- `records a green check with sha, code, branch and no failures`: `commands.check = 'echo ok'` → `status 0`;
  `.git/cuadrilla/runs.jsonl` con un registro `kind 'check'`, `ok true`, `branch 'main'`, `dirty false`,
  `failures []`, `command 'echo ok'`.
- `records a red e2e with its failures, keeps its log and exits with the command's code`:
  `commands.e2e = "printf '  ✘   1 [desktop] › e2e/x.spec.ts:3:1 › t\\n'; exit 3"` → `status 3`;
  `failures ['playwright::desktop:e2e/x.spec.ts:3']`; existe `.git/cuadrilla/logs/<id>.log`; stdout contiene la ruta.
- `refuses an unknown kind and a null command with exit code 2`: `run.mjs build` → 2; `run.mjs stress` con
  `stress: null` → 2 y stderr `/pendiente de H0/`; nada registrado.
- `does not record a run stopped by a signal`: `commands.check = 'kill -TERM $$'` → `status 143`; sin registros.
- `records runs of a secondary worktree in the shared memory`: `git worktree add -b feat/x <ruta> main`;
  `run.mjs check` allí → el registro está en el `runs.jsonl` del repo principal con `branch 'feat/x'`.

`scripts/runs.test.mjs`:
- `status prints the green count and the unexplained reds of the current code`: con un check verde y un e2e rojo
  registrados sobre el `HEAD` → stdout con `/verdes sobre este código: 1/` y el `id` del rojo.
- `explain notes a red run and refuses greens, unknown ids, repeated notes and short reasons`: explicar el rojo con
  `--reason 'Docker estaba parado'` → `status 0` y una nota `kind 'note'`; repetirlo → 2; un verde → 2; un id que no
  existe → 2; `--reason 'x'` (menos de 10 caracteres sin espacios iniciales ni finales) → 2.

`scripts/lib/evidence.test.mjs`: `isCodePath treats .coordinacion and docs as non-code` (`docs/a.md` y
`.coordinacion/estado.md` → `false`; `README.md`, `src/a.js` y `docsx/a.md` → `true`).

`scripts/lib/config.test.mjs`: `loadConfig fills closing and repeat defaults` (el `valid` de hoy devuelve los
valores por defecto de arriba); `loadConfig merges a partial closing` (`closing: { minGreenRuns: 5 }` conserva el
resto); `loadConfig rejects invalid closing and repeat values` (`minGreenRuns: 0`, `forbiddenEnv: ['A-B']`,
`envFiles: ['../x']`, `versions: { Node: 'x' }`, `repeat: { py: 'x' }` → cada uno lanza `/no válido/`).

`scripts/task-done.test.mjs`: `a triggered e2e is recorded in the run memory` (con `commands.e2e = 'echo ok'` y un
trigger tocado, tras `task-done` hay un registro `kind 'e2e'` con el `sha` del merge).

- [ ] **Step 5: Implementar `run.mjs`, `runs.mjs` y el registro en `task-done`**

- `run.mjs`: uso `uso: run.mjs check|e2e|stress`; tipo desconocido o `commands.<kind> === null` → 2; ejecuta en
  `git rev-parse --show-toplevel` con `runAndRecord`; imprime al final
  `` `run: ${kind} ${ok ? 'en verde' : 'en ROJO'} (id ${id})` `` y, si es rojo, `` `log: ${ruta}` ``; sale con el
  código del comando.
- `runs.mjs status`: imprime
  `` `código: ${sha7} (${code.slice(0, 8)})${dirty ? ', con cambios sin commitear' : ''}` ``,
  `` `verdes sobre este código: ${n} (check ×1, stress ×${stressSuites}; el cierre pide ${minGreenRuns})` ``,
  `` `rojos sin explicar sobre este código: ${k}` `` con una línea por rojo (`id`, `kind`, `at`, `failures`, log) y
  las 10 últimas ejecuciones; si `invalid > 0`, un aviso en stderr. Sale con 0.
- `runs.mjs explain --run <id> --reason <texto>`: el `id` existe, es de `RESULT_KINDS`, `ok === false`, no tiene
  nota, y `reason.trim().length >= 10`; si no, 2. Añade la nota con `workingState`. Imprime
  `` `explicado: ${id}` ``.
- `task-done.mjs`: el e2e disparado pasa por `runAndRecord({ kind: 'e2e', … })` en lugar de su `runShell` propio
  (que se borra); el resto, igual.

- [ ] **Step 6: Verificar**

Run: `npm test && claude plugin validate ./ --strict`
Expected: todas las pruebas en verde (`ℹ fail 0`) y `✔ Validation passed`.

- [ ] **Step 7: Commit**

```bash
git add scripts/lib/runs.mjs scripts/lib/runs.test.mjs scripts/run.mjs scripts/run.test.mjs scripts/runs.mjs scripts/runs.test.mjs scripts/lib/config.mjs scripts/lib/config.test.mjs scripts/lib/evidence.mjs scripts/lib/evidence.test.mjs scripts/evidence-check.mjs scripts/task-done.mjs scripts/task-done.test.mjs
git commit -m "feat: record every check, e2e and stress run in a shared run memory"
```

---

### Task C2: Apertura y reapertura de hitos

Implementador: sonnet `high`. Revisor: opus `xhigh` (cambia qué líneas de estado son válidas).

**Files:**
- Create: `scripts/lib/status-commit.mjs`, `scripts/lib/closes.mjs`, `scripts/lib/closes.test.mjs`,
  `scripts/open-milestone.mjs`, `scripts/open-milestone.test.mjs`, `scripts/reopen-milestone.mjs`,
  `scripts/reopen-milestone.test.mjs`
- Modify: `scripts/lib/evidence.mjs`, `scripts/lib/evidence.test.mjs`, `scripts/evidence-check.mjs`,
  `scripts/evidence-check.test.mjs`

**Interfaces:**
- Consumes: C1 (`readRuns`, `runsFile`, `codeHash`, `unexplainedReds`, `isCodePath`).
- Produces (`lib/evidence.mjs`):
  - `statusLineRegex(areas)`: `kind` pasa a `DONE|CERRADO|ABIERTO|REABIERTO`; la anotación de pendientes sigue solo
    tras `CERRADO`. `isStatusCandidate` acepta las cuatro palabras.
  - `evidencePath(label, kind, sha7)`: `ABIERTO` → `.coordinacion/evidencias/<label>-ABIERTO-<sha7>.json`;
    `REABIERTO` → `.coordinacion/evidencias/<label>-REABIERTO-<sha7>.json`; el resto, igual.
  - `COMMIT_SUBJECT.open = id => 'docs: record ' + id.toLowerCase() + ' open'`;
    `COMMIT_SUBJECT.reopen = id => 'docs: record ' + id.toLowerCase() + ' reopen'`;
    `export function commitSubject(label, kind): string` (los cuatro casos).
  - `checkEvidence`: `DONE` solo con etiqueta de tarea y los otros tres solo con etiqueta de hito (si no:
    `tipo de línea incompatible con la etiqueta`); `ABIERTO` exige `evidence.kind === 'open'`; `REABIERTO` exige
    `kind === 'reopen'`, `closedSha` de 40 hex, `codePaths` y `redRuns` listas, y al menos un elemento entre las
    dos (si no: `reapertura sin motivo`).
  - `export function statusEntries(lines, areas): { index, line, label, kind, at, sha }[]` (solo líneas bien formadas, en orden).
  - `export function milestoneState(entries, milestone): 'ABIERTO'|'REABIERTO'|'CERRADO'|null` (la última de las tres para ese hito).
  - `export function openingEntry(entries, milestone): object|null` (la última `ABIERTO`/`REABIERTO` del hito si su estado es abierto).
- Produces (`lib/closes.mjs`):
  - `export function vigentCloses(entries): { entry, nextOpen: object|null, strict: boolean }[]` (decisiones 8 y 9:
    `strict` si hay una primera línea `ABIERTO`/`REABIERTO` y el `CERRADO` va después).
  - `export function codeAfterCloseProblems({ entries, readEvidence, lineCommit, codePathsBetween }): string[]`
    (para cada cierre vigente y `strict`: `codePathsBetween(evidence.sha, nextOpen ? (lineCommit(nextOpen.line) ?? 'HEAD') : 'HEAD')`;
    si no está vacío, un problema con la línea, hasta 10 rutas, «y N más» y la orden
    `node .coordinacion/scripts/reopen-milestone.mjs --milestone <H#>`).
- Produces (`lib/status-commit.mjs`):
  - `export function git(...args): string` (salida recortada), `export function fail(code, message): never`
  - `export function mainTreeTop(name): string` (sale con 2 si no es el árbol principal)
  - `export function requireClean(name): void`, `export function requireBaseBranch(config, name): void` (2 si la rama no es `baseBranch`)
  - `export function readEntries(top, config): object[]` (líneas de `estado.md` bajo el marcador → `statusEntries`)
  - `export function lineCommit(line): string|null` (el `lineCommit` de hoy de `evidence-check.mjs`:
    `git log --format=%H -S <línea> -- .coordinacion/estado.md`, el más antiguo; `evidence-check.mjs` pasa a usar este)
  - `export function readEvidenceOf(top, entry): object|null`
  - `export function writeStatusCommit({ top, config, line, evidenceFile, evidence, subject }): void`
    (`checkEvidence` → si hay problemas, sale con 1 sin escribir; `insertStatusLine`; crea la carpeta; escribe;
    `git add`; `git commit -m subject -- estado evidencia`)

- [ ] **Step 1: Tests que fallan**

`scripts/lib/evidence.test.mjs`: `statusLineRegex accepts ABIERTO and REABIERTO for milestones only with CERRADO
annotations` (`H2 ABIERTO 2026-11-17 10:00 abcdef1` y `H2 REABIERTO …` valen; `H2 ABIERTO (pendiente de H0: e2e) …`
no); `checkEvidence rejects a DONE with a milestone label and an ABIERTO with a task label`; `checkEvidence checks
open and reopen evidence` (reapertura sin `codePaths` ni `redRuns` → `/sin motivo/`); `evidencePath names the new
kinds`; `commitSubject covers the four kinds`; `milestoneState and openingEntry follow the last line of the milestone`.

`scripts/lib/closes.test.mjs`: `vigentCloses drops a close reopened later and marks strict only after the first
opening line`; `codeAfterCloseProblems flags code up to HEAD or up to the next ABIERTO, and ignores
.coordinacion and docs` (con `codePathsBetween` falso que devuelve `['src/a.js']` o `['docs/x.md']`).

`scripts/open-milestone.test.mjs` (repos temporales):
- `rejects a bad milestone, a secondary worktree, a dirty tree and a branch other than baseBranch with exit code 2`.
- `opens a milestone with its line, evidence and commit`: `H1 ABIERTO <AAAA-MM-DD HH:MM> <sha7>` en `estado.md`,
  `.coordinacion/evidencias/H1-ABIERTO-<sha7>.json` con `kind 'open'`, asunto `docs: record h1 open`, árbol limpio
  y `evidence-check.mjs` sale con 0.
- `refuses an open milestone and a closed one with exit code 2`: abrir dos veces → 2; un hito con `CERRADO` → 2 y
  stderr `/reopen-milestone/`.
- `refuses with 1 when a strict close has code after it`: abrir H1, cerrar H1 (`close-milestone`, `check: 'true'`),
  commit de `src/a.js`, abrir H2 → 1 y stderr `/reopen-milestone\.mjs --milestone H1/`; con solo `docs/x.md`
  cambiado → 0.
- `a close written before the first opening line does not block`: el test escribe un cierre como los de 0.2.1
  (línea `H1 CERRADO …` con `insertStatusLine`, evidencia sin `v` y commit con `COMMIT_SUBJECT.milestone('H1')`,
  sin ninguna línea `ABIERTO` antes; no usa `close-milestone`, que desde C6 exige el hito abierto), commit de
  `src/a.js`, abrir H2 → 0.

`scripts/reopen-milestone.test.mjs`:
- `refuses a milestone that is not closed with exit code 2`.
- `reopens a close with code after it`: abrir, cerrar, commit de `src/a.js` → `reopen-milestone` 0; línea
  `H1 REABIERTO …`; evidencia con `codePaths ['src/a.js']`, `closedSha` del cierre y `redRuns []`; asunto
  `docs: record h1 reopen`; `evidence-check` en verde.
- `reopens a close with an unexplained red on its code`: tras cerrar, escribir con `appendRun` en
  `.git/cuadrilla/runs.jsonl` un rojo con `code = codeHash(<sha del cierre>)` y `failures ['node:t.test.mjs']` →
  0 y `redRuns[0].id` es el del rojo.
- `refuses with 1 when there is nothing to reopen`, también si el único rojo está explicado.

`scripts/evidence-check.test.mjs`: `checks the script commit of ABIERTO and REABIERTO lines` (asunto
`docs: record h2c open`, ficheros `estado.md` y su evidencia, un único padre igual a `evidence.sha`).

- [ ] **Step 2: Ver que fallan**

Run: `npm test`
Expected: FAIL en las pruebas nuevas.

- [ ] **Step 3: Implementar**

- `open-milestone.mjs --milestone <H#>`: hito `^H\d+[A-Z]?$`; `mainTreeTop`, `requireClean`, `requireBaseBranch`;
  estado `ABIERTO`/`REABIERTO` → 2 (`ya está abierto`); `CERRADO` → 2 (`está cerrado; para volver a trabajar en él:
  reopen-milestone`); `codeAfterCloseProblems` con `lineCommit` (de `lib/status-commit.mjs`) y
  `codePathsBetween = (a, b) => git diff --name-only a b` filtrado por `isCodePath` → si hay problemas, 1 sin escribir; evidencia `{ kind: 'open', milestone, sha: HEAD, recordedAt, offset }`;
  `writeStatusCommit` con `COMMIT_SUBJECT.open`. Imprime `` `open-milestone: ${line} (${evidenceFile})` ``.
- `reopen-milestone.mjs --milestone <H#>`: mismas comprobaciones; estado distinto de `CERRADO` → 2; `closedSha` =
  `sha` de la evidencia del último `CERRADO`; `codePaths` = rutas de código entre `closedSha` y `HEAD`;
  `redRuns` = `unexplainedReds(readRuns(runsFile()).records, codeHash(closedSha))` como `{ id, kind, at, failures }`;
  sin ninguno de los dos → 1 (`nada que reabrir`); evidencia `{ kind: 'reopen', milestone, sha: HEAD, closedSha,
  recordedAt, offset, codePaths, redRuns }`; `writeStatusCommit` con `COMMIT_SUBJECT.reopen`.
- `evidence-check.mjs`: `commitProblems` usa `commitSubject(label, kind)` y exige el único padre `evidence.sha`
  también para `ABIERTO` y `REABIERTO`.

- [ ] **Step 4: Verificar**

Run: `npm test && claude plugin validate ./ --strict`
Expected: `ℹ fail 0` y `✔ Validation passed`.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib scripts/open-milestone.mjs scripts/open-milestone.test.mjs scripts/reopen-milestone.mjs scripts/reopen-milestone.test.mjs scripts/evidence-check.mjs scripts/evidence-check.test.mjs
git commit -m "feat: open and reopen milestones by script with their own evidence"
```

---

### Task C3: Repetir lo que falló (`repeat.mjs`)

Implementador: sonnet `high`. Revisor: sonnet `high`.

**Files:**
- Create: `scripts/repeat.mjs`, `scripts/repeat.test.mjs`

**Interfaces:**
- Consumes: C1 (`appendRun`, `runShell`, `workingState`, `readRuns`, `runsFile`, `pendingIds`, `unresolvedReds`),
  C2 (`readEntries`, `openingEntry`, `readEvidenceOf`), `instant` (`lib/evidence.mjs`). `repeat` corre en
  cualquier worktree (no exige el árbol principal).
- Produces:
  - `export const SAFE_VALUE = /^[A-Za-z0-9@._\/-]+$/`
  - `export const NO_TESTS = /no tests to run|No tests found|No test files found/i`
  - `export function parseId(id: string): { runner: 'go'|'js'|'node'|'playwright', fields: object }`
    (`go` → `{ pkg, test }`; `js` → `{ pkg, file }`; `node` → `{ file }`; `playwright` → `{ pkg, project, file, line }`; otro → lanza)
  - `export function repeatCommand(id: string, template: string, times: number): { command: string, loops: number }`
  - `export async function repeatOnce({ id, command, loops, times, cwd }): Promise<object>` (devuelve el registro guardado)
  - `export function openingInstant(top, config, milestone): Date|null`

- [ ] **Step 1: Tests que fallan** (`scripts/repeat.test.mjs`)

```js
test('repeatCommand lets the runner repeat when the template has {times}', () => {
  assert.deepEqual(repeatCommand('go:example.com/m/a:TestBad', "go test -count={times} -run '^{test}$' {pkg}", 50),
    { command: "go test -count=50 -run '^TestBad$' example.com/m/a", loops: 1 })
})
test('repeatCommand loops when the template has no {times}', () => {
  assert.deepEqual(repeatCommand('js:@x/web:src/a.test.tsx', 'pnpm --filter {pkg} exec vitest run {file}', 50),
    { command: 'pnpm --filter @x/web exec vitest run src/a.test.tsx', loops: 50 })
})
test('repeatCommand refuses unsafe values, a Go id without test, an empty {pkg} and unknown placeholders', () => {
  assert.throws(() => repeatCommand('node:scripts/a b.test.mjs', 'node --test {file}', 3), /no seguro/)
  assert.throws(() => repeatCommand('go:example.com/m/c:', "go test -run '^{test}$' {pkg}", 3), /sin prueba/)
  assert.throws(() => repeatCommand('js::src/a.test.ts', 'pnpm --filter {pkg} exec vitest run {file}', 3), /paquete/)
  assert.throws(() => repeatCommand('node:a.test.mjs', 'node --test {fichero}', 3), /marcador/)
})
```

Y sobre repos temporales (`cuadrilla.json` con `repeat.node = 'true {file}'` y `closing.repeatTimes = 3`):
- `--id with a template passes N times and records a green repeat`: `repeat.mjs --id node:t.test.mjs` → 0; registro
  `kind 'repeat'`, `target 'node:t.test.mjs'`, `times 3`, `passes 3`, `ok true`, `failures []`.
- `stops at the first failure and records the id as failure`: `--id custom:flag --command "test ! -f <tmp>/flag && touch <tmp>/flag" --times 5`
  (con `<tmp>` un directorio de `os.tmpdir()` del test) → 1; `passes 1`, `ok false`, `failures ['custom:flag']`.
- `a run that executes no tests is a failure`: `--id custom:none --command "echo 'ok  \texample.com/m/a\t0.1s [no tests to run]'" --times 2`
  → 1, `passes 0`.
- `refuses a dirty tree, and an id without template or --command, with exit code 2`.
- `--pending --milestone repeats the missing ids since the opening and --list only lists them`: abrir H1 (C2),
  escribir un rojo (código distinto del actual, posterior a la apertura) con `failures ['node:t.test.mjs']` y otro
  sin `failures`; `--pending --milestone H1 --list` → 0, stdout con `node:t.test.mjs` y el `id` del rojo sin
  pruebas («explícalo») y ningún registro nuevo; `--pending --milestone H1` → 1 (queda el rojo sin pruebas) y un
  registro `repeat` en verde de `node:t.test.mjs`; tras explicar el rojo sin pruebas, `--pending --milestone H1` → 0.
- `--pending refuses a milestone that is not open with exit code 2`.

- [ ] **Step 2: Ver que fallan**

Run: `node --test scripts/repeat.test.mjs`
Expected: FAIL (`Cannot find module './repeat.mjs'`).

- [ ] **Step 3: Implementar `repeat.mjs`**

Uso: `repeat.mjs --id <id> [--times <n>] [--command "<orden>"]` y `repeat.mjs --pending --milestone <H#> [--list]`.
- `--times` por defecto `config.closing.repeatTimes`; entero ≥ 1.
- `--id` con `--command`: el id solo debe cumplir `^[A-Za-z0-9@._/:-]+$`; la orden se usa tal cual (`{times}` se
  sustituye si aparece y entonces `loops = 1`). Sin `--command`: plantilla `config.repeat[runner]`; `null` → 2
  (`sin plantilla repeat.<runner> en cuadrilla.json: usa --command`).
- Árbol con cambios de código (`workingState(cwd).dirty`) → 2 (`la repetición no contaría con cambios sin commitear`).
- Ejecuta con `runShell(command, { cwd: top })` `loops` veces; una vuelta falla si `exitCode !== 0` o su salida
  cumple `NO_TESTS`; para en la primera que falla. `passes` = vueltas en verde (con `loops === 1`, `times` o 0).
- Registra `{ kind: 'repeat', command, target: id, times, passes, ok, exitCode, seconds, failures: ok ? [] : [id], ...workingState }`
  (rojo: log como en C1). Una vuelta parada por señal no registra nada y sale con su código.
- `--pending`: `openingInstant` (instante de la evidencia de `openingEntry`, con `instant(recordedAt, offset)`);
  `null` → 2 (`<H#> no está abierto`). `unresolvedReds(records, { code, since, repeatTimes })`: imprime los ids
  pendientes y los rojos sin pruebas (`` `${id} (${kind}, ${at}): sin pruebas identificadas; explícalo con runs.mjs explain` ``);
  con `--list` termina con 0; si no, repite cada id con su plantilla (sin plantilla: lo imprime con la orden
  `repeat.mjs --id <id> --command "<orden>"` y cuenta como pendiente) y sale con 0 solo si no queda nada pendiente.

- [ ] **Step 4: Verificar**

Run: `npm test && claude plugin validate ./ --strict`
Expected: `ℹ fail 0` y `✔ Validation passed`.

- [ ] **Step 5: Commit**

```bash
git add scripts/repeat.mjs scripts/repeat.test.mjs
git commit -m "feat: repeat failed tests by template and track what a milestone still owes"
```

---

### Task C4: `evidence-check` estricto

Implementador: sonnet `high`. Revisor: opus `xhigh` (una regla mal puesta apaga la guarda o deja la rama base en rojo).

**Files:**
- Modify: `scripts/evidence-check.mjs`, `scripts/evidence-check.test.mjs`, `scripts/lib/closes.mjs`,
  `scripts/lib/closes.test.mjs`, `scripts/lib/evidence.mjs`, `scripts/task-done.mjs`

**Interfaces:**
- Consumes: C1 (`readRuns`, `runsFile`, `codeHash`, `unexplainedReds`), C2 (`statusEntries`, `vigentCloses`, `codeAfterCloseProblems`).
- Produces:
  - `lib/evidence.mjs`: `export function touchesE2E(paths, triggers): boolean` (movida desde `task-done.mjs`, que la
    reexporta con `export { touchesE2E } from './lib/evidence.mjs'`).
  - `lib/closes.mjs`: `export function redRunProblems({ entries, readEvidence, codeOf, records }): string[]`
    (decisión 10: para cada cierre vigente, `unexplainedReds(records, codeOf(evidence.sha))` con `failures.length > 0`).
  - `evidence-check.mjs`: `validate({ config, lines, readEvidence, lineCommit, commitInfo, changedPaths, dirtyPaths,
    evidenceFiles, addedEvidenceFiles, contentAtAdd, readRaw, codeOf, records })`; `linesAfterMarker` lanza también si
    el marcador aparece más de una vez (`el marcador aparece N veces`).

- [ ] **Step 1: Tests que fallan** (`scripts/evidence-check.test.mjs`, con dependencias falsas; el `run()` de hoy recibe
  las nuevas con valores por defecto coherentes: `evidenceFiles` = las de las líneas, `addedEvidenceFiles` = igual,
  `contentAtAdd = f => readRaw(f)`, `records = []`)

- `rejects evidence without a line`: un JSON en `evidenceFiles` que ninguna línea nombra → error
  `/evidencia sin línea/`.
- `rejects deleted evidence`: un fichero en `addedEvidenceFiles` que no está en `evidenceFiles` → `/evidencia borrada/`.
- `rejects evidence modified after its commit`: `readRaw` distinto de `contentAtAdd` → `/modificada/`;
  `contentAtAdd` nulo (aún sin commit) → sin error.
- `rejects a marker that appears twice` (`linesAfterMarker` lanza `/2 veces/`).
- `recomputes screens from the merge`: `DONE` con `screens: false` cuyo merge toca un trigger → `/screens/`; con
  `screens: true` → sin error de screens.
- `rejects code after a strict vigent close and accepts a reopen or the next opening` (cuatro casos con
  `changedPaths` falso: código hasta `HEAD` → error con `/reopen-milestone/`; solo `docs/` → nada; un `REABIERTO`
  posterior → nada; código antes del siguiente `ABIERTO` → error; un cierre anterior a la primera apertura → nada).
- `rejects an unexplained red with failures on a vigent close`: `records` con un rojo de `code` igual a
  `codeOf(sha del cierre)` y `failures ['go:a:T']` → error con `/reopen-milestone/` y `/runs\.mjs explain/`; explicado
  → nada; sin `failures` → nada; cierre reabierto → nada.

`scripts/lib/closes.test.mjs`: `redRunProblems lists the red runs of each vigent close`.

Prueba de punta a punta en un repo temporal (`scripts/evidence-check.test.mjs`):
`end to end: a code commit after a close turns the check red until the milestone is reopened` — abrir H1, cerrar
H1 (`close-milestone` con `check: 'true'`), commit de `src/a.js` → `evidence-check.mjs` sale con 1 y stderr
`/reopen-milestone/`; `reopen-milestone --milestone H1` → `evidence-check` sale con 0.

- [ ] **Step 2: Ver que fallan**

Run: `node --test scripts/evidence-check.test.mjs scripts/lib/closes.test.mjs`
Expected: FAIL en las pruebas nuevas.

- [ ] **Step 3: Implementar**

En `validate`, tras las comprobaciones por línea de hoy:
1. Cada fichero de `evidenceFiles` debe ser la evidencia (`evidencePath`) de alguna línea bien formada →
   `` `evidencia sin línea: ${f} (¿línea borrada o movida encima del marcador?)` ``.
2. Cada fichero de `addedEvidenceFiles` que no esté en `evidenceFiles` → `` `evidencia borrada: ${f}` ``.
3. Cada fichero con `contentAtAdd(f) !== null` y `readRaw(f) !== contentAtAdd(f)` →
   `` `evidencia modificada después de su commit: ${f}` ``.
4. En cada `DONE` con commit: `touchesE2E(changedPaths(commitInfo(evidence.sha).parents[0], evidence.sha), config.e2eTriggers)`
   distinto de `evidence.screens` → `` `screens de la evidencia (${evidence.screens}) no coincide con el merge (${recalculado})` ``.
5. `codeAfterCloseProblems` con `codePathsBetween = (a, b) => changedPaths(a, b).filter(isCodePath)`.
6. `redRunProblems` con `codeOf` y `records`.

En `main`: `evidenceFiles` = `git ls-files -co --exclude-standard -- .coordinacion/evidencias` acabados en `.json`;
`addedEvidenceFiles` = `git log --diff-filter=A --name-only --format= -- .coordinacion/evidencias` (únicos, `.json`);
`contentAtAdd(f)` = `git show <c>:<f>` con `c = git log --diff-filter=A --format=%H -1 -- <f>` (`null` si no hay
commit); `readRaw` = lectura del disco; `codeOf = sha => codeHash(sha)`; `records = readRuns(runsFile()).records`.

- [ ] **Step 4: Verificar**

Run: `npm test && claude plugin validate ./ --strict`
Expected: `ℹ fail 0` y `✔ Validation passed`.

- [ ] **Step 5: Commit**

```bash
git add scripts/evidence-check.mjs scripts/evidence-check.test.mjs scripts/lib/closes.mjs scripts/lib/closes.test.mjs scripts/lib/evidence.mjs scripts/task-done.mjs
git commit -m "feat: make evidence-check reject code and red runs after a close and edited or orphan evidence"
```

---

### Task C5: Pruebas saltadas y `.only` (`skip-check.mjs`)

Implementador: sonnet `high`. Revisor: sonnet `high`.

**Files:**
- Create: `scripts/skip-check.mjs`, `scripts/skip-check.test.mjs`
- Modify: `scripts/lib/config.mjs`, `scripts/lib/config.test.mjs`

**Interfaces:**
- Produces:
  - `lib/config.mjs`: `tests: { expectedSkips: {} }` por defecto; `expectedSkips` es un objeto ruta relativa →
    entero ≥ 1.
  - `export function testKind(file: string): 'js'|'go'|null` (`.go` → `go`; `/\.(?:test|spec)\.[cm]?[jt]sx?$/` o
    `/(^|\/)__tests__\/.+\.[cm]?[jt]sx?$/` → `js`; lo que esté bajo `.coordinacion/scripts/` → `null`)
  - `export function scanText(text: string, kind: 'js'|'go'): { skips: number, only: number }`
  - `export function compareSkips(found: Record<string, number>, expected: Record<string, number>): string[]`

Patrones (`g`): JS saltos `/\.\s*(?:skip|skipIf|runIf|todo|fixme)\s*\(/`, `/\bx(?:it|test|describe)\s*\(/`,
`/[{,]\s*(?:skip|todo)\s*:/`; JS `.only` `/\.\s*only\s*\(/`, `/\bf(?:it|describe)\s*\(/`, `/[{,]\s*only\s*:/`;
Go saltos `/\.Skip(?:f|Now)?\s*\(/`.

- [ ] **Step 1: Tests que fallan**

```js
test('scanText counts every JS skip form and every only form', () => {
  const text = "it.skip('a')\ntest.fixme(c, 'b')\nxdescribe('c')\ntest('d', { skip: true }, f)\ndescribe.only('e')\nfit('f')\ntest('g', { only: true })"
  assert.deepEqual(scanText(text, 'js'), { skips: 4, only: 3 })
})
test('scanText counts Go skips', () => {
  assert.deepEqual(scanText('t.Skip("x")\nt.Skipf("%s", m)\ntb.SkipNow()', 'go'), { skips: 3, only: 0 })
})
test('testKind classifies test files and ignores the copied guards', () => {
  assert.equal(testKind('apps/web/e2e/a.spec.ts'), 'js')
  assert.equal(testKind('src/__tests__/b.tsx'), 'js')
  assert.equal(testKind('internal/x/helpers.go'), 'go')
  assert.equal(testKind('src/a.ts'), null)
  assert.equal(testKind('.coordinacion/scripts/lib/runs.mjs'), null)
})
test('compareSkips reports new, missing and changed counts', () => {
  assert.equal(compareSkips({ 'a.test.js': 2, 'b.test.js': 1 }, { 'a.test.js': 1, 'c.test.js': 1 }).length, 3)
  assert.deepEqual(compareSkips({ 'a.test.js': 1 }, { 'a.test.js': 1 }), [])
})
```

Y en repos temporales: `fails on an unexpected skip and passes once it is listed` (`a.test.js` con `it.skip(` →
1 con `/a\.test\.js/`; con `tests.expectedSkips: { "a.test.js": 1 }` → 0 y stdout `/saltos: 1 en 1 fichero/`);
`fails on any only even if listed` (`describe.only(` → 1 y `/\.only/`); `--print prints the current map as JSON`
(stdout `JSON.parse` → `{ "a.test.js": 1 }`, sale con 0); `counts untracked test files too`.
`scripts/lib/config.test.mjs`: `loadConfig defaults tests.expectedSkips and rejects a non-positive count`.

- [ ] **Step 2: Ver que fallan**

Run: `node --test scripts/skip-check.test.mjs`
Expected: FAIL (`Cannot find module './skip-check.mjs'`).

- [ ] **Step 3: Implementar `skip-check.mjs`**

Uso: `skip-check.mjs [--print]`. Ficheros: `git ls-files -co --exclude-standard` desde la raíz, con `testKind`
distinto de `null`. Cualquier `.only` → una línea `` `${f}: ${n} .only (prohibido)` `` por fichero y salida 1.
Sin `--print`: `compareSkips` → una línea por diferencia
(`` `${f}: ${encontrados} saltos, se esperaban ${esperados}` ``) y salida 1, con la pista
«si el salto es intencionado, actualiza tests.expectedSkips de .coordinacion/cuadrilla.json en el mismo commit»;
si todo cuadra, `` `saltos: ${total} en ${ficheros} fichero(s), como se esperaba` `` y 0. Con `--print`, el mapa
actual ordenado por ruta como JSON con dos espacios, y 0 salvo `.only`.

- [ ] **Step 4: Verificar**

Run: `npm test && claude plugin validate ./ --strict`
Expected: `ℹ fail 0` y `✔ Validation passed`.

- [ ] **Step 5: Commit**

```bash
git add scripts/skip-check.mjs scripts/skip-check.test.mjs scripts/lib/config.mjs scripts/lib/config.test.mjs
git commit -m "feat: reject .only and unexpected skipped tests"
```

---

### Task C6: `close-milestone` endurecido y evidencia v2

Implementador: sonnet `high`. Revisor: opus `xhigh` (es la guarda que firma el cierre).

**Files:**
- Modify: `scripts/close-milestone.mjs`, `scripts/close-milestone.test.mjs`, `scripts/lib/evidence.mjs`,
  `scripts/lib/evidence.test.mjs`, `scripts/evidence-check.test.mjs`

**Interfaces:**
- Consumes: C1 (`runAndRecord`, `readRuns`, `runsFile`, `codeHash`, `greenCount`, `unexplainedReds`,
  `unresolvedReds`, `pendingIds`, `explanationOf`), C2 (`mainTreeTop`, `requireClean`, `requireBaseBranch`,
  `readEntries`, `milestoneState`, `writeStatusCommit`, `commitSubject`), C3 (`repeatCommand`, `repeatOnce`,
  `openingInstant`), C5 (`skip-check.mjs` como paso, lanzado con `process.execPath`).
- Produces:
  - `export const STRIPPED_ENV = ['MAKEFLAGS', 'MFLAGS', 'MAKEOVERRIDES', 'MAKELEVEL']`
  - `export function envFileKeys(text: string): string[]` (`/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm`)
  - `export function forbiddenEnvProblems({ forbidden, env, envFiles: { file, text }[] }): string[]`
  - `export function stressRunsNeeded({ greens, minGreenRuns, stressSuites }): number` → `Math.max(1, Math.ceil(Math.max(0, minGreenRuns - greens) / stressSuites))`
  - Evidencia v2 de un `CERRADO`: `{ v: 2, kind: 'milestone', milestone, sha, code, branch, recordedAt, offset,
    check: { exitCode, seconds, runId }, e2e: { exitCode, seconds, runId, …recuentos de Playwright } | { pending: 'H0' },
    stress: { exitCode: 0, seconds, runs, runIds } | { pending: 'H0' },
    runs: { green, minGreen, explained: [{ id, kind, at, reason }], repeats: [{ id, runId, times, passes }] },
    env: { <recordEnv>: valor }, envFileKeys: { <fichero>: [nombres] }, versions: { <nombre>: salida } }`
  - `checkEvidence` (v2): si `evidence.v === 2` y el stress no está pendiente, `runs.green >= runs.minGreen`; cada
    repetición con `passes === times` y `times >= 1`; `branch` es `config.baseBranch`. La evidencia sin `v` sigue con
    las reglas de hoy.

- [ ] **Step 1: Tests que fallan** (en `scripts/close-milestone.test.mjs`; un helper `open(dir, 'H1')` que lanza
  `open-milestone.mjs`; las pruebas en verde de hoy abren antes el hito)

- `refuses a branch other than baseBranch with exit code 2`: repo con `baseBranch: 'main'`, H1 abierto y el árbol
  principal en la rama `other` (`git checkout -b other`) → 2 y stderr `/main/`.
- `refuses a milestone that is not open`: sin abrir → 2 y stderr `/open-milestone/`; ya cerrado → 2.
- `refuses forbidden variables from the environment and from env files, and drops MAKEFLAGS`:
  `closing.forbiddenEnv: ['E2E_ARGS']`; con `E2E_ARGS=x` en el entorno → 2; con `.env` que contiene `E2E_ARGS=` → 2
  (`.env` en `.gitignore` del repo temporal); con `MAKEFLAGS=' -- X=1'` en el entorno y
  `commands.check = 'test -z "$MAKEFLAGS"'` → 0.
- `refuses with 1 an unexplained red on the closing code before running anything`: rojo escrito con `appendRun`
  sobre `codeHash(HEAD)` → 1, stderr con su `id`, y la memoria no tiene registros nuevos.
- `runs stress until the minimum of green runs`: `closing: { minGreenRuns: 5, stressSuites: 2 }`,
  `check: 'true'`, `stress: 'true'` → 0; dos registros `stress`; evidencia `stress.runs === 2`, `runs.green === 5`,
  `runs.minGreen === 5`; la línea no lleva anotación.
- `with stress null it does not ask for green runs and the line says so`: evidencia `stress: { pending: 'H0' }`,
  `runs.green === 1`; línea `/CERRADO \(pendiente de H0: e2e, stress\)/`.
- `repeats the failed ids still owed since the opening and records them`: tras abrir, rojo sobre un código
  anterior (commit intermedio de `src/a.js`) con `failures ['node:t.test.mjs']`; `repeat.node = 'true {file}'`,
  `closing.repeatTimes: 3` → 0; evidencia `runs.repeats` `[{ id: 'node:t.test.mjs', times: 3, passes: 3, runId }]`.
- `stops with 1 when an owed id has no template, printing the manual command`.
- `records env values, env file keys without values and versions`: `recordEnv: ['CHECK_DEADLINE']`,
  `CHECK_DEADLINE=900` en el entorno, `.env` con `SECRET=abc`, `versions: { node: 'node --version' }` → evidencia
  `env.CHECK_DEADLINE === '900'`, `envFileKeys['.env']` incluye `'SECRET'` y el JSON no contiene `abc`,
  `versions.node` empieza por `v`.
- `closes again a reopened milestone and evidence-check stays green`: abrir, cerrar, código, `reopen-milestone`,
  `close-milestone` → 0; dos líneas `H1 CERRADO`; `evidence-check` 0.

`scripts/lib/evidence.test.mjs`: `checkEvidence applies the v2 rules only to v2 evidence` (v2 con
`runs.green 4 < minGreen 5` → problema; con una repetición `passes 2 de 3` → problema; v1 sin `runs` → sin problema).

- [ ] **Step 2: Ver que fallan**

Run: `node --test scripts/close-milestone.test.mjs scripts/lib/evidence.test.mjs`
Expected: FAIL en las pruebas nuevas.

- [ ] **Step 3: Implementar el orden del cierre** (se para en el primer fallo y no escribe nada)

1. Hito válido; configuración; `mainTreeTop`; `requireBaseBranch`; `requireClean`; `estado.md` existe.
2. `milestoneState`: `ABIERTO` o `REABIERTO`; si no, 2 (`abre el hito con open-milestone` o `ya está cerrado`).
3. `forbiddenEnvProblems` (entorno y cada fichero de `closing.envFiles` que exista) → 2 con la lista.
4. `sha`, `code`; `unexplainedReds` sobre `code` → 1 con cada rojo y las dos salidas posibles («si fue del
   entorno: runs.mjs explain; si es una prueba, es un intermitente de gravedad media: corrígelo»).
5. `env` de los comandos = `process.env` sin `STRIPPED_ENV`.
6. `clean-check` y `skip-check` (pasos con `process.execPath`).
7. `check` con `runAndRecord`; `e2e` (o pendiente); `stress` `stressRunsNeeded(...)` veces con `greens` leído
   tras el check (o pendiente). Un rojo → 1.
8. `unresolvedReds(records, { code, since: openingInstant(...), repeatTimes })` (con o sin stress): rojos sin
   pruebas → 1 (explícalos); cada id de `pendingIds` con plantilla → `repeatOnce` (un rojo → 1); sin plantilla → 1
   con la orden manual.
9. Releer la memoria: `greenCount >= closing.minGreenRuns` (solo con stress), `unexplainedReds` vacío,
   `unresolvedReds` vacío; si no, 1.
10. `HEAD` sin mover y árbol limpio (como hoy).
11. Evidencia v2: `explained` = rojos explicados sobre `code` con su nota; `repeats` = registros `repeat` en verde
    sobre `code` posteriores a la apertura; `versions` ejecuta cada orden con `sh -c` (primera línea recortada;
    `no disponible` si falla); `envFileKeys` solo con nombres.
12. Línea `CERRADO` (con anotación de pendientes como hoy) y `writeStatusCommit` con `COMMIT_SUBJECT.milestone`.

Comentario de cabecera del script al día (pasos y códigos de salida).

- [ ] **Step 4: Verificar**

Run: `npm test && claude plugin validate ./ --strict`
Expected: `ℹ fail 0` y `✔ Validation passed`.

- [ ] **Step 5: Commit**

```bash
git add scripts/close-milestone.mjs scripts/close-milestone.test.mjs scripts/lib/evidence.mjs scripts/lib/evidence.test.mjs scripts/evidence-check.test.mjs
git commit -m "feat: close a milestone only on an open milestone, with green-run memory, repeats and recorded environment"
```

---

### Task C7: Latido (`heartbeat.mjs`)

Implementador: sonnet `high`. Revisor: sonnet `high`.

**Files:**
- Create: `scripts/heartbeat.mjs`, `scripts/heartbeat.test.mjs`
- Modify: `scripts/lib/config.mjs`, `scripts/lib/config.test.mjs`

**Interfaces:**
- Consumes: `isKept` (`scripts/clean-check.mjs`), `runsDir` (C1), `loadConfig`.
- Produces:
  - `lib/config.mjs`: `heartbeat: { everyMinutes: 10, staleMinutes: 20, repeatMinutes: 30 }` por defecto (enteros ≥ 1).
  - `export function listBranches(cwd, config): { name, sha, lastActivity: number, merged: boolean, worktree: boolean }[]`
    (`git for-each-ref --format=%(refname:lstrip=2)%09%(objectname)%09%(committerdate:unix) refs/heads`, sin
    `baseBranch` ni `keepBranches`; reflog `git reflog show --date=unix --format=%gd -n 1 refs/heads/<rama>` →
    `<rama>@{<unix>}`; `lastActivity` = el mayor en ms; `merged` con `git merge-base --is-ancestor <sha> <baseBranch>`;
    `worktree` con `git worktree list --porcelain`)
  - `export function staleBranches(branches, { now, staleMs }): object[]` (sin merge, o mergeadas con worktree, y
    `now - lastActivity >= staleMs`)
  - `export function dueBranches(stale, { notified: Record<string, number>, now, repeatMs }): object[]` (clave `<rama>@<sha>`)
  - `export function heartbeatMessage(due, now): string` →
    `` `LATIDO: ${rama} sin actividad desde hace ${min} min (${merged ? 'mergeada con worktree vivo' : 'sin merge'})` ``
    con `min = Math.floor((now - lastActivity) / 60_000)`, unidas con `; `. Los envíos van con `execFileSync`
    (argumentos sueltos, sin shell): `['send', t, mensaje]` para `hc` y `['agent', 'prompt', agente, mensaje]` para `herdr`.

- [ ] **Step 1: Tests que fallan**

Puras: `staleBranches keeps unmerged and merged-with-worktree branches past the threshold`;
`dueBranches skips a branch and commit notified less than repeatMinutes ago`; `heartbeatMessage lists every
branch with its minutes and state`.

Repo temporal con un `hc` falso al principio del `PATH` (un `sh` que añade `"$@"` a un fichero) y la rama
`feat/x` con un commit de hace 30 min (`GIT_COMMITTER_DATE` y `GIT_AUTHOR_DATE` =
`new Date(Date.now() - 30 * 60_000).toISOString()` al crear la rama y al commitear: el reflog toma esa misma fecha,
comprobado con git 2.54):
- `--once --hc coord sends one message for the stale branch`: el fichero contiene
  `send coord LATIDO: feat/x sin actividad desde hace 30 min (sin merge)`; sale con 0.
- `does not repeat the same branch and commit before repeatMinutes`: segundo `--once` → ningún envío nuevo
  (estado en `.git/cuadrilla/heartbeat.json`).
- `ignores keepBranches and merged branches without worktree, and reports merged ones with a worktree`.
- `--exit-on-stale --once exits 1 with the message, and 0 when nothing is stale`.
- `keeps going when hc fails`: `hc` falso que sale con 3 → stderr `/hc send falló/` y sale con 0 en `--once`.
- `refuses no transport and unknown options with exit code 2`.
`scripts/lib/config.test.mjs`: `loadConfig defaults heartbeat and rejects a zero interval`.

- [ ] **Step 2: Ver que fallan**

Run: `node --test scripts/heartbeat.test.mjs`
Expected: FAIL (`Cannot find module './heartbeat.mjs'`).

- [ ] **Step 3: Implementar `heartbeat.mjs`**

Uso: `heartbeat.mjs (--hc <terminal> | --herdr <agente> | --exit-on-stale)... [--once]` (las tres repetibles o
combinables; al menos una). Cada pasada: `listBranches` → `staleBranches` → `dueBranches` con el estado de
`path.join(runsDir(), 'heartbeat.json')` → si hay algo: por cada `--hc`, `hc send <t> <mensaje>`; por cada
`--herdr`, `herdr agent prompt <agente> <mensaje>` (sintaxis de la skill `herdr`); con `--exit-on-stale`, imprime
el mensaje y sale con 1. Un envío que falla se dice en stderr (`` `hc send falló (${código}): …` ``) y no para el
bucle. Guarda en el estado la hora de cada aviso enviado. Sin `--once`, repite cada `heartbeat.everyMinutes`
(`setTimeout` encadenado; `SIGTERM` y `SIGINT` salen con 0).

- [ ] **Step 4: Verificar**

Run: `npm test && claude plugin validate ./ --strict`
Expected: `ℹ fail 0` y `✔ Validation passed`.

- [ ] **Step 5: Commit**

```bash
git add scripts/heartbeat.mjs scripts/heartbeat.test.mjs scripts/lib/config.mjs scripts/lib/config.test.mjs
git commit -m "feat: add a token-free heartbeat that reports stalled task branches"
```

---

### Task C8: Reglas de proceso en la skill, los modos, los agentes y la spec

Implementador: sonnet `high`. Revisor: sonnet `medium` (`cuadrilla:revisor-docs`), que además comprueba cada orden
citada contra `--help` (`hc` 0.1.21) y contra los scripts de C1–C7.

**Files:**
- Modify: `skills/cuadrilla/SKILL.md`, `skills/cuadrilla/references/flujo-hito.md`,
  `skills/cuadrilla/references/modo-hc.md`, `skills/cuadrilla/references/modo-herdr.md`,
  `skills/cuadrilla/references/modo-subagentes.md`, `skills/cuadrilla/references/contexto-y-tokens.md`,
  `skills/cuadrilla/references/revision.md`, `agents/jefe.md`, `agents/coordinador.md`, `agents/implementador.md`,
  `docs/superpowers/specs/2026-11-16-cuadrilla-design.md`

Lo que debe quedar escrito (la redacción es del implementador, con el estilo de cada fichero):

- [ ] **Step 1: `flujo-hito.md`**
  - §2.7: tras commitear los planes y antes de lanzar coordinadores, el jefe ejecuta en el árbol principal
    `node .coordinacion/scripts/open-milestone.mjs --milestone <H#>` y lanza el latido (cómo, en el fichero de modo).
  - §3.4 y §3.6: el check se lanza con `node .coordinacion/scripts/run.mjs check` (ejecuta `commands.check` y lo
    registra). Un rojo no se «arregla» relanzando: si al repetir pasa, el rojo sigue en la memoria y es un
    intermitente (gravedad media): hotfix con su causa, o explicación si fue del entorno.
  - §5.3: `close-milestone` exige el hito abierto, la rama base, ninguna variable de `closing.forbiddenEnv` y cero
    rojos sin explicar; corre clean-check, skip-check, check, e2e, stress hasta `closing.minGreenRuns` y las
    repeticiones pendientes; «rechaza un hito que no esté abierto» sustituye a «una sola vez».
  - §5.4: la comprobación propia del jefe usa `run.mjs`; si da rojo con pruebas sobre el código cerrado, el check
    falla hasta reabrir o explicar.
  - §8 nuevo, «Memoria de ejecuciones e intermitentes»: dónde vive, qué se registra (decisión 3), `runs.mjs status`,
    `runs.mjs explain` (solo para un rojo del entorno o una prueba que ya no existe, con motivo; la explicación queda
    en la evidencia del cierre), `repeat.mjs --id …` y `repeat.mjs --pending --milestone <H#> [--list]`, y la regla:
    **todo intermitente es de gravedad media como mínimo**.
  - §9 nuevo, «Vuelta atrás»: cuándo se reabre (código tras el cierre o rojo sobre su código), con
    `reopen-milestone`, y que el hito se vuelve a cerrar con `close-milestone`.
  - §10 nuevo, «Plazos y latido»: toda espera lleva plazo (`heartbeat.staleMinutes`, 20 min por defecto) en los tres
    modos; al vencer, se miran las sesiones vivas y el último commit de cada rama, y si un agente no avanza se lee
    su salida y se reencarga, se interrumpe o se escala; un mensaje `LATIDO:` se atiende igual. El jefe lanza el
    latido al abrir el hito y lo para al cerrarlo.
- [ ] **Step 2: ficheros de modo**
  - `modo-hc.md`, «Esperar»: `hc wait --children any --timeout 1200` y `hc wait <t> --timeout 1200`, nunca sin
    `--timeout`; `reason: timeout` es el momento de la comprobación de §10. Sección «Latido»:
    `hc run --bg --no-notify --outlive-parent --name <hito>-latido --cwd <árbol principal> node .coordinacion/scripts/heartbeat.mjs --hc <nombre-del-coordinador>`
    (un `--hc` por coordinador; sin etiquetas de Herdr: no es una sesión de agente) y `hc kill <hito>-latido` al cerrar.
  - `modo-herdr.md`, «Esperar»: `herdr agent wait <nombre> --until working --timeout 1200000; herdr agent wait <nombre> --timeout 1200000`
    (milisegundos, sintaxis de la skill `herdr`). «Latido»: el jefe lanza en segundo plano (Bash con
    `run_in_background`) `node .coordinacion/scripts/heartbeat.mjs --herdr <coordinador>`.
  - `modo-subagentes.md`, «Esperar y leer»: el plazo lo pone el latido: el jefe lanza en segundo plano
    `node .coordinacion/scripts/heartbeat.mjs --exit-on-stale`; cuando sale con 1 llega su notificación, el jefe lee
    las ramas paradas, se lo pasa al coordinador con `SendMessage` y lo vuelve a lanzar. El coordinador, en cada
    notificación de un hijo, ejecuta `node .coordinacion/scripts/heartbeat.mjs --exit-on-stale --once`.
- [ ] **Step 3: `contexto-y-tokens.md`, `revision.md`, `SKILL.md` y agentes**
  - `contexto-y-tokens.md`: regla 1 («una sola espera bloqueante, con plazo») y «Esperas» con el plazo y el latido.
  - `revision.md`, «Gravedades»: un intermitente (falla y pasa con el mismo código) es gravedad media como mínimo y
    nunca se arregla relanzando; «Auditor», estabilidad: lee `runs.mjs status` y la evidencia v2 del cierre.
  - `SKILL.md`: §5 (abrir con `open-milestone`; check con `run.mjs`; cierre que rechaza un hito no abierto), §7
    (dos reglas: intermitente = media; toda espera con plazo), §8 (descripción de `flujo-hito.md` con memoria,
    vuelta atrás y latido) y una fila en §9 («Falló una vez y al relanzar pasó: mergeo» → «Es un intermitente:
    gravedad media; queda en la memoria y el cierre lo exige»). Sigue por debajo de 200 líneas
    (`wc -l skills/cuadrilla/SKILL.md`).
  - `agents/jefe.md`: abre con `open-milestone`, lanza y para el latido, esperas con plazo. `agents/coordinador.md`:
    check con `run.mjs`, esperas con plazo, atiende `LATIDO:`. `agents/implementador.md`: su check final con
    `run.mjs check`.
- [ ] **Step 4: Spec**: §10 (las guardas nuevas, las reglas estrictas de `evidence-check` y del cierre, y
  `cuadrilla.json` con `closing`, `repeat`, `tests` y `heartbeat`) y §11 (plazo en toda espera y latido en los tres
  modos), sin reescribir el resto.
- [ ] **Step 5: Verificar**

Run: `grep -rn -e 'una sola vez' -e 'única vez' -e 'ya cerrado' skills agents` y revisar cada coincidencia,
`wc -l skills/cuadrilla/SKILL.md` (menos de 200), `npm test && claude plugin validate ./ --strict`.
Expected: ninguna coincidencia dice que el cierre se lanza una sola vez ni que rechaza un hito «ya cerrado» sin
hablar de la reapertura; `ℹ fail 0`; `✔ Validation passed`.

- [ ] **Step 6: Commit**

```bash
git add skills agents docs/superpowers/specs/2026-11-16-cuadrilla-design.md
git commit -m "docs: teach run memory, flaky tests as medium, reopening, deadlines and the heartbeat"
```

---

### Task C9: Instalación, actualización y versión 0.3.0

Implementador: sonnet `high`. Revisor: sonnet `medium` (`cuadrilla:revisor-docs`).

**Files:**
- Modify: `skills/init/SKILL.md`, `skills/cuadrilla/references/diagnostico.md`,
  `skills/cuadrilla/references/coordinacion.md`, `templates/coordinacion/cuadrilla.json`,
  `templates/coordinacion/README.md`, `templates/coordinacion/estado.md`, `README.md`, `.claude-plugin/plugin.json`

- [ ] **Step 1: Copia de guardas** (`skills/init/SKILL.md` §5.2 y `diagnostico.md` §10.5): la lista explícita
  (`task-done`, `close-milestone`, `evidence-check`, `clean-check` y `lib/`) pasa a «todos los `.mjs` de
  `${CLAUDE_PLUGIN_ROOT}/scripts/` salvo `preflight.mjs` y los `*.test.mjs`, y `lib/` sin tests». El `diff` de
  §10.1 ya compara así y no cambia.
- [ ] **Step 2: `diagnostico.md` §8** (cómo se rellenan las claves nuevas al montar): `closing` con sus valores por
  defecto salvo `stressSuites` (suites que ejecuta una vez `commands.stress`), `forbiddenEnv` (las variables de los
  comandos de prueba del proyecto que recortan lo que se prueba), `recordEnv` (las de plazos y versiones),
  `envFiles` (los ficheros de entorno que use) y `versions` (las herramientas del stack); `repeat` con la plantilla
  de cada runner que el proyecto use (o `null`, y la pieza va al H0); `tests.expectedSkips` con la salida de
  `node .coordinacion/scripts/skip-check.mjs --print`; `heartbeat` con los valores por defecto.
  §9 (plan del H0): engancha `skip-check.mjs` al check único; plantillas `repeat` que falten; si el stress del
  proyecto deja los fallos en ficheros, que los vuelque a su salida para que `run.mjs` identifique las pruebas.
  §10.3: las claves nuevas que falten se fijan como en §8. §10 nuevo paso tras el merge de la actualización: el
  jefe abre con `open-milestone` el hito en curso, si lo hay; los cierres anteriores no quedan en rojo (decisión 9);
  reabrir uno con código posterior (`reopen-milestone`) es una decisión del proyecto.
- [ ] **Step 3: `coordinacion.md` y plantillas**
  - `coordinacion.md`: fila de `estado.md` (bajo el marcador solo escriben `task-done`, `open-milestone`,
    `reopen-milestone` y `close-milestone`), fila de `evidencias/` (`<H#>-<sha7>.json`, `<H#>-ABIERTO-<sha7>.json`,
    `<H#>-REABIERTO-<sha7>.json` y `tareas/`), regla 7 (también `ABIERTO` y `REABIERTO`), el ejemplo y la
    descripción de `cuadrilla.json` con `closing`, `repeat`, `tests` y `heartbeat`, la tabla de guardas con
    `run.mjs`, `runs.mjs`, `repeat.mjs`, `open-milestone.mjs`, `reopen-milestone.mjs`, `skip-check.mjs` y
    `heartbeat.mjs`, y una línea sobre la memoria (`<git common dir>/cuadrilla/`, no versionada).
  - `templates/coordinacion/cuadrilla.json`: `cuadrillaVersion` `0.3.0` y las cuatro claves nuevas con sus valores
    por defecto (`repeat` con las cuatro a `null`).
  - `templates/coordinacion/README.md`: las mismas filas que `coordinacion.md`.
  - `templates/coordinacion/estado.md`, «Por dónde continuar» paso 2: añadir `node .coordinacion/scripts/runs.mjs status`.
- [ ] **Step 4: README y versión**: insignia `versión-0.3.0`; «Qué monta» (`evidencias/` de `DONE`, `ABIERTO`,
  `REABIERTO` y `CERRADO`); bloque de `cuadrilla.json` con las claves nuevas; tabla «Guardas» con los scripts
  nuevos; `.claude-plugin/plugin.json` `"version": "0.3.0"`.
- [ ] **Step 5: Verificar**

Run: `grep -rn '0\.2\.1' --include='*.md' --include='*.json' . | grep -v '^./docs/'` (vacío),
`grep -rn '<<' templates | grep -v '<<[^>]*>>'` (sin marcadores rotos), `npm test && claude plugin validate ./ --strict`.
Expected: sin restos de 0.2.1 fuera de `docs/`; `ℹ fail 0`; `✔ Validation passed`.

- [ ] **Step 6: Commit**

```bash
git add skills templates README.md .claude-plugin/plugin.json
git commit -m "feat: install and update the new closing guards and release 0.3.0"
```

---

### Task C10: Borrar el plan

Lo hace el coordinador, sin implementador.

- [ ] **Step 1:** Con C1–C9 mergeadas en `main`: `git rm docs/superpowers/plans/2026-11-17-closing-guards.md` en una
  rama `docs/drop-closing-guards-plan`, `npm test && claude plugin validate ./ --strict`, commit
  `docs: drop the executed closing guards plan`, merge `--no-ff` y borrado de rama y worktree.
- [ ] **Step 2:** Resumen al jefe con la lista de merges y la salida de `npm test` (número de pruebas). Publicar
  (`git push` y `/plugin marketplace update cuadrilla`) solo con su orden.

---

## Ejecución

- **Sin `.coordinacion/` en el repo del plugin**: no hay `task-done`, `open-milestone` ni `close-milestone` aquí;
  el registro es el merge.
- **Antes de C1**, el jefe revisa este plan y lo mergea a `main`. Cada tarea sale de `main` en
  `../cuadrilla-worktrees/<rama>` (`git -C <repo> worktree add ../cuadrilla-worktrees/feat-guards-c<N> -b feat/guards-c<N>-<tema> main`),
  con un implementador y un revisor nuevos con el modelo y esfuerzo de la tarea. Antes de mergear, el coordinador
  integra `main` en la rama y repite `npm test && claude plugin validate ./ --strict`; merge
  `git merge --no-ff <rama> -m "merge: closing guards c<N> <título>"`; borra worktree y rama.
- **Orden y paralelo:** C1 → C2 → (C3 y C4 en paralelo) → C6. C5 y C7 pueden ir en paralelo desde el principio
  (tocan `lib/config.mjs`: el segundo en mergear integra `main` y resuelve). C8 tras C6 y C7; C9 tras C8; C10 al
  final.
- **Plazos:** el coordinador espera a sus implementadores y revisores con plazo de 20 minutos (como pide C8).

## Para Tavertti (H2D)

Lo que es de Tavertti y no entra en el plugin. Lo ejecuta el jefe en la rama `docs/h2d-plan` de Tavertti
(borrador con lo medido: `docs/superpowers/plans/2026-11-17-h2d-cierre-con-memoria.md`) cuando 0.3.0 esté publicado.

1. **Actualizar** con `/cuadrilla:init --update` (rama `chore/cuadrilla-update`). Valores de `cuadrilla.json`:
   - `closing.stressSuites: 10` (con `commands.stress = "make stress STRESS_ROUNDS=5"`: 5 rondas × 2 copias), con
     lo que el cierre pide 3 pasadas de stress tras el check (unos 45 min; el stress de H2C tardó 179 s por ronda).
   - `closing.forbiddenEnv: ["E2E_ARGS", "TAVERTTI_STRESS_SETUP", "GOFLAGS", "STRESS_SEED", "CLEAN_ALLOW"]`;
     `closing.recordEnv: ["CHECK_DEADLINE", "E2E_DEADLINE", "STRESS_DEADLINE", "GOTOOLCHAIN"]`;
     `closing.envFiles: [".env"]`; `closing.versions`: `node --version`, `pnpm --version`,
     `go -C apps/api version`, `git --version`, `make --version`, `docker version --format '{{.Server.Version}}'`.
   - `repeat.go`: `cd apps/api && TAVERTTI_REQUIRE_TEST_DB=1 go test -race -count={times} -run '^{test}$' {pkg}`
     (el módulo es `tavertti/api`; `make dev-up` antes); `repeat.js`: `pnpm --filter {pkg} exec vitest run {file}`;
     `repeat.node`: `node --test {file}`; `repeat.playwright`:
     `make e2e E2E_ARGS='--project={project} --repeat-each={times} {file}:{line}' E2E_DEADLINE=3600`.
   - `tests.expectedSkips` (medido el 2026-11-17): `apps/web/e2e/mobile-header.spec.ts` 2,
     `apps/web/e2e/rate-limit.spec.ts` 1, `apps/web/e2e/two-accounts.spec.ts` 2,
     `apps/web/e2e/leave-ownership.spec.ts` 1, `scripts/run-with-deadline.test.mjs` 1,
     `apps/api/internal/platform/mail/mailer_test.go` 1, `apps/api/internal/platform/storage/storagetest/garage.go` 1,
     `apps/api/internal/platform/testdb/testdb.go` 1 (confirmarlo con `skip-check.mjs --print`).
2. **H2C y H2D.** Tras mergear la actualización: `node .coordinacion/scripts/reopen-milestone.mjs --milestone H2C`
   (código posterior al cierre: el hotfix `a214283` y lo del montaje de cuadrilla fuera de `.coordinacion/`) y
   `open-milestone --milestone H2D`. Al terminar H2D: `close-milestone --milestone H2C` y después `--milestone H2D`
   sobre el mismo código (la segunda aprovecha la memoria de la primera). Con este orden el check queda en verde en
   cada merge. El área de las tareas de H2D es `INFRA` (ya está en `areas`).
3. **Las guardas propias de Tavertti** (`scripts/task-done.mjs`, `close-milestone.mjs`, `evidence-check.mjs`,
   `lib/evidence.mjs`) duplican las de cuadrilla y el `Makefile` aún llama a las suyas: H2D pasa los objetivos
   `task-done`, `close-milestone` y `evidence-check` del `Makefile` a `.coordinacion/scripts/` y borra las propias.
   `scripts/clean-check.mjs` de Tavertti además busca procesos huérfanos (air, vite), que la de cuadrilla no mira.
   Recomendación (punto para el jefe): se queda como `make clean-check` para los procesos, porque la guarda 5 de
   la auditoría, que lo generaliza, está fuera de este alcance; `close-milestone` usa la de cuadrilla.
4. **`skip-check`** en `check-steps` del `Makefile` (`node .coordinacion/scripts/skip-check.mjs`), y `forbidOnly: true`
   en `apps/web/playwright.config.ts` y `allowOnly: false` en `apps/web/vite.config.ts`,
   `packages/ui/vitest.config.ts`, `packages/i18n/vitest.config.ts` y `packages/api-client/vitest.config.ts`
   (opciones comprobadas en Playwright 1.65.0 y Vitest 5.1.0).
5. **Las comprobaciones con `run.mjs`.** `commands.check` sigue siendo `make check`; los agentes lanzan
   `node .coordinacion/scripts/run.mjs check` para que quede en la memoria. `scripts/stress.mjs` deja los fallos en
   ficheros de log: debe volcar a su salida el log de cada copia que falle, para que `run.mjs` identifique las
   pruebas.
6. **e2e contra el build.** `webServer` de Playwright con `pnpm exec vite preview --port 5174 --strictPort`
   (Vite 8.3.6 usa `server.proxy` en `preview` si no hay `preview.proxy`), `e2e-run` compila antes la web
   (`pnpm turbo run build --filter=@tavertti/web --output-logs=errors-only`), y `make run-web-preview` para las
   capturas finales y la revisión global de diseño. Medido: contra el build solo fallan las 2 pruebas de M8.
7. **M8 entra en H2D** (la guarda 3, el e2e contra el build, no puede quedar en verde sin él): en `packages/ui/src/styles/globals.css`, el
   bloque de tokens pasa de `:root {` a `:root,\n[data-color-scheme] {`, y tras `:root[data-theme='dark']` van
   `[data-color-scheme='light'] { color-scheme: light; }` y `[data-color-scheme='dark'] { color-scheme: dark; }`;
   `BrandPreview.tsx` quita `colorScheme` del estilo en línea y pone `data-color-scheme={scheme}`;
   `brand-editor.test.tsx:127` comprueba el atributo. Medido contra el build: a11y y branding 12 de 12. La clase
   `[color-scheme:dark]` que proponía la auditoría no basta (Lightning CSS resuelve los tokens en `:root`). El
   rótulo visible de cada panel sigue en H2E. Revisor opus (toca `packages/ui`).
8. **Entorno:** otro proyecto podó el 2026-11-17 el navegador de Playwright 1.65.0 de la caché compartida; si
   `make e2e` falla en 0 ms con «Executable doesn't exist», `pnpm exec playwright install chromium-headless-shell`
   desde `apps/web`.

## Respuestas del jefe a los puntos abiertos del borrador de H2D

- El área de proceso en Tavertti ya existe y se llama `INFRA` (no `PROCESS`): el plugin no añade ninguna área.
- H2C queda `REABIERTO` y se vuelve a cerrar con las guardas nuevas cuando lleguen a Tavertti (sección anterior,
  punto 2). En el plugin, reabrir un cierre anterior a 0.3.0 es explícito, no lo fuerza la guarda (decisión 9).
- M8 (tokens redeclarados con `data-color-scheme`) y todo lo demás de Tavertti, en la sección anterior.
