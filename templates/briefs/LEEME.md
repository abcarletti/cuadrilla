# `.coordinacion/briefs/`: añadidos del proyecto a los briefs base

Los briefs base de cada rol (coordinador, revisor de plan, revisor de código, revisor de diseño, auditor...) viven en el
plugin `cuadrilla` y se aplican tal cual. Aquí se guarda **solo lo que el proyecto añade**, un fichero por rol, con el
mismo nombre que el rol (`revisor-codigo.md`, `coordinador-<area>.md`, `auditoria.md`, ...). El jefe los lee junto con
el brief base al lanzar cada sesión. Si un fichero no existe, el rol usa solo el base.

Ejemplos de lo que va aquí: un revisor extra para un área (seguridad, migraciones, accesibilidad), puntos de la
checklist propios del proyecto, comandos de comprobación específicos, trampas aprendidas en hitos anteriores.

Reglas: corto, en español, un añadido por línea con su motivo, y se actualiza en el mismo commit que lo deja obsoleto.

## Campos de `cuadrilla.json` que `/cuadrilla:init` debe fijar

La plantilla `cuadrilla.json` trae valores de ejemplo válidos (pasan `loadConfig`) que `init` sobrescribe siempre:

- `areas`: una por coordinador, en mayúsculas (`^[A-Z][A-Z0-9-]*$`). Ejemplo de plantilla: `["APP"]`.
- `commands.check`: el check único del proyecto; cadena no vacía obligatoria. Ejemplo de plantilla: `npm run check`.
- `commands.e2e` y `commands.stress`: cadena o `null`. `null` = infraestructura pendiente del H0 (el cierre queda
  anotado «pendiente de H0», nunca verde). La plantilla trae `null` en ambos.
- `e2eTriggers`: prefijos de ruta cuyo cambio obliga a correr el e2e antes de registrar una tarea. La plantilla
  trae `[]`.
- `cuadrillaVersion`: la versión del plugin con la que se montó o actualizó la cuadrilla.
