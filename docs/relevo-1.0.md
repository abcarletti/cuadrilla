# Relevo: cuadrilla 1.0

Escrito el 2026-12-13 por la sesión jefe de Tavertti, que deja este trabajo. Desde aquí lo lleva la sesión de este repositorio. La cuadrilla tiene que funcionar bien para **cualquier** proyecto y tarea: Tavertti es un usuario más y su fuente principal de experiencia, no el caso de diseño.

## Qué hay
- **Diseño aprobado por el propietario** (enfoque A, metodología portátil): `docs/diseno/2026-12-13-cuadrilla-agnostica.md`. Contiene ejemplos y cifras de Tavertti (la medida de H10, H11 como piloto): léelos como ejemplos y generalízalos donde haga falta.
- **Estado del arte**, con 15 proyectos comparables comprobados: `docs/investigacion/2026-12-13-estado-del-arte.md`.
- **Peticiones de Tavertti al plugin**: rama `docs/peticiones-tavertti` (`docs/peticiones/2026-12-09-tavertti.md`). Entran solo las genéricas.
- **Sin plan todavía.** Un planificador lanzado desde Tavertti empezó a escribirlo y se paró a petición del propietario; si dejó algo en una rama `docs/plan-1.0`, es un borrador sin revisar.

## Decisiones ya tomadas
- **El jefe puede ser cualquier herramienta**: Claude Code, opencode, Codex… El método define cómo se trabaja y un registro de ejecutores por máquina dice quién hace cada cosa.
- **Sin superpowers**, conservando su forma de trabajar: TDD, plan cerrado, verificar antes de dar algo por hecho y depurar por la causa.
- **Permisos sin vigilancia**: Claude Code con `--permission-mode auto`; los demás, con una lista de permisos por proyecto (en opencode, `permission` de `opencode.json`).
  - **Permitido:** editar y lanzar órdenes en el worktree.
  - **Negado:** `git push`, `rm -rf`, `sudo`, la poda de Docker y lo que quede fuera del worktree.
  - **Lo demás:** preguntar, y el latido avisa al jefe.
  - Nunca `--dangerously-skip-permissions`.
- **Licencia MIT**, con el titular Angel Bolado Carletti.
- **Idioma:** el método, las instrucciones, los encargos, el README y el CHANGELOG en inglés. El `.coordinacion/` de cada proyecto, en el idioma del proyecto.
- **Del estado del arte entran:**
  - fin de sesión por un evento comprobado en git;
  - un script que calcula el reparto (`ejecutores.mjs elegir`);
  - perfiles de ejecutor con estado verificado o experimental y la orden `probar`;
  - confianza en la carpeta resuelta de antemano;
  - topes de rondas de revisión e intentos, con aplazamiento;
  - un fallo de entorno distinto de un fallo de la tarea;
  - el método como Agent Skills en `.agents/skills`;
  - estados con nombre en el latido;
  - `ATENCION.md` con aviso al propietario;
  - un límite de trabajos en paralelo por ejecutor.
- **Se aligera:**
  - la semántica de cerrojos va en la salida de error de las guardas;
  - hay una vía rápida para hitos pequeños;
  - la confirmación tras corregir la hace el mismo revisor.
- **Empaquetado:**
  - un manifiesto por herramienta con la misma versión, comprobada por una prueba;
  - CHANGELOG y guía de migración desde la 0.6;
  - matriz de soporte en el README;
  - `doctor` y `--dry-run`;
  - prueba de estructura, CI propia y `ejemplos/proyecto-minimo`.
- **Fuera de la 1.0:** pruebas de comportamiento «N de M» por herramienta y tmux como alternativa a Herdr.

## Siguiente paso
1. Plan cerrado de la 1.0, partido en 1.0a y 1.0b si pasa de 10 tareas.
2. Revisión independiente del plan.
3. Construcción en worktrees, con una revisión por tarea.

Qué espera Tavertti: su H11 tiene los planes escritos y revisados (rama `docs/h11-planes` de Tavertti) y no se abre hasta que la 1.0 tenga el método, el registro de ejecutores, las guardas y el adaptador de Claude Code con `init --update` de 0.6 a 1.0.
