# AGENTS.md — reglas para trabajar en el plugin cuadrilla

## Qué es
`cuadrilla` es un plugin de Claude Code (repo privado en GitHub, licencia MIT) que empaqueta una metodología
de trabajo con varios agentes de cualquier herramienta: jefe, coordinadores, implementadores y revisores, con guardas
mecánicas y un cerebro compartido en `.coordinacion/` dentro de cada proyecto. El diseño de la 1.0 está en
`docs/diseno/2026-12-13-cuadrilla-agnostica.md`; el plan de 1.0a, en `docs/planes/2026-12-13-cuadrilla-1.0a.md`, y el
de 1.0b, en `docs/planes/2026-12-14-cuadrilla-1.0b.md`.

## Estructura
- `.claude-plugin/`: `plugin.json` y `marketplace.json` (el plugin sigue en la raíz, decisión D1).
- `skills/cuadrilla/`: el método, independiente de la herramienta (`SKILL.md`, `method/`, `briefs/`).
- `skills/init/` y `skills/siguiente/`: el adaptador fino de Claude Code (`/cuadrilla:init` y `/cuadrilla:siguiente`).
- `skills/stack-*/`: skills de stack opcionales.
- `adapters/`: lo que `adapter-install.mjs` copia al `HOME` para opencode y Codex (`agents/` con las skills
  `cuadrilla-init` y `cuadrilla-siguiente`, `opencode/commands/`); no nombra nada de Claude.
- `examples/minimal-project/`: proyecto mínimo para recorrer un hito solo con scripts; lo ejecuta `scripts/examples.test.mjs`.
- `templates/`: lo que `install.mjs` y `init` copian al proyecto (`coordinacion/`, `hooks/`, `AGENTS.md`, `PRODUCT.md`).
- `scripts/`: herramientas en Node (ESM `.mjs`, sin dependencias) con sus tests `*.test.mjs`. `install.mjs` copia al
  proyecto todo `scripts/*.mjs` y `scripts/lib/*.mjs` salvo los tests y `INSTALL_ONLY` (`lib/install-plan.mjs`);
  `doctor.mjs` diagnostica máquina y proyecto. Lo específico de Claude Code vive solo en `lib/claude-code.mjs`,
  `lib/executors-known.mjs` y `lib/usage-claude.mjs` (los logs de sesión de Claude para `measure.mjs`).
- `docs/`: diseño (`diseno/`), planes (`planes/`), investigación, registros de pruebas (`pruebas/`), la referencia de
  órdenes `docs/reference/cli.md` (en inglés; `scripts/cli-doc.test.mjs` exige una sección por cada script) y la guía de
  migración `migration-0.6-to-1.0.md` (en inglés).
- `README.md`, `CHANGELOG.md` (en inglés), `LICENSE` y `.github/workflows/test.yml`.
- `.claude/CLAUDE.md`: importa este fichero (un `CLAUDE.md` en la raíz hace fallar `validate --strict`).

## Convenciones
- Contenido en español con ortografía completa (agentes, plantillas, `docs/` internos); identificadores,
  nombres de fichero, claves JSON y comandos en inglés y sin tildes.
- Desde la 1.0 van en inglés el método (`skills/cuadrilla/`), los encargos, `README.md`, `CHANGELOG.md`, los mensajes
  nuevos de los scripts y los comentarios de código nuevos; los comentarios existentes en español no se traducen salvo
  en el código que se reescribe.
- Commits en inglés, Conventional Commits, sin ninguna línea de atribución a IA.
- Ningún `rm -rf` con variables; rutas literales.
- Las horas salen de `date`, nunca se escriben a mano.
- `skills/cuadrilla/SKILL.md` de 120 líneas como mucho, cada `method/*.md` de 150 y cada `briefs/*.md` de 60; los demás
  `SKILL.md`, de menos de 200. Las rutas del plugin se escriben con
  `${CLAUDE_PLUGIN_ROOT}` o `${CLAUDE_SKILL_DIR}`, nunca absolutas, y solo en `skills/init/`, `skills/siguiente/` y
  los ficheros del adaptador: el método (`skills/cuadrilla/`) no nombra rutas de Claude.
- Nada específico de un proyecto concreto en el núcleo; solo como ejemplo marcado.
- Scripts: Node ≥ 22, cero dependencias, tests con `node --test`; salida 0 bien, 1 comprobación fallida,
  2 uso o estado incorrecto.

## Antes de cada commit
```
npm test
claude plugin validate ./ --strict
node scripts/version.mjs
```

## Instalación y publicación
Repo privado en GitHub (`abcarletti/cuadrilla`) que hace a la vez de plugin y de marketplace. Cómo instalarlo, con
credenciales de git, y cómo publicar un cambio está en el `README.md`; no se duplica aquí.

Se instala desde GitHub, así que un cambio no llega a ninguna sesión hasta que se publica: sube `version` (semver) con
`node scripts/version.mjs set <semver>` (escribe `package.json`, `plugin.json` y `marketplace.json`), merge a `main` revisado y con `npm test` y `claude plugin validate ./ --strict` en verde,
`git push` y actualizar el marketplace. Para probar sin publicar, instalación local (opción B del README).

## Limitaciones
- `doctor` no ve si un plugin instalado está deshabilitado (`enabledPlugins`): solo comprueba que esté instalado.
