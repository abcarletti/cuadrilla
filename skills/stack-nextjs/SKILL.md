---
name: stack-nextjs
description: Buenas prácticas de Next.js (App Router). Úsala cuando el AGENTS.md del proyecto declare cuadrilla:stack-nextjs en «Stack de cuadrilla», o al trabajar en una app Next.js dentro de un proyecto con cuadrilla.
---

# Stack Next.js (App Router)

Consultado el 2026-11-16 en la documentación oficial (nextjs.org/docs, páginas actualizadas en octubre de 2026)
para **Next.js 16.4** (`npm view next version` → 16.4.6). Antes de aplicar nada, comprueba la versión instalada
(`package.json`) y, si difiere, relee la doc de esa versión (context7 o nextjs.org/docs). Lo transversal
(deprecados, dependencias, TDD, check único) está en
`${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/buenas-practicas.md` y el diseño en `diseno.md`.

## Estructura
- Rutas en `app/` (layouts, pages, `loading`, `error`, `not-found`); código de la feature junto a su ruta o en
  `src/features/<f>/`; lo común en `src/shared/`. Una feature no importa de otra.
- Acceso a datos en un módulo propio solo de servidor (capa de acceso a datos) con `import 'server-only'`: ahí se
  comprueba autorización y se devuelven DTO mínimos. Solo esa capa lee `process.env` de secretos.
- Una sola estrategia de acceso a datos en el proyecto; no mezclar consultas sueltas en componentes con capa propia.
- `params` y `searchParams` son promesas: `await` (o pasar la promesa hacia abajo).

## Server y Client Components
- Todo es Server Component por defecto. `'use client'` solo en el fichero **hoja** que necesita estado, eventos,
  efectos o APIs del navegador; nunca en un layout entero.
- Los Server Components entran en un Client Component como `children` o props, no importados dentro.
- Los props de un Client Component son lo mínimo necesario y serializables; nunca un registro completo de datos.
- Proveedores de contexto en un Client Component que recibe `children`, lo más abajo posible del árbol.
- Un Client Component no es `async`. Librerías de terceros solo cliente se envuelven en un fichero `'use client'`.

## Datos y caché
- Cache Components viene por defecto en apps nuevas; `partialPrefetching` se fija a mano (si no, aviso). Con
  `cacheComponents: true` y `partialPrefetching: true` explícitos: `'use cache'` + `cacheLife` (siempre
  explícito) + `cacheTag` para lo compartido; lo que depende de la petición (`cookies()`, `headers()`,
  `searchParams`) va dentro de `<Suspense>` con fallback; se pasan los valores extraídos como argumentos a la
  función cacheada. Antes de `Date.now()`, `Math.random()` o `crypto.randomUUID()`: `await io()` (de
  `next/cache`, desde 16.3) dentro de `<Suspense>`; en un Client Component, `use(io())`. `connection()` solo si hay que
  esperar a una petición real (lanza dentro de `'use cache'`).
- Sin Cache Components, sigue la guía «caching without cache components» de la versión instalada.
- Mutaciones solo en Server Actions. Tras mutar: `updateTag(tag)` (lee lo escrito al instante) o
  `revalidateTag(tag, 'max')`; nunca `revalidateTag(tag)` con un argumento (deprecado desde 16). Desde un webhook o
  Route Handler: `revalidateTag(tag, { expire: 0 })`. `revalidatePath` para rutas. Nunca mutar ni poner cookies
  durante el render.
- `error.tsx` por ruta y `loading.tsx`/Suspense para los estados de error y de carga.

## Server Actions (seguridad)
- Una Server Action es un endpoint público alcanzable por POST: **autenticación y autorización dentro de cada
  acción** (también propiedad del recurso, contra IDOR), no solo en la página que la contiene.
- Validar con un esquema todo lo que llega (formularios, params, searchParams, cabeceras).
- Devolver solo lo que la UI necesita, no el registro de base de datos. Acciones finas que delegan en la capa de datos.
- Detrás de proxy inverso, `experimental.serverActions.allowedOrigins`; en varios servidores,
  `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` fija. Los secretos no viajan en closures de acciones. Limitar la tasa en
  acciones costosas.
- Solo `NEXT_PUBLIC_*` llega al cliente: nada secreto con ese prefijo.

## Lint, deprecados y tipos
- Desde Next 16 `next lint` no existe: `eslint .` con `eslint.config.mjs` (`eslint-config-next/core-web-vitals` y
  `eslint-config-next/typescript`). Añadir `@typescript-eslint/no-deprecated` (exige lint con tipos:
  `parserOptions.projectService: true`) y `tsc --noEmit` al check.
- `next/image`, `next/link`, `next/font`; nada de `<img>` ni `<a>` para rutas internas (lo marca el lint).
- Una API deprecada de Next o React se sustituye; si no hay alternativa se explica en un comentario.

## Tests
- Unitarios y de componentes con Vitest (+ Testing Library) para lógica y componentes **síncronos** y cliente.
- Los Server Components `async` no los soportan bien las herramientas de unitarios: se cubren con **e2e** Playwright.
- Playwright contra `next build && next start` (no `dev`), con axe para accesibilidad en el e2e.
- Server Actions: se prueba la lógica de la capa de datos con test unitario y el flujo completo con e2e,
  incluida la acción llamada sin sesión y con la sesión de otro usuario.

## Comprobación en navegador
Anchuras, temas y capturas, en `${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/diseno.md`. Aquí solo lo propio de
Next: sobre el build de producción (`next build && next start`), consola sin avisos de hidratación y navegación por
teclado.
