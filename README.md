# cuadrilla

Plugin de Claude Code que empaqueta una metodología de trabajo con varios agentes: un jefe, coordinadores por
área, implementadores y revisores, con un cerebro compartido en `.coordinacion/` dentro de cada proyecto.

## Instalación

```
claude plugin marketplace add ~/Proyectos/cuadrilla
claude plugin install cuadrilla@cuadrilla --scope user
```

## Requisitos

- Plugin `impeccable` (diseño de interfaz).
- Plugin `superpowers` (planes, TDD y revisión).

## Uso

- `/cuadrilla:init`: prepara el proyecto actual (crea `.coordinacion/` y `.coordinacion/cuadrilla.json`).
- `/cuadrilla:siguiente`: abre el siguiente hito con el flujo.
- También vale decir «jefe, vamos con lo siguiente».

Un proyecto sin `.coordinacion/cuadrilla.json` no se toca: el plugin solo sugiere `/cuadrilla:init`.

## Desarrollo

```
npm test
claude plugin validate ./ --strict
```
