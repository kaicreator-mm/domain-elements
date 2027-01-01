import test from 'node:test'
import assert from 'node:assert/strict'
import {planRoutes} from '../packages/core/router.mjs'
import {segmentMessage} from '../examples/r14/segment.mjs'
import {DOMAINS,journeyCases} from '../examples/r14/fixtures.mjs'

function routeText(text,{
  domain='city',currentId,visible,definitions,origin='router-chat',model,actions,context
}={}){
  const d=DOMAINS[domain]
  const defs=definitions??d.definitions.map(item=>item.definitionId)
  const vis=visible??d.tasks
  const input={
    v:1,messageId:'r141-'+origin,text,currentId,visible:vis,definitions:defs,
    rules:d.rules,
    ...(model!==undefined?{model}:{})
  }
  const parts=segmentMessage({
    ...input,origin,
    ...(actions!==undefined?{actions,context}:{})
  })
  return {parts,plan:planRoutes({
    v:1,messageId:'r141-'+origin,origin,text,currentId,
    visible:vis.map(task=>({id:task.id,revision:task.revision,phase:task.phase,
      allowedOps:[...task.allowedOps]})),
    definitions:defs,parts
  })}
}

const cityOnlyPlan={
  currentId:'plan',domain:'city',
  visible:DOMAINS.city.tasks.filter(task=>task.id==='plan')
}
const softwareOnlyReview={
  domain:'software',currentId:'review',
  visible:DOMAINS.software.tasks.filter(task=>task.id==='review')
}
const trainingOnlyEval={
  domain:'training',currentId:'evaluation',
  visible:DOMAINS.training.tasks.filter(task=>task.id==='evaluation')
}

test('R14.1 P1-01 independent repro: missing ride never falls back to current plan',()=>{
  const text='把昨天的机场接送改到十点'
  const {parts,plan}=routeText(text,cityOnlyPlan)
  assert.equal(parts.length,1)
  assert.equal(parts[0].op,'update')
  assert.deepEqual(parts[0].ids,[])
  assert.equal(plan.kind,'CLARIFY')
  assert.equal(plan.rows.length,1)
  assert.equal(plan.rows[0].decision,'CLARIFY')
  assert.equal(plan.rows[0].target,undefined)
  assert.equal(plan.rows[0].patchRef,undefined)
  assert.equal(plan.rows[0].expectedRevision,undefined)
  // No target leak of the current task or the invisible ride task.
  assert.equal(JSON.stringify(plan.rows[0]).includes('plan'),false)
  assert.equal(JSON.stringify(plan.rows[0]).includes('ride'),false)
})

test('R14.1 P1-01 cross-domain A/B/C missing referenced targets all CLARIFY',()=>{
  for(const [cfg,text] of [
    [cityOnlyPlan,'把昨天的机场接送改到十点'],
    [softwareOnlyReview,'修改昨天的构建配置'],
    [trainingOnlyEval,'把之前训练的学习率调低']
  ]){
    const {plan}=routeText(text,cfg)
    assert.equal(plan.kind,'CLARIFY',text)
    assert.equal(plan.rows[0].decision,'CLARIFY',text)
    assert.equal(plan.rows[0].target,undefined,text)
    assert.equal(plan.rows[0].patchRef,undefined,text)
    assert.equal(JSON.stringify(plan).includes('"target"'),false,text)
  }
})

test('R14.1 P1-01 compound intent D keeps PASS_THROUGH, CLARIFY, NEW_TASK independently',()=>{
  const text='继续当前任务，把昨天不存在的接送改到十点，再打印两份材料。'
  const {parts,plan}=routeText(text,cityOnlyPlan)
  assert.equal(parts.map(part=>text.slice(part.span[0],part.span[1])).join(''),text)
  assert.equal(parts.length,3)
  assert.equal(plan.kind,'MULTI_TASK')
  assert.deepEqual(plan.rows.map(row=>row.decision),['PASS_THROUGH','CLARIFY','NEW_TASK'])
  assert.deepEqual(plan.rows.map(row=>row.target),['plan',undefined,undefined])
  assert.equal(plan.rows[2].definitionRef,'print')
  assert.equal(plan.rows[1].patchRef,undefined)
})

test('R14.1 P1-01 explicit current continuation E still PASS_THROUGH',()=>{
  const {plan}=routeText('继续当前任务',cityOnlyPlan)
  assert.equal(plan.kind,'PASS_THROUGH')
  assert.deepEqual(plan.rows.map(row=>[row.decision,row.target]),[['PASS_THROUGH','plan']])
  // Explicit current target in direct Part contract.
  const direct=planRoutes({v:1,messageId:'cur',origin:'task-chat',text:'继续当前',
    currentId:'plan',visible:[{id:'plan',revision:2,phase:'active',allowedOps:['continue']}],
    definitions:[],parts:[{key:'k',span:[0,4],op:'continue',ids:[],targetResolution:'EXPLICIT_CURRENT',evidenceRefs:[]}]})
  assert.equal(direct.rows[0].decision,'PASS_THROUGH')
  assert.equal(direct.rows[0].target,'plan')
})

test('R14.1 P1-01 two same-kind visible targets F never pick recent',()=>{
  const visible=[
    {id:'ride-a',revision:1,phase:'active',allowedOps:['update','read'],kind:'ride'},
    {id:'ride-b',revision:2,phase:'active',allowedOps:['update','read'],kind:'ride'}
  ]
  const {parts,plan}=routeText('把机场接送改到十点',{currentId:'ride-a',visible})
  assert.ok(parts[0].ids.length>1||plan.rows[0].decision==='CLARIFY')
  assert.equal(plan.rows[0].decision,'CLARIFY')
  assert.equal(plan.rows[0].target,undefined)
})

test('R14.1 P1-01 completed target G read-only on update and FOLLOW_CARD on follow',()=>{
  const completedRide={id:'ride',revision:5,phase:'completed',allowedOps:['read','follow'],
    kind:'ride',title:'机场接送'}
  const updated=routeText('把机场接送改到十点',{currentId:'plan',visible:[completedRide]}).plan
  assert.equal(updated.rows[0].decision,'READ_ONLY')
  assert.equal(updated.rows[0].target,'ride')
  const follow=planRoutes({v:1,messageId:'f',origin:'router-chat',text:'再办一次',
    visible:[{id:'ride',revision:5,phase:'completed',allowedOps:['read','follow']}],
    definitions:['ride'],
    parts:[{key:'p',span:[0,4],op:'follow',ids:['ride'],targetResolution:'EXPLICIT_TARGET',
      definitionRef:'ride',evidenceRefs:['rule:test']}]})
  assert.equal(follow.rows[0].decision,'FOLLOW_CARD')
  assert.equal(follow.rows[0].target,'ride')
})

test('R14.1 P1-01 six entry origins H share attribution except trusted bindings',()=>{
  const origins=['router-chat','task-chat','contact-task-chat','quick-reply','dynamic-card','history-restore']
  const decisions=[]
  for(const origin of origins){
    const {plan}=routeText('把昨天的机场接送改到十点',
      {...cityOnlyPlan,origin})
    decisions.push(plan.rows.map(({key,...row})=>row))
  }
  for(const item of decisions)assert.deepEqual(item,decisions[0])
  assert.equal(decisions[0][0].decision,'CLARIFY')
  // Structured trusted action binding to an explicit visible target works.
  const actionText='调整'
  const base={actor:'user-1',conversationId:'conv-action',interactionId:'ia-1',now:Date.UTC(2027,0,1)}
  const trusted=routeText(actionText,{...cityOnlyPlan,origin:'dynamic-card',context:base,
    actions:[{actionRef:'act-update-1',...base,op:'update',ids:['plan'],
      expiresAt:base.now+60000,allowedOps:['update']}]})
  assert.equal(trusted.plan.rows[0].decision,'UPDATE_EXISTING')
  assert.equal(trusted.plan.rows[0].target,'plan')
  // Action with no target and no current binding does not silently edit current.
  const emptyAction=routeText(actionText,{...cityOnlyPlan,context:base,
    actions:[{actionRef:'act-empty',...base,op:'update',
      expiresAt:base.now+60000,allowedOps:['update']}]})
  assert.equal(emptyAction.plan.rows[0].decision,'CLARIFY')
  assert.equal(emptyAction.plan.rows[0].target,undefined)
})

test('R14.1 P1-01 bare update with empty ids and no metadata is never mutating current',()=>{
  const plan=planRoutes({v:1,messageId:'bare',origin:'task-chat',text:'改一下',
    currentId:'plan',visible:[{id:'plan',revision:3,phase:'active',allowedOps:['update','read']}],
    definitions:[],
    parts:[{key:'p',span:[0,3],op:'update',ids:[],patchRef:'patch.city.ride.time',evidenceRefs:[]}]})
  assert.equal(plan.rows[0].decision,'CLARIFY')
  assert.equal(plan.rows[0].target,undefined)
})

test('R14.1 P1-01 model candidate IDs do not form trusted target binding',()=>{
  const text='把昨天的机场接送改到十点'
  const modelParts=routeText(text,{
    ...cityOnlyPlan,
    model:()=>({parts:[{span:[0,text.length],op:'update',ids:['plan']}]})
  })
  assert.equal(modelParts.plan.rows[0].decision,'CLARIFY')
  assert.equal(modelParts.plan.rows[0].target,undefined)
  void journeyCases
})
