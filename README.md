# cuadrilla

Plugin de Claude Code que empaqueta una metodología de trabajo con varios agentes: un jefe, coordinadores por
área, implementadores y revisores, con un cerebro compartido en `.coordinacion/` dentro de cada proyecto.

## Instalación

```
claude plugin marketplace add ~/Proyectos/cuadrilla
claude plugin install cuadrilla@cuadrilla --scope user
```

## Requisitos

- Node ≥ 22 (las guardas de `.coordinacion/scripts/` y el preflight son scripts de Node sin dependencias).
- Plugin `impeccable` (diseño de interfaz).
- Plugin `superpowers` (planes, TDD y revisión).

## Uso

- `/cuadrilla:init`: prepara el proyecto actual (crea `.coordinacion/` y `.coordinacion/cuadrilla.json`).
- `/cuadrilla:siguiente`: abre el siguiente hito con el flujo.
- También vale decir «jefe, vamos con lo siguiente».

Un proyecto sin `.coordinacion/cuadrilla.json` no se toca: el plugin solo sugiere `/cuadrilla:init`.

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

- El preflight solo ve si `impeccable` y `superpowers` están instalados (`installed_plugins.json`), no si están
  deshabilitados (`enabledPlugins` de los ajustes): un plugin instalado pero deshabilitado pasa la puerta. Si sus
  skills no aparecen, compruébalo con `claude plugin list` y actívalo con `claude plugin enable`.

## Desarrollo

```
npm test
claude plugin validate ./ --strict
```
