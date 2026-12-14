---
name: stack-nextjs
description: Next.js (App Router) best practices. Use it when the project's AGENTS.md declares cuadrilla:stack-nextjs under "Cuadrilla stack" (or «Stack de cuadrilla»), or when working on a Next.js app inside a project that uses cuadrilla.
---

# Next.js stack (App Router)

Consulted on 2026-11-16 in the official documentation (nextjs.org/docs, pages updated in October 2026)
for **Next.js 16.4** (`npm view next version` → 16.4.6). Before applying anything, check the installed version
(`package.json`) and, if it differs, reread the docs for that version (context7 or nextjs.org/docs). What cuts across
stacks (deprecated APIs, dependencies, TDD, single check) is in
`method/work.md` of the `cuadrilla` skill and design is in `method/design.md`.

## Structure
- Routes in `app/` (layouts, pages, `loading`, `error`, `not-found`); the feature's code next to its route or in
  `src/features/<f>/`; shared code in `src/shared/`. A feature does not import from another.
- Data access in a server-only module of its own (data access layer) with `import 'server-only'`: authorization is
  checked there and minimal DTOs are returned. Only that layer reads secret `process.env` values.
- A single data access strategy in the project; do not mix loose queries in components with a layer of its own.
- `params` and `searchParams` are promises: `await` them (or pass the promise down).

## Server and Client Components
- Everything is a Server Component by default. `'use client'` only in the **leaf** file that needs state, events,
  effects or browser APIs; never in a whole layout.
- Server Components enter a Client Component as `children` or props, not imported inside it.
- The props of a Client Component are the minimum necessary and serializable; never a whole data record.
- Context providers in a Client Component that receives `children`, as low in the tree as possible.
- A Client Component is not `async`. Client-only third-party libraries are wrapped in a `'use client'` file.

## Data and cache
- Cache Components comes by default in new apps; `partialPrefetching` is set by hand (otherwise a warning). With
  `cacheComponents: true` and `partialPrefetching: true` explicit: `'use cache'` + `cacheLife` (always
  explicit) + `cacheTag` for what is shared; what depends on the request (`cookies()`, `headers()`,
  `searchParams`) goes inside `<Suspense>` with a fallback; the extracted values are passed as arguments to the
  cached function. Before `Date.now()`, `Math.random()` or `crypto.randomUUID()`: `await io()` (from
  `next/cache`, since 16.3) inside `<Suspense>`; in a Client Component, `use(io())`. `connection()` only if you must
  wait for a real request (it throws inside `'use cache'`).
- Without Cache Components, follow the "caching without cache components" guide of the installed version.
- Mutations only in Server Actions. After mutating: `updateTag(tag)` (reads what was written at once) or
  `revalidateTag(tag, 'max')`; never `revalidateTag(tag)` with one argument (deprecated since 16). From a webhook or
  Route Handler: `revalidateTag(tag, { expire: 0 })`. `revalidatePath` for routes. Never mutate or set cookies
  during render.
- `error.tsx` per route and `loading.tsx`/Suspense for the error and loading states.

## Server Actions (security)
- A Server Action is a public endpoint reachable by POST: **authentication and authorization inside each
  action** (also ownership of the resource, against IDOR), not only in the page that contains it.
- Validate with a schema everything that comes in (forms, params, searchParams, headers).
- Return only what the UI needs, not the database record. Thin actions that delegate to the data layer.
- Behind a reverse proxy, `experimental.serverActions.allowedOrigins`; on several servers, a fixed
  `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`. Secrets do not travel in action closures. Rate-limit costly
  actions.
- Only `NEXT_PUBLIC_*` reaches the client: nothing secret with that prefix.

## Lint, deprecated APIs and types
- Since Next 16 `next lint` does not exist: `eslint .` with `eslint.config.mjs` (`eslint-config-next/core-web-vitals` and
  `eslint-config-next/typescript`). Add `@typescript-eslint/no-deprecated` (requires type-aware lint:
  `parserOptions.projectService: true`) and `tsc --noEmit` to the check.
- `next/image`, `next/link`, `next/font`; no `<img>` or `<a>` for internal routes (the lint flags it).
- A deprecated Next or React API is replaced; if there is no alternative a comment explains it.

## Tests
- Unit and component tests with Vitest (+ Testing Library) for **synchronous** logic and components, and client ones.
- `async` Server Components are not well supported by unit tools: they are covered with Playwright **e2e**.
- Playwright against `next build && next start` (not `dev`), with axe for accessibility in the e2e.
- Server Actions: the data layer's logic is tested with a unit test and the full flow with e2e,
  including the action called without a session and with another user's session.

## Browser check
Widths, themes and screenshots are in `method/design.md` of the `cuadrilla` skill. Here only what is specific to
Next: on the production build (`next build && next start`), a console with no hydration warnings and keyboard
navigation.
