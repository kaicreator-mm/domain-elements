import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHost,derivePartitionKey} from '../examples/r14/host.mjs'
import {defineTask,structuredTask,taskCard} from '../packages/core/task.mjs'
import {
  T0,HOUR,DAY,DOMAINS,journeyCases,defRef
} from '../examples/r14/fixtures.mjs'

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
  completion:{requiredEvidence:['print_receipt']},
  recovery:{retry:{maxAttempts:3}}
}
const printSchema={type:'object',properties:{
  copies:{type:'integer',required:true,min:1,max:100},
  color:{type:'boolean'}
}}
const DEFINITIONS=[{
  definitionId:'print',version:'1.0.0',title:'打印材料',schema:printSchema,
  inherit:{allowed:['copies']},template:lifecycleTemplate
}]
const policy={zone:'Asia/Yangon',period:'day',cutover:'00:00',policyVersion:'city-v1'}

function fresh(t,hooks={},authorizeRead){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const host=createHost({db,definitions:DEFINITIONS,hooks,authorizeRead})
  return {db,host,hooks}
}
function draft(id,over={}){
  return {
    id,revision:1,definitionRef:defRef('print'),schemaVersion:'1',
    source:{messageId:'msg-'+id,key:'msg-'+id+':seg:0'},
    values:{copies:2},fieldSources:{copies:'user'},
    expiresAt:T0+2*DAY,status:'draft',contextVersion:'ctx-1',...over
  }
}
function previewProposal(host,{
  scope='scope-city',actor='user-1',proposal,now=T0,reviewRef='review-1'
}){
  const p=proposal??draft('proposal-1')
  host.createProposal({scope,actor,proposal:p})
  const preview=host.applyProposalEvent({scope,actor,proposalId:p.id,
    event:{expectedRevision:p.revision,kind:'preview',requestId:'preview-'+p.id,reviewRef},now})
  assert.equal(preview.next.status,'previewed')
  return {proposal:preview.next,proposalId:p.id,reviewRef,scope,actor}
}
function confirmPreviewed(host,ctx,{
  requestId='confirm-'+ctx.proposalId,reviewRef=ctx.reviewRef,
  expectedRevision=ctx.proposal.revision,now=T0,context={}
}={}){
  return host.confirmProposal({scope:ctx.scope,actor:ctx.actor,proposalId:ctx.proposalId,
    event:{expectedRevision,kind:'confirm',requestId,reviewRef},now,context})
}
function newTask(host,id,{
  scope='scope-city',actor='user-1',values={copies:2},definitionId='print',
  version='1.0.0',expiresAt=T0+2*DAY,now=T0,context={},reviewRef='review-1',
  derivedFrom
}={}){
  const proposal=draft(id,{
    definitionRef:{definitionId,version},values,
    fieldSources:Object.fromEntries(Object.keys(values).map(key=>[key,'user'])),
    expiresAt,...(derivedFrom?{derivedFrom}:{})
  })
  const ctx=previewProposal(host,{scope,actor,proposal,now,reviewRef})
  const result=confirmPreviewed(host,ctx,{now,context})
  return {ctx,res:result}
}

test('D06 N04 confirmation atomically creates one instance, one main conversation and distinct virtual/human actors',t=>{
  const {db,host}=fresh(t)
  const {res}=newTask(host,'p-atomic',{context:{actorName:'张三',channelId:'im-1'}})
  assert.equal(res.status,'consumed')
  assert.equal(res.replay,undefined)
  assert.ok(res.taskId.startsWith('task-'))
  assert.ok(res.conversationId.startsWith('conv-'))
  assert.equal(res.proposalId,'p-atomic')
  assert.deepEqual(res.definitionRef,{definitionId:'print',version:'1.0.0'})
  const proposal=host.getProposal('p-atomic')
  assert.equal(proposal.status,'consumed')
  assert.equal(proposal.revision,3)
  const task=host.getTask(res.taskId)
  assert.equal(task.phase,'active')
  assert.equal(task.revision,0)
  assert.deepEqual(task.values,{copies:2})
  assert.equal(task.proposalId,'p-atomic')
  assert.notEqual(task.actorId,task.taskId)
  assert.equal(host.getActor(task.actorId).kind,'virtual')
  assert.equal(host.getActor(task.actorId).display_name,'打印材料')
  const conversation=host.getConversation(res.conversationId)
  assert.equal(conversation.kind,'task')
  assert.equal(conversation.taskId,res.taskId)
  assert.equal(conversation.actorId,'user-1')
  assert.equal(host.getActor(conversation.actorId).kind,'human')
  assert.notEqual(task.actorId,conversation.actorId)
  assert.equal(host.getActor(task.actorId).actor_id!==host.getActor(conversation.actorId).actor_id,true)
  assert.deepEqual(host.getParticipants(res.taskId),[
    {task_id:res.taskId,participant_id:'user-1',channel_id:'im-1',visibility:'private'}
  ])
  assert.equal(host.count('r14_task'),1)
  assert.equal(host.count('r14_conversation'),1)
  assert.equal(host.count('r14_receipt'),1)
  // Database invariants independently forbid a second main conversation.
  assert.throws(()=>db.prepare(`INSERT INTO r14_conversation(conversation_id,kind,scope,task_id,
    actor_id,title,cursor,read_sequence,sealed,created_at) VALUES('dup','task','scope-city',?,
    'user-1','dup',0,0,0,0)`).run(res.taskId))
  // Same request id replays the immutable receipt; no new objects.
  const replay=confirmPreviewed(host,{proposal:proposal,proposalId:'p-atomic',
    reviewRef:'review-1',scope:'scope-city',actor:'user-1'},
    {requestId:'confirm-p-atomic',expectedRevision:2})
  assert.equal(replay.taskId,res.taskId)
  assert.equal(replay.conversationId,res.conversationId)
  assert.equal(replay.replay,true)
  assert.equal(host.count('r14_task'),1)
  assert.equal(host.count('r14_conversation'),1)
  assert.throws(()=>confirmPreviewed(host,{proposal:proposal,proposalId:'p-atomic',
    reviewRef:'review-1',scope:'scope-city',actor:'user-1'},
    {requestId:'confirm-p-atomic-new',expectedRevision:2}),{code:'ALREADY_CONSUMED'})
})

test('D06 N05 stale, expired, preview-required and invalid fields create zero objects',t=>{
  const {host}=fresh(t)
  const ctx=previewProposal(host,{proposal:draft('p-stale')})
  assert.throws(()=>confirmPreviewed(host,ctx,{expectedRevision:1,requestId:'stale-1'}),{code:'STALE'})
  assert.equal(host.count('r14_task'),0)
  assert.equal(host.count('r14_conversation'),0)
  assert.equal(host.count('r14_receipt'),0)
  assert.equal(host.getProposal('p-stale').status,'previewed')
  const exp=previewProposal(host,{proposal:draft('p-exp',{expiresAt:T0+HOUR})})
  assert.throws(()=>confirmPreviewed(host,exp,{now:T0+HOUR,requestId:'exp-1'}),{code:'EXPIRED'})
  assert.equal(host.count('r14_task'),0)
  const bad=draft('p-bad',{values:{},fieldSources:{}})
  host.createProposal({scope:'scope-city',actor:'user-1',proposal:bad})
  const badPreview=host.applyProposalEvent({scope:'scope-city',actor:'user-1',proposalId:'p-bad',
    event:{expectedRevision:1,kind:'preview',requestId:'preview-p-bad',reviewRef:'r-bad'},now:T0})
  assert.ok(badPreview.issues.some(issue=>issue.code==='REQUIRED'))
  assert.throws(()=>confirmPreviewed(host,{
    proposal:badPreview.next,proposalId:'p-bad',reviewRef:'r-bad',
    scope:'scope-city',actor:'user-1'
  },{requestId:'bad-confirm'}),{code:'INVALID_FIELDS'})
  assert.equal(host.count('r14_task'),0)
  const notPreviewed=draft('p-draft')
  host.createProposal({scope:'scope-city',actor:'user-1',proposal:notPreviewed})
  assert.throws(()=>host.confirmProposal({scope:'scope-city',actor:'user-1',proposalId:'p-draft',
    event:{expectedRevision:1,kind:'confirm',requestId:'draft-confirm',reviewRef:'x'},now:T0}),
    {code:'PREVIEW_REQUIRED'})
  assert.equal(host.count('r14_task'),0)
  // Missing or unpublished trusted definition is rejected before creation.
  const other=new DatabaseSync(':memory:')
  t.after(()=>other.close())
  const noDefinition=createHost({db:other,definitions:[]})
  const p=draft('p-no-def')
  noDefinition.createProposal({scope:'scope-city',actor:'user-1',proposal:p})
  assert.throws(()=>noDefinition.applyProposalEvent({scope:'scope-city',actor:'user-1',proposalId:'p-no-def',
    event:{expectedRevision:1,kind:'preview',requestId:'preview-p-no-def',reviewRef:'r'},now:T0}),
    {code:'INVALID_DEFINITION'})
  assert.equal(noDefinition.count('r14_task'),0)
  const revoked=createHost({db:other,definitions:[{...DEFINITIONS[0],published:false}]})
  const p2=draft('p-revoked')
  revoked.createProposal({scope:'scope-city',actor:'user-1',proposal:p2})
  assert.throws(()=>revoked.applyProposalEvent({scope:'scope-city',actor:'user-1',proposalId:'p-revoked',
    event:{expectedRevision:1,kind:'preview',requestId:'preview-p-revoked',reviewRef:'r'},now:T0}),
    {code:'INVALID_DEFINITION'})
  assert.equal(revoked.count('r14_task'),0)
})

test('D06 N03 message replay counts once, conflicts on changed text, and task chat shares Router decisions',t=>{
  const {host}=fresh(t)
  const router=host.openRouter({scope:'scope-city',actor:'user-1',routerId:'router-city',policy,now:T0})
  let modelCalls=0
  const fixture=journeyCases.A
  const base={
    scope:'scope-city',actor:'user-1',origin:'router-chat',conversationId:router.conversationId,
    messageId:'m-router-a',text:fixture.text,currentId:fixture.currentId,
    visible:fixture.visible,definitions:fixture.definitions,
    rules:DOMAINS.city.rules,model:()=>{modelCalls++;return null},now:T0
  }
  const first=host.handleMessage(base)
  assert.equal(first.replay,false)
  assert.deepEqual(first.plan.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.equal(first.sequence,1)
  const replay=host.handleMessage(base)
  assert.equal(replay.replay,true)
  assert.deepEqual(replay.plan,first.plan)
  assert.equal(replay.sequence,1)
  assert.equal(modelCalls,1)
  assert.equal(host.listMessages(router.conversationId).length,1)
  assert.throws(()=>host.handleMessage({...base,text:'改一下'+fixture.text}),{code:'REQUEST_CONFLICT'})
  // Another actor may use the same message id in the same scope without stealing receipt.
  const taskResult=newTask(host,'p-chat',{context:{channelId:'im-1'}})
  const taskConversation=host.getConversation(taskResult.res.conversationId)
  const taskChat=host.handleMessage({
    ...base,origin:'task-chat',messageId:'m-task-a',conversationId:taskConversation.conversationId,
    model:()=>{modelCalls++;return null}
  })
  const strip=plan=>plan.rows.map(({key,...row})=>row)
  assert.deepEqual(strip(taskChat.plan),strip(first.plan))
  assert.equal(taskChat.plan.rows[0].decision,'PASS_THROUGH')
  assert.deepEqual(taskChat.plan.rows[0].target,'plan')
  assert.equal(modelCalls,2)
  assert.equal(host.listMessages(taskConversation.conversationId).length,1)
})

test('D06 N04 dual-connection competition, rollback on faults and lost response return one result',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-r14-host-'))
  const file=join(tmp,'host.sqlite')
  const dbA=new DatabaseSync(file);const dbB=new DatabaseSync(file)
  t.after(()=>{dbA.close();dbB.close();rmSync(tmp,{recursive:true,force:true})})
  dbB.exec('PRAGMA busy_timeout=0')
  const hooks={}
  const hostA=createHost({db:dbA,definitions:DEFINITIONS,hooks})
  const hostB=createHost({db:dbB,definitions:DEFINITIONS})
  // Lost response after commit: retry returns the original receipt.
  let lost=true
  hooks.afterCommit=(stage,result)=>{
    if(stage==='confirmProposal'&&lost){lost=false;throw Error('RESPONSE_LOST')}
  }
  const ctx=previewProposal(hostA,{proposal:draft('p-loss')})
  assert.throws(()=>confirmPreviewed(hostA,ctx,{requestId:'loss-confirm'}),/RESPONSE_LOST/)
  assert.equal(hostA.count('r14_task'),1)
  assert.equal(hostA.count('r14_conversation'),1)
  assert.equal(hostA.count('r14_receipt'),1)
  const recovered=confirmPreviewed(hostA,ctx,{requestId:'loss-confirm'})
  assert.equal(recovered.replay,true)
  assert.ok(recovered.taskId.startsWith('task-'))
  assert.equal(hostA.count('r14_task'),1)
  hooks.afterCommit=undefined
  // Two connections race on the same proposal while connection A holds the write lock.
  const ctx2=previewProposal(hostA,{proposal:draft('p-race',{source:{messageId:'msg-race',key:'msg-race:seg:0'}})})
  let busyError,fired=false
  hooks.beforeCommit=(stage)=>{
    if(stage==='confirmProposal'&&!fired){
      fired=true
      try{
        hostB.confirmProposal({scope:'scope-city',actor:'user-1',proposalId:'p-race',
          event:{expectedRevision:ctx2.proposal.revision,kind:'confirm',requestId:'race-confirm',reviewRef:'review-1'},
          now:T0,context:{}})
      }catch(error){busyError=error}
    }
  }
  const winner=confirmPreviewed(hostA,ctx2,{requestId:'race-confirm'})
  hooks.beforeCommit=undefined
  assert.equal(busyError?.code,'BUSY')
  assert.equal(hostA.count('r14_task'),2)
  const loserRetry=confirmPreviewed(hostB,ctx2,{requestId:'race-confirm'})
  assert.equal(loserRetry.replay,true)
  assert.equal(loserRetry.taskId,winner.taskId)
  assert.equal(loserRetry.conversationId,winner.conversationId)
  assert.equal(hostA.count('r14_task'),2)
  assert.equal(hostA.count('r14_conversation'),2)
  const ctx3=previewProposal(hostA,{proposal:draft('p-race2',{source:{messageId:'msg-race2',key:'msg-race2:seg:0'}})})
  const third=confirmPreviewed(hostA,ctx3,{requestId:'race2-a'})
  assert.throws(()=>confirmPreviewed(hostB,ctx3,{requestId:'race2-b'}),{code:'ALREADY_CONSUMED'})
  assert.equal(hostA.count('r14_task'),3)
  assert.equal(hostA.getTask(third.taskId).proposalId,'p-race2')
  // Fault injection at every write milestone rolls back the whole unit of work.
  for(const stage of ['afterTaskInsert','afterConversationInsert','afterConsumeUpdate','afterReceiptInsert','beforeCommit']){
    const faultHooks={}
    const db=new DatabaseSync(':memory:')
    const host=createHost({db,definitions:DEFINITIONS,hooks:faultHooks})
    const faultCtx=previewProposal(host,{proposal:draft('p-fault-'+stage)})
    faultHooks[stage]=()=>{throw Error('INJECT_'+stage)}
    assert.throws(()=>confirmPreviewed(host,faultCtx,{requestId:'fault-'+stage}),new RegExp('INJECT_'+stage))
    assert.equal(host.count('r14_task'),0,stage)
    assert.equal(host.count('r14_conversation'),0,stage)
    assert.equal(host.count('r14_receipt'),0,stage)
    assert.equal(host.getProposal('p-fault-'+stage).status,'previewed',stage)
    delete faultHooks[stage]
    const ok=confirmPreviewed(host,faultCtx,{requestId:'fault-'+stage})
    assert.ok(ok.taskId.startsWith('task-'))
    assert.equal(host.count('r14_task'),1,stage)
    assert.equal(host.count('r14_conversation'),1,stage)
    db.close()
  }
})

test('D06 N07 router partitions: cutover, concurrent open, sealed old partition, replay and cross-day recovery',t=>{
  assert.equal(derivePartitionKey(policy,T0),'2027-01-01')
  assert.equal(derivePartitionKey(policy,T0+DAY),'2027-01-02')
  assert.equal(derivePartitionKey({...policy,cutover:'08:00'},T0),'2026-12-31')
  assert.equal(derivePartitionKey({...policy,cutover:'08:00'},T0+2*HOUR),'2027-01-01')
  assert.equal(derivePartitionKey({...policy,period:'continuous'},T0),'continuous')
  assert.equal(derivePartitionKey({...policy,period:'session'},T0,{sessionId:'s-1'}),'session:s-1')
  assert.throws(()=>derivePartitionKey({...policy,zone:'Bad/Zone'},T0),{code:'PARTITION_POLICY'})
  const tmp=mkdtempSync(join(tmpdir(),'de-r14-part-'))
  const file=join(tmp,'router.sqlite')
  const dbA=new DatabaseSync(file);const dbB=new DatabaseSync(file)
  t.after(()=>{dbA.close();dbB.close();rmSync(tmp,{recursive:true,force:true})})
  dbB.exec('PRAGMA busy_timeout=0')
  const hostA=createHost({db:dbA,definitions:DEFINITIONS})
  const hostB=createHost({db:dbB,definitions:DEFINITIONS})
  const day1=hostA.openRouter({scope:'scope-city',actor:'user-1',routerId:'router-city',policy,now:T0})
  assert.equal(day1.partitionKey,'2027-01-01')
  assert.equal(day1.readOnly,false)
  assert.equal(day1.inserted,true)
  const again=hostA.openRouter({scope:'scope-city',actor:'user-1',routerId:'router-city',policy,now:T0})
  assert.equal(again.conversationId,day1.conversationId)
  assert.equal(again.inserted,false)
  let modelCalls=0
  const fixture=journeyCases.A
  const baseMessage={
    scope:'scope-city',actor:'user-1',origin:'router-chat',
    messageId:'m-day1',text:fixture.text,currentId:fixture.currentId,
    visible:fixture.visible,definitions:fixture.definitions,rules:DOMAINS.city.rules,
    model:()=>{modelCalls++;return null},now:T0
  }
  const first=hostA.handleMessage({...baseMessage,conversationId:day1.conversationId})
  assert.equal(first.replay,false)
  let busyError,fired=false
  const day2=hostA.openRouter({scope:'scope-city',actor:'user-1',routerId:'router-city',policy,
    now:T0+DAY,hooks:{beforeCommit(stage,result){
      if(stage==='openRouter'&&result.inserted&&!fired){
        fired=true
        try{hostB.openRouter({scope:'scope-city',actor:'user-1',routerId:'router-city',policy,now:T0+DAY})}
        catch(error){busyError=error}
      }
    }}})
  assert.equal(busyError?.code,'BUSY')
  assert.equal(day2.partitionKey,'2027-01-02')
  assert.equal(day2.inserted,true)
  const day2Again=hostB.openRouter({scope:'scope-city',actor:'user-1',routerId:'router-city',policy,now:T0+DAY})
  assert.equal(day2Again.conversationId,day2.conversationId)
  assert.equal(day2Again.inserted,false)
  assert.equal(hostA.listConversations({scope:'scope-city',kind:'router'}).length,2)
  assert.equal(hostA.getConversation(day1.conversationId).sealed,true)
  assert.equal(hostA.getConversation(day2.conversationId).sealed,false)
  assert.equal(hostA.openRouter({scope:'scope-city',actor:'user-1',routerId:'router-city',policy,now:T0}).readOnly,true)
  assert.throws(()=>hostA.handleMessage({...baseMessage,messageId:'m-new-old',
    conversationId:day1.conversationId}),{code:'PARTITION_READ_ONLY'})
  // Offline reconnect reuses the original message id and returns the original receipt.
  const replay=hostA.handleMessage({...baseMessage,conversationId:day2.conversationId,now:T0+DAY})
  assert.equal(replay.replay,true)
  assert.equal(replay.messageId,'m-day1')
  assert.equal(replay.conversationId,day1.conversationId)
  assert.equal(modelCalls,1)
  assert.equal(hostA.listMessages(day1.conversationId).length,1)
  assert.equal(hostA.listMessages(day2.conversationId).length,0)
  // A day-one task keeps its original ID across the partition switch.
  const day1Task=newTask(hostA,'p-day1-task',{now:T0})
  const visible=[{id:day1Task.res.taskId,revision:0,phase:'active',
    allowedOps:['continue','update','read','follow'],kind:'print',title:'打印材料'}]
  const continueRule={id:'print.continue',terms:['继续打印'],negativeTerms:[],op:'continue',
    target:{mode:'taskKind',kind:'print'},positiveExamples:['继续打印任务。'],negativeExamples:[]}
  const existing=hostA.handleMessage({
    ...baseMessage,messageId:'m-day2-existing',text:'继续打印任务。',currentId:undefined,
    visible,definitions:['print'],rules:[continueRule],conversationId:day2.conversationId,now:T0+DAY
  })
  assert.equal(existing.plan.rows[0].decision,'EXISTING_TASK')
  assert.equal(existing.plan.rows[0].target,day1Task.res.taskId)
  assert.equal(hostA.getTask(day1Task.res.taskId).phase,'active')
  // Cross-day proposal recovery: resume, re-preview and confirm on day two.
  const crossDraft=draft('p-cross-day')
  hostA.createProposal({scope:'scope-city',actor:'user-1',proposal:crossDraft})
  const pv=hostA.applyProposalEvent({scope:'scope-city',actor:'user-1',proposalId:'p-cross-day',
    event:{expectedRevision:1,kind:'preview',requestId:'cross-pv-1',reviewRef:'r-cross'},now:T0})
  const df=hostA.applyProposalEvent({scope:'scope-city',actor:'user-1',proposalId:'p-cross-day',
    event:{expectedRevision:pv.next.revision,kind:'defer',requestId:'cross-defer'},now:T0})
  const rs=hostA.applyProposalEvent({scope:'scope-city',actor:'user-1',proposalId:'p-cross-day',
    event:{expectedRevision:df.next.revision,kind:'resume',requestId:'cross-resume'},now:T0+DAY})
  const pv2=hostA.applyProposalEvent({scope:'scope-city',actor:'user-1',proposalId:'p-cross-day',
    event:{expectedRevision:rs.next.revision,kind:'preview',requestId:'cross-pv-2',reviewRef:'r-cross-2'},now:T0+DAY})
  const cross=hostA.confirmProposal({scope:'scope-city',actor:'user-1',proposalId:'p-cross-day',
    event:{expectedRevision:pv2.next.revision,kind:'confirm',requestId:'cross-confirm',reviewRef:'r-cross-2'},
    now:T0+DAY})
  assert.equal(hostA.getTask(cross.taskId).phase,'active')
  assert.equal(hostA.getTask(day1Task.res.taskId).taskId,day1Task.res.taskId)
  assert.equal(hostA.getConversation(day1.conversationId).sealed,true)
})

test('D06 N06 terminal protection across entries, legacy card reuse and derived read-only source',t=>{
  const {db,host}=fresh(t)
  const base=newTask(host,'p-term')
  const taskId=base.res.taskId
  const snapshot=structuredClone(host.getTask(taskId))
  const finished=host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'api',
    event:{kind:'finish',expectedRevision:0,evidenceRefs:['print_receipt']},now:T0+1000})
  assert.equal(finished.allowed,true)
  assert.equal(finished.nextPhase,'completed')
  assert.equal(finished.revision,1)
  assert.equal(host.getTask(taskId).phase,'completed')
  assert.deepEqual(host.getTask(taskId).values,snapshot.values)
  const closedEvents=[
    ['message','edit'],['api','edit'],['deepLink','edit'],['oldCard','edit'],
    ['tool','finish'],['lateCallback','externalReceipt'],['retry','retry'],['cancel','cancel']
  ]
  for(const [entry,kind] of closedEvents){
    assert.throws(()=>host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry,
      event:{kind,expectedRevision:1,evidenceRefs:['print_receipt'],runRef:'run-new'},
      now:T0+2000}),{code:'CLOSED'},entry+' '+kind)
  }
  assert.equal(host.getTask(taskId).phase,'completed')
  assert.equal(host.getTask(taskId).revision,1)
  // Task chat message input is read-only once terminal.
  const taskConversation=host.getConversation(base.res.conversationId)
  assert.throws(()=>host.handleMessage({scope:'scope-city',actor:'user-1',origin:'task-chat',
    conversationId:taskConversation.conversationId,messageId:'m-closed',text:'改一下',
    currentId:taskId,visible:[],definitions:[],rules:[],now:T0+3000}),{code:'CLOSED'})
  assert.equal(host.listMessages(taskConversation.conversationId).length,0)
  assert.throws(()=>host.createConfirmation({scope:'scope-city',actor:'user-1',taskId,
    recipient:'c-1',channelId:'im',body:'hi',attachmentDigest:'sha:1',taskRevision:1,now:T0+3000}),
    {code:'CLOSED'})
  assert.throws(()=>host.requestSend({scope:'scope-city',actor:'user-1',taskId,
    recipient:'c-1',channelId:'im',body:'hi',attachmentDigest:'sha:1',taskRevision:1,
    confirmationId:'missing',now:T0+3000}),{code:'CLOSED'})
  const late=host.receiveReply({externalEventId:'late-reply',taskId,participantId:'c-1',
    channelId:'im',body:'late',now:T0+3000})
  assert.equal(late.delivered,false)
  assert.equal(late.reason,'CLOSED')
  assert.equal(host.getTask(taskId).phase,'completed')
  // Legacy Task Chat card port is reused and blocked for a terminal task.
  const legacy=defineTask({id:'print-legacy',version:'1',goal:'打印',
    implementation:structuredTask({fields:[{name:'copies',type:'integer',required:true,min:1}],
      output:values=>values}),
    checkResult:values=>values.copies>0})
  const legacyState=legacy.start({id:'legacy-draft',contextVersion:'c1',values:{copies:1}})
  host.seedLegacyDraft(taskId,legacyState)
  const {binding}=taskCard(legacy,legacyState,{actor:'user-1',conversationId:'c1',messageId:'card-old',
    interactionId:'i-old',token:'local',sequence:1,allow:['copies']})
  const terminalPort=host.legacyCardPort(legacy,()=>binding)
  const submit={v:1,id:'r-old',type:'element.submit',conversationId:'c1',replyTo:'card-old',
    payload:{interactionId:'i-old',token:'local',action:'submit_fields',values:{copies:2}}}
  assert.throws(()=>terminalPort('user-1',taskId,submit),{code:'CLOSED'})
  const draftRow=db.prepare('SELECT json FROM draft WHERE id=?').get(taskId)
  assert.deepEqual(JSON.parse(draftRow.json),legacyState)
  // Nonterminal legacy submission still uses the existing SQLite transaction port.
  host.seedLegacyDraft('legacy-draft',legacyState)
  const port=host.legacyCardPort(legacy,(actor,state,message)=>{
    assert.equal(actor,'user-1')
    assert.equal(state.id,'legacy-draft')
    return binding
  })
  const result=port('user-1','legacy-draft',submit)
  assert.equal(result.revision,1)
  assert.equal(result.replay,false)
  const replay=port('user-1','legacy-draft',submit)
  assert.equal(replay.replay,true)
  // Derived task: only new-side relation and whitelisted values are copied.
  const derived=newTask(host,'p-derived',{
    values:{copies:3},
    derivedFrom:{taskId,revision:1,fields:['copies']}
  })
  assert.notEqual(derived.res.taskId,taskId)
  const newTaskRow=host.getTask(derived.res.taskId)
  assert.deepEqual(newTaskRow.relations.derivedFrom,{taskId,revision:1})
  assert.deepEqual(newTaskRow.values,{copies:3})
  assert.equal(host.getTask(taskId).phase,'completed')
  assert.equal(host.getTask(taskId).revision,1)
  assert.deepEqual(host.getTask(taskId).values,snapshot.values)
  assert.throws(()=>newTask(host,'p-derived-missing',{
    values:{copies:3},
    derivedFrom:{taskId:'missing-task',revision:1,fields:['copies']}
  }),{code:'DERIVED_SOURCE'})
  assert.equal(host.count('r14_task'),2)
})

test('D06 N20 outbound confirmation, unknown result reconciliation and contact reply attribution',t=>{
  const {host}=fresh(t)
  const t1=newTask(host,'p-contact-1',{context:{channelId:'im-1'}}).res
  const t2=newTask(host,'p-contact-2',{context:{channelId:'im-1'}}).res
  host.registerActor({actorId:'contact-1',kind:'human',displayName:'联系人'})
  host.bindParticipant({taskId:t1.taskId,participantId:'contact-1',channelId:'im-1',visibility:'contact'})
  host.bindParticipant({taskId:t2.taskId,participantId:'contact-1',channelId:'im-1',visibility:'contact'})
  assert.equal(host.getParticipants(t1.taskId).some(p=>p.participant_id==='contact-1'),true)
  assert.equal(host.getParticipants(t2.taskId).some(p=>p.participant_id==='contact-1'),true)
  assert.equal(host.getActor(host.getTask(t1.taskId).actorId).kind,'virtual')
  assert.equal(host.getActor('contact-1').kind,'human')
  // Private input never auto-enqueues an outbound message.
  const priv=host.handleMessage({scope:'scope-city',actor:'user-1',origin:'task-chat',
    conversationId:t1.conversationId,messageId:'m-private',text:'私下备注：不要外发',
    currentId:t1.taskId,visible:[],definitions:[],rules:[],now:T0})
  assert.equal(priv.plan.rows[0].decision,'CLARIFY')
  assert.equal(host.listOutbox().length,0)
  // Any field change invalidates the stored confirmation.
  const baseConfirmation={
    scope:'scope-city',actor:'user-1',taskId:t1.taskId,recipient:'contact-1',channelId:'im-1',
    body:'请确认打印',attachmentDigest:'sha256:abc',taskRevision:0,now:T0
  }
  const variants=[
    ['recipient','contact-2'],
    ['channelId','im-2'],
    ['body','修改后的正文'],
    ['attachmentDigest','sha256:def'],
    ['taskRevision',1]
  ]
  for(const [field,value] of variants){
    const created=host.createConfirmation(baseConfirmation)
    const request={scope:'scope-city',actor:'user-1',taskId:t1.taskId,recipient:'contact-1',
      channelId:'im-1',body:'请确认打印',attachmentDigest:'sha256:abc',taskRevision:0,
      confirmationId:created.confirmationId,now:T0+1}
    request[field]=value
    assert.throws(()=>host.requestSend(request),{code:'CONFIRMATION_STALE'},field)
    assert.equal(host.getConfirmation(created.confirmationId).state,'invalidated',field)
    assert.equal(host.listOutbox().length,0,field)
  }
  // Valid confirmation enters the Host outbox only.
  const conf1=host.createConfirmation(baseConfirmation)
  const queued=host.requestSend({...baseConfirmation,confirmationId:conf1.confirmationId,
    commandId:'cmd-t1',now:T0+10})
  assert.equal(queued.replay,false)
  assert.equal(queued.outbox.state,'pending')
  assert.equal(host.getConfirmation(conf1.confirmationId).state,'used')
  const replay=host.requestSend({...baseConfirmation,confirmationId:conf1.confirmationId,
    commandId:'cmd-t1',now:T0+11})
  assert.equal(replay.replay,true)
  assert.equal(replay.outbox.commandId,'cmd-t1')
  assert.throws(()=>host.requestSend({...baseConfirmation,body:'changed',
    confirmationId:conf1.confirmationId,commandId:'cmd-t1',now:T0+12}),{code:'REQUEST_CONFLICT'})
  assert.throws(()=>host.requestSend({...baseConfirmation,
    confirmationId:conf1.confirmationId,commandId:'cmd-t1b',now:T0+12}),
    {code:'INVALID_CONFIRMATION'})
  const unknown=host.dispatchOutbound({commandId:'cmd-t1',result:'unknown',now:T0+20})
  assert.equal(unknown.state,'unknown')
  assert.equal(unknown.attempts,1)
  assert.equal(unknown.externalReceipt,null)
  assert.throws(()=>host.dispatchOutbound({commandId:'cmd-t1',result:'sent',
    receipt:'ext-t1',now:T0+21}),{code:'UNKNOWN_RESULT'})
  assert.equal(host.getOutbox('cmd-t1').attempts,1)
  const reconciled=host.reconcileOutbound({commandId:'cmd-t1',found:true,receipt:'ext-t1'})
  assert.equal(reconciled.state,'sent')
  assert.equal(reconciled.attempts,1)
  assert.throws(()=>host.reconcileOutbound({commandId:'cmd-t1',found:true,receipt:'x'}),
    {code:'NOT_UNKNOWN'})
  assert.equal(host.getTask(t1.taskId).phase,'active')
  assert.equal(host.getTask(t1.taskId).revision,0)
  // Second task sends normally.
  const conf2=host.createConfirmation({...baseConfirmation,taskId:t2.taskId,now:T0+30})
  host.requestSend({...baseConfirmation,taskId:t2.taskId,confirmationId:conf2.confirmationId,
    commandId:'cmd-t2',now:T0+31})
  host.dispatchOutbound({commandId:'cmd-t2',result:'sent',receipt:'ext-t2',now:T0+32})
  assert.equal(host.getOutbox('cmd-t2').state,'sent')
  // Valid reply is attributed by receipt, participant, channel and attempt.
  const valid=host.receiveReply({externalEventId:'reply-valid',taskId:t2.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-t2',attempt:1,
    body:'收到',now:T0+40})
  assert.equal(valid.delivered,true)
  assert.equal(valid.destination,t2.taskId)
  assert.equal(valid.conversationId,t2.conversationId)
  assert.equal(host.listMessages(t2.conversationId).length,1)
  assert.equal(host.listMessages(t1.conversationId).length,1) // only the private message
  const dup=host.receiveReply({externalEventId:'reply-valid',taskId:t2.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-t2',attempt:1,
    body:'收到',now:T0+41})
  assert.equal(dup.duplicate,true)
  assert.equal(host.listMessages(t2.conversationId).length,1)
  assert.throws(()=>host.receiveReply({externalEventId:'reply-valid',taskId:t2.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-t2',attempt:1,
    body:'不同',now:T0+42}),{code:'REQUEST_CONFLICT'})
  // Same participant bound to two tasks: misrouted receipt stays in inbox, no task write.
  const misrouted=host.receiveReply({externalEventId:'reply-mis',taskId:t1.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-t2',attempt:1,
    body:'错配',now:T0+50})
  assert.equal(misrouted.delivered,false)
  assert.equal(misrouted.reason,'MISMATCH_RECEIPT')
  assert.equal(host.listMessages(t1.conversationId).length,1)
  assert.equal(host.listMessages(t2.conversationId).length,1)
  const attemptMismatch=host.receiveReply({externalEventId:'reply-attempt',taskId:t2.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-t2',attempt:2,
    body:'尝试错配',now:T0+51})
  assert.equal(attemptMismatch.reason,'MISMATCH_ATTEMPT')
  const unbound=host.receiveReply({externalEventId:'reply-unbound',taskId:t2.taskId,
    participantId:'stranger',channelId:'im-1',inReplyTo:'ext-t2',attempt:1,
    body:'陌生人',now:T0+52})
  assert.equal(unbound.reason,'UNBOUND_PARTICIPANT')
  const unmatched=host.receiveReply({externalEventId:'reply-unmatched',taskId:t2.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-unknown',attempt:1,
    body:'未知回执',now:T0+53})
  assert.equal(unmatched.reason,'UNMATCHED_RECEIPT')
  // Late reply after completion stays in inbox and never reopens or misdelivers.
  host.transitionTask({scope:'scope-city',actor:'user-1',taskId:t2.taskId,entry:'tool',
    event:{kind:'finish',expectedRevision:0,evidenceRefs:['print_receipt']},now:T0+60})
  assert.equal(host.getTask(t2.taskId).phase,'completed')
  const t2Revision=host.getTask(t2.taskId).revision
  const late=host.receiveReply({externalEventId:'reply-late',taskId:t2.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-t2',attempt:1,
    body:'迟到回复',now:T0+61})
  assert.equal(late.delivered,false)
  assert.equal(late.reason,'CLOSED')
  assert.equal(host.getTask(t2.taskId).phase,'completed')
  assert.equal(host.getTask(t2.taskId).revision,t2Revision)
  assert.equal(host.listMessages(t2.conversationId).length,1)
  const inbox=host.listInbox()
  for(const reason of ['MISMATCH_RECEIPT','MISMATCH_ATTEMPT','UNBOUND_PARTICIPANT',
    'UNMATCHED_RECEIPT','CLOSED','DELIVERED']){
    assert.ok(inbox.some(row=>row.reason===reason),reason)
  }
})

test('D06 lifecycle revisions, guard denial and derived source survive without old-side mutation',t=>{
  const {host}=fresh(t)
  const created=newTask(host,'p-life')
  const taskId=created.res.taskId
  const ask=host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'api',
    event:{kind:'ask',expectedRevision:0},now:T0+1})
  assert.equal(ask.nextPhase,'waitingUser')
  assert.equal(ask.revision,1)
  assert.throws(()=>host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'api',
    event:{kind:'ask',expectedRevision:1},now:T0+2}),{code:'UNDECLARED'})
  assert.equal(host.getTask(taskId).phase,'waitingUser')
  const back=host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'api',
    event:{kind:'userConfirmed',expectedRevision:1},now:T0+3})
  assert.equal(back.nextPhase,'active')
  assert.equal(back.revision,2)
  const edited=host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'api',
    event:{kind:'edit',expectedRevision:2},now:T0+4})
  assert.equal(edited.revision,3)
  assert.throws(()=>host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'api',
    event:{kind:'edit',expectedRevision:2},now:T0+5}),{code:'STALE'})
  assert.equal(host.getTask(taskId).revision,3)
  assert.throws(()=>host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'tool',
    event:{kind:'finish',expectedRevision:3},now:T0+6}),{code:'EVIDENCE_MISSING'})
  assert.equal(host.getTask(taskId).phase,'active')
  const finished=host.transitionTask({scope:'scope-city',actor:'user-1',taskId,entry:'tool',
    event:{kind:'finish',expectedRevision:3,evidenceRefs:['print_receipt']},now:T0+7})
  assert.equal(finished.nextPhase,'completed')
  assert.equal(finished.revision,4)
  // Earlier derived card is rejected when its source is missing.
  assert.throws(()=>newTask(host,'p-derived-bad',{
    values:{copies:4},derivedFrom:{taskId:'missing',revision:1,fields:['copies']}
  }),{code:'DERIVED_SOURCE'})
  assert.equal(host.count('r14_task'),1)
  // Register DAG/schedule/run reference rows against the same task identity.
  host.addDagNode({graphRef:{host:'de',scope:'city',graphId:'g',revision:'1'},nodeId:'n1',taskId})
  host.addScheduleEvent({eventId:'ev1',revision:1,taskId,stepRef:'s1',
    interval:{start:T0,end:T0+HOUR},zone:'Asia/Yangon'})
  host.addRun({runId:'run-1',taskId,attempt:1,inputRevision:0,outcome:'completed'})
  assert.equal(host.getTask(taskId).phase,'completed')
})
