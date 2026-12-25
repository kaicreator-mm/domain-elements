import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {search,describe,plan,run,verify} from '@kaicreator/domain-elements-cli'
const ids=['data.text.normalize','data.text.nonempty','data.text.dedup']
test('discovery is compact, bilingual and deterministic',()=>{
  for(const q of ['移除重复行','exact duplicates','去重',ids[2]]) {
    const [hit]=search(q)
    assert.equal(hit.id,ids[2])
    assert(!('example' in hit))
  }
  assert.deepEqual(search('video transcoding'),[])
  assert.throws(()=>search('   '),/INVALID_QUERY/)
})
test('contracts and selection are isolated',()=>{
  const a=describe(ids[0])
  a.input.items.type='number'
  assert.equal(describe(ids[0]).input.items.type,'string')
  assert.deepEqual(verify(),[
  'agent.context.window','agent.handoff.package','agent.llm.fields','agent.llm.route',
  'artifact.exchange','artifact.manifest','core.draft.sync','core.json.canonical',
  'data.pairs.dedup','data.text.dedup','data.text.nonempty','data.text.normalize',
  'engineering.testing.boundaries','engineering.testing.counterexamples','storage.rclone','ui.chat.page',
  'ui.dag.page','ui.list.page'])
  assert.equal(plan(ids)[0].package,'@kaicreator/de-data')
  for(const bad of ['constructor','../data','unknown']) assert.throws(()=>run([...ids,bad],null),/UNKNOWN_ELEMENT/)
  for(const bad of [[],Array(13).fill(ids[0])]) assert.throws(()=>plan(bad),/INVALID_PIPELINE/)
})
test('preserves text, order and caller input',()=>{
  const original=Object.freeze([' အ ','  ','အ','e\u0301','é','A','a'])
  assert.deepEqual(run(ids,original),['အ','é','A','a'])
  assert.deepEqual(run([ids[2]],original),original)
  assert.deepEqual(run(ids,[]),[])
  for(const bad of [null,{},[1],['a',null],Array(2),Array(50001).fill('')])
    assert.throws(()=>run(ids,bad),/EXPECTED_TEXT_ARRAY/)
})
test('CLI emits one JSON envelope and no input on error',()=>{
  for(const [args,input,code] of [
    [['run',...ids],'[" x ","x"]',null],
    [['run',ids[0]],'private','INVALID_JSON'],
    [['run',ids[0]],'{"private":1}','EXPECTED_TEXT_ARRAY'],
    [['run',ids[0]],' '.repeat(4194305),'INPUT_TOO_LARGE'],
    [['run','unknown'],'','UNKNOWN_ELEMENT'],
    [['oops'],'','USAGE']
  ]) {
    const p=spawnSync(process.execPath,['packages/cli/de.mjs',...args],{input,encoding:'utf8'})
    assert.equal(p.status,code?2:0,p.stderr)
    assert.deepEqual(JSON.parse(p.stdout),code?{ok:false,error:{code}}:{ok:true,result:['x']})
  }
})
