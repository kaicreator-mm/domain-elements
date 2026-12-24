import test from 'node:test'
import assert from 'node:assert/strict'
import {search} from '../packages/cli/registry.mjs'

const ids=query=>search(query).map(hit=>hit.id)

test('an exact id returns only itself regardless of lexical competitors',()=>{
  for(const id of ['data.text.dedup','data.pairs.dedup'])assert.deepEqual(ids(id),[id])
})

test('explicit pair and translation-data shapes exclude text row dedup',()=>{
  for(const query of ['deduplicate pairs','中缅翻译数据去重','bilingual dedup','句对去重']){
    assert.equal(ids(query)[0],'data.pairs.dedup',query)
    assert.ok(!ids(query).includes('data.text.dedup'),query)
  }
})

test('shape-free exact dedup keeps the text element first with its avoid boundary',()=>{
  for(const query of ['exact deduplication','dedup','去重']){
    const hits=search(query)
    assert.equal(hits[0].id,'data.text.dedup',query)
    assert.match(hits[0].avoid,/paired or structured records/)
  }
})

test('semantic intents still produce no exact-dedup candidate',()=>{
  for(const query of ['semantic dedup','fuzzy duplicates','语义去重','近似去重'])
    assert.deepEqual(ids(query),[],query)
})
