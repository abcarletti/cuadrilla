# Contexto de los agentes y ahorro de tokens

El coste de cada turno es proporcional al contexto que se relee. Lo caro no es el modelo, sino cuántas veces se
relee un contexto grande (en el proyecto de origen, los coordinadores releían unos 300 k por turno y eran casi un
tercio del consumo del día). Como todo está documentado en `.coordinacion/` y en los planes, relevar a un agente no
pierde nada si antes escribe lo que solo tiene en la cabeza.

## Umbrales de contexto

En **tokens**, no en porcentaje: con ventanas de 1M, un 30 % son 300 k releídos en cada turno. Medido en dos
proyectos, más del 90 % del consumo es releer contexto en caché; la salida y el razonamiento son lo de menos.

Un agente no ve cuántos tokens lleva, así que cada umbral va con una **regla que pueda contar**; la cifra en tokens
es la referencia para el jefe y el propietario (`/context` o la barra de estado). Medido en un proyecto real: sin
reglas contables, coordinadores a 335 k, planificadores a 720 k y revisores de planes a 520 k.

| Rol | Regla contable | Referencia |
|---|---|---|
| Coordinador | relevo **cada 3 tareas mergeadas** (`flujo-hito.md` §7), o antes si el jefe ve más de 120 k | ~120 k |
| Planificador | lee solo lo que cita el brief y los ficheros que tocan sus tareas (por rangos); **como mucho 10 tareas por plan**; escribe por bloques | ~150 k |
| Revisor de planes | lee los planes, la spec citada y solo lo que los planes nombran (por rangos); un único módulo de verificación | ~150 k |
| Jefe | `/clear` al cerrar cada hito y tras abrir uno (planes commiteados), con `estado.md` y `decisiones.md` al día | ~150 k |
| Implementador y revisores | de un solo uso por tarea; la tarea debe caber en unos **100 k**. Si no cabe, está mal troceada y se parte en el plan | ~100 k |

El jefe mira el contexto de cada coordinador en cada revisión de lote (cómo verlo depende del modo) y pide el relevo
si pasa de la referencia aunque no toque por la cuenta.

## Reglas de ahorro

1. **Coordinadores ligeros.** Esperan a varias sesiones con **una sola** espera bloqueante, **con plazo** (vuelve
   cuando la primera termina o escala, o cuando vence el plazo), no con un aviso por sesión. Nunca meten salidas largas en su contexto: check, e2e,
   diffs e informes van a fichero, y leen solo el resumen (`tail`, recuentos, veredicto). Los revisores escriben su
   informe a fichero y responden solo con la ruta y el recuento por gravedad.
2. **Encargo por tarea.** El coordinador no manda leer el plan entero: escribe para cada tarea un encargo (fuera del
   repo o sin versionar) con las restricciones globales del plan, la sección de la tarea y solo los apartados de
   `DESIGN.md` que toca. `AGENTS.md` sí se lee entero. El plan completo queda para consultar, no para leerlo.
3. **Opus solo donde `roles.md` lo pide**: implementador para patrones nuevos (y las tareas opus largas se
   parten), revisor de código para seguridad y datos. Haiku en todo lo mecánico.
4. **Revisión de diseño proporcionada**: revisor de diseño aparte en pantallas nuevas o rehechas; un solo revisor en
   tareas de UI pequeñas. La revisión global de diseño al cierre no se recorta.
5. **Navegador barato.** Las comprobaciones en navegador guardan capturas a fichero (script de Playwright o
   captura con ruta de fichero) y no vuelcan el árbol de accesibilidad salvo para una duda concreta: es enorme y
   entra entero en el contexto.
6. **Tareas de tamaño medio.** Lo del mismo tema o fichero (bajas, linters, retoques) va junto; cada tarea tiene un
   coste fijo de arranque, lectura y revisión.
7. **Planificación proporcionada.** Hitos pequeños o de correcciones: un planificador y una pasada del revisor de
   planes. Con varias áreas, un planificador por área en paralelo, no uno que lo escriba todo. Dos pasadas solo en
   hitos con pieza central. Planificador y revisor de planes no exploran: leen lo que cita el brief y los ficheros
   que nombran las tareas, con `rg` y por rangos de líneas, nunca directorios enteros. Si una respuesta del
   propietario cambia algo de un plan ya escrito, se **edita** solo lo afectado y el revisor revisa solo ese diff;
   el plan no se rehace.
8. **Una llamada por paso.** Lo que se hace siempre junto (crear el worktree y escribir el encargo; comprobar
   `git diff --stat`, el check y los commits; mergear, limpiar y registrar con `task-merge`) va en un solo Bash.
   Cada llamada de más es un turno que relee todo el contexto.
9. **El coordinador no relee el trabajo de otros.** No lee diffs enteros ni el código de la tarea: lo hacen el
   implementador y el revisor, cada uno en su sesión corta. Lee solo resúmenes, recuentos y veredictos.
10. **No se recorta nunca**: la revisión de seguridad en opus, el auditor de cierre ni la revisión global de
   diseño. Son una parte pequeña del consumo y cazan lo que importa.

## Esperas
- Nunca `sleep` en bucle activo si el modo ofrece una espera bloqueante (`hc wait`, `herdr agent wait`, la
  notificación del subagente). Si hace falta sondear un fichero, un bucle con intervalo largo y un límite máximo
  tras el que se escala con `JEFE: BLOQUEADO`.
- **Toda espera lleva plazo**: `heartbeat.staleMinutes` minutos (20 por defecto) con `--timeout` en `hc wait` y
  `herdr agent wait`, y con el latido en modo subagentes. Al vencer, no se vuelve a esperar a ciegas: se miran las
  sesiones vivas y el último commit de cada rama (`flujo-hito.md` §10): una espera sin plazo es un agente
  parado que nadie ve.
- **Latido.** `heartbeat.mjs` avisa de las ramas sin actividad sin gastar contexto; cómo se lanza, en el fichero de
  cada modo. El mensaje `LATIDO:` se atiende como un plazo vencido, cada coordinador en sus ramas.
- Trabajos largos en macOS: `caffeinate -i -t <segundos>` en segundo plano, con límite, y pararlo al terminar.
