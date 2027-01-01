import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {inspect,components,verify,plan} from '@kaicreator/domain-elements-cli'
import {createHost} from '../examples/r14/host.mjs'
import {T0,DAY,DOMAINS,journeyCases,defRef} from '../examples/r14/fixtures.mjs'
import {R14_IDS} from '../tools/r14-ids.mjs'

const SCOPE='r142-journey'
const OWNER='user-1'
const template={
  transitions:[
    {from:'active',kind:'edit',to:'active'},
    {from:'active',kind:'finish',to:'completed'},
    {from:'active',kind:'recoverableError',to:'failedRecoverable'},
    {from:'failedRecoverable',kind:'retry',to:'active'},
    {from:'*',kind:'cancel',to:'cancelled'}
  ],editablePhases:['active'],completion:{requiredEvidence:['receipt']},recovery:{retry:{maxAttempts:3}}
}
const DEFINITIONS=['plan','ride','print'].map(definitionId=>({
  definitionId,version:'1.0.0',title:definitionId,
  schema:{type:'object',properties:{copies:{type:'integer',required:true,min:1,max:100}}},
  inherit:{allowed:['copies']},template
}))
function fixture(t,options={}){
  const db=new DatabaseSync(':memory:')
  t.after(()=>{try{db.close()}catch{}})
  const host=createHost({db,definitions:DEFINITIONS,...options})
  return {db,host}
}
function makeTask(host,definitionId,proposalId){
  const proposal={id:proposalId,revision:1,definitionRef:defRef(definitionId),schemaVersion:'1',
    source:{messageId:'msg-'+proposalId,key:'seg-0'},values:{copies:2},fieldSources:{copies:'user'},
    expiresAt:T0+DAY,status:'draft',contextVersion:'ctx-1'}
  host.createProposal({scope:SCOPE,actor:OWNER,proposal})
  const preview=host.applyProposalEvent({scope:SCOPE,actor:OWNER,proposalId,
    event:{expectedRevision:1,kind:'preview',requestId:'pv-'+proposalId,reviewRef:'r-'+proposalId},now:T0})
  return host.confirmProposal({scope:SCOPE,actor:OWNER,proposalId,
    event:{expectedRevision:preview.next.revision,kind:'confirm',requestId:'cf-'+proposalId,
      reviewRef:'r-'+proposalId},now:T0,context:{channelId:'im-1'}})
}
function businessSnapshot(host,tasks,db){
  return {tasks:tasks.map(task=>host.getTask(task.taskId)),counts:{
    tasks:host.count('r14_task'),proposals:host.count('r14_proposal'),
    confirmations:db.prepare('SELECT count(*) AS n FROM r14_confirmation').get().n,
    outbox:host.count('r14_outbox'),runs:host.count('r14_run')
  }}
}
function openRouter(host,routerId){
  return host.openRouter({scope:SCOPE,actor:OWNER,routerId,
    policy:{zone:'Asia/Yangon',period:'day',cutover:'00:00',policyVersion:'r142'},now:T0})
}

test('R14.2 J01 compound model input preserves ownership across Router, Task and contact templates',t=>{
  const {db,host}=fixture(t)
  const planTask=makeTask(host,'plan','p-j01-plan')
  const rideTask=makeTask(host,'ride','p-j01-ride')
  const router=openRouter(host,'r142-router')
  const contact=openRouter(host,'r142-contact')
  const visible=[
    {id:planTask.taskId,revision:0,phase:'active',allowedOps:['continue','update','read','follow'],kind:'plan'},
    {id:rideTask.taskId,revision:0,phase:'active',allowedOps:['update','read','cancel','follow'],kind:'ride'}
  ]
  let modelCalls=0
  const model=({text})=>{modelCalls++;return [{op:'update',span:[0,text.length]}]}
  const before=businessSnapshot(host,[planTask,rideTask],db)
  const responses=[]
  for(const [index,[origin,conversationId]] of [
    ['router-chat',router.conversationId],['task-chat',planTask.conversationId],
    ['contact-task-chat',contact.conversationId]
  ].entries()){
    const response=host.handleMessage({scope:SCOPE,actor:OWNER,origin,conversationId,
      messageId:`m-j01-${index}`,text:journeyCases.A.text,currentId:planTask.taskId,visible,
      definitions:journeyCases.A.definitions,rules:DOMAINS.city.rules,model,now:T0+index})
    responses.push(response)
    assert.deepEqual(response.plan.rows.map(row=>row.decision),journeyCases.A.expected)
    assert.deepEqual(response.plan.rows.map(row=>row.target),[planTask.taskId,rideTask.taskId,undefined])
    assert.equal(response.plan.rows[2].definitionRef,'print')
  }
  assert.equal(modelCalls,3)
  assert.deepEqual(businessSnapshot(host,[planTask,rideTask],db),before)

  host.registerActor({actorId:'contact-1',kind:'human',displayName:'联系人'})
  host.bindParticipant({taskId:planTask.taskId,participantId:'contact-1',channelId:'im-1',visibility:'contact'})
  const messagesBefore=host.listMessages(planTask.conversationId).length
  assert.throws(()=>host.handleMessage({scope:SCOPE,actor:'contact-1',origin:'task-chat',
    conversationId:planTask.conversationId,messageId:'m-j01-contact',text:'取消任务并发送消息',
    currentId:planTask.taskId,visible,definitions:journeyCases.A.definitions,
    rules:DOMAINS.city.rules,model,now:T0+4}),{code:'DENIED'})
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:'contact-1',taskId:planTask.taskId,entry:'api',
    event:{kind:'cancel',expectedRevision:0},now:T0+5}),{code:'DENIED'})
  assert.equal(modelCalls,3)
  assert.equal(host.listMessages(planTask.conversationId).length,messagesBefore)
  assert.deepEqual(businessSnapshot(host,[planTask,rideTask],db),before)
})

test('R14.2 J02 public discovery and synchronous CLI compatibility remain exact',()=>{
  assert.equal(inspect().length,110)
  assert.equal(verify().length,18)
  assert.equal(components().length,33)
  for(const id of R14_IDS)assert.throws(()=>plan([id]),{code:'UNKNOWN_ELEMENT'},id)
})

test('R14.2 J03 missing targets clarify and terminal tasks remain read-only without new writes',t=>{
  const {host}=fixture(t)
  const planTask=makeTask(host,'plan','p-j03-plan')
  const router=openRouter(host,'r142-j03')
  const visible=[{id:planTask.taskId,revision:0,phase:'active',
    allowedOps:['continue','update','read'],kind:'plan'}]
  const missing=host.handleMessage({scope:SCOPE,actor:OWNER,origin:'router-chat',
    conversationId:router.conversationId,messageId:'m-j03-missing',text:'把昨天的机场接送改到十点',
    currentId:planTask.taskId,visible,definitions:journeyCases.A.definitions,
    rules:DOMAINS.city.rules,now:T0})
  assert.deepEqual(missing.plan.rows.map(row=>row.decision),['CLARIFY'])
  assert.equal(missing.plan.rows[0].target,undefined)
  assert.equal(host.getTask(planTask.taskId).revision,0)
  assert.equal(host.count('r14_outbox'),0)

  host.transitionTask({scope:SCOPE,actor:OWNER,taskId:planTask.taskId,entry:'api',
    event:{kind:'finish',expectedRevision:0,evidenceRefs:['receipt']},now:T0+1})
  const messagesBefore=host.listMessages(planTask.conversationId).length
  assert.throws(()=>host.handleMessage({scope:SCOPE,actor:OWNER,origin:'task-chat',
    conversationId:planTask.conversationId,messageId:'m-j03-closed',text:'继续修改',currentId:planTask.taskId,
    visible:[],definitions:[],rules:[],now:T0+2}),{code:'CLOSED'})
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:OWNER,taskId:planTask.taskId,entry:'oldCard',
    event:{kind:'edit',expectedRevision:1},now:T0+3}),{code:'CLOSED'})
  assert.equal(host.listMessages(planTask.conversationId).length,messagesBefore)
  assert.equal(host.getTask(planTask.taskId).phase,'completed')
  assert.equal(host.getTask(planTask.taskId).revision,1)
  assert.equal(host.count('r14_outbox'),0)
})
