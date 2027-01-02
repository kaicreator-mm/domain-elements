import test from 'node:test'
import assert from 'node:assert/strict'
import {planRoutes} from '../packages/core/router.mjs'
import {segmentMessage,assertCoverage} from '../examples/r14/segment.mjs'
import {T0,HOUR,DOMAINS,journeyCases,routerInput} from '../examples/r14/fixtures.mjs'

function compile(fixture,{model,messageId='m-'+fixture.name,text=fixture.text}={}){
  const parts=segmentMessage({
    v:1,messageId,origin:'router-chat',text,currentId:fixture.currentId,
    visible:fixture.visible,definitions:fixture.definitions,
    rules:DOMAINS[fixture.domain].rules,...(model===undefined?{}:{model})
  })
  return {parts,messageId}
}
function route(fixture,options={}){
  const {parts,messageId}=compile(fixture,options)
  return planRoutes(routerInput({text:options.text??fixture.text},{
    origin:'router-chat',messageId,currentId:fixture.currentId,visible:fixture.visible,
    definitions:fixture.definitions,parts
  }))
}
function offsetsOf(fixture){
  let cursor=0
  return fixture.spans.map(piece=>{
    const span=[cursor,cursor+piece.length]
    cursor=span[1]
    return span
  })
}
function stripEvidence(parts){
  return parts.map(({evidenceRefs,...rest})=>rest)
}
function rawParts(parts){
  return parts.map(part=>({
    span:[...part.span],op:part.op,ids:[...part.ids],
    ...(part.definitionRef===undefined?{}:{definitionRef:part.definitionRef})
  }))
}
function planFrom(fixture,parts,{messageId='m-'+fixture.name,text=fixture.text}={}){
  return planRoutes(routerInput({text},{
    origin:'router-chat',messageId,currentId:fixture.currentId,
    visible:fixture.visible,definitions:fixture.definitions,parts
  }))
}
function rawRoute(domain,text,{
  currentId,visible,definitions,model,messageId='m-raw',actions,context
}={}){
  const d=DOMAINS[domain]
  const defs=definitions??d.definitions.map(item=>item.definitionId)
  const vis=visible??d.tasks
  const input={
    v:1,messageId,origin:'router-chat',text,
    ...(currentId===undefined?{}:{currentId}),
    visible:vis,definitions:defs,rules:d.rules,
    ...(model===undefined?{}:{model}),
    ...(actions===undefined?{}:{actions,context})
  }
  const parts=segmentMessage(input)
  const plan=planRoutes(routerInput({text},{
    origin:'router-chat',messageId,
    ...(currentId===undefined?{}:{currentId}),
    visible:vis,definitions:defs,parts
  }))
  return {parts,plan,input}
}

test('RED142 M01 a full-text model update cannot swallow three rule intents',()=>{
  const fixture=journeyCases.A
  const control=route(fixture)
  assert.deepEqual(control.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.deepEqual(control.rows.map(row=>row.target),['plan','ride',undefined])

  const model=({text})=>[{op:'update',span:[0,text.length]}]
  const plan=route(fixture,{model,messageId:'m-red142-m01'})
  assert.deepEqual(plan.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.deepEqual(plan.rows.map(row=>row.target),['plan','ride',undefined])
  assert.equal(plan.rows[2].definitionRef,'print')
})

test('M02 B and C_editable single-segment candidates and rewritten order keep all targets',()=>{
  const cases=[
    {
      name:'B',
      original:{decisions:['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'],
        targets:['review','build',undefined],defs:[undefined,undefined,'regression']},
      rewritten:'再创建一个浏览器回归测试任务。继续当前审核，同时修改昨天的构建配置。',
      order:{decisions:['NEW_TASK','PASS_THROUGH','UPDATE_EXISTING'],
        targets:[undefined,'review','build'],defs:['regression',undefined,undefined]}
    },
    {
      name:'C_editable',
      original:{decisions:['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'],
        targets:['evaluation','training',undefined],defs:[undefined,undefined,'vocabulary']},
      rewritten:'另外创建一个新词表验证实验。继续当前评测，把之前的训练学习率调低。',
      order:{decisions:['NEW_TASK','PASS_THROUGH','UPDATE_EXISTING'],
        targets:[undefined,'evaluation','training'],defs:['vocabulary',undefined,undefined]}
    }
  ]
  for(const item of cases){
    const fixture=journeyCases[item.name]
    const control=route(fixture,{messageId:'m-m02-single-'+item.name})
    let calls=0
    const single=route(fixture,{
      messageId:'m-m02-single-'+item.name,
      model:({text})=>{calls++;return [{op:'update',span:[0,text.length]}]}
    })
    assert.equal(calls,1,item.name)
    assert.deepEqual(single.rows,control.rows,item.name)
    assert.deepEqual(single.rows.map(row=>row.decision),item.original.decisions,item.name)
    assert.deepEqual(single.rows.map(row=>row.target),item.original.targets,item.name)
    assert.deepEqual(single.rows.map(row=>row.definitionRef),item.original.defs,item.name)

    let orderCalls=0
    const ordered=route(fixture,{
      messageId:'m-m02-order-'+item.name,text:item.rewritten,
      model:({text})=>{orderCalls++;return [{op:'update',span:[0,text.length]}]}
    })
    assert.equal(orderCalls,1,item.name)
    assert.deepEqual(ordered.rows.map(row=>row.decision),item.order.decisions,item.name)
    assert.deepEqual(ordered.rows.map(row=>row.target),item.order.targets,item.name)
    assert.deepEqual(ordered.rows.map(row=>row.definitionRef),item.order.defs,item.name)
    // Every target appears at its real textual position, in order.
    const orderCheck=route(fixture,{messageId:'m-m02-order-'+item.name,text:item.rewritten})
    assert.deepEqual(ordered.rows,orderCheck.rows,item.name)
    const slices=ordered.rows.map(row=>{
      const partIndex=orderCheck.rows.findIndex(other=>other.key===row.key)
      return {row,index:partIndex}
    })
    const orderedTargets=slices.filter(({row})=>row.target!==undefined).map(({row})=>row.target)
    assert.deepEqual(orderedTargets,item.order.targets.filter(value=>value!==undefined),item.name)
  }
})

test('M03 merged adjacent segments and equal-count moved boundaries fall back to rule spans',()=>{
  const fixture=journeyCases.A
  const spans=offsetsOf(fixture)
  assert.equal(fixture.spans.join(''),fixture.text)
  const control=compile(fixture,{messageId:'m-m03-control'})
  assert.deepEqual(control.parts.map(part=>part.span),spans)
  assert.deepEqual(control.parts.map(part=>part.op),['continue','update','new'])

  const merged=compile(fixture,{
    messageId:'m-m03-merged',
    model:()=>({parts:[
      {span:[spans[0][0],spans[1][1]],op:'update',ids:['ride']},
      {span:spans[2],op:'new',ids:[],definitionRef:'print'}
    ]})
  })
  assert.deepEqual(merged.parts.map(part=>part.span),spans)
  assert.deepEqual(merged.parts.map(part=>part.op),['continue','update','new'])
  assert.deepEqual(merged.parts.map(part=>part.ids),[['plan'],['ride'],[]])
  assert.equal(merged.parts[2].definitionRef,'print')

  const ops=['continue','update','new'],ids=[['plan'],['ride'],[]]
  for(const shifted of [
    [[0,spans[0][1]+1],[spans[0][1]+1,spans[1][1]],spans[2]],
    [[0,spans[0][1]-1],[spans[0][1]-1,spans[1][1]],spans[2]]
  ]){
    const moved=compile(fixture,{
      messageId:'m-m03-moved',
      model:()=>({parts:shifted.map((span,index)=>({
        span,op:ops[index],ids:ids[index],
        ...(index===2?{definitionRef:'print'}:{})
      }))})
    })
    assert.deepEqual(moved.parts.map(part=>part.span),spans,JSON.stringify(shifted))
    assert.deepEqual(moved.parts.map(part=>part.op),ops,JSON.stringify(shifted))
    assert.deepEqual(moved.parts.map(part=>part.ids),ids,JSON.stringify(shifted))
  }

  const extra=journeyCases.A_extra
  const extraSpans=offsetsOf(extra)
  const extraControl=compile(extra,{messageId:'m-m03-extra-control'})
  assert.deepEqual(extraControl.parts.map(part=>part.definitionRef),['repair','print'])
  const extraModel=compile(extra,{
    messageId:'m-m03-extra',
    model:({text})=>[{op:'new',span:[0,text.length],ids:[],definitionRef:'repair'}]
  })
  assert.deepEqual(extraModel.parts.map(part=>part.span),extraSpans)
  assert.deepEqual(extraModel.parts.map(part=>part.definitionRef),['repair','print'])

  const squeezed='车辆故障需要检修同时打印材料。'
  const squeezedControl=rawRoute('city',squeezed,{currentId:'plan',messageId:'m-m03-sq-control'})
  assert.deepEqual(squeezedControl.parts.map(part=>part.definitionRef),['repair','print'])
  const squeezedModel=rawRoute('city',squeezed,{
    currentId:'plan',messageId:'m-m03-sq',
    model:({text})=>[{op:'new',span:[0,text.length],ids:[],definitionRef:'repair'}]
  })
  assert.deepEqual(squeezedModel.parts.map(part=>part.span),squeezedControl.parts.map(part=>part.span))
  assert.deepEqual(squeezedModel.parts.map(part=>part.definitionRef),['repair','print'])
})

test('M04 unknown between known intents survives and each conflict isolates only its segment',()=>{
  const mixed='打印一份材料。随便聊聊天气。把机场接送改到十点。'
  const base=rawRoute('city',mixed,{currentId:'plan',messageId:'m-m04-mixed-base'})
  const spans=base.parts.map(part=>part.span)
  assert.deepEqual(base.parts.map(part=>part.op),['new','unknown','update'])

  const legal=rawRoute('city',mixed,{
    currentId:'plan',messageId:'m-m04-mixed-legal',
    model:()=>({parts:[
      {span:spans[0],op:'new',ids:[],definitionRef:'print'},
      {span:spans[1],op:'unknown'},
      {span:spans[2],op:'update',ids:['ride']}
    ]})
  })
  assert.deepEqual(legal.parts.map(part=>part.span),spans)
  assert.deepEqual(legal.plan.rows.map(row=>row.decision),['NEW_TASK','CLARIFY','UPDATE_EXISTING'])
  assert.deepEqual(legal.plan.rows.map(row=>row.target),[undefined,undefined,'ride'])
  assert.equal(legal.plan.rows[0].definitionRef,'print')
  assert.ok(legal.parts[0].evidenceRefs.includes('model:verified'))
  assert.ok(legal.parts[2].evidenceRefs.includes('model:verified'))

  for(const swallowed of [
    [
      {span:[spans[0][0],spans[1][1]],op:'new',ids:[],definitionRef:'print'},
      {span:spans[2],op:'update',ids:['ride']}
    ],
    [
      {span:spans[0],op:'new',ids:[],definitionRef:'print'},
      {span:[spans[1][0],spans[2][1]],op:'update',ids:['ride']}
    ]
  ]){
    const result=rawRoute('city',mixed,{
      currentId:'plan',messageId:'m-m04-mixed-swallow',
      model:()=>({parts:swallowed})
    })
    assert.deepEqual(result.parts.map(part=>part.span),spans)
    assert.deepEqual(result.plan.rows.map(row=>row.decision),['NEW_TASK','CLARIFY','UPDATE_EXISTING'])
    assert.deepEqual(result.plan.rows.map(row=>row.target),[undefined,undefined,'ride'])
  }

  const fixture=journeyCases.A
  const spansA=offsetsOf(fixture)
  const conflict=modelParts=>compile(fixture,{
    messageId:'m-m04-conflict',model:()=>({parts:modelParts})
  })

  const hiddenId=conflict([
    {span:spansA[0],op:'continue',ids:['hidden-task']},
    {span:spansA[1],op:'update',ids:['ride']},
    {span:spansA[2],op:'new',ids:[],definitionRef:'print'}
  ])
  assert.deepEqual(hiddenId.parts.map(part=>part.op),['unknown','update','new'])
  assert.deepEqual(hiddenId.parts.map(part=>part.ids),[[],['ride'],[]])
  assert.equal(hiddenId.parts[2].definitionRef,'print')
  assert.deepEqual(planFrom(fixture,hiddenId.parts).rows.map(row=>row.decision),
    ['CLARIFY','UPDATE_EXISTING','NEW_TASK'])

  const forgedTarget=conflict([
    {span:spansA[0],op:'continue',ids:['plan']},
    {span:spansA[1],op:'update',ids:['plan']},
    {span:spansA[2],op:'new',ids:[],definitionRef:'print'}
  ])
  assert.deepEqual(forgedTarget.parts.map(part=>part.op),['continue','unknown','new'])
  assert.deepEqual(forgedTarget.parts.map(part=>part.ids),[['plan'],[],[]])
  const forgedPlan=planFrom(fixture,forgedTarget.parts)
  assert.deepEqual(forgedPlan.rows.map(row=>row.decision),['PASS_THROUGH','CLARIFY','NEW_TASK'])
  assert.deepEqual(forgedPlan.rows.map(row=>row.target),['plan',undefined,undefined])
  assert.equal(forgedPlan.rows[2].definitionRef,'print')

  const wrongOp=conflict([
    {span:spansA[0],op:'continue',ids:['plan']},
    {span:spansA[1],op:'continue',ids:[]},
    {span:spansA[2],op:'new',ids:[],definitionRef:'print'}
  ])
  assert.deepEqual(wrongOp.parts.map(part=>part.op),['continue','unknown','new'])
  assert.deepEqual(wrongOp.parts.map(part=>part.ids),[['plan'],[],[]])
  assert.deepEqual(planFrom(fixture,wrongOp.parts).rows.map(row=>row.decision),
    ['PASS_THROUGH','CLARIFY','NEW_TASK'])

  const wrongDef=conflict([
    {span:spansA[0],op:'continue',ids:['plan']},
    {span:spansA[1],op:'update',ids:['ride']},
    {span:spansA[2],op:'new',ids:[],definitionRef:'repair'}
  ])
  assert.deepEqual(wrongDef.parts.map(part=>part.op),['continue','update','unknown'])
  assert.equal(wrongDef.parts[2].definitionRef,undefined)
  assert.deepEqual(planFrom(fixture,wrongDef.parts).rows.map(row=>row.decision),
    ['PASS_THROUGH','UPDATE_EXISTING','CLARIFY'])
  assert.deepEqual(planFrom(fixture,wrongDef.parts).rows.map(row=>row.target),
    ['plan','ride',undefined])
})

test('M05 legal per-segment candidates and refinements stay ordered without duplicates',()=>{
  for(const name of ['A','B','C_editable']){
    const fixture=journeyCases[name]
    const messageId='m-m05-'+name
    const control=compile(fixture,{messageId})
    let calls=0
    const model=()=>{calls++;return {parts:rawParts(control.parts)}}
    const result=compile(fixture,{messageId,model})
    assert.equal(calls,1,name)
    assert.equal(result.parts.length,control.parts.length,name)
    assert.deepEqual(stripEvidence(result.parts),stripEvidence(control.parts),name)
    assert.ok(result.parts.every(part=>part.evidenceRefs.includes('model:verified')),name)
    assert.equal(new Set(result.parts.map(part=>part.key)).size,result.parts.length,name)
    const controlPlan=planFrom(fixture,control.parts,{messageId})
    const modelPlan=planFrom(fixture,result.parts,{messageId})
    assert.deepEqual(modelPlan.rows,controlPlan.rows,name)
    assert.equal(new Set(modelPlan.rows.map(row=>row.key)).size,modelPlan.rows.length,name)
    assert.deepEqual(modelPlan.rows.map(row=>row.target),name==='A'
      ?['plan','ride',undefined]
      :name==='B'?['review','build',undefined]:['evaluation','training',undefined],name)
  }

  const refineText='车辆故障需要检修 打印材料'
  const refineControl=rawRoute('city',refineText,{currentId:'plan',messageId:'m-m05-refine-control'})
  assert.equal(refineControl.parts.length,1)
  assert.deepEqual(refineControl.parts[0].definitionRef,'repair')
  const refine=rawRoute('city',refineText,{
    currentId:'plan',messageId:'m-m05-refine',
    model:()=>({parts:[
      {span:[0,8],op:'new',ids:[],definitionRef:'repair'},
      {span:[8,13],op:'new',ids:[],definitionRef:'print'}
    ]})
  })
  assert.deepEqual(refine.parts.map(part=>part.span),[[0,8],[8,13]])
  assert.deepEqual(refine.parts.map(part=>part.definitionRef),['repair','print'])
  assert.ok(refine.parts.every(part=>part.evidenceRefs.includes('model:verified')))
  assert.deepEqual(refine.plan.rows.map(row=>row.decision),['NEW_TASK','NEW_TASK'])
  assert.deepEqual(refine.plan.rows.map(row=>row.definitionRef),['repair','print'])

  const duplicate=rawRoute('city','打印材料 打印材料',{
    currentId:'plan',messageId:'m-m05-duplicate',
    model:()=>({parts:[
      {span:[0,4],op:'new',ids:[],definitionRef:'print'},
      {span:[4,9],op:'new',ids:[],definitionRef:'print'}
    ]})
  })
  assert.equal(duplicate.parts.length,1)
  assert.deepEqual(duplicate.parts[0].span,[0,9])
  assert.equal(duplicate.parts[0].definitionRef,'print')
  assert.equal(duplicate.parts[0].evidenceRefs.includes('model:verified'),false)

  const noEvidence=rawRoute('city','打印材料随意',{
    currentId:'plan',messageId:'m-m05-no-evidence',
    model:()=>({parts:[
      {span:[0,2],op:'new',ids:[],definitionRef:'print'},
      {span:[2,6],op:'unknown'}
    ]})
  })
  assert.equal(noEvidence.parts.length,1)
  assert.deepEqual(noEvidence.parts[0].span,[0,6])
  assert.equal(noEvidence.parts[0].definitionRef,'print')

  // A model refinement of an ambiguous/unknown rule interval is accepted only
  // when each sub-interval has independent rule evidence.
  const customRules=[
    {id:'custom.a',terms:['甲'],negativeTerms:['乙'],op:'new',definitionRef:'print',
      target:{mode:'definition',definitionRef:'print'},
      positiveExamples:['甲。'],negativeExamples:['甲乙。']},
    {id:'custom.b',terms:['乙'],negativeTerms:['甲'],op:'new',definitionRef:'repair',
      target:{mode:'definition',definitionRef:'repair'},
      positiveExamples:['乙。'],negativeExamples:['甲乙。']}
  ]
  const customBase={
    v:1,messageId:'m-m05-custom',origin:'router-chat',text:'甲乙',
    visible:[],definitions:['print','repair'],rules:customRules
  }
  assert.equal(segmentMessage(customBase)[0].op,'unknown')
  const refined=segmentMessage({...customBase,model:()=>({parts:[
    {span:[0,1],op:'new',ids:[],definitionRef:'print'},
    {span:[1,2],op:'new',ids:[],definitionRef:'repair'}
  ]})})
  assert.deepEqual(refined.map(part=>part.definitionRef),['print','repair'])
  assert.ok(refined.every(part=>part.evidenceRefs.includes('model:verified')))
})

test('M05 missing, throwing, truncated and repeated model calls degrade deterministically',()=>{
  const fixture=journeyCases.A
  const base={
    v:1,messageId:'m-m05-fallback',origin:'router-chat',text:fixture.text,
    currentId:fixture.currentId,visible:fixture.visible,definitions:fixture.definitions,
    rules:DOMAINS.city.rules
  }
  const frozen=structuredClone(base)
  const expected=segmentMessage(base)
  let calls=0
  const unavailable=segmentMessage({...base,model:{available:false,propose(){
    calls++;throw Error('must not call')
  }}})
  assert.equal(calls,0)
  assert.deepEqual(unavailable,expected)
  let thrown=0
  assert.deepEqual(segmentMessage({...base,model:()=>{thrown++;throw Error('offline')}}),expected)
  assert.equal(thrown,1)
  let truncatedCalls=0
  const truncated=segmentMessage({...base,model:()=>{
    truncatedCalls++
    return {truncated:true,parts:[{span:[0,9],op:'continue',ids:['plan']}]}
  }})
  assert.equal(truncatedCalls,1)
  assert.deepEqual(truncated,expected)
  assert.deepEqual(segmentMessage({...base,model:()=>({parts:[
    {span:[0,9],op:'continue',ids:['plan']}
  ]})}),expected)
  assert.deepEqual(segmentMessage({...base,model:()=>null}),expected)
  assert.deepEqual(segmentMessage({...base,model:async()=>[]}),expected)

  const repeatedA=segmentMessage({...base,model:()=>({truncated:true,parts:[]})})
  const repeatedB=segmentMessage({...base,model:()=>({truncated:true,parts:[]})})
  assert.deepEqual(repeatedA,repeatedB)
  assert.deepEqual(repeatedA,expected)
  assert.equal(new Set(repeatedA.map(part=>part.key)).size,repeatedA.length)
  assert.equal(repeatedA.length,3)
  assert.deepEqual(repeatedA.map(part=>part.span),offsetsOf(fixture))

  let seen=null
  const observed=segmentMessage({...base,model:input=>{
    seen=structuredClone(input)
    input.text='mutated'
    input.visible.length=0
    return null
  }})
  assert.deepEqual(observed,expected)
  assert.deepEqual(base,frozen)
  assert.deepEqual(Object.keys(seen).sort(),['definitions','messageId','text','v','visible'])
  assert.equal(JSON.stringify(seen).includes('rule'),false)
})

test('M06 trusted card action is preserved once beside free text and model candidates',()=>{
  const text='再帮我打印两份材料。'
  const context={actor:'user-1',conversationId:'conv-m06',interactionId:'i-m06',now:T0}
  const action={
    actionRef:'act-m06',actor:'user-1',conversationId:'conv-m06',interactionId:'i-m06',
    op:'update',ids:['ride'],expectedRevision:5,expiresAt:T0+HOUR,
    allowedOps:['update'],patchRef:'patch.action.ride'
  }
  const base={
    v:1,messageId:'m-m06-card',origin:'task-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,
    rules:DOMAINS.city.rules,context,actions:[action]
  }
  const control=segmentMessage(base)
  assert.equal(control.length,2)
  assert.equal(control.filter(part=>part.actionRef==='act-m06').length,1)
  const legal=segmentMessage({...base,model:()=>({parts:[
    {span:[0,text.length],op:'new',ids:[],definitionRef:'print'}
  ]})})
  assert.equal(legal.length,2)
  assert.equal(legal.filter(part=>part.actionRef==='act-m06').length,1)
  assert.deepEqual(legal.map(part=>[part.actionRef,part.op,part.ids,part.definitionRef]),[
    ['act-m06','update',['ride'],undefined],[undefined,'new',[],'print']
  ])
  assert.ok(legal[1].evidenceRefs.includes('model:verified'))
  const forged=segmentMessage({...base,model:()=>({parts:[
    {span:[0,text.length],op:'update',ids:['ride'],actionRef:'forged-action'}
  ]})})
  assert.equal(forged.length,2)
  assert.equal(forged.filter(part=>part.actionRef==='act-m06').length,1)
  assert.equal(JSON.stringify(forged).includes('forged-action'),false)
  assert.deepEqual(stripEvidence(forged),stripEvidence(control))
  const plan=planRoutes({
    v:1,messageId:'m-m06-card',origin:'task-chat',text,
    visible:DOMAINS.city.tasks.map(({id,revision,phase,allowedOps})=>({
      id,revision,phase,allowedOps:[...allowedOps]
    })),
    definitions:journeyCases.A.definitions,parts:legal
  })
  assert.deepEqual(plan.rows.map(row=>[row.decision,row.target]),[
    ['UPDATE_EXISTING','ride'],['NEW_TASK',undefined]
  ])
  assert.equal(plan.rows[1].definitionRef,'print')
  const actionOnly=segmentMessage({...base,text:'',messageId:'m-m06-card-only',
    model:()=>({parts:[]})})
  assert.equal(actionOnly.length,1)
  assert.equal(actionOnly[0].actionRef,'act-m06')
  assert.throws(()=>segmentMessage({...base,actions:[
    action,{...action,ids:['plan'],expectedRevision:3,patchRef:'patch.plan'}
  ]}),{code:'ACTION'})
})

test('M06 duplicate keys, surrogate cuts and out-of-range candidates follow rejection or fallback contracts',()=>{
  const text='打印材料。'
  assert.throws(()=>assertCoverage(text,[
    {key:'dup',span:[0,text.length],op:'new',ids:[],definitionRef:'print'},
    {key:'dup',span:[0,text.length],op:'new',ids:[],definitionRef:'print'}
  ]),{code:'SEGMENT'})
  assert.throws(()=>planRoutes({
    v:1,messageId:'m-m06-dup',origin:'router-chat',text,visible:[],definitions:['print'],
    parts:[
      {key:'dup',span:[0,text.length],op:'new',ids:[],definitionRef:'print',evidenceRefs:['t']},
      {key:'dup',span:[0,text.length],op:'new',ids:[],definitionRef:'print',evidenceRefs:['t']}
    ]
  }),{code:'SEGMENT'})

  const emoji='😀打印两份材料。'
  const emojiBase=rawRoute('city',emoji,{currentId:'plan',messageId:'m-m06-emoji'})
  assert.equal(emoji.length,9)
  assert.equal(emojiBase.parts.length,1)
  assert.deepEqual(emojiBase.parts[0].span,[0,emoji.length])
  for(const parts of [
    [{span:[1,9],op:'new',ids:[],definitionRef:'print'}],
    [{span:[0,1],op:'unknown'}],
    [{span:[0,1],op:'new',ids:[],definitionRef:'print'},{span:[1,9],op:'unknown'}]
  ]){
    const result=rawRoute('city',emoji,{
      currentId:'plan',messageId:'m-m06-emoji',model:()=>({parts})
    })
    assert.deepEqual(result.parts,emojiBase.parts)
  }
  assert.throws(()=>assertCoverage(emoji,[{key:'k',span:[1,9],op:'new',ids:[]}]),{code:'SEGMENT'})
  assert.throws(()=>assertCoverage(emoji,[{key:'k',span:[0,8],op:'new',ids:[]}]),{code:'SEGMENT'})

  const short='打印材料。'
  const shortBase=rawRoute('city',short,{currentId:'plan',messageId:'m-m06-bounds'})
  assert.equal(shortBase.parts.length,1)
  for(const parts of [
    [{span:[0,short.length+1],op:'new',ids:[],definitionRef:'print'}],
    [{span:[-1,short.length],op:'unknown'}],
    [{span:[2,2],op:'unknown'}],
    [{span:[0,2],op:'unknown'},{span:[1,5],op:'unknown'}],
    [{span:[0,2],op:'unknown'},{span:[3,5],op:'unknown'}],
    [{span:[0,2],op:'unknown'}],
    []
  ]){
    const result=rawRoute('city',short,{
      currentId:'plan',messageId:'m-m06-bounds',model:()=>({parts})
    })
    assert.deepEqual(result.parts,shortBase.parts)
    assert.deepEqual(result.plan.rows.map(row=>row.decision),['NEW_TASK'])
  }
  assert.throws(()=>assertCoverage(short,[{key:'k',span:[0,6],op:'unknown',ids:[]}]),{code:'SEGMENT'})
  assert.throws(()=>planRoutes({
    v:1,messageId:'m-m06-oob',origin:'router-chat',text:short,visible:[],definitions:[],
    parts:[{key:'k',span:[0,6],op:'unknown',ids:[],evidenceRefs:[]}]
  }),{code:'SEGMENT'})
})

test('M07-01 refinement must preserve the known ride adjustment',()=>{
  const text='查套餐流量 把机场接送改到十点 打印两份材料'
  const model=()=>[
    {op:'continue',ids:['plan'],span:[0,6]},
    {op:'new',definitionRef:'print',span:[6,text.length]}
  ]
  const opts={currentId:'plan',messageId:'m-extra'}
  const baseline=rawRoute('city',text,opts)
  assert.equal(baseline.plan.rows[0].target,'ride')

  const got=rawRoute('city',text,{...opts,model})
  assert.ok(got.plan.rows.some(
    row=>row.decision==='UPDATE_EXISTING'&&row.target==='ride'
  ))
  assert.deepEqual(got.parts,baseline.parts)
})
