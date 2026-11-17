# AGENTS.md — reglas para trabajar en el plugin cuadrilla

## Qué es
`cuadrilla` es un plugin de Claude Code (privado, a nivel de usuario) que empaqueta una metodología
de trabajo con varios agentes: jefe, coordinadores, implementadores y revisores, con un cerebro compartido en
`.coordinacion/` dentro de cada proyecto. El diseño está en `docs/superpowers/specs/2026-11-16-cuadrilla-design.md`.

## Estructura
- `.claude-plugin/`: `plugin.json` y `marketplace.json`.
- `skills/` y `agents/`: el contenido del plugin (los comandos `/cuadrilla:init` y `/cuadrilla:siguiente` son skills).
- `templates/`: plantillas que `/cuadrilla:init` copia al proyecto.
- `scripts/`: herramientas en Node (ESM `.mjs`, sin dependencias) con sus tests `*.test.mjs`.
- `docs/`: la spec de diseño (`docs/superpowers/specs/`) y los registros de pruebas de las skills (`docs/pruebas/`).
- `.claude/CLAUDE.md`: importa este fichero (un `CLAUDE.md` en la raíz hace fallar `validate --strict`).

## Convenciones
- Contenido (skills, agentes, plantillas, docs, comentarios) en español con ortografía completa; identificadores,
  nombres de fichero, claves JSON y comandos en inglés y sin tildes.
- Commits en inglés, Conventional Commits, sin ninguna línea de atribución a IA.
- Ningún `rm -rf` con variables; rutas literales.
- Las horas salen de `date`, nunca se escriben a mano.
- Cada `SKILL.md` de menos de 200 líneas; el detalle va en `references/`. Las rutas del plugin se escriben con
  `${CLAUDE_PLUGIN_ROOT}` o `${CLAUDE_SKILL_DIR}`, nunca absolutas.
- Nada específico de un proyecto concreto en el núcleo; solo como ejemplo marcado.
- Scripts: Node ≥ 22, cero dependencias, tests con `node --test`; salida 0 bien, 1 comprobación fallida,
  2 uso o estado incorrecto.

## Antes de cada commit
```
npm test
claude plugin validate ./ --strict
```

## Instalación y publicación
Repo privado en GitHub (`abcarletti/cuadrilla`) que hace a la vez de plugin y de marketplace. Cómo instalarlo, con
credenciales de git, y cómo publicar un cambio está en el `README.md`; no se duplica aquí.

En la máquina de desarrollo el marketplace es esta copia local, y Claude Code carga el plugin **en el sitio**, sin
cachearlo: lo que haya en el árbol principal es lo que usan todas las sesiones al arrancar. Por eso el trabajo se hace
en un worktree y solo llega a `main` revisado y con `npm test` y `claude plugin validate ./ --strict` en verde.
Cada publicación sube `version` (semver) en `.claude-plugin/plugin.json` y se empuja a GitHub.

## Limitaciones
- El preflight no ve si un plugin instalado está deshabilitado (`enabledPlugins`): la puerta solo comprueba que esté
  instalado.
