# cuadrilla — diseño

Fecha: 2026-11-16. Estado: aprobado por el propietario el 2026-11-16.

## 1. Qué es y por qué

`cuadrilla` es un plugin de Claude Code, instalado a nivel de usuario, que lleva a cualquier proyecto la metodología
de trabajo con agentes que se ha construido y probado en Tavertti (`~/Proyectos/tavertti/.coordinacion/`, `AGENTS.md`):
un jefe que planifica y supervisa, coordinadores por área, implementadores que ejecutan planes cerrados sin decidir,
revisores independientes de código y de diseño, un auditor al cierre de cada hito, y un cerebro compartido en
`.coordinacion/` que permite a una sesión nueva seguir exactamente donde se quedó la anterior.

El propietario la considera muy efectiva y quiere usarla en todos sus proyectos: móviles con Expo (zetero), web con
Next.js, Next.js + NestJS, Go + PostgreSQL (Tavertti) y los que vengan. El diseño con la skill `impeccable` es un
estándar obligatorio porque da resultados muy superiores.

**Éxito**: en cualquier proyecto, nuevo o con historia, `/cuadrilla:init` deja montado todo lo necesario para trabajar
con la misma calidad que Tavertti, y "jefe, vamos con lo siguiente" funciona igual en todos.

## 2. Objetivos, no objetivos y antiobjetivos

**Objetivos**
- Una metodología única, independiente del stack, de la base de datos, del ORM y del sistema de auth: el flujo y las
  buenas prácticas se cumplen igual con Drizzle que con Prisma o sqlc.
- Diagnóstico de cualquier proyecto "como si empezase de cero": incongruencias, lo que falta y lo que sobra, y montaje
  de todo lo necesario tras el visto bueno del propietario.
- Funciona dentro de Herdr (modo del propietario, sesiones visibles en paneles) y fuera de Herdr (subagentes).
- `impeccable` como requisito: sin él instalado, el plugin no sigue.
- Agentes por rol con el modelo y el esfuerzo de cada uno ya fijados.

**No objetivos (v1)**
- Skills específicas por base de datos, ORM, auth o proveedor de despliegue. Lo concreto de cada proyecto lo detecta
  el diagnóstico y lo escribe en el `AGENTS.md` del proyecto.
- Migrar Tavertti a `cuadrilla`. Tavertti es la referencia de la que se extrae; podrá pasarse el diagnóstico más
  adelante como validación.
- Publicar el plugin fuera de la máquina del propietario.

**Antiobjetivos** (sería un fracaso aunque funcionase)
- Que el propietario tenga que detectar un problema técnico: las guardas y revisores deben cazarlo antes.
- Plantillas vacías o genéricas: `.coordinacion/` se rellena con lo que el diagnóstico deduce del proyecto real.
- Que reescriba documentación de un proyecto existente sin que el propietario vea antes el informe y la propuesta.
- Combinatoria de agentes (rol × tecnología) que se desincroniza con el tiempo.
- Reglas específicas de Tavertti (RLS, sqlc, River, módulos Go) metidas en el núcleo.

## 3. Restricciones

- Formato de plugin de Claude Code: repo git en `~/Proyectos/cuadrilla`, que es a la vez el plugin y un marketplace
  local (`.claude-plugin/marketplace.json`), instalado con scope `user`.
- Todo el contenido (skills, agentes, comandos, plantillas, docs) en español con ortografía completa; identificadores,
  nombres de ficheros y comandos en inglés o sin tildes.
- Commits del repo del plugin: Conventional Commits en inglés, **sin ninguna línea de atribución a IA**.
- Ningún `rm -rf` con variables en scripts; rutas literales.
- Horas y fechas siempre reales (`date`), nunca inventadas.
- SKILL.md cortos; el detalle en `references/` que se carga cuando hace falta.

## 4. Decisiones del propietario

1. Nombre: **cuadrilla**.
2. Plugin de usuario con skill de metodología + agentes + comandos, no ficheros sueltos.
3. **Puerta de impeccable**: al arrancar, si `impeccable` no está instalado, el plugin para. Ofrece instalarlo él mismo
   y da también los pasos para hacerlo a mano. No continúa hasta que esté.
4. **Diagnóstico al estilo "desde cero"**: revisa lo que ya hay (docs, `CLAUDE.md`/`AGENTS.md`, specs, stack real,
   comandos), señala incongruencias, faltas y sobras, e incluye todo lo necesario para que el trabajo sea lo más
   completo y bueno posible.
5. **Herdr y no-Herdr**: comprueba si la sesión está en Herdr para elegir el modo. La coordinación funciona en ambos;
   el propietario usará siempre Herdr.
6. **Independiente de la tecnología concreta**: base de datos, ORM y auth no tienen skill propia; se cumplen el flujo y
   las buenas prácticas sean cuales sean.
7. Impeccable es el estándar de diseño en todos los proyectos.
8. **Alcance de init**: monta documentación y configuración. La infraestructura que falte (check único, lint de
   deprecados, e2e, stress…) se planifica como **primer hito (H0)** y se ejecuta con el propio flujo de cuadrilla.
   Hasta que exista, el cierre de hito marca esos pasos como «pendiente de H0», nunca como «en verde».
9. **Superpowers también es obligatorio**: la misma puerta que impeccable (§12). Cuadrilla se apoya en sus skills
   (`brainstorming`, `writing-plans`, `test-driven-development`, `using-git-worktrees`, `requesting-code-review`,
   `verification-before-completion`) en lugar de duplicarlas.

### Decisiones del constructor (revisables por el propietario)
- **Proyecto a mitad de trabajo**: init sale de la rama por defecto en su worktree y apunta en `estado.md` las ramas
  y worktrees abiertos como trabajo en curso; no los toca. Esa rama queda como `baseBranch` de `cuadrilla.json` y
  las ramas abiertas, en `keepBranches`, para que las guardas no las cuenten como sobrantes (§10).
- **Unidad de trabajo**: siempre hitos; las áreas y el número de coordinadores los decide el diagnóstico según el
  proyecto (una app sin backend tiene un solo coordinador). El protocolo `<HITO>-<AREA> DONE` usa las áreas reales.
- **Convivencia**: la skill solo actúa donde existe `.coordinacion/cuadrilla.json`. Donde hay `.coordinacion/` sin
  ese fichero (Tavertti), no interviene; como mucho sugiere `/cuadrilla:init` en modo actualización.
- **Actualizaciones**: la metodología (skill, agentes, briefs base) se lee del plugin en tiempo de ejecución. En el
  proyecto se copia solo lo que debe funcionar sin el plugin (los scripts de guardas, con su versión) y lo propio del
  proyecto (`.coordinacion/`, `AGENTS.md`, añadidos a los briefs en `.coordinacion/briefs/`). `/cuadrilla:init` sobre
  un proyecto ya inicializado detecta versiones viejas y propone la actualización.
- **Jerarquía sin Herdr**: se mantiene. Claude Code permite subagentes anidados hasta tres niveles bajo la sesión
  principal: la sesión principal es el jefe, lanza al agente `coordinador` como subagente, y este lanza
  implementadores y revisores. Solo `jefe` y `coordinador` tienen la herramienta `Agent`; el resto la tiene en
  `disallowedTools`. La regla de Tavertti «subagentes solo para lecturas» es propia del modo Herdr.

## 5. Arquitectura del plugin

```
cuadrilla/
├── .claude-plugin/
│   ├── plugin.json
│   └── marketplace.json            marketplace local con este único plugin
├── skills/
│   ├── cuadrilla/                  núcleo: metodología (ver §6)
│   │   ├── SKILL.md
│   │   └── references/             roles.md, coordinacion.md, flujo-hito.md, revision.md,
│   │                               buenas-practicas.md, diseno.md, modo-hc.md, modo-herdr.md,
│   │                               modo-subagentes.md, contexto-y-tokens.md, diagnostico.md
│   ├── init/                       /cuadrilla:init (skill invocable, disable-model-invocation)
│   ├── siguiente/                  /cuadrilla:siguiente
│   ├── stack-go/                   §9
│   ├── stack-expo-rn/              parte de ~/.claude/skills/arquitectura-rn
│   ├── stack-nextjs/
│   └── stack-nestjs/
├── agents/                         §8
├── templates/                      .coordinacion/, AGENTS.md, PRODUCT.md, DESIGN.md, briefs/
├── scripts/                        guardas portables (§10)
└── docs/                           este diseño y el README de uso
```

## 6. Skill núcleo `cuadrilla`

Se activa al abrir o continuar trabajo coordinado ("jefe, vamos con lo siguiente", abrir o cerrar hito, lanzar
coordinadores, revisar una tarea) y la cargan todos los agentes del plugin. Contenido, generalizado desde Tavertti:

- **Roles y quién manda**: propietario (solo producto y datos; nunca detecta problemas técnicos) → jefe → planificador
  y revisor de planes → coordinadores por área → implementadores (no deciden: ejecutan el plan cerrado y escalan con
  `COORD:`) → revisor de código, revisor estricto de diseño, revisor de documentación → auditor de cierre.
- **Tabla de modelo y esfuerzo por rol**, la de `flujo-agentes.md` de Tavertti (Opus `high` jefe; Opus `xhigh`
  planificador y revisor de planes; Opus `high` coordinador; Haiku `medium` / Sonnet `high` / Opus `high`
  implementador; Sonnet `high` / Opus `xhigh` revisor de código según riesgo; Opus `high` revisor de diseño;
  Fable `xhigh` auditor), con la regla de cuándo subir de modelo.
- **`.coordinacion/`**: estructura, qué contiene cada fichero, quién lo actualiza y cuándo, reglas (siempre al día en
  el mismo commit, corto y verdadero, fechas absolutas, decisiones y no debates, qué se lee antes de cada tarea).
- **Ciclo de hito**: abrir (leer todo, preguntar al propietario solo producto y datos y todo junto, plan cerrado sin
  «valorar» ni «o bien», versiones y APIs verificadas con herramientas, revisión independiente del plan, briefs,
  lanzar coordinadores), ejecutar (worktree por tarea desde la rama base, TDD, encargo por tarea, revisor
  independiente, merge `--no-ff` con asunto `merge: <hito> <área> task <id> <título>`, registro de la tarea con
  evidencia), cerrar (cada coordinador termina con `<HITO>-<AREA> DONE`; con todas las áreas en DONE, revisión de
  diseño de toda la app y pasada de docs con sus tareas `fix/`; después el jefe lanza la guarda de cierre (que
  rechaza un hito no abierto), hace su comprobación propia, lanza la auditoría, y para a esperar al propietario).
- **Protocolo de mensajes**: `JEFE: <pregunta>`, `JEFE: BLOQUEADO <qué>`, `JEFE: RELEVO LISTO`, `<HITO>-<AREA> DONE`,
  `COORD: <qué>`, avisos entre coordinadores.
- **Checklist de revisión** (la de `AGENTS.md` de Tavertti, generalizada): deprecados, huella de dependencias, código
  muerto, seguridad, tests de comportamiento, docs ciertas, repo limpio, convenciones, dos cuentas y dos pestañas si
  toca sesión o datos por usuario, conexiones dentro de transacciones.
- **Contexto y tokens**: umbrales de relevo (coordinador 30 %, jefe `/clear` al cerrar hito, tareas que quepan en el
  55 %), salidas largas a fichero, una sola espera bloqueante, navegador con capturas a fichero.
- **Reglas que nunca cambian**: sin atribución a IA, la rama base en verde, repo limpio, decisiones apuntadas al momento,
  mitigaciones con experimento en `pendientes.md`, horas reales, sin `rm -rf` con variables, `caffeinate -i -t` en
  trabajos largos en macOS.
- **Modos de ejecución** (§11): el núcleo describe qué se hace; `modo-herdr.md` y `modo-subagentes.md`, cómo.

## 7. Comandos

### `/cuadrilla:init`
1. **Puertas de impeccable y superpowers** (§12). Si alguna falla, para.
2. **Detección de modo** (§11) y aviso en una línea.
3. **Diagnóstico** (`references/diagnostico.md`), sin tocar nada:
   - Lee `CLAUDE.md`, `AGENTS.md`, `README`, `docs/`, specs, ADR, resúmenes sueltos, manifiestos (`package.json`,
     `go.mod`, `app.json`, `turbo.json`…), scripts y CI.
   - Deduce stack real, comandos de desarrollo, test, lint y typecheck, y si hay UI web, móvil o ninguna.
   - Compara con la metodología y produce un informe: **incongruencias** (docs que se contradicen entre sí o con el
     código; p. ej. en zetero `AGENTS.md` y `CLAUDE.md` difieren y `AGENTS.md` no menciona Expo Router ni @expo/ui),
     **faltas** (`.coordinacion/`, `PRODUCT.md`, `DESIGN.md`, check único, guardas, evidencias, revisión…),
     **sobras** (docs obsoletas, resúmenes que deberían vivir en `.coordinacion/`).
   - Propuesta concreta de cambios, fichero a fichero.
4. **Preguntas al propietario**, todas juntas y solo de producto o datos que no se puedan deducir (qué es el producto
   y para quién, si falta `PRODUCT.md`).
5. **Montaje**, tras el visto bueno, en una rama y worktree propios (`chore/cuadrilla-init`): `.coordinacion/` relleno
   con lo deducido (estado actual, arquitectura, negocio, decisiones ya visibles en el código o docs, pendientes),
   `AGENTS.md` como fuente única con `CLAUDE.md` reducido a `@AGENTS.md`, `PRODUCT.md` y `DESIGN.md` (este último con
   la skill `impeccable` si no existe), añadidos de briefs propios del proyecto, scripts de guardas y
   `.coordinacion/cuadrilla.json` (§10), y el plan del **H0** con la infraestructura que falte (decisión 8).
   Commit sin atribución; merge solo con el visto bueno del propietario.
6. Sobre un proyecto ya inicializado, init funciona en **modo actualización**: compara versiones y vuelve a
   diagnosticar.

### `/cuadrilla:siguiente`
El guion de "jefe, vamos con lo siguiente": leer `.coordinacion/` entero y abrir el siguiente hito según el ciclo.
También se dispara por la frase, sin comando.

## 8. Agentes (por rol, no por tecnología)

`jefe`, `planificador`, `revisor-plan`, `coordinador`, `implementador`, `revisor-codigo`, `revisor-diseno`,
`revisor-docs`, `auditor`. Cada uno con su modelo y esfuerzo por defecto (§6), sus herramientas y sus reglas propias
(p. ej. el implementador no decide y escala; el revisor escribe el informe a fichero y responde solo con la ruta y el
recuento por gravedad; el auditor no modifica el repo). Todos cargan la skill `cuadrilla` y las skills de stack que
declare el `AGENTS.md` del proyecto (sección «Stack de cuadrilla»). Cuando una tarea cambia de modelo (implementador
Opus para un patrón nuevo, revisor Opus para seguridad), lo fija el plan.

Sirven en los dos modos: como sesión (`claude --agent cuadrilla:coordinador`) en Herdr y como subagente fuera.

## 9. Skills por framework

Cortas, solo lo que es del framework: estructura de carpetas, patrón de tests, cómo se prueba en real, guardas
propias (lint de deprecados del ecosistema, comprobación de dependencias) y trampas conocidas. Sin ORM, base de datos
ni auth.
- `stack-go`: extraída de Tavertti (gofmt, errores con `%w`, `context.Context`, SA1019 + forbidigo, `go mod why`,
  `-race`).
- `stack-expo-rn`: parte de `arquitectura-rn` (navegación nativa, @expo/ui, NativeWind + CVA, feature vs shared) y
  añade la comprobación en simulador iOS y Android con capturas.
- `stack-nextjs` y `stack-nestjs`: buenas prácticas actuales verificadas con context7 en el momento de escribirlas.
- `arquitectura-rn` de `~/.claude/skills` se conserva; `stack-expo-rn` la referencia en lugar de duplicarla.

## 10. Buenas prácticas transversales y guardas

En `references/buenas-practicas.md`, válidas para cualquier herramienta:
- **Datos**: migraciones versionadas y revisables, nunca `push` directo del esquema fuera de desarrollo, restricciones
  en la base de datos, aislamiento multiusuario o multitenant probado con dos cuentas, nada de pedir otra conexión
  dentro de una transacción.
- **Auth y sesión**: dos cuentas en el mismo navegador y en dos pestañas, permisos en el servidor, secretos fuera
  del repo y de los logs.
- **Dependencias**: nada deprecado ni sin mantenimiento ni sin uso; huella medida antes de añadir; versiones y APIs
  verificadas con herramientas (`npm view`, `go doc`, context7), nunca de memoria.
- **Contrato primero** entre front y back, sea cual sea el mecanismo (OpenAPI, oRPC, tRPC).
- **TDD**, un comando de check único y en verde antes de cada merge.

Guardas mecánicas portables en `scripts/` (Node `.mjs` sin dependencias, con tests `node --test`, portadas de
`tavertti/scripts/`; Node está en todos los stacks del propietario), configuradas por proyecto en
`.coordinacion/cuadrilla.json`: áreas, comandos de check, e2e y stress del proyecto, rutas que disparan el e2e,
`baseBranch` (la rama de la que salen las tareas y a la que se mergean; `main` si falta) y `keepBranches` (ramas del
propietario ajenas a la cuadrilla, por nombre exacto o prefijo terminado en `*`, que las guardas no cuentan como
sobrantes; `[]` si no hay). Desde 0.3.0 añade cuatro claves opcionales, con valores por defecto que no rompen un
proyecto 0.2.1 (`version` del esquema sigue en `1`): `closing` (`minGreenRuns` 30, `stressSuites`, `repeatTimes` 50,
`maxRepeatIds` 10, `notRunExitCodes` 129, 130 y 143, `seedPattern` (`null`), `forbiddenEnv`, `recordEnv`, `envFiles`,
`versions`), `repeat`
(plantillas `go`, `js`, `node` y `playwright` para repetir una prueba), `tests` (`expectedSkips`) y `heartbeat`
(`everyMinutes` 10, `staleMinutes` 20, `repeatMinutes` 30).
- `task-done`: escribe la línea `DONE` de `estado.md` con hash y hora reales y su evidencia. Solo acepta como HEAD
  el merge de su propia tarea: el asunto debe contener `<área> task <id>` (o `hotfix`) en minúsculas. Se lanza en el
  árbol principal y en la rama base; en otra rama sale con 2.
- `close-milestone`: árbol principal limpio y en la rama base, hito abierto, sin variables de `closing.forbiddenEnv`,
  cero rojos sin explicar, `clean-check`, `skip-check`, check, e2e y stress hasta `closing.minGreenRuns` y las
  repeticiones pendientes; si todo va en verde, evidencia v2 y línea `CERRADO`. Un paso sin comando configurado no
  pasa en silencio: queda en la evidencia como «pendiente de H0» y el cierre lo dice. Lo lanza el jefe después de la
  revisión final de diseño y de docs; rechaza un hito que no esté abierto, y uno cerrado solo vuelve a cerrarse tras
  `reopen-milestone`.
- `open-milestone` y `reopen-milestone`: escriben las líneas `ABIERTO` y `REABIERTO` con su evidencia y su commit
  propio. Un `CERRADO` es vigente hasta que hay después un `REABIERTO` del mismo hito. Desde la primera línea
  `ABIERTO` o `REABIERTO` rigen las reglas estrictas; los cierres anteriores son de antes de 0.3.0 y no se les aplican.
- `run`, `runs` y `repeat`: memoria de ejecuciones en `<git common dir>/cuadrilla/runs.jsonl`, fuera del árbol
  versionado y compartida por todos los worktrees. `run.mjs check|e2e|stress` ejecuta el comando configurado y lo
  registra con el código sobre el que corrió (todo salvo `.coordinacion/` y `docs/`); `runs.mjs status` la lee y
  `runs.mjs explain` explica un rojo del entorno; `repeat.mjs` repite una prueba N veces. No se registra una ejecución
  interrumpida. Un verde con una prueba intermitente cuenta como rojo: un intermitente es de gravedad media como
  mínimo. Un rojo se salda con código nuevo, con una repetición en verde de las pruebas que fallaron o explicándolo.
- `skip-check`: escaneo estático de los ficheros de prueba: cualquier `.only` falla, los saltos se comparan con
  `tests.expectedSkips`, y falla una configuración de Vitest o Playwright con reintentos activados o un reintento por
  prueba o por `describe`.
- `heartbeat`: latido sin tokens que avisa de las ramas de tarea paradas más de `heartbeat.staleMinutes` minutos, en
  los tres modos (§11).
- `evidence-check`: rechaza un `DONE`, `CERRADO`, `ABIERTO` o `REABIERTO` sin evidencia (se engancha al check del
  proyecto). Desde la primera apertura aplica además las reglas estrictas: ningún código entra tras un `CERRADO`
  vigente (ni en la rama base ni en una rama de tarea), un rojo con pruebas identificadas sobre el código de un cierre
  vigente lo hace fallar hasta reabrir o explicar, y cada `CERRADO` exige evidencia v2 (memoria, `closedAt`, valores de
  `closing.recordEnv` y versiones) cuyo contenido cuadra con la memoria. Las líneas de hito siguen el orden de sus
  commits.
- `clean-check`: worktrees y ramas sobrantes (todo lo que no sea `baseBranch`, `keepBranches` o un worktree
  permitido); los ficheros sueltos los rechaza el árbol limpio que exigen `task-done` y `close-milestone`.
El proyecto engancha `evidence-check` y el detector de impeccable a su comando de check (Makefile, script de
`package.json` o lo que use).

## 11. Modos de ejecución

Herdr existe en dos variantes y las dos se soportan:
- **Herdr app de escritorio** (herdr-core, CLI `hc`; `herdr-app` solo para la ventana). Se detecta por
  `HC_TERMINAL_ID` en el entorno. Guía de referencia: `hc --skill` (y `herdr-app --skill`). Lanzar:
  `hc run --bg --name <rol-tarea> --cwd <worktree> claude …` con la tarea en el propio `run`; esperar:
  `hc wait --children any|all` (nunca `sleep`); leer: `hc read`; los hijos informan con `hc send $HC_TERMINAL_ID`;
  diálogo de confianza con `hc keys <t> down enter`. Sin comando de worktrees: `git worktree`.
- **Herdr CLI multiplexor** (`herdr`). Se detecta por `HERDR_ENV=1`. Guía: skill `herdr` de `~/.agents/skills/herdr`.
  `herdr agent start/prompt/wait/read`, `herdr worktree create/remove`.

Reglas comunes a las dos: `--model` y `--effort` explícitos por rol, sesiones visibles e interactivas, espera sin
consumir y con plazo, los hijos no lanzan agentes salvo encargo explícito (el coordinador sí).

**Plazo y latido (los tres modos).** Toda espera lleva plazo de `heartbeat.staleMinutes` minutos (20 por defecto): en
`hc wait --timeout` y `herdr agent wait --timeout` es la propia espera, y en modo subagentes lo pone el latido. Al
vencer, se miran las sesiones vivas y el último commit de cada rama. `heartbeat.mjs` lo hace sin tokens: avisa por
`hc send`, por `herdr agent prompt` o, en modo subagentes, saliendo con 1 (`--exit-on-stale --as <nombre>`) para que
la notificación despierte al agente. Lo lanza el jefe al abrir el hito y lo para al cerrarlo; cada coordinador atiende
solo las ramas de los worktrees que creó él.

- **Detección**: en este orden, `HC_TERMINAL_ID` → modo `hc`; `HERDR_ENV=1` → modo `herdr`; si no, modo subagentes.
  Fuera de Herdr se mira si `hc`, `herdr-app` o `herdr` están instalados para avisar (ver abajo).
- **Modo Herdr** (`modo-hc.md` y `modo-herdr.md`): sesiones visibles en paneles o terminales persistentes, el
  protocolo de mensajes del núcleo transportado por el mecanismo de cada variante.
- **Modo subagentes**: el jefe lanza los agentes del plugin con el Agent tool, cada implementador en su worktree,
  y espera las notificaciones, con el plazo del latido. Mismo protocolo de mensajes, briefs y revisiones.
- Si la sesión está fuera de Herdr pero Herdr está instalado, se avisa de que el propietario trabaja normalmente en
  Herdr y se pregunta si sigue en modo subagentes.

## 12. Puertas de impeccable y superpowers

Las dos puertas funcionan igual; superpowers usa el plugin `superpowers@claude-plugins-official`. Lo que sigue se
describe para impeccable.

- Se comprueba que la skill `impeccable` esté disponible para el proyecto (plugin `impeccable@impeccable` con scope
  `user`, o de proyecto que cubra el directorio).
- Si falta: el plugin para y ofrece (a) instalarlo él mismo, marketplace `pbakaus/impeccable` y plugin
  `impeccable@impeccable` con scope `user`, pidiendo confirmación antes; o (b) los pasos manuales exactos
  (`/plugin marketplace add pbakaus/impeccable`, `/plugin install impeccable@impeccable`, reiniciar la sesión).
  Después vuelve a comprobar; sin impeccable no sigue.
- La puerta se aplica a todos los proyectos, tengan UI o no, porque el diseño con impeccable es estándar del
  propietario.

## 13. Diseño (estándar en todos los proyectos)

- `PRODUCT.md` siempre; `DESIGN.md` obligatorio cuando el proyecto tiene UI; si `DESIGN.md` no cubre algo, se
  amplía primero.
- Toda tarea de UI invoca `impeccable` (y `frontend-design`, más `shadcn` si el proyecto lo usa) al empezar.
- Revisor estricto de diseño independiente en cada tarea que crea o rehace una pantalla; en tareas de UI pequeñas, un
  único revisor hace código y diseño. Juzga calidad real (jerarquía, densidad, ritmo, tipografía, estados vacío,
  carga y error, tacto en móvil, coherencia), no solo tokens. Nada se mergea con hallazgos altos o medios.
- Web: navegador real a 360 px y escritorio, claro y oscuro, `web-design-guidelines`. Móvil: simulador iOS y
  Android, claro y oscuro.
- Detector de impeccable dentro del check del proyecto cuando el proyecto tiene UI web.
- Al cerrar un hito con UI, revisión de diseño de toda la app; el propietario no ve pantallas a medio hito.
- Prohibido por defecto lo que ya prohíbe Tavertti (Inter sin decisión, degradados decorativos, sombras de brillo,
  todo en tarjetas, relleno, animaciones sin propósito).

## 14. Instalación y piloto

1. Repo `~/Proyectos/cuadrilla` como marketplace local; instalar `cuadrilla@cuadrilla` con scope `user`.
2. Piloto en zetero: `/cuadrilla:init` y revisión del informe con el propietario.
3. Ajustes según el piloto.

## 15. Lo que queda al constructor

- Formato exacto de `plugin.json`, `marketplace.json`, frontmatter de agentes (cómo se fijan modelo y esfuerzo) y
  comandos, verificado contra la documentación actual de Claude Code.
- Mecanismo exacto de detección de Herdr y de impeccable.
- Redacción de cada referencia y plantilla a partir de los ficheros de Tavertti, generalizándolos.
- Formato del JSON de evidencias y de `cuadrilla.json`.
- Pruebas de las skills con la metodología de `superpowers:writing-skills` y de los scripts con tests propios.
