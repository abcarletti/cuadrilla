# Revisión

Revisar no es comprobar que se cumple el plan: es comprobar que el resultado es buena ingeniería aunque el plan
diga otra cosa. Si el plan contiene algo mejorable, se cuestiona y se corrige el plan; no se ejecuta en silencio.
El propietario nunca debe ser quien detecte un problema técnico.

## Gravedades

| Gravedad | Significa | Efecto |
|---|---|---|
| Alta | Fallo de corrección, seguridad, pérdida o fuga de datos, guarda apagada, API deprecada, dependencia innecesaria en producción | Bloquea el merge |
| Media | Deuda que dolerá pronto: test que prueba implementación, doc falsa, duplicación, convención rota, estado vacío o de error ausente, **un intermitente** | Bloquea el merge |
| Baja | Mejora de estilo o de claridad sin coste futuro claro | Se corrige o se apunta en `pendientes.md` con su hito |

**Nada se mergea con hallazgos altos o medios abiertos**, de código ni de diseño. Los hallazgos vuelven al
implementador y el revisor confirma la corrección.

**Un intermitente** (una prueba que falla y pasa con el mismo código, también si pasa al reintentar dentro del
runner) es **gravedad media como mínimo** y nunca se arregla relanzando: queda en la memoria de ejecuciones
(`flujo-hito.md` §8) y el cierre lo exige saldado, con código nuevo o con una explicación si fue del entorno. Los
reintentos de Vitest no dejan rastro, por eso `retry: 0` es obligatorio en su configuración y `skip-check` rechaza
otro valor, también por prueba o por `describe`.

**Confirmación de correcciones.** Revisa solo lo que cambió y si cierra cada hallazgo, con el mismo modelo que la
revisión original salvo en un caso: si **todos** los hallazgos a confirmar son mecánicos (un texto, un import o una
variable sobrante, un nombre, el formato, un comentario desactualizado) y ninguno era alto, la confirmación va con
`haiku` `medium`. Nunca con haiku en diseño, ni si la revisión original era opus. Si el diff de la
corrección toca algo más que esos hallazgos, el revisor haiku no aprueba: lo dice, y el coordinador relanza la
confirmación con el modelo original.

## Revisor de código: checklist (cada tarea, sesión independiente)

1. **Deprecados y sin mantenimiento**: ninguna API ni paquete deprecado o abandonado, en ningún lenguaje del
   proyecto; el lint de deprecados está activo y en verde.
2. **Huella de dependencias**: diff de los manifiestos y ficheros de bloqueo; por qué entra cada dependencia nueva
   (`go mod why`, `npm ls`, `pnpm why`…); nada sin uso; nada de desarrollo en producción.
3. **Código muerto, duplicado o copiado sin adaptar.**
4. **Seguridad**: secretos, inyección, permisos comprobados en el servidor, aislamiento entre usuarios u
   organizaciones (con el mecanismo del proyecto: políticas de la base de datos, filtros por propietario…).
5. **Tests de comportamiento real**, no de implementación; el test falla sin el cambio.
6. **Documentación y comentarios** que siguen siendo ciertos; `.coordinacion/` al día en el mismo commit.
7. **Repo limpio**: sin ficheros sueltos, generados desactualizados ni rutas absolutas de la máquina del
   propietario en código o docs.
8. **Convenciones** del `AGENTS.md` del proyecto (idiomas, nombres, commits sin atribución a IA).
9. **Sesión y datos por usuario**: si la tarea toca sesión, login o datos por usuario u organización, ¿se ha
   probado con dos cuentas en el mismo navegador y en dos pestañas?
10. **Conexiones dentro de transacciones**: ¿alguna llamada dentro de una transacción pide otra conexión, del mismo
    pool o de otro?
11. **Reintentos que `skip-check` sigue sin ver.** Rechaza los de la configuración del runner y los de las pruebas
    (`{ retry: N }`, `.retry(N)`, `test.describe.configure({ retries: N })`, `test.info().retry`). No ve la forma
    abreviada en la configuración (`const retries = 2; export default { retries }`) ni un runner o helper propio que
    reintente (un `retryTest(...)` de la casa, un bucle que repite la prueba): búscalos en el diff, porque esconden
    intermitentes.

Revisor opus `high` solo cuando la tarea toca seguridad, permisos, sesión o aislamiento entre usuarios u
organizaciones; el resto, sonnet `high` (`roles.md`). En las de seguridad y datos responde además explícitamente:
«¿puede un usuario u organización ver o escribir datos de otro?» y «¿puede alguien escalar privilegios?».

El revisor escribe el informe en un fichero (scratchpad o worktree sin versionar), por gravedad, cada hallazgo con
fichero y línea, por qué importa y la corrección concreta, y **responde solo con la ruta y el recuento por
gravedad**. Usa `superpowers:requesting-code-review` como formato de encargo.

## Revisor estricto de diseño
Ver `diseno.md`. Mismas gravedades; nada de UI se mergea con hallazgos de diseño altos o medios.

## Revisor de planes (antes de ejecutar un hito)
Busca lo que haría que un implementador construyera algo incorrecto o de mala calidad siguiendo el plan al pie de
la letra. Comprueba **con herramientas, no de memoria**:
1. Que cada función, tipo u opción de librería citada existe y no está deprecada en la versión fijada (módulo
   temporal en el scratchpad; `go doc`, `npm view` con la fecha de publicación, context7).
2. Huella de dependencias medida y si alguna sobra o tiene una alternativa mucho más ligera.
3. Coherencia entre los planes de las áreas y con el código real de la rama base (nombres, firmas, rutas).
4. Ciclos de dependencias y violaciones de las reglas de módulos del `AGENTS.md` y `arquitectura.md`.
5. Seguridad: sesiones, CSRF, tokens, aislamiento, enumeración, límites de frecuencia, secretos en logs o colas.
6. Huecos respecto a lo que la spec exige para el hito.
7. Pasos ambiguos donde el implementador tendría que adivinar algo que importa; un «valorar» o un «o bien» es un
   hallazgo.
8. Que cada tarea fija el modelo de implementador y revisor y cabe en unos 100 k tokens de contexto, que el plan no
   pasa de 10 tareas y que hay como mucho una tarea con implementador opus en el hito.

Lee solo los planes, las secciones de la spec que citan y los ficheros y APIs que nombran, con `rg` y por rangos de
líneas; verifica todas las APIs en un único módulo temporal. En una segunda pasada o tras una edición del plan,
revisa solo el diff. No modifica el repo: informe por gravedad en el scratchpad y responde solo con la ruta y el recuento por gravedad.
No aplica correcciones: las aplica el planificador a partir de su informe, en el sitio (sin addendums), con las
decisiones que el jefe dé sobre las opciones abiertas y una pasada final de coherencia; el jefe lee el diff.

## Auditor de cierre de hito
Arquitecto externo y crítico que no participó en la construcción y no se fía de la documentación ni de los commits:
lo comprueba en el código y ejecutándolo. Audita toda la rama base al cierre contra lo que se pretendía (spec, ADR,
`.coordinacion/`), no contra sus gustos.
- Por orden: **arquitectura** (límites, acoplamientos que dolerán en los hitos siguientes, sobreingeniería),
  **estabilidad** (tests intermitentes: lee `node .coordinacion/scripts/runs.mjs status` y la evidencia v2 del
  cierre (memoria, rojos explicados con su motivo, repeticiones); repite el check y los tests varias veces;
  concurrencia; medidas de «estabilización» que tapan la causa; una explicación que calle un intermitente), **rendimiento** (consultas N+1, índices frente a consultas reales, pools,
  tamaño de bundle), **seguridad**, **buenas prácticas y mantenibilidad**, y **proceso** (¿las guardas y revisiones
  cazan lo que deben?, ¿qué se les escapa?).
- No modifica ningún fichero del repo; si experimenta, en un worktree aparte que borra al terminar.
- Concreto: fichero y línea, consulta exacta, medida obtenida, corrección propuesta con su coste. Distingue defecto
  real de elección legítima con la que no coincide.
- Informe en `.coordinacion/auditorias/<fecha>-<hito>.md`: veredicto en cinco líneas; hallazgos por gravedad (qué,
  dónde, por qué importa, cómo corregir, en qué hito); lo que está bien y debe preservarse; riesgos para los
  próximos hitos; recomendación de proceso (qué guarda o paso de revisión añadiría). Responde solo con la ruta y el recuento por
  gravedad.
