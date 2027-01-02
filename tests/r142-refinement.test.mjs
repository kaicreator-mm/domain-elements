import test from 'node:test'
import assert from 'node:assert/strict'
import {planRoutes} from '../packages/core/router.mjs'
import {segmentMessage} from '../examples/r14/segment.mjs'
import {DOMAINS,TRAINING_EDITABLE_VISIBLE,routerInput} from '../examples/r14/fixtures.mjs'

function runRoute({text,rules,visible,definitions=[],currentId,model,messageId='m-m07-refine'}){
  const parts=segmentMessage({
    v:1,messageId,origin:'router-chat',text,
    ...(currentId===undefined?{}:{currentId}),
    visible,definitions,rules,
    ...(model===undefined?{}:{model})
  })
  const plan=planRoutes(routerInput({text},{
    origin:'router-chat',messageId,
    ...(currentId===undefined?{}:{currentId}),
    visible,definitions,parts
  }))
  return {parts,plan}
}

const cityVisible=DOMAINS.city.tasks
const cityDefinitions=DOMAINS.city.definitions.map(d=>d.definitionId)

test('M07-02 legal candidate refinement of repair into repair and print stays accepted',()=>{
  const prefix='车辆故障需要检修'
  const text=prefix+' 打印材料'
  const cut=prefix.length
  const baseline=runRoute({
    text,rules:DOMAINS.city.rules,visible:cityVisible,definitions:cityDefinitions,currentId:'plan'
  })
  assert.equal(baseline.parts.length,1)
  assert.equal(baseline.parts[0].op,'new')
  assert.equal(baseline.parts[0].definitionRef,'repair')

  let calls=0
  const refined=runRoute({
    text,rules:DOMAINS.city.rules,visible:cityVisible,definitions:cityDefinitions,currentId:'plan',
    model:()=>{calls++;return {parts:[
      {span:[0,cut],op:'new',ids:[],definitionRef:'repair'},
      {span:[cut,text.length],op:'new',ids:[],definitionRef:'print'}
    ]}}
  })
  assert.equal(calls,1)
  assert.deepEqual(refined.parts.map(part=>part.span),[[0,cut],[cut,text.length]])
  assert.deepEqual(refined.parts.map(part=>part.definitionRef),['repair','print'])
  assert.ok(refined.parts.every(part=>part.evidenceRefs.includes('model:verified')))
  assert.deepEqual(refined.plan.rows.map(row=>row.decision),['NEW_TASK','NEW_TASK'])
  assert.deepEqual(refined.plan.rows.map(row=>row.definitionRef),['repair','print'])
  assert.equal(new Set(refined.plan.rows.map(row=>row.key)).size,2)
})

test('M07-03 refinement with same op name but different target or targetResolution is not preservation',()=>{
  const visible=[
    {id:'task-A',revision:1,phase:'active',allowedOps:['update','read'],kind:'alpha'},
    {id:'task-B',revision:1,phase:'active',allowedOps:['update','read'],kind:'beta'}
  ]
  // ruleA wins the full clause because both of its terms appear; each model
  // sub-interval alone scores higher for a ruleB variant resolving to task-B.
  const tA1='甲包',tA2='甲改',tB1='乙一专用长词',tB2='乙二专用长词'
  const s1=tB1+tA1,s2=tB2+tA2,text=s1+s2
  const rules=[
    {id:'m7.t.a',terms:[tA1,tA2],op:'update',target:{mode:'taskId',taskId:'task-A'},patchRef:'patch.alpha'},
    {id:'m7.t.b1',terms:[tB1],op:'update',target:{mode:'taskId',taskId:'task-B'},patchRef:'patch.beta.one'},
    {id:'m7.t.b2',terms:[tB2],op:'update',target:{mode:'taskId',taskId:'task-B'},patchRef:'patch.beta.two'}
  ]
  const base={
    text,rules,visible,currentId:'task-A',messageId:'m-m07-03'
  }
  const baseline=runRoute(base)
  assert.equal(baseline.parts.length,1)
  assert.deepEqual(baseline.parts[0].span,[0,text.length])
  assert.equal(baseline.parts[0].op,'update')
  assert.deepEqual(baseline.parts[0].ids,['task-A'])
  assert.equal(baseline.plan.rows[0].decision,'UPDATE_EXISTING')
  assert.equal(baseline.plan.rows[0].target,'task-A')

  let calls=0
  const wrongTarget=runRoute({
    ...base,
    model:()=>{calls++;return [
      {op:'update',ids:['task-B'],span:[0,s1.length]},
      {op:'update',ids:['task-B'],span:[s1.length,text.length]}
    ]}
  })
  assert.equal(calls,1)
  assert.deepEqual(wrongTarget.parts,baseline.parts)
  assert.deepEqual(wrongTarget.plan.rows,baseline.plan.rows)
  assert.equal(wrongTarget.plan.rows.filter(row=>row.target==='task-B').length,0)

  // Isolate targetResolution: entry 1 matches op, ids, definitionRef and patchRef
  // of rulePart and differs ONLY in targetResolution (EXPLICIT_CURRENT vs EXPLICIT_TARGET).
  const rA1='主甲',rA2='主乙',rCur='当前变更专用词',rOth='其它目标专用词'
  const c1=rCur+rA1,c2=rOth+rA2,ctext=c1+c2
  const resolutionRules=[
    {id:'m7.tr.main',terms:[rA1,rA2],op:'update',target:{mode:'taskId',taskId:'task-A'},patchRef:'patch.shared'},
    {id:'m7.tr.alt',terms:[rCur],op:'update',target:{mode:'current'},patchRef:'patch.shared'},
    {id:'m7.tr.other',terms:[rOth],op:'update',target:{mode:'taskId',taskId:'task-B'},patchRef:'patch.other'}
  ]
  const rBase={
    text:ctext,rules:resolutionRules,visible,currentId:'task-A',messageId:'m-m07-03-tr'
  }
  const rBaseline=runRoute(rBase)
  assert.equal(rBaseline.parts.length,1)
  assert.equal(rBaseline.parts[0].targetResolution,'EXPLICIT_TARGET')
  assert.deepEqual(rBaseline.parts[0].ids,['task-A'])
  assert.equal(rBaseline.parts[0].patchRef,'patch.shared')

  const wrongResolution=runRoute({
    ...rBase,
    model:()=>[
      {op:'update',ids:['task-A'],span:[0,c1.length]},
      {op:'update',ids:['task-B'],span:[c1.length,ctext.length]}
    ]
  })
  assert.deepEqual(wrongResolution.parts,rBaseline.parts)
  assert.equal(wrongResolution.parts[0].targetResolution,'EXPLICIT_TARGET')
  assert.deepEqual(wrongResolution.plan.rows,rBaseline.plan.rows)
})

test('M07-04 refinement offering only definition-B does not preserve rule definition-A',()=>{
  const tA1='甲定义',tA2='甲规格',tB1='乙定义长词组',tB2='丙定义长词组'
  const s1=tB1+tA1,s2=tB2+tA2,text=s1+s2
  const rules=[
    {id:'m7.def.a',terms:[tA1,tA2],op:'new',definitionRef:'definition-A',
      target:{mode:'definition',definitionRef:'definition-A'}},
    {id:'m7.def.b1',terms:[tB1],op:'new',definitionRef:'definition-B',patchRef:'patch.def.b1',
      target:{mode:'definition',definitionRef:'definition-B'}},
    {id:'m7.def.b2',terms:[tB2],op:'new',definitionRef:'definition-B',patchRef:'patch.def.b2',
      target:{mode:'definition',definitionRef:'definition-B'}}
  ]
  const options={text,rules,visible:[],definitions:['definition-A','definition-B'],messageId:'m-m07-04'}
  const baseline=runRoute(options)
  assert.equal(baseline.parts.length,1)
  assert.equal(baseline.parts[0].definitionRef,'definition-A')
  assert.deepEqual(baseline.plan.rows.map(row=>[row.decision,row.definitionRef]),[
    ['NEW_TASK','definition-A']
  ])

  const got=runRoute({
    ...options,
    model:()=>[
      {op:'new',definitionRef:'definition-B',span:[0,s1.length]},
      {op:'new',definitionRef:'definition-B',span:[s1.length,text.length]}
    ]
  })
  assert.deepEqual(got.parts,baseline.parts)
  assert.deepEqual(got.plan.rows,baseline.plan.rows)
  assert.ok(!got.plan.rows.some(row=>row.definitionRef==='definition-B'))
})

test('M07-05 refinement with different patchRef is not the same business adjustment',()=>{
  const tA1='改期',tA2='改点',tB1='地点变更调整',tB2='司机联系方式'
  const s1=tB1+tA1,s2=tB2+tA2,text=s1+s2
  const target={mode:'taskId',taskId:'task-A'}
  const rules=[
    {id:'m7.patch.time',terms:[tA1,tA2],op:'update',target,patchRef:'patch.time'},
    {id:'m7.patch.location',terms:[tB1],op:'update',target,patchRef:'patch.location'},
    {id:'m7.patch.driver',terms:[tB2],op:'update',target,patchRef:'patch.driver'}
  ]
  const visible=[{id:'task-A',revision:2,phase:'active',allowedOps:['update','read'],kind:'ride'}]
  const options={text,rules,visible,currentId:'task-A',messageId:'m-m07-05'}
  const baseline=runRoute(options)
  assert.equal(baseline.parts.length,1)
  assert.deepEqual(baseline.parts[0].ids,['task-A'])
  assert.equal(baseline.parts[0].patchRef,'patch.time')
  assert.deepEqual(baseline.plan.rows.map(row=>[row.decision,row.target,row.patchRef]),[
    ['UPDATE_EXISTING','task-A','patch.time']
  ])

  const got=runRoute({
    ...options,
    model:()=>[
      {op:'update',ids:['task-A'],span:[0,s1.length]},
      {op:'update',ids:['task-A'],span:[s1.length,text.length]}
    ]
  })
  assert.deepEqual(got.parts,baseline.parts)
  assert.deepEqual(got.plan.rows,baseline.plan.rows)
})

test('M07-06 bad refinement of one rule group preserves other rule intents without duplicates',()=>{
  const mA1='原甲',mA2='原乙',alt1='替代一组长词',alt2='替代二组长词'
  const badS1=alt1+mA1,badS2=alt2+mA2,badSentence=badS1+badS2+'。'
  const firstSentence='先打印材料。',lastSentence='车辆故障需要检修。'
  const text=firstSentence+badSentence+lastSentence
  const rules=[
    {id:'m7.multi.orig',terms:[mA1,mA2],op:'update',
      target:{mode:'taskId',taskId:'task-A'},patchRef:'patch.orig'},
    {id:'m7.multi.alt1',terms:[alt1],op:'update',
      target:{mode:'taskId',taskId:'task-B'},patchRef:'patch.alt.one'},
    {id:'m7.multi.alt2',terms:[alt2],op:'update',
      target:{mode:'taskId',taskId:'task-B'},patchRef:'patch.alt.two'},
    ...DOMAINS.city.rules
  ]
  const visible=[
    ...cityVisible,
    {id:'task-A',revision:1,phase:'active',allowedOps:['update','read'],kind:'alpha'},
    {id:'task-B',revision:1,phase:'active',allowedOps:['update','read'],kind:'beta'}
  ]
  const options={
    text,rules,visible,definitions:cityDefinitions,currentId:'plan',messageId:'m-m07-06'
  }
  const baseline=runRoute(options)
  assert.deepEqual(baseline.parts.map(part=>part.span),[
    [0,firstSentence.length],
    [firstSentence.length,firstSentence.length+badSentence.length],
    [firstSentence.length+badSentence.length,text.length]
  ])
  assert.deepEqual(baseline.plan.rows.map(row=>row.decision),[
    'NEW_TASK','UPDATE_EXISTING','NEW_TASK'
  ])
  assert.deepEqual(baseline.plan.rows.map(row=>row.target),[undefined,'task-A',undefined])
  assert.deepEqual(baseline.plan.rows.map(row=>row.definitionRef),['print',undefined,'repair'])

  const midSpan=baseline.parts[1]
  const badStart=midSpan.span[0]
  const splitAt=badStart+badS1.length
  assert.ok(splitAt>badStart&&splitAt<midSpan.span[1])
  const modelParts=[
    {span:baseline.parts[0].span,op:'new',ids:[],definitionRef:'print'},
    {span:[badStart,splitAt],op:'update',ids:['task-B']},
    {span:[splitAt,midSpan.span[1]],op:'update',ids:['task-B']},
    {span:baseline.parts[2].span,op:'new',ids:[],definitionRef:'repair'}
  ]
  let calls=0
  const got=runRoute({
    ...options,
    model:()=>{calls++;return modelParts}
  })
  assert.equal(calls,1)
  // Whole-candidate fallback keeps every known rule intent in exact order and
  // never drops siblings or introduces duplicate rows/keys.
  assert.deepEqual(got.parts,baseline.parts)
  assert.deepEqual(got.plan.rows,baseline.plan.rows)
  assert.equal(new Set(got.parts.map(part=>part.key)).size,baseline.parts.length)
  assert.equal(got.plan.rows.filter(row=>row.decision==='UPDATE_EXISTING').length,1)
  assert.equal(got.plan.rows.filter(row=>row.target==='task-B').length,0)

  // Two independent same-type user mentions in the rule baseline also survive
  // a rejected refinement elsewhere: global same-op dedupe must not eat them.
  const twinText='打印材料。'+badSentence+'另外打印材料。'
  const twinBase=runRoute({
    ...options,text:twinText,messageId:'m-m07-06-twin'
  })
  const printCount=twinBase.plan.rows.filter(row=>row.decision==='NEW_TASK'&&row.definitionRef==='print').length
  assert.equal(printCount,2)
  const twinSpans=twinBase.parts.map(part=>part.span)
  const twinMid=twinSpans[1]
  const twinSplit=twinMid[0]+badS1.length
  const twinGot=runRoute({
    ...options,text:twinText,messageId:'m-m07-06-twin',
    model:()=>[
      {span:twinSpans[0],op:'new',ids:[],definitionRef:'print'},
      {span:[twinMid[0],twinSplit],op:'update',ids:['task-B']},
      {span:[twinSplit,twinMid[1]],op:'update',ids:['task-B']},
      {span:twinSpans[2],op:'new',ids:[],definitionRef:'print'}
    ]
  })
  assert.deepEqual(twinGot.parts,twinBase.parts)
  assert.equal(twinGot.plan.rows.filter(row=>row.decision==='NEW_TASK'&&row.definitionRef==='print').length,2)
})

test('M07-07 unknown rule intervals with independent verified evidence still refine per contract',()=>{
  const customRules=[
    {id:'custom.a',terms:['甲'],negativeTerms:['乙'],op:'new',definitionRef:'alpha',
      target:{mode:'definition',definitionRef:'alpha'},
      positiveExamples:['甲。'],negativeExamples:['甲乙。']},
    {id:'custom.b',terms:['乙'],negativeTerms:['甲'],op:'new',definitionRef:'beta',
      target:{mode:'definition',definitionRef:'beta'},
      positiveExamples:['乙。'],negativeExamples:['甲乙。']}
  ]
  const definitions=['alpha','beta']
  const solo=runRoute({text:'甲乙',rules:customRules,visible:[],definitions,messageId:'m-m07-07-solo'})
  assert.equal(solo.parts.length,1)
  assert.equal(solo.parts[0].op,'unknown')

  const soloRefined=runRoute({
    text:'甲乙',rules:customRules,visible:[],definitions,messageId:'m-m07-07-solo',model:()=>[
      {span:[0,1],op:'new',ids:[],definitionRef:'alpha'},
      {span:[1,2],op:'new',ids:[],definitionRef:'beta'}
    ]
  })
  assert.deepEqual(soloRefined.parts.map(part=>part.definitionRef),['alpha','beta'])
  assert.ok(soloRefined.parts.every(part=>part.evidenceRefs.includes('model:verified')))
  assert.deepEqual(soloRefined.plan.rows.map(row=>row.decision),['NEW_TASK','NEW_TASK'])

  const head='甲乙。',tail='车辆故障需要检修。'
  const mixedText=head+tail
  const mixedRules=[...customRules,...DOMAINS.city.rules]
  const mixedOptions={
    text:mixedText,rules:mixedRules,visible:cityVisible,
    definitions:['alpha','beta',...cityDefinitions],currentId:'plan'
  }
  const mixedBase=runRoute({...mixedOptions,messageId:'m-m07-07-mixed-base'})
  assert.deepEqual(mixedBase.parts.map(part=>part.op),['unknown','new'])
  const headEnd=head.length
  const mixed=runRoute({
    ...mixedOptions,messageId:'m-m07-07-mixed',
    model:()=>[
      {span:[0,1],op:'new',ids:[],definitionRef:'alpha'},
      {span:[1,headEnd],op:'new',ids:[],definitionRef:'beta'},
      {span:[headEnd,mixedText.length],op:'new',ids:[],definitionRef:'repair'}
    ]
  })
  assert.deepEqual(mixed.parts.map(part=>part.definitionRef),['alpha','beta','repair'])
  assert.ok(mixed.parts.every(part=>part.evidenceRefs.includes('model:verified')))
  assert.deepEqual(mixed.plan.rows.map(row=>row.decision),['NEW_TASK','NEW_TASK','NEW_TASK'])
  assert.equal(new Set(mixed.parts.map(part=>part.key)).size,3)
})

test('M07-08 cross-group refinement duplicates are audited by provenance without global dedupe',()=>{
  // Audit 1: two refined groups emit the same action signature (new print) for
  // two disjoint, independently verified source mentions. Each group also
  // preserves its own rulePart. These are separate source requests and must
  // NOT be globally deduplicated.
  const first='车辆故障打印材料。'
  const secondHead='把机场接送改到十点'
  const secondTail='打印材料'
  const text=first+secondHead+secondTail
  const cutRepair='车辆故障'.length
  const firstEnd=first.length
  const cutRide=firstEnd+secondHead.length
  const options={
    text,rules:DOMAINS.city.rules,visible:cityVisible,
    definitions:cityDefinitions,currentId:'plan',messageId:'m-m07-08-a'
  }
  const baseline=runRoute(options)
  assert.deepEqual(baseline.parts.map(part=>[part.op,part.definitionRef,part.ids]),[
    ['new','repair',[]],['update',undefined,['ride']]
  ])

  const got=runRoute({
    ...options,
    model:()=>[
      {span:[0,cutRepair],op:'new',ids:[],definitionRef:'repair'},
      {span:[cutRepair,firstEnd],op:'new',ids:[],definitionRef:'print'},
      {span:[firstEnd,cutRide],op:'update',ids:['ride']},
      {span:[cutRide,text.length],op:'new',ids:[],definitionRef:'print'}
    ]
  })
  assert.ok(got.parts.every(part=>part.evidenceRefs.includes('model:verified')))
  assert.deepEqual(got.plan.rows.map(row=>row.decision),[
    'NEW_TASK','NEW_TASK','UPDATE_EXISTING','NEW_TASK'
  ])
  const printParts=got.parts.filter(part=>part.definitionRef==='print')
  assert.equal(printParts.length,2)
  // Source provenance: disjoint UTF-16 intervals, each containing its own print
  // evidence in the raw text; segment identity: unique keys; no shared span.
  assert.notDeepEqual(printParts[0].span,printParts[1].span)
  assert.ok(printParts[0].span[1]<=printParts[1].span[0])
  for(const part of printParts){
    assert.ok(text.slice(part.span[0],part.span[1]).includes('打印'))
    assert.ok(part.evidenceRefs.includes('rule:city.print.new'))
    assert.equal(part.actionRef,undefined)
  }
  assert.equal(new Set(got.parts.map(part=>part.key)).size,got.parts.length)
  assert.equal(new Set(got.plan.rows.map(row=>row.key)).size,got.plan.rows.length)

  // Audit 2: a refined group cannot emit a signature owned by another
  // non-unknown rule baseline group (otherSignatures guard still holds).
  const g1='车辆故障打印材料。',g2='打印材料。'
  const crossText=g1+g2
  const crossBase=runRoute({
    ...options,text:crossText,messageId:'m-m07-08-b'
  })
  assert.deepEqual(crossBase.parts.map(part=>part.definitionRef),['repair','print'])
  const cross=runRoute({
    ...options,text:crossText,messageId:'m-m07-08-b',
    model:()=>[
      {span:[0,cutRepair],op:'new',ids:[],definitionRef:'repair'},
      {span:[cutRepair,g1.length],op:'new',ids:[],definitionRef:'print'},
      {span:[g1.length,crossText.length],op:'new',ids:[],definitionRef:'print'}
    ]
  })
  assert.deepEqual(cross.parts,crossBase.parts)
  assert.equal(cross.plan.rows.filter(row=>row.definitionRef==='print').length,1)
  assert.ok(cross.parts.every(part=>!part.evidenceRefs.includes('model:verified')))
})

test('M07-09 cross-domain Software and Model Training apply the same refinement guard',()=>{
  // Software: baseline recognizes build update; incomplete refinement into
  // review continue + regression new must fall back, while a refinement that
  // keeps build update is accepted.
  const softwareVisible=DOMAINS.software.tasks
  const softwareDefinitions=DOMAINS.software.definitions.map(d=>d.definitionId)
  const sPrefix='审核修改构建配置'
  const sText=sPrefix+'回归测试'
  const swOptions={
    text:sText,rules:DOMAINS.software.rules,visible:softwareVisible,
    definitions:softwareDefinitions,currentId:'review',messageId:'m-m07-09-software'
  }
  const swBase=runRoute(swOptions)
  assert.equal(swBase.parts.length,1)
  assert.equal(swBase.parts[0].op,'update')
  assert.deepEqual(swBase.parts[0].ids,['build'])
  assert.equal(swBase.parts[0].patchRef,'patch.software.build.config')
  assert.deepEqual(swBase.plan.rows.map(row=>[row.decision,row.target]),[['UPDATE_EXISTING','build']])

  const swBad=runRoute({
    ...swOptions,
    model:()=>[
      {op:'continue',ids:['review'],span:[0,2]},
      {op:'new',ids:[],definitionRef:'regression',span:[2,sText.length]}
    ]
  })
  // Sub 2 slice '修改构建配置回归测试' has op 'new': regression rule matches
  // '回归测试' and is verified, yet neither candidate preserves build update.
  assert.deepEqual(swBad.parts,swBase.parts)
  assert.deepEqual(swBad.plan.rows,swBase.plan.rows)

  const buildStart=sText.indexOf('修改')
  const buildEnd=buildStart+'修改构建配置'.length
  assert.equal(sText.slice(buildStart,buildEnd),'修改构建配置')
  const swLegal=runRoute({
    ...swOptions,messageId:'m-m07-09-software-legal',
    model:()=>[
      {op:'continue',ids:['review'],span:[0,buildStart]},
      {op:'update',ids:['build'],span:[buildStart,buildEnd]},
      {op:'new',ids:[],definitionRef:'regression',span:[buildEnd,sText.length]}
    ]
  })
  assert.equal(swLegal.parts.length,3)
  assert.deepEqual(swLegal.parts.map(part=>part.op),['continue','update','new'])
  assert.ok(swLegal.parts.every(part=>part.evidenceRefs.includes('model:verified')))
  assert.deepEqual(swLegal.plan.rows.map(row=>row.decision),[
    'PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'
  ])
  assert.deepEqual(swLegal.plan.rows.map(row=>row.target),['review','build',undefined])
  assert.equal(swLegal.plan.rows[1].patchRef,'patch.software.build.config')
  assert.equal(swLegal.plan.rows[2].definitionRef,'regression')

  // Model Training: use existing editable visible fixture (active training task)
  // so rate update yields UPDATE_EXISTING rather than terminal READ_ONLY.
  const trainingVisible=TRAINING_EDITABLE_VISIBLE
  const trainingDefinitions=DOMAINS.training.definitions.map(d=>d.definitionId)
  const tText='评测训练学习率词表'
  const tOptions={
    text:tText,rules:DOMAINS.training.rules,visible:trainingVisible,
    definitions:trainingDefinitions,currentId:'evaluation',messageId:'m-m07-09-training'
  }
  const tBase=runRoute(tOptions)
  assert.equal(tBase.parts.length,1)
  assert.equal(tBase.parts[0].op,'update')
  assert.deepEqual(tBase.parts[0].ids,['training'])
  assert.equal(tBase.parts[0].patchRef,'patch.training.learningRate')
  assert.deepEqual(tBase.plan.rows.map(row=>[row.decision,row.target]),[['UPDATE_EXISTING','training']])

  const tBad=runRoute({
    ...tOptions,
    model:()=>[
      {op:'continue',ids:['evaluation'],span:[0,3]},
      {op:'new',ids:[],definitionRef:'vocabulary',span:[3,tText.length]}
    ]
  })
  assert.deepEqual(tBad.parts,tBase.parts)
  assert.deepEqual(tBad.plan.rows,tBase.plan.rows)

  const rateStart=tText.indexOf('训练')
  const rateEnd=tText.indexOf('词表')
  assert.equal(tText.slice(rateStart,rateEnd),'训练学习率')
  const tLegal=runRoute({
    ...tOptions,messageId:'m-m07-09-training-legal',
    model:()=>[
      {op:'update',ids:['training'],span:[0,rateEnd]},
      {op:'new',ids:[],definitionRef:'vocabulary',span:[rateEnd,tText.length]}
    ]
  })
  assert.equal(tLegal.parts.length,2)
  assert.ok(tLegal.parts.every(part=>part.evidenceRefs.includes('model:verified')))
  assert.deepEqual(tLegal.plan.rows.map(row=>[row.decision,row.target,row.definitionRef]),[
    ['UPDATE_EXISTING','training',undefined],['NEW_TASK',undefined,'vocabulary']
  ])
  assert.equal(tLegal.plan.rows[0].patchRef,'patch.training.learningRate')
})
