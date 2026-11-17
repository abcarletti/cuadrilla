// Tests de las puertas de plugins, de la detección de modo y del script ejecutado de verdad.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectMode, pluginInstalled, ancestorOrSame } from './preflight.mjs';

const todos = () => true;
const ninguno = () => false;

test('detectMode: HC_TERMINAL_ID gana a HERDR_ENV (herencia de entorno)', () => {
  const r = detectMode({ HC_TERMINAL_ID: 't1', HERDR_ENV: '1' }, todos);
  assert.equal(r.mode, 'hc');
});

test('detectMode: solo HERDR_ENV es herdr', () => {
  assert.equal(detectMode({ HERDR_ENV: '1' }, ninguno).mode, 'herdr');
});

test('detectMode: sin variables es subagents', () => {
  assert.equal(detectMode({}, todos).mode, 'subagents');
});

test('detectMode: installed lista los binarios presentes', () => {
  const r = detectMode({}, (b) => b === 'hc' || b === 'herdr');
  assert.deepEqual(r.installed, ['hc', 'herdr']);
  assert.deepEqual(detectMode({}, ninguno).installed, []);
});

const entrada = (extra) => ({ version: 2, plugins: { 'x@y': [extra] } });

test('pluginInstalled: scope user es true', () => {
  assert.equal(pluginInstalled(entrada({ scope: 'user' }), 'x@y', '/a/b'), true);
});

test('pluginInstalled: project con cwd igual o ancestro es true', () => {
  const inst = entrada({ scope: 'project', projectPath: '/a/b' });
  assert.equal(pluginInstalled(inst, 'x@y', '/a/b'), true);
  assert.equal(pluginInstalled(inst, 'x@y', '/a/b/c/d'), true);
});

test('pluginInstalled: project de otra carpeta es false, también con prefijo textual', () => {
  const inst = entrada({ scope: 'project', projectPath: '/a/b' });
  assert.equal(pluginInstalled(inst, 'x@y', '/a/bc'), false);
  assert.equal(pluginInstalled(inst, 'x@y', '/otro'), false);
});

test('pluginInstalled: null, id ausente o estructura rara es false', () => {
  assert.equal(pluginInstalled(null, 'x@y', '/a'), false);
  assert.equal(pluginInstalled({ plugins: {} }, 'x@y', '/a'), false);
  assert.equal(pluginInstalled({}, 'x@y', '/a'), false);
  assert.equal(pluginInstalled({ plugins: { 'x@y': 'raro' } }, 'x@y', '/a'), false);
});

test('ancestorOrSame respeta segmentos', () => {
  assert.equal(ancestorOrSame('/a/b/', '/a/b/c'), true);
  assert.equal(ancestorOrSame('/a/b', '/a/bc'), false);
  assert.equal(ancestorOrSame('/', '/a'), true);
});

// Ejecución real del script: CLAUDE_CONFIG_DIR apunta a un directorio temporal vacío (ningún plugin instalado).

const script = fileURLToPath(new URL('./preflight.mjs', import.meta.url));

function emptyConfigDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-preflight-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const run = (file, args, configDir) =>
  spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: configDir } });

test('CLI: sin plugins instalados imprime el JSON con las puertas caídas y sale con 1', (t) => {
  const r = run(script, [], emptyConfigDir(t));
  assert.equal(r.status, 1, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.gates, { impeccable: false, superpowers: false });
});

test('CLI: lanzado a través de un enlace simbólico también se ejecuta', (t) => {
  const dir = emptyConfigDir(t);
  const link = path.join(dir, 'preflight-link.mjs');
  fs.symlinkSync(script, link);
  const r = run(link, [], dir);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).gates, { impeccable: false, superpowers: false });
});

test('CLI: --cwd sin valor sale con 2', (t) => {
  const r = run(script, ['--cwd'], emptyConfigDir(t));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Uso: node preflight\.mjs/);
});
