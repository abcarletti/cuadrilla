---
name: stack-go
description: Convenciones y comprobaciones de Go. Úsala cuando el AGENTS.md del proyecto declare cuadrilla:stack-go en «Stack de cuadrilla», o al trabajar en código Go dentro de un proyecto con cuadrilla.
---

# Stack Go

Solo lo específico de Go. Lo transversal (TDD, deprecados, huella de dependencias, contrato primero) está en
`${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/buenas-practicas.md`; no se repite aquí.

## Código
- `gofmt` siempre; nombres MixedCaps; `context.Context` como primer parámetro; errores envueltos con `%w` y
  comparados con `errors.Is`/`errors.As`, nunca por texto.
- Un error se maneja una vez: o se devuelve envuelto o se registra, no las dos cosas.
- Interfaces pequeñas definidas donde se consumen, no donde se implementan. Devolver structs, aceptar interfaces.
- Sin `panic` fuera de arranque; sin variables globales mutables; sin `init()` con efectos.
- Goroutines con dueño: quien las lanza sabe cómo y cuándo terminan (`errgroup`, `context` cancelado).
- Tiempos en UTC en el servidor (`time.Time`), convertidos solo al mostrar.
- Los `//nolint` nombran el linter y llevan motivo en la misma línea; uno que ya no suprime nada se borra.

## Deprecados
- `staticcheck` con `SA1019` activo y fijado de forma explícita en `.golangci.yml`.
- `SA1019` no marca lo deprecado **dentro del propio módulo**, y el código generado (oapi-codegen, sqlc…) forma
  parte de él. Esas funciones se prohíben a mano con `forbidigo` (`analyze-types: true`) y el motivo en `msg`.
- Si una librería solo ofrece la API deprecada, se explica el porqué en un comentario junto al uso.
- Linters mínimos recomendados: `errcheck`, `govet`, `staticcheck`, `gosec`, `errorlint`, `noctx`, `bodyclose`,
  `contextcheck`, `nolintlint`, `forbidigo`.

## Dependencias
- Antes de añadir un módulo: `go mod why -m <módulo>` y el recuento de indirectas antes y después
  (`go list -m all | wc -l`). Una herramienta que arrastra decenas de indirectas no entra.
- Las herramientas de desarrollo (generadores, linters, CLIs de migración) van en un **módulo aparte**
  (p. ej. `tools/go.mod`) con directivas `tool`, nunca como `tool` del módulo de producción; así `go build ./...`,
  `go test ./...` y el lint no entran en ellas y `go.sum` de producción se mantiene pequeño.
- `go mod tidy` sin diff y `govulncheck ./...` limpio en el check del proyecto.
- Versiones verificadas con `go list -m -versions` o `go doc`, no de memoria.

## Tests
- Tabla de casos con `t.Run` y `t.Parallel()` cuando el caso no comparte estado. `t.Helper()` en los auxiliares.
- Siempre `go test -race ./...` en el check; el detector de carreras no es opcional.
- `t.Cleanup` y `t.TempDir()` en vez de limpiar a mano; `testing/synctest` o relojes inyectados en vez de `Sleep`.
- Tests de integración contra servicios reales (base de datos, cola, almacenamiento) cuando el riesgo está ahí,
  etiquetados o aislados para que el check los ejecute con el entorno levantado; no se simulan con mocks que
  repiten la implementación.
- Los tests de comportamiento van por la API pública del paquete (`package foo_test`).
- Un test que falla de forma intermitente se investiga con `-race -count=N` antes de tocar esperas.

## Comprobación antes de dar por hecho
`gofmt -l .` vacío, `go vet ./...`, linter, `go test -race ./...`, `go mod tidy` sin diff y el check único del
proyecto (`commands.check`). La salida delante, no de memoria.
