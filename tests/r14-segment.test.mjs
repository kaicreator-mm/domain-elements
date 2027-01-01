import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  segmentMessage,assertCoverage,fillUnknown,matchRules
} from '../examples/r14/segment.mjs'
import {
  T0,HOUR,DOMAINS,journeyCases,AMBIGUOUS_VISIBLE
} from '../examples/r14/fixtures.mjs'

function segment(fixture,{rules=DOMAINS[fixture.domain].rules,...extra}={}){
  return segmentMessage({
    v:1,messageId:'m-'+fixture.name,origin:'router-chat',text:fixture.text,
    currentId:fixture.currentId,visible:fixture.visible,definitions:fixture.definitions,
    rules,...extra
  })
}
const slice=(text,part)=>text.slice(part.span[0],part.span[1])

test('D02 segments the three-domain original text without lookup tables',()=>{
  for(const name of ['A','B','C']){
    const fixture=journeyCases[name]
    const parts=segment(fixture)
    assert.deepEqual(parts.map(part=>slice(fixture.text,part)),fixture.spans,name)
    assert.equal(parts.length,3,name)
    assert.deepEqual(parts.map(part=>part.op),['continue','update','new'])
    assert.equal(parts[0].ids[0],fixture.currentId)
    assert.ok(parts[1].ids.length===1)
    assert.equal(parts[2].definitionRef,{A:'print',B:'regression',C:'vocabulary'}[name],name)
    for(const part of parts)assert.ok(part.key.startsWith('m-'+name+':seg:'))
  }
  const a=segment(journeyCases.A)
  assert.deepEqual(a.map(part=>part.ids), [['plan'],['ride'],[]])
  assert.equal(a[2].definitionRef,'print')
  const b=segment(journeyCases.B)
  assert.deepEqual(b.map(part=>part.ids),[['review'],['build'],[]])
  assert.equal(b[2].definitionRef,'regression')
  const c=segment(journeyCases.C)
  assert.deepEqual(c.map(part=>part.ids),[['evaluation'],['training'],[]])
  assert.equal(c[1].ids[0],'training')
  assert.equal(c[2].definitionRef,'vocabulary')
})

test('D02 extra vehicle clause does not swallow the printing intent',()=>{
  const fixture=journeyCases.A_extra
  const parts=segment(fixture)
  assert.equal(parts.length,2)
  assert.deepEqual(parts.map(part=>slice(fixture.text,part)),fixture.spans)
  assert.deepEqual(parts.map(part=>part.definitionRef),['repair','print'])
  // The same text without punctuation between the two intents still splits at
  // the connector because both sides have independent rule evidence.
  const squeezed='车辆故障需要检修同时打印材料。'
  const split=segmentMessage({
    v:1,messageId:'m-squeezed',origin:'router-chat',text:squeezed,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules
  })
  assert.equal(split.length,2)
  assert.equal(split[0].op,'new')
  assert.equal(split[0].definitionRef,'repair')
  assert.equal(split[1].definitionRef,'print')
  assert.equal(split.map(part=>slice(squeezed,part)).join(''),squeezed)
  assert.deepEqual(split.map(part=>slice(squeezed,part)),['车辆故障需要检修','同时打印材料。'])
})

test('D02 rewritten order and unknown fragments keep independent decisions',()=>{
  const fixture=journeyCases.A
  const rewritten='再帮我打印两份材料。把昨天的机场接送改到十点。这个套餐多少流量？'
  const parts=segmentMessage({
    v:1,messageId:'m-order',origin:'router-chat',text:rewritten,currentId:'plan',
    visible:fixture.visible,definitions:fixture.definitions,rules:DOMAINS.city.rules
  })
  assert.deepEqual(parts.map(part=>part.op),['new','update','continue'])
  assert.deepEqual(parts.map(part=>part.definitionRef??part.ids[0]),['print','ride','plan'])
  assert.equal(parts.map(part=>slice(rewritten,part)).join(''),rewritten)
  const mixed='打印一份材料。随便聊聊天气。把机场接送改到十点。'
  const withUnknown=segmentMessage({
    v:1,messageId:'m-unknown',origin:'router-chat',text:mixed,currentId:'plan',
    visible:fixture.visible,definitions:fixture.definitions,rules:DOMAINS.city.rules
  })
  assert.equal(withUnknown.length,3)
  assert.deepEqual(withUnknown.map(part=>part.op),['new','unknown','update'])
  assert.deepEqual(withUnknown.map(part=>slice(mixed,part)),['打印一份材料。','随便聊聊天气。','把机场接送改到十点。'])
  const noPunct='随便聊聊天气另外打印一份材料。'
  const prefix=segmentMessage({
    v:1,messageId:'m-prefix',origin:'router-chat',text:noPunct,currentId:'plan',
    visible:fixture.visible,definitions:fixture.definitions,rules:DOMAINS.city.rules
  })
  assert.deepEqual(prefix.map(part=>part.op),['unknown','new'])
  assert.equal(prefix.map(part=>slice(noPunct,part)).join(''),noPunct)
})

test('D02 historical reference, explicit follow and cross-task adjustment',()=>{
  const c=segment(journeyCases.C)
  assert.equal(c[1].op,'update')
  assert.deepEqual(c[1].ids,['training'])
  const follow=segment(journeyCases.C_follow)
  assert.equal(follow[0].op,'continue')
  assert.equal(follow[1].op,'follow')
  assert.deepEqual(follow[1].ids,['training'])
  assert.equal(follow[1].definitionRef,'training')
  const editable=segment(journeyCases.C_editable)
  assert.deepEqual(editable[1].ids,['training'])
  // Current task helps only when it is visible in the authorized context.
  const hiddenCurrent=segmentMessage({
    v:1,messageId:'m-hidden',origin:'router-chat',text:'继续当前审核，',currentId:'missing',
    visible:DOMAINS.software.tasks,definitions:journeyCases.B.definitions,rules:DOMAINS.software.rules
  })
  assert.deepEqual(hiddenCurrent[0].ids,[])
  assert.equal(hiddenCurrent[0].op,'continue')
  // Ambiguous same-kind targets are all returned as a matching set.
  const ambiguous=segmentMessage({
    v:1,messageId:'m-amb',origin:'router-chat',text:'把机场接送改到十点。',currentId:'ride-a',
    visible:AMBIGUOUS_VISIBLE,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules
  })
  assert.deepEqual(ambiguous[0].ids,['ride-a','ride-b'])
})

test('D02 negative examples and semantic counterexamples stay unknown',()=>{
  const text='查询机场接送去向。'
  const parts=segmentMessage({
    v:1,messageId:'m-neg',origin:'router-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules
  })
  assert.equal(parts.length,1)
  assert.equal(parts[0].op,'unknown')
  assert.deepEqual(parts[0].ids,[])
  assert.deepEqual(parts[0].evidenceRefs,[])
  const rules=structuredClone(DOMAINS.city.rules)
  const print=rules.find(rule=>rule.id==='city.print.new')
  print.positiveExamples=['这个套餐多少流量？']
  assert.throws(()=>segmentMessage({
    v:1,messageId:'m-ex',origin:'router-chat',text:'打印材料。',currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules
  }),{code:'SHAPE'})
})

test('D02 rule injection is domain-agnostic and not hardcoded in the adapter',()=>{
  const source=readFileSync(new URL('../examples/r14/segment.mjs',import.meta.url),'utf8')
  for(const word of ['机场接送','打印','审核','学习率','词表','车辆故障','套餐'])
    assert.ok(!source.includes(word),'adapter must not embed domain word '+word)
  const rules=[
    {id:'clinic.visit.reschedule',terms:['复诊'],requiredTerms:['复诊','改期'],negativeTerms:['取消复诊'],
      op:'update',target:{mode:'taskKind',kind:'visit'},patchRef:'patch.clinic.date',
      positiveExamples:['把复诊改期到周五。'],negativeExamples:['取消复诊。']},
    {id:'clinic.lab.new',terms:['化验'],negativeTerms:['取消化验','化验结果'],op:'new',definitionRef:'lab',
      target:{mode:'definition',definitionRef:'lab'},
      positiveExamples:['再约一次化验。'],negativeExamples:['化验结果在哪。']}
  ]
  const visible=[{id:'visit-1',revision:4,phase:'active',allowedOps:['update','read'],kind:'visit'}]
  const parts=segmentMessage({
    v:1,messageId:'m-clinic',origin:'router-chat',text:'把复诊改期到周五。再约一次化验。',
    visible,definitions:['lab'],rules
  })
  assert.deepEqual(parts.map(part=>part.op),['update','new'])
  assert.deepEqual(parts[0].ids,['visit-1'])
  assert.equal(parts[1].definitionRef,'lab')
  assert.equal(matchRules('把复诊改期到周五。',rules).match.rule.id,'clinic.visit.reschedule')
})

test('D02 UTF-16 offsets cover surrogate pairs without splitting them',()=>{
  const text='😀打印两份材料。'
  const parts=segmentMessage({
    v:1,messageId:'m-unicode',origin:'router-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules
  })
  assert.equal(parts.length,1)
  assert.deepEqual(parts[0].span,[0,text.length])
  assert.equal(text.length,9)
  assert.equal(slice(text,parts[0]),text)
  assert.throws(()=>assertCoverage(text,[{key:'k',span:[1,9],op:'new',ids:[]}]),{code:'SEGMENT'})
  assert.throws(()=>assertCoverage(text,[{key:'k',span:[0,8],op:'new',ids:[]}]),{code:'SEGMENT'})
})

test('D02 structural coverage rejects gaps, overlaps, disorder, duplicate keys and bad actions',()=>{
  const text='甲乙丙丁'
  const good=[
    {key:'a',span:[0,2],op:'unknown',ids:[]},
    {key:'b',span:[2,4],op:'unknown',ids:[]}
  ]
  assert.doesNotThrow(()=>assertCoverage(text,good))
  for(const [parts,code] of [
    [[{key:'a',span:[0,1],op:'unknown',ids:[]}],'SEGMENT'],
    [[{key:'a',span:[0,3],op:'unknown',ids:[]},{key:'b',span:[2,4],op:'unknown',ids:[]}],'SEGMENT'],
    [[{key:'b',span:[2,4],op:'unknown',ids:[]},{key:'a',span:[0,2],op:'unknown',ids:[]}],'SEGMENT'],
    [[good[0],{...good[0]}],'SEGMENT'],
    [[{key:'a',span:[0,4],op:'update',ids:[],actionRef:'x'}],'SEGMENT'],
    [[{key:'a',span:[0,4],op:'unknown',ids:[],actionRef:'x'}],'SEGMENT'],
    [[{key:'a',actionRef:'x',op:'update',ids:[]},{key:'b',actionRef:'x',op:'update',ids:[]}],'SEGMENT'],
    [[{key:'a',span:[0,4],op:'bogus',ids:[]}],'SEGMENT'],
    [[{key:'a',span:[0,4],op:'update',ids:['x','x']}],'SEGMENT']
  ])assert.throws(()=>assertCoverage(text,parts),{code},JSON.stringify(parts))
  assert.throws(()=>assertCoverage('x'.repeat(65537),[]),{code:'LIMIT'})
  assert.throws(()=>assertCoverage(text,Array.from({length:65},(_,i)=>({
    key:String(i),span:[0,4],op:'unknown',ids:[]
  }))),{code:'LIMIT'})
})

test('D02 fillUnknown only fills gaps and rejects structural corruption',()=>{
  const text='abcdefgh'
  const parts=[
    {key:'p1',span:[0,2],op:'new',ids:[],definitionRef:'print'},
    {key:'p2',span:[5,8],op:'unknown',ids:[]}
  ]
  const filled=fillUnknown(text,parts,'m-fill')
  assert.deepEqual(filled.map(part=>part.span),[[0,2],[2,5],[5,8]])
  assert.equal(filled[1].op,'unknown')
  assert.equal(filled[1].key,'m-fill:gap:2-5')
  assert.deepEqual(filled.map(part=>part.span).reduce((ok,[s,e],i,all)=>ok&&(i===0?s===0:s===all[i-1][1])&&e>s,true),true)
  const withAction=fillUnknown(text,[{key:'a',actionRef:'act-1',op:'update',ids:[]},...parts],'m-fill2')
  assert.equal(withAction[0].actionRef,'act-1')
  assert.equal(withAction.filter(part=>part.span).length,3)
  assert.throws(()=>fillUnknown(text,[
    {key:'x',span:[0,4],op:'unknown',ids:[]},{key:'y',span:[3,8],op:'unknown',ids:[]}
  ],'m'),{code:'SEGMENT'})
  assert.throws(()=>fillUnknown(text,[
    {key:'x',span:[0,4],op:'unknown',ids:[]},{key:'x',span:[4,8],op:'unknown',ids:[]}
  ],'m'),{code:'SEGMENT'})
})

test('D02 structured action fast path validates binding and keeps text coverage separate',()=>{
  const text='再帮我打印两份材料。'
  const context={actor:'user-1',conversationId:'conv-1',interactionId:'i-1',now:T0}
  const base={
    actionRef:'act-1',actor:'user-1',conversationId:'conv-1',interactionId:'i-1',
    op:'update',ids:['ride'],expectedRevision:5,expiresAt:T0+HOUR,
    allowedOps:['update'],patchRef:'patch.action.ride'
  }
  const input={
    v:1,messageId:'m-action',origin:'task-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules,
    context,actions:[base]
  }
  const parts=segmentMessage(input)
  assert.equal(parts.length,2)
  assert.equal(parts[0].actionRef,'act-1')
  assert.equal(parts[0].span,undefined)
  assert.equal(parts[0].op,'update')
  assert.deepEqual(parts[0].ids,['ride'])
  assert.deepEqual(parts[1].span,[0,text.length])
  assert.equal(parts[1].definitionRef,'print')
  // Action-only card submit needs no free text.
  const only=segmentMessage({...input,text:'',messageId:'m-action-only'})
  assert.equal(only.length,1)
  assert.equal(only[0].actionRef,'act-1')
  // Invalid actor, conversation, interaction, expiry, revision, scope and hidden target.
  const invalid=[
    {...base,actor:'user-2'},
    {...base,conversationId:'conv-2'},
    {...base,interactionId:'i-2'},
    {...base,expiresAt:T0},
    {...base,expiresAt:T0-1},
    {...base,expectedRevision:4},
    {...base,allowedOps:['read']},
    {...base,allowedOps:'update'},
    {...base,ids:['hidden-task']},
    {...base,ids:['ride','hidden-task']},
    {...base,op:'unknown'},
    {...base,actionRef:''},
    {...base,expectedRevision:undefined,ids:['hidden-task']}
  ]
  for(const action of invalid){
    assert.throws(()=>segmentMessage({...input,actions:[action]}),{code:'ACTION'},JSON.stringify(action))
  }
  assert.throws(()=>segmentMessage({
    ...input,actions:[base,{...base,ids:['plan'],expectedRevision:3,patchRef:'patch.plan'}]
  }),{code:'ACTION'})
  assert.throws(()=>segmentMessage({...input,context:{...context,now:undefined}}),{code:'ACTION'})
})

test('D02 model unavailable, truncated or rejecting degrades deterministically to rules',()=>{
  const fixture=journeyCases.B
  const base={
    v:1,messageId:'m-model',origin:'router-chat',text:fixture.text,
    currentId:fixture.currentId,visible:fixture.visible,definitions:fixture.definitions,
    rules:DOMAINS.software.rules
  }
  const expected=segmentMessage(base)
  let calls=0
  const unavailable=segmentMessage({...base,
    model:{available:false,propose(){calls++;throw Error('must not call')}}})
  assert.equal(calls,0)
  assert.deepEqual(unavailable,expected)
  assert.deepEqual(segmentMessage({...base,model:()=>{throw Error('offline')}}),expected)
  assert.deepEqual(segmentMessage({...base,model:()=>({truncated:true,parts:[]})}),expected)
  const truncated=segmentMessage({...base,model:()=>({parts:[
    {span:[0,7],op:'continue',ids:['review']}
  ]})})
  assert.deepEqual(truncated,expected)
  const rejecting=segmentMessage({...base,model:{available:true,propose(){return null}}})
  assert.deepEqual(rejecting,expected)
  const asyncModel=segmentMessage({...base,model:async()=>[]})
  assert.deepEqual(asyncModel,expected)
})

test('D02 model candidates are only accepted after rule evidence and target checks',()=>{
  const fixture=journeyCases.A
  const base={
    v:1,messageId:'m-candidate',origin:'router-chat',text:fixture.text,
    currentId:fixture.currentId,visible:fixture.visible,definitions:fixture.definitions,
    rules:DOMAINS.city.rules
  }
  const valid=segment(fixture,{messageId:'m-candidate',model:()=>({parts:[
    {span:[0,9],op:'continue',ids:['plan']},
    {span:[9,26],op:'update',ids:['ride']},
    {span:[26,36],op:'new',ids:[],definitionRef:'print'}
  ]})})
  const rules=segment(fixture)
  assert.deepEqual(valid.map(part=>part.op),rules.map(part=>part.op))
  assert.deepEqual(valid.map(part=>part.ids),rules.map(part=>part.ids))
  assert.deepEqual(valid.map(part=>part.definitionRef),rules.map(part=>part.definitionRef))
  // False evidence claim: op does not match the rules for that text.
  const falseOp=segment(fixture,{messageId:'m-candidate',model:()=>({parts:[
    {span:[0,9],op:'update',ids:['plan']},
    {span:[9,26],op:'update',ids:['ride']},
    {span:[26,36],op:'new',ids:[],definitionRef:'print'}
  ]})})
  assert.equal(falseOp[0].op,'unknown')
  assert.deepEqual(falseOp[0].ids,[])
  // Claimed unauthorized ID cannot become a unique hit or leak a target.
  const falseId=segment(fixture,{messageId:'m-candidate',model:()=>({parts:[
    {span:[0,9],op:'continue',ids:['hidden-task']},
    {span:[9,26],op:'update',ids:['ride']},
    {span:[26,36],op:'new',ids:[],definitionRef:'print'}
  ]})})
  assert.equal(falseId[0].op,'unknown')
  assert.deepEqual(falseId[0].ids,[])
  assert.equal(falseId[0].target,undefined)
  // Definition swapped by the model is rejected for that segment.
  const falseDef=segment(fixture,{messageId:'m-candidate',model:()=>({parts:[
    {span:[0,9],op:'continue',ids:['plan']},
    {span:[9,26],op:'update',ids:['ride']},
    {span:[26,36],op:'new',ids:[],definitionRef:'repair'}
  ]})})
  assert.equal(falseDef[2].op,'unknown')
  assert.equal(falseDef[2].definitionRef,undefined)
  // Model cannot synthesize a structured action or invoke host tools.
  let invoked=false
  const noAction=segment(fixture,{messageId:'m-candidate',model:()=>({parts:[
    {span:[0,36],op:'update',ids:['ride'],actionRef:'forged-action'}
  ]})})
  assert.deepEqual(noAction.map(part=>part.op),rules.map(part=>part.op))
  assert.ok(noAction.every(part=>part.actionRef===undefined))
  const spy={tools:0,propose(input){
    invoked=true
    assert.equal(input.v,1)
    assert.equal(input.text,fixture.text)
    assert.equal(input.rules,undefined)
    return null
  }}
  segment(fixture,{messageId:'m-spy',model:spy})
  assert.equal(invoked,true)
  assert.equal(spy.tools,0)
  assert.deepEqual(segment(fixture),segment(fixture))
})

test('D02 limits reject oversized text and malformed rules',()=>{
  const fixture=journeyCases.A
  assert.throws(()=>segmentMessage({
    v:1,messageId:'m-big',origin:'router-chat',text:'打印'.repeat(40000),
    visible:fixture.visible,definitions:fixture.definitions,rules:DOMAINS.city.rules
  }),{code:'LIMIT'})
  assert.throws(()=>segmentMessage({
    v:1,messageId:'m-bad',origin:'router-chat',text:'打印。',
    visible:fixture.visible,definitions:fixture.definitions,
    rules:Array.from({length:257},(_,i)=>({...DOMAINS.city.rules[0],id:'r'+i}))
  }),{code:'SHAPE'})
  assert.throws(()=>segmentMessage(null),{code:'SHAPE'})
  assert.throws(()=>segmentMessage({
    v:1,messageId:'m-none',origin:'router-chat',text:'',
    visible:fixture.visible,definitions:fixture.definitions,rules:DOMAINS.city.rules
  }),{code:'SEGMENT'})
})
