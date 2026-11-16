---
name: stack-expo-rn
description: Comprobaciones de apps móviles Expo y React Native. Úsala cuando el AGENTS.md del proyecto declare cuadrilla:stack-expo-rn en «Stack de cuadrilla», o al trabajar en una app Expo o React Native dentro de un proyecto con cuadrilla.
---

# Stack Expo / React Native

La doctrina de arquitectura (navegación nativa, `@expo/ui`, NativeWind y CVA, feature vs shared) está en la skill de
usuario **`arquitectura-rn`**: se invoca al arrancar la app, crear una pantalla o un componente y no se duplica
aquí. Esta skill añade solo la comprobación y el control que exige cuadrilla. Lo de diseño de interfaz
(`impeccable`, `DESIGN.md`) está en `${CLAUDE_PLUGIN_ROOT}/skills/cuadrilla/references/diseno.md`.

## Comprobación en simulador (obligatoria en toda tarea de UI)
Simulador iOS **y** emulador Android, en claro **y** oscuro, con capturas a fichero (nunca árboles de accesibilidad
en el contexto). Las capturas van a una ruta absoluta fuera del repo (el scratchpad de la sesión) o se borran antes
del merge; el revisor de diseño las abre desde ahí.

```
xcrun simctl ui booted appearance dark        # o light
xcrun simctl io booted screenshot /ruta/absoluta/scratchpad/ios-dark.png
adb shell "cmd uimode night yes"              # o no
adb exec-out screencap -p > /ruta/absoluta/scratchpad/android-dark.png
```

- Cuatro capturas por pantalla nueva o rehecha: iOS y Android × claro y oscuro. Una pantalla más con estados
  vacío, de carga y de error.
- Probar también con texto del sistema grande y con lector de pantalla cuando la pantalla tenga controles propios.
- Si el simulador no arranca (pasa tras actualizar Xcode o Expo), se diagnostica y se apunta en `pendientes.md`;
  no se da la comprobación por hecha con solo los tests.

## Trampas reales de @expo/ui
- Un hijo condicional dentro de un `Host` (o de un contenedor de formulario nativo) se monta **dentro de un
  contenedor fijo**, nunca como hermano que aparece: en Android, Fabric saca y vuelve a meter los hermanos de
  detrás y Compose los recompone desde cero (parpadeo de iconos, pérdida de estado).
- Una vista de React Native dentro de un formulario nativo va en el hueco que ofrezca el componente para vistas
  alojadas, no suelta dentro de un `ScrollView` (puede colapsar a altura cero).
- Lo que se ve bien en un SO puede fallar en el otro: toda pantalla se comprueba en los dos antes del merge.

## Deprecados
- `@typescript-eslint/no-deprecated` activo (con `parserOptions` de proyecto) y en el check; también para las APIs
  de Expo, React Native y expo-router. Si el SDK solo ofrece la versión deprecada, se explica en un comentario.
- `type` sobre `interface` salvo para extender; sin `any`; sin `enum` (uniones de literales).

## Dependencias
- Las versiones de librerías nativas las fija el SDK de Expo: se añaden con `npx expo install <paquete>`, nunca con
  `npm install` a ciegas, y `npx expo install --check` debe salir limpio.
- `npx expo-doctor` limpio antes de cerrar un hito.
- Código muerto y dependencias sin uso: `npx knip` (o `depcheck`) en el check. Cada librería nativa nueva exige
  medir antes la huella (tamaño del binario, módulos nativos, si requiere nuevo build de desarrollo).
- Herramientas de desarrollo en `devDependencies`.

## Tests
- Componentes y hooks con la librería de testing del proyecto, por comportamiento visible (roles, textos por i18n).
- La lógica pura (cálculos, formateo, estado) en paquetes o módulos sin dependencia de React Native, probados con
  el ejecutor del proyecto; lo nativo se verifica en simulador.
- e2e móvil (Maestro, Detox…) solo si el proyecto lo declara; se ejecuta al cerrar hito.

## Antes de dar por hecho
check único en verde, `npx expo install --check` limpio, capturas iOS/Android claro/oscuro revisadas, i18n sin
cadenas sueltas, y revisión de diseño independiente si la pantalla es nueva.
