# Cuadrilla 1.0: una metodología agnóstica de herramienta y de modelo

Fecha: 2026-12-13. Estado: aprobado. El propietario eligió el enfoque A y dio la autorización general para seguir el 2026-12-13.

## 1. Intención

Hoy la cuadrilla es un plugin de Claude Code: 9 agentes `cuadrilla:<rol>`, órdenes `claude --agent … --model …` y dependencia de superpowers. El propietario quiere que:

- defina **cómo se trabaja** (qué es un hito, una tarea, una revisión o un cierre, y cuándo está terminado), y no **quién** lo hace;
- funcione con cualquier herramienta de agentes (Claude Code, opencode, Codex…) y con cualquier modelo;
- tenga un **jefe autónomo**, que puede ser cualquiera de esas herramientas: mira qué ejecutores hay y reparte el trabajo. Con uno solo, todo va a ese; con varios, los combina y los hace hablar entre sí por Herdr;
- deje superpowers, pero conserve su forma de trabajar: TDD, un plan cerrado antes del código y verificar antes de dar algo por hecho;
- se aligere según «Unhobbling agent harnesses» (Lance Martin, 2026-12-08): menos pasos prescritos, menos revisión intermedia, sin roles fijos por organigrama, objetivo, porqué y criterio de terminado en lugar de rituales, y medir antes y después.

**Por qué ahora.** Los modelos ya no necesitan buena parte del andamiaje, y la medida de H10 de Tavertti dice dónde se va el gasto (unos 257 $, 166 sesiones y 24 h de reloj):

| Partida | Peso |
|---|---|
| Relectura de contexto en caché | 51 % del coste |
| Implementadores | 41 % |
| Revisiones (75 sesiones) | ~28 % |
| Coordinadores, contando 5 relevos | 11 % |
| Haiku en 11 tareas mecánicas | 0,40 $ en total |

## 2. Objetivos, no objetivos y antiobjetivos

**Objetivos**
1. El jefe y cada trabajador pueden ser cualquier herramienta registrada.
2. Un registro de ejecutores por máquina, que se detecta solo y el propietario solo retoca.
3. Asignación autónoma de cada tarea según lo que necesita, con el propietario capaz de forzarla.
4. La calidad la garantizan las guardas mecánicas (scripts de Node), no la obediencia del modelo.
5. Menos coste por hito que H10, medido con la misma herramienta.
6. Los proyectos que ya usan la 0.6 (Tavertti) migran sin perder `.coordinacion/` ni su historial.

**No objetivos**
- Un orquestador programado que lleve el ciclo por código (el enfoque B, descartado).
- Soportar herramientas sin terminal (IDE sin CLI).
- Paralelismo entre ejecutores sin Herdr. Sin Herdr hay un solo ejecutor, que usa sus subagentes propios si los tiene.

**Antiobjetivos** (aunque funcione, sería un fracaso si):
- el propietario vuelve a ser quien detecta un problema técnico;
- se pierden las garantías de hoy: revisión independiente antes de cada merge, un check verde de quien mergea, evidencias `DONE` y `CERRADO` sin mano humana, revisión global de diseño y auditor al cierre;
- un modelo distinto de Claude rompe un hito porque las instrucciones solo tenían sentido para Claude;
- el método crece de nuevo hasta ser más largo que hoy.

## 3. Restricciones

- **Reglas del propietario, que no cambian:**
  - ninguna atribución a IA en commits ni PR;
  - nada de `rm -rf` con variables;
  - horas sacadas de `date`;
  - al propietario solo se le pregunta producto o datos;
  - revisión independiente por tarea;
  - revisión global de diseño en hitos con UI;
  - auditoría de cada cierre;
  - no se le enseña la app a medio hito.
- **Herramientas en esta máquina:**
  - `claude` (Claude Code);
  - `opencode`, con el proveedor `github-copilot` (Claude, GPT y Gemini por la suscripción de Copilot) y modelos gratuitos de `opencode/*`;
  - `hc` (Herdr).
  Codex no está instalado: el registro debe admitirlo cuando lo esté.
- **Herdr (`hc`) lanza cualquier CLI** como terminal visible con `hc run`. `hc send` pega texto en otro terminal y `hc wait` espera con plazo. Es la vía común entre herramientas.
- **Los scripts de guardas** (`run`, `runs`, `repeat`, `task-done`, `open-`, `close-` y `reopen-milestone`, `evidence-check`, `skip-check`, `heartbeat`, `clean-check`) son Node puro y no dependen de Claude.
- **Las skills de stack** (`stack-go`, `stack-nextjs`…) son conocimiento y se conservan. Impeccable sigue siendo un requisito solo en proyectos con UI: es conocimiento de diseño y un detector, no un proceso.

## 4. Enfoques considerados

| Enfoque | Qué es | Ventajas | Costes | Decisión |
|---|---|---|---|---|
| **A. Metodología portátil** | Documentos Markdown más los scripts de Node; adaptadores finos por herramienta; registro de ejecutores; Herdr para lanzar y avisar; estado compartido en git y `.coordinacion/` | Lo más agnóstico y ligero; encaja con el artículo (en el caso de Fermat bastaron git y una base de datos compartida para coordinarse) | Cada herramienta interpreta las instrucciones a su manera; la red de seguridad son las guardas | **Elegido por el propietario** (2026-12-13) |
| B. Orquestador propio en Node | Un programa lleva el ciclo y llama a los modelos como trabajadores | Lo más predecible | Andamiaje rígido que el artículo desaconseja; mucho más que construir; cada cambio de proceso es código | Descartado |
| C. Seguir como plugin de Claude Code con ejecutores externos | El jefe siempre es Claude | Poco trabajo | Incumple «el jefe puede ser cualquiera» | Descartado |

## 5. El diseño

### 5.1 Estructura del repositorio

```
cuadrilla/
  CUADRILLA.md            entrada única: qué es, cómo arrancar como jefe y como trabajador (≤ 120 líneas)
  metodo/
    ciclo.md              abrir, ejecutar, cerrar un hito; relevos; vuelta atrás
    trabajo.md            TDD, plan cerrado, verificar antes de dar por hecho, depurar por la causa, worktrees
    revision.md           qué juzga una revisión y con qué criterio se mergea
    diseno.md             revisión global de diseño
    coordinacion.md       .coordinacion/ y cuadrilla.json
    reparto.md            registro de ejecutores y cómo asigna el jefe
    encargos/             plantillas de encargo: tarea, revision, plan, revision-plan, diseno-global, docs, auditoria
  stacks/                 las skills de stack actuales, como Markdown llano
  scripts/                guardas actuales + ejecutores.mjs + medir.mjs
  adaptadores/
    claude-code/          plugin (.claude-plugin, una skill «cuadrilla» que remite a CUADRILLA.md, órdenes init y siguiente)
    opencode/             órdenes y fragmento de AGENTS.md que remite a CUADRILLA.md
    codex/                fragmento de AGENTS.md y prompts
```

Los 9 agentes `cuadrilla:<rol>` desaparecen. Un rol deja de ser un agente de una herramienta y pasa a ser un **encargo**: un fichero de `metodo/encargos/` que el jefe rellena y entrega a cualquier ejecutor. Los adaptadores no llevan lógica: dicen dónde está `CUADRILLA.md` y cómo se instala el método en esa herramienta.

### 5.2 Registro de ejecutores

**Fichero por máquina:** `~/.config/cuadrilla/ejecutores.json`. Lo crea y lo actualiza `node scripts/ejecutores.mjs detectar`, que:
- busca los binarios conocidos (`claude`, `opencode`, `codex`, `gemini`, `cursor-agent`);
- lista sus modelos (`opencode models`, la lista fija de Claude Code);
- conserva lo que el propietario haya retocado.

```json
{
  "ejecutores": {
    "claude": {
      "orden": "claude --model {modelo} --effort {esfuerzo} --permission-mode auto \"Lee y ejecuta {encargo}\"",
      "pago": "suscripcion",
      "niveles": { "ligero": "haiku", "medio": "sonnet", "fuerte": "opus", "maximo": "fable" }
    },
    "opencode-copilot": {
      "orden": "opencode --model github-copilot/{modelo} --prompt \"Lee y ejecuta {encargo}\"",
      "pago": "suscripcion",
      "niveles": { "ligero": "gpt-5.4-nano", "medio": "gemini-4-carbon", "fuerte": "gpt-6-astra" }
    },
    "opencode-gratis": {
      "orden": "opencode --model opencode/{modelo} --prompt \"Lee y ejecuta {encargo}\"",
      "pago": "gratis",
      "niveles": { "ligero": "deepseek-v4.1-flash-free" }
    }
  },
  "proveedor": { "claude": "anthropic", "opencode-copilot": "por-modelo", "opencode-gratis": "por-modelo" }
}
```

Los modelos de este ejemplo son ilustrativos. La propuesta de `detectar` y la elección final las revisa el propietario la primera vez. Después, solo cuando aparece un ejecutor nuevo.

**Por proyecto**, `cuadrilla.json` puede:
- limitar los ejecutores (`ejecutores.permitidos`);
- fijar preferencias (`ejecutores.preferir`: por ejemplo, el implementador de `diseno` siempre `claude`).

### 5.3 Cómo reparte el jefe

1. **El plan dice qué necesita cada tarea, no quién la hace.** Cada tarea lleva:
   - `nivel`: `ligero`, `medio`, `fuerte` o `maximo`;
   - `tipo`: `mecanica`, `patron`, `seguridad`, `diseno`, `docs` u `otro`.
2. **Política por defecto.** El jefe la sigue y la puede romper dando el motivo:
   - **Coste:** gratis antes que suscripción, y suscripción antes que pago por uso, siempre que el ejecutor tenga el nivel pedido.
   - **Revisión independiente:** la revisión va a otro **proveedor** de modelo que el que implementó, cuando lo hay. Si no, a otro modelo del mismo proveedor. Si solo hay un modelo, a otra sesión.
   - **Tareas `seguridad`:** su revisión es de nivel `fuerte` o más.
   - **Auditor:** el de nivel más alto disponible, de otro proveedor que el que hizo la mayor parte del hito.
   - **Tareas `diseno`:** a un ejecutor con impeccable instalado.
   - **Nivel `fuerte` en implementación:** como mucho una tarea por hito, la que fija un patrón (igual que hoy).
3. **Lo que diga el propietario manda.** Puede ser por mensaje («esta vez Codex implementa») o en `cuadrilla.json`.
4. **El jefe apunta cada asignación** en `.coordinacion/asignaciones.jsonl`, con:
   - tarea, rol, ejecutor y modelo;
   - si salió verde a la primera;
   - hallazgos de la revisión por gravedad;
   - duración y coste, si el ejecutor lo expone.

   Antes de repartir lee el historial: un ejecutor que deja hallazgos medios o altos en un tipo de tarea deja de recibir ese tipo. Ese «aprendizaje» es una regla escrita, no un modelo.

### 5.4 Lanzar, avisar y coordinarse

- **Lanzar.** Toda sesión se lanza con `hc run --bg --cwd <worktree> --label herdr.space=… --label herdr.tab=…`, seguida de la `orden` del registro. El encargo va **en un fichero** (`.coordinacion/encargos/<hito>-<id>.md`, fuera de git) y la orden solo dice «lee y ejecuta ese fichero». Cualquier herramienta lee ficheros, y así no se rompe el escapado de comillas.
- **Avisar.** El fin de un turno se avisa con `hc send <padre> '<línea de protocolo>'`, con el mismo protocolo de hoy: `DONE`, `JEFE: …`, `JEFE: BLOQUEADO …`. El texto largo va a un fichero.
- **La verdad está en git y en `.coordinacion/`**, no en los mensajes: ramas, commits, líneas `DONE` y la memoria de ejecuciones. Un trabajador que pierde un mensaje lo recupera leyendo el estado. Es la lección del caso de Fermat.
- **Permisos sin vigilancia** (decisión del jefe del 2026-12-13, con la autorización general del propietario).
  - Claude Code corre con `--permission-mode auto`.
  - Los demás ejecutores corren en su modo interactivo, con una lista de permisos por proyecto que escribe `init`. En opencode, el bloque `permission` de `opencode.json`:
    - **Permitido:** editar y lanzar órdenes dentro del worktree.
    - **Negado:** `git push`, `rm -rf`, `sudo`, `docker volume`/`system prune` y ficheros fuera del worktree.
    - **Lo demás:** «preguntar». Si un permiso pendiente deja la sesión parada, el latido lo detecta y avisa al jefe.
  - Nunca `--dangerously-skip-permissions`.
  - La sesión sigue viva para recibir `hc send`.
- **Sin Herdr**, el jefe trabaja con un solo ejecutor: el suyo, con sus subagentes si los tiene. Lo dice al empezar.

### 5.5 Roles, más delgados

| Rol | Qué cambia frente a la 0.6 |
|---|---|
| Jefe | Planifica, o encarga planes si el hito es grande. Reparte, revisa las asignaciones, mergea o delega el merge, cierra y resume. Sigue sin implementar. |
| Coordinador | **Deja de ser fijo.** Solo se usa con dos o más áreas en paralelo y más de 6 tareas por área. Si no, el jefe lanza directamente al trabajador y al revisor de cada tarea y hace el merge con `task-close`. |
| Trabajador (implementador) | Una tarea, en su worktree, con TDD. Se verifica a sí mismo con las pruebas de lo que toca. Ante un hueco del plan, para y escala. |
| Revisor | **Una** revisión independiente por tarea, de otro proveedor si lo hay. Los hallazgos altos y medios los corrige el trabajador. La confirmación la hace el mismo revisor si sigue vivo; si no, una sesión `ligera`. |
| Planificador y revisor de plan | Igual que hoy: un planificador por área en hitos grandes y una pasada de revisión de plan. |
| Revisor global de diseño | Igual, al cierre de hitos con UI. Una segunda pasada solo si la primera deja hallazgos altos. |
| Pasada de docs | **Se integra** en la revisión de cada tarea: «¿lo escrito sigue siendo cierto?» ya está en la checklist. En el cierre se queda solo `pendientes-check`. |
| Auditor | Igual. |

### 5.6 Lo que queda de superpowers

`metodo/trabajo.md` recoge en unas 2 páginas, como criterios y no como rituales:
- TDD: la prueba que falla primero;
- plan cerrado: ningún «valorar», «decidir» ni «o bien» en lo que ejecuta otro;
- verificar con evidencia antes de decir «hecho»;
- depurar por la causa, no por el síntoma;
- worktree por tarea y commits pequeños.

Desaparecen:
- la puerta de superpowers del preflight;
- las referencias por nombre a sus skills;
- el brainstorming obligatorio: el jefe pregunta al propietario lo de producto, sin ritual;
- el formato fijo de `writing-plans`: las plantillas de `encargos/` dicen qué debe tener un plan.

### 5.7 Cómo se escriben las instrucciones

- Cada documento empieza por su objetivo, su porqué y su criterio de terminado.
- Los pasos se fijan solo donde el orden importa: el cierre, el merge y la evidencia.
- Sin «MUST», «IMPORTANT» ni mayúsculas de énfasis. Las reglas del propietario llevan su porqué.
- Cada encargo dice los límites reales: plazo de reloj y, si el ejecutor lo expone, presupuesto. Dice también cómo avisar de un problema: `JEFE: BLOQUEADO …`.
- Tope de longitud: `CUADRILLA.md` ≤ 120 líneas, cada `metodo/*.md` ≤ 150 y cada encargo ≤ 60. Hoy, contando agentes y referencias, son unas 2.000 líneas; el objetivo es menos de la mitad.
- Nada específico de Claude fuera de `adaptadores/claude-code/` (modelos, `--agent`, Agent tool, skills). Lo comprueba una prueba que busca esos términos.

### 5.8 Guardas: lo que se mueve al método

En la 0.6 cada proyecto reinventaba lo que sigue. En la 1.0 pasa a los scripts de la cuadrilla, configurable en `cuadrilla.json`:
- el cierre de una tarea: `task-close` con `merge-check-guard` (comprobar que hay un check verde del árbol del merge);
- los commits del jefe bajo el cerrojo `merge`;
- `pendientes-check` con `--opening` y `--closing`;
- `quiet-check` dentro de `close-milestone`;
- `repeat` con la semilla del stress.

Además entran **todas** las peticiones genéricas de Tavertti, que están en la rama `docs/peticiones-tavertti` de este repo, `docs/peticiones/2026-12-09-tavertti.md`. Entre otras:
- `task-done --sha` y `--covered-by`;
- el hook `pre-commit` sin hito abierto;
- `commands.cleanCheck` en el cierre;
- `close-milestone` exige «Hecho» en `estado.md`;
- `run.mjs` marca como sospechosa una ejecución que multiplica su plazo.

Lo que es propio de Tavertti (sus `make`, sus procesos) no entra.

**Decisión del jefe:** `run-with-deadline.mjs` (plazos y cerrojos `check`, `e2e`, `merge` y `smoke`) y los hooks `pre-commit` y `pre-merge-commit` pasan a la cuadrilla. Cada proyecto declara sus órdenes en `cuadrilla.json`: `commands.check`, `e2e`, `stress`, `quietCheck` y `cleanCheck`, como hoy. Así las guardas no conocen `make` y `init --update` solo añade claves.

### 5.9 Medir

**Decisión del jefe: la vara de medir.** Para comparar con H10, todo se valora en **dólares equivalentes de la API**: tokens de cada modelo por su precio público, aunque ese ejecutor vaya por suscripción o sea gratis. Además se informa de:
- tokens;
- horas de reloj;
- en Copilot, las peticiones premium consumidas.

Lo que cuenta para el objetivo 5 es el dólar equivalente por tarea mergeada. Lo demás explica el resultado.

`scripts/medir.mjs --desde <fecha> --hasta <fecha>` lee los registros de cada ejecutor que los exponga: los `.jsonl` de Claude Code y la base de opencode en `~/.local/share/opencode`. Da coste, tokens y horas por rol, ejecutor y modelo, y lo cruza con `asignaciones.jsonl`.

- La línea base es H10 de Tavertti: 257 $, 166 sesiones y 24 h.
- La 1.0 se juzga con H11: menos coste por tarea mergeada, sin más hallazgos de la auditoría.

### 5.10 Arranque del jefe y diseño fuera de Claude

- **Decisión del jefe sobre el arranque.** El propietario abre al jefe a mano en una pestaña de Herdr, con la herramienta que quiera, y le habla ahí. Cada adaptador trae dos órdenes con el mismo efecto:
  - `siguiente`: abrir el siguiente hito;
  - `init`: montar o actualizar la cuadrilla en un proyecto.

  En Claude Code son skills del plugin; en opencode, órdenes de `.opencode/command/`; en Codex, prompts.
- **Decisión del jefe sobre el diseño.** impeccable es Markdown más un CLI (`npx impeccable`), y Playwright es un servidor MCP que opencode también admite. El adaptador de opencode los configura (MCP de Playwright en `opencode.json` y la ruta de las skills de impeccable), así que las tareas `diseno` y la revisión global no quedan atadas a Claude. Hasta que ese adaptador esté probado, el reparto manda lo de diseño a `claude`.

### 5.11 Migración y orden de trabajo

**Decisión del jefe sobre el calendario:** H11 de Tavertti espera a los pasos 1 a 4. Sus planes ya están escritos y revisados, así que no se pierde trabajo. Se abre con la 1.0, y `init --update` nunca corre con un hito abierto.

1. **Método:** `CUADRILLA.md`, `metodo/` y `encargos/`, reescritos y recortados desde la 0.6.
2. **Registro y reparto:** `ejecutores.mjs` y `reparto.md`, con sus pruebas.
3. **Guardas movidas** desde Tavertti (5.8), con pruebas.
4. **Adaptador de Claude Code.** El plugin se queda como envoltorio fino, con `init --update` de 0.6 a 1.0. `cuadrilla.json` gana el bloque `ejecutores`; `.coordinacion/` no cambia.
5. **Adaptador de opencode.**
6. **Piloto:** una tarea pequeña de H11 implementada con opencode-copilot y revisada con Claude.
7. **H11 de Tavertti entero con la 1.0.** Los planes de H11 ya escritos traen el modelo por tarea; al migrar, se traduce a `nivel` y `tipo` (opus a `fuerte`, sonnet a `medio`, haiku a `ligero`).

Versión 1.0.0, porque rompe la interfaz: los agentes `cuadrilla:<rol>` desaparecen.

## 6. Lo que se deja al constructor

- El texto exacto de cada documento y de cada encargo, dentro de los topes.
- Cómo detecta `ejecutores.mjs` los modelos de cada herramienta, y la lista fija de Claude Code.
- El formato interno de `asignaciones.jsonl`, con al menos los campos de 5.3.
- Cómo se instala el método en opencode y en Codex: órdenes propias o fragmento de `AGENTS.md`.
- La sintaxis concreta de las órdenes de cada CLI, verificada con su `--help`.
