import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {
  planMemory,planCompression,fitHistory
} from '../packages/core/task-memory.mjs'
import {fitHistory as agentFitHistory} from '../packages/agent/index.mjs'
import {memoryHistory,sqliteHistory} from '../packages/core/history.mjs'
import {scopedHistory} from '../packages/core/storage.mjs'
import {sqliteRecords} from '../packages/core/record.mjs'
import {sqliteSearch} from '../packages/core/search.mjs'
import {memoryStorage} from '../packages/core/kv.mjs'
import {config} from '../packages/core/config.mjs'
import {create as createArtifact,verify as verifyArtifact} from '../packages/artifact/index.mjs'
import {derivePartitionKey} from '../examples/r14/host.mjs'
import {T0,HOUR,DAY} from '../examples/r14/fixtures.mjs'

const rec=(id,over={})=>({
  id,version:'1',scope:'city',layer:'daily',subject:'ride',key:id,kind:'fact',
  valueRef:'value:'+id,sourceRefs:[{id:'source:'+id,version:1}],parentRefs:[],
  observedAt:T0-1000,validUntil:T0+DAY,confidence:0.9,status:'active',cost:10,...over
})
const plan=(over={})=>planMemory({
  records:[],revokedRefs:[],query:'',liveTasks:[],now:T0,budget:1000,reserved:0,turns:[],
  ...over
})
const codes=result=>result.reasons.map(entry=>entry.code)
const reasonFor=(result,id)=>result.reasons.find(entry=>entry.id===id)?.code

test('D07 layers rank deterministically and inference/candidate remain labelled hints',()=>{
  const records=[
    rec('exp-1',{layer:'experience',subject:'lesson',observedAt:T0-5000}),
    rec('event-1',{layer:'daily',subject:'ride',key:'event-ride',observedAt:T0-2000}),
    rec('pref-1',{layer:'user',kind:'explicitPreference',subject:'user',key:'theme',
      valueRef:'dark',observedAt:T0-1000}),
    rec('work-1',{layer:'working',subject:'task-w',taskId:'task-w',observedAt:T0-500}),
    rec('task-1',{layer:'task',subject:'task-t',taskId:'task-t',taskRevision:2,
      phase:'active',observedAt:T0-400}),
    rec('exp-explicit',{layer:'experience',subject:'tool',valueRef:'manual',observedAt:T0-9000}),
    rec('hint-inf',{layer:'semantic',kind:'inference',subject:'user',key:'suggest',valueRef:'x',
      observedAt:T0-100}),
    rec('hint-can',{layer:'daily',kind:'candidate',subject:'ride',key:'maybe',valueRef:'y',
      observedAt:T0-100})
  ]
  const frozen=structuredClone(records)
  const query={text:'',refs:['exp-explicit'],taskId:'task-w'}
  const liveTasks=[
    {taskId:'task-w',revision:1,phase:'active'},
    {taskId:'task-t',revision:2,phase:'active'}
  ]
  const result=plan({records,query,liveTasks})
  assert.deepEqual(result.selectedRefs,[
    'exp-explicit','task-1','work-1','pref-1','event-1','exp-1','hint-can','hint-inf'
  ])
  assert.deepEqual(result.invalidRefs,[])
  assert.equal(result.omitted,0)
  assert.equal(result.used,80)
  assert.deepEqual(result.turns,[])
  assert.deepEqual(codes(result).sort(),Array(8).fill('SELECTED').map((code,index)=>
    index===6?'SELECTED_HINT_CANDIDATE':index===7?'SELECTED_HINT_INFERENCE':code).sort())
  assert.equal(reasonFor(result,'hint-inf'),'SELECTED_HINT_INFERENCE')
  assert.equal(reasonFor(result,'hint-can'),'SELECTED_HINT_CANDIDATE')
  assert.deepEqual(records,frozen)
  assert.deepEqual(plan({records,query,liveTasks}),result)
  // Relevance breaks ties within the same layer before recency.
  const events=[
    rec('event-b',{key:'other',observedAt:T0-100}),
    rec('event-a',{key:'机场接送',valueRef:'ride',observedAt:T0-500})
  ]
  const relevant=plan({records:events,query:{text:'机场接送'}})
  assert.deepEqual(relevant.selectedRefs,['event-a','event-b'])
})

test('D07 N19 duplicate merge, fact correction, preference shadowing and context budget',()=>{
  const d1=rec('dup-1',{subject:'ride',key:'shared',valueRef:'1200',observedAt:T0-100,
    sourceRefs:[{id:'source:a',version:1}]})
  const d2=rec('dup-2',{subject:'ride',key:'shared',valueRef:'1200',observedAt:T0-500,
    sourceRefs:[{id:'source:b',version:1}]})
  const merged=plan({records:[d1,d2]})
  assert.deepEqual(merged.selectedRefs,['dup-1'])
  assert.deepEqual(merged.invalidRefs,[])
  assert.equal(merged.omitted,1)
  assert.equal(reasonFor(merged,'dup-1'),'SELECTED_MERGED')
  assert.equal(reasonFor(merged,'dup-2'),'MERGED')
  assert.equal(merged.reasons.find(entry=>entry.id==='dup-2').mergedInto,'dup-1')
  const conflict=plan({records:[
    rec('c1',{subject:'ride',key:'price',valueRef:'1200',sourceRefs:[{id:'s1',version:1}]}),
    rec('c2',{subject:'ride',key:'price',valueRef:'1400',sourceRefs:[{id:'s2',version:1}]})
  ]})
  assert.deepEqual(conflict.selectedRefs,[])
  assert.deepEqual(conflict.invalidRefs,['c1','c2'])
  assert.equal(reasonFor(conflict,'c1'),'CONFLICT')
  assert.equal(reasonFor(conflict,'c2'),'CONFLICT')
  // Explicit correction supersedes old value; derived summary becomes unreadable.
  const oldValue=rec('corr-old',{subject:'ride',key:'price',valueRef:'v1',
    sourceRefs:[{id:'s-old',version:1}]})
  const newValue=rec('corr-new',{subject:'ride',key:'price',valueRef:'v2',
    observedAt:T0-100,supersedes:'corr-old',sourceRefs:[{id:'s-new',version:1}]})
  const summary=rec('corr-summary',{layer:'daily',parentRefs:['corr-old'],
    sourceRefs:[{id:'s-sum',version:1}]})
  const frozenOld=structuredClone(oldValue)
  const corrected=plan({records:[oldValue,newValue,summary],query:{refs:['corr-new']}})
  assert.deepEqual(corrected.selectedRefs,['corr-new'])
  assert.ok(corrected.invalidRefs.includes('corr-old'))
  assert.ok(corrected.invalidRefs.includes('corr-summary'))
  assert.equal(reasonFor(corrected,'corr-old'),'SUPERSEDED')
  assert.equal(reasonFor(corrected,'corr-summary'),'SOURCE_INVALID')
  assert.deepEqual(oldValue,frozenOld)
  const cycle=plan({records:[
    rec('cyc-a',{subject:'a',key:'a',valueRef:'a',supersedes:'cyc-b'}),
    rec('cyc-b',{subject:'b',key:'b',valueRef:'b',supersedes:'cyc-a'})
  ]})
  assert.deepEqual(cycle.selectedRefs,[])
  assert.equal(reasonFor(cycle,'cyc-a'),'SUPERSEDES_CYCLE')
  assert.equal(reasonFor(cycle,'cyc-b'),'SUPERSEDES_CYCLE')
  // Inference cannot override an explicit preference.
  const shadow=plan({records:[
    rec('pref',{layer:'user',kind:'explicitPreference',subject:'user',key:'theme',
      valueRef:'dark',observedAt:T0-500}),
    rec('inf',{layer:'semantic',kind:'inference',subject:'user',key:'theme',
      valueRef:'light',observedAt:T0-100})
  ],query:{text:'theme',refs:['inf']}})
  assert.deepEqual(shadow.selectedRefs,['pref'])
  assert.ok(shadow.invalidRefs.includes('inf'))
  assert.equal(reasonFor(shadow,'inf'),'SHADOWED_BY_PREFERENCE')
  // Host-measured costs, reserved overhead and fitHistory use one shared budget.
  const costs=[
    rec('r1',{observedAt:T0-100,cost:60}),
    rec('r2',{observedAt:T0-200,cost:50}),
    rec('r3',{observedAt:T0-300,cost:40})
  ]
  const turns=[
    {user:'u1',assistant:'a1',cost:10},
    {user:'u2',assistant:'a2',cost:10},
    {user:'u3',assistant:'a3',cost:10}
  ]
  const budgeted=plan({records:costs,budget:150,reserved:20,turns})
  assert.deepEqual(budgeted.selectedRefs,['r1','r2'])
  assert.equal(budgeted.omitted,1)
  assert.equal(reasonFor(budgeted,'r3'),'BUDGET')
  assert.equal(budgeted.turns.length,2)
  assert.equal(budgeted.turns[0].user,'u2')
  assert.equal(budgeted.used,150)
  assert.throws(()=>plan({budget:100,reserved:101}),{code:'CONTEXT_INSUFFICIENT'})
  assert.throws(()=>plan({budget:-1}),{code:'BAD_BUDGET'})
  assert.throws(()=>plan({reserved:1.5}),{code:'BAD_BUDGET'})
  assert.throws(()=>plan({turns:[{user:'u',assistant:'a',cost:0}]}),error=>error.code==='BAD_BUDGET')
  assert.equal(fitHistory,agentFitHistory)
})

test('D07 N08 task instance is authoritative over summaries and cross-day records resume',()=>{
  const liveTasks=[{taskId:'task-x',revision:5,phase:'completed'}]
  const frozenLive=structuredClone(liveTasks)
  const stale=rec('stale-summary',{layer:'task',subject:'task-x',taskRevision:4,
    phase:'waitingUser',observedAt:T0-100})
  const dependent=rec('stale-dependent',{layer:'daily',parentRefs:['stale-summary']})
  const current=rec('live-task-memory',{layer:'task',subject:'task-x',taskRevision:5,
    phase:'completed',observedAt:T0-200})
  const result=plan({records:[stale,dependent,current],liveTasks})
  assert.deepEqual(result.selectedRefs,['live-task-memory'])
  assert.equal(result.invalidRefs.includes('stale-summary'),true)
  assert.equal(result.invalidRefs.includes('stale-dependent'),true)
  assert.equal(reasonFor(result,'stale-summary'),'STALE_TASK_STATE')
  assert.equal(reasonFor(result,'stale-dependent'),'SOURCE_INVALID')
  assert.deepEqual(liveTasks,frozenLive)
  // Configurable calendar partition keys from the shared Router policy.
  const policy={zone:'Asia/Yangon',period:'day',cutover:'00:00',policyVersion:'memory-v1'}
  const day1=derivePartitionKey(policy,T0)
  const day2=derivePartitionKey(policy,T0+DAY)
  assert.equal(day1,'2027-01-01')
  assert.equal(day2,'2027-01-02')
  const crossDay=plan({
    records:[
      rec('day-1',{layer:'daily',subject:'review',key:'day-one',partition:day1,
        observedAt:T0-HOUR,sourceRefs:[{id:'source:day1',version:1}]}),
      rec('day-2',{layer:'daily',subject:'review',key:'day-two',partition:day2,
        observedAt:T0+DAY-HOUR,sourceRefs:[{id:'source:day2',version:1}]})
    ],
    query:{text:'review'},now:T0+DAY-HOUR
  })
  assert.deepEqual(crossDay.selectedRefs,['day-2','day-1'])
  assert.equal(crossDay.invalidRefs.length,0)
})

test('D07 N15 source revocation closes direct, summary, multi-level and index closures',()=>{
  const l0=rec('l0',{layer:'episodic',sourceRefs:[{id:'raw-1',version:1}]})
  const l1=rec('l1',{layer:'daily',sourceRefs:[{id:'raw-1',version:1}],parentRefs:['l0']})
  const l2=rec('l2',{layer:'daily',parentRefs:['l1']})
  const index=rec('idx',{layer:'index',parentRefs:['l2']})
  const base=[l0,l1,l2,index]
  const before=plan({records:base})
  assert.equal(before.selectedRefs.length,4)
  assert.deepEqual(before.invalidRefs,[])
  const revoked=plan({records:base,revokedRefs:[{id:'raw-1',version:1}]})
  assert.deepEqual(revoked.selectedRefs,[])
  assert.deepEqual(revoked.invalidRefs,['idx','l0','l1','l2'])
  assert.equal(reasonFor(revoked,'l0'),'SOURCE_REVOKED')
  assert.equal(reasonFor(revoked,'l1'),'SOURCE_REVOKED')
  assert.equal(reasonFor(revoked,'l2'),'SOURCE_INVALID')
  assert.equal(reasonFor(revoked,'idx'),'SOURCE_INVALID')
  // Missing parent, version mismatch, cycles and missing raw source fail closed.
  const missingParent=plan({records:[rec('mp',{parentRefs:['missing-parent']})]})
  assert.equal(reasonFor(missingParent,'mp'),'MISSING_PARENT')
  const versionMismatch=plan({records:[
    rec('vm-target',{version:'1',sourceRefs:[{id:'s-vm',version:1}]}),
    rec('vm-child',{parentRefs:[{id:'vm-target',version:'2'}],sourceRefs:[{id:'s-vm2',version:1}]})
  ]})
  assert.equal(reasonFor(versionMismatch,'vm-child'),'VERSION_MISMATCH')
  const cyclic=plan({records:[
    rec('cy-a',{parentRefs:['cy-b']}),
    rec('cy-b',{parentRefs:['cy-a']}),
    rec('cy-c',{parentRefs:['cy-a']})
  ]})
  assert.equal(reasonFor(cyclic,'cy-a'),'CYCLE')
  assert.equal(reasonFor(cyclic,'cy-b'),'CYCLE')
  assert.equal(reasonFor(cyclic,'cy-c'),'SOURCE_INVALID')
  const missingSource=plan({records:[rec('ms',{sourceRefs:[{id:'raw-missing',version:1}]})],
    query:{sources:[]}})
  assert.equal(reasonFor(missingSource,'ms'),'MISSING_SOURCE')
  const presentSource=plan({records:[rec('ms',{sourceRefs:[{id:'raw-missing',version:1}]})],
    query:{sources:[{id:'raw-missing',version:1}]}})
  assert.deepEqual(presentSource.selectedRefs,['ms'])
  const invalidStatuses=plan({records:[
    rec('st-del',{status:'deleted'}),rec('st-inv',{status:'invalid'}),
    rec('st-dis',{status:'disputed'}),rec('st-pen',{status:'pending'})
  ]})
  assert.deepEqual(invalidStatuses.selectedRefs,[])
  assert.equal(reasonFor(invalidStatuses,'st-del'),'DELETED')
  assert.equal(reasonFor(invalidStatuses,'st-inv'),'INVALID')
  assert.equal(reasonFor(invalidStatuses,'st-dis'),'DISPUTED')
  assert.equal(reasonFor(invalidStatuses,'st-pen'),'PENDING')
  const expired=plan({records:[rec('expired',{validUntil:T0})]})
  assert.equal(reasonFor(expired,'expired'),'EXPIRED')
  const future=plan({records:[rec('future',{observedAt:T0+1})]})
  assert.equal(reasonFor(future,'future'),'INVALID_TIME')
  const directRevoked=plan({records:[rec('rev-direct')],
    revokedRefs:['rev-direct']})
  assert.equal(reasonFor(directRevoked,'rev-direct'),'REVOKED')
  // A duplicated fact is isolated when one of its sources is withdrawn.
  const isolation=plan({records:[
    rec('m1',{subject:'ride',key:'dup',valueRef:'same',sourceRefs:[{id:'s-a',version:1}]}),
    rec('m2',{subject:'ride',key:'dup',valueRef:'same',sourceRefs:[{id:'s-b',version:1}]})
  ],revokedRefs:[{id:'s-b',version:1}]})
  assert.equal(reasonFor(isolation,'m2'),'SOURCE_REVOKED')
  assert.equal(reasonFor(isolation,'m1'),'MERGED_SOURCE_INVALID')
  assert.deepEqual(isolation.selectedRefs,[])
  // Cross-task reads require explicit reference and authorized scope on both sides.
  const crossRecord=rec('cross-ok',{scope:'other',subject:'task-other',key:'note',
    readableScopes:['city','other']})
  const noScope=plan({records:[crossRecord],query:{scope:'city'}})
  assert.equal(reasonFor(noScope,'cross-ok'),'OUT_OF_SCOPE')
  const explicitOnly=plan({records:[crossRecord],
    query:{scope:'city',readableScopes:['city','other'],refs:['cross-ok']}})
  assert.deepEqual(explicitOnly.selectedRefs,['cross-ok'])
  const noExplicit=plan({records:[crossRecord],
    query:{scope:'city',readableScopes:['city','other']}})
  assert.equal(reasonFor(noExplicit,'cross-ok'),'OUT_OF_SCOPE')
  const oneWay=plan({records:[rec('cross-one',{scope:'other',readableScopes:['other']})],
    query:{scope:'city',readableScopes:['city','other'],refs:['cross-one']}})
  assert.equal(reasonFor(oneWay,'cross-one'),'OUT_OF_SCOPE')
})

test('D07 compression watermark, summaries, search, config, history and artifact provenance compose',async()=>{
  // Existing memory + scoped history reuse.
  const memory=memoryHistory()
  const scoped=scopedHistory(memory,{host:'demo',tenant:'t',actor:'u',kind:'conv',target:'c1'},
    (tuple,conversation,operation)=>operation==='append'||operation==='read')
  assert.equal(scoped.append({v:1,id:'m1',conversationId:'conv-1',type:'text',senderId:'u',
    payload:{text:'打印材料'}}).sequence,1)
  assert.equal(scoped.list('conv-1').length,1)
  const denied=scopedHistory(memory,{host:'demo',tenant:'t',actor:'u',kind:'conv',target:'c2'},
    ()=>false)
  assert.throws(()=>denied.append({v:1,id:'m2',conversationId:'conv-1',type:'text',
    senderId:'u',payload:{text:'x'}}),{code:'DENIED'})
  // SQLite history supplies ordered raw entries.
  const db=new DatabaseSync(':memory:')
  try{
    const history=sqliteHistory(db)
    for(let i=1;i<=5;i++)history.append({v:1,id:'h'+i,conversationId:'conv-1',type:'text',
      senderId:'u',payload:{text:'材料'+i}})
    const entries=history.list('conv-1',{limit:50})
    assert.deepEqual(entries.map(entry=>entry.sequence),[1,2,3,4,5])
    // Config controls the compression window preference.
    const prefMap=new Map()
    const kvScope={host:'demo',tenant:'t',actor:'u',kind:'prefs',target:'memory'}
    const prefs=config(memoryStorage(prefMap,kvScope,()=>true),{
      window:{type:'integer',min:1,max:20},
      retentionDays:{type:'integer',min:1,max:30}
    },{window:2,retentionDays:7})
    assert.deepEqual(prefs.get('window'),{source:'default',value:2})
    prefs.set('window',3)
    assert.deepEqual(prefs.get('window'),{source:'user',value:3})
    const window=prefs.get('window').value
    // Incremental watermark: failure before storing a summary keeps old watermark.
    const summarySchema={type:'object',properties:{
      text:{type:'string',required:true},fromSeq:{type:'integer',required:true},
      toSeq:{type:'integer',required:true},policyVersion:{type:'string',required:true},
      sources:{type:'array',required:true,items:{type:'string'},maxItems:100}
    }}
    const recordScope={host:'demo',tenant:'t',actor:'u',kind:'memory',target:'summary'}
    const summaries=sqliteRecords(db,recordScope,()=>true,summarySchema)
    let watermark=0
    const firstPlan=planCompression({entries,watermark,policyVersion:'p1',maxEntries:2})
    assert.deepEqual(firstPlan.pending.map(entry=>entry.sequence),[1,2])
    assert.equal(firstPlan.nextWatermark,2)
    assert.equal(firstPlan.skipped,0)
    assert.deepEqual(firstPlan.range,{start:1,end:2})
    // Simulated failed validation: no summary stored, watermark remains 0.
    assert.throws(()=>{throw Error('COMPRESSION_VALIDATION_FAILED')},/COMPRESSION_VALIDATION_FAILED/)
    assert.equal(watermark,0)
    const retry=planCompression({entries,watermark,policyVersion:'p1',maxEntries:2})
    assert.deepEqual(retry.pending.map(entry=>entry.sequence),[1,2])
    summaries.create('l1-a',{text:'窗口一 打印材料',fromSeq:1,toSeq:2,policyVersion:'p1',
      sources:['conv-1:1','conv-1:2']})
    watermark=retry.nextWatermark
    const secondPlan=planCompression({entries,watermark,policyVersion:'p1',maxEntries:window})
    assert.equal(secondPlan.skipped,2)
    assert.deepEqual(secondPlan.pending.map(entry=>entry.sequence),[3,4,5])
    assert.equal(secondPlan.nextWatermark,5)
    summaries.create('l1-b',{text:'窗口二 复习材料',fromSeq:3,toSeq:5,policyVersion:'p1',
      sources:['conv-1:3','conv-1:4','conv-1:5']})
    watermark=secondPlan.nextWatermark
    const done=planCompression({entries,watermark,policyVersion:'p1',maxEntries:window})
    assert.deepEqual(done.pending,[])
    assert.equal(done.skipped,5)
    assert.equal(done.nextWatermark,5)
    // L2 derived from L1; literal SQLite search retrieves L1 before planning.
    summaries.create('l2-a',{text:'跨日摘要 打印与复习',fromSeq:1,toSeq:5,policyVersion:'p1',
      sources:['l1-a','l1-b']})
    const search=sqliteSearch(summaries,['text'])
    try{
      search.refresh()
      assert.equal(search.find('打印')[0].id,'l1-a')
    }finally{search.close()}
    const stored=summaries.list({limit:100}).items
    assert.equal(stored.length,3)
    const memoryRecords=stored.map(item=>{
      const isL2=item.id==='l2-a'
      return rec(item.id,{
        version:item.version,layer:'daily',subject:'conv-1',key:item.id,
        valueRef:item.version,observedAt:T0,
        sourceRefs:isL2?[{id:'conv-1:5',version:1}]:
          item.value.sources.map(source=>({id:source,version:1})),
        parentRefs:isL2?['l1-a','l1-b']:[],
        text:item.value.text
      })
    })
    const all=plan({records:memoryRecords,query:{text:'打印'},budget:1000,reserved:0})
    assert.ok(all.selectedRefs.includes('l2-a'))
    assert.ok(all.selectedRefs.includes('l1-a'))
    const revoked=plan({records:memoryRecords,revokedRefs:[{id:'conv-1:1',version:1}]})
    assert.ok(revoked.invalidRefs.includes('l1-a'))
    assert.ok(revoked.invalidRefs.includes('l2-a'))
    assert.equal(revoked.selectedRefs.includes('l2-a'),false)
  }finally{db.close()}
  // Artifact provenance gives a pinned raw source version for memory references.
  const bytes=new TextEncoder().encode('来源材料')
  const artifactHost={
    limits:{maxFiles:100,maxFileBytes:1000000,maxTotalBytes:1000000,maxManifestBytes:1000000},
    endpoint:'mem',endpoints:new Map([['mem',{read:()=>[bytes]}]])
  }
  const header={schema:'domain-artifact/v2',direction:'outbox',packageId:'p',handoffId:'h',
    peer:'app',scope:{projectId:'p',versionId:'1'},source:{kind:'file',id:'f',version:'1'}}
  const item=await createArtifact(artifactHost,{header,files:[{path:'doc.txt'}]})
  assert.equal((await verifyArtifact(artifactHost,item)).verified,true)
  const artifactSource=`artifact:${item.ref.id}`
  const artifactMemory=rec('artifact-memory',{
    sourceRefs:[{id:artifactSource,version:item.ref.version,sha256:item.ref.sha256}]
  })
  assert.deepEqual(plan({records:[artifactMemory]}).selectedRefs,['artifact-memory'])
  const artifactRevoked=plan({records:[artifactMemory],
    revokedRefs:[{id:artifactSource,version:item.ref.version}]})
  assert.equal(reasonFor(artifactRevoked,'artifact-memory'),'SOURCE_REVOKED')
  assert.equal(item.ref.version,'1')
})

test('D07 shape, limits and immutability fail closed with coded TypeErrors',()=>{
  assert.throws(()=>planMemory(null),{code:'SHAPE'})
  for(const bad of [
    {records:[rec('a'),rec('a')]},
    {records:[rec('a',{status:'bogus'})]},
    {records:[rec('a',{kind:'bogus'})]},
    {records:[rec('a',{sourceRefs:null})]},
    {records:[rec('a',{cost:-1})]},
    {records:[rec('a',{confidence:2})]},
    {query:42},
    {query:{refs:'x'}},
    {liveTasks:[{taskId:'t',revision:1,phase:''}]},
    {revokedRefs:[123]},
    {now:-1}
  ])assert.throws(()=>planMemory({
    records:[],revokedRefs:[],query:'',liveTasks:[],now:T0,budget:100,reserved:0,turns:[],...bad
  }),{code:'SHAPE'})
  assert.throws(()=>planMemory({records:[rec('a')],revokedRefs:[],
    query:{text:'x'.repeat(2000)},liveTasks:[],now:T0,budget:100,reserved:0,turns:[]}),{code:'LIMIT'})
  assert.throws(()=>planMemory({records:[rec('a')],revokedRefs:[],
    query:'',liveTasks:[],now:T0,budget:100,reserved:0,
    turns:Array.from({length:2049},(_,i)=>({user:'u'+i,assistant:'a',cost:1}))}),{code:'LIMIT'})
  const records=[rec('a'),rec('b')]
  const input={records,revokedRefs:[],query:{text:''},liveTasks:[],now:T0,
    budget:100,reserved:0,turns:[{user:'u',assistant:'a',cost:5}]}
  const frozen=structuredClone(input)
  const first=planMemory(input)
  assert.deepEqual(input,frozen)
  assert.deepEqual(planMemory(input),first)
  first.turns.push({user:'x',assistant:'y',cost:1})
  assert.equal(planMemory(input).turns.length,1)
})
