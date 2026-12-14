---
name: stack-nestjs
description: NestJS best practices. Use it when the project's AGENTS.md declares cuadrilla:stack-nestjs under "Cuadrilla stack" (or «Stack de cuadrilla»), or when working on a NestJS API inside a project that uses cuadrilla.
---

# NestJS stack

Consulted on 2026-11-16 in docs.nestjs.com for **NestJS 12** (`npm view @nestjs/core version` → 12.5.0).
Before applying anything, check the installed version and, if it differs, reread the docs for that version (context7 or
docs.nestjs.com). No details about ORM, database or auth: the project's `AGENTS.md` sets them. What cuts across stacks
(deprecated APIs, dependencies, TDD, secrets, single check) is in
`method/work.md` of the `cuadrilla` skill.

## Modules and dependency injection
- One module per domain (controllers + providers together), imported in the root module. A module uses another only
  through what the latter **exports**; it exports the minimum and the rest stays encapsulated.
- Import the module that exports a provider, do not register it again in another: two registrations are two instances.
- `@Global()` sparingly and once (configuration, logging); explicit imports are better, they keep the
  dependencies visible.
- Dynamic modules: `forRoot()`/`forRootAsync()` is called in a single place; to share it, the module class is
  re-exported without calling `forRoot()` again.
- Constructor injection. For interfaces use a `Symbol` token (in a constants file) or an abstract class;
  interfaces do not exist at runtime. Circular dependencies are broken by redesigning; if that is not
  possible, `forwardRef` on both sides or `ModuleRef`, with the reason in a comment.
- Default scope `SINGLETON`. `REQUEST` bubbles up the injection chain (per-request cost): only with a measured
  reason. `TRANSIENT` gives one instance per consumer and does not propagate.

## DTOs and validation
- **Global** `ValidationPipe` with `whitelist: true`, `forbidNonWhitelisted: true` and `transform: true`;
  `disableErrorMessages` in production if the detail should not be exposed.
- DTOs as **classes** with `class-validator` decorators (interfaces have no metadata); import the class,
  not with `import type`. Alternative: `StandardSchemaValidationPipe` with Zod, Valibot or ArkType. Arrays validated
  with `ParseArrayPipe` or `@ValidateNested({ each: true })`.
- Derive update DTOs with `PartialType`/`PickType`/`OmitType` (from `@nestjs/swagger` if Swagger is used,
  otherwise from `@nestjs/mapped-types`), without duplicating decorators.
- Route parameters with pipes (`ParseUUIDPipe`, `ParseIntPipe`). Responses are modeled with output DTOs, the data
  entity is never returned as it is.

## Guards, interceptors and filters
- Order: middleware → guards → interceptors → pipes → handler → interceptors → exception filters.
- Authentication (who you are) and authorization (what you may do) in separate guards; authorization reads metadata with
  `Reflector` (own `@Roles()`/`@Permissions()` decorator) and also checks ownership of the resource.
- Global guards with the `APP_GUARD` token in a module (so they receive dependencies); `app.useGlobalGuards()` does not
  inject. A public route is marked explicitly, the default is protected.
- A global exception filter gives a single error format and does not leak traces or secrets to the client.
- Interceptors for cross-cutting concerns (logging, timing, response transformation); not for business rules.

## Configuration and secrets
- `ConfigModule.forRoot({ isGlobal: true })` with **environment validation at startup** (Zod schema or `validate()`):
  if a variable is missing the process does not start. Coercion and defaults in the schema; what is required, with no
  default; `getOrThrow()` instead of `get()`.
- Typed configuration with `registerAs()` and `ConfigType`, not loose strings. No `process.env` outside the config.
- Secrets: see `method/work.md` (core); `.env.example` without real values.

## Tests
- Unit tests next to the class (`*.spec.ts`) with `Test.createTestingModule()`; external dependencies replaced with
  `overrideProvider` (`useValue`/`useFactory`), not with mocks that repeat the implementation.
- e2e in `test/` (`*.e2e-spec.ts`) with **supertest** on `app.getHttpServer()`: `createNestApplication()`, **the
  same global pipes/filters as `main.ts`** (a `configureApp` function is extracted), `app.init()` and `app.close()`
  in `afterAll`.
- Each protected endpoint is tested without a session, with a session without permission and with another user's one, and validation
  with invalid bodies and extra properties.

## Lint and deprecated APIs
- ESLint with `typescript-eslint` and `@typescript-eslint/no-deprecated` active (type-aware lint:
  `parserOptions.projectService: true`), `tsc --noEmit` and the tests in the check.
- Deprecated `@nestjs/*` APIs are replaced when upgrading (read the migration guide); if there is no
  alternative, a comment explains it.

## Check
Single check green; start the real API (`nest start`) and call it with `curl` for a happy case and for a validation
and a permission case; logs without secrets.
