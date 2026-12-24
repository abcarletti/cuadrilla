// Tests of archive.mjs: old dated sections leave decisiones.md whole, and nothing is lost.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import './lib/test-git-env.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'archive.mjs')
const TEXT = `# Decisiones

Intro.

## 2026-10-30 — Uno
- [jefe] a

## 2026-11-09 / 10 — Dos
\`\`\`
## 2020-01-01 dentro de un bloque
\`\`\`

## Sin fecha
- se queda

## 2026-12-01 — Tres
- [propietario] c
`

function project(t, text = TEXT) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-archive-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  spawnSync('git', ['init', '-q'], { cwd: dir })
  fs.mkdirSync(path.join(dir, '.coordinacion'))
  fs.writeFileSync(path.join(dir, '.coordinacion/decisiones.md'), text)
  const read = f => fs.readFileSync(path.join(dir, '.coordinacion', f), 'utf8')
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' })
  return { dir, read, run }
}

test('moves the older sections by month and keeps the rest, losing no line', t => {
  const { read, run } = project(t)
  const r = run('--before', '2026-12-01')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /moved 2 sections/)
  assert.match(read('archivo/decisiones-2026-10.md'), /## 2026-10-30 — Uno\n- \[jefe\] a/)
  assert.match(read('archivo/decisiones-2026-11.md'), /Dos\n```\n## 2020-01-01 dentro/)
  const kept = read('decisiones.md')
  assert.match(kept, /^# Decisiones\n\nIntro\.\n\n## Sin fecha\n- se queda\n\n## 2026-12-01 — Tres\n/)
  const all = kept + read('archivo/decisiones-2026-10.md') + read('archivo/decisiones-2026-11.md')
  for (const line of TEXT.split('\n').filter(Boolean)) assert.ok(all.includes(line), line)
  assert.match(run('--before', '2026-12-01').stdout, /no section/)
})

test('a section with a newer date inside stays, and so does the last one', t => {
  const { read, run } = project(t, '# D\n\n## 2026-10-01 — Viva\n- 2026-12-20: nueva\n\n## 2026-10-02 — Vieja\n- x\n\n## 2026-10-03 — Última\n- sin fecha, recién escrita\n')
  assert.match(run('--before', '2026-12-01').stdout, /moved 1 sections/)
  assert.match(read('decisiones.md'), /Viva[\s\S]*Última/)
  assert.doesNotMatch(read('decisiones.md'), /Vieja/)
})

test('a top heading ends a section and stays, a nested fence does not split one, and a day must exist', t => {
  const old = '## 2026-10-01 — Vieja\n````md\n```\n## 2026-10-02 — Dentro\n```\n````\n'
  const { read, run } = project(t, `# D\n\n${old}\n# Reglas fijas\n- se quedan\n\n## 2026-12-02 — Última\n- x\n`)
  assert.equal(run('--before', '2026-02-31').status, 2)
  assert.match(run('--before', '2026-12-01').stdout, /moved 1 sections/)
  assert.match(read('decisiones.md'), /# D\n[\s\S]*# Reglas fijas\n- se quedan/)
  assert.doesNotMatch(read('decisiones.md'), /Dentro/)
  assert.ok(read('archivo/decisiones-2026-10.md').includes(old.trimEnd()))
})

test('appends to a month already archived; --dry-run writes nothing; bad usage exits 2', t => {
  const { dir, read, run } = project(t)
  run('--before', '2026-11-01')
  fs.appendFileSync(path.join(dir, '.coordinacion/decisiones.md'), '\n## 2026-10-31 — Tardía\n- d\n\n## 2026-12-02 — Cuatro\n- e\n')
  const before = read('decisiones.md')
  assert.match(run('--before', '2026-11-01', '--dry-run').stdout, /would move 1/)
  assert.equal(read('decisiones.md'), before)
  run('--before', '2026-11-01')
  assert.match(read('archivo/decisiones-2026-10.md'), /Uno[\s\S]*Tardía/)
  for (const args of [[], ['--before'], ['--before', 'ayer'], ['--before', '2026-13-45'], ['--x', '2026-11-01']]) assert.equal(run(...args).status, 2)
})
