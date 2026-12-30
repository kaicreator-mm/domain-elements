import test from 'node:test'
import assert from 'node:assert/strict'
import {contract,discover,inspect} from '@kaicreator/domain-elements-cli'
import {validateFields,validateSchema} from '@kaicreator/de-core/fields'
import {analyzeDag,validateDag} from '@kaicreator/de-core/dag'
import {localization} from '@kaicreator/de-core/localization'
import {layeredLayout} from '@kaicreator/de-ui/graph'
const sig=id=>contract(id).signature

test('R11.2 recursive shapes resolve locally even when reading just one contract',()=>{
  const names=new Set(inspect().flatMap(({id})=>Object.keys(sig(id)?.definitions??{})))
  for(const {id} of inspect()){
    const {definitions:defs={}}=sig(id)??{}
    function walk(x){
      if(!x||typeof x!=='object')return
      for(const [k,v] of Object.entries(x)){
        if(['type','values'].includes(k)&&typeof v==='string'){
          const name=v.replace(/\[\]$/,'')
          if(names.has(name))assert.ok(Object.hasOwn(defs,name),id+' missing '+name)
        }
        walk(v)
      }
    }
    walk(sig(id))
  }
})
test('R11.2 module names and bilingual queries retain exact names and reject noise',()=>{
  for(const [q,id] of [
    ['task','core.task.definition'],['how can I define and start a task','core.task.definition'],
    ['创建一个结构化任务','core.task.structured'],['please import a JSONL dataset','core.dataset.importJsonl'],
    ['检索 SQLite 记录','core.search.sqliteSearch'],['merge chat messages','ui.history'],
    ['validate nested field schema','core.fields.validateSchema'],['ffprobe media metadata','core.media.probeMedia']
  ])assert.ok(discover(q).slice(0,3).some(x=>x.id===id),q)
  assert.ok(!discover('please show table').some(x=>x.id==='data.text.dedup'))
  assert.equal(discover('如何验证嵌套字段')[0].id,'core.fields.validateSchema')
  for(const d of inspect())assert.equal(discover(d.id)[0].id,d.id)
  for(const q of ['zzzz yyyy','the and how','not-a-real-element','🫥'])assert.deepEqual(discover(q),[])
})
test('R11.2 replay nested examples, graph endpoints, layout and dictionaries',()=>{
  const args=id=>sig(id).exampleArgs
  const [schema,value]=args('core.fields.validateFields')
  assert.deepEqual(validateFields(schema,value),value)
  assert.equal(validateSchema(...args('core.fields.validateSchema')).ok,true)
  assert.equal(validateSchema(schema,{items:[{}]}).ok,false)
  const report=analyzeDag(...args('core.dag.analyzeDag'))
  assert.deepEqual(validateDag(...args('core.dag.validateDag')),report)
  assert.deepEqual(report.layers,[['a'],['b']])
  const layout=layeredLayout(...args('ui.graph.layeredLayout'))
  assert.ok(layout instanceof Map && layout.get('a').x<layout.get('b').x)
  const l=localization(...args('core.localization.localization'))
  assert.deepEqual(l.lookup('app.title'),{text:'Inbox',locale:'en'})
  assert.equal(l.lookup('missing'),null)
})

import {DatabaseSync} from 'node:sqlite'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {importJsonl} from '@kaicreator/de-core/dataset'
import {draftController} from '@kaicreator/de-core/draft'
import {listPage} from '@kaicreator/de-ui'

test('R11.2 host example inputs compose with actual SQLite and recheck grants',()=>{
  const db=new DatabaseSync(':memory:')
  const r=sig('core.record.sqliteRecords'),s=sig('core.search.sqliteSearch')
  const {scope,schema}=r.exampleInputs
  let allowed=true,index
  try{
    const records=sqliteRecords(db,scope,actual=>{
      assert.deepEqual(actual,scope)
      return allowed
    },schema)
    const saved=records.create(...r.result.calls.create.exampleArgs)
    assert.deepEqual(records.get(...r.result.calls.get.exampleArgs),saved)
    index=sqliteSearch(records,s.exampleInputs.fields)
    assert.throws(()=>index.find('demo'),{code:'NOT_READY'})
    assert.equal(index.refresh(),1)
    assert.deepEqual(index.find(...s.result.calls.find.exampleArgs),[saved])
    allowed=false
    assert.throws(()=>index.find('demo'),{code:'DENIED'})
  }finally{index?.close();db.close()}
  assert.throws(()=>index.find('demo'),{code:'CLOSED'})
})

test('R11.2 verified bytes publish only on commit, tampering rolls back staged rows',async()=>{
  const {exampleInputs:{options},fixture}=sig('core.dataset.importJsonl')
  const chunks=[Buffer.from(fixture.utf8)]
  let pending=[],published=[],rolledBack=false
  const sink={
    stage(batch){assert.deepEqual(published,[]);pending.push(...batch)},
    commit(receipt){assert.equal(receipt.rows,pending.length);published=pending;pending=[]},
    rollback(){pending=[];rolledBack=true}
  }
  await importJsonl(chunks,options,sink)
  assert.deepEqual(published,[{line:1,value:JSON.parse(fixture.utf8)}])
  published=[]
  await assert.rejects(importJsonl([Buffer.from(fixture.utf8.replace('Inbox','Other'))],options,sink),{code:'INTEGRITY'})
  assert.ok(rolledBack)
  assert.deepEqual([pending,published],[[],[]])
})

test('R11.2 distinguish returned errors, message-only errors and coded errors',()=>{
  const d=sig('core.draft.draftController')
  const controller=draftController(...d.exampleArgs)
  assert.equal(controller.edit('{').error,'INVALID')
  controller.destroy()
  assert.throws(()=>controller.read(),e=>e[d.guidance.failureField]==='DISPOSED'&&e.code===undefined)
  const {example,constraints}=contract('ui.list.page').usage
  assert.throws(()=>listPage({...example,sort:'missing_column'}),{code:constraints[0].code})
})

test('R11.2 first-call guidance exposes concrete validation, graph and layout semantics',()=>{
  const codes=x=>new Set([...x.failures??[],...x.additionalFailures??[]])
  for(const id of ['core.fields.validateFields','core.fields.validateSchema']){
    for(const code of ['LENGTH','ENUM','UNKNOWN_FIELD'])assert.ok(codes(sig(id)).has(code),id+' '+code)
    assert.match(sig(id).guidance.path,/string.*integer|integer.*string/)
  }
  for(const method of ['create','update'])for(const code of ['LENGTH','ENUM','UNKNOWN_FIELD'])
    assert.ok(codes(sig('core.record.sqliteRecords').result.calls[method]).has(code),method+' '+code)
  for(const code of ['LENGTH','ENUM','RANGE'])assert.ok(codes(sig('core.dataset.importJsonl')).has(code),'dataset '+code)
  for(const code of ['ENUM','RANGE'])assert.ok(codes(sig('core.config.config')).has(code),'config '+code)
  assert.match(sig('data.batch.distinctBatches').guidance.maxRows,/message.*LIMIT|LIMIT.*message/)
  assert.match(sig('core.dag.analyzeDag').guidance.cycles,/cycles\[\]\.members.*blocked|blocked.*cycles\[\]\.members/)
  const diff=sig('core.graph-change.graphDiff').guidance
  for(const key of ['direct','potential','recheck'])assert.equal(typeof diff[key],'string')
  assert.match(sig('core.localization.localization').guidance.lookup,/text.*locale/)
  assert.match(sig('core.localization.localization').guidance.nested,/MESSAGE/)
  assert.match(sig('ui.graph.layeredLayout').guidance.value,/object/i)
  assert.throws(()=>layeredLayout(null),{code:'invalid-layers'})
  assert.throws(()=>layeredLayout([['a'],null]),{code:'invalid-layers'})
  assert.ok(discover('paginated local records').slice(0,3).some(x=>x.id==='ui.list.page'))
})
