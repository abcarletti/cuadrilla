# Diseño de interfaz (estándar en todos los proyectos)

El diseño con la skill `impeccable` es estándar del propietario en todos los proyectos, tengan UI o no (por eso la
puerta del preflight). Los revisores de código y los detectores por texto no cazan que un diseño no convence: por
eso hay un revisor estricto de diseño independiente.

## Documentos
- `PRODUCT.md` (qué es el producto y para quién) es obligatorio siempre; `DESIGN.md` (el mundo visual decidido),
  cuando el proyecto tiene UI. Los dos se leen antes de escribir un componente. Sin UI no hay `DESIGN.md`.
- Si una tarea necesita algo que `DESIGN.md` no cubre, o lo que dice es mejorable, **se amplía o corrige
  `DESIGN.md` primero**, de forma coherente con lo que ya dice, y se anota en el commit. Nunca se improvisa un
  estilo en el componente.
- `DESIGN.md` lo produce la skill `impeccable`; no hay plantilla.

## Toda tarea de UI
1. Al empezar: invocar `impeccable` y `frontend-design`; `shadcn` para componentes si el proyecto lo usa (leer su
   `components.json`). Las skills de stack móvil añaden las suyas.
2. Textos por el sistema de i18n del proyecto si lo tiene; nunca cadenas sueltas en componentes.
3. Mobile-first y accesible: contraste AA, teclado, etiquetas y `aria-*` correctos, objetivos táctiles cómodos.
4. Antes de darla por hecha: `web-design-guidelines` sobre los ficheros tocados, correcciones, y comprobación real:
   - **Web**: navegador real a 360 px de ancho y en escritorio (p. ej. 360×780 y 1280×800), en claro y oscuro.
   - **Móvil**: simulador iOS y Android, en claro y oscuro.
   Capturas a fichero (fuera del repo o borradas antes del merge), no árboles de accesibilidad en el contexto.
5. El check del proyecto incluye el detector de impeccable (`npx impeccable detect <rutas de UI>`) cuando hay UI
   web. Un hallazgo se corrige; solo se ignora con `impeccable ignores` y motivo, y se dice en la revisión.

## Revisor estricto de diseño
- Sesión independiente (`cuadrilla:revisor-diseno`, sonnet `high`) en **cada tarea que crea o rehace una pantalla**,
  además del revisor de código. En tareas de UI pequeñas (ajustes, bajas, textos), un único revisor independiente
  hace código y diseño con las mismas skills y la misma comprobación real.
- Trabaja sobre la app real en las anchuras y temas de arriba, con `impeccable` y `web-design-guidelines`.
- Juzga si la pantalla está **bien diseñada de verdad**, no solo si cumple los tokens: jerarquía, densidad, ritmo,
  tipografía, estados vacío, de carga y de error, tacto en móvil, coherencia entre pantallas.
- Fidelidad a `DESIGN.md`: ningún color, radio, tipografía o espaciado inventado.
- Informe a fichero por gravedad; responde con la ruta y el recuento. **Nada se mergea con hallazgos de diseño
  altos o medios abiertos.**

## Cierre de un hito con UI
- Revisión estricta de diseño de **toda** la app, no solo de lo nuevo.
- El propietario no ve pantallas a medio hito. Si pide verlas antes, se le avisa de que no están terminadas ni
  revisadas antes de enseñarlas.

## Prohibido por defecto
Salvo decisión explícita en `DESIGN.md`: Inter como tipografía, degradados decorativos, texto con degradado,
sombras de brillo, todo metido en tarjetas, iconos y textos de relleno, animaciones sin propósito.
