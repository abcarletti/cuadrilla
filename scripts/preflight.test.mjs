// Tests de las puertas de plugins y de la detección de modo.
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
