# Buenas prácticas transversales

Válidas sea cual sea el stack, la base de datos, el ORM o el sistema de auth. Lo concreto de cada proyecto lo
escribe el `AGENTS.md` del proyecto y lo amplían las skills de stack que declare (sección «Stack de cuadrilla»).
Los ejemplos entre paréntesis son eso, ejemplos.

## Datos
- Migraciones versionadas y revisables en el repo. Nunca `push` directo del esquema fuera de desarrollo
  (p. ej. `drizzle-kit push` o `prisma db push` solo en local).
- Las restricciones viven en la base de datos (NOT NULL, únicos, claves foráneas, CHECK), no solo en la app.
- Aislamiento multiusuario o multitenant **probado** con dos cuentas, no supuesto (p. ej. RLS en PostgreSQL,
  filtros por propietario en cada consulta, o el mecanismo que fije el proyecto).
- Nunca pedir otra conexión dentro de una transacción, del mismo pool o de otro: bloquea el pool o rompe el
  aislamiento.
- Tiempos guardados con zona horaria y mostrados en la del usuario; ids que no se puedan enumerar en la API.

## Auth y sesión
- Probar con dos cuentas en el mismo navegador y en dos pestañas toda tarea que toque sesión, login o datos por
  usuario u organización.
- Permisos comprobados en el servidor, nunca solo ocultando botones.
- Secretos fuera del repo y de los logs (también de colas y mensajes de error).

## Dependencias
- Nada deprecado, sin mantenimiento ni sin uso. Lint de deprecados activo en cada lenguaje (p. ej. staticcheck
  SA1019 en Go, `@typescript-eslint/no-deprecated` en TypeScript).
- Huella medida **antes** de añadir: dependencias transitivas, tamaño, alternativa más ligera o código propio.
- Herramientas de desarrollo fuera de las dependencias de producción.
- Versiones y APIs verificadas con herramientas en el momento (`npm view`, `go doc`, context7), nunca de memoria.

## Contrato primero
- Entre front y back, el contrato se cambia primero y se genera o se tipa desde él, sea cual sea el mecanismo
  (OpenAPI, oRPC, tRPC…). El dueño del contrato es el coordinador del área que lo sirve; las otras lo piden.
- El código generado se versiona y una guarda comprueba que no está desactualizado.

## Tests y verificación
- TDD (`superpowers:test-driven-development`): test que falla → implementación mínima → test en verde → commit.
- Tests de comportamiento real, no de implementación; integración contra servicios reales cuando el riesgo está en
  la integración (base de datos, colas).
- Un **comando de check único** (`commands.check` de `cuadrilla.json`) en verde antes de cada merge, ejecutado por
  quien mergea. Incluye lint, typecheck, tests, `evidence-check` y, con UI web, el detector de impeccable.
- e2e y stress del proyecto al cerrar cada hito y cuando un merge toca `e2eTriggers`.
- Nada se da por hecho sin la salida del comando delante (`superpowers:verification-before-completion`).

## Repositorio
- Commits pequeños, Conventional Commits, sin atribución a IA.
- Sin ficheros sueltos, scripts de prueba, TODOs sin tarea ni docs obsoletas: un documento que deja de ser cierto
  se actualiza o se borra en el mismo cambio.
- Los planes de un hito se borran cuando el hito está mergeado; la spec se mantiene al día.
- Un worktree por tarea; se borran worktree y rama al mergear.

## Cuando algo falla de forma intermitente
- Antes de «estabilizar» (reintentos, límites de workers, esperas), se busca la causa. Si se aplica una mitigación
  sin causa demostrada, se apunta en `pendientes.md` con el experimento que la confirmaría o retiraría.
- Un cuelgue de duración redonda en macOS es primero sospecha de suspensión: `caffeinate -i -t <segundos>`.
