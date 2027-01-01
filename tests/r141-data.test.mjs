import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {assessData} from '../packages/data/task-view.mjs'
import {sqliteRecords} from '../packages/core/record.mjs'
import {T0,DAY} from '../examples/r14/fixtures.mjs'

const priceContract={
  id:'quote',version:'1',
  schema:{type:'object',properties:{
    route:{type:'string',required:true},
    price:{type:'number',required:true},
    currency:{type:'string',required:true}
  }},
  units:{price:'MMK'},scope:'city',allowedSources:['pricing:*'],
  verificationRule:'price.reviewed'
}
const priceReq=(over={})=>({
  id:'req-price',contractRef:'quote@1',selectors:{route:'ride'},
  fields:['price','currency'],required:true,maxAgeMs:60000,
  verificationPolicy:{required:true,methods:['price.reviewed']},
  onGap:'wait',...over
})
const priceFact=(over={})=>({
  id:'fact-price-v1',version:'1',contractRef:'quote@1',
  value:{route:'ride',price:1200,currency:'MMK'},
  observedAt:T0-5000,verifiedAt:T0-4000,
  verification:{status:'verified',method:'price.reviewed',ruleRef:'price.reviewed'},
  sourceRefs:[{id:'pricing:ride',version:'1'}],...over
})
const assessPrice=(over={})=>assessData({
  requirements:[priceReq()],contracts:[priceContract],facts:[priceFact()],
  invalidRefs:[],now:T0,scope:{taskId:'task-price',revision:1,scope:'city'},...over
})

test('R14.1 P1-02 verifiedAt in the future or invalid is never ready',()=>{
  const future=assessPrice({facts:[priceFact({verifiedAt:T0+DAY})]})
  assert.notEqual(future.availability,'ready')
  assert.equal(future.availability,'blocked')
  assert.deepEqual(future.view.requirements,[])
  const optionalFuture=assessPrice({
    requirements:[priceReq({required:false})],facts:[priceFact({verifiedAt:T0+DAY})]
  })
  assert.equal(optionalFuture.availability,'partial')
  assert.deepEqual(optionalFuture.view.requirements,[])
  for(const bad of [-1,1.5,'2027-01-01']){
    const result=assessPrice({facts:[priceFact({verifiedAt:bad})]})
    assert.notEqual(result.availability,'ready',String(bad))
    assert.equal(result.availability,'blocked',String(bad))
  }
  // Requirement for verification time with absent timestamp (NaN/Infinity clone to null, undefined, null).
  for(const missing of [undefined,null]){
    const result=assessPrice({
      requirements:[priceReq({verificationPolicy:{
        required:true,methods:['price.reviewed'],requireVerifiedAt:true
      }})],
      facts:[priceFact({verifiedAt:missing})]
    })
    assert.equal(result.availability,'blocked',String(missing))
    assert.equal(result.gaps[0].reason,'unverified')
  }
  // Exactly now is allowed and not future.
  const atNow=assessPrice({facts:[priceFact({verifiedAt:T0})]})
  assert.equal(atNow.availability,'ready')
})

test('R14.1 P1-02 contract verificationRule and policy ruleRef require matching ruleRef evidence',()=>{
  // Contract specifies verificationRule, fact has method only (independent repro 2a).
  const missingRuleRef=assessPrice({
    facts:[priceFact({verification:{status:'verified',method:'price.reviewed'}})]
  })
  assert.notEqual(missingRuleRef.availability,'ready')
  assert.equal(missingRuleRef.availability,'blocked')
  assert.equal(missingRuleRef.gaps[0].reason,'unverified')
  assert.deepEqual(missingRuleRef.view.requirements,[])

  // Requirement explicitly specifies ruleRef (independent repro 2b).
  const policyRule=priceReq({verificationPolicy:{required:true,ruleRef:'mandatory.rule'}})
  for(const verification of [
    {status:'verified',method:'mandatory.rule'},
    {status:'verified',method:'mandatory.rule',ruleRef:'other.rule'}
  ]){
    const result=assessPrice({requirements:[policyRule],facts:[priceFact({verification})]})
    assert.notEqual(result.availability,'ready',JSON.stringify(verification))
    assert.equal(result.availability,'blocked')
    assert.equal(result.gaps[0].reason,'unverified')
  }
  const matched=assessPrice({
    requirements:[policyRule],
    facts:[priceFact({verification:{
      status:'verified',method:'mandatory.rule',ruleRef:'mandatory.rule'
    }})]
  })
  assert.equal(matched.availability,'ready')
  assert.equal(matched.gaps.length,0)
})

test('R14.1 P1-02 approved=true cannot bypass required evidence or ruleRef',()=>{
  const incomplete=[
    priceFact({approved:true,verification:{status:'verified',method:'price.reviewed'}}),
    priceFact({approved:true,verification:{status:'verified'}}),
    priceFact({approved:true,verification:{status:'unverified',method:'price.reviewed',ruleRef:'price.reviewed'}}),
    priceFact({
      approved:true,
      verification:{status:'verified',method:'price.reviewed',ruleRef:'price.reviewed'},
      verifiedAt:T0+DAY
    })
  ]
  for(const fact of incomplete){
    const result=assessPrice({facts:[fact]})
    assert.notEqual(result.availability,'ready')
    assert.equal(result.availability,'blocked')
    assert.equal(result.gaps[0].reason,'unverified')
  }
  const requiredTimeMissing=assessPrice({
    requirements:[priceReq({verificationPolicy:{
      required:true,methods:['price.reviewed'],requireVerifiedAt:true
    }})],
    facts:[priceFact({approved:true,verifiedAt:null})]
  })
  assert.equal(requiredTimeMissing.availability,'blocked')
  assert.equal(requiredTimeMissing.gaps[0].reason,'unverified')
})

test('R14.1 P1-02 verifiedAt before fact observation and version mismatch cannot verify future version',()=>{
  // Fresh observedAt (so freshness passes) but verifiedAt predates observedAt.
  const early=assessPrice({
    facts:[priceFact({observedAt:T0-1000,verifiedAt:T0-2000})]
  })
  assert.notEqual(early.availability,'ready')
  assert.equal(early.availability,'blocked')
  const wrongVersion=assessPrice({
    facts:[priceFact({
      version:'2',
      verification:{
        status:'verified',method:'price.reviewed',ruleRef:'price.reviewed',
        factVersion:'1'
      }
    })]
  })
  assert.notEqual(wrongVersion.availability,'ready')
  assert.equal(wrongVersion.availability,'blocked')
})

test('R14.1 P1-02 explicit opt-out policy still rejects invalid verification, source loss and time',()=>{
  const optOut=assessPrice({
    requirements:[priceReq({verificationPolicy:{required:false}})],
    facts:[priceFact({verification:undefined,verifiedAt:undefined})]
  })
  assert.equal(optOut.availability,'ready')
  // Explicit invalid/disputed verification never enters view even when verification optional.
  for(const status of ['invalid','failed','disputed']){
    const result=assessPrice({
      requirements:[priceReq({verificationPolicy:{required:false}})],
      facts:[priceFact({verification:{status,method:'price.reviewed',ruleRef:'price.reviewed'}})]
    })
    assert.notEqual(result.availability,'ready',status)
    assert.equal(result.availability,'blocked',status)
  }
  // Future verifiedAt still cannot pass when provided.
  const badTime=assessPrice({
    requirements:[priceReq({verificationPolicy:{required:false}})],
    facts:[priceFact({verifiedAt:T0+DAY})]
  })
  assert.notEqual(badTime.availability,'ready')
  // Source revocation -> invalid.
  const revoked=assessPrice({invalidRefs:[{id:'pricing:ride',version:'1'}]})
  assert.equal(revoked.availability,'blocked')
  assert.equal(revoked.gaps[0].reason,'invalid')
})

test('R14.1 P1-02 city price domain: required blocked, optional partial and legal ready',()=>{
  const missingRuleFact=priceFact({verification:{status:'verified',method:'price.reviewed'}})
  const required=assessPrice({facts:[missingRuleFact]})
  assert.equal(required.availability,'blocked')
  const optional=assessPrice({
    requirements:[priceReq({required:false})],facts:[missingRuleFact]
  })
  assert.equal(optional.availability,'partial')
  assert.equal(optional.gaps[0].blocking,false)
  assert.deepEqual(optional.view.requirements,[])
  const legal=assessPrice()
  assert.equal(legal.availability,'ready')
  assert.deepEqual(legal.view.requirements[0].fields,{price:1200,currency:'MMK'})
})

test('R14.1 P1-02 training data admission: byte checksum alone is not admission approval',()=>{
  const trainingContract={
    id:'training-corpus',version:'2',
    schema:{type:'object',properties:{
      corpusId:{type:'string',required:true},checksum:{type:'string',required:true},rows:{type:'integer',required:true}
    }},
    units:{},scope:'training',allowedSources:['dataset:*'],
    verificationRule:{id:'training.admission',requireVerifiedAt:true}
  }
  const requirement={
    id:'req-corpus',contractRef:'training-corpus@2',selectors:{corpusId:'c-1'},
    fields:['checksum','rows'],required:true,maxAgeMs:3600000,
    verificationPolicy:{required:true,methods:['checksum']},
    onGap:{action:'verify',templateRef:'verify-corpus'}
  }
  const baseFact={
    id:'corpus-fact',version:'2',contractRef:'training-corpus@2',
    value:{corpusId:'c-1',checksum:'sha256:abc',rows:100},
    observedAt:T0-10000,verifiedAt:T0-5000,
    verification:{status:'verified',method:'checksum',ruleRef:'training.admission'},
    sourceRefs:[{id:'dataset:c1',version:'2'}]
  }
  const assess=(over={})=>assessData({
    requirements:[requirement],contracts:[trainingContract],facts:[baseFact],
    invalidRefs:[],now:T0,scope:{taskId:'train-task',revision:1,scope:'training'},...over
  })
  assert.equal(assess().availability,'ready')
  // Checksum verified but missing admission ruleRef.
  const checksumOnly=assess({facts:[{...baseFact,approved:true,
    verification:{status:'verified',method:'checksum'}}]})
  assert.equal(checksumOnly.availability,'blocked')
  assert.deepEqual(checksumOnly.view.requirements,[])
  assert.equal(checksumOnly.proposals[0].execution,'proposal_only')
  // Rule present but verifiedAt missing when contract requires time.
  const noTime=assess({facts:[{...baseFact,verifiedAt:null,
    verification:{status:'verified',method:'checksum',ruleRef:'training.admission'}}]})
  assert.equal(noTime.availability,'blocked')
  // Optional admission requirement gives partial.
  const optional=assess({requirements:[{...requirement,required:false}],
    facts:[{...baseFact,approved:true,verification:{status:'verified',method:'checksum'}}]})
  assert.equal(optional.availability,'partial')
  // Source revoked -> invalid, never ready.
  const revoked=assess({invalidRefs:[{id:'dataset:c1',version:'2'}]})
  assert.equal(revoked.availability,'blocked')
  assert.equal(revoked.gaps[0].reason,'invalid')
})

test('R14.1 P1-02 old/new fact versions coexist and memory/SQLite adapters agree',()=>{
  const v1=priceFact({id:'fact-v1',version:'1',value:{route:'ride',price:1200,currency:'MMK'}})
  const v2Unverified=priceFact({
    id:'fact-v2',version:'2',observedAt:T0-1000,verifiedAt:T0-500,
    value:{route:'ride',price:1400,currency:'MMK'},
    verification:{status:'verified',method:'price.reviewed'}
  })
  // Newer unverified version does not replace valid v1 with its unverified value.
  const coexist=assessPrice({facts:[v1,v2Unverified]})
  assert.equal(coexist.availability,'ready')
  assert.deepEqual(coexist.view.requirements[0].factRef,{id:'fact-v1',version:'1'})
  assert.equal(coexist.view.requirements[0].fields.price,1200)
  const v2Ready=priceFact({
    id:'fact-v2',version:'2',observedAt:T0-1000,verifiedAt:T0-500,
    value:{route:'ride',price:1400,currency:'MMK'}
  })
  const conflict=assessPrice({facts:[v1,v2Ready]})
  assert.equal(conflict.availability,'blocked')
  assert.equal(conflict.gaps[0].reason,'disputed')
  const approvedV2=assessPrice({facts:[v1,{...v2Ready,approved:true}]})
  assert.equal(approvedV2.availability,'ready')
  assert.deepEqual(approvedV2.view.requirements[0].factRef,{id:'fact-v2',version:'2'})
  assert.equal(v1.value.price,1200)

  // Memory vs SQLite fact storage produce identical assessment results.
  const memoryInput={requirements:[priceReq()],contracts:[priceContract],
    facts:[v1,v2Unverified],invalidRefs:[],now:T0,scope:{taskId:'task-price',revision:1,scope:'city'}}
  const fromMemory=assessData(memoryInput)
  const db=new DatabaseSync(':memory:')
  try{
    const store=sqliteRecords(db,{host:'h',tenant:'t',actor:'u',kind:'facts',target:'f'},()=>true,
      {type:'object',properties:{json:{type:'string',required:true}}})
    store.create('contract',{json:JSON.stringify([priceContract])})
    store.create('facts',{json:JSON.stringify(memoryInput.facts)})
    store.create('requirements',{json:JSON.stringify(memoryInput.requirements)})
    const fromSqlite=assessData({
      ...memoryInput,
      contracts:JSON.parse(store.get('contract').value.json),
      facts:JSON.parse(store.get('facts').value.json),
      requirements:JSON.parse(store.get('requirements').value.json)
    })
    assert.deepEqual(fromSqlite,fromMemory)
    const revokedInput={...memoryInput,invalidRefs:[{id:'pricing:ride',version:'1'}]}
    assert.deepEqual(assessData(revokedInput),assessData({
      ...revokedInput,facts:JSON.parse(store.get('facts').value.json)
    }))
  }finally{db.close()}
})
