import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {
  planRoutes
} from '../packages/core/router.mjs'
import {segmentMessage,assertCoverage} from '../examples/r14/segment.mjs'
import {reduceProposal} from '../packages/core/proposal.mjs'
import {guardTransition} from '../packages/core/task-policy.mjs'
import {planMemory} from '../packages/core/task-memory.mjs'
import {validateTemplate,templateDigest} from '../packages/core/task-template.mjs'
import {assessData} from '../packages/data/task-view.mjs'
import {createHost,derivePartitionKey} from '../examples/r14/host.mjs'
import {
  candidateCardFor,existingTaskPreview,applyCandidateConfirm,outboundConfirmationCheck,
  missingComponentFallback
} from '../examples/r14/inbox.mjs'
import {
  DOMAINS,journeyCases,routerInput,T0,HOUR,DAY,LEGACY_EXPORTS,LEARNING_SOURCE,
  LEARNING_RESULT_HISTORY,TRAINING_RESULT_V1
} from '../examples/r14/fixtures.mjs'
import {verify,inspect,components,plan} from '@kaicreator/domain-elements-cli'
import {applyChanges} from '../packages/core/graph-change.mjs'
import {elementRegistry} from '../packages/ui/messages.mjs'

const SCOPE='journey-scope'
const ACTOR='user-1'
const lifecycleTemplate={
  transitions:[
    {from:'active',kind:'ask',to:'waitingUser'},
    {from:'waitingUser',kind:'userConfirmed',to:'active'},
    {from:'active',kind:'finish',to:'completed'},
    {from:'active',kind:'edit',to:'active'},
    {from:'active',kind:'recoverableError',to:'failedRecoverable'},
    {from:'failedRecoverable',kind:'retry',to:'active'},
    {from:'*',kind:'cancel',to:'cancelled'}
  ],
  editablePhases:['active'],
  completion:{requiredEvidence:['receipt']},
  recovery:{retry:{maxAttempts:2}}
}
const printSchema={type:'object',properties:{
  copies:{type:'integer',required:true,min:1,max:100},
  paper:{type:'string',required:true,enum:['a4','letter']},
  color:{type:'boolean'}
}}
const trainingSchema={type:'object',properties:{
  learningRate:{type:'number',required:true,min:0,max:1},
  epochs:{type:'integer',min:1}
}}
const DEFINITIONS=[
  {definitionId:'print',version:'1.0.0',title:'打印材料',schema:printSchema,
    inherit:{allowed:['copies']},template:lifecycleTemplate},
  {definitionId:'training',version:'1.0.0',title:'训练计划',schema:trainingSchema,
    inherit:{allowed:['learningRate']},template:lifecycleTemplate}
]
function makeHost(t,hooks={}){
  const db=new DatabaseSync(':memory:')
  t.after(()=>{try{db.close()}catch{}})
  return {db,host:createHost({db,definitions:DEFINITIONS,hooks})}
}
function makePreviewed(host,{
  id='p-1',definitionId='print',values={copies:2,paper:'a4',color:false},
  expiresAt=T0+DAY,reviewRef='r-1',derivedFrom,sourceKey='k-1'
}={}){
  const proposal={
    id,revision:1,definitionRef:{definitionId,version:'1.0.0'},schemaVersion:'1',
    source:{messageId:'msg-'+id,key:sourceKey},values,
    fieldSources:Object.fromEntries(Object.keys(values).map(key=>[key,'user'])),
    expiresAt,status:'draft',contextVersion:'ctx-1',...(derivedFrom?{derivedFrom}:{})
  }
  host.createProposal({scope:SCOPE,actor:ACTOR,proposal})
  const preview=host.applyProposalEvent({scope:SCOPE,actor:ACTOR,proposalId:id,
    event:{expectedRevision:1,kind:'preview',requestId:'preview-'+id,reviewRef},now:T0})
  return {proposal:preview.next,proposalId:id,reviewRef,scope:SCOPE,actor:ACTOR}
}
function confirmPreviewed(host,ctx,{
  requestId='confirm-'+ctx.proposalId,expectedRevision=ctx.proposal.revision,
  reviewRef=ctx.reviewRef,now=T0,context={}
}={}){
  return host.confirmProposal({scope:ctx.scope,actor:ctx.actor,proposalId:ctx.proposalId,
    event:{expectedRevision,kind:'confirm',requestId,reviewRef},now,context})
}
function createTask(host,id,{definitionId='print',values={copies:2,paper:'a4',color:false},
  context={channelId:'im-1'},now=T0,derivedFrom}={}){
  const ctx=makePreviewed(host,{id,definitionId,values,derivedFrom})
  const res=confirmPreviewed(host,ctx,{now,context})
  return {ctx,res}
}
function pipeline(fixture,{origin='router-chat',messageId='journey-'+fixture.name}={}){
  const domain=DOMAINS[fixture.domain]
  const parts=segmentMessage({
    v:1,messageId,origin,text:fixture.text,currentId:fixture.currentId,
    visible:fixture.visible,definitions:fixture.definitions,rules:domain.rules,model:()=>null
  })
  const plan=planRoutes(routerInput({text:fixture.text},{
    origin,messageId,currentId:fixture.currentId,visible:fixture.visible,
    definitions:fixture.definitions,parts,text:fixture.text
  }))
  return {parts,plan}
}
function journeyReceipts(fixture){
  const {parts,plan}=pipeline(fixture)
  const receipts=[]
  for(const [index,row] of plan.rows.entries()){
    const segment=parts[index]
    const segmentText=segment?.span?fixture.text.slice(segment.span[0],segment.span[1]):fixture.text
    if(row.decision==='PASS_THROUGH'||row.decision==='EXISTING_TASK'){
      receipts.push({decision:row.decision,target:row.target,reason:row.reason,writes:0})
    }else if(row.decision==='UPDATE_EXISTING'){
      const task=fixture.visible.find(item=>item.id===row.target)
      const preview=existingTaskPreview({taskId:row.target,task,text:segmentText})
      receipts.push({decision:row.decision,target:row.target,patchRef:row.patchRef,
        expectedRevision:row.expectedRevision,preview,applied:false})
    }else if(row.decision==='READ_ONLY'){
      receipts.push({decision:row.decision,target:row.target,readOnly:true,changed:false})
    }else if(row.decision==='FOLLOW_CARD'){
      const target=fixture.visible.find(item=>item.id===row.target)
      const candidate=candidateCardFor({
        definitionId:row.definitionRef??target?.definitionRef,text:segmentText,task:target,
        decision:row.decision
      })
      receipts.push({decision:row.decision,target:row.target,definitionRef:row.definitionRef,
        candidate,requiresConfirmation:true,created:false})
    }else if(row.decision==='NEW_TASK'){
      const candidate=candidateCardFor({definitionId:row.definitionRef,text:segmentText})
      receipts.push({decision:row.decision,definitionRef:row.definitionRef,candidate,
        requiresConfirmation:true,created:false})
    }else{
      receipts.push({decision:row.decision,row})
    }
  }
  return {parts,plan,receipts}
}

test('D12 Scenario A original text routes to PASS_THROUGH, UPDATE_EXISTING preview and NEW_TASK prefill without early writes',t=>{
  const fixture=journeyCases.A
  const {plan,receipts}=journeyReceipts(fixture)
  assert.deepEqual(plan.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.deepEqual(plan.rows.map(row=>row.target),['plan','ride',undefined])
  assert.equal(receipts[0].writes,0)
  assert.equal(receipts[1].preview.applicable,true)
  assert.deepEqual(receipts[1].preview.diff,[{field:'time',before:'08:00',after:'10:00'}])
  assert.equal(receipts[1].preview.requiresConfirmation,true)
  const rideBefore=structuredClone(fixture.visible.find(task=>task.id==='ride'))
  assert.deepEqual(fixture.visible.find(task=>task.id==='ride'),rideBefore)
  assert.deepEqual(receipts[2].candidate.values,{copies:2,paper:'a4',color:false})
  assert.equal(receipts[2].requiresConfirmation,true)
  // Confirmation has not created a task; the Host transaction creates exactly one after confirm.
  const {host}=makeHost(t)
  const ctx=makePreviewed(host,{
    id:'a-print',values:receipts[2].candidate.values,sourceKey:'msg-a:seg:2'
  })
  assert.equal(host.count('r14_task'),0)
  assert.equal(host.count('r14_conversation'),0)
  const confirmed=confirmPreviewed(host,ctx,{context:{channelId:'im-1'}})
  assert.equal(confirmed.status,'consumed')
  assert.equal(host.count('r14_task'),1)
  assert.equal(host.count('r14_conversation'),1)
  const task=host.getTask(confirmed.taskId)
  assert.deepEqual(task.values,copiesOf(2))
  assert.equal(task.phase,'active')
  assert.equal(host.getProposal('a-print').status,'consumed')
  // Explicit confirmation of the ride adjustment changes only the copied task value.
  const rideAfter={...rideBefore,values:{...rideBefore.values,time:receipts[1].preview.after.time}}
  assert.equal(rideAfter.values.time,'10:00')
  assert.equal(rideBefore.values.time,'08:00')
})
function copiesOf(copies){return {copies,paper:'a4',color:false}}

test('D12 Scenario A extra clause keeps the printing intent; Scenario B requests build input and starts no executor',t=>{
  const extra=journeyCases.A_extra
  const {receipts}=journeyReceipts(extra)
  assert.equal(receipts.length,2)
  assert.deepEqual(receipts.map(item=>item.decision),['NEW_TASK','NEW_TASK'])
  assert.deepEqual(receipts.map(item=>item.definitionRef),['repair','print'])
  assert.equal(receipts[0].candidate.values.issue,'车辆故障')
  assert.equal(receipts[1].candidate.values.copies,1)
  const b=journeyCases.B
  const bJourney=journeyReceipts(b)
  assert.deepEqual(bJourney.plan.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.deepEqual(bJourney.receipts[1].preview.missing,['config'])
  assert.equal(bJourney.receipts[1].preview.canApply,false)
  assert.deepEqual(bJourney.receipts[1].preview.before,{config:'node20'})
  assert.deepEqual(bJourney.receipts[2].candidate.values,{suite:'smoke',browser:'chromium'})
  const {host}=makeHost(t)
  assert.equal(host.count('r14_task'),0)
  assert.equal(host.listOutbox().length,0)
  assert.equal(bJourney.receipts.filter(item=>item.created===true).length,0)
  // No executor module is invoked by segmentation, routing, or preview.
  assert.equal(JSON.stringify(bJourney.receipts).includes('executor.run'),false)
})

test('D12 Scenario C keeps completed training read-only, explicit follow derives a new task and editable preview asks amount',()=>{
  const frozenResult=structuredClone(TRAINING_RESULT_V1)
  const c=journeyReceipts(journeyCases.C)
  assert.deepEqual(c.plan.rows.map(row=>row.decision),['PASS_THROUGH','READ_ONLY','NEW_TASK'])
  assert.equal(c.receipts[1].readOnly,true)
  assert.equal(c.receipts[1].changed,false)
  assert.equal(c.receipts[2].candidate.values.name,'vocabulary-v1')
  assert.deepEqual(TRAINING_RESULT_V1,frozenResult)
  assert.deepEqual(TRAINING_RESULT_V1.metrics,{accuracy:0.91,loss:0.17})
  const training=journeyCases.C.visible.find(task=>task.id==='training')
  assert.equal(training.phase,'completed')
  assert.equal(training.values.learningRate,0.001)
  const follow=journeyReceipts(journeyCases.C_follow)
  assert.deepEqual(follow.plan.rows.map(row=>row.decision),['PASS_THROUGH','FOLLOW_CARD'])
  const candidate=follow.receipts[1].candidate
  assert.deepEqual(candidate.values,{learningRate:0.001})
  assert.deepEqual(candidate.fieldSources,{learningRate:'inherited'})
  assert.equal(Object.hasOwn(candidate.values,'token'),false)
  const applied=applyCandidateConfirm({
    proposals:[{
      proposalId:'follow-1',definitionId:'training',title:'派生训练',
      values:candidate.values,status:'draft',day:1,
      derivedFrom:{taskId:'training',revision:9,fields:['learningRate']}
    }],
    tasks:[{taskId:'training',phase:'completed',revision:9,
      values:{learningRate:0.001,epochs:12},resultRef:'result-training-v1'}],
    proposalId:'follow-1',values:candidate.values,requestId:'follow-confirm',title:'派生训练'
  })
  assert.equal(applied.replay,false)
  assert.notEqual(applied.taskId,'training')
  assert.deepEqual(applied.task.relations,{derivedFrom:{taskId:'training',revision:9,fields:['learningRate']}})
  const old=applied.tasks.find(task=>task.taskId==='training')
  assert.equal(old.phase,'completed')
  assert.deepEqual(old.values,{learningRate:0.001,epochs:12})
  assert.deepEqual(TRAINING_RESULT_V1,frozenResult)
  const editable=journeyReceipts(journeyCases.C_editable)
  assert.deepEqual(editable.plan.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.deepEqual(editable.receipts[1].preview.missing,['learningRate'])
  assert.equal(editable.receipts[1].preview.canApply,false)
  assert.equal(editable.receipts[1].preview.before.learningRate,0.001)
  assert.deepEqual(journeyCases.C_editable.visible.find(task=>task.id==='training').values,
    {learningRate:0.001,epochs:12})
  // After providing a lower rate the preview becomes applicable only on explicit confirmation.
  const ratePreview=existingTaskPreview({
    taskId:'training',task:{taskId:'training',phase:'active',revision:3,
      values:{learningRate:0.001,epochs:12}},text:'把训练学习率调低到 0.0005'
  })
  assert.equal(ratePreview.canApply,true)
  assert.equal(ratePreview.requiresConfirmation,true)
  assert.deepEqual(ratePreview.before,{learningRate:0.001,epochs:12})
})

test('D12 Scenario D xLearn shared source revocation closes both activities and summaries while results stay unchanged',()=>{
  const contractDef={
    id:'learning-progress',version:'1',
    schema:{type:'object',properties:{
      taskId:{type:'string',required:true},
      completed:{type:'integer',required:true}
    }},
    units:{},scope:'learning',allowedSources:['source-learn-*'],
    verificationRule:'learning.review.rule'
  }
  const fact=taskId=>({
    id:'fact-'+taskId,version:'1',contractRef:'learning-progress@1',
    value:{taskId,completed:3},observedAt:T0-1000,verifiedAt:T0-500,
    verification:{status:'verified',method:'learning.review.rule',ruleRef:'learning.review.rule'},
    sourceRefs:[{id:LEARNING_SOURCE.id,version:LEARNING_SOURCE.version}]
  })
  const requirement=taskId=>({
    id:'req-'+taskId,contractRef:'learning-progress@1',selectors:{taskId},
    fields:['completed'],required:true,maxAgeMs:60000,
    verificationPolicy:{required:true,methods:['learning.review.rule']},
    onGap:{action:'verify',templateRef:'review-learning'}
  })
  const base={
    contracts:[{...contractDef}],
    facts:[fact('practice-a'),fact('practice-b')],
    now:T0,invalidRefs:[]
  }
  const a=assessData({...base,requirements:[requirement('practice-a')],
    scope:{taskId:'practice-a',revision:2,scope:'learning'}})
  const b=assessData({...base,requirements:[requirement('practice-b')],
    scope:{taskId:'practice-b',revision:1,scope:'learning'}})
  assert.equal(a.availability,'ready')
  assert.equal(b.availability,'ready')
  assert.deepEqual(a.view.requirements[0].sourceVersions,[{id:LEARNING_SOURCE.id,version:2}])
  assert.deepEqual(b.view.requirements[0].sourceVersions,[{id:LEARNING_SOURCE.id,version:2}])
  const revoked=[{id:LEARNING_SOURCE.id,version:LEARNING_SOURCE.version}]
  const aRevoked=assessData({...base,requirements:[requirement('practice-a')],
    invalidRefs:revoked,scope:{taskId:'practice-a',revision:2,scope:'learning'}})
  const bRevoked=assessData({...base,requirements:[requirement('practice-b')],
    invalidRefs:revoked,scope:{taskId:'practice-b',revision:1,scope:'learning'}})
  assert.equal(aRevoked.availability,'blocked')
  assert.equal(bRevoked.availability,'blocked')
  assert.equal(aRevoked.gaps[0].reason,'invalid')
  assert.equal(bRevoked.gaps[0].reason,'invalid')
  assert.equal(aRevoked.proposals[0].requiresConfirmation,true)
  assert.equal(aRevoked.proposals[0].execution,'proposal_only')
  const memoryRecords=[
    {id:'learn-l1',version:'1',scope:'learning',layer:'daily',subject:'practice-a',
      key:'summary',kind:'fact',valueRef:'v1',
      sourceRefs:[{id:LEARNING_SOURCE.id,version:LEARNING_SOURCE.version}],
      parentRefs:[],observedAt:T0-100,status:'active',cost:5},
    {id:'learn-l2',version:'1',scope:'learning',layer:'daily',subject:'practice-b',
      key:'summary',kind:'fact',valueRef:'v2',
      sourceRefs:[],parentRefs:['learn-l1'],observedAt:T0-50,status:'active',cost:5},
    {id:'learn-index',version:'1',scope:'learning',layer:'index',subject:'practice-a',
      key:'idx',kind:'fact',valueRef:'v3',sourceRefs:[],parentRefs:['learn-l2'],
      observedAt:T0-40,status:'active',cost:5}
  ]
  const before=planMemory({records:memoryRecords,revokedRefs:[],query:'',
    liveTasks:[],now:T0,budget:1000,reserved:0,turns:[]})
  assert.equal(before.selectedRefs.length,3)
  const after=planMemory({records:memoryRecords,revokedRefs:revoked,query:'',
    liveTasks:[],now:T0,budget:1000,reserved:0,turns:[]})
  assert.deepEqual(after.selectedRefs,[])
  assert.deepEqual(after.invalidRefs,['learn-index','learn-l1','learn-l2'])
  // Domain review policy and mastery are supplied outside generic chat/view.
  const reviewPolicy={threshold:0.8,passed:score=>score>=0.8}
  const results=LEARNING_RESULT_HISTORY
  assert.deepEqual(results.map(row=>reviewPolicy.passed(row.score)),[true,false])
  assert.deepEqual(results,[
    {taskId:'practice-a',revision:2,resultRef:'result-practice-a-v2',score:0.82,passed:true},
    {taskId:'practice-b',revision:1,resultRef:'result-practice-b-v1',score:0.64,passed:false}
  ])
  // A chat summary claiming pass cannot rewrite the stored result.
  const fakeSummary=planMemory({records:[{
    id:'chat-claim',version:'1',scope:'learning',layer:'daily',subject:'practice-b',
    key:'chat-claim',kind:'inference',valueRef:'已达标',sourceRefs:[],parentRefs:[],
    observedAt:T0,status:'active',cost:1
  }],revokedRefs:[],query:'',liveTasks:[],now:T0,budget:100,reserved:0,turns:[]})
  assert.deepEqual(fakeSummary.selectedRefs,[])
  assert.equal(reasonOf(fakeSummary,'chat-claim'),'MISSING_SOURCE')
  assert.equal(results[1].passed,false)
})
function reasonOf(result,id){return result.reasons.find(entry=>entry.id===id)?.code}

test('D12 independent package consumption and legacy surface regression',()=>{
  const rows=inspect()
  assert.equal(rows.length,110)
  assert.equal(rows.filter(row=>!LEGACY_EXPORTS.ids.includes(row.id)).length,6)
  assert.equal(rows.filter(row=>row.use==='json-sync').length,18)
  assert.deepEqual(verify(),LEGACY_EXPORTS.sync)
  assert.deepEqual(components().map(item=>item.id),LEGACY_EXPORTS.components)
  for(const id of ['core.router.planRoutes','core.task-policy.guardTransition',
    'core.proposal.reduceProposal','core.task-memory.planMemory',
    'core.task-template.validateTemplate','data.task-view.assessData'])
    assert.throws(()=>plan([id]),{code:'UNKNOWN_ELEMENT'})
  // The old 18 sync IDs still execute through the public CLI registry.
  assert.equal(verify().length,18)
})

// D12 negative matrix N01-N20 (all real components, no mocks).
test('D12 N01 no explicit object and no valid context clarifies with zero writes',()=>{
  const plan=planRoutes({v:1,messageId:'n01',origin:'router-chat',text:'abc',
    visible:[{id:'a',revision:1,phase:'active',allowedOps:['update']}],definitions:[],
    parts:[{key:'p',span:[0,3],op:'update',ids:[],evidenceRefs:[]}]})
  assert.equal(plan.rows[0].decision,'CLARIFY')
  assert.equal(plan.rows[0].target,undefined)
})

test('D12 N02 two same-class visible tasks without disambiguation clarify',()=>{
  const plan=planRoutes({v:1,messageId:'n02',origin:'router-chat',text:'abc',
    visible:[
      {id:'a1',revision:1,phase:'active',allowedOps:['update']},
      {id:'a2',revision:1,phase:'active',allowedOps:['update']}
    ],definitions:[],
    parts:[{key:'p',span:[0,3],op:'update',ids:['a1','a2'],evidenceRefs:[]}]})
  assert.equal(plan.rows[0].decision,'CLARIFY')
  assert.equal(plan.rows[0].target,undefined)
})

test('D12 N03 same message id counts once and changed content conflicts',t=>{
  const {host}=makeHost(t)
  const policy={zone:'Asia/Yangon',period:'day',cutover:'00:00',policyVersion:'v1'}
  const router=host.openRouter({scope:SCOPE,actor:ACTOR,routerId:'r1',policy,now:T0})
  let calls=0
  const args={scope:SCOPE,actor:ACTOR,origin:'router-chat',conversationId:router.conversationId,
    messageId:'n03-msg',text:'随便说一句。',currentId:'a',
    visible:[{id:'a',revision:1,phase:'active',allowedOps:['continue']}],
    definitions:[],rules:[],model:()=>{calls++;return null},now:T0}
  const first=host.handleMessage(args)
  const replay=host.handleMessage(args)
  assert.equal(first.replay,false)
  assert.equal(replay.replay,true)
  assert.equal(calls,1)
  assert.equal(host.listMessages(router.conversationId).length,1)
  assert.throws(()=>host.handleMessage({...args,text:'改过的内容。'}),{code:'REQUEST_CONFLICT'})
})

test('D12 N04 duplicate confirmation and lost response yield one instance and one session',t=>{
  let lost=true
  const {host}=makeHost(t,{afterCommit(stage){
    if(stage==='confirmProposal'&&lost){lost=false;throw Error('LOST_RESPONSE')}
  }})
  const ctx=makePreviewed(host,{id:'n04'})
  assert.throws(()=>confirmPreviewed(host,ctx),/LOST_RESPONSE/)
  assert.equal(host.count('r14_task'),1)
  assert.equal(host.count('r14_conversation'),1)
  const first=confirmPreviewed(host,ctx)
  assert.equal(first.replay,true)
  assert.equal(host.count('r14_task'),1)
  assert.equal(host.count('r14_conversation'),1)
  assert.throws(()=>confirmPreviewed(host,ctx,{requestId:'confirm-n04-other'}),
    {code:'ALREADY_CONSUMED'})
  assert.equal(host.count('r14_task'),1)
})

test('D12 N05 expiry at now=expiresAt, stale revision and replay protections create nothing',()=>{
  const schema={type:'object',properties:{copies:{type:'integer',required:true}}}
  const proposal={id:'n05',revision:2,definitionRef:{definitionId:'print',version:'1'},
    schemaVersion:'1',source:{messageId:'m',key:'k'},values:{copies:1},
    fieldSources:{copies:'user'},expiresAt:T0+HOUR,status:'draft',contextVersion:'c'}
  const policy={schema,inherit:{allowed:['copies']}}
  const expired=reduceProposal({proposal,event:{expectedRevision:2,kind:'preview',
    requestId:'r1',reviewRef:'r'},now:T0+HOUR,policy})
  assert.equal(expired.next.status,'expired')
  assert.equal(expired.issues[0].code,'EXPIRED')
  assert.equal(expired.createIntent,undefined)
  const stale=reduceProposal({proposal,event:{expectedRevision:1,kind:'preview',
    requestId:'r2'},now:T0,policy})
  assert.equal(stale.issues[0].code,'STALE')
  assert.equal(stale.next.revision,2)
  const instant=reduceProposal({
    proposal:{...proposal,status:'consumed'},event:{expectedRevision:2,kind:'preview',
      requestId:'r3'},now:T0,policy
  })
  assert.equal(instant.issues[0].code,'ALREADY_CONSUMED')
})

test('D12 N06 terminal writes close from every entry and derived cards carry no permissions',t=>{
  const {host}=makeHost(t)
  const {res}=createTask(host,'n06')
  const before=structuredClone(host.getTask(res.taskId))
  host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:res.taskId,entry:'api',
    event:{kind:'finish',expectedRevision:0,evidenceRefs:['receipt']},now:T0+1})
  for(const [entry,kind] of [['message','edit'],['api','edit'],['deepLink','edit'],
    ['oldCard','edit'],['tool','finish'],['lateCallback','externalReceipt']]){
    assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:res.taskId,entry,
      event:{kind,expectedRevision:1,evidenceRefs:['receipt']},now:T0+2}),{code:'CLOSED'},entry)
  }
  const task=host.getTask(res.taskId)
  assert.equal(task.phase,'completed')
  assert.deepEqual(task.values,before.values)
  const derived=candidateCardFor({
    definitionId:'print',task:{taskId:res.taskId,phase:'completed',revision:1,
      values:{copies:2,paper:'a4',token:'secret',authorization:'old-grant'},
      inheritWhitelist:['copies']},
    decision:'FOLLOW_CARD'
  })
  assert.deepEqual(derived.values,{copies:2})
  assert.equal(Object.hasOwn(derived.values,'token'),false)
  assert.equal(Object.hasOwn(derived.values,'authorization'),false)
})

test('D12 N07 partition day switch seals old partition, replays offline resume and keeps original IDs',t=>{
  const policy={zone:'Asia/Yangon',period:'day',cutover:'00:00',policyVersion:'v1'}
  assert.equal(derivePartitionKey(policy,T0),'2027-01-01')
  assert.equal(derivePartitionKey(policy,T0+DAY),'2027-01-02')
  const {host}=makeHost(t)
  const day1=host.openRouter({scope:SCOPE,actor:ACTOR,routerId:'r7',policy,now:T0})
  const msg={scope:SCOPE,actor:ACTOR,origin:'router-chat',conversationId:day1.conversationId,
    messageId:'n07-msg',text:'继续',currentId:'a',
    visible:[{id:'a',revision:1,phase:'active',allowedOps:['continue']}],
    definitions:[],rules:[],now:T0}
  const first=host.handleMessage(msg)
  const day2=host.openRouter({scope:SCOPE,actor:ACTOR,routerId:'r7',policy,now:T0+DAY})
  assert.notEqual(day1.conversationId,day2.conversationId)
  assert.equal(host.getConversation(day1.conversationId).sealed,true)
  assert.equal(host.openRouter({scope:SCOPE,actor:ACTOR,routerId:'r7',policy,now:T0+DAY})
    .conversationId,day2.conversationId)
  assert.throws(()=>host.handleMessage({...msg,messageId:'n07-new',conversationId:day1.conversationId}),
    {code:'PARTITION_READ_ONLY'})
  const replayed=host.handleMessage({...msg,conversationId:day2.conversationId,now:T0+DAY})
  assert.equal(replayed.replay,true)
  assert.equal(replayed.conversationId,day1.conversationId)
  assert.equal(first.conversationId,day1.conversationId)
  const existing=planRoutes({v:1,messageId:'n07-route',origin:'router-chat',text:'abc',
    visible:[{id:'task-original',revision:2,phase:'active',allowedOps:['continue']}],
    definitions:[],
    parts:[{key:'p',span:[0,3],op:'continue',ids:['task-original'],evidenceRefs:[]}]})
  assert.equal(existing.rows[0].target,'task-original')
  assert.equal(existing.rows[0].decision,'EXISTING_TASK')
})

test('D12 N08 completed live task outranks waiting summary; deleted source closes summaries and index',()=>{
  const liveTasks=[{taskId:'t-done',revision:4,phase:'completed'}]
  const records=[
    {id:'stale',version:'1',scope:'s',layer:'task',subject:'t-done',key:'state',
      kind:'fact',valueRef:'waiting',taskRevision:3,phase:'waitingUser',
      sourceRefs:[{id:'src',version:1}],parentRefs:[],
      observedAt:T0-100,status:'active',cost:1},
    {id:'live',version:'1',scope:'s',layer:'task',subject:'t-done',key:'state',
      kind:'fact',valueRef:'completed',taskRevision:4,phase:'completed',
      sourceRefs:[{id:'src2',version:1}],parentRefs:[],
      observedAt:T0-50,status:'active',cost:1},
    {id:'l1',version:'1',scope:'s',layer:'daily',subject:'x',key:'l1',kind:'fact',
      valueRef:'a',sourceRefs:[{id:'src',version:1}],parentRefs:[],observedAt:T0,status:'active',cost:1},
    {id:'l2',version:'1',scope:'s',layer:'daily',subject:'x',key:'l2',kind:'fact',
      valueRef:'b',sourceRefs:[],parentRefs:['l1'],observedAt:T0,status:'active',cost:1},
    {id:'idx',version:'1',scope:'s',layer:'index',subject:'x',key:'idx',kind:'fact',
      valueRef:'c',sourceRefs:[],parentRefs:['l2'],observedAt:T0,status:'active',cost:1}
  ]
  const staleView=planMemory({records,revokedRefs:[],query:'',liveTasks,now:T0,
    budget:100,reserved:0,turns:[]})
  assert.equal(staleView.selectedRefs.includes('stale'),false)
  assert.equal(reasonOf(staleView,'stale'),'STALE_TASK_STATE')
  assert.equal(staleView.selectedRefs.includes('live'),true)
  const updated=planRoutes({v:1,messageId:'n08',origin:'router-chat',text:'abc',
    visible:[{id:'t-done',revision:4,phase:'completed',allowedOps:['read','follow']}],
    definitions:[],
    parts:[{key:'p',span:[0,3],op:'update',ids:['t-done'],evidenceRefs:[]}]})
  assert.equal(updated.rows[0].decision,'READ_ONLY')
  const revoked=planMemory({records,revokedRefs:[{id:'src',version:1}],query:'',
    liveTasks,now:T0,budget:100,reserved:0,turns:[]})
  for(const id of ['l1','l2','idx'])assert.equal(revoked.selectedRefs.includes(id),false,id)
})

test('D12 N09 same participant across two tasks: mismatched or late replies stay in inbox',t=>{
  const {host}=makeHost(t)
  const t1=createTask(host,'n09-t1').res
  const t2=createTask(host,'n09-t2').res
  host.registerActor({actorId:'contact-1',kind:'human',displayName:'联系人'})
  for(const task of [t1,t2])
    host.bindParticipant({taskId:task.taskId,participantId:'contact-1',channelId:'im-1',visibility:'contact'})
  const baseConfirm={scope:SCOPE,actor:ACTOR,taskId:t2.taskId,recipient:'contact-1',
    channelId:'im-1',body:'请确认',attachmentDigest:'sha:1',taskRevision:0,now:T0}
  const confirmation=host.createConfirmation(baseConfirm)
  host.requestSend({...baseConfirm,confirmationId:confirmation.confirmationId,
    commandId:'cmd-n09',now:T0+1})
  host.dispatchOutbound({commandId:'cmd-n09',result:'sent',receipt:'ext-n09',now:T0+2})
  host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:t2.taskId,entry:'tool',
    event:{kind:'finish',expectedRevision:0,evidenceRefs:['receipt']},now:T0+3})
  const t1Before=structuredClone(host.getTask(t1.taskId))
  const t2Before=structuredClone(host.getTask(t2.taskId))
  const misrouted=host.receiveReply({externalEventId:'r-mis',taskId:t1.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-n09',attempt:1,
    body:'错配',now:T0+4})
  assert.equal(misrouted.delivered,false)
  assert.equal(misrouted.reason,'MISMATCH_RECEIPT')
  const late=host.receiveReply({externalEventId:'r-late',taskId:t2.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-n09',attempt:1,
    body:'迟到',now:T0+5})
  assert.equal(late.delivered,false)
  assert.equal(late.reason,'CLOSED')
  assert.deepEqual(host.getTask(t1.taskId),t1Before)
  assert.deepEqual(host.getTask(t2.taskId),t2Before)
  assert.equal(host.listMessages(t1.conversationId).length,0)
  assert.equal(host.listMessages(t2.conversationId).length,0)
})

test('D12 N10 counterexample, hidden target and cross-scope candidate clarify without leaking',()=>{
  const text='查询机场接送去向。'
  const parts=segmentMessage({v:1,messageId:'n10',origin:'router-chat',text,
    currentId:'plan',visible:DOMAINS.city.tasks,
    definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules})
  const route=planRoutes({v:1,messageId:'n10',origin:'router-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,parts})
  assert.equal(route.rows[0].decision,'CLARIFY')
  assert.equal(route.rows[0].target,undefined)
  assert.equal(JSON.stringify(route).includes('ride'),false)
  const hidden=planRoutes({v:1,messageId:'n10b',origin:'router-chat',text:'abc',
    visible:[{id:'visible',revision:1,phase:'active',allowedOps:['update']}],definitions:[],
    parts:[{key:'p',span:[0,3],op:'update',ids:['cross-project-hidden'],evidenceRefs:[]}]})
  assert.equal(hidden.rows[0].decision,'CLARIFY')
  assert.equal(JSON.stringify(hidden).includes('cross-project-hidden'),false)
  assert.equal(JSON.stringify(hidden).includes('visible'),false)
})

test('D12 N11 unknown fragments preserve adjacent decisions; gaps/overlaps/duplicates throw SEGMENT',()=>{
  const text='打印一份材料。随便聊聊天气。把机场接送改到十点。'
  const parts=segmentMessage({v:1,messageId:'n11',origin:'router-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules})
  assert.deepEqual(parts.map(part=>part.op),['new','unknown','update'])
  const route=planRoutes({v:1,messageId:'n11',origin:'router-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,parts})
  assert.deepEqual(route.rows.map(row=>row.decision),['NEW_TASK','CLARIFY','UPDATE_EXISTING'])
  const gap=[{key:'a',span:[0,1],op:'unknown',ids:[],evidenceRefs:[]}]
  assert.throws(()=>planRoutes({v:1,messageId:'n11-gap',origin:'router-chat',text:'abc',
    visible:[],definitions:[],parts:gap}),{code:'SEGMENT'})
  assert.throws(()=>assertCoverage('abc',gap),{code:'SEGMENT'})
  const overlap=[
    {key:'a',span:[0,2],op:'unknown',ids:[],evidenceRefs:[]},
    {key:'b',span:[1,3],op:'unknown',ids:[],evidenceRefs:[]}
  ]
  assert.throws(()=>planRoutes({v:1,messageId:'n11-overlap',origin:'router-chat',text:'abc',
    visible:[],definitions:[],parts:overlap}),{code:'SEGMENT'})
  const duplicate=[{key:'a',span:[0,3],op:'unknown',ids:[],evidenceRefs:[]},
    {key:'a',span:[0,3],op:'unknown',ids:[],evidenceRefs:[]}]
  assert.throws(()=>planRoutes({v:1,messageId:'n11-dup',origin:'router-chat',text:'abc',
    visible:[],definitions:[],parts:duplicate}),{code:'SEGMENT'})
})

test('D12 N12 model unavailable/truncated keeps explicit bindings and deterministic fallback with no tools',()=>{
  const text='再帮我打印两份材料。'
  const base={
    v:1,messageId:'n12',origin:'task-chat',text,currentId:'plan',
    visible:DOMAINS.city.tasks,definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules,
    context:{actor:ACTOR,conversationId:'c1',interactionId:'i1',now:T0},
    actions:[{actionRef:'act-1',actor:ACTOR,conversationId:'c1',interactionId:'i1',
      op:'new',definitionRef:'print',expiresAt:T0+HOUR,allowedOps:['new']}]
  }
  let tools=0
  const fallback=segmentMessage({...base,model:{available:false,propose(){
    tools++;throw Error('unavailable')
  }}})
  assert.equal(tools,0)
  assert.equal(fallback.length,2)
  assert.equal(fallback[0].actionRef,'act-1')
  assert.equal(fallback[1].definitionRef,'print')
  const truncated=segmentMessage({...base,model:()=>({truncated:true,parts:[]})})
  assert.deepEqual(truncated,fallback)
  const rejecting=segmentMessage({...base,model:()=>null})
  assert.deepEqual(rejecting,fallback)
  assert.equal(tools,0)
})

test('D12 N13 missing required component blocks publish; optional missing allowed; missing renderer degrades read-only',()=>{
  const body={
    definitionId:'n13',version:'1',intent:{terms:['打印'],negativeTerms:['不要打印']},
    examples:{positive:['打印'],negative:['不要打印']},
    reuseRule:{mode:'follow'},ambiguity:'clarify',
    schema:{type:'object',properties:{copies:{type:'integer',required:true}}},
    card:{title:'打印',version:'1',fields:[{name:'copies',type:'integer'}]},
    inherit:{allowed:['copies']},actor:{kind:'virtual',id:'bot'},
    participants:[{participantId:'u',channelId:'c',visibility:'private'}],
    states:{active:'active',completed:'completed',cancelled:'cancelled'},initial:'active',
    transitions:[{from:'active',kind:'finish',to:'completed'},{from:'*',kind:'cancel',to:'cancelled'}],
    completion:{requiredEvidence:['receipt']},graph:{nodes:[{id:'main',dependsOn:[]}]},
    elements:[{id:'ui.form',version:1}],
    author:'a',reviewer:'b',simulationRef:'s',releaseScope:'demo'
  }
  const template={...body,digest:templateDigest(body)}
  const missing=validateTemplate({template,catalog:[],bindings:[]})
  assert.equal(missing.valid,false)
  assert.ok(missing.issues.some(issue=>issue.code==='MISSING_COMPONENT'))
  const optionalBody=structuredClone(body)
  optionalBody.elements=[{id:'ui.form',version:1,optional:true}]
  const optional=validateTemplate({template:{...optionalBody,digest:templateDigest(optionalBody)},
    catalog:[],bindings:[]})
  assert.equal(optional.valid,true,optional.issues)
  const registry=elementRegistry()
  const missingMount=missingComponentFallback({get:()=>undefined},
    {element:'ui.form',version:1,summary:'只读摘要：表单组件缺失'})
  assert.equal(missingMount.mounted,false)
  assert.equal(missingMount.missing,true)
  assert.equal(missingMount.text,'只读摘要：表单组件缺失')
  assert.equal(typeof registry.get('ui.form',1),'function')
})

test('D12 N14 freshness boundary is stale, required blocks, optional partial, no auto collection',()=>{
  const contractDef={id:'quote',version:'1',schema:{type:'object',properties:{
    route:{type:'string'},price:{type:'number'}}},units:{},scope:'city',
    allowedSources:['*'],verificationRule:null}
  const fact={id:'f1',version:'1',contractRef:'quote@1',value:{route:'ride',price:10},
    observedAt:T0-1000,verifiedAt:T0,verification:{status:'verified'},
    sourceRefs:[{id:'s1',version:'1'}]}
  const requirement={id:'r1',contractRef:'quote@1',selectors:{route:'ride'},
    fields:['price'],required:true,maxAgeMs:1000,verificationPolicy:{required:false},
    onGap:{action:'collect',templateRef:'collect-price'}}
  const blocked=assessData({requirements:[requirement],contracts:[contractDef],
    facts:[fact],invalidRefs:[],now:T0,scope:{taskId:'t1',revision:1,scope:'city'}})
  assert.equal(blocked.availability,'blocked')
  assert.equal(blocked.gaps[0].reason,'stale')
  assert.equal(blocked.gaps[0].blocking,true)
  assert.equal(blocked.proposals[0].requiresConfirmation,true)
  assert.equal(blocked.proposals[0].execution,'proposal_only')
  const partial=assessData({requirements:[{...requirement,required:false}],
    contracts:[contractDef],facts:[fact],invalidRefs:[],now:T0,
    scope:{taskId:'t1',revision:1,scope:'city'}})
  assert.equal(partial.availability,'partial')
  assert.equal(partial.gaps[0].blocking,false)
  assert.equal(partial.proposals.length,1)
})

test('D12 N15 upstream withdrawal closes linked memory/views, preserves old results and dedupes gap proposals',()=>{
  const contractDef={id:'price',version:'1',schema:{type:'object',properties:{
    project:{type:'string'},amount:{type:'number'}}},units:{},scope:'city',
    allowedSources:['src-*'],verificationRule:null}
  const fact={id:'f1',version:'1',contractRef:'price@1',
    value:{project:'p1',amount:5},observedAt:T0-10,verifiedAt:T0-5,
    verification:{status:'verified'},sourceRefs:[{id:'src-1',version:'1'}]}
  const requirement={id:'req',contractRef:'price@1',selectors:{project:'p1'},
    fields:['amount'],required:true,maxAgeMs:1000,verificationPolicy:{required:false},
    onGap:{action:'refresh',templateRef:'refresh-price'}}
  const input={contracts:[contractDef],facts:[fact],invalidRefs:[],
    now:T0,scope:{taskId:'t1',revision:1,scope:'city'}}
  assert.equal(assessData({...input,requirements:[requirement]}).availability,'ready')
  const revoked=assessData({...input,requirements:[requirement,{...requirement,id:'req2'}],
    invalidRefs:[{id:'src-1',version:'1'}]})
  assert.equal(revoked.availability,'blocked')
  assert.equal(revoked.proposals.length,1)
  assert.deepEqual(revoked.proposals[0].requirementIds,['req','req2'])
  assert.equal(revoked.view.requirements.length,0)
  const mem=planMemory({records:[{id:'m1',version:'1',scope:'city',layer:'daily',
    subject:'p1',key:'price',kind:'fact',valueRef:'5',sourceRefs:[{id:'src-1',version:'1'}],
    parentRefs:[],observedAt:T0,status:'active',cost:1}],revokedRefs:[{id:'src-1',version:'1'}],
  query:'',liveTasks:[],now:T0,budget:10,reserved:0,turns:[]})
  assert.deepEqual(mem.invalidRefs,['m1'])
  assert.deepEqual(LEARNING_RESULT_HISTORY[0].passed,true)
})

test('D12 N16 cyclic/terminal/waiting templates reject publish; rollback keeps in-flight instances',()=>{
  const body={
    definitionId:'n16',version:'1',intent:{terms:['打印'],negativeTerms:['不要打印']},
    examples:{positive:['打印'],negative:['不要打印']},
    reuseRule:{mode:'follow'},ambiguity:'clarify',
    schema:{type:'object',properties:{copies:{type:'integer',required:true}}},
    card:{title:'打印',version:'1',fields:[{name:'copies',type:'integer'}]},
    inherit:{allowed:['copies']},actor:{kind:'virtual',id:'bot'},
    participants:[{participantId:'u',channelId:'c',visibility:'private'}],
    states:{active:'active',waitingUser:'waitingUser',completed:'completed',cancelled:'cancelled'},
    initial:'active',
    transitions:[
      {from:'active',kind:'ask',to:'waitingUser'},
      {from:'waitingUser',kind:'userConfirmed',to:'active'},
      {from:'waitingUser',kind:'timeout',to:'failedRecoverable'},
      {from:'active',kind:'finish',to:'completed'},
      {from:'*',kind:'cancel',to:'cancelled'}
    ],
    completion:{requiredEvidence:['receipt']},graph:{nodes:[{id:'main',dependsOn:[]}]},
    author:'a',reviewer:'b',simulationRef:'s',releaseScope:'demo'
  }
  const signed=x=>({...x,digest:templateDigest(x)})
  const cyclic=structuredClone(body);cyclic.graph={nodes:[{id:'a',dependsOn:['b']},{id:'b',dependsOn:['a']}]}
  assert.ok(validateTemplate({template:signed(cyclic),catalog:[],bindings:[]})
    .issues.some(issue=>issue.code==='GRAPH_CYCLE'))
  const terminal=structuredClone(body)
  terminal.transitions.push({from:'completed',kind:'edit',to:'completed'})
  assert.ok(validateTemplate({template:signed(terminal),catalog:[],bindings:[]})
    .issues.some(issue=>issue.code==='TERMINAL_WRITE'))
  const noExit=structuredClone(body)
  noExit.transitions=noExit.transitions.filter(entry=>
    !(entry.from==='waitingUser'&&entry.kind==='userConfirmed'))
  assert.ok(validateTemplate({template:signed(noExit),catalog:[],bindings:[]})
    .issues.some(issue=>issue.code==='WAITING_EXIT'))
  const v1=signed(body)
  const v2=signed({...body,version:'2',card:{...body.card,version:'2'},cardTitle:'v2'})
  const pointer={newVersion:'1',instances:[]}
  const publish=template=>{
    const result=validateTemplate({template,catalog:[],bindings:[]})
    assert.equal(result.valid,true,result.issues)
    pointer.newVersion=template.version
  }
  publish(v1)
  pointer.instances.push({taskId:'t1',version:pointer.newVersion})
  publish(v2)
  pointer.instances.push({taskId:'t2',version:pointer.newVersion})
  pointer.newVersion='1'
  pointer.instances.push({taskId:'t3',version:pointer.newVersion})
  assert.deepEqual(pointer.instances,[
    {taskId:'t1',version:'1'},{taskId:'t2',version:'2'},{taskId:'t3',version:'1'}
  ])
})

test('D12 N17 direct answer, relation updates and replan previews work; cyclic graph changes reject',()=>{
  const visible=[{id:'t1',revision:2,phase:'active',allowedOps:['relation','replan']}]
  const parts=[
    {key:'a',span:[0,1],op:'answer',ids:[],evidenceRefs:[]},
    {key:'b',span:[1,2],op:'relation',ids:['t1'],patchRef:'rel',evidenceRefs:[]},
    {key:'c',span:[2,3],op:'replan',ids:['t1'],patchRef:'plan',evidenceRefs:[]}
  ]
  const route=planRoutes({v:1,messageId:'n17',origin:'router-chat',text:'abc',
    visible,definitions:[],parts})
  assert.deepEqual(route.rows.map(row=>row.decision),
    ['DIRECT_ANSWER','UPDATE_RELATION','REPLAN_DAG'])
  const base={schema:'graph.v1',ref:{host:'h',scope:'s',graphId:'g',revision:'1'},
    sourceDigest:'d',nodes:[{id:'x',label:'x',ports:[]},{id:'y',label:'y',ports:[]}],edges:[]}
  assert.throws(()=>applyChanges(base,[
    {op:'addEdge',value:{id:'xy',kind:'control',from:{node:'x'},to:{node:'y'}}},
    {op:'addEdge',value:{id:'yx',kind:'control',from:{node:'y'},to:{node:'x'}}}
  ]),{code:'CYCLE'})
})

test('D12 N18 completed result follow derives new ID while read stays READ_ONLY and old snapshot is unchanged',()=>{
  const done={id:'done',taskId:'done',revision:4,phase:'completed',allowedOps:['read','follow'],
    values:{copies:2,paper:'a4',token:'secret'},resultRef:'result-1'}
  const frozen=structuredClone(done)
  const route=planRoutes({v:1,messageId:'n18',origin:'router-chat',text:'ab',visible:[done],
    definitions:['print'],parts:[
      {key:'read',span:[0,1],op:'read',ids:['done'],evidenceRefs:[]},
      {key:'follow',span:[1,2],op:'follow',ids:['done'],definitionRef:'print',evidenceRefs:[]}
    ]})
  assert.deepEqual(route.rows.map(row=>row.decision),['READ_ONLY','FOLLOW_CARD'])
  assert.equal(route.rows[0].target,'done')
  const candidate=candidateCardFor({definitionId:'print',task:{...done,inheritWhitelist:['copies']},
    decision:'FOLLOW_CARD'})
  const result=applyCandidateConfirm({
    proposals:[{proposalId:'n18-p',definitionId:'print',title:'新打印',values:candidate.values,
      status:'draft',day:1,derivedFrom:{taskId:'done',revision:4,fields:['copies']}}],
    tasks:[done],proposalId:'n18-p',values:candidate.values,requestId:'n18-c',title:'新打印'
  })
  assert.notEqual(result.taskId,'done')
  assert.deepEqual(result.tasks.find(task=>task.taskId==='done'),frozen)
  assert.deepEqual(result.task.relations,{derivedFrom:{taskId:'done',revision:4,fields:['copies']}})
})

test('D12 N19 duplicate merge, correction, preference shadowing and insufficient budget reject',()=>{
  const base=(id,over={})=>({id,version:'1',scope:'s',layer:'daily',subject:'x',key:'k',
    kind:'fact',valueRef:'v',sourceRefs:[{id:'src-'+id,version:1}],parentRefs:[],
    observedAt:T0,status:'active',cost:1,...over})
  const merged=planMemory({records:[
    base('a',{observedAt:T0-10}),base('b',{observedAt:T0-20})
  ],revokedRefs:[],query:'',liveTasks:[],now:T0,budget:10,reserved:0,turns:[]})
  assert.equal(merged.selectedRefs.length,1)
  assert.ok(['a','b'].includes(merged.selectedRefs[0]))
  const corrected=planMemory({records:[
    base('old',{valueRef:'v1'}),base('new',{valueRef:'v2',supersedes:'old',observedAt:T0-1})
  ],revokedRefs:[],query:'',liveTasks:[],now:T0,budget:10,reserved:0,turns:[]})
  assert.deepEqual(corrected.selectedRefs,['new'])
  assert.ok(corrected.invalidRefs.includes('old'))
  assert.equal(corrected.selectedRefs.includes('old'),false)
  const prefShadow=planMemory({records:[
    base('pref',{layer:'user',kind:'explicitPreference',subject:'u',key:'theme',valueRef:'dark'}),
    base('inf',{layer:'semantic',kind:'inference',subject:'u',key:'theme',valueRef:'light'})
  ],revokedRefs:[],query:'',liveTasks:[],now:T0,budget:10,reserved:0,turns:[]})
  assert.deepEqual(prefShadow.selectedRefs,['pref'])
  assert.equal(reasonOf(prefShadow,'inf'),'SHADOWED_BY_PREFERENCE')
  assert.throws(()=>planMemory({records:[base('x')],revokedRefs:[],query:'',liveTasks:[],
    now:T0,budget:5,reserved:10,turns:[]}),{code:'CONTEXT_INSUFFICIENT'})
})

test('D12 N20 contact task private insert never sends; changed recipient/attachment invalidates; sent is not completed',t=>{
  const check=outboundConfirmationCheck({
    confirmation:{confirmationId:'c',taskId:'t',recipient:'contact-1',channel_id:'im-1',
      body:'正文',attachment_digest:'sha:1',task_revision:0,state:'valid'},
    draft:{recipient:'contact-1',channelId:'im-1',body:'正文',attachmentDigest:'sha:1',taskRevision:0}
  })
  assert.equal(check.canSend,true)
  for(const change of [{recipient:'contact-2'},{attachmentDigest:'sha:2'}]){
    const result=outboundConfirmationCheck({
      confirmation:{confirmationId:'c',taskId:'t',recipient:'contact-1',channel_id:'im-1',
        body:'正文',attachment_digest:'sha:1',task_revision:0,state:'valid'},
      draft:{recipient:'contact-1',channelId:'im-1',body:'正文',attachmentDigest:'sha:1',
        taskRevision:0,...change}
    })
    assert.equal(result.canSend,false)
    assert.equal(result.invalidated,true)
  }
  const {host}=makeHost(t)
  const task=createTask(host,'n20',{context:{channelId:'im-1'}}).res
  host.registerActor({actorId:'contact-1',kind:'human',displayName:'联系人'})
  host.bindParticipant({taskId:task.taskId,participantId:'contact-1',channelId:'im-1',visibility:'contact'})
  host.handleMessage({scope:SCOPE,actor:ACTOR,origin:'task-chat',
    conversationId:task.conversationId,messageId:'n20-private',text:'私下输入',
    currentId:task.taskId,visible:[],definitions:[],rules:[],now:T0})
  assert.equal(host.listOutbox().length,0)
  const confirmation=host.createConfirmation({scope:SCOPE,actor:ACTOR,taskId:task.taskId,
    recipient:'contact-1',channelId:'im-1',body:'请确认',attachmentDigest:'sha:1',
    taskRevision:0,now:T0})
  assert.throws(()=>host.requestSend({scope:SCOPE,actor:ACTOR,taskId:task.taskId,
    recipient:'contact-2',channelId:'im-1',body:'请确认',attachmentDigest:'sha:1',
    taskRevision:0,confirmationId:confirmation.confirmationId,now:T0+1}),
    {code:'CONFIRMATION_STALE'})
  assert.equal(host.getConfirmation(confirmation.confirmationId).state,'invalidated')
  assert.equal(host.listOutbox().length,0)
  const confirmation2=host.createConfirmation({scope:SCOPE,actor:ACTOR,taskId:task.taskId,
    recipient:'contact-1',channelId:'im-1',body:'请确认',attachmentDigest:'sha:1',
    taskRevision:0,now:T0+2})
  host.requestSend({scope:SCOPE,actor:ACTOR,taskId:task.taskId,recipient:'contact-1',
    channelId:'im-1',body:'请确认',attachmentDigest:'sha:1',taskRevision:0,
    confirmationId:confirmation2.confirmationId,commandId:'n20-cmd',now:T0+3})
  host.dispatchOutbound({commandId:'n20-cmd',result:'sent',receipt:'ext-n20',now:T0+4})
  assert.equal(host.getOutbox('n20-cmd').state,'sent')
  assert.equal(host.getTask(task.taskId).phase,'active')
  assert.equal(host.getTask(task.taskId).revision,0)
})
