# Contexto de los agentes y ahorro de tokens

El coste de cada turno es proporcional al contexto que se relee. Lo caro no es el modelo, sino cuántas veces se
relee un contexto grande (en el proyecto de origen, los coordinadores releían unos 300 k por turno y eran casi un
tercio del consumo del día). Como todo está documentado en `.coordinacion/` y en los planes, relevar a un agente no
pierde nada si antes escribe lo que solo tiene en la cabeza.

## Umbrales de contexto

| Rol | Umbral |
|---|---|
| Coordinador | relevo al **30 %** (`flujo-hito.md` §7) |
| Jefe | `/clear` al cerrar cada hito, y a mitad si pasa del 30 % (con `estado.md` y `decisiones.md` al día) |
| Implementador y revisores | de un solo uso por tarea; la tarea debe caber en el **55 %**. Si no cabe, está mal troceada y se parte en el plan |

El jefe vigila el porcentaje de cada coordinador en cada revisión de lote (cómo verlo depende del modo).

## Reglas de ahorro

1. **Coordinadores ligeros.** Esperan a varias sesiones con **una sola** espera bloqueante, **con plazo** (vuelve
   cuando la primera termina o escala, o cuando vence el plazo), no con un aviso por sesión. Nunca meten salidas largas en su contexto: check, e2e,
   diffs e informes van a fichero, y leen solo el resumen (`tail`, recuentos, veredicto). Los revisores escriben su
   informe a fichero y responden solo con la ruta y el recuento por gravedad.
2. **Encargo por tarea.** El coordinador no manda leer el plan entero: escribe para cada tarea un encargo (fuera del
   repo o sin versionar) con las restricciones globales del plan, la sección de la tarea y solo los apartados de
   `DESIGN.md` que toca. `AGENTS.md` sí se lee entero. El plan completo queda para consultar, no para leerlo.
3. **Opus como implementador solo para patrones nuevos**; las tareas opus largas se parten.
4. **Revisión de diseño proporcionada**: revisor de diseño aparte en pantallas nuevas o rehechas; un solo revisor en
   tareas de UI pequeñas. La revisión global de diseño al cierre no se recorta.
5. **Navegador barato.** Las comprobaciones en navegador guardan capturas a fichero (script de Playwright o
   captura con ruta de fichero) y no vuelcan el árbol de accesibilidad salvo para una duda concreta: es enorme y
   entra entero en el contexto.
6. **Tareas de tamaño medio.** Lo del mismo tema o fichero (bajas, linters, retoques) va junto; cada tarea tiene un
   coste fijo de arranque, lectura y revisión.
7. **Planificación proporcionada.** Hitos pequeños o de correcciones: un planificador y una pasada del revisor de
   planes. Dos planificadores y dos pasadas solo en hitos con pieza central.
8. **No se recorta nunca**: la revisión de seguridad en opus `xhigh`, el auditor de cierre ni la revisión global de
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
