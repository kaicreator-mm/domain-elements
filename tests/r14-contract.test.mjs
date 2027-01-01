import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {inspect,components,verify} from '@kaicreator/domain-elements-cli'
import cases from '../docs/r14/cases.json' with {type:'json'}
import {
  T0,HOUR,LEGACY_EXPORTS,ERROR_CODES,ROUTE_DECISIONS,PART_OPS,PHASES,IDENTITY_KEYS,
  IDENTITY_FIXTURES,DOMAINS,journeyCases,ROUTER_ENTRIES,routerInput,decisionsOf,
  TRAINING_RESULT_V1,LEARNING_SOURCE,LEARNING_RESULT_HISTORY
} from '../examples/r14/fixtures.mjs'

const sha=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex')
const isPlain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype

test('D01 v1 identity records freeze primary keys and stay JSON snapshots',()=>{
  for(const [name,fixture] of Object.entries(IDENTITY_FIXTURES)){
    const expected=IDENTITY_KEYS[name]
    assert.ok(expected,name)
    assert.deepEqual(Object.keys(fixture).sort(),[...expected].sort(),name)
    assert.ok(isPlain(fixture),name)
    assert.deepEqual(JSON.parse(JSON.stringify(fixture)),fixture,name)
    assert.ok(Object.isFrozen(fixture),name)
  }
  const instance=IDENTITY_FIXTURES.TaskInstance
  assert.equal(instance.phase,'active')
  assert.ok(instance.definitionRef.definitionId&&instance.definitionRef.version)
  assert.equal(IDENTITY_FIXTURES.ParticipantBinding.visibility,'private')
  assert.notEqual(IDENTITY_FIXTURES.TaskProposal.id,instance.taskId)
  assert.equal(IDENTITY_FIXTURES.TaskProposalDerived.derivedFrom.taskId,instance.taskId)
  assert.equal(IDENTITY_FIXTURES.Conversation.kind,'router')
  assert.deepEqual(PHASES,[
    'active','waitingUser','waitingExternal','waitingPrerequisite',
    'failedRecoverable','completed','cancelled'
  ])
})

test('D01 public surface vocabulary and error codes are frozen',()=>{
  assert.deepEqual(ROUTE_DECISIONS,[
    'DIRECT_ANSWER','PASS_THROUGH','EXISTING_TASK','UPDATE_EXISTING','NEW_TASK','MULTI_TASK',
    'CLARIFY','UPDATE_RELATION','REPLAN_DAG','READ_ONLY','FOLLOW_CARD'
  ])
  assert.deepEqual(PART_OPS,[
    'answer','continue','resume','update','new','follow','read','relation','replan','unknown'
  ])
  assert.deepEqual(Object.fromEntries(Object.entries(ERROR_CODES)),{
    planRoutes:['SHAPE','LIMIT','SEGMENT'],
    guardTransition:['SHAPE','LIMIT'],
    reduceProposal:['SHAPE','LIMIT','SCHEMA'],
    planMemory:['SHAPE','LIMIT','BAD_BUDGET','CONTEXT_INSUFFICIENT'],
    assessData:['SHAPE','LIMIT'],
    validateTemplate:['SHAPE','LIMIT']
  })
  for(const codes of Object.values(ERROR_CODES)){
    assert.equal(new Set(codes).size,codes.length)
    assert.ok(codes.length)
  }
})

test('D01 original journey text spans are exact, ordered and cover the input',()=>{
  assert.deepEqual(cases.expected,['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  for(const [name,text,spans,current,other,definition] of cases.journeys){
    assert.equal(spans.join(''),text,name)
    assert.equal(spans.length,cases.expected.length,name)
    let cursor=0
    for(const span of spans){
      assert.ok(span.length>0,name)
      assert.equal(text.slice(cursor,cursor+span.length),span,name)
      cursor+=span.length
    }
    assert.equal(cursor,text.length,name)
    assert.ok(current&&other&&definition,name)
    const fixture=journeyCases[name]
    assert.equal(fixture.text,text)
    assert.deepEqual(fixture.spans,spans)
    assert.equal(fixture.visible.some(t=>t.id===current),true)
    assert.equal(fixture.visible.some(t=>t.id===other),true)
    assert.ok(fixture.definitions.includes(definition))
  }
  assert.equal(journeyCases.A_extra.spans.join(''),journeyCases.A_extra.text)
  assert.equal(journeyCases.C_editable.expected.join(','),'PASS_THROUGH,UPDATE_EXISTING,NEW_TASK')
  assert.equal(journeyCases.C.expected.join(','),'PASS_THROUGH,READ_ONLY,NEW_TASK')
  assert.equal(journeyCases.C_follow.expected.join(','),'PASS_THROUGH,FOLLOW_CARD')
})

test('D01 domain fixtures are keyword rules, not full-message answer tables',()=>{
  for(const [domainId,domain] of Object.entries(DOMAINS)){
    assert.equal(domain.id,domainId)
    assert.ok(domain.rules.length>=1,domainId)
    const definitionIds=new Set(domain.definitions.map(d=>d.definitionId))
    for(const rule of domain.rules){
      assert.ok(Array.isArray(rule.terms)&&rule.terms.length,rule.id)
      assert.ok(Array.isArray(rule.negativeTerms),rule.id)
      assert.ok(PART_OPS.includes(rule.op),rule.id)
      assert.ok(rule.positiveExamples.length&&rule.negativeExamples.length,rule.id)
      for(const text of [rule.positiveExamples,...rule.negativeExamples].flat()){
        assert.ok(!cases.journeys.some(([,journey])=>journey===text),rule.id)
        assert.ok(!Object.values(journeyCases).some(j=>j.text===text&&j.text.length>40),rule.id)
      }
      if(rule.definitionRef)assert.ok(definitionIds.has(rule.definitionRef),rule.id)
      if(rule.target.mode==='definition')assert.equal(rule.target.definitionRef,rule.definitionRef,rule.id)
    }
    for(const task of domain.tasks){
      assert.ok(definitionIds.has(task.definitionRef),task.id)
      assert.ok(PHASES.includes(task.phase),task.id)
      assert.ok(Array.isArray(task.allowedOps)&&task.allowedOps.length,task.id)
    }
  }
  // Every baseline segment has a matching keyword rule in its domain.
  for(const name of ['A','B','C']){
    const fixture=journeyCases[name]
    const matches=fixture.spans.map(span=>DOMAINS[fixture.domain].rules.filter(rule=>
      rule.terms.some(term=>span.includes(term))&&
      !rule.negativeTerms.some(term=>span.includes(term))&&
      (rule.requiredTerms??rule.terms).every(term=>span.includes(term))))
    assert.ok(matches.every(list=>list.length===1),name+': '+JSON.stringify(matches.map(list=>list.map(r=>r.id))))
  }
  assert.ok(LEARNING_SOURCE.refs.length===1)
  assert.equal(LEARNING_RESULT_HISTORY.length,2)
  assert.ok(Object.isFrozen(TRAINING_RESULT_V1.metrics))
})

test('D01 both chat entries share one router input driver and the same expectations',()=>{
  assert.deepEqual(ROUTER_ENTRIES,['router-chat','task-chat'])
  const compiledParts=journeyCases.A.spans.map((span,index)=>({
    key:'msg-a:seg:'+index,span:[
      journeyCases.A.text.indexOf(span),
      journeyCases.A.text.indexOf(span)+span.length
    ],op:['continue','update','new'][index],ids:index===0?['plan']:index===1?['ride']:[],
    ...(index===2?{definitionRef:'print'}:{}),evidenceRefs:['rule']
  }))
  const message={text:journeyCases.A.text}
  const inputs=ROUTER_ENTRIES.map(origin=>routerInput(message,{
    origin,messageId:'msg-a',currentId:journeyCases.A.currentId,
    visible:journeyCases.A.visible,definitions:journeyCases.A.definitions,parts:compiledParts
  }))
  assert.equal(inputs[0].v,1)
  for(const input of inputs)assert.equal(input.messageId,'msg-a')
  assert.notEqual(inputs[0].origin,inputs[1].origin)
  assert.deepEqual(inputs[0].visible,inputs[1].visible)
  assert.deepEqual(inputs[0].parts,inputs[1].parts)
  assert.equal(typeof decisionsOf, 'function')
  assert.deepEqual(decisionsOf({rows:journeyCases.A.expected.map((decision,key)=>({key,decision}))}),journeyCases.A.expected)
  assert.ok(T0>0&&HOUR>0)
})

test('D01 legacy exports snapshot stays exact at the frozen base',()=>{
  const rows=inspect()
  const legacy=new Set(LEGACY_EXPORTS.ids)
  const currentLegacy=rows.filter(row=>legacy.has(row.id))
  assert.equal(LEGACY_EXPORTS.count,104)
  assert.equal(currentLegacy.length,104)
  assert.deepEqual(rows.filter(row=>legacy.has(row.id)).map(row=>row.id).sort(),[...LEGACY_EXPORTS.ids].sort())
  // Descriptor hash uses the stored descriptor order; additions append after D11.
  const index=JSON.parse(readFileSync(new URL('../packages/cli/index.json',import.meta.url),'utf8'))
  const oldDescriptors=index.descriptors.filter(row=>legacy.has(row.id))
  assert.equal(sha(oldDescriptors),LEGACY_EXPORTS.descriptorSha256)
  const oldSignatures=Object.fromEntries(Object.entries(index.signatures).filter(([id])=>legacy.has(id)))
  assert.equal(sha(oldSignatures),LEGACY_EXPORTS.signatureSha256)
  assert.deepEqual(verify(),LEGACY_EXPORTS.sync)
  assert.deepEqual(components().map(c=>c.id),LEGACY_EXPORTS.components)
  for(const id of LEGACY_EXPORTS.sync){
    const row=rows.find(item=>item.id===id)
    assert.ok(row&&row.use==='json-sync',id)
  }
})
