# Architecture: system map

Detail in <<`docs/adr/`, the spec>>. This is the map for getting oriented; it is updated in the same commit that changes it.

## Repository
<<Top-level directory tree with one line per entry: what it is and what stack it uses.>>

## Commands
<<The single check and what it is made of, the e2e, the stress, how to start it locally. It must match `cuadrilla.json`.>>

## <<Backend / module / layer>>
<<Structure, main flows, where each thing lives, invariants that cannot be broken.>>

## <<Frontend / mobile app / another layer>>
<<Same.>>

## Dependency rules
<<What may import what (modules, features, packages). Mark which ones a test or the lint watches and which only the review does.>>

## Data and security
<<Schema, migrations, isolation between users or organizations, permissions, secrets. Only what applies to the project.>>
