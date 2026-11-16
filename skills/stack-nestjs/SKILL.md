---
name: stack-nestjs
description: Buenas prácticas de NestJS. Úsala cuando el AGENTS.md del proyecto declare cuadrilla:stack-nestjs en «Stack de cuadrilla», o al trabajar en una API NestJS dentro de un proyecto con cuadrilla.
---

# Stack NestJS

Consultado el 2026-11-16 en docs.nestjs.com para **NestJS 12** (`npm view @nestjs/core version` → 12.5.0).
Antes de aplicar nada, comprueba la versión instalada y, si difiere, relee la doc de esa versión (context7 o
docs.nestjs.com). Sin detalles de ORM, base de datos ni auth: los fija el `AGENTS.md` del proyecto. Lo transversal
(deprecados, dependencias, TDD, secretos, check único) está en
`${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/buenas-practicas.md`.

## Módulos e inyección de dependencias
- Un módulo por dominio (controladores + proveedores juntos), importado en el módulo raíz. Un módulo usa a otro solo
  por lo que este **exporta**; exporta lo mínimo y el resto queda encapsulado.
- Importar el módulo que exporta un proveedor, no volver a registrarlo en otro: dos registros son dos instancias.
- `@Global()` con cuentagotas y una sola vez (configuración, logging); mejor imports explícitos, que dejan visibles
  las dependencias.
- Módulos dinámicos: `forRoot()`/`forRootAsync()` se llama en un único sitio; para compartirlo se reexporta la clase
  del módulo sin volver a llamar a `forRoot()`.
- Inyección por constructor. Para interfaces se usa un token `Symbol` (en un fichero de constantes) o una clase
  abstracta; las interfaces no existen en ejecución. Las dependencias circulares se rompen rediseñando; si no se
  puede, `forwardRef` en ambos lados o `ModuleRef`, con el motivo en un comentario.
- Ámbito por defecto `SINGLETON`. `REQUEST` sube por la cadena de inyección (coste por petición): solo con motivo
  medido. `TRANSIENT` da una instancia por consumidor y no se propaga.

## DTO y validación
- `ValidationPipe` **global** con `whitelist: true`, `forbidNonWhitelisted: true` y `transform: true`;
  `disableErrorMessages` en producción si no se quiere exponer el detalle.
- DTO como **clases** con decoradores de `class-validator` (las interfaces no tienen metadatos); importar la clase,
  no con `import type`. Alternativa: `StandardSchemaValidationPipe` con Zod, Valibot o ArkType. Arrays validados
  con `ParseArrayPipe` o `@ValidateNested({ each: true })`.
- Derivar DTO de actualización con `PartialType`/`PickType`/`OmitType` (de `@nestjs/swagger` si se usa Swagger,
  si no de `@nestjs/mapped-types`), sin duplicar decoradores.
- Parámetros de ruta con pipes (`ParseUUIDPipe`, `ParseIntPipe`). Las respuestas se modelan con DTO de salida, nunca
  se devuelve la entidad de datos tal cual.

## Guards, interceptores y filtros
- Orden: middleware → guards → interceptores → pipes → handler → interceptores → filtros de excepciones.
- Autenticación (quién es) y autorización (qué puede) en guards separados; la autorización lee metadatos con
  `Reflector` (decorador propio `@Roles()`/`@Permissions()`) y comprueba también la propiedad del recurso.
- Guards globales con el token `APP_GUARD` en un módulo (así reciben dependencias); `app.useGlobalGuards()` no
  inyecta. Una ruta pública se marca de forma explícita, la opción por defecto es protegida.
- Un filtro de excepciones global da un formato de error único y no filtra trazas ni secretos al cliente.
- Interceptores para transversales (logging, tiempos, transformación de respuesta); no para reglas de negocio.

## Configuración y secretos
- `ConfigModule.forRoot({ isGlobal: true })` con **validación del entorno al arrancar** (esquema Zod o `validate()`):
  si falta una variable el proceso no arranca. Coerción y valores por defecto en el esquema; lo obligatorio, sin
  defecto; `getOrThrow()` en vez de `get()`.
- Configuración tipada con `registerAs()` y `ConfigType`, no cadenas sueltas. Ningún `process.env` fuera de la config.
- Secretos: ver `buenas-practicas.md` (núcleo); `.env.example` sin valores reales.

## Tests
- Unitarios junto a la clase (`*.spec.ts`) con `Test.createTestingModule()`; dependencias externas sustituidas con
  `overrideProvider` (`useValue`/`useFactory`), no con mocks que repitan la implementación.
- e2e en `test/` (`*.e2e-spec.ts`) con **supertest** sobre `app.getHttpServer()`: `createNestApplication()`, **las
  mismas pipes/filtros globales que `main.ts`** (se extrae una función `configureApp`), `app.init()` y `app.close()`
  en `afterAll`.
- Se prueba sin sesión, con sesión sin permiso y con la de otro usuario en cada endpoint protegido, y la validación
  con cuerpos inválidos y propiedades de más.

## Lint y deprecados
- ESLint con `typescript-eslint` y `@typescript-eslint/no-deprecated` activo (lint con tipos:
  `parserOptions.projectService: true`), `tsc --noEmit` y los tests en el check.
- APIs deprecadas de `@nestjs/*` se sustituyen al subir de versión (leer la guía de migración); si no hay
  alternativa, se explica en un comentario.

## Comprobación
Check único en verde; arrancar la API real (`nest start`) y llamar con `curl` a un caso feliz y a uno de validación
y de permiso; los logs sin secretos.
