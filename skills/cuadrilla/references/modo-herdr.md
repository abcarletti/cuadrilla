# Modo `herdr` (multiplexor CLI)

Se usa cuando el preflight devuelve `mode: herdr` (`HERDR_ENV=1`, sin `HC_TERMINAL_ID`). Guía: skill `herdr`
(`herdr --help` y `herdr agent` muestran la sintaxis instalada, que manda). No ejecutes `herdr` a secas: abre la
interfaz. Los ids (`w1`, `w1:p1`) los da la respuesta JSON de cada comando: no los inventes.

## Lanzar una sesión
1. Panel hermano sin quitar el foco al propietario:
   ```
   herdr pane split --current --direction right --cwd <worktree> --no-focus
   ```
   El id sale de `.result.pane.pane_id`. `right` en paneles anchos, `down` en estrechos; no encadenes divisiones
   del mismo sentido.
2. Arrancar el agente en ese panel (debe estar en el prompt de la shell), con rol, modelo y esfuerzo explícitos:
   ```
   herdr agent start <hito>-<rol>-<n> --kind claude --pane <pane-id> -- --agent cuadrilla:<rol> --model <modelo> --effort <esfuerzo> --permission-mode auto
   ```
   Nombre: `[a-z][a-z0-9_-]{0,31}`, único entre agentes vivos. Modelo y esfuerzo, de la tabla de `SKILL.md` §4.
   `--permission-mode auto` va en la orden y no en el agente: los agentes de plugin ignoran `permissionMode` de su
   frontmatter, y sin él la sesión se quedaría esperando permisos.
3. Diálogo de confianza en una carpeta nueva: `herdr agent send-keys <nombre> down enter`.
4. Enviar el encargo. **Empieza** por «Invoca la skill `cuadrilla:cuadrilla` antes de nada» (con
   `claude --agent` la skill del frontmatter no se precarga) e incluye «no lances agentes» y el formato de la línea
   final del protocolo:
   ```
   herdr agent prompt <nombre> "<encargo>"
   ```
   Con `--wait --timeout <ms>` espera al primer estado asentado (`--timeout` solo con `--wait`). Un
   `agent_blocked` o un `timeout` no prueban que no llegara: lee antes de reenviar.

## Esperar sin consumir, siempre con plazo
```
herdr agent wait <nombre> --until working --timeout 1200000; herdr agent wait <nombre> --timeout 1200000
```
El plazo va en **milisegundos** (sintaxis de la skill `herdr`): 1200000 son los 20 minutos de
`heartbeat.staleMinutes` por defecto; nunca sin `--timeout`. Se lanza en segundo plano y se lee el panel al
despertar. `herdr agent wait` espera a un solo agente y no hay espera múltiple. Con varios hijos: un `herdr agent wait
<nombre>` en segundo plano por hijo, y atiende al primero que vuelva (`contexto-y-tokens.md`). Sin sondeo ni `sleep`.
Si vence el plazo, es el momento de la comprobación de `flujo-hito.md` §10 (`herdr agent list`, último commit de cada
rama, `herdr agent read <nombre> --source recent-unwrapped --lines <N>` de quien no avance), no de esperar de nuevo a
ciegas.

## Latido
El jefe lanza, en segundo plano (Bash con `run_in_background`), **un solo** proceso con un `--herdr` por coordinador
y otro para él mismo (`flujo-hito.md` §2.8 y §10); el mensaje `LATIDO: …` llega a cada uno con `herdr agent prompt`, y
cada coordinador atiende solo las ramas de los worktrees que creó él:
```
node .coordinacion/scripts/heartbeat.mjs --herdr <coordinador-1> --herdr <coordinador-2> --herdr <jefe>
```
`<jefe>` es el nombre con que la sesión del jefe aparece en `herdr agent list`: así le llegan los avisos de las ramas
que no atiende ningún coordinador (recibe también los de las demás y solo atiende las que nadie atiende). Si el jefe no
figura en esa lista, no hay destino para él: lo que cubre esas ramas es el plazo de su propia espera.
Si un coordinador se releva o se añade otro, se para el proceso (`TaskStop` sobre su tarea en segundo plano) y se
relanza con la lista al día. Al cerrar el hito, se para igual.

## Leer y hablar
```
herdr agent list
herdr agent get <nombre>
herdr agent read <nombre> --source recent-unwrapped --lines <N>
herdr agent prompt <nombre> "<mensaje>"      # p. ej. «BACKEND: contrato mergeado en la rama base (<sha>)»
herdr agent send-keys <nombre> esc
```
Los hijos informan **terminando su turno** con la línea del protocolo (`SKILL.md` §6): el padre la lee con
`herdr agent read`. Entre coordinadores, con `herdr agent prompt <otro> "<AREA>: <aviso>"`. Estados:
`idle`/`done` listos, `blocked` pide input (léelo con `read`), `unknown` no prueba que haya terminado.

## Worktrees
```
herdr worktree create --cwd <repo> --branch <rama> --base <baseBranch> --path <ruta-worktree> --no-focus
herdr worktree remove <ruta-worktree> && git branch -d <rama>
```
(`git worktree add` y `git worktree remove` sirven igual.) Tras mergear, se borran worktree y rama.

## Seguridad
Usa `--no-focus` y ids o nombres explícitos. No cierres paneles, pestañas ni espacios que no creaste. Nunca
`herdr server stop` desde una sesión viva.
