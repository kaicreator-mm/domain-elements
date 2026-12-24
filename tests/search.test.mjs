import test from 'node:test'
import assert from 'node:assert/strict'
import {search} from '../packages/cli/registry.mjs'

// 22 bilingual queries across the four required categories. No model involved.
const ids = q => search(q).map(e => e.id)

test('exact ids rank themselves first', () => {
  for (const id of ['data.text.normalize','data.text.nonempty','data.text.dedup'])
    assert.equal(ids(id)[0], id, id)
})

test('near-synonym queries in both languages hit the intended element', () => {
  for (const [query, id] of [
    ['去重','data.text.dedup'],
    ['精确去重','data.text.dedup'],
    ['去掉重复行','data.text.dedup'],
    ['remove blank lines','data.text.nonempty'],
    ['删除空行','data.text.nonempty'],
    ['过滤空白','data.text.nonempty'],
    ['trim text','data.text.normalize'],
    ['unicode normalization','data.text.normalize']
  ]) assert.equal(ids(query)[0], id, query)
})

test('out-of-catalog intents return no hits', () => {
  for (const q of ['video transcoding','排序','sort lines','翻译','重排'])
    assert.deepEqual(ids(q), [], q)
})

test('semantic intents find nothing; corpus intents never recommend text row dedup', () => {
  for (const q of ['语义去重','semantic dedup','fuzzy duplicates','相似文本去重'])
    assert.deepEqual(ids(q), [], q)
  for (const q of ['平行语料按列去重','平行语料','parallel corpus dedup']) {
    const hits = ids(q)
    assert.ok(!hits.includes('data.text.dedup'), q)
    assert.equal(hits[0], 'data.pairs.dedup', q)
  }
})

test('equal scores keep a fixed id order and results are deterministic', () => {
  const a = search('文本清洗'), b = search('文本清洗')
  assert.deepEqual(a, b)
  assert.deepEqual(a.map(e => e.id),
    ['data.text.dedup','data.text.nonempty','data.text.normalize'])
})

test('hits expose only id, summary, avoid and score', () => {
  for (const hit of search('去重'))
    assert.deepEqual(Object.keys(hit).sort(), ['avoid','id','score','summary'])
})

test('invalid queries are still rejected', () => {
  for (const bad of ['','   ','x'.repeat(513),null])
    assert.throws(() => search(bad), /INVALID_QUERY/)
})
