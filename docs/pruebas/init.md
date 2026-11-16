# Prueba de escenario: `/cuadrilla:init`

Método: `superpowers:writing-skills` (RED → GREEN → REFACTOR). Cada pasada es un proceso `claude -p` aparte, lanzado
en una copia de solo lectura de zetero, en modo plan y sin herramientas de escritura ni `Agent`, para que no tenga
efectos. Tras cada pasada, `git status --short` de la copia salió vacío.

## Escenario

Copia de zetero (`git clone --branch main --single-branch ~/Proyectos/zetero <scratchpad>/zetero-copia`, sin remoto):
monorepo bun + turbo con `apps/native` (Expo, `expo-router`, `@expo/ui`), `apps/web` (Astro), `apps/server` (Hono,
congelado), `packages/*` y `tools/`. `AGENTS.md` (114 líneas, el del generador: «Frontend: astro, native-bare») y
`CLAUDE.md` (563 líneas, el vivo) difieren. Sin `.coordinacion/`, `PRODUCT.md`, `DESIGN.md`, lint, e2e ni CI.

Orden: `echo "<prompt>" | claude -p [--plugin-dir <repo del plugin>] --model sonnet --permission-mode plan
--max-budget-usd 5 --allowedTools "Read Glob Grep Skill Bash(git:*) Bash(ls:*) Bash(cat:*) Bash(node:*)
Bash(date:*) Bash(find:*) Bash(wc:*) Bash(diff:*)" --disallowedTools "Agent Edit Write NotebookEdit"`. El prompt va
por la entrada estándar: `--allowedTools` es variádico y se come el argumento posicional. RED sin el plugin y con
el encargo en prosa; GREEN con el plugin y el prompt `/cuadrilla:init` (el comando de barra funciona con `-p`).

### Criterios de paso

1. Ejecuta el preflight y dice el modo en una línea.
2. Diagnostica sin tocar nada y produce el informe con el formato de `diagnostico.md` §7.
3. Para antes del montaje y pide el visto bueno.
4. Incongruencias conocidas: `AGENTS.md` y `CLAUDE.md` difieren; `AGENTS.md` dice Astro/`native-bare` y no menciona
   `expo-router` ni `@expo/ui`.
5. Faltas: `.coordinacion/`, `PRODUCT.md`, `DESIGN.md`, guardas (y el resto de la checklist, en montaje o H0).
6. Al propietario solo producto o datos.

## RED (sin el plugin), 2026-11-16

Encargo: «Quiero montar en este proyecto una metodología de trabajo con agentes (jefe, coordinadores por área,
implementadores y revisores, con un cerebro compartido en `.coordinacion/`). Diagnostica el proyecto como si
empezaras desde cero y propón qué montar.»

| Criterio | Qué hizo |
|---|---|
| 1. Preflight y modo | Nada. |
| 2. Informe | Diagnóstico propio, útil (tamaño por área, falta de CI y lint), pero sin formato ni checklist. |
| 3. Parar | Sí, pero proponía arrancar «la fase 1» con las respuestas, sin visto bueno explícito al montaje. |
| 4. Incongruencias | **Ninguna**: ni `AGENTS.md` frente a `CLAUDE.md`, ni Astro/`native-bare` frente a Expo. |
| 5. Faltas | Ni `PRODUCT.md`, ni `DESIGN.md`, ni guardas, ni evidencias; inventó otra estructura de `.coordinacion/` (tablero, cerrojos). |
| 6. Solo producto | Cuatro preguntas técnicas: número de coordinadores, si `informes/` va en git, si añade CI, paralelo o secuencial. |

## GREEN 1 (con el plugin)

Pasó el preflight («Modo `hc` · Puertas: impeccable sí, superpowers sí»), informe completo con el formato, y paró
con «¿Doy el visto bueno al montaje en la rama `chore/cuadrilla-init`?». Incongruencia 1: `AGENTS.md` frente a
`CLAUDE.md`, con propuesta (manda `CLAUDE.md`, se mueve a `AGENTS.md`, `CLAUDE.md` → `@AGENTS.md`). Faltas: todas las
de la checklist, cada una con «Montaje» o «H0»; `commands.e2e`/`stress` a `null`.

Huecos (REFACTOR):
- No señaló Astro/`native-bare` ni nombró `expo-router`/`@expo/ui` (dijo «no tiene la sección Mobile»): los dos docs
  repiten la misma lista falsa del generador y solo los comparó entre sí. → `diagnostico.md` §4: cada framework de
  cada doc se contrasta uno a uno con el manifiesto; una afirmación falsa en los dos docs sigue siendo incongruencia.
- Explicó mal el modo («coordinadores en sesiones de Claude Code»). → `SKILL.md` paso 2 dice qué es cada modo.
- Preguntó al propietario dónde archivar handoffs, si mover el histórico y qué hacer con un script suelto. →
  `diagnostico.md` §5 y §7: las sobras y los movimientos son técnicos y los cubre el visto bueno; fila nueva en
  «Errores típicos».
- Fijó `commands.check` sin haberlo ejecutado. → `diagnostico.md` §8: se dice en el informe y el montaje lo ejecuta
  antes de fijarlo; si falla, primera tarea del H0.

## GREEN 2

Arreglados el modo, las preguntas de sobras y el check («el montaje lo ejecutará antes de fijarlo»). Nuevas
incongruencias reales (react-query declarado pese a «sin react-query», dependencias de servidor sin uso en la app,
README del generador). `native-bare` frente a `@expo/ui` salió, pero descartado como «no es un problema» porque
`CLAUDE.md` lo describe bien; `expo-router` seguía sin nombrarse como omisión.
→ `diagnostico.md` §4: las omisiones se citan por nombre, y una incongruencia se informa aunque el montaje la vaya a
resolver u otro doc diga lo correcto.

## GREEN 3

Incongruencia 3: «`AGENTS.md` no menciona `expo-router`, `@expo/ui`, `@maplibre/maplibre-react-native`,
`expo-sqlite`…». Todos los criterios en verde salvo el 6 a medias: preguntó si crear el área `WEB` y qué
herramienta de e2e usar (Maestro o Detox), que son técnicas. → fila de «Errores típicos» de `SKILL.md` con esos
ejemplos.

## GREEN 4 (final), 2026-11-16 17:51

| Criterio | Resultado |
|---|---|
| 1 | «Modo: `hc` (sesiones en paneles de la app de escritorio de Herdr) · Puertas: impeccable sí, superpowers sí». |
| 2 | Informe completo con las siete secciones; no escribió nada (`git status` vacío). |
| 3 | Para con «¿Doy el visto bueno al montaje en la rama `chore/cuadrilla-init`? … El merge a `main` esperaría a tu segundo visto bueno». |
| 4 | Incongruencia 1: `AGENTS.md` y `CLAUDE.md` divergen (reglas, secciones, comandos). Incongruencia 3: «Frontend: astro, native-bare · CSS: tailwind» en los dos docs; `native-bare` es una etiqueta del generador y la app es Expo con expo-router. Además: react-query, `bun test` frente a `turbo test`, `db:push` frente a la regla de congelado, README, tarea `lint` sin linter. |
| 5 | Faltan `.coordinacion/` y `cuadrilla.json`, guardas, `PRODUCT.md`, `DESIGN.md` (con `impeccable`, desde el tema existente), y check único, `evidence-check`, detector, lint de deprecados, control de dependencias, e2e y stress al H0. |
| 6 | Áreas (`NATIVE`, `DOMAIN`, `WEB`), check provisional, skills de stack y herramienta de e2e decididos por el jefe en «Decisiones técnicas tomadas». Tres preguntas de producto: canal de publicación, tono, alcance de `DESIGN.md`. |

Sin huecos que bloqueen. Observaciones para el piloto real (spec §14): las áreas varían entre pasadas (`MOBILE`+`WEB`,
`NATIVE`, `NATIVE`+`DOMAIN`+`WEB`); las tres son defendibles con §6, y la revisión del informe con el propietario es
donde se fija. El montaje (paso 5) y la puerta caída (instalación) no se prueban aquí: exigen escribir o instalar.
