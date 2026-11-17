#!/usr/bin/env node
// Puertas de plugins requeridos y detección del modo de ejecución de la cuadrilla.
// Uso: node preflight.mjs [--cwd <dir>]
// Salida 0: las dos puertas pasan. 1: falta algún plugin. 2: uso incorrecto.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BINARIOS = ['hc', 'herdr-app', 'herdr'];

export const PLUGINS = {
  impeccable: 'impeccable@impeccable',
  superpowers: 'superpowers@claude-plugins-official',
};

export const INSTALL = {
  impeccable: {
    cli: [
      'claude plugin marketplace add pbakaus/impeccable',
      'claude plugin install impeccable@impeccable --scope user',
    ],
    manual: ['/plugin marketplace add pbakaus/impeccable', '/plugin install impeccable@impeccable'],
  },
  superpowers: {
    cli: ['claude plugin install superpowers@claude-plugins-official --scope user'],
    manual: ['/plugin install superpowers@claude-plugins-official'],
  },
  nota: 'Reinicia la sesión de Claude Code después de instalar.',
};

// Modo: 'hc' (app de escritorio herdr-core), 'herdr' (multiplexor de terminal)
// o 'subagents'. Si ambos entornos están presentes (herencia), gana 'hc'.
export function detectMode(env, which) {
  const installed = BINARIOS.filter((b) => which(b));
  let mode = 'subagents';
  if (env.HC_TERMINAL_ID) mode = 'hc';
  else if (env.HERDR_ENV) mode = 'herdr';
  return { mode, installed };
}

// ¿`base` es igual o ancestro de `dir`? Comparación por segmentos de ruta.
export function ancestorOrSame(base, dir) {
  const rel = path.relative(path.resolve(base), path.resolve(dir));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// No se puede ver si el plugin está habilitado o deshabilitado desde este
// fichero; la puerta solo comprueba que esté instalado.
export function pluginInstalled(installed, pluginId, cwd) {
  const entradas = installed?.plugins?.[pluginId];
  if (!Array.isArray(entradas)) return false;
  return entradas.some((e) => {
    if (!e || typeof e !== 'object') return false;
    if (e.scope === 'user') return true;
    if (e.scope === 'project' && typeof e.projectPath === 'string') {
      return ancestorOrSame(e.projectPath, cwd);
    }
    return false;
  });
}

function installedPluginsPath(env) {
  const base = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(base, 'plugins', 'installed_plugins.json');
}

function readInstalled(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// Busca el binario en las entradas de PATH sin lanzar procesos.
function whichPath(bin, env = process.env) {
  for (const dir of (env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    try {
      fs.accessSync(path.join(dir, bin), fs.constants.X_OK);
      return true;
    } catch {
      // siguiente entrada
    }
  }
  return false;
}

function main(argv) {
  let cwd = process.cwd();
  const i = argv.indexOf('--cwd');
  if (i !== -1) {
    if (!argv[i + 1]) {
      console.error('Uso: node preflight.mjs [--cwd <dir>]');
      return 2;
    }
    cwd = path.resolve(argv[i + 1]);
  }
  const instalados = readInstalled(installedPluginsPath(process.env));
  const { mode, installed } = detectMode(process.env, (b) => whichPath(b));
  const gates = {
    impeccable: pluginInstalled(instalados, PLUGINS.impeccable, cwd),
    superpowers: pluginInstalled(instalados, PLUGINS.superpowers, cwd),
  };
  console.log(JSON.stringify({ mode, installed, gates, install: INSTALL }, null, 2));
  return gates.impeccable && gates.superpowers ? 0 : 1;
}

// Se comparan rutas reales: lanzado a través de un enlace simbólico, argv[1] es el enlace y import.meta.url el destino.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.exit(main(process.argv.slice(2)));
}
