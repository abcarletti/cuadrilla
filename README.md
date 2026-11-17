# cuadrilla

Plugin privado de Claude Code que convierte un proyecto en un equipo de agentes con método: un **jefe** que planifica
y supervisa, **coordinadores** por área que ejecutan planes cerrados, **implementadores** que no deciden,
**revisores** independientes antes de cada merge y un **auditor** en cada cierre de hito. Todo lo que no se deduce del
código (estado, decisiones, arquitectura, reglas de negocio, pendientes) vive en `.coordinacion/` dentro del
proyecto, para que una sesión nueva siga exactamente donde se quedó la anterior.

Dos principios mandan sobre todo lo demás:

- **El propietario solo decide producto y datos**, y nunca debe ser quien detecte un problema técnico.
- **Nada se da por hecho sin evidencia**: las líneas `DONE` y `CERRADO` solo las escriben scripts que antes ejecutan
  el check, el e2e y el stress del proyecto.

Es independiente del stack, de la base de datos, del ORM y del sistema de autenticación: el flujo y las buenas
prácticas son los mismos. Trae además skills para Go, Expo/React Native, Next.js y NestJS, e
[impeccable](https://github.com/pbakaus/impeccable) como estándar de diseño.

## Índice

- [Requisitos](#requisitos)
- [Instalación](#instalación)
- [Primeros pasos](#primeros-pasos)
- [Cómo trabaja](#cómo-trabaja)
- [Qué monta en tu proyecto](#qué-monta-en-tu-proyecto)
- [`cuadrilla.json`](#cuadrillajson)
- [Guardas](#guardas)
- [Herdr o subagentes](#herdr-o-subagentes)
- [Agentes y skills del plugin](#agentes-y-skills-del-plugin)
- [Actualizar](#actualizar)
- [Limitaciones](#limitaciones)
- [Desarrollo](#desarrollo)

## Requisitos

| Requisito | Para qué |
|---|---|
| Claude Code | Ejecuta el plugin y los agentes |
| Acceso al repo privado `abcarletti/cuadrilla` | `gh auth login` o una clave SSH dada de alta en GitHub |
| Node ≥ 22 | El preflight y las guardas son scripts de Node sin dependencias |
| git | Worktrees por tarea, merges `--no-ff` y evidencias ligadas a commits |
| Plugin `impeccable` | Diseño de interfaz; **puerta obligatoria** |
| Plugin `superpowers` | Planes, TDD y revisión; **puerta obligatoria** |
| Herdr (opcional) | Sesiones de Claude en paneles (app `hc` o CLI `herdr`); sin Herdr se usan subagentes |

No hace falta instalar `impeccable` ni `superpowers` a mano: si faltan, `/cuadrilla:init` se para y ofrece instalarlos
él mismo o darte los pasos. Si prefieres dejarlos listos antes:

```sh
claude plugin marketplace add pbakaus/impeccable
claude plugin install impeccable@impeccable --scope user
claude plugin install superpowers@claude-plugins-official --scope user
```

## Instalación

El repositorio es **privado** y el plugin es de uso personal: no se publica en ningún marketplace público. El propio
repo hace de marketplace (`.claude-plugin/marketplace.json`), y Claude Code lo clona con tus credenciales de git.

### Opción A: desde GitHub (la habitual)

Dentro de una sesión de Claude Code:

```
/plugin marketplace add abcarletti/cuadrilla
/plugin install cuadrilla@cuadrilla
```

El segundo comando abre la ficha del plugin en el panel `/plugin`; elige instalarlo para el usuario (*user scope*),
para que esté en todos tus proyectos. Después reinicia la sesión.

Desde la terminal, sin sesión abierta, es lo mismo con:

```sh
claude plugin marketplace add abcarletti/cuadrilla
claude plugin install cuadrilla@cuadrilla --scope user
```

Claude Code no guarda tokens propios: ejecuta `git` sin preguntas con las credenciales que ya tenga la máquina.
Con `owner/repo` prueba primero SSH (`ssh -T git@github.com`) y, si falla, HTTPS. Basta una de estas dos:

- **SSH**: una clave dada de alta en GitHub, cargada en `ssh-agent` (sin pedir passphrase) y `github.com` en
  `known_hosts`.
- **HTTPS**: `gh auth login` y después `gh auth setup-git`, para que el helper de git tenga la credencial guardada.
  Sin clave SSH en la máquina, exporta además `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`: las instalaciones desde `/plugin`
  y las actualizaciones no vuelven a HTTPS por su cuenta.

Exportar `GITHUB_TOKEN` por sí solo no basta: el token solo cuenta a través de un helper como el de `gh`.

### Opción B: desde una copia local

Solo si quieres probar cambios del plugin sin publicarlos. Dentro de una sesión:

```
/plugin marketplace add ~/Proyectos/cuadrilla
/plugin install cuadrilla@cuadrilla
```

Con un marketplace local, Claude Code carga el plugin directamente desde la copia, sin cachearlo: cualquier cambio
del árbol de trabajo (también uno a medias) llega a la siguiente sesión o con `/reload-plugins`.

### Cambiar de una opción a otra

Las dos opciones registran el marketplace con el mismo nombre, `cuadrilla`, así que en una máquina solo puede haber
una. Si intentas añadir la otra, Claude Code responde:

```
Error: Cannot add marketplace "cuadrilla": its source doesn't match its extraKnownMarketplaces entry in user or
managed settings; add it from the source that entry lists, or change the entry.
```

Quita antes la que tengas (desinstala también el plugin) y añade la nueva:

```
/plugin marketplace remove cuadrilla
```

### Comprobar

Reinicia Claude Code (un plugin recién instalado no se carga en la sesión en la que se instala). En la sesión nueva,
`/plugin` debe listar `cuadrilla@cuadrilla` habilitado y `/cuadrilla:` debe autocompletar `init` y `siguiente`.

## Primeros pasos

### 1. Montar la cuadrilla en un proyecto

Abre Claude Code en la raíz del proyecto (si usas Herdr, dentro de Herdr) y ejecuta:

```
/cuadrilla:init
```

Hace, en este orden:

1. **Puertas.** Comprueba que `impeccable` y `superpowers` están instalados. Si falta alguno se para y te ofrece dos
   vías: que lo instale él (tras tu confirmación) o los pasos para hacerlo a mano. Después hay que reiniciar la sesión.
2. **Modo.** Detecta si estás en la app de Herdr (`hc`), en el `herdr` de terminal o fuera de Herdr.
3. **Diagnóstico, sin tocar nada.** Revisa el proyecto como si empezara de cero: stack, `AGENTS.md`/`CLAUDE.md`,
   documentación, check único, e2e, stress, convenciones, incoherencias entre ficheros, restos y huecos.
4. **Informe y preguntas.** Te enseña lo que ha encontrado, propone las áreas (una por coordinador: `BACKEND`,
   `FRONTEND`, `APP`…) y solo te pregunta lo que es de producto o de datos.
5. **Montaje, con tu visto bueno.** Crea o completa `.coordinacion/`, `cuadrilla.json`, `AGENTS.md`, `PRODUCT.md` y,
   si hay interfaz, `DESIGN.md`. Lo que falte de infraestructura (check, e2e, stress) no se improvisa: queda como el
   hito **H0**.

Según lo que encuentre, `init` trabaja en uno de tres modos:

| Situación | Modo |
|---|---|
| No hay `.coordinacion/` | Montaje nuevo |
| Hay `.coordinacion/` propio sin `cuadrilla.json` | Adopción: se integra con lo que hay y nunca lo pisa |
| Ya hay `cuadrilla.json` (o pasas `--update`) | Actualización: compara versiones y propone los cambios |

### 2. Trabajar

```
/cuadrilla:siguiente
```

o simplemente di **«jefe, vamos con lo siguiente»**. El jefe lee `.coordinacion/`, abre el siguiente hito (o retoma el
que esté a medias) y lo lleva hasta el cierre. Tú solo intervienes en decisiones de producto o de datos, que te llegan
juntas y con una recomendación.

Un proyecto sin `.coordinacion/cuadrilla.json` no se toca: el plugin queda inerte y como mucho sugiere
`/cuadrilla:init` una vez. Los proyectos con un flujo propio siguen funcionando igual.

## Cómo trabaja

```
propietario ─ solo producto y datos
  └─ jefe ─ plan, briefs, supervisión, .coordinacion/, cierre
       ├─ planificador ──> revisor-plan        (plan cerrado y revisado antes de ejecutar)
       ├─ coordinador por área
       │    ├─ implementador (uno por tarea, en su worktree; no decide: escala)
       │    └─ revisor-codigo · revisor-diseno · revisor-docs (sesión nueva por tarea)
       └─ auditor (al cerrar cada hito; no modifica el repo)
```

El ciclo de un hito:

1. **Abrir.** El jefe lee el estado, los pendientes, las decisiones y la última auditoría.
2. **Planificar.** El planificador escribe un plan cerrado por área, con interfaces entre áreas, versiones y APIs
   verificadas, y el modelo de cada implementador y revisor. El revisor de planes busca lo que haría construir algo
   incorrecto siguiendo el plan al pie de la letra; el planificador corrige.
3. **Ejecutar.** Cada coordinador lleva su área tarea a tarea: worktree propio, TDD, revisión independiente, merge
   `--no-ff` y registro con `task-done`. Nada se mergea con hallazgos altos o medios abiertos. Toda pantalla nueva
   o rehecha pasa además por el revisor de diseño, en navegador real o simulador.
4. **Cerrar.** Revisión de diseño de toda la app, pasada de documentación y `close-milestone`, que repite check, e2e y
   stress antes de escribir `CERRADO`. Después, el auditor juzga el hito entero y sus hallazgos entran en el
   siguiente.

## Qué monta en tu proyecto

```
.coordinacion/
├── cuadrilla.json      configuración (áreas, rama base, comandos)
├── README.md           qué es cada fichero y quién lo actualiza
├── estado.md           hitos, tareas, último merge y «Por dónde continuar»
├── decisiones.md       decisiones con su porqué
├── arquitectura.md     mapa del sistema e invariantes
├── negocio.md          glosario y reglas de negocio
├── flujo-agentes.md    solo lo propio del proyecto
├── pendientes.md       lo aplazado, con el hito en que entra
├── briefs/             añadidos del proyecto a los briefs base
├── auditorias/         un informe por hito
├── evidencias/         JSON de cada DONE y CERRADO (solo los escriben los scripts)
└── scripts/            guardas copiadas del plugin
AGENTS.md               reglas para cualquier agente (CLAUDE.md lo importa)
PRODUCT.md              qué es el producto y para quién
DESIGN.md               mundo visual (solo si hay interfaz)
```

Las guardas se copian al proyecto para que funcionen aunque el plugin no esté cargado (en CI, por ejemplo).
`.coordinacion/` se versiona en git y se actualiza en el mismo commit que deja obsoleto algo de lo que dice.

## `cuadrilla.json`

```json
{
  "version": 1,
  "cuadrillaVersion": "0.1.0",
  "areas": ["BACKEND", "FRONTEND"],
  "baseBranch": "main",
  "keepBranches": ["develop", "release/*"],
  "commands": { "check": "make check", "e2e": "make e2e", "stress": null },
  "e2eTriggers": ["apps/web/src/"]
}
```

| Clave | Significado |
|---|---|
| `areas` | Una por coordinador, en mayúsculas (`^[A-Z][A-Z0-9-]*$`) |
| `baseBranch` | Rama de la que salen las tareas y a la que se mergean (`main` si falta) |
| `keepBranches` | Ramas tuyas que no son de la cuadrilla: nombre exacto o prefijo con `*` |
| `commands.check` | Check único del proyecto (lint, typecheck, tests, `evidence-check`…). Obligatorio |
| `commands.e2e`, `commands.stress` | Comando o `null`. `null` significa infraestructura pendiente de H0: el cierre queda «pendiente de H0», nunca en verde |
| `e2eTriggers` | Prefijos de ruta; si un merge los toca, `task-done` corre antes el e2e |
| `cuadrillaVersion` | Versión del plugin con la que se copiaron las guardas |

## Guardas

Se ejecutan desde la raíz del árbol principal. Códigos de salida: 0 bien, 1 comprobación fallida, 2 uso o estado
incorrecto.

| Orden | Quién y cuándo | Qué hace |
|---|---|---|
| `node .coordinacion/scripts/task-done.mjs --task "<ÁREA> TASK <id>"` | Coordinador, justo tras el merge | Comprueba que el merge nombra la tarea (`merge: <hito> <área> task <id> <título>`), corre el e2e si toca, escribe la evidencia y la línea `DONE` |
| `node .coordinacion/scripts/close-milestone.mjs --milestone <H#>` | Jefe, una vez por hito | Árbol limpio, `clean-check`, check, e2e y stress; solo si todo pasa, evidencia y `CERRADO` |
| `node .coordinacion/scripts/evidence-check.mjs` | Dentro del check del proyecto | Rechaza un `DONE` o `CERRADO` sin evidencia ni commit del script |
| `node .coordinacion/scripts/clean-check.mjs [--allow <worktree>]` | Antes de cerrar | Lista worktrees y ramas sobrantes; nunca borra nada |

La guarda es fricción y trazabilidad, no una firma: lo que se pueda falsear a mano lo vigila la revisión.

## Herdr o subagentes

El jefe detecta el entorno al arrancar y elige cómo lanzar a los demás agentes:

| Entorno | Se detecta por | Cómo se lanzan las sesiones |
|---|---|---|
| Herdr app de escritorio | `HC_TERMINAL_ID` | `hc run`, `hc wait`, `hc send`, `hc read` |
| Herdr de terminal | `HERDR_ENV=1` | `herdr agent start`, `prompt`, `wait`, `read` |
| Fuera de Herdr | — | Subagentes (Agent tool) |

Con Herdr, cada agente es una sesión de Claude visible en su panel (`claude --agent cuadrilla:<rol>`), sobre su propio
worktree. Si Herdr está instalado pero la sesión no corre dentro, el jefe te avisa y te pregunta cómo seguir.

## Agentes y skills del plugin

| Agente | Modelo | Esfuerzo | Papel |
|---|---|---|---|
| `jefe` | Opus | high | Abre, supervisa y cierra hitos; mantiene `.coordinacion/` |
| `planificador` | Opus | xhigh | Plan cerrado por área |
| `revisor-plan` | Opus | xhigh | Revisa el plan antes de ejecutarlo |
| `coordinador` | Opus | high | Lleva un área tarea a tarea |
| `implementador` | Sonnet · Haiku · Opus | high · medium · high | Ejecuta una tarea al pie de la letra. El plan fija el modelo por tarea: Haiku para lo puramente mecánico (renombrados, textos, configuración copiada del plan), Opus para la tarea que fija un patrón nuevo |
| `revisor-codigo` | Sonnet · Opus | high · xhigh | Revisión de cada tarea; Opus si toca seguridad, esquema, permisos, sesión o contrato |
| `revisor-diseno` | Opus | high | Revisión estricta de diseño en navegador o simulador |
| `revisor-docs` | Sonnet | medium | Que lo escrito siga siendo cierto |
| `auditor` | Fable | xhigh | Auditoría externa de cada cierre |

| Skill | Para qué |
|---|---|
| `cuadrilla` | Núcleo: metodología, roles, flujo de hito, revisión, diseño, modos de ejecución |
| `init` | `/cuadrilla:init`: diagnóstico y montaje |
| `siguiente` | `/cuadrilla:siguiente`: abrir o retomar el siguiente hito |
| `stack-go`, `stack-expo-rn`, `stack-nextjs`, `stack-nestjs` | Buenas prácticas y APIs vigentes de cada stack |

## Actualizar

### Publicar un cambio del plugin

1. Sube `version` en `.claude-plugin/plugin.json` siguiendo semver: parche para correcciones, menor para algo nuevo
   compatible, mayor si cambia algo que los proyectos ya montados deban adaptar (por ejemplo, `cuadrilla.json`).
   La versión es también la que `/cuadrilla:init --update` compara con la de cada proyecto.
2. Con `npm test` y `claude plugin validate ./ --strict` en verde, commit en `main` y `git push`.
3. Según cómo esté instalado en cada máquina:
   - **Opción A (GitHub)**: en una sesión, `/plugin marketplace update cuadrilla` (o, desde la terminal,
     `claude plugin marketplace update cuadrilla` y `claude plugin update cuadrilla@cuadrilla`) y reinicia la sesión.
     Sin subir `version`, Claude Code se queda con la copia cacheada aunque haya commits nuevos.
   - **Opción B (copia local)**: nada más; la siguiente sesión (o `/reload-plugins`) ya carga los ficheros nuevos.

Si prefieres que la opción A se actualice sola, actívalo en `/plugin` → **Marketplaces** → `cuadrilla` →
**Enable auto-update** (necesita las credenciales guardadas de [Instalación](#opción-a-desde-github-la-habitual)).

### Actualizar un proyecto ya montado

```
/cuadrilla:init --update
```

Compara la `cuadrillaVersion` del proyecto con la del plugin y propone copiar las guardas que cambian y las claves
nuevas de `cuadrilla.json`. No toca nada sin tu visto bueno.

## Limitaciones

- El preflight comprueba si `impeccable` y `superpowers` están **instalados**, no si están **habilitados**: un plugin
  instalado pero deshabilitado pasa la puerta. Si sus skills no aparecen, compruébalo con `claude plugin list` y
  actívalo con `claude plugin enable <plugin>`.
- Lanzado con `claude --agent cuadrilla:<rol>`, un agente no trae la skill núcleo precargada; cada agente la invoca
  al arrancar si no la tiene.
- Los agentes de plugin ignoran `permissionMode` en su configuración, por eso las sesiones se lanzan con
  `--permission-mode auto`.
- El modo `herdr` (CLI de terminal) está escrito contra su documentación, pero aún no se ha probado con el binario.

## Desarrollo

```
.claude-plugin/   plugin.json y marketplace.json
agents/           un fichero por rol
skills/           cuadrilla (núcleo y references/), init, siguiente y stack-*
scripts/          preflight y guardas, cada una con su test
templates/        lo que init copia a los proyectos
docs/             spec de diseño y registros de las pruebas de escenario
```

```sh
npm test                              # tests de las guardas (node --test)
claude plugin validate ./ --strict    # validación del plugin
```

Convenciones: código e identificadores en inglés, comentarios y documentación en español, Conventional Commits y
ninguna línea de atribución a IA en commits ni PRs. Las reglas completas para agentes están en [`AGENTS.md`](AGENTS.md).
