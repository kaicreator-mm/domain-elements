import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {search} from '../packages/cli/registry.mjs'

const top=query=>search(query)[0]?.id

test('English multi-domain tasks select the intended element',()=>{
  for(const [query,id] of [
    ['counterexamples','engineering.testing.counterexamples'],
    ['select counterexamples','engineering.testing.counterexamples'],
    ['testing failures','engineering.testing.counterexamples'],
    ['decision boundary pairs','engineering.testing.boundaries'],
    ['boundary cases','engineering.testing.boundaries'],
    ['observations','engineering.testing.counterexamples'],
    ['parallel corpus dedup','data.pairs.dedup'],
    ['deduplicate pairs','data.pairs.dedup']
  ])assert.equal(top(query),id,query)
})

test('Chinese multi-domain tasks select the intended element and unrelated queries stay empty',()=>{
  for(const [query,id] of [
    ['反例选择','engineering.testing.counterexamples'],
    ['反例','engineering.testing.counterexamples'],
    ['边界样例','engineering.testing.boundaries'],
    ['决策边界','engineering.testing.boundaries'],
    ['句对去重','data.pairs.dedup'],
    ['中缅翻译数据去重','data.pairs.dedup'],
    ['文本去重','data.text.dedup'],
    ['移除重复行','data.text.dedup']
  ])assert.equal(top(query),id,query)
  for(const query of ['video transcoding','排序','翻译'])assert.deepEqual(search(query),[],query)
})

test('input-contract filters are exclusive in both JS forms and CLI',()=>{
  for(const options of [{inputContract:'observations-v1'},'observations-v1']){
    const hits=search('testing',options)
    assert.deepEqual(hits.map(hit=>hit.id),['engineering.testing.counterexamples'])
  }
  assert.deepEqual(search('testing',{inputContract:'decisions-v1'}).map(hit=>hit.id),['engineering.testing.boundaries'])
  assert.throws(()=>search('testing',{inputContract:'unknown-v1'}),error=>error.code==='UNKNOWN_CONTRACT')
  const cli=spawnSync(process.execPath,['packages/cli/de.mjs','search','--input-contract','observations-v1','testing'],{encoding:'utf8'})
  assert.equal(cli.status,0,cli.stderr)
  assert.deepEqual(JSON.parse(cli.stdout).result.map(hit=>hit.id),['engineering.testing.counterexamples'])
  const unknown=spawnSync(process.execPath,['packages/cli/de.mjs','search','--input-contract','unknown-v1','testing'],{encoding:'utf8'})
  assert.equal(unknown.status,2)
  assert.deepEqual(JSON.parse(unknown.stdout),{ok:false,error:{code:'UNKNOWN_CONTRACT'}})
})

test('search stays compact, capped and never embeds examples or full rows',()=>{
  for(const hit of search('testing')){
    assert.deepEqual(Object.keys(hit).sort(),['avoid','id','score','summary'])
    assert.ok(!('example' in hit)&&!('expected' in hit)&&!('input' in hit))
  }
  assert.ok(search('testing').length<=5)
})
