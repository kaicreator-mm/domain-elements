import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import baseline from './r7-baseline.json' with {type:'json'}
import {inspect,components,resolveEffects,plan} from '@kaicreator/domain-elements-cli'
import {R14_IDS,R14_ID_SET} from '../tools/r14-ids.mjs'
import {interactionReply,validateFields} from '@kaicreator/de-core/fields'
import {draftController} from '@kaicreator/de-core/draft'
import {scopedHistory,borrowedGraphStore} from '@kaicreator/de-core/storage'
import {sqliteHistory} from '@kaicreator/de-core/history'
import {graphService,sqliteGraphStore} from '@kaicreator/de-core/graph-store'
import {collection} from '@kaicreator/de-ui/collection'
import {decodeCandidate,mapOutcome} from '@kaicreator/de-agent/candidate'
import {distinctBatches} from '@kaicreator/de-data/batch'
import {sampleEvidence} from '@kaicreator/de-engineering/evaluation'
import {deliverArtifact} from '@kaicreator/de-exchange/transport'
import {graph} from '../examples/task-dag/fixtures.mjs'
const identity=Object.fromEntries('host tenant actor kind target authEpoch baseRef schemaRef contextRef scope base schema context generation requestId model dialect'.split(' ').map(k=>[k,k]))

test('R7-01/02 R6 public surface, executable allowlist and isolated discovery',async()=>{
  assert.equal(Object.values(baseline.api).flat().length,104)
  for(const [entry,names] of Object.entries(baseline.api)){
    if(entry.endsWith('/workflow')){
      const {readFileSync}=await import('node:fs')
      const source=readFileSync(new URL(import.meta.resolve(entry)),'utf8')
      for(const name of names)assert.ok(source.includes('export class '+name))
      continue
    }
    const mod=await import(entry)
    for(const name of names)assert.ok(Object.hasOwn(mod,name),name)
  }
  assert.deepEqual(components().map(c=>c.id),baseline.components)
  const rows=inspect()
  assert.equal(rows.length,104+R14_IDS.length)
  assert.equal(rows.filter(d=>!R14_ID_SET.has(d.id)).length,104)
  assert.equal(rows.filter(d=>d.use==='json-sync').length,18)
  for(const d of rows){
    assert.equal(typeof (await import(d.package+d.subpath.slice(1)))[d.symbol],'function',d.id)
    if(d.use!=='json-sync')assert.throws(()=>plan([d.id]))
  }
  rows[0].id='tampered'
  assert.notEqual(inspect()[0].id,'tampered')
})
test('R7-02 optional aliases, cycles and effect closure',()=>{
  const edge=id=>({id,version:'1',optional:true})
  const a={id:'a',runtime:['portable'],effects:[],aliases:[],requires:[edge('b')],contractVersion:'1'}
  const b={...a,id:'b',aliases:['old'],requires:[],effects:['network']}
  const run=(enabled,allow=[])=>resolveEffects([a,b],'a',{enabled,allow})
  assert.deepEqual(run([]).disabled,['b'])
  assert.throws(()=>run(['old']),/EFFECT/)
  assert.throws(()=>run(['x']),/CONFIG/)
  assert.deepEqual(run(['old'],['network']).order,['b','a'])
  b.requires=[{...edge('a'),optional:false}]
  assert.throws(()=>run(['b'],['network']),/CYCLE/)
})
test('R7-03 reply binding and nested schema checks',()=>{
  const key={intentId:'q',decisionKey:'d',revision:1}
  const prompt={...key,actions:['submit','revise'],fields:[{id:'one',kind:'choice',options:[]},{id:'many',kind:'multi-choice',options:[]},{id:'t',kind:'text'}]}
  const submit={...key,action:'submit',values:{}}
  for(const reply of [submit,{...submit,values:{many:[]}},{...submit,action:'revise',values:{t:'ok'}}])
    assert.deepEqual(interactionReply(prompt,reply),reply)
  assert.throws(()=>interactionReply(prompt,{...submit,values:{one:'foo'}}))
  assert.throws(()=>interactionReply(prompt,{...submit,revision:0}),/STALE/)
  assert.throws(()=>validateFields({type:'array',items:{type:'bogus'}},[]))
  const s={type:'array',itemKey:'id',items:{type:'object',properties:{id:{type:'string',required:true}}}}
  assert.deepEqual(validateFields(s,[{id:'one'}]),[{id:'one'}])
  assert.throws(()=>validateFields(s,[{id:'one'},{id:'one'}]))
})
test('R7-03/05 late commit cannot discard invalid edits or release an old base',()=>{
  const c=draftController(identity,'{}')
  const e=c.edit('{"v":2}').epoch
  assert.throws(()=>c.begin('r',{...identity,actor:'other'},e))
  c.begin('r',identity,e)
  c.edit('{')
  assert.equal(c.settle('r',identity,'applied'),false)
  assert.equal(c.read().raw,'{')
  assert.equal(c.read().rebase,true)
  assert.throws(()=>c.begin('r2',identity,c.edit('{}').epoch))
})
test('R7-04 rollback across stores, scope and revocation',()=>{
  const db=new DatabaseSync(':memory:')
  try{
    sqliteGraphStore(db)
    const history=sqliteHistory(db)
    let allowed=true
    const h=scopedHistory(history,identity,()=>allowed)
    const msg={v:1,id:'m',conversationId:'c',senderId:'a',type:'text',payload:{text:'ok'}}
    db.exec('BEGIN')
    const tx={active:true,get:(sql,p)=>db.prepare(sql).get(...p),run:(sql,p)=>db.prepare(sql).run(...p)}
    graphService(borrowedGraphStore(tx),{authorize:()=>true,basis:()=>'b'}).initialize('a',graph)
    h.append(msg)
    assert.equal(h.list('c').length,1)
    assert.equal(db.prepare('SELECT count(*) n FROM de_graph_v1').get().n,2)
    db.exec('ROLLBACK')
    assert.equal(h.list('c').length,0)
    assert.equal(db.prepare('SELECT count(*) n FROM de_graph_v1').get().n,0)
    h.append(msg)
    assert.deepEqual(scopedHistory(history,{...identity,tenant:'two'},()=>true).list('c'),[])
    allowed=false
    assert.throws(()=>h.list('c'),/DENIED/)
  }finally{db.close()}
})
test('R7-06 cursor, concurrent counts, rewind, bounded result and scope reset',()=>{
  const k=collection(),q={scope:'s',authEpoch:'1',filter:'',sort:'',size:10,snapshot:'a',timeZone:'UTC'}
  k.reset(q)
  const page={kind:'cursor',rows:[{id:'a'}],next:'b',snapshot:'a'}
  const old=k.request(),t=k.request()
  assert.equal(k.accept(old,page),false)
  k.accept(k.request('filteredCount'),20)
  k.accept(t,{...page,filteredCount:10})
  assert.equal(k.read().filteredCount,20)
  k.position('a',7)
  k.accept(k.request('page','next'),{...page,next:null})
  k.accept(k.request('page','back'),page)
  assert.equal(k.read().scroll,7)
  assert.throws(()=>k.accept(k.request(),{...page,snapshot:'b'}))
  k.accept(k.request(),{kind:'bounded',rows:[],reason:'limit',visited:10,complete:false})
  assert.throws(()=>k.request('page','next'))
  assert.throws(()=>k.reset({...q,scope:'other',size:0}))
  assert.throws(()=>k.read())
})
test('R7-07 outcome fidelity and strict candidate decoding',()=>{
  const opts={issued:identity,current:identity,validate:()=>true}
  assert.throws(()=>decodeCandidate('{"x":{"a":0,"\\u0061":2}}',opts),/DUPLICATE/)
  assert.throws(()=>decodeCandidate('{}',{...opts,current:{...identity,model:'other'}}),/STALE/)
  assert.throws(()=>decodeCandidate('{"a":1,"b":2}',{...opts,previous:{b:2,a:1}}),/NO_PROGRESS/)
  for(const status of ['ASK','UNKNOWN','WAIT','REJECT','FAILED']){
    const o={status}
    assert.equal(mapOutcome(o,assert.fail,assert.fail),o)
  }
  assert.equal(mapOutcome({status:'COMPLETE',value:1},()=>true,v=>v+1),2)
})
test('R7-08/09 batch equivalence, limits, cancel and traceable evidence',async()=>{
  const p={source:'a',target:'b'},r={source:'a',target:'c'}
  const run=opts=>Array.fromAsync(distinctBatches([[p],[p,r]],{kind:'pairs',...opts}))
  const rows=await run()
  assert.deepEqual(rows.flatMap(x=>x.items??[]),[p,r])
  assert.equal(rows.at(-1).complete,true)
  await assert.rejects(run({limit:1}),/LIMIT/)
  await assert.rejects(run({signal:AbortSignal.abort()}),{name:'AbortError'})
  const item={row:{x:1},expected:true,observed:false}
  const opts={revision:'1',complete:false,samples:[{id:'one',item}]}
  assert.deepEqual(sampleEvidence({...opts,kind:'counterexample'}).selected[0].ids,['one'])
  opts.samples=[{id:'one',item:{row:{x:1},accept:true}},{id:'two',item:{row:{x:2},accept:false}}]
  assert.deepEqual(sampleEvidence({...opts,kind:'boundary'}).selected[0].ids,['one','two'])
})
test('R7-10 unknown transfer reconciles by readback without resending',async()=>{
  const req={scope:'s',artifactRef:'a',requestId:'r',digest:'a'.repeat(64)}
  let count=0,state='new',allow=false,digest=null
  const host={authorize:()=>allow,reserve:()=>{const was=state;state='pending';return was},
    transfer(){count++;throw Error('lost')},readbackDigest:()=>digest,markVerified(){state='verified';return true}}
  const send=()=>deliverArtifact(req,host)
  await assert.rejects(send(),/DENIED/)
  allow=true
  assert.equal((await send()).state,'unknown')
  digest='b'.repeat(64)
  assert.equal((await send()).state,'mismatch')
  digest=req.digest
  assert.equal((await send()).state,'verified')
  assert.equal((await send()).state,'verified')
  assert.equal(count,1)
})

import {templatePreview} from '../examples/r7/ports.mjs'
test('R7-11 exact template preview, stale result, no shadow writes and raw rollback',async()=>{
  const c=draftController(identity,'{}'),signal=new AbortController().signal
  const host={identity:()=>identity,plan:v=>({template:{...v,parent:'v1',revision:2},expectedRevision:1}),
    validate:async template=>({valid:template.revision===2,template_digest:'d'}),save:assert.fail}
  c.edit('{"x":1}')
  const preview=await templatePreview(c,host,signal)
  assert.deepEqual(preview,{template:{x:1,parent:'v1',revision:2},expected_revision:1,digest:'d'})
  const pending=templatePreview(c,host,signal)
  c.edit('{')
  await assert.rejects(pending,/STALE/)
  const restored=draftController(identity,c.read().raw)
  assert.equal(restored.read().error,'INVALID')
  assert.equal(restored.read().raw,'{')
  await assert.rejects(templatePreview(restored,host,signal),/STALE/)
})
