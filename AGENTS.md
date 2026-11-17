# AGENTS.md — reglas para trabajar en el plugin cuadrilla

## Qué es
`cuadrilla` es un plugin de Claude Code (a nivel de usuario, con marketplace local) que empaqueta una metodología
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

## Instalación
```
claude plugin marketplace add ~/Proyectos/cuadrilla
claude plugin install cuadrilla@cuadrilla --scope user
```

## Publicar un cambio

El plugin se instala desde este repositorio como marketplace local, así que un cambio no llega a los proyectos hasta
que se publica:

1. Sube `version` en `.claude-plugin/plugin.json` siguiendo semver: parche para correcciones, menor para algo nuevo
   compatible, mayor si cambia algo que los proyectos ya montados deban adaptar (p. ej. `cuadrilla.json`).
2. Con `npm test` y `claude plugin validate ./ --strict` en verde, commit en `main`.
3. `claude plugin marketplace update cuadrilla` (relee el marketplace local).
4. `claude plugin update cuadrilla@cuadrilla` (instala la versión nueva).
5. Reinicia la sesión de Claude Code: el plugin actualizado no se carga hasta entonces.

En cada proyecto, `/cuadrilla:init` en modo actualización compara su `cuadrillaVersion` con la `version` del plugin y
propone copiar las guardas que cambian y las claves nuevas de `cuadrilla.json`.

## Limitaciones
- El preflight no ve si un plugin instalado está deshabilitado (`enabledPlugins`): la puerta solo comprueba que esté
  instalado.
