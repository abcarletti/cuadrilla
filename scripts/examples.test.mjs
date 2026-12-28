// Walks examples/minimal-project through one whole milestone with scripts only (no model, no network), in a temp dir.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('minimal-project goes from install to a closed milestone, and takes a quick change after it', { timeout: 120000 }, t => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cuadrilla-example-')))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const home = path.join(base, 'home')
  fs.mkdirSync(home)
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, 'xdg-config'),
    XDG_DATA_HOME: path.join(home, 'xdg-data'),
    XDG_STATE_HOME: path.join(home, 'xdg-state'),
    XDG_CACHE_HOME: path.join(home, 'xdg-cache'),
    CUADRILLA_CONFIG_DIR: path.join(home, 'cuadrilla'),
    GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'maintenance.auto',
    GIT_CONFIG_VALUE_0: 'false',
    GIT_CONFIG_KEY_1: 'gc.auto',
    GIT_CONFIG_VALUE_1: '0',
  }
  const proj = path.join(base, 'proj')
  const wt = path.join(proj, '.cuadrilla', 'worktrees', 'feat-h1-double')
  const run = (cwd, cmd, args) => spawnSync(cmd, args, { cwd, env, encoding: 'utf8' })
  const git = (cwd, ...args) => {
    const r = run(cwd, 'git', args)
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  const node = (cwd, script, args, expected = 0) => {
    const r = run(cwd, process.execPath, [script, ...args])
    assert.equal(r.status, expected, `${path.basename(script)} ${args.join(' ')}\n${r.stderr}${r.stdout}`)
    return r.stdout
  }
  const coordScript = name => path.join(proj, '.coordinacion', 'scripts', name)

  fs.cpSync(path.join(root, 'examples', 'minimal-project'), proj, { recursive: true })
  git(proj, 'init', '-q', '-b', 'main')
  git(proj, 'config', 'user.email', 'example@example.com')
  git(proj, 'config', 'user.name', 'Example')
  git(proj, 'add', '-A')
  git(proj, 'commit', '-q', '-m', 'chore: initial commit')

  node(proj, path.join(root, 'scripts', 'install.mjs'), ['--project', proj, '--language', 'en'])
  const cfgFile = path.join(proj, '.coordinacion', 'cuadrilla.json')
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'))
  cfg.areas = ['APP']
  cfg.commands.check = 'npm test'
  cfg.commands.quietCheck = 'true' // other test runs on the machine must not fail this walk
  cfg.closing.minGreenChecks = 1
  fs.writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`)
  git(proj, 'add', '-A')
  git(proj, 'commit', '-q', '-m', 'chore: set up cuadrilla')

  const doctor = JSON.parse(node(proj, path.join(root, 'scripts', 'doctor.mjs'), ['--project', proj, '--json']))
  assert.ok(doctor.length > 0)
  assert.deepEqual(doctor.filter(c => c.status === 'fail'), [])

  node(proj, coordScript('open-milestone.mjs'), ['--milestone', 'H1'])

  assert.equal(node(proj, coordScript('task-open.mjs'), ['--branch', 'feat/h1-double']), `${wt}\n`)
  fs.appendFileSync(path.join(wt, 'src', 'sum.mjs'), '\nexport function double(n) {\n  return sum(n, n)\n}\n')
  fs.appendFileSync(path.join(wt, 'src', 'sum.test.mjs'), "\ntest('double doubles', async () => {\n  const { double } = await import('./sum.mjs')\n  assert.equal(double(4), 8)\n})\n")
  git(wt, 'add', '-A')
  git(wt, 'commit', '-q', '-m', 'feat: add double')
  node(wt, path.join(wt, '.coordinacion', 'scripts', 'run.mjs'), ['check'])

  const closed = node(proj, coordScript('task-close.mjs'), ['--task', 'APP TASK 1', '--milestone', 'H1', '--branch', 'feat/h1-double', '--title', 'double'])
  assert.match(closed, /^.*APP TASK 1.*\bDONE\b|^.*\bDONE\b.*APP TASK 1/m)
  assert.match(fs.readFileSync(path.join(proj, 'src', 'sum.mjs'), 'utf8'), /double/)
  assert.equal(fs.existsSync(wt), false)

  const estado = path.join(proj, '.coordinacion', 'estado.md')
  const text = fs.readFileSync(estado, 'utf8')
  assert.match(text, /^\| H1 \|.*\| Not started \|/m)
  fs.writeFileSync(estado, text.replace(/^(\| H1 \|.*)\| Not started \|/m, '$1| **Done** |'))
  git(proj, 'add', '-A')
  git(proj, 'commit', '-q', '-m', 'docs: mark H1 done')

  assert.match(node(proj, coordScript('close-milestone.mjs'), ['--milestone', 'H1']), /CERRADO/)
  node(proj, coordScript('evidence-check.mjs'), [])
  const empty = path.join(base, 'claude-empty')
  fs.mkdirSync(empty)
  assert.match(node(proj, coordScript('measure.mjs'), ['--milestone', 'H1', '--sources', 'claude', '--claude-dir', empty]), /merged tasks: 1/)

  // A quick change with no milestone open: the next one opens early, once the entries that wait for it are in its plan.
  const pending = path.join(proj, '.coordinacion', 'pendientes.md')
  const before = fs.readFileSync(pending, 'utf8')
  fs.writeFileSync(pending, `${before}\n- [APP; trigger: the opening of H2] a later idea\n`)
  git(proj, 'commit', '-q', '-am', 'docs: note a later idea')
  node(proj, coordScript('open-milestone.mjs'), ['--milestone', 'H2'], 1)
  fs.writeFileSync(pending, before)
  fs.mkdirSync(path.join(proj, 'docs', 'plans'), { recursive: true })
  fs.writeFileSync(path.join(proj, 'docs', 'plans', 'h2.md'), '# H2 (draft)\n\n- A later idea.\n')
  git(proj, 'add', '-A')
  git(proj, 'commit', '-q', '-m', 'docs: draft the h2 plan')
  node(proj, coordScript('open-milestone.mjs'), ['--milestone', 'H2'])
  const quick = node(proj, coordScript('task-open.mjs'), ['--branch', 'fix/h2-double-name']).trim()
  fs.appendFileSync(path.join(quick, 'src', 'sum.mjs'), '\nexport const twice = double\n')
  fs.appendFileSync(path.join(quick, 'src', 'sum.test.mjs'), "\ntest('twice is double', async () => {\n  const { twice } = await import('./sum.mjs')\n  assert.equal(twice(4), 8)\n})\n")
  git(quick, 'commit', '-q', '-am', 'fix: add twice')
  node(proj, coordScript('task-verify.mjs'), ['--branch', 'fix/h2-double-name', '--base', 'main', '--quick'])
  node(quick, path.join(quick, '.coordinacion', 'scripts', 'run.mjs'), ['check'])
  assert.match(node(proj, coordScript('task-close.mjs'), ['--task', 'APP HOTFIX twice', '--milestone', 'H2', '--branch', 'fix/h2-double-name', '--title', 'twice']), /APP HOTFIX twice DONE/)
  node(proj, coordScript('evidence-check.mjs'), [])
})
