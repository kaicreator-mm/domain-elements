import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inspect,contract,discover,plan} from '@kaicreator/domain-elements-cli'
import {layeredLayout} from '@kaicreator/de-ui/graph'
import {draftController} from '@kaicreator/de-core/draft'
import {graphIndex} from '@kaicreator/de-core/graph'
import {validateSchema} from '@kaicreator/de-core/fields'
import {config} from '@kaicreator/de-core/config'
import {memoryStorage} from '@kaicreator/de-core/kv'
import {distinctBatches} from '@kaicreator/de-data/batch'
const sig=id=>contract(id).signature
test('R12 explicit host bindings never extend execution',()=>{
  for(const d of inspect().filter(x=>x.use==='host-only')){
    const {usage}=contract(d.id)
    assert.equal(usage.requiresHost,true,d.id)
    assert.throws(()=>plan([d.id]),{code:'UNKNOWN_ELEMENT'})
  }
})
test('R12 reject sparse arrays, invalid ids, options and overflow before returning coordinates',()=>{
  for(const x of [[[' ']],[[ 'x'.repeat(257)]],[[,]],[['a'],,['b']]])assert.throws(()=>layeredLayout(x),{code:'invalid-layers'})
  for(const options of [null,[],{width:NaN},{gap:-1},{height:Infinity},{direction:'bad'},{width:Number.MAX_VALUE}])
    assert.throws(()=>layeredLayout([['a'],['b'],['c']],options),{code:'invalid-options'})
  assert.equal(layeredLayout([['a'],['b']],{direction:'down',gap:0}).get('b').y,124)
})
test('R12 declared failures, diagnostic paths and async errors',async()=>{
  for(const [id,codes] of [
    ['core.fields.validateFields',['SCHEMA']],['core.config.config',['SCHEMA','DEFAULT']],
    ['core.dataset.importJsonl',['SINK','CHUNK','ENCODING','EMPTY_LINE','EMPTY_DATASET','SCHEMA']],
    ['core.graph-change.graphDiff',['JSON','DUPLICATE_NODE','CARDINALITY']]
  ])for(const code of codes)assert.ok(sig(id).additionalFailures.includes(code),id+code)
  const v=sig('core.fields.validateSchema')
  assert.deepEqual(v.result.variants.map(x=>x.fields[0].const),[true,false])
  assert.deepEqual(v.definitions.segment.variants.map(x=>x.type),['string','integer'])
  assert.deepEqual(validateSchema(v.exampleArgs[0],{items:[{}]}).error.path,['items',0,'title'])
  assert.equal(sig('core.dataset.importJsonl').errorFields.line.min,1)
  for(const code of ['TEXT','DENIED'])assert.ok(sig('core.search.sqliteSearch').result.calls.refresh.failures.includes(code))
  assert.equal(sig('data.batch.distinctBatches').failureFields.CONFIG,'message')
  await assert.rejects(Array.fromAsync(distinctBatches([])),e=>e.message==='CONFIG'&&!e.code)
})
test('R12 draft and graph handles expose real APIs, shared map remains host-owned',()=>{
  const draft=sig('core.draft.draftController'),d=draftController(...draft.exampleArgs)
  assert.deepEqual(Object.keys(d).sort(),Object.keys(draft.result.calls).sort())
  const state=d.edit('{"v":1}')
  assert.deepEqual(d.begin('req',draft.exampleArgs[0],state.epoch),{v:1})
  assert.ok(d.settle('req',draft.exampleArgs[0],'applied'))
  d.destroy()
  const s=sig('core.graph.graphIndex'),g=graphIndex(...s.exampleArgs)
  for(const key of Object.keys(s.result.maps))assert.ok(g[key] instanceof Map)
  assert.deepEqual(g.walk(...s.result.calls.walk.exampleArgs),['a','b'])
  assert.equal(g.subgraph(['a']).complete,false)
  const kv=sig('core.kv.memoryStorage'),map=new Map(),open=()=>memoryStorage(map,kv.exampleInputs.scope,()=>true)
  open().set('k',1)
  assert.equal(open().get('k').value,1)
  assert.match(kv.guidance.cleanup,/Map/)
  const prefs=config(open(),{lang:{type:'string',enum:['en','zh'],maxLength:2}},{lang:'en'})
  assert.throws(()=>prefs.set('lang','english'),{code:'LENGTH'})
})
test('R12 complete queries, exact names and no-match',()=>{
  const rows=JSON.parse(readFileSync(new URL('../examples/r12/queries.json',import.meta.url)))
  const ranks=rows.map(([q,id])=>discover(q).findIndex(x=>x.id===id))
  assert.ok(ranks.filter(x=>x===0).length>=12,JSON.stringify(ranks))
  assert.deepEqual(discover('unrelated quasar xxyyzz magnetosphere'),[])
  assert.deepEqual(discover('本地记录').slice(0,2).map(x=>x.id),['core.record.sqliteRecords','ui.list.page'])
  assert.equal(discover('paginated local records')[0].id,'ui.list.page')
  for(const symbol of ['verify','resolve','status']){
    const matches=discover(symbol).map(x=>x.id)
    for(const d of inspect().filter(x=>x.symbol===symbol))assert.ok(matches.includes(d.id))
  }
  for(const d of inspect()){
    assert.equal(discover(d.id)[0].id,d.id)
    for(const m of sig(d.id)?.result.methods??[])assert.equal(discover(d.id+'.'+m)[0].id,d.id)
  }
})
