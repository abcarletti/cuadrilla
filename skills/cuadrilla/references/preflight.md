# Preflight: puertas caídas

Lo lee el jefe cuando `node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.mjs` sale con un código distinto de 0 (alguna de
las puertas `impeccable` o `superpowers` no pasa). **Para** y ofrece al propietario, por cada puerta caída, las dos
vías:
- (a) **«Instálalo tú»**: pide confirmación y, solo con ella, ejecuta uno a uno los comandos de
  `install.<plugin>.cli`. Un plugin recién instalado no se carga hasta reiniciar la sesión: díselo
  (`install.nota`) y **para** hasta que reinicie y vuelva a pedirlo.
- (b) **«Lo instalo yo»**: dale los pasos de `install.<plugin>.manual` y la nota `install.nota`, y para.

Tras el reinicio, se vuelve a lanzar el preflight; sin las dos puertas en verde no se sigue.
