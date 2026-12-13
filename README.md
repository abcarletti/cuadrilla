<div align="center">

# cuadrilla

**Un equipo de agentes con método para Claude Code**

Tú decides el producto. La cuadrilla planifica, construye, revisa y audita.

![versión](https://img.shields.io/badge/versión-0.3.1-2f6f4f)
![claude code](https://img.shields.io/badge/Claude_Code-plugin-d97757)
![node](https://img.shields.io/badge/node-%E2%89%A5%2022-3c873a)
![privado](https://img.shields.io/badge/repo-privado-555)

</div>

---

## Qué es

```mermaid
flowchart TD
    P(["Propietario<br/>producto y datos"]) --> J["Jefe<br/>planifica y supervisa"]
    J --> PL["Planificador"] --> RP["Revisor de plan"]
    J --> C1["Coordinador de área A"]
    J --> C2["Coordinador de área B"]
    C1 --> I1["Implementadores"] --> R1["Revisores<br/>código, diseño y docs"]
    C2 --> I2["Implementadores"] --> R2["Revisores<br/>código, diseño y docs"]
    J --> A["Auditor<br/>cierre de hito"]
```

- 🧠 **Memoria compartida** en `.coordinacion/`: una sesión nueva sigue donde se quedó la anterior.
- ✅ **Nada se da por hecho sin pruebas**: `DONE`, `ABIERTO`, `REABIERTO` y `CERRADO` solo los escriben scripts. Un
  `CERRADO` exige muchas ejecuciones en verde sobre el mismo código (memoria de ejecuciones), cada intermitente
  repetido y ningún cambio de código desde entonces.
- 🎨 **[impeccable](https://github.com/pbakaus/impeccable) como estándar de diseño**, con revisor estricto en cada pantalla.
- 🧩 **Independiente del stack**, con skills para Go, Expo, Next.js y NestJS.

## Instalación

> Requiere Node ≥ 22, git y acceso al repo privado (clave SSH o `gh auth login` + `gh auth setup-git`).

Dentro de una sesión de Claude Code:

```
/plugin marketplace add abcarletti/cuadrilla
/plugin install cuadrilla@cuadrilla
```

Elige **user scope** y reinicia la sesión. Desde la terminal es lo mismo con:

```sh
claude plugin marketplace add abcarletti/cuadrilla
claude plugin install cuadrilla@cuadrilla --scope user
```

`impeccable` y `superpowers` son obligatorios; si faltan, `/cuadrilla:init` se para y se ofrece a instalarlos.

## Uso

| | Comando | Qué hace |
|---|---|---|
| 1️⃣ | `/cuadrilla:init` | Revisa el proyecto, te enseña lo que falta y lo monta con tu visto bueno |
| 2️⃣ | `/cuadrilla:siguiente` o «jefe, vamos con lo siguiente» | Abre o retoma el siguiente hito y lo lleva hasta el cierre |
| 🔄 | `/cuadrilla:init --update` | Pone al día un proyecto tras actualizar el plugin |

Solo te pregunta decisiones de **producto o datos**, juntas y con recomendación. Un proyecto sin
`.coordinacion/cuadrilla.json` no se toca.

## Un hito, de principio a fin

```mermaid
flowchart LR
    A["Abrir"] --> B["Planificar"] --> C["Revisar plan"] --> D["Ejecutar por tareas"] --> E["Revisión final"] --> F["Cerrar"] --> G["Auditar"]
```

Cada tarea va en su worktree, con TDD, revisión independiente y merge `--no-ff`. Nada se mergea con hallazgos altos
o medios abiertos.

## Dónde se ejecuta

| Entorno | Detección | Sesiones |
|---|---|---|
| Herdr app | `HC_TERMINAL_ID` | Una pestaña por área y un panel por tarea, con `hc` |
| Herdr CLI | `HERDR_ENV=1` | Paneles con `herdr` |
| Sin Herdr | — | Subagentes |

## Referencia

<details>
<summary><b>👥 Agentes y modelos</b></summary>

| Agente | Modelo | Papel |
|---|---|---|
| `jefe` | Opus | Abre, supervisa y cierra hitos |
| `planificador` | Opus | Plan cerrado por área |
| `revisor-plan` | Opus | Busca fallos en el plan antes de ejecutarlo |
| `coordinador` | Opus | Lleva un área tarea a tarea |
| `implementador` | Sonnet · Haiku · Opus | El plan elige por tarea: Haiku para lo mecánico, Opus para patrones nuevos |
| `revisor-codigo` | Sonnet · Opus · Haiku | Opus si toca seguridad, esquema, permisos o contrato; Haiku para confirmar correcciones mecánicas |
| `revisor-diseno` | Opus | Navegador real o simulador, claro y oscuro |
| `revisor-docs` | Sonnet | Que lo escrito siga siendo cierto |
| `auditor` | Fable | Auditoría externa de cada cierre |

</details>

<details>
<summary><b>📁 Qué monta en tu proyecto</b></summary>

```
.coordinacion/
├── cuadrilla.json     configuración
├── estado.md          dónde estamos y por dónde seguir
├── decisiones.md      qué se decidió y por qué
├── arquitectura.md    mapa del sistema
├── negocio.md         reglas de negocio
├── pendientes.md      lo aplazado
├── auditorias/        un informe por hito
├── evidencias/        pruebas de cada DONE, ABIERTO, REABIERTO y CERRADO
└── scripts/           guardas (funcionan sin el plugin)
AGENTS.md · PRODUCT.md · DESIGN.md (si hay interfaz)
```

Lo que falte de infraestructura (check, e2e, stress) no se improvisa: queda como hito **H0**.

La memoria de ejecuciones no está en el árbol: vive en `<git common dir>/cuadrilla/` (`runs.jsonl`, logs de los rojos
y estado del latido), compartida por todos los worktrees y sin versionar.

</details>

<details>
<summary><b>⚙️ <code>cuadrilla.json</code></b></summary>

```json
{
  "version": 1,
  "cuadrillaVersion": "0.3.1",
  "areas": ["BACKEND", "FRONTEND"],
  "baseBranch": "main",
  "keepBranches": ["develop", "release/*"],
  "commands": { "check": "make check", "e2e": "make e2e", "stress": null },
  "e2eTriggers": ["apps/web/src/"],
  "closing": {
    "minGreenRuns": 30, "stressSuites": 1, "repeatTimes": 50, "maxRepeatIds": 10,
    "notRunExitCodes": [129, 130, 143], "seedPattern": null, "forbiddenEnv": [], "recordEnv": [],
    "envFiles": [".env"], "versions": { "node": "node --version", "git": "git --version" }
  },
  "repeat": { "go": null, "js": null, "node": "node --test {file}", "playwright": null },
  "tests": { "expectedSkips": {} },
  "heartbeat": { "everyMinutes": 10, "staleMinutes": 20, "repeatMinutes": 30 }
}
```

- `areas`: una por coordinador, en mayúsculas.
- `commands.check`: obligatorio. `e2e` y `stress` a `null` = pendientes de H0, nunca «en verde».
- `e2eTriggers`: rutas que obligan a pasar el e2e antes de registrar una tarea.
- `keepBranches`: ramas tuyas que la limpieza no debe contar como sobrantes.
- `closing`: verdes que exige el cierre (`minGreenRuns`), veces que se repite cada prueba que falló (`repeatTimes`),
  variables que recortan las pruebas y que el cierre rechaza (`forbiddenEnv`) y ficheros de entorno que se miran
  (`envFiles`: por defecto solo `.env`; lista también `.env.local`, `.env.test`… si tu proyecto los usa).
- `repeat`: orden para repetir una prueba, por runner (`go`, `js`, `node`, `playwright`).
- `tests.expectedSkips`: saltos de pruebas que se aceptan, por fichero.
- `heartbeat`: cada cuántos minutos avisa de una rama parada y cuándo cuenta como parada.

Un `cuadrilla.json` de una versión anterior, sin las claves nuevas, sigue siendo válido: se rellenan con los valores
por defecto.

</details>

<details>
<summary><b>🛡️ Guardas</b></summary>

| Script | Quién | Qué hace |
|---|---|---|
| `task-done.mjs --task "<ÁREA> TASK <id>"` | Coordinador | Tras el merge, en la rama base (en otra sale con 2): e2e si toca, evidencia y `DONE` |
| `open-milestone.mjs --milestone <H#>` | Jefe | Abre el hito (`ABIERTO`) antes de crear sus ramas; rechaza si un cierre tiene código posterior |
| `close-milestone.mjs --milestone <H#>` | Jefe | Hito abierto, limpieza, `skip-check`, check, e2e y stress hasta el mínimo de verdes; si todo pasa, `CERRADO` |
| `reopen-milestone.mjs --milestone <H#>` | Jefe | Reabre un hito cerrado (`REABIERTO`) si entró código después o cayó un rojo |
| `run.mjs check\|e2e\|stress` | Todos | Ejecuta el comando configurado y lo registra en la memoria de ejecuciones; sale con 0 en verde, 1 en rojo (también intermitente; la salida cita el código real del comando) y 2 por uso, configuración o variables prohibidas; una ejecución interrumpida o con un código de `closing.notRunExitCodes` no se registra y sale con ese código |
| `runs.mjs status` / `explain --run <id> --reason "<motivo>"` | Todos | Verdes y rojos sin explicar del código actual; anota un rojo del entorno |
| `repeat.mjs --id <id> [--command "<orden>"]` / `--pending --milestone <H#>` | Coordinador, jefe | Repite una prueba N veces, o las que un hito aún debe |
| `skip-check.mjs [--print]` | El check | Rechaza `.only`, saltos no esperados y reintentos en la configuración del runner o por prueba o por `describe` |
| `heartbeat.mjs (--hc \| --herdr \| --exit-on-stale --as) [--once]` | Jefe, coordinador | Avisa de las ramas de tarea paradas, sin gastar tokens; sin `--once` es un proceso de larga duración |
| `evidence-check.mjs` | El check | Rechaza una línea de estado sin evidencia, código posterior a un cierre y un rojo sobre un cierre vigente |
| `clean-check.mjs` | Jefe | Lista worktrees y ramas sobrantes; no borra nada |

Viven en `.coordinacion/scripts/`. Salida: `0` bien · `1` falla · `2` uso incorrecto. Son fricción y trazabilidad, no
una firma: la memoria de ejecuciones se puede editar a mano, y eso lo vigila la revisión.

</details>

<details>
<summary><b>🚀 Publicar una versión nueva</b></summary>

1. Sube `version` con `node scripts/version.mjs set <semver>` (escribe `package.json`, `plugin.json` y `marketplace.json`).
2. `npm test` y `claude plugin validate ./ --strict` en verde → commit en `main` → `git push`.
3. En cada máquina: `/plugin marketplace update cuadrilla` y reinicia.

Sin subir `version`, Claude Code no ve los cambios. Para que se actualice solo: `/plugin` → **Marketplaces** →
`cuadrilla` → **Enable auto-update**.

</details>

<details>
<summary><b>🧪 Probar cambios sin publicar</b></summary>

Instala desde la copia local; carga los ficheros tal cual, sin caché:

```
/plugin marketplace remove cuadrilla
/plugin marketplace add ~/Proyectos/cuadrilla
/plugin install cuadrilla@cuadrilla
```

Local y GitHub comparten el nombre `cuadrilla`: hay que quitar uno para poner el otro. Si no, sale
`Cannot add marketplace "cuadrilla": its source doesn't match its extraKnownMarketplaces entry`.

</details>

<details>
<summary><b>⚠️ Limitaciones</b></summary>

- La puerta comprueba que `impeccable` y `superpowers` estén instalados, no habilitados. Si sus skills no aparecen,
  revisa `/plugin`.
- Sin clave SSH, exporta `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` para instalar y actualizar desde `/plugin`.
- El modo Herdr CLI aún no se ha probado con el binario real.

</details>

## Desarrollo

```sh
npm test                              # 362 tests de las guardas
claude plugin validate ./ --strict    # validación del plugin
```

`agents/` roles · `skills/` metodología y stacks · `scripts/` guardas · `templates/` lo que copia `init` · reglas en
[`AGENTS.md`](AGENTS.md).
