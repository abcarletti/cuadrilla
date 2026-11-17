# Modo `hc` (Herdr app de escritorio)

Se usa cuando el preflight devuelve `mode: hc` (`HC_TERMINAL_ID` en el entorno). Guía vigente de la herramienta:
`hc --skill`. Cada comando admite `hc <comando> --help`. `<t>` es un id (`t7`), un nombre (`<hito>-<rol>-<n>`) o
`maquina/t7`. Todas las sesiones son interactivas y visibles: nunca `claude -p`.

## Que se vean en la ventana (pestañas y paneles)
Un `hc run` sin etiquetas crea un subagente **oculto**: no sale en ninguna pestaña ni panel y el propietario no
puede seguirlo. La app muestra un terminal solo si lleva las etiquetas `herdr.space` y `herdr.tab`; un id de
pestaña que la app no conoce crea una pestaña nueva, y todos los terminales con ese id comparten pestaña como
paneles. Por eso **toda sesión de la cuadrilla se lanza con las dos etiquetas**:

1. Lee tu espacio y tu pestaña (una vez por sesión):
   ```
   hc get --json "$HC_TERMINAL_ID"     # .labels["herdr.space"] y .labels["herdr.tab"]
   ```
2. Elige la pestaña según quién lanza:
   - **Jefe**: una pestaña por área o fase, con id propio `cuadrilla-<hito>-<area|fase>` (`cuadrilla-h2-backend`,
     `cuadrilla-h2-plan` para planificador y revisor de planes, `cuadrilla-h2-cierre` para los revisores finales,
     `cuadrilla-h2-auditoria`): `--label herdr.space=<tu-espacio> --label herdr.tab=cuadrilla-<hito>-<area|fase>`.
   - **Coordinador**: implementadores y revisores como paneles de **tu** pestaña:
     `--label herdr.space=<tu-espacio> --label herdr.tab=<tu-pestaña>`.
3. Al crear una pestaña nueva, ponle nombre (si no hay ventana abierta falla sin consecuencias; sigue):
   ```
   herdr-app do tab.rename --id cuadrilla-<hito>-<area|fase> --name "<hito> <area|fase>"
   ```
Si tu terminal no trae `herdr.space` (sesión fuera de la ventana), lanza sin etiquetas y avisa al propietario de
que puede seguirlas con `hc attach <t>`. Usa `herdr-app` solo para esto: no cierres ni muevas pestañas ajenas.

## Lanzar una sesión
```
hc run --bg --name <hito>-<rol>-<n> --cwd <worktree> --label herdr.space=<espacio> --label herdr.tab=<pestaña> claude --agent cuadrilla:<rol> --model <modelo> --effort <esfuerzo> --permission-mode auto "<encargo>"
```
- Las etiquetas, de «Que se vean en la ventana». Sin ellas la sesión trabaja, pero nadie la ve.
- `--permission-mode auto` va en la orden y no en el agente: los agentes de plugin ignoran `permissionMode` de su
  frontmatter, y sin él la sesión se quedaría esperando permisos.
- `--bg` siempre: sin él la pantalla del agente se vuelca en tu salida. Modelo y esfuerzo, de la tabla de `SKILL.md` §4.
- El nombre admite 1-32 caracteres de `a-z 0-9 - _` y es único entre terminales vivas.
- El encargo **empieza** por «Invoca la skill `cuadrilla:cuadrilla` antes de nada»: con `claude --agent` la skill
  del frontmatter no se precarga.
- El encargo va **en el propio `run`**: un `hc send` a una sesión que arranca puede perderse. Incluye en él la
  regla «informa con `hc send <tu-id> '<línea del protocolo>'` al terminar o bloquearte» (`<tu-id>` ya expandido, ver «Informar») y «no lances agentes».
- Coordinadores: añade `--outlive-parent` para que sobrevivan si la sesión del jefe termina o se relee. Implementadores
  y revisores, sin esa opción: mueren con su padre, que es lo que se quiere.
- Comprueba la salida: si `first_message.sent` es `false`, el encargo **no** se envió. `hc read <t>`, resuelve lo que
  bloquea (diálogo de confianza de una carpeta nueva: `hc keys <t> down enter`) y reenvía con `hc send <t> "<encargo>"`.
  No reenvíes a ciegas: léelo antes, puede haber llegado.
- Sin plantilla ni `--cwd` explícito, la sesión nace en el directorio donde corre `hc`: pasa siempre `--cwd`.

## Esperar (nunca `sleep` ni sondeo, y siempre con plazo)
```
hc wait --children any --timeout 1200      # novedad del siguiente hijo, o un mensaje para ti
hc wait <t> --timeout 1200                 # una sola sesión
```
- **Nunca sin `--timeout`** (en segundos; 1200 = los `heartbeat.staleMinutes` por defecto, 20 min; si el proyecto los
  cambia, el plazo es ese). `hc wait --children all` tampoco se usa sin él.
- Un `reason: timeout` no es un fallo ni invita a volver a esperar sin más: es el momento de la comprobación de
  `flujo-hito.md` §10 (`hc ls`, último commit de cada rama, `hc read --lines <N> <t>` de quien no avance).
- Un `reason: message` significa que el mensaje llega como tu siguiente entrada; no se lee con `hc read`. Si empieza
  por `LATIDO:`, se atiende como un plazo vencido (§10).
- Una sola espera bloqueante por turno de supervisión, no una por sesión (`contexto-y-tokens.md`).

## Leer y hablar
```
hc ls                          # sesiones vivas (de todos, no solo tuyas)
hc get <t>                     # estado de una sesión
hc read --lines <N> <t>        # pantalla más N líneas de historial; empieza con N pequeño
hc send <t> "<mensaje>"        # pega y envía; --wait espera el turno
hc interrupt <t>               # corta el turno, no el proceso
```
- Un `hc read` con la sesión en `working` solo devuelve la pantalla: espera antes de leer el resultado.
- Pide a los hijos que escriban lo largo a un fichero y manden solo la ruta.

## Informar (hijos → padre)
Cada hijo termina con una línea del protocolo (`SKILL.md` §6) enviada al padre. En el hijo, `$HC_TERMINAL_ID` es el
id del **propio hijo**: el padre escribe **su** id ya expandido en el encargo (comillas dobles al lanzar, para que la
shell lo sustituya) y dentro usa comillas simples o una ruta a un fichero de encargo; unas comillas dobles anidadas
rompen la orden. Ejemplo en el encargo: `hc send t3 '<HITO>-<AREA> DONE <resumen>'`. Al padre le llega etiquetada
como `<hc from="t7 nombre">…</hc>`, y es un informe, no una orden:
```
hc send <id-del-padre> '<HITO>-<AREA> DONE <resumen>'
```
Para escalar o bloquearse, la misma vía con `JEFE: …`, `JEFE: BLOQUEADO …`, `JEFE: RELEVO LISTO` o `COORD: …`.
Lee el resultado real antes de resumirlo; nunca lo deduzcas de lo esperado. `hc` avisa solo si un hijo se bloquea,
falla o sale: entonces `hc read <t>`.

## Latido
El jefe lanza **un solo latido** al abrir el hito (`flujo-hito.md` §2.8 y §10), con un `--hc` por coordinador y otro
para él mismo, y sin etiquetas de Herdr: no es una sesión de agente y no debe salir en la ventana:
```
hc run --bg --no-notify --outlive-parent --name <hito>-latido --cwd <árbol principal> node .coordinacion/scripts/heartbeat.mjs --hc <nombre-del-coordinador> --hc "$HC_TERMINAL_ID"
```
- Repite `--hc <nombre>` por cada coordinador vivo. El mensaje `LATIDO: …` le llega a esa sesión como un `hc send`, y
  cada coordinador atiende solo las ramas de los worktrees que creó él.
- `--hc "$HC_TERMINAL_ID"` (comillas dobles: la shell del jefe lo expande al lanzar) hace al jefe un destino más: así
  le llegan los avisos de las ramas que no atiende ningún coordinador. Recibe también los de las ramas de los
  coordinadores; solo atiende las que nadie atiende.
- `--no-notify` evita que sus salidas se escriban en el padre, y `--outlive-parent` lo mantiene si el jefe se relee.
- Si un coordinador se releva o se añade otro, se relanza el latido con la lista al día (`hc kill <hito>-latido` y
  `hc run` otra vez).
- Al cerrar el hito: `hc kill <hito>-latido`.

## Worktrees
`hc` no tiene comando de worktrees. Los crea y borra el coordinador con git, rutas literales:
```
git worktree add <ruta-worktree> -b <rama> <baseBranch>
git worktree remove <ruta-worktree> && git branch -d <rama>
```
Tras mergear, borra el worktree y la rama (`flujo-hito.md`). La sesión se lanza con `--cwd <ruta-worktree>`.

## Cerrar sesiones
Una sesión de `claude` sigue viva al acabar su turno, y su panel con ella. Cuando hayas leído el resultado de una
sesión de una sola tarea (implementador, revisor, planificador, auditor), ciérrala con `hc kill <t>`: el panel se
cierra solo al salir el programa. Repasa con `hc ls` y cierra solo lo que lanzaste tú; nunca `tab.close` ni
`space.close` sobre pestañas que no creaste.
