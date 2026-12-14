---
name: stack-go
description: Go conventions and checks. Use it when the project's AGENTS.md declares cuadrilla:stack-go under "Cuadrilla stack" (or «Stack de cuadrilla»), or when working on Go code inside a project that uses cuadrilla.
---

# Go stack

Only what is specific to Go. What cuts across stacks (TDD, deprecated APIs, dependency footprint, contract first) is in
`method/work.md` of the `cuadrilla` skill; it is not repeated here.

## Code
- Always `gofmt`; MixedCaps names; `context.Context` as the first parameter; errors wrapped with `%w` and
  compared with `errors.Is`/`errors.As`, never by text.
- An error is handled once: either returned wrapped or logged, not both.
- Small interfaces defined where they are consumed, not where they are implemented. Return structs, accept interfaces.
- No `panic` outside startup; no mutable global variables; no `init()` with side effects.
- Goroutines with an owner: whoever launches them knows how and when they end (`errgroup`, cancelled `context`).
- A `//nolint` names the linter and carries a reason on the same line; one that no longer suppresses anything is deleted.

## Deprecated APIs
- `staticcheck` with `SA1019` active and pinned explicitly in `.golangci.yml`.
- `SA1019` does not flag what is deprecated **inside the module itself**, and generated code (oapi-codegen, sqlc...)
  is part of it. Those functions are forbidden by hand with `forbidigo` (`analyze-types: true`) and the reason in `msg`.
- If a library only offers the deprecated API, a comment next to the use explains why.
- Recommended minimum linters: `errcheck`, `govet`, `staticcheck`, `gosec`, `errorlint`, `noctx`, `bodyclose`,
  `contextcheck`, `nolintlint`, `forbidigo`.

## Dependencies
- Before adding a module: `go mod why -m <module>` and the count of indirect modules before and after
  (`go list -m all | wc -l`). A tool that drags in dozens of indirect modules does not get in.
- Development tools (generators, linters, migration CLIs) go in a **separate module**
  (e.g. `tools/go.mod`) with `tool` directives, never as a `tool` of the production module; this way `go build ./...`,
  `go test ./...` and the lint do not pull them in and the production `go.sum` stays small.
- A clean `go mod tidy -diff` and a clean `govulncheck ./...` in the project's check.
- Versions verified with `go list -m -versions` or `go doc`, not from memory.

## Tests
- Table of cases with `t.Run` and `t.Parallel()` when the case shares no state. `t.Helper()` in helpers.
- Always `go test -race ./...` in the check; the race detector is not optional.
- `t.Cleanup` and `t.TempDir()` instead of cleaning by hand; `testing/synctest` or injected clocks instead of `Sleep`.
- Integration against real services: see `method/work.md`. In Go, isolated (tag or package) so the
  check runs them with the environment up.
- Behavior tests go through the package's public API (`package foo_test`).
- A test that fails intermittently is investigated with `-race -count=N` before touching waits.

## Check before calling it done
Empty `gofmt -l .`, `go vet ./...`, linter, `go test -race ./...`, a clean `go mod tidy -diff` and the project's single
check (`commands.check`). The output in front of you, not from memory.
