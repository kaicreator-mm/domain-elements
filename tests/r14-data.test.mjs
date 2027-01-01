import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {assessData} from '../packages/data/task-view.mjs'
import {sqliteRecords} from '../packages/core/record.mjs'
import {T0,LEARNING_SOURCE,LEARNING_RESULT_HISTORY} from '../examples/r14/fixtures.mjs'

const scope={taskId:'task-city-1',revision:3,scope:'city'}
const quoteSchema={type:'object',properties:{
  route:{type:'string',required:true},
  price:{type:'number',required:true},
  currency:{type:'string',required:true}
}}
const quoteV1={
  id:'quote',version:'1',schema:quoteSchema,units:{price:'MMK'},
  scope:'city',allowedSources:['pricing:*'],verificationRule:'price.reviewed'
}
const requirement=(over={})=>({
  id:'req-price',contractRef:'quote@1',selectors:{route:'ride'},
  fields:['price','currency'],required:true,maxAgeMs:60000,
  verificationPolicy:{required:true,methods:['price.reviewed']},
  onGap:{action:'collect',templateRef:'collect-price'},
  ...over
})
const fact=(over={})=>({
  id:'fact-quote-v1',version:'1',contractRef:'quote@1',
  value:{route:'ride',price:1200,currency:'MMK'},
  observedAt:T0-5000,verifiedAt:T0-4000,
  verification:{status:'verified',method:'price.reviewed',ruleRef:'price.reviewed'},
  sourceRefs:[{id:'pricing:ride',version:'1'}],
  ...over
})
const assess=(over={})=>assessData({
  requirements:[requirement()],contracts:[quoteV1],facts:[fact()],
  invalidRefs:[],now:T0,scope,...over
})

test('D08 ready projection returns only requested fields and shares one fact across tasks',()=>{
  const input={
    requirements:[
      requirement({id:'req-price',fields:['price','currency']}),
      requirement({id:'req-currency',fields:['currency']})
    ],
    contracts:[quoteV1],facts:[fact()],invalidRefs:[],now:T0,scope
  }
  const result=assessData(input)
  assert.equal(result.availability,'ready')
  assert.deepEqual(result.gaps,[])
  assert.deepEqual(result.proposals,[])
  assert.equal(result.view.taskId,'task-city-1')
  assert.equal(result.view.revision,3)
  assert.equal(result.view.requirements.length,2)
  const [price,currency]=result.view.requirements
  assert.deepEqual(price.fields,{price:1200,currency:'MMK'})
  assert.deepEqual(currency.fields,{currency:'MMK'})
  assert.ok(price.requirementVersion)
  assert.deepEqual(price.factRef,{id:'fact-quote-v1',version:'1'})
  assert.deepEqual(price.contractRef,{id:'quote',version:'1'})
  assert.deepEqual(price.sourceVersions,[{id:'pricing:ride',version:'1'}])
  assert.deepEqual(price.factRef,currency.factRef)
  assert.deepEqual(result.view.sourceVersions,[{id:'pricing:ride',version:'1'}])
  assert.equal(Object.hasOwn(price.fields,'route'),false)
  assert.equal(Object.hasOwn(price.fields,'missing'),false)
  assert.ok(input.requirements[0])
})

test('D08 N14 freshness boundary, future/unknown time and verification age isolation',()=>{
  const boundary=assess({facts:[fact({id:'fact-boundary',observedAt:T0-60000,verifiedAt:T0})]})
  assert.equal(boundary.availability,'blocked')
  assert.equal(boundary.gaps[0].reason,'stale')
  assert.equal(boundary.gaps[0].blocking,true)
  assert.equal(boundary.gaps[0].next,'collect')
  assert.deepEqual(boundary.view.requirements,[])
  const optional=assess({
    requirements:[requirement({required:false})],
    facts:[fact({observedAt:T0-60000,verifiedAt:T0})]
  })
  assert.equal(optional.availability,'partial')
  assert.equal(optional.gaps[0].blocking,false)
  assert.equal(optional.proposals.length,1)
  assert.equal(optional.proposals[0].blocking,false)
  for(const observedAt of [T0+1,null,undefined,'unknown']){
    const result=assess({facts:[fact({observedAt})]})
    assert.equal(result.availability,'blocked',String(observedAt))
    assert.equal(result.gaps[0].reason,'stale',String(observedAt))
  }
  const expired=assess({facts:[fact({validUntil:T0})]})
  assert.equal(expired.gaps[0].reason,'stale')
  const freshUntil=assess({facts:[fact({validUntil:T0+1})]})
  assert.equal(freshUntil.availability,'ready')
  const invalidUntil=assess({facts:[fact({validUntil:'later'})]})
  assert.equal(invalidUntil.gaps[0].reason,'stale')
  const verifiedLater=assess({
    facts:[fact({observedAt:T0-40000,verifiedAt:T0,maxAgeMs:60000})],
    requirements:[requirement({maxAgeMs:60000})]
  })
  assert.equal(verifiedLater.availability,'ready')
  const oldObserved=assess({
    requirements:[requirement({maxAgeMs:30000})],
    facts:[fact({observedAt:T0-30000,verifiedAt:T0})]
  })
  assert.equal(oldObserved.gaps[0].reason,'stale')
})

test('D08 source revocation, version changes and shared learning views',()=>{
  const learningContract={
    id:'learning-progress',version:'1',
    schema:{type:'object',properties:{
      taskId:{type:'string',required:true},
      completed:{type:'integer',required:true}
    }},
    units:{},scope:'learning',allowedSources:['source-learn-*'],
    verificationRule:'learning.review.rule'
  }
  const learningFact=(taskId)=>({
    id:'fact-'+taskId,version:'1',contractRef:'learning-progress@1',
    value:{taskId,completed:3},
    observedAt:T0-1000,verifiedAt:T0-500,
    verification:{status:'verified',method:'learning.review.rule',ruleRef:'learning.review.rule'},
    sourceRefs:[{id:LEARNING_SOURCE.id,version:LEARNING_SOURCE.version}]
  })
  const learningReq=(taskId)=>({
    id:'req-'+taskId,contractRef:'learning-progress@1',selectors:{taskId},
    fields:['completed'],required:true,maxAgeMs:60000,
    verificationPolicy:{required:true,methods:['learning.review.rule']},
    onGap:{action:'verify',templateRef:'review-learning'}
  })
  const base={contracts:[learningContract],
    facts:[learningFact('practice-a'),learningFact('practice-b')],
    now:T0,invalidRefs:[]}
  const a=assessData({...base,requirements:[learningReq('practice-a')],
    scope:{taskId:'practice-a',revision:2,scope:'learning'}})
  const b=assessData({...base,requirements:[learningReq('practice-b')],
    scope:{taskId:'practice-b',revision:1,scope:'learning'}})
  assert.equal(a.availability,'ready')
  assert.equal(b.availability,'ready')
  assert.deepEqual(a.view.requirements[0].sourceVersions,[{id:LEARNING_SOURCE.id,version:2}])
  assert.deepEqual(b.view.requirements[0].sourceVersions,[{id:LEARNING_SOURCE.id,version:2}])
  const revoked=[{id:LEARNING_SOURCE.id,version:LEARNING_SOURCE.version}]
  const a2=assessData({...base,requirements:[learningReq('practice-a')],invalidRefs:revoked,
    scope:{taskId:'practice-a',revision:2,scope:'learning'}})
  const b2=assessData({...base,requirements:[learningReq('practice-b')],invalidRefs:revoked,
    scope:{taskId:'practice-b',revision:1,scope:'learning'}})
  assert.equal(a2.availability,'blocked')
  assert.equal(b2.availability,'blocked')
  assert.equal(a2.gaps[0].reason,'invalid')
  assert.equal(b2.gaps[0].reason,'invalid')
  assert.deepEqual(a2.view.requirements,[])
  assert.deepEqual(b2.view.requirements,[])
  // Old learning results are historical records; data assessment never rewrites them.
  assert.deepEqual(LEARNING_RESULT_HISTORY,[
    {taskId:'practice-a',revision:2,resultRef:'result-practice-a-v2',score:0.82,passed:true},
    {taskId:'practice-b',revision:1,resultRef:'result-practice-b-v1',score:0.64,passed:false}
  ])
  // Version-specific revocation and version match are exact.
  const versionContract={...quoteV1,allowedSources:[{id:'pricing:ride',version:'2'}]}
  const wrongVersion=assess({contracts:[versionContract]})
  assert.equal(wrongVersion.gaps[0].reason,'invalid')
  const rightVersion=assess({contracts:[versionContract],
    facts:[fact({sourceRefs:[{id:'pricing:ride',version:'2'}]})]})
  assert.equal(rightVersion.availability,'ready')
  const otherVersionRevoked=assess({invalidRefs:[{id:'pricing:ride',version:'2'}]})
  assert.equal(otherVersionRevoked.availability,'ready')
  const exactRevoked=assess({invalidRefs:[{id:'pricing:ride',version:'1'}]})
  assert.equal(exactRevoked.gaps[0].reason,'invalid')
  const factRevoked=assess({invalidRefs:['fact-quote-v1']})
  assert.equal(factRevoked.gaps[0].reason,'invalid')
})

test('D08 missing, invalid, unverified and disputed gaps remain distinct',()=>{
  assert.equal(assess({facts:[]}).gaps[0].reason,'missing')
  assert.equal(assess({contracts:[]}).gaps[0].reason,'missing')
  assert.equal(assess({facts:[fact({sourceRefs:[]})]}).gaps[0].reason,'invalid')
  assert.equal(assess({facts:[fact({sourceRefs:[{id:'other-source',version:'1'}]})]}).gaps[0].reason,'invalid')
  assert.equal(assess({facts:[fact({value:{route:'ride',price:'1200',currency:'MMK'}})]}).gaps[0].reason,'invalid')
  const unverifiedInputs=[
    fact({verification:undefined,verifiedAt:undefined}),
    fact({verification:{status:'unverified'}}),
    fact({verification:{status:'verified',method:'other'}}),
    fact({verification:{status:'verified',method:'price.reviewed',ruleRef:'wrong'}})
  ]
  for(const item of unverifiedInputs){
    const result=assess({facts:[item]})
    assert.equal(result.gaps[0].reason,'unverified',JSON.stringify(item.verification))
  }
  const policyNone=assess({
    requirements:[requirement({verificationPolicy:{required:false}})],
    facts:[fact({verification:undefined,verifiedAt:undefined})]
  })
  assert.equal(policyNone.availability,'ready')
  const workflowVerified=assess({
    facts:[fact({verification:{status:'verified',method:'price.reviewed',ruleRef:'price.reviewed'}})]
  })
  assert.equal(workflowVerified.availability,'ready')
  const neither=assess({facts:[fact(),fact({
    value:{route:'ride',price:1300,currency:'MMK'},id:'fact-other'
  })]})
  assert.equal(neither.availability,'blocked')
  assert.equal(neither.gaps[0].reason,'disputed')
  assert.deepEqual(neither.view.requirements,[])
  const explicitDisputed=assess({facts:[fact({verification:{status:'disputed'}})]})
  assert.equal(explicitDisputed.gaps[0].reason,'disputed')
  const rejected=assess({facts:[fact({verification:{status:'rejected'}})]})
  assert.equal(rejected.gaps[0].reason,'invalid')
})

test('D08 fact versions, approval and supersedes isolate conflict while retaining history',()=>{
  const v1=fact({id:'fact-quote-v1',version:'1',observedAt:T0-10000,
    value:{route:'ride',price:1200,currency:'MMK'}})
  const v2=fact({id:'fact-quote-v2',version:'2',observedAt:T0-1000,verifiedAt:T0-500,
    value:{route:'ride',price:1400,currency:'MMK'}})
  const initial=assess({facts:[v1]})
  assert.equal(initial.availability,'ready')
  assert.deepEqual(initial.view.requirements[0].factRef,{id:'fact-quote-v1',version:'1'})
  const conflict=assess({facts:[v1,v2]})
  assert.equal(conflict.gaps[0].reason,'disputed')
  assert.deepEqual(conflict.view.requirements,[])
  const approvedV2=assess({
    facts:[v1,{...v2,approved:true}]
  })
  assert.equal(approvedV2.availability,'ready')
  assert.deepEqual(approvedV2.view.requirements[0].factRef,{id:'fact-quote-v2',version:'2'})
  assert.deepEqual(approvedV2.view.requirements[0].fields,{price:1400,currency:'MMK'})
  const superseded=assess({
    facts:[v1,{...v2,supersedes:{id:'fact-quote-v1',version:'1'}}]
  })
  assert.deepEqual(superseded.view.requirements[0].factRef,{id:'fact-quote-v2',version:'2'})
  const twoApproved=assess({facts:[{...v1,approved:true},{...v2,approved:true}]})
  assert.equal(twoApproved.gaps[0].reason,'disputed')
  const sameValueV2=fact({id:'fact-quote-v2b',version:'2',observedAt:T0-1000,verifiedAt:T0-500,
    value:{route:'ride',price:1200,currency:'MMK'}})
  const same=assess({facts:[v1,sameValueV2]})
  assert.equal(same.availability,'ready')
  assert.deepEqual(same.view.requirements[0].factRef,{id:'fact-quote-v2b',version:'2'})
  // Original fact object is never mutated by assessment or approval selection.
  assert.equal(v1.value.price,1200)
  assert.equal(Object.hasOwn(v1,'approved'),false)
})

test('D08 contracts, units, selectors and fact contract binding',()=>{
  const unitMismatch=assess({
    requirements:[requirement({units:{price:'USD'}})]
  })
  assert.equal(unitMismatch.gaps[0].reason,'invalid')
  const fieldUnitMismatch=assess({
    requirements:[requirement({fields:[{name:'price',unit:'USD'}]})]
  })
  assert.equal(fieldUnitMismatch.gaps[0].reason,'invalid')
  const badField=assess({
    requirements:[requirement({fields:['notInSchema']})]
  })
  assert.equal(badField.gaps[0].reason,'invalid')
  const noSelectorMatch=assess({
    requirements:[requirement({selectors:{route:'other'}})]
  })
  assert.equal(noSelectorMatch.gaps[0].reason,'missing')
  const arraySelector=assess({
    requirements:[requirement({selectors:{route:['ride','airport']}})]
  })
  assert.equal(arraySelector.availability,'ready')
  const factSelectorFact=fact({value:{price:1200,currency:'MMK'}})
  // Schema requires route, so provide it through fact selectors remains invalid;
  // selectors can still read fact.selectors when schema permits it.
  const schemaNoRoute={...quoteSchema,properties:{
    price:quoteSchema.properties.price,currency:quoteSchema.properties.currency
  }}
  const selectorFallback=assess({
    contracts:[{...quoteV1,schema:schemaNoRoute}],
    facts:[{
      id:'fact-selector',version:'1',contractRef:'quote@1',
      value:{price:1200,currency:'MMK'},selectors:{route:'ride'},
      observedAt:T0-1000,verification:{status:'verified',method:'price.reviewed',ruleRef:'price.reviewed'},
      sourceRefs:['pricing:ride@1']
    }]
  })
  assert.equal(selectorFallback.availability,'ready')
  assert.ok(selectorFallback.view.requirements[0].sourceVersions[0].id==='pricing:ride')
  assert.equal(factSelectorFact.value.route,undefined)
  // Facts without contractRef bind through the published schema shape only.
  const noContractRef=assess({facts:[fact({contractRef:undefined})]})
  assert.equal(noContractRef.availability,'ready')
  const wrongContractRef=assess({facts:[fact({contractRef:'quote@2'})]})
  assert.equal(wrongContractRef.gaps[0].reason,'missing')
  const scopeFiltered=assess({scope:{taskId:'task-other',revision:1,scope:'other'}})
  assert.equal(scopeFiltered.availability,'blocked')
  assert.equal(scopeFiltered.gaps[0].reason,'missing')
})

test('D08 gap proposals are domain-policy only, deduplicated, and protected from cycles',()=>{
  const facts=[]
  const r1=requirement({id:'req-1'})
  const r2=requirement({id:'req-2'})
  const result=assessData({
    requirements:[r1,r2],contracts:[quoteV1],facts,invalidRefs:[],now:T0,scope
  })
  assert.equal(result.availability,'blocked')
  assert.equal(result.gaps.length,2)
  assert.equal(result.proposals.length,1)
  const proposal=result.proposals[0]
  assert.deepEqual(proposal.requirementIds,['req-1','req-2'])
  assert.equal(proposal.action,'collect')
  assert.equal(proposal.templateRef,'collect-price')
  assert.equal(proposal.requiresConfirmation,true)
  assert.equal(proposal.execution,'proposal_only')
  assert.equal(proposal.blocking,true)
  assert.ok(proposal.dedupeKey)
  assert.equal(result.gaps.every(gap=>gap.next==='collect'),true)
  const existing=assessData({
    requirements:[r1,r2],contracts:[quoteV1],facts:[],invalidRefs:[],now:T0,
    scope:{...scope,existingProposals:[proposal.dedupeKey]}
  })
  assert.deepEqual(existing.proposals,[])
  assert.equal(existing.gaps.every(gap=>gap.next==='existing'),true)
  const existingObject=assessData({
    requirements:[r1],contracts:[quoteV1],facts:[],invalidRefs:[],now:T0,
    scope:{...scope,existingWork:[{dedupeKey:proposal.dedupeKey}]}
  })
  assert.deepEqual(existingObject.proposals,[])
  const waiting=assess({
    requirements:[requirement({onGap:'wait'})],facts:[]
  })
  assert.deepEqual(waiting.proposals,[])
  assert.equal(waiting.gaps[0].next,'wait')
  const noTemplate=assess({
    requirements:[requirement({onGap:{action:'collect'}})],facts:[]
  })
  assert.deepEqual(noTemplate.proposals,[])
  assert.equal(noTemplate.gaps[0].next,'manual')
  const unknownAction=assess({
    requirements:[requirement({onGap:{action:'fetch',templateRef:'x'}})],facts:[]
  })
  assert.deepEqual(unknownAction.proposals,[])
  assert.equal(unknownAction.gaps[0].next,'manual')
  const cyclic=assessData({
    requirements:[
      requirement({id:'req-a',onGap:{action:'collect',templateRef:'tpl-a',dependsOn:['req-b']}}),
      requirement({id:'req-b',onGap:{action:'collect',templateRef:'tpl-b',dependsOn:['req-a']}})
    ],
    contracts:[quoteV1],facts:[],invalidRefs:[],now:T0,scope
  })
  assert.deepEqual(cyclic.proposals,[])
  assert.equal(cyclic.gaps.every(gap=>gap.next==='manual'),true)
  const selfDependent=assessData({
    requirements:[requirement({id:'req-self',onGap:{action:'collect',templateRef:'tpl-self',
      dependsOn:['tpl-self']}})],
    contracts:[quoteV1],facts:[],invalidRefs:[],now:T0,scope
  })
  assert.deepEqual(selfDependent.proposals,[])
  assert.equal(selfDependent.gaps[0].next,'manual')
  // Depth guard stops long proposal chains.
  const chain=Array.from({length:11},(_,index)=>requirement({
    id:'req-'+index,
    onGap:{action:'collect',templateRef:'tpl-'+index,
      dependsOn:index<10?['req-'+(index+1)]:[]}
  }))
  const deep=assessData({
    requirements:chain,contracts:[quoteV1],facts:[],invalidRefs:[],now:T0,scope
  })
  assert.equal(deep.gaps.find(gap=>gap.requirementId==='req-0').next,'manual')
  assert.equal(deep.proposals.some(proposal=>proposal.requirementIds.includes('req-0')),false)
  // Short acyclic dependency chains still produce proposals.
  const acyclic=assessData({
    requirements:[
      requirement({id:'req-x',onGap:{action:'verify',templateRef:'tpl-x',dependsOn:['req-y']}}),
      requirement({id:'req-y',onGap:{action:'collect',templateRef:'tpl-y'}})
    ],
    contracts:[quoteV1],facts:[],invalidRefs:[],now:T0,scope
  })
  assert.equal(acyclic.proposals.length,1)
  assert.deepEqual(acyclic.proposals[0].requirementIds,['req-x','req-y'])
})

test('D08 source is pure proposal-only and never executes collection or network',()=>{
  const source=readFileSync(new URL('../packages/data/task-view.mjs',import.meta.url),'utf8')
  for(const word of ['fetch(','XMLHttpRequest','child_process','execFile','spawn(','http://','https://'])
    assert.ok(!source.includes(word),word)
  for(const word of ['passed','threshold','达标','复习策略'])
    assert.ok(!source.includes(word),'domain learning rule leaked into generic view: '+word)
  const input={requirements:[requirement()],contracts:[quoteV1],facts:[fact()],
    invalidRefs:[],now:T0,scope}
  const frozen=structuredClone(input)
  const first=assessData(input)
  assert.deepEqual(input,frozen)
  const second=assessData(input)
  assert.deepEqual(first,second)
  first.view.requirements[0].fields.price=1
  first.view.sourceVersions.push({id:'x',version:'1'})
  assert.equal(second.view.requirements[0].fields.price,1200)
})

test('D08 shape and limits fail closed with coded TypeErrors',()=>{
  const base={requirements:[requirement()],contracts:[quoteV1],facts:[fact()],
    invalidRefs:[],now:T0,scope}
  assert.throws(()=>assessData(null),{code:'SHAPE'})
  for(const bad of [
    {...base,now:undefined},
    {...base,now:-1},
    {...base,requirements:null},
    {...base,facts:null},
    {...base,contracts:42},
    {...base,invalidRefs:42},
    {...base,scope:42},
    {...base,requirements:[requirement(),requirement()]},
    {...base,requirements:[requirement({fields:['price','price']})]},
    {...base,requirements:[requirement({onGap:42})]},
    {...base,contracts:[{...quoteV1,schema:{type:'bogus'}}]},
    {...base,facts:[fact({sourceRefs:null})]},
    {...base,facts:[fact(),fact()]},
    {...base,invalidRefs:[123]}
  ])assert.throws(()=>assessData(bad),{code:'SHAPE'})
  assert.throws(()=>assessData({...base,requirements:Array.from({length:257},(_,i)=>requirement({id:'r'+i}))}),{code:'LIMIT'})
  assert.throws(()=>assessData({...base,facts:Array.from({length:10001},(_,i)=>fact({id:'f'+i}))}),{code:'LIMIT'})
  assert.throws(()=>assessData({...base,invalidRefs:Array.from({length:2049},(_,i)=>'src'+i)}),{code:'LIMIT'})
})

test('D08 memory and SQLite adapters produce identical assessment assertions',()=>{
  const input={requirements:[requirement()],contracts:[quoteV1],facts:[fact()],
    invalidRefs:[],now:T0,scope}
  const memory_result=assessData(input)
  const db=new DatabaseSync(':memory:')
  try{
    const store=sqliteRecords(db,{host:'demo',tenant:'t',actor:'u',kind:'data',target:'adapter'},
      ()=>true,{type:'object',properties:{json:{type:'string',required:true}}})
    store.create('contracts',{json:JSON.stringify([quoteV1])})
    store.create('facts',{json:JSON.stringify([fact()])})
    const contracts=JSON.parse(store.get('contracts').value.json)
    const facts=JSON.parse(store.get('facts').value.json)
    const sqlite_result=assessData({...input,contracts,facts})
    assert.deepEqual(sqlite_result,memory_result)
    for(const result of [memory_result,sqlite_result]){
      assert.equal(result.availability,'ready')
      assert.deepEqual(result.view.requirements[0].fields,{price:1200,currency:'MMK'})
      assert.deepEqual(result.view.requirements[0].sourceVersions,[{id:'pricing:ride',version:'1'}])
    }
    const revoked=assessData({...input,contracts,facts,invalidRefs:[{id:'pricing:ride',version:'1'}]})
    assert.equal(revoked.availability,'blocked')
    assert.equal(revoked.gaps[0].reason,'invalid')
  }finally{db.close()}
})
