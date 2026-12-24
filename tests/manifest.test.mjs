import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import elements from '../packages/data/elements.json' with {type:'json'}
import {bindings} from '../packages/cli/bindings.mjs'
import {validateManifest} from '../tools/validate.mjs'

// Negative cases only mutate in-memory copies. elements.json on disk is never written.
const clone = () => structuredClone(elements)
const dataBindings = new Map([...bindings].filter(([id])=>id.startsWith('data.')))
const without = id => { const map = new Map(dataBindings); map.delete(id); return map }

test('valid manifest passes unchanged', () => {
  assert.deepEqual(validateManifest(clone(), dataBindings), elements)
})

test('rejects duplicate ids', () => {
  const bad = clone()
  bad[1].id = bad[0].id
  assert.throws(() => validateManifest(bad, dataBindings), e => e.code === 'DUPLICATE_ID')
})

test('rejects unknown fields', () => {
  const bad = clone()
  bad[0].extra = 'x'
  assert.throws(() => validateManifest(bad, dataBindings), e => e.code === 'UNKNOWN_FIELD')
})

test('rejects empty labels', () => {
  for (const mutate of [m => { m.summary = '' }, m => { m.avoid = ' ' },
    m => { m.terms.push('') }, m => { m.symbol = '' }, m => { m.terms = [] }]) {
    const bad = clone()
    mutate(bad[0])
    assert.throws(() => validateManifest(bad, dataBindings), e => e.code === 'EMPTY_LABEL')
  }
})

test('rejects wrong exports', () => {
  const missing = clone()
  missing[0].id = 'data.text.missing'
  assert.throws(() => validateManifest(missing, dataBindings), e => e.code === 'WRONG_EXPORT')
  const renamed = clone()
  renamed[0].symbol = 'notNormal'
  assert.throws(() => validateManifest(renamed, dataBindings), e => e.code === 'WRONG_EXPORT')
  const ghost = clone()
  const extra = new Map(dataBindings); extra.set('data.text.ghost', () => {})
  assert.throws(() => validateManifest(ghost, extra), e => e.code === 'WRONG_EXPORT')
})

test('rejects sample mismatch and invalid samples', () => {
  const bad = clone()
  bad[0].expected = ['nope']
  assert.throws(() => validateManifest(bad, dataBindings), e => e.code === 'SAMPLE_MISMATCH')
  const invalid = clone()
  invalid[0].example = 'not-array'
  assert.throws(() => validateManifest(invalid, dataBindings), e => e.code === 'SAMPLE_MISMATCH')
  const badInput = clone()
  badInput[0].example = [1]
  assert.throws(() => validateManifest(badInput, dataBindings), e => e.code === 'SAMPLE_MISMATCH')
})

test('rejects malformed manifest structure', () => {
  for (const bad of [null, {}, [null], ['x']]) {
    assert.throws(() => validateManifest(bad, dataBindings), e => e.code === 'INVALID_MANIFEST' || e.code === 'INVALID_ID')
  }
  assert.throws(() => validateManifest(clone(), new Map()), e => e.code === 'WRONG_EXPORT')
})

test('catalog stays byte-identical after validation refactor', () => {
  const p = spawnSync(process.execPath, ['tools/catalog.mjs', '--check'], {encoding: 'utf8'})
  assert.equal(p.status, 0, p.stderr)
})
