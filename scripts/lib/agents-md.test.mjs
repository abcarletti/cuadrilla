// Tests of agents-md.mjs: the method block that points a project's AGENTS.md to the cuadrilla skill.
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { METHOD_BEGIN, METHOD_END, METHOD_TEXT, ensureMethodBlock, methodBlock } from './agents-md.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const block = methodBlock('en')
const wrapped = `${METHOD_BEGIN}\n${block}\n${METHOD_END}`

test('the markers and the texts', () => {
  assert.equal(METHOD_BEGIN, '<!-- cuadrilla:method -->')
  assert.equal(METHOD_END, '<!-- /cuadrilla:method -->')
  assert.match(METHOD_TEXT.en, /^## Method\n/)
  assert.match(METHOD_TEXT.en, /~\/\.agents\/skills\/cuadrilla\/SKILL\.md/)
  assert.match(METHOD_TEXT.es, /^## Método\n/)
  assert.throws(() => methodBlock('fr'), /language/)
})

test('METHOD_TEXT is exactly the two template files', () => {
  for (const language of ['es', 'en']) {
    assert.equal(fs.readFileSync(path.join(root, 'templates', 'agents-md', `method.${language}.md`), 'utf8'), `${METHOD_TEXT[language]}\n`, language)
    assert.equal(methodBlock(language), METHOD_TEXT[language])
  }
})

test('ensureMethodBlock inserts the block once after the title, with a blank line around it', () => {
  const text = '# Rules\nRead it all.\n\n## More\n'
  const r = ensureMethodBlock(text, block)
  assert.equal(r.changed, true)
  assert.equal(r.text, `# Rules\n\n${wrapped}\n\nRead it all.\n\n## More\n`)
  assert.deepEqual(ensureMethodBlock(r.text, block), { text: r.text, changed: false }, 'a second pass changes nothing')
  assert.equal(ensureMethodBlock('# Rules\n\nRead it all.\n', block).text, `# Rules\n\n${wrapped}\n\nRead it all.\n`, 'an existing blank line is not doubled')
  assert.equal(ensureMethodBlock('intro\n\n## A\n# Late title\n', block).text, `intro\n\n## A\n# Late title\n\n${wrapped}\n`, 'the first line that starts with "# "')
})

test('ensureMethodBlock without a title puts the block at the top, and never twice', () => {
  assert.equal(ensureMethodBlock('Some rules.\n', block).text, `${wrapped}\n\nSome rules.\n`)
  assert.equal(ensureMethodBlock('', block).text, `${wrapped}\n`)
  const own = `# X\n\n${METHOD_BEGIN}\nmy own words\n${METHOD_END}\n`
  assert.deepEqual(ensureMethodBlock(own, block), { text: own, changed: false }, 'with the markers present nothing changes')
})
