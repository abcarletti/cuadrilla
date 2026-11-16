# Arquitectura: mapa del sistema

Detalle en <<`docs/adr/`, la spec>>. Esto es el mapa para orientarse; se actualiza en el mismo commit que lo cambia.

## Repositorio
<<Árbol de directorios de primer nivel con una línea por cada uno: qué es y qué stack usa.>>

## Comandos
<<El check único y de qué se compone, el e2e, el stress, cómo se arranca en local. Debe coincidir con `cuadrilla.json`.>>

## <<Backend / módulo / capa>>
<<Estructura, flujos principales, dónde vive cada cosa, invariantes que no se pueden romper.>>

## <<Frontend / app móvil / otra capa>>
<<Ídem.>>

## Reglas de dependencias
<<Qué puede importar a qué (módulos, features, paquetes). Marca cuáles vigila un test o el lint y cuáles solo la revisión.>>

## Datos y seguridad
<<Esquema, migraciones, aislamiento entre usuarios u organizaciones, permisos, secretos. Solo lo que aplique al proyecto.>>
