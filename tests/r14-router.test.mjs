import test from 'node:test'
import assert from 'node:assert/strict'
import {planRoutes} from '../packages/core/router.mjs'
import {segmentMessage} from '../examples/r14/segment.mjs'
import {
  T0,DOMAINS,journeyCases,ROUTER_ENTRIES,routerInput,AMBIGUOUS_VISIBLE
} from '../examples/r14/fixtures.mjs'
import {applyChanges} from '@kaicreator/de-core/graph-change'
import {validateDag} from '@kaicreator/de-core/dag'

function compiled(fixture,{origin='router-chat',messageId='m-'+fixture.name,model}={}){
  const domain=DOMAINS[fixture.domain]
  const parts=segmentMessage({
    v:1,messageId,origin,text:fixture.text,currentId:fixture.currentId,
    visible:fixture.visible,definitions:fixture.definitions,rules:domain.rules,
    ...(model?{model}:{})
  })
  return {origin,messageId,currentId:fixture.currentId,visible:fixture.visible,
    definitions:fixture.definitions,parts,text:fixture.text}
}

function route(fixture,options){
  const data=compiled(fixture,options)
  return planRoutes(routerInput({text:fixture.text},data))
}

function simple({
  text='abc',parts,visible=[
    {id:'a',revision:2,phase:'active',allowedOps:['continue','update','read','follow','relation','replan','resume']},
    {id:'b',revision:1,phase:'completed',allowedOps:['read','follow']}
  ],definitions=['print'],currentId,origin='router-chat'
}){
  return planRoutes({v:1,messageId:'m-simple',origin,text,
    ...(currentId===undefined?{}:{currentId}),visible,definitions,parts})
}

function part(key,span,op,ids=[],extra={}){
  return {key,span,op,ids,evidenceRefs:['test'],...extra}
}

test('D03 three-domain original text routes identically from both chat entries',()=>{
  for(const name of ['A','B','C_editable']){
    const fixture=journeyCases[name]
    const plans=[]
    for(const origin of ROUTER_ENTRIES){
      const data=compiled(fixture,{origin})
      const input=routerInput({text:fixture.text},data)
      const plan=planRoutes(input)
      plans.push(plan)
      assert.equal(plan.v,1)
      assert.equal(plan.messageId,'m-'+fixture.name)
      assert.equal(plan.kind,'MULTI_TASK')
      assert.deepEqual(plan.rows.map(row=>row.decision),fixture.expected,name)
      assert.deepEqual(plan.rows.map(row=>row.key),data.parts.map(part=>part.key))
      assert.deepEqual(plan.rows.map(row=>row.target),[
        fixture.currentId,fixture.visible.find(task=>task.id!==fixture.currentId).id,undefined
      ])
      const other=fixture.visible.find(task=>task.id!==fixture.currentId)
      assert.equal(plan.rows[1].expectedRevision,other.revision)
      assert.equal(plan.rows[0].expectedRevision,fixture.visible.find(task=>task.id===fixture.currentId).revision)
      assert.ok(plan.rows[1].patchRef)
      assert.ok(plan.rows[2].definitionRef)
      assert.equal(JSON.stringify(plan).includes(fixture.text),false)
    }
    assert.deepEqual(plans[0],plans[1])
    assert.equal(plans[0].rows.length,3)
  }
  const extra=route(journeyCases.A_extra)
  assert.deepEqual(extra.rows.map(row=>row.decision),['NEW_TASK','NEW_TASK'])
  assert.deepEqual(extra.rows.map(row=>row.definitionRef),['repair','print'])
  assert.equal(extra.kind,'MULTI_TASK')
})

test('D03 completed training target is READ_ONLY while editable target previews and follow derives',()=>{
  const completed=route(journeyCases.C)
  assert.deepEqual(completed.rows.map(row=>row.decision),['PASS_THROUGH','READ_ONLY','NEW_TASK'])
  assert.equal(completed.rows[1].target,'training')
  assert.equal(completed.rows[1].expectedRevision,9)
  const editable=route(journeyCases.C_editable)
  assert.deepEqual(editable.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.equal(editable.rows[1].patchRef,'patch.training.learningRate')
  const follow=route(journeyCases.C_follow)
  assert.deepEqual(follow.rows.map(row=>row.decision),['PASS_THROUGH','FOLLOW_CARD'])
  assert.equal(follow.rows[1].target,'training')
  assert.equal(follow.rows[1].expectedRevision,9)
  assert.equal(follow.rows[1].definitionRef,'training')
  // Explicit follow without allowed opt or unpublished definition clarifies.
  const noFollow=simple({
    text:'abc',
    parts:[part('p',[0,3],'follow',['b'],{definitionRef:'print'})],
    visible:[{id:'b',revision:1,phase:'completed',allowedOps:['read']}]
  })
  assert.equal(noFollow.rows[0].decision,'CLARIFY')
  const unpublished=simple({
    text:'abc',
    parts:[part('p',[0,3],'follow',['b'],{definitionRef:'missing'})]
  })
  assert.equal(unpublished.rows[0].decision,'CLARIFY')
})

test('D03 covers all eleven decisions and preserves single/multi kind',()=>{
  const single=(op,ids,extra)=>{const plan=simple({text:'abc',parts:[part('p',[0,3],op,ids,extra)],currentId:'a'});return plan}
  assert.equal(single('answer',[]).rows[0].decision,'DIRECT_ANSWER')
  assert.equal(single('continue',['a']).rows[0].decision,'PASS_THROUGH')
  const other=simple({
    text:'abc',parts:[part('p',[0,3],'continue',['c'])],currentId:'a',
    visible:[
      {id:'a',revision:1,phase:'active',allowedOps:['continue']},
      {id:'c',revision:3,phase:'active',allowedOps:['continue']}
    ]
  })
  assert.equal(other.rows[0].decision,'EXISTING_TASK')
  assert.equal(other.rows[0].target,'c')
  assert.equal(single('resume',['a']).rows[0].decision,'EXISTING_TASK')
  assert.equal(single('update',['a'],{patchRef:'patch-1'}).rows[0].decision,'UPDATE_EXISTING')
  assert.equal(single('update',['a']).rows[0].decision,'UPDATE_EXISTING')
  assert.equal(single('read',['a']).rows[0].decision,'READ_ONLY')
  assert.equal(single('new',[],{definitionRef:'print'}).rows[0].decision,'NEW_TASK')
  assert.equal(single('follow',['a'],{definitionRef:'print'}).rows[0].decision,'FOLLOW_CARD')
  assert.equal(single('relation',['a'],{patchRef:'rel-1'}).rows[0].decision,'UPDATE_RELATION')
  assert.equal(single('replan',['a'],{patchRef:'plan-1'}).rows[0].decision,'REPLAN_DAG')
  const multi=simple({text:'abcdef',parts:[
    part('p1',[0,3],'continue',['a']),
    part('p2',[3,6],'new',[],{definitionRef:'print'})
  ],currentId:'a'})
  assert.equal(multi.kind,'MULTI_TASK')
  assert.deepEqual(multi.rows.map(row=>row.decision),['PASS_THROUGH','NEW_TASK'])
  const singlePlan=simple({text:'abc',parts:[part('p',[0,3],'continue',['a'])],currentId:'a'})
  assert.equal(singlePlan.kind,'PASS_THROUGH')
  assert.equal(singlePlan.rows.length,1)
  assert.equal(single('unknown',[]).rows[0].decision,'CLARIFY')
})

test('D03 N01/N02/N10 ambiguity, missing target, hidden target and denied ops clarify without leaking',()=>{
  const noTarget=simple({text:'abc',parts:[part('p',[0,3],'update',[])]})
  assert.equal(noTarget.rows[0].decision,'CLARIFY')
  assert.equal(noTarget.rows[0].target,undefined)
  const noTargetRead=simple({text:'abc',parts:[part('p',[0,3],'read',[])]})
  assert.equal(noTargetRead.rows[0].decision,'CLARIFY')
  const ambiguous=planRoutes({
    v:1,messageId:'m-amb',origin:'router-chat',text:'改到十点。',
    currentId:'ride-a',
    visible:AMBIGUOUS_VISIBLE,
    definitions:journeyCases.A.definitions,
    parts:[{key:'p',span:[0,5],op:'update',ids:['ride-a','ride-b'],evidenceRefs:['rule:test']}]
  })
  assert.equal(ambiguous.rows[0].decision,'CLARIFY')
  assert.equal(ambiguous.rows[0].target,undefined)
  const hidden=simple({text:'abc',parts:[part('p',[0,3],'update',['hidden-task'])]})
  assert.equal(hidden.rows[0].decision,'CLARIFY')
  assert.equal(JSON.stringify(hidden).includes('hidden-task'),false)
  const mixed=simple({text:'abc',parts:[part('p',[0,3],'update',['a','hidden-task'])]})
  assert.equal(mixed.rows[0].decision,'CLARIFY')
  assert.equal(JSON.stringify(mixed).includes('hidden-task'),false)
  assert.equal(JSON.stringify(mixed).includes('"a"'),false)
  const denied=simple({
    text:'abc',parts:[part('p',[0,3],'update',['a'])],
    visible:[{id:'a',revision:1,phase:'active',allowedOps:['read']}]
  })
  assert.equal(denied.rows[0].decision,'CLARIFY')
  assert.equal(denied.rows[0].target,undefined)
  const counterexample=route(journeyCases.A)
  assert.equal(counterexample.rows.every(row=>row.decision!=='UPDATE_EXISTING'||row.target==='ride'),true)
})

test('D03 N10 negative adapter evidence and hidden current context stay CLARIFY',()=>{
  const text='查询机场接送去向。'
  const parts=segmentMessage({
    v:1,messageId:'m-neg',origin:'router-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules
  })
  const plan=planRoutes({
    v:1,messageId:'m-neg',origin:'router-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,parts
  })
  assert.equal(plan.rows[0].decision,'CLARIFY')
  assert.equal(plan.rows[0].target,undefined)
  assert.equal(JSON.stringify(plan).includes('ride'),false)
  const hiddenCurrent=simple({
    text:'abc',parts:[part('p',[0,3],'continue',[])],currentId:'not-visible'
  })
  assert.equal(hiddenCurrent.rows[0].decision,'CLARIFY')
  const incompatibleCurrent=simple({
    text:'abc',parts:[part('p',[0,3],'update',[])],currentId:'a',
    visible:[{id:'a',revision:1,phase:'active',allowedOps:['read']}]
  })
  assert.equal(incompatibleCurrent.rows[0].decision,'CLARIFY')
})

test('D03 N06/N18 terminal tasks refuse every original write and allow read/follow only',()=>{
  for(const phase of ['completed','cancelled']){
    const visible=[
      {id:'t',revision:7,phase,allowedOps:['read','follow']},
      {id:'active',revision:1,phase:'active',allowedOps:['continue','update','read']}
    ]
    for(const op of ['update','relation','replan','continue','resume']){
      const plan=simple({text:'abc',visible,currentId:'active',
        parts:[part('p',[0,3],op,['t'],op==='update'?{patchRef:'p'}: {})]})
      assert.equal(plan.rows[0].decision,'READ_ONLY',phase+' '+op)
      assert.equal(plan.rows[0].target,'t')
      assert.equal(plan.rows[0].expectedRevision,7)
      assert.equal(plan.rows[0].patchRef,undefined)
    }
    const read=simple({text:'abc',visible,parts:[part('p',[0,3],'read',['t'])]})
    assert.equal(read.rows[0].decision,'READ_ONLY')
    const follow=simple({text:'abc',visible,parts:[part('p',[0,3],'follow',['t'],{definitionRef:'print'})]})
    assert.equal(follow.rows[0].decision,'FOLLOW_CARD')
    assert.equal(follow.rows[0].target,'t')
    assert.equal(follow.rows[0].definitionRef,'print')
    const unknown=simple({text:'abc',visible,parts:[part('p',[0,3],'unknown',['t'])]})
    assert.equal(unknown.rows[0].decision,'CLARIFY')
    assert.equal(unknown.rows[0].target,undefined)
  }
  // Terminal write priority wins even if allowedOps omits the write op and the
  // target is inferred from the compatible current page.
  const inferred=simple({
    text:'abc',parts:[part('p',[0,3],'update',[])],currentId:'done',
    visible:[{id:'done',revision:4,phase:'completed',allowedOps:['read']}]
  })
  assert.equal(inferred.rows[0].decision,'READ_ONLY')
  assert.equal(inferred.rows[0].target,'done')
})

test('D03 N07 existing task keeps its original ID; current continuation uses PASS_THROUGH',()=>{
  const visible=[
    {id:'current',revision:1,phase:'active',allowedOps:['continue']},
    {id:'other',revision:9,phase:'active',allowedOps:['continue']}
  ]
  const plan=simple({text:'abc',visible,currentId:'current',parts:[
    part('a',[0,1],'continue',['current']),
    part('b',[1,3],'continue',['other'])
  ]})
  assert.equal(plan.kind,'MULTI_TASK')
  assert.deepEqual(plan.rows.map(row=>[row.decision,row.target]),[
    ['PASS_THROUGH','current'],['EXISTING_TASK','other']
  ])
  const implicit=simple({text:'abc',visible,currentId:'current',parts:[part('a',[0,3],'continue',[])]})
  assert.equal(implicit.rows[0].decision,'PASS_THROUGH')
  assert.equal(implicit.rows[0].target,'current')
})

test('D03 N17 relation edits and DAG replans remain previews and cycle validation rejects',()=>{
  const relation=simple({text:'abc',parts:[
    part('rel',[0,1],'relation',['a'],{patchRef:'patch-relation'}),
    part('replan',[1,3],'replan',['a'],{patchRef:'patch-replan'})
  ]})
  assert.deepEqual(relation.rows.map(row=>row.decision),['UPDATE_RELATION','REPLAN_DAG'])
  assert.deepEqual(relation.rows.map(row=>row.patchRef),['patch-relation','patch-replan'])
  assert.equal(relation.rows.every(row=>row.target==='a'&&row.expectedRevision===2),true)
  const base={schema:'graph.v1',ref:{host:'de',scope:'city',graphId:'g',revision:'1'},
    sourceDigest:'digest',nodes:[
      {id:'x',label:'x',ports:[]},{id:'y',label:'y',ports:[]}
    ],edges:[]}
  assert.throws(()=>applyChanges(base,[
    {op:'addEdge',value:{id:'xy',kind:'control',from:{node:'x'},to:{node:'y'}}},
    {op:'addEdge',value:{id:'yx',kind:'control',from:{node:'y'},to:{node:'x'}}}
  ]),{code:'CYCLE'})
  const acyclic=applyChanges(base,[
    {op:'addEdge',value:{id:'xy',kind:'control',from:{node:'x'},to:{node:'y'}}}
  ])
  assert.equal(validateDag(acyclic).valid,true)
})

test('D03 N11/N12 structural coverage, action parts and malformed input codes',()=>{
  const invalid=[
    [()=>simple({text:'abc',parts:[part('p',[0,2],'unknown',[])]}),'SEGMENT'],
    [()=>simple({text:'abc',parts:[part('p',[0,4],'unknown',[])]}),'SEGMENT'],
    [()=>simple({text:'abc',parts:[part('p',[0,2],'unknown',[]),part('q',[1,3],'unknown',[])]}),'SEGMENT'],
    [()=>simple({text:'abc',parts:[part('p',[0,3],'unknown',[]),part('p',[3,3],'unknown',[])]}),'SEGMENT'],
    [()=>simple({text:'abc',parts:[part('p',[0,3],'unknown',[]),part('p',[0,3],'unknown',[])]}),'SEGMENT'],
    [()=>simple({text:'abc',parts:[{key:'a',span:[0,3],op:'update',ids:[],evidenceRefs:[],actionRef:'x'}]}),'SEGMENT'],
    [()=>simple({text:'abc',parts:[{key:'a',span:[0,3],op:'unknown',ids:[],evidenceRefs:[],actionRef:'x'}]}),'SEGMENT'],
    [()=>simple({text:'abc',parts:[
      {key:'a',actionRef:'x',op:'update',ids:['a'],evidenceRefs:[]},
      {key:'b',actionRef:'x',op:'update',ids:['a'],evidenceRefs:[]}
    ]}),'SEGMENT'],
    [()=>simple({text:'',parts:[]}),'SHAPE']
  ]
  for(const [fn,code] of invalid)assert.throws(fn,{code})
  // Surrogate pair boundary cannot be split even when indices are numeric.
  const text='😀abc'
  assert.throws(()=>simple({text,parts:[part('p',[1,5],'unknown',[])]}),{code:'SEGMENT'})
  const validUnicode=simple({text,parts:[part('p',[0,5],'unknown',[])]})
  assert.equal(validUnicode.rows[0].decision,'CLARIFY')
  // Action parts do not occupy text coverage and stay ordered with text rows.
  const action=part('act',undefined,'update',['a'],{actionRef:'action-1'})
  delete action.span
  const withAction=simple({text:'abc',parts:[action,part('txt',[0,3],'new',[],{definitionRef:'print'})]})
  assert.equal(withAction.kind,'MULTI_TASK')
  assert.deepEqual(withAction.rows.map(row=>[row.key,row.decision]),[
    ['act','UPDATE_EXISTING'],['txt','NEW_TASK']
  ])
  const actionOnly=simple({text:'',parts:[action]})
  assert.equal(actionOnly.kind,'UPDATE_EXISTING')
  assert.throws(()=>simple({text:'',parts:[part('p',undefined,'unknown',[])]}),{code:'SEGMENT'})
})

test('D03 input shape and limits throw coded errors without mutating input',()=>{
  const input={
    v:1,messageId:'m',origin:'router-chat',text:'abc',currentId:'a',
    visible:[{id:'a',revision:1,phase:'active',allowedOps:['continue','read']}],
    definitions:['print'],
    parts:[part('p',[0,3],'continue',['a'])]
  }
  const frozen=structuredClone(input)
  const plan=planRoutes(input)
  assert.deepEqual(input,frozen)
  assert.equal(plan.rows[0].decision,'PASS_THROUGH')
  assert.deepEqual(planRoutes(input),plan)
  for(const bad of [
    null,{}, {...input,v:2},{...input,messageId:''},{...input,origin:''},
    {...input,text:42},{...input,currentId:''},{...input,visible:null},
    {...input,definitions:[1]},{...input,parts:[]},{...input,parts:[null]},
    {...input,visible:[{id:'a',revision:-1,phase:'active',allowedOps:[]}]},
    {...input,visible:[{id:'a',revision:1,phase:'bogus',allowedOps:[]}]},
    {...input,visible:[{id:'a',revision:1,phase:'active',allowedOps:'continue'}]},
    {...input,definitions:['print','print']},
    {...input,parts:[{key:'p',span:[0,3],op:'continue',ids:['a']}]},
    {...input,parts:[{key:'p',span:[0,3],op:'bogus',ids:['a'],evidenceRefs:[]}]}
  ])assert.throws(()=>planRoutes(bad),{code:'SHAPE'})
  assert.throws(()=>planRoutes({...input,text:'字'.repeat(65537)}),{code:'LIMIT'})
  assert.throws(()=>planRoutes({...input,parts:Array.from({length:65},(_,i)=>part('p'+i,[0,3],'unknown',[]))}),{code:'LIMIT'})
  assert.throws(()=>planRoutes({...input,visible:Array.from({length:501},(_,i)=>({
    id:'v'+i,revision:1,phase:'active',allowedOps:[]
  }))}),{code:'LIMIT'})
  assert.throws(()=>planRoutes({...input,definitions:Array.from({length:501},(_,i)=>'d'+i)}),{code:'LIMIT'})
  assert.ok(T0>0)
})
